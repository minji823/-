import type { ReactNode } from 'react';

import { pageMetadata } from '@/lib/seo/metadata';

// page.tsx가 'use client'라 metadata를 export할 수 없다. 서버 레이아웃을 한 겹
// 두고 여기서 선언한다 — 화면에는 아무 영향이 없다(children 그대로 통과).
// noindex: 계정 복구 폼은 검색 결과에 뜰 이유가 없다.
export const metadata = pageMetadata({
  title: '비밀번호 재설정',
  description: '비밀번호를 재설정합니다.',
  path: '/reset-password',
  noindex: true,
});

export default function ResetPasswordLayout({ children }: { children: ReactNode }) {
  return children;
}
