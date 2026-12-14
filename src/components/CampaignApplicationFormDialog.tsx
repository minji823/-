'use client';

import { ClipboardList, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { CampaignApplicationFormBuilder } from '@/components/CampaignApplicationFormBuilder';
import type { ExtraApplicationFieldRow } from '@/components/CampaignExtraApplicationFields';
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
import type { CampaignType, SocialPlatform, Theme, VisitWindow } from '@/lib/domain';

// 캠페인 폼 헤더의 [신청정보 수정] 버튼과 그 창. 창 안에서는 신청자가 보게 될 폼을
// 그대로 보면서 추가 질문을 붙이고 고친다(CampaignApplicationFormBuilder).
//
// 저장은 이 창이 하지 않는다 — 값은 캠페인 폼 state에 있고 캠페인 저장 시 함께 나간다.
// 그래서 [닫기] 하나뿐이고 취소/되돌리기가 없다(캠페인 폼 자체를 저장하지 않으면 아무
// 변경도 남지 않는다).
export function CampaignApplicationFormDialog({
  value,
  onChange,
  campaignId,
  campaignType,
  theme,
  collectsApplicantTime,
  requiredSocials,
  baseHeadcount,
  storeUrl,
  visitWindow,
  error,
  disabled = false,
}: {
  value: ExtraApplicationFieldRow[];
  onChange: (next: ExtraApplicationFieldRow[]) => void;
  // 신규 캠페인이면 아직 없다 — 미리보기는 제출하지 않으므로 빈 문자열이어도 된다.
  campaignId: string;
  campaignType: CampaignType | '';
  // '' = 테마 미선택. 숙소 체험단이면 이용 희망일 라벨에 "(체크인 기준)"이 붙는다.
  theme: Theme | '';
  collectsApplicantTime: boolean;
  requiredSocials: SocialPlatform[];
  // 편집 중인 기준인원·자사몰 링크. 미리보기의 인원 셀렉트 범위와 「추가인원
  // 예약하기」가 이 값을 그대로 쓴다.
  baseHeadcount: number;
  storeUrl: string;
  visitWindow: VisitWindow;
  // 캠페인 저장 시 걸린 추가 질문 검증 오류. 폼 하단 문구만으로는 어느 질문이 문제인지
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
            <ClipboardList className="mr-1 h-4 w-4" />
          )}
          신청정보 수정
          {value.length > 0 && (
            <Badge variant="secondary" className="ml-1.5 px-1.5 tabular-nums">
              {value.length}
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      {/* 크기는 실제 신청 모달(CampaignDetailView)과 **같은 클래스**를 쓴다 — 이 창의
          목적이 "신청자가 보는 그대로"라 폭이 다르면 줄바꿈이 달라져 미리보기가 거짓말을
          한다. 모바일 전체화면 · sm+ 가운데 카드형.
          `max-w-3xl` 같은 비반응형 유틸은 쓰지 않는다: DialogContent 기본 클래스 끝의
          `sm:max-w-lg`와 tailwind-merge가 서로 다른 그룹으로 봐서 병합되지 않고, sm 이상에서
          기본값이 이겨 오히려 좁아진다. 반드시 `sm:` 변형으로 덮어써야 한다.
          질문이 늘면 창이 길어지므로 본문만 스크롤시킨다 — 머리말·닫기는 고정. */}
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] max-w-none flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-lg">
        <DialogHeader className="shrink-0 border-b p-6 pr-12 text-left">
          <DialogTitle>신청 폼 편집</DialogTitle>
          <DialogDescription>
            신청자에게 보이는 화면입니다. 아래 [신청정보 필드 추가]로 물어볼 항목을 붙이세요. 변경
            내용은 캠페인을 저장할 때 함께 반영됩니다.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-destructive shrink-0 border-b px-6 py-3 text-sm">{error}</p>}

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <CampaignApplicationFormBuilder
            value={value}
            onChange={onChange}
            campaignId={campaignId}
            campaignType={campaignType}
            theme={theme}
            collectsApplicantTime={collectsApplicantTime}
            requiredSocials={requiredSocials}
            baseHeadcount={baseHeadcount}
            storeUrl={storeUrl}
            visitWindow={visitWindow}
            disabled={disabled}
          />
        </div>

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
