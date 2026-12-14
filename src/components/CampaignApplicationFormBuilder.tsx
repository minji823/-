'use client';

import { ApplicationForm } from '@/components/ApplicationForm';
import type { ExtraApplicationFieldRow } from '@/components/CampaignExtraApplicationFields';
import { ExtraFieldCardList } from '@/components/ExtraFieldCardList';
import {
  EXTRA_APPLICATION_FIELD_MAX,
  type CampaignType,
  type SocialPlatform,
  type Theme,
  type VisitWindow,
} from '@/lib/domain';

// 어드민이 신청 폼을 편집하는 화면. **신청자가 보는 폼(ApplicationForm)을 그대로**
// 렌더하고, 추가 질문 자리(기본 항목 아래·동의 사항 위)에만 편집 UI를 끼워 넣는다.
//
// 폼을 흉내 내지 않고 재사용하는 이유: 라벨·필수 표시·레이아웃·타입별 분기(기자단은
// 인원을 안 받고 날짜 라벨이 다르다)가 한 곳에만 있어야 두 화면이 갈라지지 않는다.
// ApplicationForm은 preview 모드에서 fieldset으로 전체를 잠그고 제출 버튼을 감춘다.
export function CampaignApplicationFormBuilder({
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
  disabled = false,
}: {
  value: ExtraApplicationFieldRow[];
  onChange: (next: ExtraApplicationFieldRow[]) => void;
  // 신규 캠페인이면 아직 없다 — 미리보기는 제출하지 않으므로 빈 문자열로 충분하다.
  campaignId: string;
  // '' = 유형 미선택. 날짜 라벨·인원 수집 여부가 여기 걸린다.
  campaignType: CampaignType | '';
  // '' = 테마 미선택. 숙소 체험단만 이용 희망일 라벨이 달라진다(visitDateLabelNote).
  theme: Theme | '';
  collectsApplicantTime: boolean;
  requiredSocials: SocialPlatform[];
  // 편집 중인 기준인원·자사몰 링크. 미리보기의 인원 셀렉트가 실제 신청 화면과 같은
  // 범위를 보여줘야 관리자가 "몇 명까지 고를 수 있나"를 그 자리에서 확인한다.
  baseHeadcount: number;
  storeUrl: string;
  // 편집 중인 이용 가능 기간·불가일. 미리보기 달력이 실제 신청 화면과 같은 범위를
  // 보여줘야 관리자가 "고를 수 있는 날이 남았나"를 그 자리에서 확인한다.
  visitWindow: VisitWindow;
  disabled?: boolean;
}) {
  return (
    <ApplicationForm
      campaign={{
        id: campaignId,
        // 유형 미선택이면 체험단 기준으로 그린다 — 미리보기 전용이라 저장에 영향이 없다.
        campaignType: campaignType === '' ? 'sponsorship' : campaignType,
        // 테마는 고르기 전엔 아무 것으로도 대신할 수 없다 — 숙소로 가정하면 "(체크인
        // 기준)"이 붙은 채로 보여 미리보기가 거짓말을 한다. 숙소가 아닌 아무 값을
        // 넣어 괄호가 없는 상태로 그린다(고르면 곧바로 실제 라벨로 바뀐다).
        theme: theme === '' ? 'food' : theme,
        collectsApplicantTime,
        requiredSocials,
        baseHeadcount,
        // 아직 비어 있으면 넘기지 않는다 — 버튼이 빈 주소로 그려지는 것보다 없는 편이
        // 실제 화면(링크는 필수라 항상 있다)을 덜 왜곡한다.
        storeUrl: storeUrl || undefined,
        // 추가 질문은 아래 slot이 그리므로 폼 자신은 비워 둔다.
        extraApplicationFields: [],
        visitWindow,
      }}
      prefill={{ name: '홍길동', email: 'applicant@example.com' }}
      onClose={() => {}}
      preview={{
        extraFieldsSlot: (
          <ExtraFieldCardList
            value={value}
            onChange={onChange}
            max={EXTRA_APPLICATION_FIELD_MAX}
            titlePrefix="추가 질문"
            addLabel="신청정보 필드 추가"
            heading="추가 질문"
            hint="신청자에게 보이는 그대로입니다. [편집]/[미리보기]로 전환하고, 손잡이를 끌어 순서를 바꿉니다."
            disabled={disabled}
          />
        ),
      }}
    />
  );
}
