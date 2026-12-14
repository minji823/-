'use client';

import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';

import { AttachmentLinkList } from '@/components/AttachmentLinkList';
import { createReturnDocumentUrlAction } from '@/lib/actions/return-documents';
import { RETURN_CAPTURE_LABEL, type ReturnLink } from '@/lib/domain';

// 제출된 후기 글 한 건을 읽기 전용으로 보여준다. 어드민 검수 화면과 지난 제출 기록이
// 함께 쓴다 — 보는 목적은 달라도 "이 글에 무엇이 딸려 있나"는 같다.
//
// URL·배너 신고·캡쳐를 **한 카드로 묶는** 이유: 예전처럼 평평하게 나열하면 링크가
// 여러 건일 때 어느 배너 신고가 어느 글의 것인지 알 수 없다.
export function ReturnLinkReviewCard({
  applicationId,
  link,
  index,
  total,
  keywordSlot,
}: {
  applicationId: string;
  link: ReturnLink;
  index: number;
  total: number;
  // 검수 화면만 키워드 검사 블록을 끼운다. 지난 제출 기록은 그때의 판정이 아니라
  // 지금 다시 조회한 결과가 나오게 되어 오해를 부르므로 넣지 않는다.
  keywordSlot?: ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      {/* 한 건뿐이면 번호를 붙이지 않는다 — "링크 1"만 덩그러니 있으면 군더더기다. */}
      {total > 1 && <div className="text-sm font-medium">링크 {index + 1}</div>}

      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary flex items-center gap-1.5 text-sm break-all hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        {link.url}
      </a>

      {/* 자기신고값이라는 걸 문구에 남긴다 — 우리가 검증한 사실이 아니다. */}
      {link.bannerInserted ? (
        <div className="flex items-center gap-1.5 text-sm text-green-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          스폰서 배너 삽입함 (제출자 신고)
        </div>
      ) : (
        <div className="text-destructive flex items-center gap-1.5 text-sm">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          스폰서 배너 삽입 신고 없음 — 본문 표기 확인 필요
        </div>
      )}

      {keywordSlot}

      {link.captures.length > 0 && (
        <div className="space-y-1">
          <div className="text-muted-foreground text-sm">
            {RETURN_CAPTURE_LABEL} ({link.captures.length})
          </div>
          <AttachmentLinkList
            applicationId={applicationId}
            items={link.captures}
            labelOf={() => RETURN_CAPTURE_LABEL}
            createUrl={createReturnDocumentUrlAction}
          />
        </div>
      )}
    </div>
  );
}
