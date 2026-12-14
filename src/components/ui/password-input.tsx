'use client';

import { Eye, EyeOff } from 'lucide-react';
import * as React from 'react';

import { Input } from './input';
import { cn } from './utils';

// Password input with a show/hide toggle. Drop-in replacement for <Input
// type="password"> — forwards all input props and adds a trailing eye button.
function PasswordInput({ className, ...props }: React.ComponentProps<'input'>) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input type={visible ? 'text' : 'password'} className={cn('pr-9', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        tabIndex={-1}
        aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
        className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex items-center px-3"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export { PasswordInput };
