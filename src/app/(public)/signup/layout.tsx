import type { ReactNode } from 'react';

import { pageMetadata } from '@/lib/seo/metadata';

// page.tsx가 'use client'라 metadata를 export할 수 없다. 서버 레이아웃을 한 겹
// 두고 여기서 선언한다 — 화면에는 아무 영향이 없다(children 그대로 통과).
// 브랜드명으로 검색해 바로 로그인/가입으로 들어오는 경로라 색인은 허용한다.
export const metadata = pageMetadata({
  title: '회원가입',
  description: '캠페인 허브에 회원가입하고 베트남 여행 체험단·기자단 캠페인에 신청하세요.',
  path: '/signup',
});

export default function SignupLayout({ children }: { children: ReactNode }) {
  return children;
}
