'use client';

import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { InquiryAttachmentList } from '@/components/InquiryAttachmentList';
import { InquiryReplyTemplateMenu } from '@/components/InquiryReplyTemplateMenu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/components/ui/utils';
import {
  deleteInquiryAction,
  reopenInquiryAction,
  replyInquiryAction,
  resolveInquiryAction,
  restoreInquiryAction,
} from '@/lib/actions/inquiries';
import {
  APPLICATION_STATUS_LABEL,
  INQUIRY_CATEGORY_LABEL,
  INQUIRY_RESOLUTION_LABEL,
  INQUIRY_RESOLUTIONS,
  inquiryResolutionRequiresNote,
  isInquiryAnswered,
  type InquiryReplyTemplateView,
  type InquiryResolution,
} from '@/lib/domain';
import type { AdminInquiryRow } from '@/lib/queries/admin-inquiries';

export function AdminInquiryDetailView({
  inquiry,
  // 사유별로 사용자에게 실제 표시되는 안내 문구(i18n 원문). 서버가 번역해 넘긴다.
  resolutionNotices,
  // 답변 템플릿(운영팀 공용). 「템플릿」 메뉴에서 작성란에 불러온다.
  replyTemplates,
}: {
  inquiry: AdminInquiryRow;
  resolutionNotices: Record<InquiryResolution, string>;
  replyTemplates: InquiryReplyTemplateView[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [replyBody, setReplyBody] = useState(inquiry.replyBody ?? '');
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null>(null);

  const answered = isInquiryAnswered(inquiry);
  const deleted = inquiry.deletedAt != null;

  // 템플릿은 마지막 커서 위치에 끼워 넣는다(선택 영역이 있으면 대체). 인사말을 먼저
  // 쓰고 본문만 템플릿으로 채우거나 템플릿 둘을 이어 붙이는 흐름을 막지 않으려는
  // 것이다 — 통째로 덮어쓰면 쓰던 답변이 말없이 사라진다. 작성란이 비어 있으면 그대로
  // 채워지고, 한 번도 커서를 두지 않았으면 맨 뒤에 한 줄 띄워 붙인다.
  //
  // 커서는 onSelect로 따로 기억한다 — 메뉴를 여는 순간 포커스가 작성란을 떠나고,
  // 한 번도 포커스되지 않은 textarea의 selectionStart는 브라우저마다 0이라 맨 앞에
  // 끼어 버린다.
  const caretRef = useRef<{ start: number; end: number } | null>(null);
  const insertTemplate = (body: string) => {
    let start: number;
    let end: number;
    let text = body;
    if (caretRef.current) {
      ({ start, end } = caretRef.current);
    } else {
      start = end = replyBody.length;
      if (replyBody.trim()) text = `${replyBody.endsWith('\n') ? '\n' : '\n\n'}${body}`;
    }
    const next = replyBody.slice(0, start) + text + replyBody.slice(end);
    setReplyBody(next);
    const caret = start + text.length;
    caretRef.current = { start: caret, end: caret };
    // 값이 반영된 뒤에 포커스·커서를 옮겨야 바로 이어서 고쳐 쓸 수 있다.
    requestAnimationFrame(() => {
      replyRef.current?.focus();
      replyRef.current?.setSelectionRange(caret, caret);
    });
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await replyInquiryAction({ id: inquiry.id, replyBody });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(inquiry.replyBody ? '답변이 수정되었습니다.' : '답변이 등록되었습니다.');
      router.refresh();
    });
  };

  const dispatchResolve = (resolution: InquiryResolution, note: string) =>
    new Promise<boolean>((resolve) => {
      startTransition(async () => {
        const result = await resolveInquiryAction({ id: inquiry.id, resolution, note });
        if (!result.ok) {
          toast.error(result.error);
          resolve(false);
          return;
        }
        toast.success('완료처리했습니다.', {
          description: '작성자에게 답변 등록 알림톡이 발송됩니다.',
        });
        router.refresh();
        resolve(true);
      });
    });

  const dispatch = (
    action: () => Promise<{ ok: true; id: string } | { ok: false; error: string }>,
    message: string,
    description?: string,
  ) => {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(message, description ? { description } : undefined);
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/admin/inquiries">
          <ArrowLeft className="mr-2 h-4 w-4" />
          문의 목록으로
        </Link>
      </Button>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{INQUIRY_CATEGORY_LABEL[inquiry.category]}</Badge>
              {!answered && (
                <Badge variant="secondary">
                  <Clock className="mr-1 h-3 w-3" />
                  답변 대기
                </Badge>
              )}
              {answered && inquiry.resolution && (
                <Badge variant="outline">
                  완료처리 · {INQUIRY_RESOLUTION_LABEL[inquiry.resolution]}
                </Badge>
              )}
              {answered && !inquiry.resolution && (
                <Badge variant="default">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  답변 완료
                </Badge>
              )}
              {deleted && <Badge variant="destructive">삭제됨</Badge>}
            </div>
            <span className="text-muted-foreground text-xs">{inquiry.createdAt.slice(0, 10)}</span>
          </div>
          <CardTitle className="mt-2 text-xl">{inquiry.title}</CardTitle>
          <div className="text-muted-foreground mt-1 text-xs">
            {inquiry.authorName} · {inquiry.authorEmail}
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* 마이페이지에서 "1:1 문의하기"로 넘어온 건. 이용일 3일 이내라 직접
              처리가 막혔거나 업체 사정 재조율이라, 운영자가 곧바로 그 지원내역을
              열어 처리해야 하는 흐름이다. */}
          {inquiry.linkedApplication && (
            <section className="bg-muted/40 rounded-md border p-3">
              <h3 className="mb-2 text-sm font-semibold">관련 지원내역</h3>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <p className="font-medium">{inquiry.linkedApplication.campaignTitle}</p>
                  <p className="text-muted-foreground">
                    이용일 {inquiry.linkedApplication.visitDate} ·{' '}
                    {APPLICATION_STATUS_LABEL[inquiry.linkedApplication.status]}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/admin/applicants/${inquiry.linkedApplication.campaignId}?from=inquiries`}
                  >
                    지원내역 열기
                    <ExternalLink className="ml-1 h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </section>
          )}

          <section>
            <h3 className="mb-2 text-sm font-semibold">문의 내용</h3>
            <p className="text-sm whitespace-pre-wrap">{inquiry.body}</p>
          </section>

          {inquiry.attachments.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold">첨부파일</h3>
              <InquiryAttachmentList
                inquiryId={inquiry.id}
                attachments={inquiry.attachments}
                openFailedMessage="첨부를 여는 데 실패했습니다."
              />
            </section>
          )}

          {/* 완료처리로 닫힌 건 — 사용자가 답변 자리에서 무엇을 보고 있는지 그대로
              보여준다. 이걸 감추면 운영자가 "답변이 없는데 왜 완료지?"에 걸린다. */}
          {inquiry.resolution && (
            <section className="border-border bg-muted/40 space-y-2 rounded-md border p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  완료처리 · {INQUIRY_RESOLUTION_LABEL[inquiry.resolution]}
                </h3>
                {inquiry.repliedAt && (
                  <span className="text-muted-foreground text-xs">
                    {inquiry.repliedAt.slice(0, 10)}
                  </span>
                )}
              </div>
              <p className="text-muted-foreground text-xs">작성자에게 보이는 문구</p>
              <p className="text-sm whitespace-pre-wrap">
                {resolutionNotices[inquiry.resolution]}
                {inquiry.resolutionNote ? `\n\n${inquiry.resolutionNote}` : ''}
              </p>
            </section>
          )}

          <form onSubmit={onSubmit} className="space-y-3 border-t pt-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="replyBody" className="text-sm font-semibold">
                {inquiry.replyBody ? '답변 수정' : '답변 작성'}
              </Label>
              <InquiryReplyTemplateMenu
                initialTemplates={replyTemplates}
                currentReply={replyBody}
                disabled={pending}
                onInsert={insertTemplate}
              />
            </div>
            {inquiry.resolution && (
              <p className="text-muted-foreground text-xs">
                답변을 등록하면 완료처리가 해제되고, 위 안내 문구 대신 이 답변이 작성자에게
                표시됩니다.
              </p>
            )}
            <Textarea
              ref={replyRef}
              id="replyBody"
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
              onSelect={(e) => {
                caretRef.current = {
                  start: e.currentTarget.selectionStart,
                  end: e.currentTarget.selectionEnd,
                };
              }}
              rows={6}
              placeholder="답변 내용을 입력하세요"
              required
            />
            {error && <p className="text-destructive text-sm">{error}</p>}
            <Button type="submit" disabled={pending || !replyBody.trim()}>
              <Send className="mr-2 h-4 w-4" />
              {pending ? '저장 중...' : inquiry.replyBody ? '답변 수정' : '답변 등록'}
            </Button>
            {inquiry.repliedAt && !inquiry.resolution && (
              <p className="text-muted-foreground text-xs">
                최종 답변일 {inquiry.repliedAt.slice(0, 10)}
              </p>
            )}
          </form>

          <section className="space-y-3 border-t pt-4">
            <h3 className="text-sm font-semibold">관리</h3>
            <div className="flex flex-wrap gap-2">
              <ResolveDialog
                currentResolution={inquiry.resolution}
                currentNote={inquiry.resolutionNote}
                notices={resolutionNotices}
                pending={pending}
                onResolve={dispatchResolve}
              />

              {inquiry.resolution && (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    dispatch(
                      () => reopenInquiryAction({ id: inquiry.id }),
                      '완료처리를 취소했습니다.',
                      '문의가 답변 대기로 돌아갑니다.',
                    )
                  }
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  완료처리 취소
                </Button>
              )}

              {deleted ? (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    dispatch(() => restoreInquiryAction({ id: inquiry.id }), '문의를 복구했습니다.')
                  }
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  삭제 복구
                </Button>
              ) : (
                <DeleteButton
                  answered={answered}
                  pending={pending}
                  onDelete={() =>
                    dispatch(
                      () => deleteInquiryAction({ id: inquiry.id }),
                      '문의를 삭제했습니다.',
                      '‘삭제됨’ 탭에서 복구할 수 있습니다.',
                    )
                  }
                />
              )}
            </div>
            {deleted && (
              <p className="text-muted-foreground text-xs">
                이 문의는 관리 화면에서만 숨겨져 있습니다. 작성자 화면에는 그대로 남아 있습니다.
              </p>
            )}
          </section>
        </CardContent>
      </Card>
    </div>
  );
}

// 답변 없이 문의를 닫는 창. 사유는 자유 입력이 아니라 정해진 3종에서 고른다 —
// 구조화된 값이라야 목록에서 "중복이라 닫은 건"을 걸러 볼 수 있고, 사용자에게
// 나가는 문구도 사유별 고정 안내문으로 관리된다.
function ResolveDialog({
  currentResolution,
  currentNote,
  notices,
  pending,
  onResolve,
}: {
  currentResolution?: InquiryResolution;
  currentNote?: string;
  notices: Record<InquiryResolution, string>;
  pending: boolean;
  onResolve: (resolution: InquiryResolution, note: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [resolution, setResolution] = useState<InquiryResolution>(currentResolution ?? 'duplicate');
  const [note, setNote] = useState(currentNote ?? '');

  const noteRequired = inquiryResolutionRequiresNote(resolution);
  const submittable = !pending && (!noteRequired || note.trim().length > 0);

  const submit = async () => {
    const ok = await onResolve(resolution, note);
    if (ok) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // 창을 다시 열면 저장된 값에서 시작한다 — 취소하고 나간 편집이 남아 있으면
        // 다음에 열 때 무엇이 저장된 값인지 알 수 없다.
        if (next) {
          setResolution(currentResolution ?? 'duplicate');
          setNote(currentNote ?? '');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" disabled={pending}>
          <CheckCircle2 className="mr-2 h-4 w-4" />
          {currentResolution ? '완료처리 사유 변경' : '완료처리'}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>답변 없이 완료처리</DialogTitle>
          <DialogDescription>
            작성자에게는 「답변 완료」로 표시되고, 사유에 맞는 안내 문구가 답변 자리에 표시됩니다.
            답변 등록과 동일하게 알림톡이 발송됩니다.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>완료처리 사유</Label>
            <div className="flex flex-wrap gap-2">
              {INQUIRY_RESOLUTIONS.map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={resolution === option ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={resolution === option}
                  onClick={() => setResolution(option)}
                >
                  {INQUIRY_RESOLUTION_LABEL[option]}
                </Button>
              ))}
            </div>
          </div>

          {/* 무엇이 나가는지 보여준다 — 사유 이름만으로 고르면 사용자가 받는
              문장을 운영자가 한 번도 못 본 채로 발송된다. */}
          <div className="bg-muted/40 space-y-1 rounded-md border p-3">
            <p className="text-muted-foreground text-xs">작성자에게 보이는 문구</p>
            <p className="text-sm whitespace-pre-wrap">
              {notices[resolution]}
              {note.trim() ? `\n\n${note.trim()}` : ''}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="resolution-note">추가 설명{noteRequired ? ' *' : ' (선택)'}</Label>
            <Textarea
              id="resolution-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                noteRequired
                  ? '고정 안내 문구만으로는 상황을 알 수 없으므로 설명을 입력해주세요.'
                  : '필요하면 안내 문구 아래에 덧붙일 내용을 입력하세요.'
              }
              className={cn(noteRequired && !note.trim() && 'border-destructive')}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            취소
          </Button>
          <Button onClick={submit} disabled={!submittable}>
            {pending ? '처리 중...' : '완료처리'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 삭제는 이 관리 화면에서만 숨기는 처리다. 아직 닫히지 않은 문의라면 작성자
// 화면에는 계속 답변 대기로 남으므로, 그 사실을 확인 창에서 알려준다.
function DeleteButton({
  answered,
  pending,
  onDelete,
}: {
  answered: boolean;
  pending: boolean;
  onDelete: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={pending}>
          <Trash2 className="mr-2 h-4 w-4" />
          삭제
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>이 문의를 삭제하시겠습니까?</AlertDialogTitle>
          <AlertDialogDescription>
            {answered
              ? '삭제하면 이 관리 화면에서만 사라지고, 작성자 화면의 문의와 답변은 그대로 남습니다. ‘삭제됨’ 탭에서 언제든 복구할 수 있습니다.'
              : '삭제하면 이 관리 화면에서만 사라집니다. 아직 답변 대기 상태이므로 작성자 화면에는 계속 답변 대기로 남습니다 — 사용자에게도 닫힌 것으로 보여야 하면 취소하고 먼저 완료처리를 하세요.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
