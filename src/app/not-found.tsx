'use client';

import { ArrowLeft, Compass, Home } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function NotFound() {
  const router = useRouter();

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader className="pb-2 text-center">
          <div className="bg-muted mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
            <Compass className="text-muted-foreground h-7 w-7" />
          </div>
          <CardTitle className="text-3xl font-bold">404</CardTitle>
          <CardDescription className="mt-2">
            요청하신 페이지를 찾을 수 없습니다.
            <br />
            주소가 정확한지 확인해주세요.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 pt-6 sm:flex-row">
          <Button variant="outline" className="flex-1" onClick={() => router.back()}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            이전으로
          </Button>
          <Button asChild className="flex-1">
            <Link href="/">
              <Home className="mr-2 h-4 w-4" />
              홈으로
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
