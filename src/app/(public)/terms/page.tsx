import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { MarkdownContent } from '@/components/MarkdownContent';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '이용약관',
  description: '캠페인 허브 서비스 이용약관입니다.',
  path: '/terms',
});

// Reads content/terms.md at request/build time so 법무팀이 코드 변경 없이
// 마크다운 파일만 갱신해도 페이지가 따라간다.
export default async function TermsPage() {
  const md = await readFile(path.join(process.cwd(), 'content/terms.md'), 'utf-8');
  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <MarkdownContent>{md}</MarkdownContent>
    </div>
  );
}
