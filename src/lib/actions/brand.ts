'use server';

import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin, requireBrand } from '@/lib/auth';
import { normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

const BRAND_EMAIL_DOMAIN = 'brand.example.com';
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;

export interface RegisterBrandInput {
  businessName: string;
  businessRegistrationNo?: string;
}

export type RegisterBrandResult = { ok: true } | { ok: false; error: string };
export type SetBrandVerifiedResult = { ok: true } | { ok: false; error: string };

export interface CreateBrandAccountInput {
  // 'real' = use the provided email as-is. 'synthetic' = compose
  //   {slug}@brand.example.com from the supplied slug.
  emailMode: 'real' | 'synthetic';
  email?: string;
  slug?: string;
  contactName: string;
  businessName: string;
  businessRegistrationNo?: string;
  phone?: string;
}

export type CreateBrandAccountResult =
  | { ok: true; email: string; password: string }
  | { ok: false; error: string };

// Admin toggles a brand's verified flag. Only verified brands can submit
// campaigns for review (enforced in createCampaignAction).
export async function setBrandVerifiedAction(
  brandId: string,
  verified: boolean,
): Promise<SetBrandVerifiedResult> {
  await requireAdmin();

  const brand = await prisma.brand.findUnique({
    where: { id: brandId },
    select: { id: true },
  });
  if (!brand) {
    return { ok: false, error: '브랜드를 찾을 수 없습니다.' };
  }

  await prisma.brand.update({
    where: { id: brandId },
    data: { verified },
  });

  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true };
}

// Admin provisions a brand account. Workflow:
//   1. Resolve the login email (caller-supplied real address OR synthetic
//      {slug}@brand.example.com).
//   2. Generate a random 12-char temp password.
//   3. Create the auth.users row via service-role client with name in
//      user_metadata and must_change_password in app_metadata. The profile-sync trigger
//      materializes public.profiles as a plain un-onboarded influencer.
//   4. Promote the profile: role='brand', onboarded, phone. The trigger
//      never takes these from metadata (user-writable — see the header of
//      prisma/sql/profile_sync_trigger.sql), so this write is what makes the
//      account a brand.
//   5. Create the Brand row with verified=true — admin-created accounts
//      skip the legacy self-signup verification gate.
//   6. Return the email + password so admin UI can show them once for copy.
//
// Brands log in with the temp password and the middleware will redirect
// them to /change-password until they pick a new one (clears the
// must_change_password flag).
export async function createBrandAccountAction(
  input: CreateBrandAccountInput,
): Promise<CreateBrandAccountResult> {
  await requireAdmin();

  if (!input.contactName.trim()) {
    return { ok: false, error: '담당자명을 입력해주세요.' };
  }
  if (!input.businessName.trim()) {
    return { ok: false, error: '사업자명을 입력해주세요.' };
  }

  let email: string;
  if (input.emailMode === 'synthetic') {
    const slug = input.slug?.trim().toLowerCase() ?? '';
    if (!SLUG_PATTERN.test(slug)) {
      return {
        ok: false,
        error: '슬러그는 영문 소문자·숫자·하이픈만 사용하고 2–30자여야 합니다.',
      };
    }
    email = `${slug}@${BRAND_EMAIL_DOMAIN}`;
  } else {
    const raw = (input.email ?? '').trim();
    if (!raw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      return { ok: false, error: '이메일 형식이 올바르지 않습니다.' };
    }
    email = raw;
  }

  const password = generateTempPassword();
  const supabase = createSupabaseSecretClient();

  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: input.contactName.trim() },
    // 강제 변경 표식은 사용자가 쓸 수 없는 app_metadata에 둔다(lib/auth/session.ts mustChangePassword).
    app_metadata: { must_change_password: true },
  });
  if (createError || !created.user) {
    return {
      ok: false,
      error: createError?.message?.includes('already')
        ? '이미 사용 중인 이메일입니다.'
        : `계정 생성에 실패했습니다: ${createError?.message ?? 'unknown'}`,
    };
  }

  const userId = created.user.id;
  // profiles.phone은 정규화된 형태로만 저장한다 — UNIQUE가 걸려 있고, 형식이
  // 섞이면 중복 검사·계정 조회가 빗나간다(20260918110000_profile_phone_unique).
  const phone = input.phone?.trim() ? normalizePhone(input.phone) || null : null;

  try {
    await prisma.profile.update({
      where: { id: userId },
      data: { role: 'brand', onboarded: true, phone },
    });

    await prisma.brand.create({
      data: {
        id: userId,
        businessName: input.businessName.trim(),
        businessRegistrationNo: input.businessRegistrationNo?.trim() || null,
        verified: true,
      },
    });
  } catch (err) {
    // Best-effort rollback of the auth user if the DB side failed. profiles has
    // no FK to auth.users, so deleteUser alone leaves the trigger-created
    // profile row behind as an orphan — and that orphan holds the email in
    // profiles_email_key, so the next signup with the same address fails inside
    // the trigger and GoTrue reports "Database error saving new user". Delete
    // the profile first (never a withdrawn one), then the auth user.
    try {
      await prisma.profile.deleteMany({ where: { id: userId, deletedAt: null } });
    } catch (e) {
      console.error('[createBrand] rollback profile cleanup failed', { userId, error: e });
    }
    await supabase.auth.admin.deleteUser(userId);
    // 연락처는 profiles.phone UNIQUE를 공유한다 — 이미 다른 회원이 쓰는 번호를
    // 넣으면 원시 P2002가 아니라 무엇이 문제인지 읽히는 문구를 준다.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return { ok: false, error: '이미 사용 중인 전화번호입니다.' };
    }
    return {
      ok: false,
      error: `브랜드 정보 저장에 실패했습니다: ${(err as Error).message}`,
    };
  }

  await revalidateAdminArea();
  return { ok: true, email, password };
}

// 12-char alphanumeric, ambiguous chars (0/O/1/l/I) excluded so admin
// reading the password aloud doesn't fight typos.
function generateTempPassword(length = 12): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// Creates or updates the Brand row attached to the current brand-role
// profile. `verified` stays false — only an admin can flip it on after
// reviewing the business registration document.
export async function registerBrandAction(input: RegisterBrandInput): Promise<RegisterBrandResult> {
  const profile = await requireBrand();

  if (!input.businessName.trim()) {
    return { ok: false, error: '사업자명을 입력해주세요.' };
  }

  await prisma.brand.upsert({
    where: { id: profile.id },
    create: {
      id: profile.id,
      businessName: input.businessName.trim(),
      businessRegistrationNo: input.businessRegistrationNo?.trim() || null,
      verified: false,
    },
    update: {
      businessName: input.businessName.trim(),
      businessRegistrationNo: input.businessRegistrationNo?.trim() || null,
    },
  });

  revalidatePath('/brand');
  return { ok: true };
}
