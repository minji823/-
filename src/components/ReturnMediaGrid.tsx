'use client';

import { Download, Maximize2 } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { createReturnMediaUrlsAction } from '@/lib/actions/return-media';
import { isVideoMedia, type ReturnMedia } from '@/lib/domain';
import { downloadFile } from '@/lib/download-file';

// 제출된 체험 사진·영상을 한눈에 보여준다. 인플루언서의 제출 내역과 어드민 검수
// 화면이 함께 쓴다.
//
// **AttachmentLinkList(파일명 목록)를 쓰지 않는 이유**: 서류는 "통장 사본이 왔나"를
// 확인하고 필요할 때 한 건씩 여는 자료지만, 사진·영상은 훑어보는 자료다. 스무 개를
// 한 건씩 눌러 새 탭으로 열게 하면 검수가 사실상 불가능하다.
//
// next/image는 쓸 수 없다 — images.remotePatterns가 공개 경로(/object/public/**)만
// 허용하는데 여기 URL은 서명(/object/sign/…)이다. 그래서 <img>를 직접 쓴다.
export function ReturnMediaGrid({
  applicationId,
  items,
}: {
  applicationId: string;
  items: readonly ReturnMedia[];
}) {
  // path → 서명 URL. null이면 아직 발급 전이다.
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [pending, startTransition] = useTransition();
  // 크게 보는 중인 항목. 새 창이 아니라 이 화면 안에서 연다 — 아래 openLightbox 주석 참고.
  const [preview, setPreview] = useState<ReturnMedia | null>(null);

  // 배열 참조가 아니라 **경로 문자열**을 의존성으로 쓴다 — items는 부모가 매 렌더
  // 새로 만드는 배열이라 그대로 넣으면 발급 요청이 무한히 반복된다.
  const pathKey = items.map((m) => m.path).join(',');

  useEffect(() => {
    const paths = pathKey ? pathKey.split(',') : [];
    // 빈 목록이면 발급할 것도, 상태를 바꿀 것도 없다 — 아래 렌더가 이미 null을
    // 돌려주므로 여기서 setState 하면 쓸모없는 리렌더만 생긴다.
    if (paths.length === 0) return;
    // 언마운트 뒤 setState를 막는다 — 다이얼로그를 빨리 닫으면 실제로 닿는다.
    let alive = true;
    void createReturnMediaUrlsAction(applicationId, paths).then((result) => {
      if (!alive) return;
      // 실패해도 빈 객체로 끝낸다. 아래에서 URL 없는 항목은 그리지 않으므로 화면이
      // 깨지는 대신 조용히 비어 보인다 — 검수자에게 스토리지 오류를 보여줄 이유가 없다.
      setUrls(result.ok ? result.urls : {});
    });
    return () => {
      alive = false;
    };
  }, [applicationId, pathKey]);

  if (items.length === 0) return null;

  // 서명 URL은 크로스 오리진이라 <a download>가 무시된다 — 바이트를 받아 Blob으로
  // 내려주는 공용 헬퍼를 쓴다(콘텐츠 작성용 사진·정산 서류와 같은 방식). download
  // 속성이 붙으므로 브라우저는 저장 위치를 묻지 않고 기본 다운로드 폴더에 받는다
  // (묻는다면 그 브라우저의 "각 파일의 저장 위치 확인" 설정이 켜진 것이다).
  const downloadOne = async (item: ReturnMedia): Promise<boolean> => {
    const url = urls?.[item.path];
    if (!url) return false;
    try {
      await downloadFile(url, item.name);
      return true;
    } catch {
      return false;
    }
  };

  const download = (item: ReturnMedia) => {
    startTransition(async () => {
      if (!(await downloadOne(item))) {
        // 발급 후 30분이 지나 서명이 만료된 경우가 대부분이다 — 다시 열면 새로 발급된다.
        toast.error('파일을 내려받지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.');
      }
    });
  };

  // **순차로 돈다.** 브라우저가 동시다발 다운로드를 차단하기도 한다(콘텐츠 작성용
  // 사진의 「전체 다운로드」와 같은 방식).
  const downloadAll = () => {
    startTransition(async () => {
      let failed = 0;
      for (const item of items) {
        if (!(await downloadOne(item))) failed += 1;
      }
      if (failed > 0) {
        toast.error(`${failed}개를 내려받지 못했습니다. 잠시 후 다시 시도해주세요.`);
      }
    });
  };

  return (
    <div className="space-y-2">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {items.map((item) => {
          const url = urls?.[item.path];
          const video = isVideoMedia(item.mimeType);
          return (
            <li key={item.path} className="space-y-1">
              <div className="group bg-muted relative aspect-square overflow-hidden rounded-md border">
                {/* 발급 전이거나 실패한 항목은 빈 칸으로 둔다 — 자리를 유지해야
                    이미지가 도착할 때 그리드가 튀지 않는다. */}
                {url && (
                  <>
                    {video ? (
                      // controls를 주지 않는다 — 타일 안 재생은 작아서 검수에 쓸모가 없고,
                      // 작은 네이티브 컨트롤이 아래 버튼과 겹쳐 눌린다. 대신 첫 프레임만
                      // 썸네일처럼 띄운다: #t=0.1 은 메타데이터만 받은 상태에서도 프레임을
                      // 그리게 하는 관용 기법이다(붙이지 않으면 Safari가 검은 칸을 낸다).
                      <video
                        src={`${url}#t=0.1`}
                        preload="metadata"
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element --
                         서명 URL(/object/sign/…)은 images.remotePatterns가 공개 경로만
                         허용해 next/image로 렌더되지 않는다(파일 상단 주석 참고). */
                      <img
                        src={url}
                        alt={item.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    )}

                    {/* hover가 없는 기기(태블릿 현장 검수)에서는 항상 보이게 둔다 —
                        opacity로만 숨기면 터치로는 영영 닿지 못한다. */}
                    <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/55 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                      <TileButton label="크게 보기" onClick={() => setPreview(item)}>
                        <Maximize2 className="h-4 w-4" />
                      </TileButton>
                      <TileButton
                        label="다운로드"
                        disabled={pending}
                        onClick={() => download(item)}
                      >
                        <Download className="h-4 w-4" />
                      </TileButton>
                    </div>
                  </>
                )}
              </div>
              <p className="text-muted-foreground truncate text-xs" title={item.name}>
                {item.name}
              </p>
            </li>
          );
        })}
      </ul>

      {/* 한 개뿐이면 타일의 버튼과 하는 일이 같아 띄우지 않는다. */}
      {items.length > 1 && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={downloadAll}
          >
            <Download className="mr-1 h-4 w-4" />
            {pending ? '다운로드 중…' : `모두 다운로드 (${items.length}개)`}
          </Button>
        </div>
      )}

      {/* key로 항목마다 새로 마운트한다 — 안쪽 재생 실패 표시를 effect로 지우면
          setState-in-effect가 되고, 리마운트가 같은 일을 공짜로 해 준다. */}
      <MediaLightbox
        key={preview?.path}
        item={preview}
        url={preview ? (urls?.[preview.path] ?? null) : null}
        onClose={() => setPreview(null)}
        onDownload={download}
      />
    </div>
  );
}

