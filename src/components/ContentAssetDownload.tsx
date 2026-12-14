'use client';

import { Download, ImageOff } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { downloadFile, indexedFilename } from '@/lib/download-file';

// 관리자가 이 지원건에 올려준 콘텐츠 작성용 사진 (2026-08-10 회의). 인플루언서가
// 리턴 콘텐츠를 쓸 때 내려받아 쓴다. 배열 순서 = 관리자가 정한 순서.
//
// 「콘텐츠 작성 자료」 맨 앞(스폰서 배너 위)에 놓인다 — 글을 쓰는 동안 필요한 자료이고
// 제출은 다 쓴 뒤의 행동이라 실제 작업 순서와 맞춘다.
export function ContentAssetDownload({ urls }: { urls: string[] }) {
  const [pending, setPending] = useState(false);

  if (urls.length === 0) return null;

  const download = async (targets: { url: string; index: number }[]) => {
    setPending(true);
    let failed = 0;
    for (const { url, index } of targets) {
      try {
        await downloadFile(url, indexedFilename(url, '사진', index));
      } catch {
        failed += 1;
      }
    }
    setPending(false);
    if (failed > 0) {
      toast.error(`${failed}장을 내려받지 못했습니다. 잠시 후 다시 시도해주세요.`);
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">사진 다운로드</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => download(urls.map((url, index) => ({ url, index })))}
        >
          <Download className="mr-1 h-4 w-4" />
          {pending ? '다운로드 중…' : `전체 다운로드 (${urls.length}장)`}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        콘텐츠 작성에 사용할 수 있는 사진입니다. 사진을 눌러 한 장씩 내려받을 수도 있습니다.
      </p>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {urls.map((url, index) => (
          <li key={url}>
            <button
              type="button"
              onClick={() => download([{ url, index }])}
              disabled={pending}
              aria-label={`사진 ${index + 1} 다운로드`}
              className="group border-border hover:border-primary relative block w-full overflow-hidden rounded-md border disabled:opacity-50"
            >
              <Image
                src={url}
                alt={`사진 ${index + 1}`}
                width={200}
                height={112}
                className="h-28 w-full object-cover"
              />
              <span className="bg-foreground/70 text-background absolute top-1 left-1 rounded px-1.5 py-0.5 text-xs">
                {index + 1}
              </span>
              {/* 다운로드가 이 카드의 동작이라는 걸 hover에서 한 번 더 알린다. */}
              <span className="bg-foreground/0 group-hover:bg-foreground/40 absolute inset-0 flex items-center justify-center transition-colors">
                <Download className="text-background h-5 w-5 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// 사진이 아직 없을 때 리턴 대기 화면에 띄우는 안내. 관리자가 나중에 올릴 수 있어
// "없음"이 아니라 "아직"으로 읽히게 한다.
export function ContentAssetPending() {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">사진 다운로드</h3>
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <ImageOff className="h-4 w-4 shrink-0" />
        아직 등록된 사진이 없습니다. 관리자가 사진을 올리면 이 자리에서 내려받을 수 있습니다.
      </div>
    </section>
  );
}
