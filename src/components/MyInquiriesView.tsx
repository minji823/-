'use client';

import { CheckCircle2, Clock, Paperclip, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  createInquiryAction,
  deleteInquiryAttachmentAction,
  uploadInquiryAttachmentAction,
} from '@/lib/actions/inquiries';
import {
  APPLICATION_STATUS_LABEL,
  formatFileSize,
  INQUIRY_ATTACHMENT_LIMIT,
  INQUIRY_ATTACHMENT_MAX_BYTES,
  INQUIRY_ATTACHMENT_MAX_LABEL,
  INQUIRY_ATTACHMENT_MIME_TYPES,
  INQUIRY_BODY_MAX_LENGTH,
  INQUIRY_CATEGORIES,
  INQUIRY_TITLE_MAX_LENGTH,
  isInquiryAnswered,
  type Inquiry,
  type InquiryAttachment,
  type InquiryCategory,
} from '@/lib/domain';
import type { MyApplicationOption } from '@/lib/queries/me';

// 관련 지원내역을 고르지 않은 상태를 뜻하는 값. Radix Select는 빈 문자열을
// value로 받지 못해(placeholder 예약) 별도 토큰을 쓴다.
const NO_APPLICATION = 'none';

interface FormValues {
  category: InquiryCategory | '';
  title: string;
  body: string;
  applicationId: string;
}

// 마이페이지에서 "1:1 문의하기"로 넘어온 경우 서버가 채워 보낸 초안. 문의 유형과
// 본문이 미리 들어간 상태로 작성 창이 바로 열린다 — 사용자가 캠페인명·이용일을
// 다시 쓰지 않아도 되고, 관리자도 어느 건인지 바로 안다.
export interface InquiryDraft {
  category: InquiryCategory;
  title: string;
  body: string;
  // 이 문의가 가리키는 지원내역. 어드민 문의 상세에서 해당 건으로 바로 이동한다.
  applicationId: string;
}

