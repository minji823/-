'use client';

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

// 임시 보관된 작업 내용(useFormDraft)이 있을 때, **폼에 손대기 전에** 불러올지 버릴지
// 정하게 하는 창.
//
// 배너로 띄우지 않는 이유: 배너는 미룰 수 있고, 미루는 동안 사용자가 입력을 시작하면
// 자동 보관이 그 위에 덮여 정작 불러오려던 내용이 사라진다. 결정하기 전까지 폼을 막고
// 자동 보관도 멈춰 두면(호출부가 available이 있는 동안 save를 건너뛴다) 그 사고가
// 구조적으로 없다.
//
// **닫는 길을 주지 않는다** — ESC로 빠져나가면 결정이 미뤄진 상태가 다시 생긴다.
export function DraftRestorePrompt({
  open,
  // 보관 시각. 이미 사람이 읽을 문자열로 만들어 넘긴다(폼마다 표기가 다를 수 있다).
  savedAtLabel,
  // 보관 이후 서버 값이 바뀌었다 — 불러오면 그 변경을 덮어쓴다.
  stale,
  onRestore,
  onDiscard,
}: {
  open: boolean;
  savedAtLabel: string;
  stale?: boolean;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  return (
    <AlertDialog open={open}>
      <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>이전에 작성하던 내용이 있습니다</AlertDialogTitle>
          <AlertDialogDescription>
            {savedAtLabel}에 임시저장된 내용입니다.
            {stale
              ? ' 그 뒤 다른 곳에서 수정되어, 불러오면 현재 저장된 값을 덮어씁니다.'
              : ' 불러오시겠습니까?'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onDiscard}>삭제하고 새로 작성</AlertDialogCancel>
          <AlertDialogAction onClick={onRestore}>불러오기</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
