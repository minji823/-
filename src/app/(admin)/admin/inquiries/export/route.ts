import { type NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth';
import { csvAttachmentHeaders, toCsv } from '@/lib/csv';
import { INQUIRY_CATEGORY_LABEL, INQUIRY_RESOLUTION_LABEL, isInquiryAnswered } from '@/lib/domain';
import { formatKstDateTime, kstToday } from '@/lib/kst';
import {
  getAdminInquiriesForExport,
  INQUIRY_EXPORT_SCOPE_LABEL,
  INQUIRY_EXPORT_SCOPES,
  type AdminInquiryExportRow,
  type InquiryExportScope,
} from '@/lib/queries/admin-inquiries';

// 1:1 문의 엑셀(CSV) 다운로드 — GET /admin/inquiries/export?scope=pending|answered|all.
// 목록 헤더의 「엑셀 다운로드」 메뉴가 링크로 연다. 파일 응답이라 Server Action이
// 아니라 Route Handler다(액션은 바이너리 응답·Content-Disposition을 못 준다).

const HEADER = ['상태', '문의 유형', '문의 제목', '문의 내용', '답변 내용', '등록일', '답변일'];

// 완료처리 건은 답변 본문이 없다(replyBody와 상호 배타). 칸을 비우면 실답변 건과
// 구분이 안 되고 「왜 닫혔는지」가 사라지므로 사유와 메모를 대신 넣는다.
function answerCell(row: AdminInquiryExportRow): string {
  if (row.replyBody) return row.replyBody;
  if (!row.resolution) return '';
  const reason = `[완료처리] ${INQUIRY_RESOLUTION_LABEL[row.resolution]}`;
  const note = row.resolutionNote?.trim();
  return note ? `${reason}\n메모: ${note}` : reason;
}

function toCells(row: AdminInquiryExportRow): string[] {
  const answered = isInquiryAnswered({ repliedAt: row.repliedAt?.toISOString() });
  return [
    answered ? '답변 완료' : '답변 대기',
    INQUIRY_CATEGORY_LABEL[row.category],
    row.title,
    row.body,
    answered ? answerCell(row) : '',
    formatKstDateTime(row.createdAt),
    row.repliedAt ? formatKstDateTime(row.repliedAt) : '',
  ];
}

function parseScope(raw: string | null): InquiryExportScope {
  return INQUIRY_EXPORT_SCOPES.find((s) => s === raw) ?? 'all';
}

export async function GET(request: NextRequest) {
  // Prisma bypasses RLS — this guard is the only thing standing between the
  // URL and every inquiry body (CLAUDE.md §권한 체크).
  await requireAdmin();

  const scope = parseScope(request.nextUrl.searchParams.get('scope'));
  const rows = await getAdminInquiriesForExport(scope);
  const csv = toCsv(HEADER, rows.map(toCells));

  const today = kstToday();
  const label = INQUIRY_EXPORT_SCOPE_LABEL[scope].replace(/\s/g, '');
  return new Response(csv, {
    headers: csvAttachmentHeaders(
      `1대1문의_${label}_${today}.csv`,
      `inquiries_${scope}_${today}.csv`,
    ),
  });
}
