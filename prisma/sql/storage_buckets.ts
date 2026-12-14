// Idempotently creates the storage buckets the app expects. Run via
// `pnpm db:bootstrap:storage`. Safe to re-run — existing buckets are left
// alone (createBucket is conditional and updateBucket re-applies settings).
//
// Buckets:
//   - "banners" — admin-uploaded home page carousel images. Public read.
//   - "campaign-content" — inline campaign body images. Public read.
//   - "inquiry-attachments" — 1:1 문의 참고자료. PRIVATE (see below).
//   - "paid-article-documents" — 원고료 리턴 제출 서류. PRIVATE (see below).
//   - "return-experience-media" — 체험단 리턴 제출 사진·영상. PRIVATE (see below).

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY in env.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY);

const BANNER_BUCKET_OPTIONS = {
  public: true,
  fileSizeLimit: 5 * 1024 * 1024, // 5MB
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

// 캠페인 썸네일·상세 이미지 + BlockNote 본문 인라인 이미지가 함께 쓰는 버킷.
// fileSizeLimit은 CAMPAIGN_IMAGE_MAX_BYTES(src/lib/domain/campaign.ts)와 같은
// 값이어야 한다 — 버킷이 더 낮으면 우리 에러 문구 대신 스토리지 에러가 뜬다.
// 상세 이미지는 세로로 길어 5MB를 넘기기 쉬워 10MB로 둔다.
const CAMPAIGN_CONTENT_BUCKET_OPTIONS = {
  public: true,
  fileSizeLimit: 10 * 1024 * 1024, // 10MB
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
};

// 1:1 문의에 첨부하는 참고자료. **비공개** — 문의 본문이 본인+admin에게만 보이는
// 데이터인데 첨부만 공개 URL이면 링크를 아는 누구나 열 수 있고, 사용자는 결제
// 내역·신분증처럼 민감한 자료를 그냥 올린다. 열람은 서버가 권한을 확인한 뒤
// 발급하는 단기 서명 URL로만 한다(createInquiryAttachmentUrlAction).
// 이미지 외에 PDF를 허용한다 — 예약 확인서·영수증이 대부분 PDF다.
const INQUIRY_ATTACHMENT_BUCKET_OPTIONS = {
  public: false,
  fileSizeLimit: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
};

// 원고료 리턴 제출 서류(개인정보활용동의서·신분증 사본·통장 사본·상단 노출 캡쳐).
// **비공개** — 신분증·통장 사본이 섞이는 자료라 공개 URL이 존재하면 안 된다.
// inquiry-attachments와 같은 규약을 쓴다: storage RLS 정책을 두지 않고(anon /
// authenticated 전면 차단), 열람은 서버가 소유자·권한을 확인한 뒤 발급하는 5분
// 서명 URL로만 한다(createReturnDocumentUrlAction). 동의서·통장 사본은 스캔 PDF로
// 올리는 경우가 많아 이미지 외에 PDF를 허용한다.
const PAID_ARTICLE_DOCUMENT_BUCKET_OPTIONS = {
  public: false,
  fileSizeLimit: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
};

// 신청 추가 질문·확정 정보의 첨부(EXTRA_APPLICATION_FIELD_KINDS의 'file').
// **비공개** — 신청서에 붙는 자료라 사업자등록증·예약 확인서 같은 것이 섞인다.
// 위 두 버킷과 같은 규약(storage RLS 정책 없음, 열람은 5분 서명 URL로만).
//
// **paid-article-documents를 재사용하지 않는 이유**: 그쪽 고아 정리
// (pruneOrphansAndCheckQuota)가 ReturnContent/ReturnContentHistory만 참조원으로 알아서,
// 같은 폴더에 있는 신청 답변 파일을 24시간 뒤 고아로 삭제한다.
//
// fileSizeLimit·allowedMimeTypes는 EXTRA_ANSWER_FILE_MAX_BYTES ·
// EXTRA_ANSWER_FILE_MIME_TYPES와 **반드시 같은 값**이어야 한다 — 버킷이 먼저 거부하면
// 우리 문구 대신 스토리지 에러가 뜬다.
const APPLICATION_ATTACHMENT_BUCKET_OPTIONS = {
  public: false,
  fileSizeLimit: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
};

// 체험단 리턴 제출에 함께 받는 **체험 사진·영상**(2026-09-16). **비공개** — 체험
// 현장이 담긴 자료라 인물이 찍히고, 공개 URL이 존재하면 링크를 아는 누구나 열 수 있다.
// 위 버킷들과 같은 규약(storage RLS 정책 없음, 열람은 서명 URL로만). 다만 한 번에
// 최대 20개를 그리드로 그리므로 발급은 건당이 아니라 일괄이다
// (createReturnMediaUrlsAction).
//
// **paid-article-documents를 재사용하지 않는 이유**: 그쪽은 fileSizeLimit이 5MB이고
// 그 값이 신분증·통장 사본의 방어선이기도 하다. 영상을 받으려고 50MB로 올리면 정산
// 서류까지 함께 느슨해진다. 참조원(ReturnContent.media)과 쿼터 성격(개수가 아니라
// 용량)도 달라 고아 정리를 공유할 수 없다.
//
// fileSizeLimit은 **둘 중 큰 값(영상 50MB)**이다 — 사진의 5MB 제한은 스토리지가
// 아니라 앱 검증(validateReturnMediaImage)이 지킨다. allowedMimeTypes는
// RETURN_MEDIA_MIME_TYPES(src/lib/domain/return-media.ts)와 같은 셋이어야 한다.
// video/quicktime은 아이폰이 찍는 .mov다 — 빼면 아이폰 사용자가 통째로 막힌다.
const RETURN_EXPERIENCE_MEDIA_BUCKET_OPTIONS = {
  public: false,
  fileSizeLimit: 50 * 1024 * 1024, // 50MB
  allowedMimeTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/quicktime',
    'video/webm',
  ],
};

async function ensureBucket(
  name: string,
  // Only the fields both createBucket and updateBucket accept — their
  // versioningStatus unions diverge, so neither options type fits the other.
  options: { public: boolean; fileSizeLimit?: number; allowedMimeTypes?: string[] },
) {
  const { data: existing } = await supabase.storage.getBucket(name);
  if (existing) {
    const { error } = await supabase.storage.updateBucket(name, options);
    if (error) throw error;
    console.log(`Bucket "${name}" updated.`);
    return;
  }
  const { error } = await supabase.storage.createBucket(name, options);
  if (error) throw error;
  console.log(`Bucket "${name}" created.`);
}

async function main() {
  await ensureBucket('banners', BANNER_BUCKET_OPTIONS);
  await ensureBucket('campaign-content', CAMPAIGN_CONTENT_BUCKET_OPTIONS);
  await ensureBucket('inquiry-attachments', INQUIRY_ATTACHMENT_BUCKET_OPTIONS);
  await ensureBucket('paid-article-documents', PAID_ARTICLE_DOCUMENT_BUCKET_OPTIONS);
  await ensureBucket('application-attachments', APPLICATION_ATTACHMENT_BUCKET_OPTIONS);
  await ensureBucket('return-experience-media', RETURN_EXPERIENCE_MEDIA_BUCKET_OPTIONS);
  console.log('Storage bootstrap complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
