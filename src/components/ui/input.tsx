import * as React from 'react';

import { cn } from './utils';

function Input({ className, type, onWheel, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      onWheel={(e) => {
        onWheel?.(e);
        // 숫자 칸 위에서 휠을 굴리면 브라우저 기본 동작이 **값을 바꾼다** — 페이지를
        // 스크롤하려던 사람이 모집 인원을 10에서 3으로 바꿔 놓고도 모른다.
        // 포커스가 있을 때만 일어나는 동작이라, 그때만 포커스를 떼서 막는다
        // (페이지 스크롤은 그대로 굴러간다 — preventDefault는 그것까지 멈춘다).
        if (e.currentTarget.type === 'number' && document.activeElement === e.currentTarget) {
          e.currentTarget.blur();
        }
      }}
      className={cn(
        'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input bg-input-background flex h-9 w-full min-w-0 rounded-md border px-3 py-1 text-base transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
