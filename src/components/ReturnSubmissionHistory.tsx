'use client';

import { ReturnContentStatusBadge } from '@/components/ApplicantReviewParts';
import { CollapsibleSection } from '@/components/CollapsibleSection';
import { ReturnDocumentList } from '@/components/ReturnDocumentList';
import { ReturnLinkReviewCard } from '@/components/ReturnLinkReviewCard';
import { ReturnMediaGrid } from '@/components/ReturnMediaGrid';
import { formatKstDateTime, type ReturnContentAttempt } from '@/lib/domain';

// 재제출로 밀려난 지난 제출 기록. 인플루언서 지원내역 상세와 어드민 지원자 상세가
// 함께 쓴다 — 한쪽은 "무엇을 왜 다시 내야 하는지", 다른 쪽은 "이전 시도와 무엇이
// 달라졌는지"를 보지만 필요한 정보가 같다.
//
// 지난 기록이라 기본은 접어 둔다. 지금 해야 할 일(제출 폼·검수 버튼)이 먼저
// 눈에 들어와야 한다 — 변경 이력 아코디언과 같은 규칙.
export function ReturnSubmissionHistory({
  applicationId,
  history,
  title = '지난 제출 기록',
}: {
  applicationId: string;
  // 최신순(차수 내림차순).
  history: ReturnContentAttempt[];
  // 현재 제출까지 포함한 목록이면 제목이 달라진다(마이페이지) — 어드민은 현재
  // 제출을 위에 따로 띄우므로 기본값 그대로 "지난" 기록만 담는다.
  title?: string;
}) {
  if (history.length === 0) return null;

  return (
    <CollapsibleSection value="return-history" title={title} count={history.length}>
      <ReturnAttemptList applicationId={applicationId} attempts={history} />
    </CollapsibleSection>
  );
}

// 제출 회차 카드 목록. 아코디언 껍데기 없이 쓰는 자리가 있어 분리했다 —
// 마이페이지는 **현재 제출**을 본문에 그대로 펼쳐 두고(과거가 아니라 지금 낸 것이다),
// 지난 회차는 「이력 보기」 모달에서 제목 아래 바로 그린다. 어드민 상세만 접어 둔다.
export function ReturnAttemptList({
  applicationId,
  attempts,
}: {
  applicationId: string;
  attempts: ReturnContentAttempt[];
}) {
  if (attempts.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3">
      {attempts.map((attempt) => (
        // 회차 하나가 곧 카드 하나다 — URL·서류·검수 메모가 붙어 세로로 길어지는데
        // 구분선만으로는 "어디부터 어디까지가 3차인지"가 흐려진다.
        <li key={attempt.id} className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{attempt.attempt}차 제출</span>
            <ReturnContentStatusBadge status={attempt.reviewStatus} />
            <span className="text-muted-foreground text-xs">
              {formatKstDateTime(attempt.submittedAt)}
            </span>
          </div>

          {/* 그때 낸 글·배너 신고·캡쳐를 링크 카드로 묶어 보여준다. */}
          {attempt.links.map((link, i) => (
            <ReturnLinkReviewCard
              key={link.url}
              applicationId={applicationId}
              link={link}
              index={i}
              total={attempt.links.length}
            />
          ))}

          {/* 그때 낸 서류도 그대로 열 수 있다 — 재제출로 밀려났을 뿐 스토리지에
                남아 있고, 서명 URL 발급 시 이력까지 대조한다. */}
          {attempt.documents.length > 0 && (
            <ReturnDocumentList applicationId={applicationId} documents={attempt.documents} />
          )}

          {/* 체험 사진·영상. 서류와 달리 파일명 목록이 아니라 썸네일로 편다 —
              훑어보는 자료라 한 건씩 열게 하면 확인이 되지 않는다. */}
          {attempt.media.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-muted-foreground text-xs">체험 사진·영상</div>
              <ReturnMediaGrid applicationId={applicationId} items={attempt.media} />
            </div>
          )}

          {attempt.reviewNote && (
            <div className="bg-muted rounded p-2.5 text-sm">
              <div className="text-muted-foreground mb-1 text-xs">검수 메모</div>
              <p className="whitespace-pre-wrap">{attempt.reviewNote}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
