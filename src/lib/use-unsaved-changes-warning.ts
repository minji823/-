'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

// 저장하지 않은 편집이 있는 **페이지 단위 폼**(캠페인 등록·수정)에서 화면을 벗어나려
// 할 때 되묻는다. 창 안 편집을 지키는 컨텍스트 가드는
// src/components/UnsavedChangesGuard.tsx 쪽이고, 되묻는 창(UnsavedChangesPrompt)은
// 둘이 공유한다.
//
// 이 레포의 긴 폼은 값을 전부 폼 state에 들고 있다가 제출 때 한 번에 저장한다. 그래서
// 본문을 한참 쓰다가 뒤로 가기를 누르면 통째로 사라진다 — 저장 시점을 바꾸는 대신
// (부분 저장은 초안 개념이 필요하다) 떠나기 전에 확인만 받는다.
//
// 막는 경로 네 개:
//   1. 앱 내 <a> 클릭(GNB · 「대시보드로 돌아가기」 등) → 캡처 단계에서 가로채 우리 창
//   2. 뒤로 가기 → 같은 URL의 history 엔트리를 하나 얹어 한 번 삼키고 우리 창(아래 설명)
//   3. router.push로 직접 이동하는 버튼([취소] 등) → 호출부가 requestLeave로 감싼다
//   4. 탭 닫기 · 새로고침 · 외부 사이트 이동 → beforeunload. **여기만 브라우저 기본
//      대화상자다**(문구도 브라우저가 정한다) — 문서를 실제로 내리는 경로는 앱이
//      가로챌 방법이 없다.
//
// ── 뒤로 가기를 삼키는 방식 ─────────────────────────────────────────────────
// App Router에는 라우팅을 취소하는 공식 API가 없다(react-router의 useBlocker 같은 것이
// 없고, Next 16도 Link의 onNavigate까지만 준다 — 뒤로 가기는 popstate라 대상이 아니다).
// 그래서 편집이 시작되는 순간(dirty) **같은 URL로 엔트리를 하나 push**해 둔다. 뒤로
// 가기를 누르면 원래 엔트리로 돌아오는데 URL이 같아 화면·폼 state는 그대로고, 그
// popstate에서 가드 엔트리를 다시 얹고 우리 창을 띄운다. 창이 열린 동안 또 뒤로 가기를
// 눌러도 같은 방식으로 다시 삼킨다.
//
// 엔트리를 하나 얹는 대가는 leaveTo가 갚는다 — 앱 안에서 폼을 떠날 때 replace로 가드
// 엔트리를 덮어써, 히스토리 모양이 가드가 없던 때와 같아진다(폼 엔트리가 둘로 늘지 않는다).
const GUARD_MARK = '__unsavedChangesGuard';

// 지금 서 있는 엔트리가 우리가 얹은 가드인가.
const onGuardEntry = () => !!(window.history.state as Record<string, unknown> | null)?.[GUARD_MARK];

// history.go(-2)가 범위를 벗어나 아무 일도 일어나지 않는 경우(폼이 탭의 첫 엔트리)
// 이만큼 기다린 뒤 fallbackHref로 보낸다. popstate는 비동기라 즉시 확인할 수 없다.
const HISTORY_LEAVE_FALLBACK_MS = 150;

export interface UnsavedChangesLeaveGuard {
  // 되묻는 창을 열어야 하는가. <UnsavedChangesPrompt open>에 그대로 넘긴다.
  prompting: boolean;
  setPrompting: (open: boolean) => void;
  // 창의 [저장하지 않고 나가기]. 보류해 둔 이동을 실행한다.
  confirmLeave: () => void;
  // 코드로 이동하는 버튼([취소] 등)이 감싸 쓴다. 깨끗하면 그대로 이동하고,
  // 아니면 창을 띄우고 이동을 보류한다.
  requestLeave: (leave: () => void) => void;
  // 이 폼을 떠나는 앱 내 이동. **router.push 대신 이걸 쓴다** — 저장·삭제·[취소]처럼
  // 폼을 끝내는 이동 전부. 가드 엔트리를 덮어써 히스토리를 원래 모양으로 되돌린다.
  leaveTo: (href: string) => void;
}

