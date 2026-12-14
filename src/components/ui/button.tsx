import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from './utils';

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive:
          'bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60',
        outline:
          'border bg-background text-foreground hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9 rounded-md',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      // HTML의 기본값은 type="submit"이라, 폼 안에 놓인 버튼은 아무 표시가 없어도
      // 제출 버튼이 된다. 그러면 입력칸에서 Enter를 누를 때 폼의 "첫 submit 버튼"이
      // 눌리는데, 그게 의도치 않은 버튼일 수 있다 — 2026-09-18 내 정보 화면에서
      // 이메일 입력 중 Enter가 「블로그 인증 확인」을 눌렀다.
      //
      // 이 레포의 실제 제출 버튼은 전부 type="submit"을 명시하고 있으므로(암묵적
      // 제출에 기대는 폼 없음 — GnbSearch는 버튼 없이 Enter만 쓴다) 기본값을
      // 뒤집는 편이 안전하다. props보다 앞에 두어 명시적 type이 언제나 이긴다.
      // asChild면 Slot이 자식(대개 <a>)에 넘기므로 붙이지 않는다.
      {...(asChild ? {} : { type: 'button' as const })}
      {...props}
    />
  );
}

export { Button, buttonVariants };
