'use client';

import { Loader2 } from 'lucide-react';
import { useState, useTransition } from 'react';

import { demoLoginAction } from '@/app/(public)/login/actions';
import { Button } from '@/components/ui/button';
import { DEMO_ACCOUNTS, type DemoRole } from '@/lib/demo-accounts';

// One-click sign-in with the demo accounts — the demo has no real signup (phone
// verification codes are not sent), so this is how visitors get in.
export function DemoLoginPanel() {
  const [pendingRole, setPendingRole] = useState<DemoRole | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const signIn = (role: DemoRole) => {
    setError(null);
    setPendingRole(role);
    startTransition(async () => {
      const result = await demoLoginAction(role);
      // Success redirects away; only failures come back here.
      if (!result.ok) setError(result.error);
      setPendingRole(null);
    });
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold">데모 계정으로 둘러보기</p>
        <p className="text-muted-foreground text-xs">
          역할을 고르면 바로 로그인됩니다. 데이터는 주기적으로 초기화됩니다.
        </p>
      </div>
      <div className="grid gap-2">
        {DEMO_ACCOUNTS.map((account) => (
          <Button
            key={account.role}
            type="button"
            variant="outline"
            className="h-auto justify-start py-2.5 text-left"
            disabled={pendingRole !== null}
            onClick={() => signIn(account.role)}
          >
            <span className="flex w-full items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{account.label}</span>
                <span className="text-muted-foreground block text-xs font-normal">
                  {account.description}
                </span>
              </span>
              {pendingRole === account.role && <Loader2 className="size-4 animate-spin" />}
            </span>
          </Button>
        ))}
      </div>
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}
