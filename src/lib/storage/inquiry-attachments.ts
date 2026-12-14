import { attachmentPathsFromJson } from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 1:1 문의 첨부의 스토리지 계층. 시크릿 키로 RLS를 우회한다 — **server-only.**

export const INQUIRY_ATTACHMENT_BUCKET = 'inquiry-attachments';

// 소유자 폴더에 **아직 제출하지 않은 채로** 둘 수 있는 객체 수. 문의 1건의 첨부 상한(3)으로
// 여러 번 쓰다 그만두는 정상 사용을 넉넉히 덮는다. 이 상한이 막으려는 것은 업로드만
// 반복해 버킷을 채우는 것이다(개당 5MB, 예전에는 상한이 없었다 — 2026-12-01).
const MAX_PENDING_OBJECTS = 30;

// 정리 유예 시간. 작성 중인 폼의 파일을 지우지 않게 이 시간이 지난 미참조 객체만 정리한다.
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

// 이 사용자의 문의에 실린 첨부 경로 — 삭제 거부와 고아 판별의 근거다. 참조원은 문의 행
// 하나뿐이라(답변에는 첨부가 없다) 리턴 서류처럼 업로드 때 정리해도 안전하다. 삭제
// (soft-delete)된 문의도 원본 보존 대상이라 deletedAt을 거르지 않는다. 표시용 파서가
// 아니라 관대한 경로 수집기를 쓴다 — 여기서 놓친 경로는 24시간 뒤 실제로 지워진다.
export async function submittedInquiryAttachmentPaths(profileId: string): Promise<Set<string>> {
  const rows = await prisma.inquiry.findMany({
    where: { authorId: profileId },
    select: { attachments: true },
  });
  const paths = new Set<string>();
  for (const row of rows) {
    for (const path of attachmentPathsFromJson(row.attachments)) paths.add(path);
  }
  return paths;
}

// 업로드 직전에 부르는 기회적 정리 + 상한 검사(storage/return-documents.ts와 같은 모양).
// 통과면 true. 목록을 못 읽으면 업로드를 막을 이유가 없어 통과시킨다.
export async function pruneOrphansAndCheckInquiryQuota(profileId: string): Promise<boolean> {
  const supabase = createSupabaseSecretClient();
  const { data: objects, error } = await supabase.storage
    .from(INQUIRY_ATTACHMENT_BUCKET)
    .list(profileId, { limit: 1000 });
  if (error || !objects) return true;

  const submitted = await submittedInquiryAttachmentPaths(profileId);
  const cutoff = Date.now() - ORPHAN_GRACE_MS;
  const orphans: string[] = [];
  // 제출된 객체는 세지 않는다 — 문의를 많이 쓴 사람이 언젠가 영구히 막히면 안 된다.
  let pending = 0;
  for (const obj of objects) {
    const path = `${profileId}/${obj.name}`;
    if (submitted.has(path)) continue;
    // created_at이 없으면(스토리지 응답 편차) 유예 중인 것으로 보고 남긴다.
    const createdAt = obj.created_at ? Date.parse(obj.created_at) : Date.now();
    if (Number.isFinite(createdAt) && createdAt < cutoff) orphans.push(path);
    else pending += 1;
  }

  if (orphans.length > 0) {
    const { error: removeError } = await supabase.storage
      .from(INQUIRY_ATTACHMENT_BUCKET)
      .remove(orphans);
    // 정리는 부가 작업이라 실패해도 업로드를 막지 않는다. 다음 업로드 때 다시 정리된다.
    if (removeError) console.warn('[inquiry-attachments] 객체 삭제 실패:', removeError.message);
  }
  return pending < MAX_PENDING_OBJECTS;
}
