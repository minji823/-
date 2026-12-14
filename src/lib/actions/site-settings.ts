'use server';

import { updateTag } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { SITE_SETTING_ID, SITE_SETTINGS_TAG } from '@/lib/queries/site-settings';

export type SiteSettingActionResult = { ok: true } | { ok: false; error: string };

// 메인페이지 「캠페인 허브 이용 안내」 위젯 노출 토글. 답변 준비 전이나 점검 중에 고객에게서
// 잠시 숨기는 용도다. 꺼도 관리자 계정에는 보인다(PublicShell) — 켜기 전에 확인할 수 있게.
export async function setFaqGuideEnabledAction(enabled: boolean): Promise<SiteSettingActionResult> {
  await requireAdmin();
  await prisma.siteSetting.upsert({
    where: { id: SITE_SETTING_ID },
    create: { id: SITE_SETTING_ID, faqGuideEnabled: enabled },
    update: { faqGuideEnabled: enabled },
  });
  // Public pages are dynamic (they read the session), so purging the Data Cache
  // entry the public layout reads is enough.
  updateTag(SITE_SETTINGS_TAG); // Data Cache: getFaqGuideEnabled
  await revalidateAdminArea();
  return { ok: true };
}
