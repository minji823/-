'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { Button } from './ui/button';
import { Separator } from './ui/separator';

// Demo footer. The production site lists its legal business details here; the
// demo has no legal entity, so it shows a portfolio notice instead.
export function PublicFooter() {
  const t = useTranslations();

  return (
    <footer className="border-border bg-card border-t">
      {/* Vertical flex stack: content → Separator → copyright. The divider is a
          real element (Separator), not a border-top hack, and the gap-5/6 gives
          symmetric spacing around it. */}
      <div className="container mx-auto flex flex-col gap-2.5 px-4 py-10 md:gap-6">
        <div className="text-muted-foreground space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
              <Link href="/terms">{t('nav.terms')}</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
              <Link href="/privacy">{t('nav.privacy')}</Link>
            </Button>
          </div>
          <p className="px-3 pt-2 leading-relaxed whitespace-pre-line">{t('footer.disclaimer')}</p>
        </div>

        <Separator />

        <p className="text-muted-foreground px-3 text-xs">{t('footer.copyright')}</p>
      </div>
    </footer>
  );
}
