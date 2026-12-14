import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { MarkdownContent } from '@/components/MarkdownContent';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '개인정보 처리방침',
  description: '캠페인 허브가 수집·이용하는 개인정보의 항목과 처리 방침을 안내합니다.',
  path: '/privacy',
});

export default async function PrivacyPage() {
  const md = await readFile(path.join(process.cwd(), 'content/privacy.md'), 'utf-8');
  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <MarkdownContent>{md}</MarkdownContent>
    </div>
  );
}
