// 자유 입력 텍스트의 길이 상한. 폼에 maxLength가 있어도 서버 액션은 직접 호출될 수
// 있어, 상한이 없으면 수 MB짜리 문자열이 DB·이력·알림톡·Lark 카드로 그대로 흘러간다
// (bodySizeLimit 11MB 안이면 다 받는다). 이미 상한이 있는 입력(안내 문구·특이사항·
// 지원건 메모·추가 질문 답변 등)은 각자의 상수를 쓰고, 여기는 상한이 없던 것들을 묶는다.
//
// 값은 실제 쓰임보다 넉넉하게 잡는다 — 정상 사용자가 부딪히는 제한이 아니라 남용을
// 끊는 바닥이다.

// 취소·변경·거절·반려 사유, 검수 메모, 관리자 메모, 매너 온도 조정 사유 — 한두 문단.
export const REASON_MAX_LENGTH = 1000;

// 1:1 문의.
export const INQUIRY_TITLE_MAX_LENGTH = 100;
export const INQUIRY_BODY_MAX_LENGTH = 5000;
// 관리자 답변 — 문의 본문과 같은 규모.
export const INQUIRY_REPLY_MAX_LENGTH = 5000;

// 서버 에러 문구(관리자·인플루언서 공통 한국어). 문의는 i18n 문구를 따로 쓴다.
export function tooLongMessage(label: string, max: number): string {
  return `${label}은(는) ${max.toLocaleString('ko-KR')}자 이내로 입력해주세요.`;
}
