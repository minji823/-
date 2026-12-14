'use server';

import { canManageCampaign, requireAdminOrBrand, requireProfile } from '@/lib/auth';
import { missingKeywordsInTitle, parseReturnLinks } from '@/lib/domain';
import { fetchNaverPost, fetchNaverPostsBounded, type NaverPostFetch } from '@/lib/naver-blog';
import { prisma } from '@/lib/prisma';

// 리턴 콘텐츠 URL의 필수 삽입 키워드 검사. 인플루언서가 후기 URL을 입력하고 포커스를
// 옮기면 호출되어(디바운스) 결과를 그 자리에 보여준다 — 제출을 눌러서야 알게 되면
// 이미 글을 다 쓴 뒤라 고치는 비용이 크다.
//
// **판정 불가와 불합격을 구분한다.** 네이버가 차단하거나 네트워크가 실패한 경우를
// 불합격으로 처리하면 정상적으로 작성한 사람이 제출을 못 하게 된다. 그런 경우는
// `unknown`으로 두고 제출을 막지 않으며, 검수자가 사람 눈으로 확인한다.
export type KeywordCheckResult =
  // 키워드가 있는 캠페인이고 조회에 성공 — missing이 비어 있으면 합격.
  | { status: 'checked'; title: string; missing: string[] }
  // 이 캠페인엔 등록된 필수 키워드가 없다 → 검사할 것이 없음.
  | { status: 'no_keywords' }
  // 네이버 블로그 글 URL이 아니다 → 자동 검사 대상이 아님(다른 채널은 사람이 확인).
  | { status: 'not_supported' }
  // 삭제·비공개 글.
  | { status: 'not_found' }
  // 조회 실패(네트워크·차단·타임아웃) — 제출을 막지 않는다.
  | { status: 'unknown' };

export async function checkReturnKeywordsAction(
  applicationId: string,
  url: string,
): Promise<KeywordCheckResult> {
  const profile = await requireProfile();

  // 소유권은 조회 조건으로 건다 — 남의 신청 id로는 캠페인 키워드를 읽을 수 없다.
  const application = await prisma.application.findFirst({
    where: { id: applicationId, influencerId: profile.id },
    select: { campaign: { select: { requiredKeywords: true } } },
  });
  if (!application) return { status: 'unknown' };

  const keywords = application.campaign.requiredKeywords;
  if (keywords.length === 0) return { status: 'no_keywords' };

  return checkTitle(url, keywords);
}

// 제출된 링크 한 건의 검사 결과. 인덱스는 저장된 links 배열과 같다.
export interface KeywordCheckItem {
  url: string;
  result: KeywordCheckResult;
}

// 어드민·입점사가 검수 화면에서 다시 확인하는 경로. 인플루언서용과 달리 **URL을
// 클라이언트에서 받지 않는다** — 이미 제출된 값을 서버가 읽어 검사하므로 "무엇을
// 검사했는지"가 화면 입력에 좌우되지 않고, 임의 주소를 넣어 서버가 대신 요청하게
// 만들 여지도 없다. 링크가 여러 건이 된 뒤에도 이 성질을 지키려고 URL 대신
// **인덱스**를 받는다 — 인덱스로는 임의 주소를 가리킬 수 없다.
//
// linkIndex를 생략하면 저장된 링크 전부(순서 그대로), 지정하면 그 한 건만 다시 본다.
export async function reviewReturnKeywordsAction(
  applicationId: string,
  linkIndex?: number,
): Promise<KeywordCheckItem[]> {
  const profile = await requireAdminOrBrand();

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      campaign: { select: { id: true, brandId: true, requiredKeywords: true } },
      returnContent: { select: { links: true } },
    },
  });
  if (!application) return [];
  // Prisma는 슈퍼유저로 RLS를 우회하므로 이 확인이 유일한 방어선이다.
  if (!canManageCampaign(profile, application.campaign)) return [];

  const links = parseReturnLinks(application.returnContent?.links);
  const targets = linkIndex === undefined ? links : links[linkIndex] ? [links[linkIndex]] : [];
  if (targets.length === 0) return [];

  const keywords = application.campaign.requiredKeywords;
  if (keywords.length === 0) {
    return targets.map((l) => ({ url: l.url, result: { status: 'no_keywords' as const } }));
  }

  const fetched = await fetchNaverPostsBounded(targets.map((l) => l.url));
  return targets.map((l, i) => ({ url: l.url, result: toResult(fetched[i], keywords) }));
}

async function checkTitle(url: string, keywords: string[]): Promise<KeywordCheckResult> {
  return toResult(await fetchNaverPost(url), keywords);
}

function toResult(fetched: NaverPostFetch, keywords: string[]): KeywordCheckResult {
  if (fetched.status === 'not_post') return { status: 'not_supported' };
  if (fetched.status === 'not_found') return { status: 'not_found' };
  if (fetched.status === 'error') return { status: 'unknown' };

  return {
    status: 'checked',
    title: fetched.title,
    missing: missingKeywordsInTitle(keywords, fetched.title),
  };
}
