import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { MarkdownContent } from '@/components/MarkdownContent';
import { pageMetadata } from '@/lib/seo/metadata';

// 가입 시 받는 「개인정보 수집 및 이용 동의」 전문. /privacy(처리방침)와 다른
// 문서다 — 처리방침은 처리 현황을 알리는 고지 문서이고, 이 문서는 동의를 받기
// 위해 수집 목적·항목·보유기간·거부 권리 네 가지를 특정한 동의서다. 가입 화면의
// 「자세히보기」가 이 페이지를 연다.
export const metadata = pageMetadata({
  title: '개인정보 수집 및 이용 동의',
  description: '회원가입 시 수집하는 개인정보의 항목과 이용 목적, 보유 기간을 안내합니다.',
  path: '/privacy-consent',
});

export default async function PrivacyConsentPage() {
  const md = await readFile(path.join(process.cwd(), 'content/privacy-consent.md'), 'utf-8');
  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <MarkdownContent>{md}</MarkdownContent>
    </div>
  );
}
