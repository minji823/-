'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// 「저장하지 않은 편집을 들고 창을 떠나려 할 때 한 번 되묻는다」.
//
// 이 코드베이스의 편집 폼은 대부분 **명시적 저장**이라(자동 저장이 아니다), 오버레이
// 클릭·ESC·[닫기]로 창이 사라지면 입력한 내용이 그대로 날아간다 — 2026-08-31 지원자
// 상세의 「이용 정보 전달」을 쓰다 실제로 겪었다.
//
// 세 조각으로 나뉜다:
//   ① useUnsavedChangesGuard(onLeave)  — 떠나기를 소유한 쪽(창)이 부른다
//   ② <UnsavedChangesGuard guard>      — 컨텍스트를 깔고 되묻는 창을 그린다
//   ③ useUnsavedChanges(key, dirty)    — 편집 섹션이 부른다. **프롭이 필요 없다**
//
// ③이 컨텍스트인 이유: dirty 여부는 섹션만 알고, 섹션은 창 안 어디에 몇 겹으로 있을지
// 모른다. 프롭으로 내리면 중간 컴포넌트가 전부 통행세를 물고, 섹션을 하나 추가할 때마다
// 경로 전체를 손대야 한다. 컨텍스트면 부르기만 하면 된다.
//
// 상태를 창으로 끌어올리지 않고 **바뀌는 순간만** 알린다 — 타이핑마다 창 전체가 다시
// 그려질 이유가 없다. 값이 아니라 **키**를 담는 Set인 이유는 한 창에 편집 섹션이 여럿이라
// (이용 정보·콘텐츠 사진·확정 정보) 서로의 dirty를 덮어쓰면 안 되기 때문이다.

// 섹션이 자기 dirty 상태를 알리는 통로.
export type UnsavedReporter = (key: string, dirty: boolean) => void;

interface UnsavedContextValue {
  report: UnsavedReporter;
  prompting: boolean;
  setPrompting: (open: boolean) => void;
  leave: () => void;
}

// **기본값은 no-op이다.** Provider 밖에서도 섹션이 그대로 동작해야 한다 — 이 훅을
// 부르는 섹션이 다른 화면(가드가 필요 없는 페이지)에 재사용될 수 있고, 거기서
// 터지면 가드가 편집 컴포넌트의 재사용을 막는 셈이 된다.
//
// 대가는 "가드를 깐 줄 알았는데 안 깔린" 경우를 조용히 넘긴다는 것이다. 새 창에
// 붙일 때는 실제로 되묻는지 한 번 눌러 확인한다.
const UnsavedContext = createContext<UnsavedContextValue | null>(null);

export interface UnsavedChangesGuard {
  // 저장하지 않은 편집이 하나라도 있는가. 되묻기와 별개로 화면에 표시하고 싶을 때 쓴다.
  hasUnsaved: boolean;
  // 떠나기를 **시도**한다. 깨끗하면 그대로 떠나고, 아니면 되묻는 창을 띄운다.
  // 닫기 경로가 여럿인 창(오버레이·ESC·헤더 X·하단 버튼)은 전부 이 하나로 모은다.
  requestLeave: () => void;
  // 아래 <UnsavedChangesGuard>에 그대로 넘긴다. 직접 읽을 일은 없다.
  context: UnsavedContextValue;
}

