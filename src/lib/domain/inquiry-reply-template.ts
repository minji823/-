// 1:1 문의 답변 템플릿 — 반복 문의에 쓰는 정형 답변(운영팀 공용, 어드민 전용).
//
// 템플릿은 답변 작성란에 **복사**될 뿐 문의와 연결되지 않는다. 그래서 템플릿을
// 고치거나 지워도 이미 등록된 답변은 바뀌지 않는다.

// 메뉴 한 줄에 들어가는 이름이라 짧게 묶는다. 본문은 답변(replyBody)과 같이 상한이 없다.
export const INQUIRY_REPLY_TEMPLATE_TITLE_MAX = 50;

export interface InquiryReplyTemplateView {
  id: string;
  title: string;
  body: string;
}
