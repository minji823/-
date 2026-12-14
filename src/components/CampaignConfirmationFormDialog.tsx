'use client';

import { ClipboardCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { CampaignConfirmationFormBuilder } from '@/components/CampaignConfirmationFormBuilder';
import type { ExtraApplicationFieldRow } from '@/components/CampaignExtraApplicationFields';
import { CONFIRM_DIALOG_CONTENT_CLASS } from '@/components/ConfirmParticipationBody';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { CampaignType } from '@/lib/domain';

// 캠페인 폼 헤더의 [확정정보 수정] 버튼과 그 창. 창 안에서는 인플루언서가 [참여 확정]을
// 눌렀을 때 보게 될 창을 그대로 보면서 항목을 붙이고 고친다.
//
// 저장은 이 창이 하지 않는다 — 값은 캠페인 폼 state에 있고 캠페인 저장 시 함께 나간다.
// 그래서 [닫기] 하나뿐이고 취소/되돌리기가 없다(캠페인 폼 자체를 저장하지 않으면 아무
// 변경도 남지 않는다).
export function CampaignConfirmationFormDialog({
  value,
  onChange,
  campaignType,
  error,
  disabled = false,
}: {
  value: ExtraApplicationFieldRow[];
  onChange: (next: ExtraApplicationFieldRow[]) => void;
  campaignType: CampaignType | '';
  // 캠페인 저장 시 걸린 확정 항목 검증 오류. 폼 하단 문구만으로는 어느 질문이 문제인지
  // 알 수 없어(창이 닫혀 있다) 버튼과 창 안에도 띄운다.
  error?: string | null;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className={error ? 'border-destructive text-destructive' : undefined}
        >
          {error ? (
            <TriangleAlert className="mr-1 h-4 w-4" />
          ) : (
            <ClipboardCheck className="mr-1 h-4 w-4" />
          )}
          확정정보 수정
          {value.length > 0 && (
            <Badge variant="secondary" className="ml-1.5 px-1.5 tabular-nums">
              {value.length}
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      {/* 크기는 **실제 확정 창과 같은 상수**를 쓴다 — 두 벌로 두면 폭이 갈려
          미리보기가 거짓말을 한다(CONFIRM_DIALOG_CONTENT_CLASS 주석 참고). */}
      <DialogContent className={CONFIRM_DIALOG_CONTENT_CLASS}>
        <DialogHeader className="shrink-0 border-b p-6 pr-12 text-left">
          <DialogTitle>확정 정보 편집</DialogTitle>
          <DialogDescription>
            참여 확정 시 나타나는 양식입니다. 아래 [확정정보 필드 추가]로 받을 항목을 붙이세요. 변경
            내용은 캠페인을 저장할 때 함께 반영됩니다.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-destructive shrink-0 border-b px-6 py-3 text-sm">{error}</p>}

        <CampaignConfirmationFormBuilder
          value={value}
          onChange={onChange}
          campaignType={campaignType}
          disabled={disabled}
        />

        {/* 이 창은 트랜잭션이 아니라 캠페인 폼의 한 패널이다 — 값은 타이핑하는 즉시
            폼 state에 올라가고 [닫기]는 되돌리지 않는다. 모달 생김새 때문에 "닫으면
            취소"로 읽히므로, 실제 저장 시점을 버튼 옆에 못박아 둔다. */}
        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-4 border-t p-6 sm:justify-between">
          <p className="text-muted-foreground text-xs">
            변경 사항은 <b>캠페인을 저장</b>해야 반영됩니다.
          </p>
          <Button type="button" onClick={() => setOpen(false)}>
            확인
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
