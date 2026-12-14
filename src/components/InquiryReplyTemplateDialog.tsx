'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, useTransition, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  deleteInquiryReplyTemplateAction,
  saveInquiryReplyTemplateAction,
} from '@/lib/actions/inquiry-reply-templates';
import { INQUIRY_REPLY_TEMPLATE_TITLE_MAX, type InquiryReplyTemplateView } from '@/lib/domain';

export interface TemplateDraft {
  // 없으면 새 템플릿.
  id?: string;
  title: string;
  body: string;
}

// 창의 두 화면. 목록에서 수정으로 들어가면 저장 후 목록으로 돌아오고, 답변 작성란 메뉴의
// 「현재 답변을 새 템플릿으로 저장」으로 바로 들어가면 저장 후 닫힌다.
export type TemplateDialogState =
  | { mode: 'closed' }
  | { mode: 'list' }
  | { mode: 'edit'; draft: TemplateDraft; returnTo: 'list' | 'closed' };

const byTitle = (a: InquiryReplyTemplateView, b: InquiryReplyTemplateView) =>
  a.title.localeCompare(b.title, 'ko');

// 답변 템플릿 관리 창(목록 · 추가 · 수정 · 삭제). 두 곳에서 연다 — 문의 상세의 답변 작성란
// 「템플릿」 메뉴(InquiryReplyTemplateMenu)와 1:1 문의 목록의 관리 버튼
// (InquiryReplyTemplateManageButton). 목록 쪽은 답변할 문의가 하나도 없을 때도 템플릿을
// 손볼 수 있게 하려고 둔다.
//
// 템플릿 목록 상태는 부모가 들고 있다 — 메뉴는 같은 목록을 「삽입」 항목으로도 보여줘야 해서,
// 창에서 저장·삭제한 결과가 메뉴에 바로 반영돼야 한다.
export function InquiryReplyTemplateDialog({
  state,
  onStateChange,
  templates,
  onTemplatesChange,
}: {
  state: TemplateDialogState;
  onStateChange: (state: TemplateDialogState) => void;
  templates: InquiryReplyTemplateView[];
  onTemplatesChange: Dispatch<SetStateAction<InquiryReplyTemplateView[]>>;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openEdit = (draft: TemplateDraft, returnTo: 'list' | 'closed') => {
    setError(null);
    onStateChange({ mode: 'edit', draft, returnTo });
  };

  const save = (draft: TemplateDraft, returnTo: 'list' | 'closed') => {
    setError(null);
    startTransition(async () => {
      const result = await saveInquiryReplyTemplateAction(draft);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const saved = result.template;
      onTemplatesChange((prev) => [...prev.filter((t) => t.id !== saved.id), saved].sort(byTitle));
      toast.success(draft.id ? '템플릿을 수정했습니다.' : '템플릿을 저장했습니다.');
      onStateChange(returnTo === 'list' ? { mode: 'list' } : { mode: 'closed' });
    });
  };

  const remove = (id: string) => {
    startTransition(async () => {
      const result = await deleteInquiryReplyTemplateAction({ id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onTemplatesChange((prev) => prev.filter((t) => t.id !== id));
      setConfirmDeleteId(null);
      toast.success('템플릿을 삭제했습니다.');
    });
  };

  return (
    <Dialog
      open={state.mode !== 'closed'}
      onOpenChange={(open) => {
        if (!open && !pending) {
          setConfirmDeleteId(null);
          onStateChange({ mode: 'closed' });
        }
      }}
    >
      <DialogContent className="sm:max-w-xl">
        {state.mode === 'edit' ? (
          <TemplateEditForm
            key={state.draft.id ?? 'new'}
            initial={state.draft}
            pending={pending}
            error={error}
            onCancel={() =>
              onStateChange(state.returnTo === 'list' ? { mode: 'list' } : { mode: 'closed' })
            }
            onSave={(draft) => save(draft, state.returnTo)}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>답변 템플릿 관리</DialogTitle>
              <DialogDescription>
                운영팀이 함께 쓰는 템플릿입니다. 수정·삭제해도 이미 등록된 답변은 바뀌지 않습니다.
              </DialogDescription>
            </DialogHeader>

            <div className="max-h-[50vh] space-y-2 overflow-y-auto py-2">
              {templates.length === 0 && (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  저장된 템플릿이 없습니다.
                </p>
              )}
              {templates.map((template) => (
                <div key={template.id} className="rounded-md border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{template.title}</p>
                      <p className="text-muted-foreground mt-1 line-clamp-2 text-xs whitespace-pre-wrap">
                        {template.body}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {confirmDeleteId === template.id ? (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            취소
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={pending}
                            onClick={() => remove(template.id)}
                          >
                            삭제 확인
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={pending}
                            aria-label={`${template.title} 수정`}
                            onClick={() =>
                              openEdit(
                                { id: template.id, title: template.title, body: template.body },
                                'list',
                              )
                            }
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={pending}
                            aria-label={`${template.title} 삭제`}
                            onClick={() => setConfirmDeleteId(template.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onStateChange({ mode: 'closed' })}
                disabled={pending}
              >
                닫기
              </Button>
              <Button
                type="button"
                onClick={() => openEdit({ title: '', body: '' }, 'list')}
                disabled={pending}
              >
                <Plus className="mr-1 h-4 w-4" />새 템플릿
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TemplateEditForm({
  initial,
  pending,
  error,
  onCancel,
  onSave,
}: {
  initial: TemplateDraft;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (draft: TemplateDraft) => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const submittable = !pending && title.trim().length > 0 && body.trim().length > 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (submittable) onSave({ id: initial.id, title, body });
      }}
    >
      <DialogHeader>
        <DialogTitle>{initial.id ? '템플릿 수정' : '새 템플릿'}</DialogTitle>
        <DialogDescription>
          제목은 템플릿 메뉴에 표시되는 이름이고, 내용이 답변 작성란에 입력됩니다.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <Label htmlFor="reply-template-title">제목</Label>
        <Input
          id="reply-template-title"
          value={title}
          maxLength={INQUIRY_REPLY_TEMPLATE_TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="예) 발행 지연 안내"
          autoFocus
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="reply-template-body">답변 내용</Label>
        <Textarea
          id="reply-template-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={8}
          className="max-h-[40vh] overflow-y-auto"
          placeholder="답변 작성란에 입력될 내용을 입력하세요"
        />
      </div>
      {error && <p className="text-destructive text-sm">{error}</p>}

      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          취소
        </Button>
        <Button type="submit" disabled={!submittable}>
          {pending ? '저장 중...' : '저장'}
        </Button>
      </DialogFooter>
    </form>
  );
}
