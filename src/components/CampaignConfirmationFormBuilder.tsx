'use client';

import type { ExtraApplicationFieldRow } from '@/components/CampaignExtraApplicationFields';
import { ConfirmParticipationBody } from '@/components/ConfirmParticipationBody';
import { ExtraFieldCardList } from '@/components/ExtraFieldCardList';
import {
  applicationFieldConfig,
  EXTRA_CONFIRMATION_FIELD_MAX,
  type CampaignType,
} from '@/lib/domain';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';

// 어드민이 확정 정보를 편집하는 화면. **인플루언서가 [참여 확정]을 눌렀을 때 뜨는 창을
// 그대로** 렌더하고, 필드 자리에만 편집 UI를 끼워 넣는다 —
// CampaignApplicationFormBuilder가 신청 폼에 하는 일과 같다.
//
// 가벼운 미리보기를 따로 만들지 않는 이유: 확정 창의 고정 콘텐츠가 헤더·안내·푸터뿐이라
// 추출 비용이 그걸 새로 만드는 비용과 같고, 두 벌로 두면 폭이나 안내 순서가 갈려
// "미리보기가 거짓말을 하는" 상태가 된다.
export function CampaignConfirmationFormBuilder({
  value,
  onChange,
  campaignType,
  disabled = false,
}: {
  value: ExtraApplicationFieldRow[];
  onChange: (next: ExtraApplicationFieldRow[]) => void;
  // '' = 유형 미선택. 날짜 라벨이 여기 걸린다.
  campaignType: CampaignType | '';
  disabled?: boolean;
}) {
  const fields = applicationFieldConfig(campaignType === '' ? 'sponsorship' : campaignType);

  return (
    <ConfirmParticipationBody
      mode="confirm"
      fields={fields}
      confirmationFields={[]}
      drafts={{}}
      onChangeDrafts={() => {}}
      locale={DEFAULT_LOCALE}
      applicationId=""
      pending={false}
      error={null}
      preview={{
        extraFieldsSlot: (
          <ExtraFieldCardList
            value={value}
            onChange={onChange}
            max={EXTRA_CONFIRMATION_FIELD_MAX}
            titlePrefix="확정 항목"
            addLabel="확정정보 필드 추가"
            heading="확정 시 받을 정보"
            hint={
              <>
                인플루언서가 [참여 확정]을 누르면 이 항목들을 입력해야 확정이 완료됩니다.
                <br />
                <b>이미 확정된 지원건</b>은 새로 추가한 항목이 미입력으로 표시됩니다.
              </>
            }
            disabled={disabled}
          />
        ),
      }}
    />
  );
}
