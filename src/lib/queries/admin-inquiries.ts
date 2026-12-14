// 어드민 1:1 문의 목록·상세 조회. 사용자 쿼리(queries/inquiries.ts)와 분리한
// 이유는 admin-campaigns / admin-applications와 같다 — 목록 필터·정렬·페이지네이션
// 규칙과 어드민 전용 필드(작성자 연락 정보, 삭제 시각)가 사용자 경로로 새면
// 안 된다.

import type { Prisma } from '@prisma/client';

import { totalPagesFor } from '@/lib/admin-list-params';
import {
  parseInquiryAttachments,
  type ApplicationStatus,
  type Inquiry,
  type InquiryCategory,
  type InquiryReplyTemplateView,
  type InquiryResolution,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 목록은 상태로 3분할한다. "전체" 탭을 두지 않는 이유는 셋의 용도가 서로 다르기
// 때문이다 — 답변대기는 처리할 작업 큐, 답변완료는 이력 조회, 삭제됨은 복구용.
export type InquiryTab = 'pending' | 'answered' | 'deleted';
export const INQUIRY_TABS: readonly InquiryTab[] = ['pending', 'answered', 'deleted'] as const;
export const DEFAULT_INQUIRY_TAB: InquiryTab = 'pending';

export const INQUIRY_TAB_LABEL: Record<InquiryTab, string> = {
  pending: '답변 대기',
  answered: '답변 완료',
  deleted: '삭제됨',
};

// 접수일 한 컬럼만 정렬한다. 담당 부서가 요구한 건 "오래된 접수일부터 순차
// 답변"이고, 나머지 컬럼(분류·작성자)은 정렬해서 얻을 게 없다.
export type InquirySort = 'created_asc' | 'created_desc';
export const INQUIRY_SORTS: readonly InquirySort[] = ['created_asc', 'created_desc'] as const;

// 탭마다 기본 정렬이 다르다 — 답변대기는 처리 순서(오래된 순)가 곧 업무 순서고,
// 답변완료·삭제됨은 최근 처리한 게 위에 오는 게 이력 조회에 맞다.
export function defaultInquirySort(tab: InquiryTab): InquirySort {
  return tab === 'pending' ? 'created_asc' : 'created_desc';
}

export function inquirySortLabel(sort: InquirySort): string {
  return sort === 'created_asc' ? '오래된 순' : '최신순';
}

export function nextInquirySort(sort: InquirySort): InquirySort {
  return sort === 'created_asc' ? 'created_desc' : 'created_asc';
}

export interface AdminInquiryFilters {
  tab: InquiryTab;
  sort: InquirySort;
}

export function buildInquiryWhere(tab: InquiryTab): Prisma.InquiryWhereInput {
  switch (tab) {
    case 'pending':
      return { deletedAt: null, repliedAt: null };
    case 'answered':
      return { deletedAt: null, repliedAt: { not: null } };
    case 'deleted':
      return { deletedAt: { not: null } };
  }
}

// id tiebreaker는 페이지네이션 안정성 때문에 필요하다 — 같은 날 접수된 문의가
// 페이지 경계에 걸치면 순서가 흔들려 같은 행이 두 페이지에 보이거나 빠진다
// (buildApplicationOrderBy와 같은 이유).
export function buildInquiryOrderBy(sort: InquirySort): Prisma.InquiryOrderByWithRelationInput[] {
  const direction = sort === 'created_asc' ? 'asc' : 'desc';
  return [{ createdAt: direction }, { id: 'asc' }];
}

// 목록 한 줄이 그리는 것만. 본문 전문과 첨부 JSON을 전 행에 실어 보내면 문의가
// 쌓일수록 페이지 페이로드가 선형으로 커진다 — 미리보기는 한 줄만 보여준다.
const BODY_PREVIEW_LENGTH = 120;

export interface AdminInquiryListRow {
  id: string;
  category: InquiryCategory;
  title: string;
  bodyPreview: string;
  authorName: string;
  authorEmail: string;
  createdAt: string;
  // 닫힌 시각(실답변이든 완료처리든). resolution이 있으면 완료처리, 없으면
  // 실답변이다 — 둘은 상호 배타라 목록에서 replyBody를 따로 실을 필요가 없다.
  repliedAt?: string;
  resolution?: InquiryResolution;
  deletedAt?: string;
  // 지원내역이 연결된 문의 — 일정·취소처럼 시간이 걸린 건이라 눈에 띄어야 한다.
  linked: boolean;
}

export interface AdminInquiryTabCounts {
  pending: number;
  answered: number;
  deleted: number;
}

export interface AdminInquiryListResult {
  rows: AdminInquiryListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: AdminInquiryTabCounts;
}

const LIST_SELECT = {
  id: true,
  category: true,
  title: true,
  body: true,
  createdAt: true,
  repliedAt: true,
  resolution: true,
  deletedAt: true,
  applicationId: true,
  author: { select: { name: true, email: true } },
} satisfies Prisma.InquirySelect;

type ListRow = Prisma.InquiryGetPayload<{ select: typeof LIST_SELECT }>;

function toListRow(row: ListRow): AdminInquiryListRow {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    bodyPreview: row.body.slice(0, BODY_PREVIEW_LENGTH),
    authorName: row.author.name,
    authorEmail: row.author.email,
    createdAt: row.createdAt.toISOString(),
    repliedAt: row.repliedAt?.toISOString(),
    resolution: row.resolution ?? undefined,
    deletedAt: row.deletedAt?.toISOString(),
    linked: row.applicationId !== null,
  };
}

