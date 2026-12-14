import {
  getChangeRequestNotifications,
  getConfirmedCancelNotifications,
  NOTIFICATION_LIMIT,
  type ChangeRequestNotification,
  type ConfirmedCancelNotification,
} from './admin-applications';
import { getUnansweredInquiryNotifications, type InquiryNotification } from './inquiries';

// 헤더 🔔 한 곳에서 모아 보는 "운영자가 처리해야 할 것".
//
// 종류는 셋이다 — 확정 이후 취소 · 일정 변경 요청 · 1:1 문의 신규 등록.
// 리턴 검수는 2026-11-03에 뺐다(사용자 결정). 검수 대기 건은 지원자 목록의
// `리턴 검토 필요` 빠른 필터(`?review=1`)에서 모아 본다.
//
// **종류를 한 줄기로 섞어 보여준다**(2026-09-18). 예전에는 종류별 섹션으로 나눠
// 각각 스크롤했는데, 종류가 늘자 (1) 섹션마다 8건씩만 보여 치워야 할 것을
// 다 볼 수 없었고, (2) 섹션 안 스크롤과 팝오버 바깥 스크롤이 겹쳐 지금 무엇을
// 움직이는지 알기 어려웠다. 줄마다 종류 라벨을 달면 섞여도 읽을 수 있다.
//
// **「확인완료」를 눌러야만 목록에서 빠진다.** 답변을 달거나 요청을 처리해도 줄은 남고,
// 결과 라벨이 붙은 채 「확인 대기」가 된다. 확정 이후 취소는 종료 상태라 도메인
// 상태가 더 바뀌지 않아 애초에 ack 말고는 치울 방법이 없는데, 다른 종류만 저절로
// 사라지면 종류마다 규칙을 외워야 한다. 무엇보다 **내가 지우지 않은 것이 사라져
// 있으면 그 목록은 할 일 목록이 아니다.**
//
// 확인 표시는 도메인 테이블의 ackedAt 컬럼에 남고 **🔔에만 작용한다** — 목록 화면의
// 필터는 ack을 보지 않아, 잘못 치운 일감이 영영 사라지지 않는다.

// 한 줄. 종류별로 보여줄 값이 달라(취소는 D-day, 일정 변경은 요청 날짜) 판별 유니온으로
// 두고 화면이 kind로 가른다 — 공통 필드로 눌러 담으면 각 종류가 판단에 필요한
// 정보를 잃는다.
export type AdminNotificationItem =
  | ({ kind: 'confirmed_cancel' } & ConfirmedCancelNotification)
  | ({ kind: 'schedule_change' } & ChangeRequestNotification)
  | ({ kind: 'inquiry' } & InquiryNotification);

export interface AdminNotifications {
  // 정렬이 끝난 한 줄기. 화면은 이 배열만 그린다.
  items: AdminNotificationItem[];
  // 빨간 숫자 — **아직 처리가 남은 것**(미답변·미검수·승인 전·미확인 취소).
  fresh: number;
  // 호박색 점 — 처리는 끝났고 **치우기만 남은 것**. 숫자를 붙이지 않는 이유는
  // 새 일감이 아니기 때문이다: 숫자가 계속 붙어 있으면 매번 열어보게 된다.
  inProgress: number;
  // 상한에 걸려 싣지 못한 건수. 0이 아니면 팝오버에서 하나씩 누를 일이 아니라
  // 목록에서 처리할 일이다.
  hidden: number;
}

export async function getAdminNotifications(now: Date = new Date()): Promise<AdminNotifications> {
  const [confirmedCancels, changeRequests, inquiries] = await Promise.all([
    getConfirmedCancelNotifications(now),
    getChangeRequestNotifications(now),
    getUnansweredInquiryNotifications(now),
  ]);

  const items: AdminNotificationItem[] = [
    // 취소는 처리 단계가 없다 — 운영자가 할 일은 사정을 읽고 충원을 판단하는
    // 것뿐이라, 확인 전 건은 전부 "아직 할 일이 남은 것"으로 센다.
    ...confirmedCancels.items.map((i) => ({ kind: 'confirmed_cancel', ...i }) as const),
    ...changeRequests.items.map((i) => ({ kind: 'schedule_change', ...i }) as const),
    ...inquiries.items.map((i) => ({ kind: 'inquiry', ...i }) as const),
  ];

  // **미처리가 먼저, 그 안에서 오래된 순.**
  //
  // 순수 시간순으로 두면 방금 답변을 끝낸 줄(확인 대기)이 며칠 묵은 미답변 문의
  // 위에 앉는다 — 할 일 목록에서 아직 할 일이 아래로 가라앉으면 안 된다. 같은
  // 그룹 안에서 오래된 것을 위로 두는 규칙은 종류별로 나뉘어 있던 때와 같다.
  items.sort((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1;
    return a.notifiedAt.localeCompare(b.notifiedAt);
  });

  const fresh = confirmedCancels.pending + changeRequests.open + inquiries.open;
  const inProgress = changeRequests.awaitingAck + inquiries.awaitingAck;

  return {
    items: items.slice(0, NOTIFICATION_LIMIT),
    fresh,
    inProgress,
    hidden: Math.max(0, items.length - NOTIFICATION_LIMIT),
  };
}

// 취소에는 open 필드가 없다 — 처리 단계가 없어 확인 전이면 늘 할 일이다.
function isOpen(item: AdminNotificationItem): boolean {
  return item.kind === 'confirmed_cancel' ? true : item.open;
}