export function MyInquiriesView({
  inquiries,
  draft,
  applicationOptions = [],
}: {
  inquiries: Inquiry[];
  draft?: InquiryDraft;
  // 문의를 연결할 수 있는 본인 신청 목록. 없으면(관리자·미신청자) 선택 항목을
  // 아예 그리지 않는다.
  applicationOptions?: MyApplicationOption[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(draft !== undefined);
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  // 첨부는 고르는 즉시 업로드되므로 폼(react-hook-form) 값이 아니라 별도 상태다.
  const [attachments, setAttachments] = useState<InquiryAttachment[]>([]);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: draft
      ? {
          category: draft.category,
          title: draft.title,
          body: draft.body,
          // 지원내역 카드에서 넘어온 경우 그 건이 미리 선택돼 있다.
          applicationId: draft.applicationId,
        }
      : { category: '', title: '', body: '', applicationId: NO_APPLICATION },
  });

  const onSubmit = (data: FormValues) => {
    if (!data.category) {
      setServerError(t('support.inquiry.errorCategoryRequired'));
      return;
    }
    setServerError(null);
    startTransition(async () => {
      const result = await createInquiryAction({
        category: data.category as InquiryCategory,
        title: data.title,
        body: data.body,
        applicationId: data.applicationId === NO_APPLICATION ? undefined : data.applicationId,
        attachments,
      });
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(t('support.inquiry.submittedToast'), {
        description: t('support.inquiry.submittedToastDesc'),
      });
      reset();
      setAttachments([]);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto max-w-4xl px-4 pt-6 pb-8">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="mb-2">{t('support.inquiry.title')}</h2>
          <p className="text-muted-foreground text-sm">{t('support.inquiry.description')}</p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          {t('support.inquiry.newInquiry')}
        </Button>
      </div>

      {inquiries.length === 0 ? (
        <div className="border-border text-muted-foreground rounded-md border border-dashed py-16 text-center text-sm">
          {t('support.inquiry.empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {inquiries.map((inquiry) => (
            <Link key={inquiry.id} href={`/support/inquiry/${inquiry.id}`} className="block">
              <Card className="hover:border-primary transition-colors">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {t(`enums.inquiryCategory.${inquiry.category}`)}
                      </Badge>
                      {isInquiryAnswered(inquiry) ? (
                        <Badge variant="default">
                          <CheckCircle2 className="mr-1 h-3 w-3" />
                          {t('support.inquiry.answered')}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          <Clock className="mr-1 h-3 w-3" />
                          {t('support.inquiry.waiting')}
                        </Badge>
                      )}
                    </div>
                    <span className="text-muted-foreground shrink-0 text-xs">
                      {inquiry.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <CardTitle className="mt-2 text-base">{inquiry.title}</CardTitle>
                  <CardDescription className="mb-6 line-clamp-2">{inquiry.body}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {/* 창을 닫아도 업로드해 둔 첨부는 지우지 않는다 — 실수로 닫았을 때 다시
          올리게 하는 편이 더 나쁘다. 제출하지 않은 파일은 비공개 버킷에 남지만
          누구도 열 수 없고, 제출 시 개수를 다시 세므로 제한 우회도 안 된다. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('support.inquiry.newInquiry')}</DialogTitle>
            <DialogDescription>{t('support.inquiry.formDescription')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="category">{t('support.inquiry.categoryLabel')} *</Label>
              <Controller
                name="category"
                control={control}
                rules={{ required: true }}
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <SelectTrigger id="category">
                      <SelectValue placeholder={t('support.inquiry.categoryPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {INQUIRY_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {t(`enums.inquiryCategory.${c}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            {/* 특정 신청 건에 대한 문의면 연결해둔다. 운영자가 본문의 캠페인명을
                읽고 지원내역에서 찾는 수고를 없애기 위한 것이라 선택 사항이다.
                지원내역 카드에서 넘어온 경우 그 건이 미리 골라져 있다. */}
            {applicationOptions.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="applicationId">
                  {t('support.inquiry.relatedApplicationLabel')}
                </Label>
                <Controller
                  name="applicationId"
                  control={control}
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value}>
                      <SelectTrigger id="applicationId">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_APPLICATION}>
                          {t('support.inquiry.relatedApplicationNone')}
                        </SelectItem>
                        {applicationOptions.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.campaignTitle} · 이용일 {option.visitDate} (
                            {APPLICATION_STATUS_LABEL[option.status]})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-muted-foreground text-xs">
                  {t('support.inquiry.relatedApplicationHelp')}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="title">{t('support.inquiry.titleLabel')} *</Label>
              <Input
                id="title"
                {...register('title', { required: t('support.inquiry.errorTitleRequired') })}
                maxLength={INQUIRY_TITLE_MAX_LENGTH}
                placeholder={t('support.inquiry.titlePlaceholder')}
              />
              {errors.title && <p className="text-destructive text-sm">{errors.title.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="body">{t('support.inquiry.bodyLabel')} *</Label>
              <Textarea
                id="body"
                {...register('body', { required: t('support.inquiry.errorBodyRequired') })}
                maxLength={INQUIRY_BODY_MAX_LENGTH}
                placeholder={t('support.inquiry.bodyPlaceholder')}
                rows={6}
              />
              {errors.body && <p className="text-destructive text-sm">{errors.body.message}</p>}
            </div>

            <AttachmentField
              attachments={attachments}
              onChange={setAttachments}
              disabled={pending}
            />

            {serverError && <p className="text-destructive text-sm">{serverError}</p>}
            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" className="flex-1" disabled={pending}>
                {pending ? t('support.inquiry.submitting') : t('support.inquiry.submit')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// 문의 첨부 입력. 파일을 고르는 즉시 비공개 버킷에 올리고 메타데이터만 상태로
// 들고 있다가, 제출 시 path를 함께 보낸다. 제한(INQUIRY_ATTACHMENT_LIMIT)을 넘는
// 선택은 업로드조차 하지 않고 그 자리에서 되돌린다 — 올린 뒤에 거절하면 지울
// 파일만 늘어난다.
function AttachmentField({
  attachments,
  onChange,
  disabled,
}: {
  attachments: InquiryAttachment[];
  onChange: (next: InquiryAttachment[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const full = attachments.length >= INQUIRY_ATTACHMENT_LIMIT;

  const onPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    // 같은 파일을 다시 고를 수 있도록 즉시 비운다 — value가 남아 있으면 change가
    // 다시 발생하지 않는다.
    event.target.value = '';
    if (picked.length === 0) return;

    const room = INQUIRY_ATTACHMENT_LIMIT - attachments.length;
    if (picked.length > room) {
      toast.error(t('support.inquiry.errorAttachmentLimit', { limit: INQUIRY_ATTACHMENT_LIMIT }));
      return;
    }

    // 크기·형식은 **보내기 전에** 여기서 막는다. 상한을 넘으면 Next가 Server
    // Action 본문 자체를 거부해 액션 안의 검사까지 가지도 못하고 호출이 예외로
    // 끝난다 — 서버 검사만 믿으면 사용자에겐 아무 반응 없이 멈춘 것으로 보인다.
    // (서버 쪽 검사는 액션을 직접 호출하는 경우를 위해 그대로 둔다.)
    if (picked.some((file) => file.size > INQUIRY_ATTACHMENT_MAX_BYTES)) {
      toast.error(
        t('support.inquiry.errorAttachmentTooLarge', { size: INQUIRY_ATTACHMENT_MAX_LABEL }),
      );
      return;
    }
    if (picked.some((file) => !INQUIRY_ATTACHMENT_MIME_TYPES.includes(file.type))) {
      toast.error(t('support.inquiry.errorAttachmentType'));
      return;
    }

    setUploading(true);
    const uploaded: InquiryAttachment[] = [];
    try {
      for (const file of picked) {
        const formData = new FormData();
        formData.append('file', file);
        const result = await uploadInquiryAttachmentAction(formData);
        if (!result.ok) {
          toast.error(result.error);
          break;
        }
        uploaded.push(result.attachment);
      }
    } catch {
      // 액션 호출 자체가 실패한 경우(네트워크 끊김, 본문 크기 초과 등).
      // 잡지 않으면 아래 setUploading(false)에 닿지 못해 버튼이 "업로드 중..."
      // 상태로 영영 비활성이 된다.
      toast.error(t('support.inquiry.errorAttachmentUploadFailed'));
    } finally {
      setUploading(false);
    }
    if (uploaded.length > 0) onChange([...attachments, ...uploaded]);
  };

  const onRemove = async (target: InquiryAttachment) => {
    // 화면에서 먼저 빼고 스토리지를 정리한다. 삭제가 실패해도 사용자가 할 일은
    // 없고(제출에 실리지 않는다), 남은 객체는 열람이 불가능하다.
    onChange(attachments.filter((a) => a.path !== target.path));
    await deleteInquiryAttachmentAction(target.path);
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="attachments">{t('support.inquiry.attachmentLabel')}</Label>
      <input
        ref={inputRef}
        id="attachments"
        type="file"
        multiple
        accept={INQUIRY_ATTACHMENT_MIME_TYPES.join(',')}
        className="hidden"
        onChange={onPick}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || uploading || full}
      >
        <Paperclip className="mr-1 h-4 w-4" />
        {uploading ? t('support.inquiry.attachmentUploading') : t('support.inquiry.attachmentAdd')}
      </Button>

      {attachments.length > 0 && (
        <ul className="space-y-1">
          {attachments.map((a) => (
            <li
              key={a.path}
              className="bg-muted/40 flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
            >
              <Paperclip className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              <span className="text-muted-foreground shrink-0 text-xs">
                {formatFileSize(a.size)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0"
                aria-label={t('support.inquiry.attachmentRemove')}
                onClick={() => onRemove(a)}
                disabled={disabled || uploading}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-muted-foreground text-xs">
        {t('support.inquiry.attachmentHelp', {
          limit: INQUIRY_ATTACHMENT_LIMIT,
          size: INQUIRY_ATTACHMENT_MAX_LABEL,
        })}{' '}
        {t('support.inquiry.attachmentNoticeAfterSubmit')}
      </p>
    </div>
  );
}
