import type { Profile } from '@prisma/client';

// 동의 대상 문서들의 시행일 중 가장 늦은 값. 문서 하단에 적힌 날짜와 맞아야 한다.
//
//   이용약관            2026-06-26  (제25조)
//   개인정보 처리방침    2026-06-08  (11. 시행일)
//   개인정보 수집·이용 동의 2026-09-22  (문서 하단)
//
// 어느 문서든 개정하면 그 날짜로 올린다. 문서보다 앞선 동의는 그 문구를 본 적이
// 없으므로 무효다.
export const TERMS_EFFECTIVE_AT = new Date('2026-09-22T00:00:00+09:00');

// 동의 항목 구성이 마지막으로 바뀐 시점.
//
// 약관 시행일과 **다른 축이다.** 약관 문구가 그대로여도 받는 항목이 늘면 이전
// 동의로는 부족하다. 실제로 2026-09-22 첫 배포 때는 이용약관·개인정보 2종만
// 받았는데, 담당 부서 확인 후 「만 14세 이상」이 필수로 추가됐다. 그 사이에
// 동의한 회원은 새 항목에 동의한 적이 없으므로 다시 받아야 한다.
//
// 값은 **이 변경을 커밋한 시각**이다. 배포는 그 뒤에 일어나므로, 새 항목으로 받은
// 동의는 전부 이 시각보다 늦어 그대로 유효하고 옛 동의만 무효가 된다. 날짜만
// 적으면(예: 다음 날 00:00) 배포 직후 동의한 사람이 하루 뒤 모달을 한 번 더 본다.
//
// 항목을 추가·변경할 때마다 이 값을 올린다. 시행일을 끌어올려 대신 쓰면 안 된다 —
// 그 값은 문서에 적힌 날짜와 묶여 있어 임의로 못 바꾼다.
export const CONSENT_ITEMS_CHANGED_AT = new Date('2026-09-22T16:06:00+09:00');

// 다시 받아야 하는 기준 시점. 둘 중 늦은 쪽을 넘긴 동의만 유효하다.
const CONSENT_VALID_SINCE = new Date(
  Math.max(TERMS_EFFECTIVE_AT.getTime(), CONSENT_ITEMS_CHANGED_AT.getTime()),
);

// 이 회원에게 동의를 (다시) 받아야 하는가.
//
// 세 경우다:
//   - 한 번도 동의를 받지 못한 계정 (컬럼 도입 이전 가입자, 동의 단계가 없던
//     카카오 가입자)
//   - 약관 개정 전에만 동의한 계정
//   - 동의 항목이 늘기 전에만 동의한 계정
//
// 온보딩을 마치지 않은 계정은 대상이 아니다 — 그쪽은 가입 절차 안에서 동의를
// 받으므로(OnboardingForm) 모달까지 겹치면 같은 걸 두 번 묻는 꼴이 된다.
//
// **관리자도 대상이 아니다.** 받는 항목이 「이용약관 · 개인정보 수집·이용 · 만 14세
// 이상」이라 서비스를 이용하는 회원을 전제로 한 문서이고, 운영자는 그 상대편이다.
// 게다가 이 모달은 Radix가 body에 pointer-events:none을 걸어 공개 화면을 통째로
// 잠그므로, 운영자가 공개 페이지를 확인하러 들어갈 때마다 아무것도 누를 수 없게 된다.
// 입점사(brand)는 그대로 둔다 — 서비스를 쓰는 쪽이고, 뺄지 여부는 법무 판단이 필요하다.
export function needsTermsConsent(
  profile: Pick<Profile, 'role' | 'onboarded' | 'termsAgreedAt' | 'deletedAt'>,
): boolean {
  if (profile.role === 'admin') return false;
  if (!profile.onboarded || profile.deletedAt) return false;
  if (!profile.termsAgreedAt) return true;
  return profile.termsAgreedAt < CONSENT_VALID_SINCE;
}
