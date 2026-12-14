// 지원건 특이사항 안내 — 운영팀·입점사가 지원자 한 명에게 개별로 보내는 안내.
//
// **notice.ts(사이트 공지사항)와 다른 도메인이다** — 저쪽은 전체 대상 게시물이고
// 이쪽은 지원건 하나에 붙는 1:1 전달이다. 파일을 나눠 두는 이유가 그것뿐이라
// 상수 이름에 NOTICE_ 접두어를 쓰되 의미를 주석으로 못박아 둔다.

// 알림톡 #{안내제목}에 그대로 실린다 — 등록본이 변수로 받는 유일한 값이라 짧게 묶는다.
// 길이를 넉넉히 주면 카카오에서 잘려 문장이 끊긴 채로 나간다.
export const APPLICATION_NOTICE_TITLE_MAX_LENGTH = 40;
// 본문은 앱에서만 읽으므로 알림톡 제한과 무관하다. 1:1 문의 답변과 같은 눈금.
export const APPLICATION_NOTICE_BODY_MAX_LENGTH = 1000;

// 인플루언서에게 내리는 안내 한 건. **actorName을 싣지 않는다** — 개별 운영자 이름을
// 지원자에게 노출할 이유가 없고, 화면 라벨은 「운영팀 안내」로 고정한다
// (PublicApplicationChangeEntry가 byAdmin으로 이름을 지운 것과 같은 이유).
export interface PublicApplicationNoticeEntry {
  id: string;
  title: string;
  body: string;
  at: string;
}

// 어드민·입점사 상세용. 누가 보냈는지와 알림톡이 실제로 나갔는지까지 본다 —
// alimtalkSentAt이 없으면 심사 전이거나 발송이 실패한 것이라 운영자가 알아야 한다.
export interface AdminApplicationNoticeEntry extends PublicApplicationNoticeEntry {
  actorName?: string;
  alimtalkSentAt?: string;
  // 회수된(soft delete) 안내. 인플루언서 화면에서는 사라지지만 어드민에는 남는다 —
  // 시각까지 쓰지 않으므로 boolean으로 좁혀 내린다.
  retracted: boolean;
}

// 지원내역 **목록** 카드가 쓰는 요약. 본문은 담지 않는다 — 카드는 "안내가 왔다"와
// "무엇에 대한 것인가"까지만 알려주고 읽기는 상세에서 한다
// (usageFiles·contentAssetUrls를 목록 DTO에서 뺀 것과 같은 규약).
export interface ApplicationNoticeSummary {
  count: number;
  // 가장 최근 안내의 제목과 시각(ISO). 건수만으로는 카드를 훑을 때 무엇에 관한
  // 안내인지 알 수 없고, 시각이 없으면 여러 건 쌓인 카드에서 "이게 방금 온 것인지"를
  // 판단할 수 없다.
  latestTitle: string;
  latestAt: string;
}
