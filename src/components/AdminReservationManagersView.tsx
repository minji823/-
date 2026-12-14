'use client';

import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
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
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/components/ui/utils';
import {
  createReservationManagerAction,
  deleteReservationManagerAction,
  listReservationManagerCandidatesAction,
  updateReservationManagerAction,
} from '@/lib/actions/reservation-managers';
import type { LarkChatMember } from '@/lib/lark-app';
import type { AdminReservationManager } from '@/lib/queries/reservation-managers';

// 어드민 「예약 담당자」 — 예약 요청 카드가 멘션할 운영팀 사람 목록.
export function AdminReservationManagersView({
  managers,
}: {
  managers: AdminReservationManager[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [candidates, setCandidates] = useState<LarkChatMember[] | null>(null);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminReservationManager | null>(null);
  const [pending, startTransition] = useTransition();

  // [담당자 추가] — 창을 열면서 운영팀 그룹 멤버(아직 등록하지 않은 사람)를 불러온다.
  const openAdd = () => {
    setCandidates(null);
    setCandidatesError(null);
    setAdding(true);
    startTransition(async () => {
      const result = await listReservationManagerCandidatesAction();
      if (result.ok) setCandidates(result.members);
      else setCandidatesError(result.error);
    });
  };

  const onDelete = (m: AdminReservationManager) => {
    if (!confirm(`담당자 「${m.name}」을(를) 삭제하시겠습니까?`)) return;
    startTransition(async () => {
      const result = await deleteReservationManagerAction(m.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('담당자를 삭제했습니다.');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="mb-2">예약 담당자</h2>
          <p className="text-muted-foreground text-sm">
            참여 확정 건을 [검수 완료]하면 라크 운영방 예약 요청 카드가 캠페인에 지정된 담당자를
            멘션합니다. 담당자는 운영팀 그룹 멤버 중에서 고릅니다.
          </p>
        </div>
        <Button onClick={openAdd}>
          <Plus className="mr-1 h-4 w-4" />
          담당자 추가
        </Button>
      </div>

      <div className="border-border rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">순서</TableHead>
              <TableHead>이름</TableHead>
              <TableHead>담당 영역</TableHead>
              <TableHead className="w-24">상태</TableHead>
              <TableHead className="w-28 text-right">지정 캠페인</TableHead>
              <TableHead className="w-40 text-right">관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {managers.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground py-10 text-center text-sm">
                  등록된 담당자가 없습니다. [담당자 추가]로 운영팀 그룹 멤버를 등록하세요.
                </TableCell>
              </TableRow>
            )}
            {managers.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-mono text-sm">{m.sortOrder}</TableCell>
                <TableCell className="font-medium">{m.name}</TableCell>
                <TableCell className="text-muted-foreground text-sm">{m.area ?? '-'}</TableCell>
                <TableCell>
                  {m.active ? (
                    <Badge variant="secondary">사용 중</Badge>
                  ) : (
                    <Badge variant="outline">사용 안 함</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right text-sm">{m.campaignCount}개</TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(m)}>
                      <Pencil className="mr-1 h-4 w-4" />
                      수정
                    </Button>
                    {m.campaignCount === 0 && m.messageCount === 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        onClick={() => onDelete(m)}
                      >
                        <Trash2 className="mr-1 h-4 w-4" />
                        삭제
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground mt-3 text-xs">
        캠페인에 지정됐거나 예약 메시지를 받은 담당자는 지울 수 없습니다. 담당이 바뀌면 「사용 안
        함」으로 바꾸세요 — 이미 지정된 캠페인과 보낸 기록은 그대로 남습니다.
      </p>

      {adding && (
        <AddManagerDialog
          members={candidates}
          loadError={candidatesError}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      )}
      {editing && (
        <EditManagerDialog
          key={editing.id}
          manager={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function AddManagerDialog({
  members,
  loadError,
  onClose,
  onDone,
}: {
  members: LarkChatMember[] | null;
  loadError: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [openId, setOpenId] = useState('');
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [pending, startTransition] = useTransition();

  const submit = () => {
    startTransition(async () => {
      const result = await createReservationManagerAction({ openId, name, area });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('담당자를 등록했습니다.');
      onDone();
    });
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>담당자 추가</DialogTitle>
          <DialogDescription>
            운영팀 그룹 멤버 중에서 고릅니다. 고른 사람의 Lark 계정으로 멘션 알림이 갑니다.
          </DialogDescription>
        </DialogHeader>

        {loadError && <p className="text-sm text-red-600">{loadError}</p>}
        {!members && !loadError && (
          <p className="text-muted-foreground text-sm">그룹 멤버를 불러오는 중…</p>
        )}

        {members && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>그룹 멤버 *</Label>
              {/* 그룹이 40명 남짓이라 셀렉트로는 찾기 어렵다 — 이름으로 거르는 목록을 둔다. */}
              <Command className="rounded-md border">
                <CommandInput placeholder="이름으로 검색" disabled={pending} />
                <CommandList className="max-h-[220px]">
                  <CommandEmpty>
                    {members.length === 0 ? '추가할 멤버가 없습니다.' : '일치하는 멤버가 없습니다.'}
                  </CommandEmpty>
                  {members.map((m) => (
                    <CommandItem
                      key={m.openId}
                      // cmdk는 value로 거르고 같은 value를 하나로 합친다 — 동명이인이 있어도
                      // 둘 다 보이게 open_id를 붙인다.
                      value={`${m.name} ${m.openId}`}
                      disabled={pending}
                      onSelect={() => {
                        setOpenId(m.openId);
                        // 이름은 Lark 이름으로 채우고 고칠 수 있게 둔다.
                        setName(m.name);
                      }}
                    >
                      <Check
                        className={cn(
                          'mr-2 h-4 w-4 shrink-0',
                          openId === m.openId ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      {m.name}
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manager-name">표시 이름 *</Label>
              <Input
                id="manager-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manager-area">담당 영역</Label>
              <Input
                id="manager-area"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="예: 숙소 / 투어·차량·패스트트랙"
                maxLength={50}
                disabled={pending}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            취소
          </Button>
          <Button disabled={pending || !openId || !name.trim()} onClick={submit}>
            {pending ? '등록 중…' : '등록'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditManagerDialog({
  manager,
  onClose,
  onDone,
}: {
  manager: AdminReservationManager;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(manager.name);
  const [area, setArea] = useState(manager.area ?? '');
  const [active, setActive] = useState(manager.active);
  const [sortOrder, setSortOrder] = useState(String(manager.sortOrder));
  const [pending, startTransition] = useTransition();

  const submit = () => {
    startTransition(async () => {
      const result = await updateReservationManagerAction({
        id: manager.id,
        name,
        area,
        active,
        sortOrder: Number(sortOrder),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('저장했습니다.');
      onDone();
    });
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>담당자 수정</DialogTitle>
          <DialogDescription>
            멘션할 Lark 계정은 바꿀 수 없습니다. 사람이 바뀌면 새로 추가하고 이 담당자는 「사용 안
            함」으로 바꾸세요.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-manager-name">표시 이름 *</Label>
            <Input
              id="edit-manager-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={30}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-manager-area">담당 영역</Label>
            <Input
              id="edit-manager-area"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              maxLength={50}
              disabled={pending}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-manager-order">순서</Label>
              <Input
                id="edit-manager-order"
                type="number"
                min={0}
                max={999}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-manager-active">사용</Label>
              <div className="flex h-9 items-center gap-2">
                <Switch
                  id="edit-manager-active"
                  checked={active}
                  onCheckedChange={setActive}
                  disabled={pending}
                />
                <span className="text-muted-foreground text-sm">
                  {active ? '사용 중' : '사용 안 함'}
                </span>
              </div>
            </div>
          </div>
          {!active && manager.campaignCount > 0 && (
            <p className="text-xs text-amber-700">
              이 담당자가 지정된 캠페인 {manager.campaignCount}개는 다른 담당자로 바꾸기 전까지
              「예약 담당자 미지정」으로 처리됩니다.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            취소
          </Button>
          <Button disabled={pending || !name.trim()} onClick={submit}>
            {pending ? '저장 중…' : '저장'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