export function useUnsavedChangesGuard(
  // 떠나기가 확정됐을 때 실제로 할 일. 다이얼로그면 보통 onClose다.
  onLeave: () => void,
  options?: {
    // 탭 닫기·새로고침·외부 링크 이동까지 막을지. 기본 true.
    // 브라우저 기본 문구만 뜨고(문구 지정은 모든 최신 브라우저가 무시한다) 우리
    // AlertDialog와는 별개 경로다.
    guardUnload?: boolean;
  },
): UnsavedChangesGuard {
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(() => new Set());
  const [prompting, setPrompting] = useState(false);

  const report = useCallback<UnsavedReporter>((key, dirty) => {
    setUnsaved((prev) => {
      // 같은 값이면 새 Set을 만들지 않는다 — 매번 새 참조를 주면 소비자가 계속 다시 그려진다.
      if (prev.has(key) === dirty) return prev;
      const next = new Set(prev);
      if (dirty) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const hasUnsaved = unsaved.size > 0;

  // 탭을 닫거나 새로고침하는 경로는 우리 창이 가로챌 수 없다 — 브라우저에 맡긴다.
  const guardUnload = options?.guardUnload ?? true;
  useEffect(() => {
    if (!guardUnload || !hasUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [guardUnload, hasUnsaved]);

  const requestLeave = useCallback(() => {
    if (hasUnsaved) {
      setPrompting(true);
      return;
    }
    onLeave();
  }, [hasUnsaved, onLeave]);

  return {
    hasUnsaved,
    requestLeave,
    context: { report, prompting, setPrompting, leave: onLeave },
  };
}

// 컨텍스트를 깔고 되묻는 창을 함께 그린다. **DOM을 만들지 않으므로** 부모의
// flex/grid 레이아웃 사이에 끼워도 직접 자식 관계가 깨지지 않는다(닫혀 있는
// AlertDialog도 DOM을 만들지 않는다).
//
// **다이얼로그에서는 반드시 DialogContent 안에 둔다.** 밖에 두면 Radix가 두 모달을
// 형제 레이어로 잡아 포커스 트랩이 서로를 밀어낸다.
export function UnsavedChangesGuard({
  guard,
  children,
  title = '저장하지 않은 내용이 있습니다',
  description = '작성 중인 내용은 저장 버튼을 눌러야 반영됩니다. 지금 닫으면 입력한 내용이 사라집니다.',
  cancelLabel = '계속 작성',
  confirmLabel = '저장하지 않고 닫기',
}: {
  guard: UnsavedChangesGuard;
  children: ReactNode;
  title?: string;
  description?: string;
  cancelLabel?: string;
  confirmLabel?: string;
}) {
  const { context } = guard;
  return (
    <UnsavedContext.Provider value={context}>
      {children}
      <UnsavedChangesPrompt
        open={context.prompting}
        onOpenChange={context.setPrompting}
        onConfirm={context.leave}
        title={title}
        description={description}
        cancelLabel={cancelLabel}
        confirmLabel={confirmLabel}
      />
    </UnsavedContext.Provider>
  );
}

// 되묻는 창 자체. 위의 컨텍스트 가드(창 안 편집)와 페이지 단위 가드
// (useUnsavedChangesWarning — 캠페인 등록·수정처럼 화면 전체가 폼인 경우)가 같은
// 문구·같은 모양으로 묻도록 여기 한 벌만 둔다.
export function UnsavedChangesPrompt({
  open,
  onOpenChange,
  onConfirm,
  title = '저장하지 않은 내용이 있습니다',
  description = '작성 중인 내용은 저장 버튼을 눌러야 반영됩니다. 지금 닫으면 입력한 내용이 사라집니다.',
  cancelLabel = '계속 작성',
  confirmLabel = '저장하지 않고 닫기',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title?: string;
  description?: string;
  cancelLabel?: string;
  confirmLabel?: string;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {/* 기본 초점은 취소 쪽이다 — 실수로 Enter를 눌러 날리지 않게. */}
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-destructive hover:bg-destructive/90">
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// 편집 섹션이 자기 dirty 상태를 알린다.
//
//   const dirty = draft !== saved;
//   useUnsavedChanges('usage-info', dirty);
//
// key는 그 창 안에서만 유일하면 된다. 조건부 return보다 **위에서** 부른다(훅 순서).
//
// 언마운트 때 반드시 내린다 — 처리 결과로 섹션이 사라졌는데(상태 전이로 탭이 접히는
// 경우) 플래그가 남으면 창이 영영 "저장하지 않은 내용이 있다"고 우긴다.
export function useUnsavedChanges(key: string, dirty: boolean): void {
  const ctx = useContext(UnsavedContext);
  const report = ctx?.report;
  useEffect(() => {
    if (!report) return;
    report(key, dirty);
    return () => report(key, false);
  }, [key, dirty, report]);
}
