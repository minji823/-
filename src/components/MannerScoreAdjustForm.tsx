'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { adjustMannerScoreAction } from '@/lib/actions/manner-score';

// Admin-only manual override of an influencer's manner score. Shared by the
// per-campaign applicant list (ApplicantsView) and the member detail page
// (AdminMemberDetailView). The reason is required and logged server-side.
export function MannerScoreAdjustForm({
  influencerId,
  currentScore,
}: {
  influencerId: string;
  currentScore: number;
}) {
  const [open, setOpen] = useState(false);
  const [scoreInput, setScoreInput] = useState(String(currentScore));
  const [reason, setReason] = useState('');
  const [pending, startTransition] = useTransition();

  const submit = () => {
    const parsed = Number(scoreInput);
    if (!Number.isFinite(parsed)) {
      toast.error('숫자 점수를 입력해주세요.');
      return;
    }
    if (!reason.trim()) {
      toast.error('조정 사유를 입력해주세요.');
      return;
    }
    startTransition(async () => {
      const result = await adjustMannerScoreAction({
        influencerId,
        newScore: parsed,
        reason: reason.trim(),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('매너 온도를 조정했습니다.');
      setOpen(false);
      setReason('');
    });
  };

  if (!open) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setScoreInput(String(currentScore));
          setReason('');
          setOpen(true);
        }}
      >
        매너 온도 조정
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="text-muted-foreground text-sm">
        자동 산출 외 수동 보정입니다. 사유는 운영 로그에 남습니다.
      </div>
      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <div className="space-y-1">
          <Label htmlFor={`adj-score-${influencerId}`}>새 점수 (0~100)</Label>
          <Input
            id={`adj-score-${influencerId}`}
            type="number"
            min={0}
            max={100}
            value={scoreInput}
            onChange={(e) => setScoreInput(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`adj-reason-${influencerId}`}>조정 사유</Label>
          <Textarea
            id={`adj-reason-${influencerId}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="예) 직접 연락 후 사정 확인하여 -10 페널티 복구"
            rows={2}
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setOpen(false)}>
          취소
        </Button>
        <Button size="sm" disabled={pending} onClick={submit}>
          저장
        </Button>
      </div>
    </div>
  );
}