export function useUnsavedChangesWarning(
  dirty: boolean,
  // 뒤로 가기를 승인했는데 돌아갈 엔트리가 없을 때(새 탭에서 폼을 바로 연 경우) 보낼 곳.
  fallbackHref: string,
): UnsavedChangesLeaveGuard {
  const router = useRouter();
  const [prompting, setPrompting] = useState(false);
  // 승인되면 실제로 할 이동. 창을 띄운 경로마다 다르다(링크·뒤로 가기·버튼).
  const pendingLeave = useRef<(() => void) | null>(null);
  // 우리가 일으킨 history 이동에는 되묻지 않는다.
  const bypassPopState = useRef(false);

  const leaveTo = useCallback(
    (href: string) => {
      // 가드 엔트리에 서 있으면 replace로 그 엔트리를 없앤다. push하면 같은 URL의 폼
      // 엔트리가 둘이 되어, 목록에서 뒤로 가기를 두 번 눌러야 폼을 지나친다.
      if (onGuardEntry()) router.replace(href);
      else router.push(href);
    },
    [router],
  );

  const requestLeave = useCallback(
    (leave: () => void) => {
      if (!dirty) {
        leave();
        return;
      }
      pendingLeave.current = leave;
      setPrompting(true);
    },
    [dirty],
  );

  const confirmLeave = useCallback(() => {
    const leave = pendingLeave.current;
    pendingLeave.current = null;
    setPrompting(false);
    leave?.();
  }, []);

  // 창을 닫으면(계속 작성 · ESC · 오버레이) 보류한 이동은 버린다.
  const handleOpenChange = useCallback((open: boolean) => {
    if (!open) pendingLeave.current = null;
    setPrompting(open);
  }, []);

  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // 최신 브라우저는 preventDefault만으로 충분하지만, 구형 크롬은 returnValue를 봐야
      // 대화상자를 띄운다. 둘 다 세팅한다.
      e.preventDefault();
      e.returnValue = '';
    };

    const onClick = (e: MouseEvent) => {
      // 이미 다른 핸들러가 막았거나, 좌클릭이 아니거나, 새 탭/새 창 조합키면 넘긴다.
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href]') as
        | HTMLAnchorElement
        | null
        | undefined;
      if (!anchor) return;
      // 새 탭으로 열리거나 다운로드면 이 페이지를 떠나지 않는다.
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      // 외부 도메인은 beforeunload가 이미 잡는다 — 여기서 또 물으면 두 번 묻는다.
      if (url.origin !== window.location.origin) return;
      // 같은 페이지 안 앵커 이동은 떠나는 게 아니다.
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      // 캡처 단계에서 멈춰야 Next의 Link가 라우팅을 시작하기 전에 막힌다.
      e.preventDefault();
      e.stopPropagation();
      pendingLeave.current = () => leaveTo(`${url.pathname}${url.search}${url.hash}`);
      setPrompting(true);
    };

    const guardedPath = () => `${window.location.pathname}${window.location.search}`;
    const path = guardedPath();
    const pushGuardEntry = () => {
      // 현재 state를 그대로 물려받는다 — App Router가 popstate 때 읽는 라우터 트리가
      // 여기 들어 있어, 빼먹으면 뒤로 가기가 빈 state로 복원된다.
      window.history.pushState(
        { ...window.history.state, [GUARD_MARK]: true },
        '',
        window.location.href,
      );
    };
    // 이미 가드 엔트리에 서 있으면(편집을 되돌려 깨끗해졌다가 다시 편집한 경우)
    // 얹지 않는다 — 겹쳐 쌓이면 승인 후 go(-2)가 폼 화면으로 되돌아온다.
    if (!onGuardEntry()) pushGuardEntry();

    const onPopState = () => {
      if (bypassPopState.current) return;
      // 뒤로 가기를 여러 칸 건너뛰어(뒤로 버튼 길게 누르기) 이미 다른 화면으로 갔으면
      // 되묻지 않는다 — 여기서 pushState하면 남의 URL로 엔트리를 얹게 된다.
      if (guardedPath() !== path) return;
      pushGuardEntry();
      pendingLeave.current = () => {
        bypassPopState.current = true;
        // 가드 엔트리(현재) → 원래 엔트리 → 사용자가 가려던 화면.
        window.history.go(-2);
        // 돌아갈 엔트리가 없으면 go는 아무 일도 하지 않는다. 그대로 두면 [나가기]가
        // 먹지 않은 것처럼 보이므로 폼의 취소 목적지로 보낸다.
        window.setTimeout(() => {
          if (guardedPath() === path) router.push(fallbackHref);
        }, HISTORY_LEAVE_FALLBACK_MS);
      };
      setPrompting(true);
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty, fallbackHref, leaveTo, router]);

  return { prompting, setPrompting: handleOpenChange, confirmLeave, requestLeave, leaveTo };
}
