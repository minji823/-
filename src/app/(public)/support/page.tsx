import { redirect } from 'next/navigation';

// 2026-06-04 회의록: 고객센터 진입 시 1:1 문의가 기본 페이지.
export default function SupportIndexPage() {
  redirect('/support/inquiry');
}
