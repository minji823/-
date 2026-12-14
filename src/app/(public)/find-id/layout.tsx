import type { ReactNode } from 'react';

import { pageMetadata } from '@/lib/seo/metadata';

// page.tsx가 'use client'라 metadata를 export할 수 없다. 서버 레이아웃을 한 겹
// 두고 여기서 선언한다 — 화면에는 아무 영향이 없다(children 그대로 통과).
// noindex: 계정 복구 폼은 검색 결과에 뜰 이유가 없다.
export const metadata = pageMetadata({
  title: '아이디 찾기',
  description: '가입한 이메일 주소를 찾습니다.',
  path: '/find-id',
  noindex: true,
});

export default function FindIdLayout({ children }: { children: ReactNode }) {
  return children;
}
