'use server';

import { randomUUID } from 'crypto';

import { requireAdminOrBrand } from '@/lib/auth';
import { validateCampaignImageFile } from '@/lib/domain';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

const CAMPAIGN_CONTENT_BUCKET = 'campaign-content';

export type UploadResult = { ok: true; url: string } | { ok: false; error: string };

// Called by the BlockNote editor in CampaignBodyEditor when the user pastes
// or drops an image. Admin (and brand, once that flow ships) only — we don't
// want anon clients calling this since it writes to a public bucket.
export async function uploadCampaignImageAction(formData: FormData): Promise<UploadResult> {
  await requireAdminOrBrand();

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { ok: false, error: '파일을 선택해주세요.' };
  }
  // 폼이 업로드 전에 같은 함수로 1차 검사하지만, 서버 액션은 외부에서도 호출될 수
  // 있으니 여기서 최종 판정한다.
  const invalid = validateCampaignImageFile(file);
  if (invalid) {
    return { ok: false, error: invalid };
  }

  const ext = extensionFromMime(file.type);
  const path = `${randomUUID()}.${ext}`;
  const supabase = createSupabaseSecretClient();
  const upload = await supabase.storage
    .from(CAMPAIGN_CONTENT_BUCKET)
    .upload(path, await file.arrayBuffer(), {
      contentType: file.type,
      // Immutable UUID filenames → cache a year (was 3600). Cuts repeat egress.
      cacheControl: '31536000',
      upsert: false,
    });
  if (upload.error) {
    return { ok: false, error: `업로드 실패: ${upload.error.message}` };
  }

  const { data: publicUrl } = supabase.storage.from(CAMPAIGN_CONTENT_BUCKET).getPublicUrl(path);
  return { ok: true, url: publicUrl.publicUrl };
}

function extensionFromMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'bin';
}
