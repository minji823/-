/* eslint-disable @typescript-eslint/no-unused-vars --
   Image / emptyImg / nothingImg imports and the `type` prop feed the
   commented-out <Image> block below, which is intentionally kept for
   re-enable (see "이미지 태그 삭제 금지"). Do not delete. */
import Image from 'next/image';

import { cn } from '@/components/ui/utils';

import emptyImg from '../../public/icons/etc/empty.png';
import nothingImg from '../../public/icons/etc/nothing.png';

// 로딩이 끝났는데도 실제로 보여줄 콘텐츠가 없을 때의 대체 이미지(빈 상태).
// 로딩 중에는 Skeleton을 쓰고, 로딩 완료 후 빈 경우에만 이걸 보여준다.
// 정적 PNG라 next/image로 lazy-load·리사이즈·포맷(WebP/AVIF) 최적화를 받는다.
// 원본은 1000~1800px·수백KB~MB지만 화면엔 240px로만 쓰므로 sizes로 작은 후보를
// 받게 한다.
export function HomeEmptyState({
  message,
  type = 'empty',
  className,
}: {
  message: string;
  type?: 'empty' | 'nothing';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'bg-muted/40 text-muted-foreground flex items-center justify-center gap-3 rounded-lg border border-dashed py-15',
        className,
      )}
    >
      {/* NOTE: 이미지 태그 삭제 금지 */}
      {/* <Image
        src={type === 'empty' ? emptyImg : nothingImg}
        alt=""
        sizes="240px"
        className="h-auto max-h-60 w-auto opacity-80"
      /> */}
      <p className="pb-30 text-xl">{message}</p>
    </div>
  );
}
