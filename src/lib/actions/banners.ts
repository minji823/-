'use server';

import { randomUUID } from 'crypto';
import { revalidatePath, updateTag } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

const BANNER_BUCKET = 'banners';
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type BannerResult = { ok: true; bannerId: string } | { ok: false; error: string };

// Banner images live in Supabase Storage (bucket: banners). The image_url
// stored in the DB is the public URL of the uploaded object.
export async function createBannerAction(formData: FormData): Promise<BannerResult> {
  await requireAdmin();

  const title = String(formData.get('title') ?? '').trim();
  const linkUrlRaw = String(formData.get('linkUrl') ?? '').trim();
  const sortOrder = Number(formData.get('sortOrder') ?? 0);
  const file = formData.get('image');

  if (!title) return { ok: false, error: '제목을 입력해주세요.' };
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: '이미지 파일을 선택해주세요.' };
  }

  const uploaded = await uploadBannerImage(file);
  if (!uploaded.ok) return uploaded;

  const created = await prisma.banner.create({
    data: {
      title,
      imageUrl: uploaded.publicUrl,
      linkUrl: linkUrlRaw || null,
      sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
      isActive: true,
    },
  });

  revalidatePath('/');
  await revalidateAdminArea();
  updateTag('banners'); // Data Cache: getActiveBanners
  return { ok: true, bannerId: created.id };
}

export interface UpdateBannerInput {
  id: string;
  title?: string;
  linkUrl?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export async function updateBannerAction(
  input: UpdateBannerInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();
  const data: {
    title?: string;
    linkUrl?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  } = {};
  if (input.title !== undefined) {
    const t = input.title.trim();
    if (!t) return { ok: false, error: '제목을 비울 수 없습니다.' };
    data.title = t;
  }
  if (input.linkUrl !== undefined) {
    const v = input.linkUrl?.trim();
    data.linkUrl = v ? v : null;
  }
  if (input.sortOrder !== undefined && Number.isFinite(input.sortOrder)) {
    data.sortOrder = input.sortOrder;
  }
  if (input.isActive !== undefined) data.isActive = input.isActive;

  await prisma.banner.update({ where: { id: input.id }, data });

  revalidatePath('/');
  await revalidateAdminArea();
  updateTag('banners'); // Data Cache: getActiveBanners
  return { ok: true };
}

// Full edit from the admin dialog: title / link / order, plus an optional image
// swap. The inline switch·order controls keep using updateBannerAction — this
// one exists because replacing the image needs a FormData (File) round trip.
export async function updateBannerDetailsAction(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();

  const id = String(formData.get('id') ?? '');
  const title = String(formData.get('title') ?? '').trim();
  const linkUrlRaw = String(formData.get('linkUrl') ?? '').trim();
  const sortOrder = Number(formData.get('sortOrder') ?? 0);
  const file = formData.get('image');

  if (!id) return { ok: false, error: '배너를 찾을 수 없습니다.' };
  if (!title) return { ok: false, error: '제목을 입력해주세요.' };

  const banner = await prisma.banner.findUnique({ where: { id } });
  if (!banner) return { ok: false, error: '배너를 찾을 수 없습니다.' };

  // An empty file input still arrives as a zero-byte File → treat as "keep".
  const replacing = file instanceof File && file.size > 0;
  let imageUrl: string | undefined;
  if (replacing) {
    const uploaded = await uploadBannerImage(file);
    if (!uploaded.ok) return uploaded;
    imageUrl = uploaded.publicUrl;
  }

  await prisma.banner.update({
    where: { id },
    data: {
      title,
      linkUrl: linkUrlRaw || null,
      sortOrder: Number.isFinite(sortOrder) ? sortOrder : banner.sortOrder,
      ...(imageUrl ? { imageUrl } : {}),
    },
  });

  // Old object is removed only after the row points at the new one, so a
  // failure here leaves an orphan file rather than a broken banner.
  if (imageUrl) {
    const oldPath = pathFromPublicUrl(banner.imageUrl);
    if (oldPath) {
      const supabase = createSupabaseSecretClient();
      await supabase.storage.from(BANNER_BUCKET).remove([oldPath]);
    }
  }

  revalidatePath('/');
  await revalidateAdminArea();
  updateTag('banners'); // Data Cache: getActiveBanners
  return { ok: true };
}

export async function deleteBannerAction(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin();
  const banner = await prisma.banner.findUnique({ where: { id } });
  if (!banner) return { ok: false, error: '배너를 찾을 수 없습니다.' };

  // Best-effort storage cleanup. If the path can't be derived (URL format
  // changed) we still remove the DB row so the admin can move on.
  const path = pathFromPublicUrl(banner.imageUrl);
  if (path) {
    const supabase = createSupabaseSecretClient();
    await supabase.storage.from(BANNER_BUCKET).remove([path]);
  }
  await prisma.banner.delete({ where: { id } });

  revalidatePath('/');
  await revalidateAdminArea();
  updateTag('banners'); // Data Cache: getActiveBanners
  return { ok: true };
}

// Validates + uploads one banner image and returns its public URL. Shared by
// create and the image-swap path of the edit action.
async function uploadBannerImage(
  file: File,
): Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }> {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, error: '이미지 크기는 5MB 이하여야 합니다.' };
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return { ok: false, error: 'JPG/PNG/WebP 형식만 업로드할 수 있습니다.' };
  }

  const path = `${randomUUID()}.${extensionFromMime(file.type)}`;
  const supabase = createSupabaseSecretClient();
  const upload = await supabase.storage.from(BANNER_BUCKET).upload(path, await file.arrayBuffer(), {
    contentType: file.type,
    // Immutable UUID filenames → cache a year (was 3600). Cuts repeat egress.
    cacheControl: '31536000',
    upsert: false,
  });
  if (upload.error) {
    return { ok: false, error: `업로드 실패: ${upload.error.message}` };
  }

  const { data } = supabase.storage.from(BANNER_BUCKET).getPublicUrl(path);
  return { ok: true, publicUrl: data.publicUrl };
}

function extensionFromMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'bin';
}

function pathFromPublicUrl(url: string): string | null {
  const marker = `/${BANNER_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return url.slice(idx + marker.length);
}
