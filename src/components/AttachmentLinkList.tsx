'use client';

import { Download, Paperclip } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';

import type { AttachmentFile } from '@/components/AttachmentField';
import { Button } from '@/components/ui/button';
import { formatFileSize } from '@/lib/domain';
import { downloadFile } from '@/lib/download-file';

// 첨부 목록(읽기 전용). 리턴 정산 서류·상단 노출 캡쳐·신청/확정 커스텀 필드·관리자가
// 전달한 이용 정보가 함께 쓴다. 비공개 버킷에 있어 링크를 미리 박아둘 수 없고, 누르는
// 시점에 서버가 권한을 확인하고 짧은 서명 URL을 발급한다 — **버킷마다 그 액션이 다르므로
// createUrl을 prop으로 받는다.**
//
// next/image로 미리보기를 그리지 않는다: images.remotePatterns가 공개 경로
// (/storage/v1/object/public/**)만 허용하고 서명 URL은 /sign/… 이라 렌더되지 않는다.
export function AttachmentLinkList<T extends AttachmentFile>({
  applicationId,
  items,
  labelOf,
  createUrl,
  download = false,
}: {
  applicationId: string;
  items: readonly T[];
  // 파일명 앞에 붙는 종류 이름. 검수자는 "통장 사본이 왔나"를 먼저 본다.
  labelOf: (item: T) => string;
  createUrl: (
    applicationId: string,
    path: string,
  ) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  // 열지 말고 **내려받게** 한다. 검수용 첨부는 훑어보는 게 목적이라 새 탭이 맞지만,
  // 전달받은 이용권은 손에 파일로 쥐는 게 목적이다(현장에서 보여줘야 한다).
  // 서명 URL은 크로스 오리진이라 <a download>가 무시되므로 downloadFile로 받는다.
  download?: boolean;
}) {
  const [pending, startTransition] = useTransition();

  if (items.length === 0) return null;

  // 한 건 내려받기. 실패 **사유**를 돌려준다(성공이면 null) — 여러 건을 연달아 돌 때
  // 건마다 토스트를 띄우면 화면이 덮이므로, 묶어서 셀 수 있게 값으로 넘긴다.
  const downloadOne = async (item: T): Promise<string | null> => {
    const result = await createUrl(applicationId, item.path);
    if (!result.ok) return result.error;
    try {
      await downloadFile(result.url, item.name);
      return null;
    } catch {
      return '파일을 내려받지 못했습니다. 잠시 후 다시 시도해주세요.';
    }
  };

  const onOpen = (item: T) => {
    startTransition(async () => {
      if (download) {
        const error = await downloadOne(item);
        if (error) toast.error(error);
        return;
      }
      const result = await createUrl(applicationId, item.path);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      // noopener — 서명 URL 탭이 이쪽 window를 참조하지 못하게 한다.
      window.open(result.url, '_blank', 'noopener,noreferrer');
    });
  };

  // **순차로 돈다.** 서명 URL을 건마다 새로 발급받아야 하고, 브라우저가 동시다발
  // 다운로드를 차단하기도 한다(콘텐츠 작성용 사진의 「전체 다운로드」와 같은 방식).
  const onDownloadAll = () => {
    startTransition(async () => {
      let failed = 0;
      for (const item of items) {
        if (await downloadOne(item)) failed += 1;
      }
      if (failed > 0) {
        toast.error(`${failed}개를 내려받지 못했습니다. 잠시 후 다시 시도해주세요.`);
      }
    });
  };

  return (
    <div className="space-y-1.5">
      {/* 한 개뿐이면 아래 줄을 누르는 것과 같아 띄우지 않는다. */}

      <ul className="space-y-1">
        {items.map((d) => (
          <li key={d.path}>
            <Button
              type="button"
              variant="outline"
              className="h-auto w-full justify-start gap-2 px-3 py-2 text-sm font-normal"
              onClick={() => onOpen(d)}
              disabled={pending}
            >
              {download ? (
                <Download className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
              ) : (
                <Paperclip className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
              )}
              <span className="shrink-0 font-medium">{labelOf(d)}</span>
              <span className="text-muted-foreground min-w-0 flex-1 truncate text-left">
                {d.name}
              </span>
              <span className="text-muted-foreground shrink-0 text-xs">
                {formatFileSize(d.size)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      {download && items.length > 1 && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onDownloadAll}
          >
            <Download className="mr-1 h-4 w-4" />
            {pending ? '다운로드 중…' : `모두 다운로드 (${items.length}개)`}
          </Button>
        </div>
      )}
    </div>
  );
}
