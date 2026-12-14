'use client';

import { Copy } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  cancelBlogOwnershipCodeAction,
  issueBlogOwnershipCodeAction,
  verifyBlogOwnershipAction,
} from '@/lib/actions/blog-ownership';
import { BLOG_OWNERSHIP_CODE_TTL_MS } from '@/lib/domain';
import type { BlogOwnershipStatus } from '@/lib/queries/me';

// 네이버 블로그 소유권 인증 UI. 코드 발급 → 사용자가 소개란/공개 글에 삽입 →
// 인증 확인. 인증 완료 시 이름 옆 인증 뱃지가 부여된다(타인 계정 도용 방지).
// blogSaved=false(미저장/수정 중)면 먼저 URL 저장을 안내한다.
//
// 코드에는 수명이 있다(10분). 만료된 코드를 계속 띄워 두면 쓸 수도 없는 값이
// 화면만 차지하므로, 서버가 만료된 건을 아예 'none'으로 내려주고(getMyProfileInfo)
// 화면은 열려 있는 동안에도 남은 시간을 세다가 0이 되면 스스로 발급 전으로
// 돌아간다 — 새로고침해야 정리되면 그 사이에 [인증 확인]을 눌러 실패하게 된다.
export function BlogOwnershipSection({
  initial,
  blogSaved,
}: {
  initial: BlogOwnershipStatus;
  blogSaved: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial.status);
  const [code, setCode] = useState(initial.code);
  const [expiresAt, setExpiresAt] = useState<number | null>(
    initial.expiresAt ? Date.parse(initial.expiresAt) : null,
  );
  const [issuing, startIssue] = useTransition();
  const [verifying, startVerify] = useTransition();
  const [cancelling, startCancel] = useTransition();
  // 남은 밀리초. 1초마다 갱신해 버튼 옆 카운트다운을 그린다.
  const [remainMs, setRemainMs] = useState(() => (expiresAt ? expiresAt - Date.now() : 0));

  useEffect(() => {
    if (status !== 'pending' || expiresAt === null) return;
    const tick = () => {
      const left = expiresAt - Date.now();
      setRemainMs(left);
      // 만료되면 더 셀 이유가 없다.
      if (left <= 0) clearInterval(id);
    };
    const id = setInterval(tick, 1000);
    tick();
    return () => clearInterval(id);
  }, [status, expiresAt]);

  // 만료는 **파생값**이다 — 따로 state로 복사해 effect에서 되돌리면 렌더가 한 번
  // 더 돌고(그 사이 죽은 코드가 보인다) 서버 데이터와 두 벌이 된다. 서버도 이미
  // 만료된 건을 'none'으로 내려주므로 다음 새로고침과 어긋나지 않는다.
  const expired = expiresAt !== null && remainMs <= 0;
  const shown = status === 'pending' && expired ? 'none' : status;

  // 인증 완료 시 별도 텍스트를 두지 않는다 — 블로그 정보 우측의 초록 "인증됨"이
  // 상태를 보여준다.
  if (shown === 'verified') return null;

  if (!blogSaved) {
    return (
      <p className="text-muted-foreground text-sm">
        블로그 URL을 저장하면 소유권 인증을 진행할 수 있습니다.
      </p>
    );
  }

  const onIssue = () => {
    startIssue(async () => {
      const result = await issueBlogOwnershipCodeAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setCode(result.code);
      setStatus('pending');
      setExpiresAt(Date.now() + BLOG_OWNERSHIP_CODE_TTL_MS);
      toast.success('인증 코드를 발급했습니다.');
    });
  };

  const onVerify = () => {
    startVerify(async () => {
      const result = await verifyBlogOwnershipAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setStatus('verified');
      toast.success('블로그 소유권이 인증되었습니다.');
      // 이름 옆 인증 뱃지·우측 "인증됨"은 서버 데이터에서 온다.
      router.refresh();
    });
  };

  const onCancel = () => {
    startCancel(async () => {
      const result = await cancelBlogOwnershipCodeAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setStatus('none');
      setCode(null);
      setExpiresAt(null);
      toast.success('인증을 취소했습니다.');
    });
  };

  const onCopy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code).then(
      () => toast.success('코드를 복사했습니다.'),
      () => toast.error('복사에 실패했습니다.'),
    );
  };

  const busy = issuing || verifying || cancelling;

  return (
    <div className="border-muted-foreground/20 space-y-3 rounded-md border p-3">
      <div className="text-sm font-medium">블로그 소유권 인증</div>

      {shown === 'none' || !code ? (
        <>
          <p className="text-muted-foreground text-sm">
            본인 블로그임을 확인하기 위해 인증 코드를 발급받아 블로그 소개란 또는 공개 글에 넣어
            주세요. 인증 후 이름 옆에 인증 뱃지가 표시됩니다.
          </p>
          <Button size="sm" onClick={onIssue} disabled={busy}>
            {issuing ? '발급 중…' : '인증 코드 발급'}
          </Button>
        </>
      ) : (
        <>
          <div className="space-y-1 text-sm">
            <p className="text-muted-foreground">
              아래 코드를 블로그 <strong>소개란</strong> 또는 <strong>공개 글</strong>에 넣은 뒤
              [인증 확인]을 눌러주세요. (비공개 글은 인식되지 않습니다)
            </p>
            <div className="flex items-center gap-2">
              <code className="bg-muted rounded px-2 py-1 font-mono text-sm">{code}</code>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onCopy}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <span className="text-muted-foreground text-xs">
                {formatRemain(remainMs)} 후 만료
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={onVerify} disabled={busy}>
              {verifying ? '확인 중…' : '인증 확인'}
            </Button>
            <Button size="sm" variant="outline" onClick={onIssue} disabled={busy}>
              코드 재발급
            </Button>
            {/* 마음을 바꿨을 때 만료를 기다리지 않고 바로 접는 길. */}
            <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
              {cancelling ? '취소 중…' : '취소'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// 남은 시간을 "12분 34초" / "45초"로. 음수는 0으로 본다(만료 직전 렌더 경합).
function formatRemain(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return min > 0 ? `${min}분 ${sec}초` : `${sec}초`;
}
