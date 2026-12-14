import { AdminInquiriesView } from '@/components/AdminInquiriesView';
import { AdminInquiryExportButton } from '@/components/AdminInquiryExportButton';
import { InquiryReplyTemplateManageButton } from '@/components/InquiryReplyTemplateManageButton';
import {
  DEFAULT_PAGE_SIZE,
  parsePageSize,
  readEnumParam,
  readPageParam,
  readSortParam,
} from '@/lib/admin-list-params';
import { requireAdmin } from '@/lib/auth';
import {
  DEFAULT_INQUIRY_TAB,
  defaultInquirySort,
  getAdminInquiries,
  INQUIRY_SORTS,
  INQUIRY_TABS,
  listInquiryReplyTemplates,
  type AdminInquiryFilters,
} from '@/lib/queries/admin-inquiries';

type SearchParams = Record<string, string | string[] | undefined>;

// URL이 이 목록의 SSOT다. 탭은 readEnumParam의 'all' 중립값을 쓰지 않는다 —
// "전체" 탭이 없으므로 모르는 값은 기본 탭(답변 대기)으로 떨어진다.
function parseFilters(sp: SearchParams): AdminInquiryFilters {
  const raw = readEnumParam(sp.tab, INQUIRY_TABS);
  const tab = raw === 'all' ? DEFAULT_INQUIRY_TAB : raw;
  // 정렬 기본값이 탭마다 다르므로 fallback도 탭에서 파생한다.
  return { tab, sort: readSortParam(sp.sort, INQUIRY_SORTS, defaultInquirySort(tab)) };
}

export default async function AdminInquiriesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const [result, replyTemplates] = await Promise.all([
    getAdminInquiries(filters, {
      page: readPageParam(sp.page),
      pageSize: parsePageSize(sp.size) ?? DEFAULT_PAGE_SIZE,
    }),
    listInquiryReplyTemplates(),
  ]);

  return (
    // 페이지 헤더는 디자인 기준 폭(container), 표는 뷰 안에서 ListTableArea로
    // 더 넓은 폭을 쓴다. 상태 탭은 목록을 거르는 필터라 표 카드 안에 있다
    // (AdminInquiriesView).
    <div className="space-y-6 py-8">
      <div className="container mx-auto flex flex-wrap items-end justify-between gap-4 px-4">
        <div>
          <h2 className="mb-2">1:1 문의 관리</h2>
          <p className="text-muted-foreground text-sm">
            접수된 1:1 문의에 대한 답변을 작성해주세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminInquiryExportButton />
          {/* 답변할 문의가 없어도 템플릿을 손볼 수 있게 목록에도 입구를 둔다. */}
          <InquiryReplyTemplateManageButton initialTemplates={replyTemplates} />
        </div>
      </div>

      {/* 탭이 바뀌면 표를 새로 마운트한다 — 안 그러면 이전 탭에서 체크한
          행 선택이 남아, 화면에 보이지 않는 문의가 일괄 삭제에 끌려간다. */}
      <AdminInquiriesView key={filters.tab} result={result} filters={filters} />
    </div>
  );
}