// 크게 보기. **새 창으로 URL을 직접 열지 않는다** — 브라우저가 최상위 탐색에서
// 재생할 수 없는 형식(아이폰이 찍는 .mov = video/quicktime이 대표적)을 만나면 그대로
// 다운로드해 버려서, 「미리보기」를 눌렀는데 파일이 받아지는 일이 생긴다.
// <video> 요소 안에서는 같은 파일이 대개 그냥 재생된다(컨테이너만 MOV이고 코덱은
// H.264/AAC인 경우가 많다). 그래도 못 여는 형식이 있으므로 onError로 안내를 띄우고
// 다운로드로 보낸다.
function MediaLightbox({
  item,
  url,
  onClose,
  onDownload,
}: {
  item: ReturnMedia | null;
  url: string | null;
  onClose: () => void;
  onDownload: (item: ReturnMedia) => void;
}) {
  // 항목이 바뀌면 부모가 key로 다시 마운트하므로 여기서 초기화할 일이 없다.
  const [failed, setFailed] = useState(false);

  if (!item) return null;
  const video = isVideoMedia(item.mimeType);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 text-base">{item.name}</DialogTitle>
          <DialogDescription className="sr-only">
            제출된 체험 {video ? '영상' : '사진'} 미리보기
          </DialogDescription>
        </DialogHeader>

        <div className="bg-muted grid max-h-[70dvh] place-items-center overflow-hidden rounded-md">
          {!url || failed ? (
            <div className="space-y-3 p-8 text-center">
              <p className="text-muted-foreground text-sm">
                {url
                  ? '이 브라우저에서 재생할 수 없는 형식입니다. 내려받아 확인해주세요.'
                  : '파일을 불러오지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.'}
              </p>
              {url && (
                <Button type="button" variant="outline" size="sm" onClick={() => onDownload(item)}>
                  <Download className="mr-1 h-4 w-4" />
                  다운로드
                </Button>
              )}
            </div>
          ) : video ? (
            <video
              src={url}
              controls
              autoPlay
              playsInline
              onError={() => setFailed(true)}
              className="max-h-[70dvh] w-full"
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- 위 그리드와 같은 이유 */
            <img
              src={url}
              alt={item.name}
              onError={() => setFailed(true)}
              className="max-h-[70dvh] w-auto object-contain"
            />
          )}
        </div>

        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={() => onDownload(item)}>
            <Download className="mr-1 h-4 w-4" />
            다운로드
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// 타일 위에 얹는 동그란 버튼. 타일이 작아(그리드 3~4열) 라벨을 넣을 자리가 없으므로
// 아이콘만 두고 이름은 aria-label·title로 준다 — 마우스에는 툴팁, 스크린리더에는 이름.
function TileButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-8 place-items-center rounded-full bg-white/90 text-neutral-900 transition-colors hover:bg-white disabled:opacity-50"
    >
      {children}
    </button>
  );
}
