import type { Inquiry as DbInquiry } from '@prisma/client';

import { formatElapsedKo, parseInquiryAttachments, type Inquiry } from '@/lib/domain';
import type { InquiryCategory } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

import { NOTIFICATION_LIMIT } from './admin-applications';

function toDomainInquiry(row: DbInquiry): Inquiry {
  return {
    id: row.id,
    authorId: row.authorId,
    category: row.category,
    title: row.title,
    body: row.body,
    attachments: parseInquiryAttachments(row.attachments),
    replyBody: row.replyBody ?? undefined,
    resolution: row.resolution ?? undefined,
    resolutionNote: row.resolutionNote ?? undefined,
    repliedAt: row.repliedAt ? row.repliedAt.toISOString() : undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Inquiries by the calling profile only. Used by /support/inquiry — RLS also
// enforces this at the row level, but we filter explicitly so the Server
// Components are deterministic regardless of Prisma's connection role.
//
// deletedAt은 **의도적으로 보지 않는다** — 삭제는 어드민 목록에서만 치우는
// 동작이라, 작성자에게는 자기가 쓴 문의가 그대로 남아야 한다. 사용자에게도
// 닫힌 것으로 보여야 하는 건은 어드민이 완료처리를 따로 한다.
export async function getMyInquiries(profileId: string): Promise<Inquiry[]> {
  const rows = await prisma.inquiry.findMany({
    where: { authorId: profileId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toDomainInquiry);
}

// Single-inquiry fetch for the author's detail page. Returns null when the
// inquiry doesn't exist OR belongs to another profile — caller turns this
// into a 404. Admin lookups use getAdminInquiry instead.
export async function getMyInquiry(id: string, profileId: string): Promise<Inquiry | null> {
  const row = await prisma.inquiry.findFirst({
    where: { id, authorId: profileId },
  });
  return row ? toDomainInquiry(row) : null;
}

// 헤더 🔔 는 종류를 나누지 않고 한 줄기로 전부 보여주므로, 종류마다 다른 상한을
// 두면 「+N건」이 어디서 잘렸는지 읽을 수 없다. 상한은 admin-applications가 갖는다.

export interface InquiryNotification {
  id: string;
  authorName: string;
  category: InquiryCategory;
  title: string;
  // 지원내역이 연결된 문의 — 일정·취소처럼 시간이 걸린 건이라 먼저 눈에 띄어야 한다.
  linked: boolean;
  createdAt: string;
  // 서버에서 만든 "2시간 전" — 클라이언트 계산은 SSR 결과와 어긋난다.
  elapsed: string;
  // 아직 답변하지 않은 문의. false면 **답변은 끝났고 치우기만 남은 줄**이다.
  open: boolean;
  // 네 종류를 한 줄기로 섞어 정렬하는 공통 키(ISO). 이 종류는 접수 시각이다.
  notifiedAt: string;
}

export interface InquiryNotifications {
  // 아직 답변하지 않은 문의 — 뱃지의 빨간 숫자에 들어간다.
  open: number;
  // 답변은 끝났고 「확인완료」만 남은 문의 — 숫자 없이 점으로 알린다.
  awaitingAck: number;
  items: InquiryNotification[];
}

// 헤더 알림용. **미답변이 먼저**, 그 안에서는 오래된 순 — 최신순이면 며칠 묵은
// 문의가 아래로 가라앉아 정작 급한 건이 안 보인다.
//
// **답변해도 「확인완료」 전까지 남는다**(2026-09-18) — 네 종류가 같은 규칙을 쓴다.
// 미답변 판정은 replyBody가 아니라 **repliedAt**으로 한다: 완료처리(중복 문의 등)는
// 답변 본문 없이 문의를 닫으므로, replyBody를 보면 이미 처리한 건이 영구히 미답변으로
// 집계된다. 삭제된 건은 대상 자체가 사라진 것이라 조건에서 뺀다.
export async function getUnansweredInquiryNotifications(
  now: Date = new Date(),
): Promise<InquiryNotifications> {
  const where = { deletedAt: null, ackedAt: null } as const;

  const [rows, open, awaitingAck] = await Promise.all([
    prisma.inquiry.findMany({
      where,
      orderBy: [{ repliedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
      take: NOTIFICATION_LIMIT,
      select: {
        id: true,
        category: true,
        title: true,
        createdAt: true,
        repliedAt: true,
        applicationId: true,
        author: { select: { name: true } },
      },
    }),
    prisma.inquiry.count({ where: { ...where, repliedAt: null } }),
    prisma.inquiry.count({ where: { ...where, repliedAt: { not: null } } }),
  ]);

  return {
    open,
    awaitingAck,
    items: rows.map((row) => ({
      id: row.id,
      authorName: row.author.name,
      category: row.category,
      title: row.title,
      linked: row.applicationId !== null,
      createdAt: row.createdAt.toISOString(),
      notifiedAt: row.createdAt.toISOString(),
      elapsed: formatElapsedKo(row.createdAt, now),
      open: row.repliedAt === null,
    })),
  };
}
