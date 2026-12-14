import { NotReadyNotice } from '@/components/NotReadyNotice';
import { requireBrand } from '@/lib/auth';

// Stub during the 1차 개편 — brands can log in and view their dashboard,
// but campaign creation isn't enabled yet. Original flow is preserved in
// git history (BrandCreateCampaignFlow + form pieces).
export default async function NewBrandCampaignPage() {
  await requireBrand();
  return (
    <NotReadyNotice
      title="캠페인 등록은 아직 준비 중입니다"
      description="입점사 캠페인 등록 기능은 곧 제공될 예정입니다. 캠페인 추가가 필요하신 경우 관리자에게 직접 문의해주세요."
    />
  );
}