export async function getAdminInquiries(
  filters: AdminInquiryFilters,
  pagination: { page: number; pageSize: number },
): Promise<AdminInquiryListResult> {
  const where = buildInquiryWhere(filters.tab);

  // 탭 라벨의 건수 배지 — 처리할 게 남았는지 탭을 옮겨 보지 않고 알 수 있어야
  // 한다. where가 서로 겹치지 않아 groupBy로는 안 나오므로 count 3회.
  const [total, counts] = await Promise.all([
    prisma.inquiry.count({ where }),
    Promise.all(
      INQUIRY_TABS.map((tab) => prisma.inquiry.count({ where: buildInquiryWhere(tab) })),
    ).then(([pending, answered, deleted]) => ({ pending, answered, deleted })),
  ]);

  const totalPages = totalPagesFor(total, pagination.pageSize);
  // ?page=99를 손으로 넣거나 필터를 좁혀 페이지가 사라졌을 때 빈 화면 대신
  // 마지막 페이지를 보여준다.
  const page = Math.min(Math.max(1, pagination.page), totalPages);

  const rows = await prisma.inquiry.findMany({
    where,
    orderBy: buildInquiryOrderBy(filters.sort),
    skip: (page - 1) * pagination.pageSize,
    take: pagination.pageSize,
    select: LIST_SELECT,
  });

  return {
    rows: rows.map(toListRow),
    total,
    page,
    pageSize: pagination.pageSize,
    totalPages,
    counts,
  };
}

// 엑셀(CSV) 다운로드 범위 (2026-11-06 운영 요청). 목록 탭과 달리 「전체」가 있다 —
// FAQ·반복 문의 분석용 자료라 답변 대기와 답변 완료를 한 파일로 받는 게 기본
// 용도다. 삭제됨은 범위에 없다(관리 화면에서 치운 건이라 분석 대상이 아니다).
export type InquiryExportScope = 'pending' | 'answered' | 'all';
export const INQUIRY_EXPORT_SCOPES: readonly InquiryExportScope[] = [
  'pending',
  'answered',
  'all',
] as const;

export const INQUIRY_EXPORT_SCOPE_LABEL: Record<InquiryExportScope, string> = {
  pending: '답변 대기',
  answered: '답변 완료',
  all: '전체',
};

