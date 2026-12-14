import { extraAnswerFilePathsFromJson, usageFilePathsFromJson } from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 신청 추가 질문·확정 정보 첨부의 스토리지 계층. 서버 액션이 함께 쓰는데
// `'use server'` 파일은 async 액션만 export할 수 있어 여기로 뺐다.
//
// 시크릿 키로 RLS를 우회한다 — **server-only. 클라이언트 컴포넌트에서 import 금지.**

export const APPLICATION_ATTACHMENT_BUCKET = 'application-attachments';

// 열람용 서명 URL 유효시간. 열고 나면 끝인 링크라 짧게 둔다(리턴 서류와 같은 값).
export const ATTACHMENT_URL_TTL_SECONDS = 60 * 5;

// 이 사용자의 첨부 중 **어딘가에 참조 중인** 경로. 삭제 거부의 근거다.
//
// **고아 정리는 하지 않는다.** 리턴 서류의 "24시간 뒤 미참조면 지운다" 규칙이 여기서는
// 성립하지 않는다: 신청 답변 파일은 미선정·취소 건에도 영구히 참조되고(Application
// 행은 지우지 않는다), 변경 이력 스냅샷도 같은 경로를 들고 있다. 참조원이 셋인
// 수집기에서 하나라도 놓치면 **심사 근거로 제출된 파일이 삭제**된다. 실제 고아는
// "폼을 열어 올려놓고 제출하지 않은 것"뿐이고 비공개 버킷이라 열람이 불가능하다.
//
// 그래서 같은 수집기를 **파괴적이 아니라 방어적으로** 쓴다 — 지울지 말지를 여기서
// 가른다. 정리가 정말 필요해지면 크론에서 storage list ↔ 이 수집기를 대조하는 별도
// 작업으로 붙인다(업로드 경로에 절대 얹지 않는다).
//
// **참조원은 셋이다** — 신청 답변·확정 답변·이용 정보(관리자가 전달한 이용권). 세
// 번째를 빠뜨리면 인플루언서가 자기 폴더에 있는 **관리자가 준 이용권**을
// deleteApplicationAttachmentAction으로 지울 수 있다(경로 규칙상 이용권도 지원자
// 폴더에 들어간다). 새 참조원이 생기면 반드시 여기에 함께 추가한다.
export async function referencedAttachmentPaths(profileId: string): Promise<Set<string>> {
  const rows = await prisma.application.findMany({
    where: { influencerId: profileId },
    select: { extraAnswers: true, confirmationAnswers: true, usageFiles: true },
  });
  const paths = new Set<string>();
  for (const row of rows) {
    for (const path of extraAnswerFilePathsFromJson(row.extraAnswers)) paths.add(path);
    for (const path of extraAnswerFilePathsFromJson(row.confirmationAnswers)) paths.add(path);
    for (const path of usageFilePathsFromJson(row.usageFiles)) paths.add(path);
  }
  return paths;
}

// 최근 24시간에 올린 **미참조** 객체 수 상한(2026-12-01). 예전에는 업로드 상한이 없어
// 로그인한 사용자가 업로드만 반복해 버킷을 채울 수 있었다(개당 5MB).
//
// 리턴 서류·문의처럼 고아를 지우고 "미제출 보유량"을 세지 않는다 — 위에 적은 대로 이
// 버킷은 업로드 경로에서 아무것도 지우지 않는다. 지우지 않는데 보유량을 세면 그만둔
// 폼의 파일이 영원히 쌓여 언젠가 영구히 업로드 불가가 되므로, 보유량이 아니라 **속도**를
// 잰다. 하루치 상한은 신청 폼(질문마다 여러 파일)·확정 폼·관리자 이용권(10개)을 한
// 사람에게 같은 날 몰아도 닿지 않을 값이다.
const RECENT_UPLOAD_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_RECENT_UNREFERENCED_UPLOADS = 60;

// 통과면 true. 목록을 못 읽으면 업로드를 막을 이유가 없어 통과시킨다.
export async function checkAttachmentUploadQuota(ownerId: string): Promise<boolean> {
  const supabase = createSupabaseSecretClient();
  const { data: objects, error } = await supabase.storage
    .from(APPLICATION_ATTACHMENT_BUCKET)
    // 최근 것만 필요하다 — 최신순으로 받아 창 밖으로 나가면 멈춘다.
    .list(ownerId, { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
  if (error || !objects) return true;

  const since = Date.now() - RECENT_UPLOAD_WINDOW_MS;
  const recent: string[] = [];
  for (const obj of objects) {
    const createdAt = obj.created_at ? Date.parse(obj.created_at) : Date.now();
    if (Number.isFinite(createdAt) && createdAt < since) break;
    recent.push(`${ownerId}/${obj.name}`);
  }
  if (recent.length < MAX_RECENT_UNREFERENCED_UPLOADS) return true;

  const referenced = await referencedAttachmentPaths(ownerId);
  const unreferenced = recent.filter((path) => !referenced.has(path)).length;
  return unreferenced < MAX_RECENT_UNREFERENCED_UPLOADS;
}
