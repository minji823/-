// 운영(또는 임의 환경)에 어드민 계정 1개를 생성/갱신한다. 데모용 고정 계정
// (test_accounts.ts)과 달리 자격증명을 env로 받아 레포에 비밀번호를 남기지 않는다.
// 멱등 — 같은 이메일로 재실행하면 비밀번호·메타데이터만 갱신한다.
//
// 필요한 env:
//   SUPABASE_URL, SUPABASE_SECRET_KEY  (대상 Supabase 프로젝트)
//   ADMIN_EMAIL, ADMIN_PASSWORD                    (생성할 어드민 자격증명)
//   ADMIN_NAME (선택, 기본 "관리자")
//
// 실행 예:
//   pnpm exec dotenv -e .env.local -- tsx prisma/sql/create_admin.ts
//   (또는 ADMIN_EMAIL=... ADMIN_PASSWORD=... 를 인라인으로 주입)

import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_NAME = process.env.ADMIN_NAME ?? '관리자';

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('환경변수 누락: SUPABASE_URL / SUPABASE_SECRET_KEY');
  process.exit(1);
}
if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('환경변수 누락: ADMIN_EMAIL / ADMIN_PASSWORD');
  process.exit(1);
}
if (ADMIN_PASSWORD.length < 8) {
  console.error('ADMIN_PASSWORD는 8자 이상이어야 합니다.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const prisma = new PrismaClient();

async function findUserByEmail(email: string): Promise<string | null> {
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === email)?.id ?? null;
}

async function main() {
  const email = ADMIN_EMAIL!;
  const password = ADMIN_PASSWORD!;
  // role/onboarded are NOT put in metadata — the profile trigger ignores them
  // (user-writable). The upsert below is what grants admin.
  const userMeta = { name: ADMIN_NAME };

  const existingId = await findUserByEmail(email);
  let userId: string;
  if (existingId) {
    const { error } = await supabase.auth.admin.updateUserById(existingId, {
      password,
      email_confirm: true,
      user_metadata: userMeta,
    });
    if (error) throw error;
    userId = existingId;
    console.log(`✓ ${email} — 기존 어드민 갱신`);
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: userMeta,
    });
    if (error) throw error;
    userId = data.user.id;
    console.log(`✓ ${email} — 어드민 생성`);
  }

  // 트리거는 INSERT 시 프로필을 미온보딩 influencer로만 만든다 — admin 권한은 이 upsert가 부여한다.
  await prisma.profile.upsert({
    where: { id: userId },
    update: { email, name: ADMIN_NAME, role: 'admin', onboarded: true },
    create: { id: userId, email, name: ADMIN_NAME, role: 'admin', onboarded: true },
  });

  console.log('어드민 계정 준비 완료. (비밀번호는 출력하지 않습니다)');
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
