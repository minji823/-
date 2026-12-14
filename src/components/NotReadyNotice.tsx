import { ArrowLeft, Clock } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Stub UI for brand-area sub-routes that aren't wired up yet. The brand
// dashboard renders normally, but anything that would mutate state (new
// campaign / applicant management) lands here until those flows ship.
export function NotReadyNotice({
  title = '준비 중인 기능입니다',
  description = '입점사 기능은 아직 개발 중입니다. 자세한 사항은 관리자에게 문의해주세요.',
  backHref = '/brand',
  backLabel = '입점사 홈으로',
}: {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="container mx-auto max-w-md px-4 py-12">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href={backHref}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          {backLabel}
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <div className="mb-2 flex items-center gap-2">
            <Clock className="text-muted-foreground h-5 w-5" />
            <CardTitle>{title}</CardTitle>
          </div>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="w-full">
            <Link href={backHref}>{backLabel}</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