function buildInquiryExportWhere(scope: InquiryExportScope): Prisma.InquiryWhereInput {
  return scope === 'all' ? { deletedAt: null } : buildInquiryWhere(scope);
}

// 다운로드 한 줄. 작성자(이름·이메일)는 싣지 않는다 — 분석용 자료라 필요 없고,
// 파일은 한 번 내려받으면 메신저·드라이브로 돌기 쉬워 개인정보를 넣지 않는다.
// 첨부·연결 지원내역도 범위 밖이라 select하지 않는다.
const EXPORT_SELECT = {
  category: true,
  title: true,
  body: true,
  replyBody: true,
  resolution: true,
  resolutionNote: true,
  repliedAt: true,
  createdAt: true,
} satisfies Prisma.InquirySelect;

export type AdminInquiryExportRow = Prisma.InquiryGetPayload<{ select: typeof EXPORT_SELECT }>;

// 페이지 나누기 없이 범위 전체를 등록일 최신순으로 내린다. id tiebreaker는 같은
// 시각 접수 건의 순서를 내려받을 때마다 같게 하려는 것이다.
export async function getAdminInquiriesForExport(
  scope: InquiryExportScope,
): Promise<AdminInquiryExportRow[]> {
  return prisma.inquiry.findMany({
    where: buildInquiryExportWhere(scope),
    orderBy: buildInquiryOrderBy('created_desc'),
    select: EXPORT_SELECT,
  });
}

// 상세는 어드민 전용 필드까지 싣는다. 삭제된 건도 조회된다 — 삭제됨 탭에서
// 내용을 열어 보지 않으면 복구할지 판단할 수 없다.
export interface AdminInquiryRow extends Inquiry {
  authorName: string;
  authorEmail: string;
  deletedAt?: string;
  // 마이페이지 "1:1 문의하기"로 접수된 건에만 붙는다. 운영자가 본문의 캠페인명을
  // 읽고 지원내역을 찾아 헤매지 않도록, 상세에서 바로 이동할 수 있게 한다.
  linkedApplication?: {
    id: string;
    campaignId: string;
    campaignTitle: string;
    visitDate: string;
    status: ApplicationStatus;
  };
}

const LINKED_APPLICATION_SELECT = {
  select: {
    id: true,
    campaignId: true,
    visitDate: true,
    status: true,
    campaign: { select: { titleKo: true } },
  },
} as const;

type LinkedApplicationRow = {
  id: string;
  campaignId: string;
  visitDate: Date;
  status: ApplicationStatus;
  campaign: { titleKo: string };
} | null;

function toLinkedApplication(row: LinkedApplicationRow): AdminInquiryRow['linkedApplication'] {
  if (!row) return undefined;
  return {
    id: row.id,
    campaignId: row.campaignId,
    // 어드민 화면은 한국어 전용이라 ko 제목을 그대로 쓴다.
    campaignTitle: row.campaign.titleKo,
    visitDate: row.visitDate.toISOString().slice(0, 10),
    status: row.status,
  };
}

export async function getAdminInquiry(id: string): Promise<AdminInquiryRow | null> {
  const row = await prisma.inquiry.findUnique({
    where: { id },
    include: {
      author: { select: { name: true, email: true } },
      application: LINKED_APPLICATION_SELECT,
    },
  });
  if (!row) return null;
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
    repliedAt: row.repliedAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    authorName: row.author.name,
    authorEmail: row.author.email,
    deletedAt: row.deletedAt?.toISOString(),
    linkedApplication: toLinkedApplication(row.application),
  };
}

// 답변 템플릿 전체(운영팀 공용). 메뉴에서 이름으로 찾으므로 제목순으로 내린다 —
// 등록순이면 개수가 늘수록 원하는 걸 찾기 어려워진다.
export async function listInquiryReplyTemplates(): Promise<InquiryReplyTemplateView[]> {
  return prisma.inquiryReplyTemplate.findMany({
    select: { id: true, title: true, body: true },
    orderBy: [{ title: 'asc' }, { createdAt: 'asc' }],
  });
}
