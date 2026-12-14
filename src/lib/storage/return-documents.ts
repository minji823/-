import {
  attachmentPathsFromJson,
  capturePathsFromLinksJson,
  RETURN_CAPTURE_MAX_COUNT,
  RETURN_LINK_MAX_COUNT,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 원고료 리턴 제출 서류의 스토리지 계층. 서버 액션(return-documents.ts /
// return-content.ts) 두 곳이 함께 쓰는데, `'use server'` 파일은 async 액션만
// export할 수 있어 여기로 뺐다.
//
// 시크릿 키로 RLS를 우회한다 — **server-only. 클라이언트 컴포넌트에서 import 금지.**

export const RETURN_DOCUMENT_BUCKET = 'paid-article-documents';

// 열람용 서명 URL 유효시간. 열고 나면 끝인 링크라 짧게 둔다.
export const DOCUMENT_URL_TTL_SECONDS = 60 * 5;

// 소유자 폴더에 **아직 제출하지 않은 채로** 둘 수 있는 객체 수 상한.
//
// 상수를 손으로 적지 않고 도메인 상한에서 파생시킨다 — 링크·캡쳐 상한이 또 바뀔 때
// 여기만 낡으면 조용히 어긋난다. 한 제출의 최악값은 정산 서류 5장(동의서 1 + 신분증 2
// + 통장 2) + 캡쳐 (링크 10 × 2장) = 25장이고, 동시에 여러 건이 리턴 대기일 수 있어
// 몇 배를 둔다.
const OBJECTS_PER_SUBMISSION = 5 + RETURN_LINK_MAX_COUNT * RETURN_CAPTURE_MAX_COUNT;
const CONCURRENT_SUBMISSIONS = 4;
const MAX_PENDING_OBJECTS = OBJECTS_PER_SUBMISSION * CONCURRENT_SUBMISSIONS;

// 정리 유예 시간. 방금 올려서 아직 제출하지 않은 파일을 지워버리면 작성 중이던
// 폼이 깨지므로, 이 시간이 지난 미참조 객체만 정리 대상으로 본다.
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

// 이 사용자가 **제출한** 첨부 경로 집합 — 정산 서류(documents)와 상단 노출
// 캡쳐(links[].captures) 양쪽. 제출 후 수정 불가 정책의 판정 근거이자 고아 객체
// 판별 기준이다(제출본은 참조 중이므로 정리 대상이 아니다).
//
// 현재 제출(ReturnContent)뿐 아니라 **이력(ReturnContentHistory)까지** 훑는다 —
// 재제출로 밀려난 제출본도 화면에서 다시 열어봐야 하므로 살아 있어야 한다.
//
// 표시용 파서가 아니라 관대한 경로 수집기를 쓴다: 여기서 놓친 경로는 24시간 뒤
// 실제로 삭제되므로, 파서가 못 알아본 원소 하나가 제출된 신분증을 지우게 된다.
export async function submittedDocumentPaths(profileId: string): Promise<Set<string>> {
  const owned = { application: { influencerId: profileId } };
  const select = { documents: true, links: true } as const;
  const [current, history] = await Promise.all([
    prisma.returnContent.findMany({ where: owned, select }),
    prisma.returnContentHistory.findMany({ where: owned, select }),
  ]);
  const paths = new Set<string>();
  for (const row of [...current, ...history]) {
    for (const path of attachmentPathsFromJson(row.documents)) paths.add(path);
    for (const path of capturePathsFromLinksJson(row.links)) paths.add(path);
  }
  return paths;
}

export async function removeDocumentObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(RETURN_DOCUMENT_BUCKET).remove(paths);
  // 정리는 부가 작업이라 실패해도 호출부의 본 작업을 되돌리지 않는다. 남으면
  // 다음 업로드 때 다시 정리 대상이 된다.
  if (error) console.warn('[return-documents] 객체 삭제 실패:', error.message);
}

// 업로드 직전에 부르는 기회적 정리 + 상한 검사.
//
// 파일을 고르는 즉시 올리는 구조라(제출 시 몰아 올리면 bodySizeLimit 초과) 작성을
// 도중에 그만두면 어디에도 참조되지 않는 객체가 남는다. 재제출로 교체된 이전
// 제출분도 마찬가지다. 별도 크론 없이, 같은 사용자가 다음에 올릴 때 자기 폴더를
// 훑어 정리한다 — 비용은 list 1회 + 쿼리 1회다.
//
// 통과면 null, 상한을 넘었으면 사용자에게 보여줄 한국어 사유.
export async function pruneOrphansAndCheckQuota(profileId: string): Promise<string | null> {
  const supabase = createSupabaseSecretClient();
  const { data: objects, error } = await supabase.storage
    .from(RETURN_DOCUMENT_BUCKET)
    // 사용자 폴더가 평평해서 1000개를 넘으면 그 뒤 객체는 정리·집계에서 조용히 빠진다.
    // 미제출 상한이 100이라 정상 사용으로는 닿지 않지만, 제출본이 그만큼 쌓이면
    // 페이지네이션이 필요하다.
    .list(profileId, { limit: 1000 });
  // 목록을 못 읽으면 정리도 상한 검사도 건너뛴다 — 업로드 자체를 막을 이유는 없다.
  if (error || !objects) return null;

  const submitted = await submittedDocumentPaths(profileId);
  const cutoff = Date.now() - ORPHAN_GRACE_MS;

  const orphans: string[] = [];
  // **제출된 객체는 세지 않는다.** 제출본은 영구 보존이라 캠페인을 소화할수록 단조
  // 증가하는데, 그걸 상한에 포함하면 활동이 많은 인플루언서가 언젠가 영구히 업로드
  // 불가가 된다(에러 문구의 "제출을 마치거나"도 그때는 거짓말이 된다). 상한이 막으려는
  // 것은 "올려만 놓고 제출하지 않는" 누적이므로 미제출 객체만 센다.
  let pending = 0;
  for (const obj of objects) {
    const path = `${profileId}/${obj.name}`;
    if (submitted.has(path)) continue;
    // created_at이 없으면(스토리지 응답 편차) 유예 중인 것으로 보고 남긴다.
    const createdAt = obj.created_at ? Date.parse(obj.created_at) : Date.now();
    if (Number.isFinite(createdAt) && createdAt < cutoff) orphans.push(path);
    else pending += 1;
  }

  await removeDocumentObjects(orphans);

  if (pending >= MAX_PENDING_OBJECTS) {
    return `첨부 파일이 너무 많습니다. 제출을 마치거나 목록에서 파일을 뺀 뒤 다시 시도해주세요.`;
  }
  return null;
}
