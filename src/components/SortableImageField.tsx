'use client';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, X } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { uploadCampaignImageAction } from '@/lib/actions/uploads';
import {
  CAMPAIGN_IMAGE_MIME_TYPES,
  validateCampaignImageFile,
  validateOptimizableImageSource,
  type ImageOptimizeRule,
} from '@/lib/domain';
import { optimizeImageForUpload } from '@/lib/image-optimize';

// 순서 있는 이미지 여러 장을 관리하는 필드. 배열 순서가 곧 노출 순서라 카드를
// 드래그해 정렬한다. 업로드 URL은 UUID 파일명이라 중복이 없어 URL 자체를
// sortable id로 쓴다.
//
// 두 곳이 쓴다 — 캠페인 상세페이지 이미지(최대 10장, CampaignForm)와 지원건별
// 콘텐츠 작성용 사진(최대 25장, 어드민 지원자 상세 모달). 상한·문구만 다르고
// 업로드 경로(uploadCampaignImageAction · campaign-content 버킷)와 검증
// (validateCampaignImageFile)은 같다.
//
// optimize를 넘기면 업로드 직전에 브라우저에서 축소·재인코딩한다(콘텐츠 작성용
// 사진). 이때 원본 1차 검사는 변환 전 상한(sourceMaxBytes)으로 하고, 변환 결과를
// validateCampaignImageFile로 한 번 더 확인한 뒤 올린다.
export function SortableImageField({
  value,
  onChange,
  max,
  // 에러·안내 문구에 끼워 넣을 이 필드의 이름 (예: '상세페이지 이미지', '사진').
  itemLabel,
  disabled = false,
  optimize,
}: {
  value: string[];
  onChange: (urls: string[]) => void;
  max: number;
  itemLabel: string;
  disabled?: boolean;
  optimize?: ImageOptimizeRule;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, startTransition] = useTransition();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // 등록되지 않은 파일과 그 사유. 여러 장을 한 번에 고르면 토스트는 스쳐 지나가
  // "3장 골랐는데 2장만 보인다"로 읽히므로, 필드 아래에 남겨 둔다.
  const [rejected, setRejected] = useState<{ name: string; reason: string }[]>([]);

  // 업로드 중이거나 호출부가 잠근 동안은 드래그·삭제도 막는다.
  const locked = uploading || disabled;

  // 4px 이동 전에는 드래그로 치지 않는다 — 삭제 버튼 클릭이 드래그로 먹히는 걸 막는다.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const remaining = max - value.length;

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    // Reset the native input up front so re-selecting the same file still fires onChange.
    if (fileInputRef.current) fileInputRef.current.value = '';
    setRejected([]);
    if (files.length === 0) return;
    if (remaining <= 0) {
      toast.error(`${itemLabel}는 최대 ${max}장까지 등록할 수 있습니다.`);
      return;
    }

    // 업로드 전 1차 검사(용량·형식) — 거절될 파일을 올렸다 되돌리는 왕복을 없애고,
    // 남은 칸을 초과한 분도 같은 목록에 사유를 남긴다.
    const skipped: { name: string; reason: string }[] = [];
    const accepted: File[] = [];
    for (const file of files) {
      const invalid = optimize
        ? validateOptimizableImageSource(file, optimize)
        : validateCampaignImageFile(file);
      if (invalid) {
        skipped.push({ name: file.name, reason: invalid });
        continue;
      }
      if (accepted.length >= remaining) {
        skipped.push({ name: file.name, reason: `최대 ${max}장 초과` });
        continue;
      }
      accepted.push(file);
    }
    if (skipped.length > 0) {
      setRejected(skipped);
      toast.error(`${skipped.length}장은 등록되지 않았습니다. 사유를 확인해주세요.`);
    }
    if (accepted.length === 0) return;

    // 선택한 순서대로 뒤에 이어 붙인다. 한 장이 실패해도 나머지는 계속 올린다.
    startTransition(async () => {
      const uploaded: string[] = [];
      const failed: { name: string; reason: string }[] = [];
      for (const [i, file] of accepted.entries()) {
        setProgress({ done: i, total: accepted.length });
        let payload = file;
        if (optimize) {
          try {
            payload = await optimizeImageForUpload(file, optimize);
          } catch {
            failed.push({
              name: file.name,
              reason: '이미지를 변환하지 못했습니다. 다른 파일로 시도해주세요.',
            });
            continue;
          }
          const invalid = validateCampaignImageFile(payload);
          if (invalid) {
            failed.push({ name: file.name, reason: invalid });
            continue;
          }
        }
        const fd = new FormData();
        fd.append('file', payload);
        const result = await uploadCampaignImageAction(fd);
        if (!result.ok) {
          failed.push({ name: file.name, reason: result.error });
          continue;
        }
        uploaded.push(result.url);
      }
      setProgress(null);
      if (failed.length > 0) {
        setRejected((prev) => [...prev, ...failed]);
        toast.error(`${failed.length}장 업로드에 실패했습니다. 사유를 확인해주세요.`);
      }
      if (uploaded.length > 0) onChange([...value, ...uploaded]);
    });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = value.indexOf(String(active.id));
    const to = value.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onChange(arrayMove(value, from, to));
  };

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={value} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {value.map((url, index) => (
                <SortableImageCard
                  key={url}
                  url={url}
                  index={index}
                  itemLabel={itemLabel}
                  disabled={locked}
                  onRemove={() => onChange(value.filter((u) => u !== url))}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <div className="flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={CAMPAIGN_IMAGE_MIME_TYPES.join(',')}
          onChange={onFileChange}
          disabled={locked}
          className="hidden"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={locked || remaining <= 0}
        >
          {uploading
            ? `업로드 중… ${progress ? `(${progress.done + 1}/${progress.total})` : ''}`
            : '이미지 추가'}
        </Button>
        <span className="text-muted-foreground text-xs">
          {value.length} / {max}장
        </span>
      </div>
      {rejected.length > 0 && (
        <div className="border-destructive/40 bg-destructive/5 space-y-1 rounded-md border p-3">
          <p className="text-destructive text-xs font-medium">
            등록되지 않은 파일 {rejected.length}개
          </p>
          <ul className="text-destructive/90 space-y-0.5 text-xs">
            {rejected.map((r, i) => (
              <li key={`${r.name}-${i}`} className="break-all">
                {r.name} — {r.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SortableImageCard({
  url,
  index,
  itemLabel,
  disabled,
  onRemove,
}: {
  url: string;
  index: number;
  itemLabel: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: url,
    disabled,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'border-border bg-background relative rounded-md border',
        isDragging && 'z-10 opacity-80 shadow-lg',
      )}
    >
      {/* 카드 전체가 드래그 핸들 — 우상단 삭제 버튼만 예외로 둔다. */}
      <div
        {...attributes}
        {...listeners}
        className={cn(
          'touch-none',
          disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={`${itemLabel} ${index + 1}`}
          className="h-28 w-full rounded-md object-cover"
          draggable={false}
        />
        <span className="bg-foreground/70 text-background absolute top-1 left-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-xs">
          <GripVertical className="h-3 w-3" />
          {index + 1}
        </span>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`${itemLabel} ${index + 1} 제거`}
        className="bg-foreground/70 text-background hover:bg-destructive absolute top-1 right-1 rounded p-1 disabled:opacity-50"
      >
        <X className="h-3 w-3" />
      </button>
    </li>
  );
}
