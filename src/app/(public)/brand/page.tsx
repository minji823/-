import { getLocale } from 'next-intl/server';

import { BrandDashboardView } from '@/components/BrandDashboardView';
import { BrandRegistrationForm } from '@/components/BrandRegistrationForm';
import { requireBrand } from '@/lib/auth';
import type { Locale } from '@/lib/i18n/config';
import { getBrandDashboardData } from '@/lib/queries/brand';

export default async function BrandHomePage() {
  const profile = await requireBrand();
  const data = await getBrandDashboardData(profile.id, (await getLocale()) as Locale);

  if (!data.brand) {
    return (
      <div className="container mx-auto max-w-xl px-4 py-12">
        <BrandRegistrationForm />
      </div>
    );
  }

  return <BrandDashboardView data={data} />;
}
