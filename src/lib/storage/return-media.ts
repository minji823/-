import {
  attachmentPathsFromJson,
  isVideoMedia,
  RETURN_MEDIA_IMAGE_MAX_BYTES,
  RETURN_MEDIA_IMAGE_MAX_COUNT,
  RETURN_MEDIA_VIDEO_MAX_BYTES,
  RETURN_MEDIA_VIDEO_MAX_COUNT,
  validateReturnMediaImage,
  validateReturnMediaVideo,
  type ReturnMedia,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 체험 사진·영상의 스토리지 계층. 서버 액션 두 곳(return-media.ts /
// return-content.ts)이 함께 쓰는데, `'use server'` 파일은 async 액션만 export할 수
// 있어 여기로 뺐다. 시크릿 키로 RLS를 우회한다 — **server-only.**
//
// **정산 서류(storage/return-documents.ts)를 버킷 인자로 일반화하지 않았다.**
// 참조원 컬럼(documents+captures vs media)도, 쿼터 성격(개수 vs 용량)도, 허용
// MIME도 전부 달라서, 인자로 갈라내면 함수마다 분기가 생겨 오히려 읽기 어려워진다.
// 같은 **모양**을 유지하는 편이 낫다고 보고 한 벌 더 뒀다.

export const RETURN_MEDIA_BUCKET = 'return-experience-media';

// 열람용 서명 URL 유효시간. 정산 서류의 5분보다 길게 잡는다 — 서류는 눌러서 열면
// 끝인 링크지만, 사진 썸네일과 영상 플레이어는 검수자가 다이얼로그를 보는 내내 화면에
// 떠 있어야 하고, 영상은 range request로 조각조각 받으므로 재생 도중 만료되면 끊긴다.
export const MEDIA_URL_TTL_SECONDS = 60 * 30;

// 소유자 폴더에 **아직 제출하지 않은 채로** 둘 수 있는 총 용량.
//
// 개수가 아니라 용량으로 센다 — 영상 하나가 사진 열 장보다 크므로 개수 상한은 이
// 버킷에서 의미가 없다. 한 제출의 최악값은 사진 10×5MB + 영상 10×50MB = 550MB이고,
// 여러 캠페인이 동시에 리턴 대기일 수 있어 두 배를 둔다. 정산 서류 쪽(×4)보다 배수가
// 작은 이유는 절대량이 이미 크기 때문이다 — ×4면 미제출 상태로 2GB를 들고 있게 된다.
const BYTES_PER_SUBMISSION =
  RETURN_MEDIA_IMAGE_MAX_COUNT * RETURN_MEDIA_IMAGE_MAX_BYTES +
  RETURN_MEDIA_VIDEO_MAX_COUNT * RETURN_MEDIA_VIDEO_MAX_BYTES;
const CONCURRENT_SUBMISSIONS = 2;
const MAX_PENDING_BYTES = BYTES_PER_SUBMISSION * CONCURRENT_SUBMISSIONS;

// 정리 유예 시간. 방금 올려서 아직 제출하지 않은 파일을 지워버리면 작성 중이던 폼이
// 깨지므로, 이 시간이 지난 미참조 객체만 정리 대상으로 본다.
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

// 이 사용자가 **제출한** 미디어 경로 집합. 제출 후 수정 불가 정책의 판정 근거이자
// 고아 객체 판별 기준이다(제출본은 참조 중이므로 정리 대상이 아니다).
//
// 현재 제출(ReturnContent)뿐 아니라 **이력(ReturnContentHistory)까지** 훑는다 —
// 재제출로 밀려난 제출본도 화면에서 다시 열어봐야 하므로 살아 있어야 한다.
//
// 표시용 파서(parseReturnMedia)가 아니라 관대한 경로 수집기를 쓴다: 여기서 놓친
// 경로는 24시간 뒤 실제로 삭제되므로, 파서가 못 알아본 원소 하나가 제출된 영상을
// 지우게 된다. **모르면 남긴다**가 이 판정의 기본값이다.
export async function submittedMediaPaths(profileId: string): Promise<Set<string>> {
  const owned = { application: { influencerId: profileId } };
  const select = { media: true } as const;
  const [current, history] = await Promise.all([
    prisma.returnContent.findMany({ where: owned, select }),
    prisma.returnContentHistory.findMany({ where: owned, select }),
  ]);
  const paths = new Set<string>();
  for (const row of [...current, ...history]) {
    for (const path of attachmentPathsFromJson(row.media)) paths.add(path);
  }
  return paths;
}

export async function removeMediaObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(RETURN_MEDIA_BUCKET).remove(paths);
  // 정리는 부가 작업이라 실패해도 호출부의 본 작업을 되돌리지 않는다. 남으면 다음
  // 업로드 때 다시 정리 대상이 된다.
  if (error) console.warn('[return-media] 객체 삭제 실패:', error.message);
}

// 업로드용 서명 URL을 발급하기 직전에 부르는 기회적 정리 + 용량 검사.
//
// 파일을 고르는 즉시 올리는 구조라(제출 시 몰아 올리면 요청 하나가 수백 MB가 된다)
// 작성을 도중에 그만두면 어디에도 참조되지 않는 객체가 남는다. 재제출로 교체된 이전
// 제출분도 마찬가지다. 별도 크론 없이, 같은 사용자가 다음에 올릴 때 자기 폴더를
// 훑어 정리한다.
//
// incomingBytes는 이번에 올리려는 파일 크기다 — **올리기 전에** 더해 보고 넘으면
// 막는다. 다 올린 뒤 거부하면 현지 모바일 회선에서 그 시간이 통째로 낭비된다.
//
// 통과면 null, 상한을 넘었으면 사용자에게 보여줄 한국어 사유.
export async function pruneOrphansAndCheckMediaQuota(
  profileId: string,
  incomingBytes: number,
): Promise<string | null> {
  const supabase = createSupabaseSecretClient();
  const { data: objects, error } = await supabase.storage
    .from(RETURN_MEDIA_BUCKET)
    .list(profileId, { limit: 1000 });
  // 목록을 못 읽으면 정리도 상한 검사도 건너뛴다 — 업로드 자체를 막을 이유는 없다.
  if (error || !objects) return null;

  const submitted = await submittedMediaPaths(profileId);
  const cutoff = Date.now() - ORPHAN_GRACE_MS;

  const orphans: string[] = [];
  // **제출된 객체는 세지 않는다.** 제출본은 영구 보존이라 캠페인을 소화할수록 단조
  // 증가하는데, 그걸 상한에 포함하면 활동이 많은 인플루언서가 언젠가 영구히 업로드
  // 불가가 된다. 상한이 막으려는 것은 "올려만 놓고 제출하지 않는" 누적이다.
  let pendingBytes = 0;
  for (const obj of objects) {
    const path = `${profileId}/${obj.name}`;
    if (submitted.has(path)) continue;
    // created_at이 없으면(스토리지 응답 편차) 유예 중인 것으로 보고 남긴다.
    const createdAt = obj.created_at ? Date.parse(obj.created_at) : Date.now();
    if (Number.isFinite(createdAt) && createdAt < cutoff) {
      orphans.push(path);
      continue;
    }
    pendingBytes += obj.metadata?.size ?? 0;
  }

  await removeMediaObjects(orphans);

  if (pendingBytes + incomingBytes > MAX_PENDING_BYTES) {
    return '업로드 대기 중인 파일이 너무 많습니다. 제출을 마치거나 목록에서 파일을 뺀 뒤 다시 시도해주세요.';
  }
  return null;
}

// 제출 직전에 체험 사진·영상의 크기·형식을 **스토리지의 실제 값**으로 바꾼다.
//
// 업로드는 서명 URL로 브라우저가 직접 하므로(return-media.ts), 발급 때 본 size·type은
// 클라이언트가 말한 값일 뿐이다 — 서명 URL은 크기·형식에 묶이지 않아 "1바이트 사진"으로
// 받은 URL에 50MB 영상을 올릴 수 있다(버킷 상한 50MB만 막는다). 그래서 제출 때 실제
// 객체를 보고 다시 검증하고, 저장하는 메타데이터도 실제 값으로 갈아 끼운다. 보관량
// 크론(storage-watch)과 사진/영상 개수 판정(isVideoMedia)이 이 값을 믿는다.
//
// 객체가 없으면(업로드 전에 제출, 또는 남의 경로) 막는다.
export async function resolveStoredMediaMetadata(
  profileId: string,
  media: ReturnMedia[],
): Promise<{ ok: true; media: ReturnMedia[] } | { ok: false; error: string }> {
  if (media.length === 0) return { ok: true, media };

  const supabase = createSupabaseSecretClient();
  const objects = new Map<string, { size?: unknown; mimetype?: unknown }>();
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage
      .from(RETURN_MEDIA_BUCKET)
      .list(profileId, { limit: PAGE, offset });
    if (error || !data) {
      return { ok: false, error: '파일을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' };
    }
    for (const obj of data) objects.set(`${profileId}/${obj.name}`, obj.metadata ?? {});
    if (data.length < PAGE) break;
  }

  const resolved: ReturnMedia[] = [];
  for (const m of media) {
    const meta = objects.get(m.path);
    const size = meta?.size;
    const mimeType = meta?.mimetype;
    if (typeof size !== 'number' || typeof mimeType !== 'string') {
      return {
        ok: false,
        error: `「${m.name}」 업로드가 끝나지 않았습니다. 파일을 다시 올려주세요.`,
      };
    }
    const problem = isVideoMedia(mimeType)
      ? validateReturnMediaVideo({ size, type: mimeType })
      : validateReturnMediaImage({ size, type: mimeType });
    if (problem) return { ok: false, error: `「${m.name}」 — ${problem}` };
    resolved.push({ ...m, size, mimeType });
  }
  return { ok: true, media: resolved };
}
