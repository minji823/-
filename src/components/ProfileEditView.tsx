'use client';

import { ArrowLeft, Check, ExternalLink, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { BlogOwnershipSection } from '@/components/BlogOwnershipSection';
import { InstagramAccountStatus, useInstagramCheck } from '@/components/InstagramAccountStatus';
import { NaverBlogStatus, useNaverBlogCheck } from '@/components/NaverBlogStatus';
import { PhoneChangeDialog } from '@/components/PhoneChangeDialog';
import { VerifiedSocialRow } from '@/components/SocialVerifiedInfo';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UnsavedChangesPrompt } from '@/components/UnsavedChangesGuard';
import { WithdrawAccountSection } from '@/components/WithdrawAccountSection';
import { useYouTubeCheck, YouTubeChannelStatus } from '@/components/YouTubeChannelStatus';
import { refreshMySocialProfilesAction, updateMyProfileAction } from '@/lib/actions/profile';
import { SOCIAL_PLATFORM_LABEL, type SocialPlatform } from '@/lib/domain/social';
import { isSyntheticEmail, isValidEmail } from '@/lib/email';
import { formatKoreanMobile } from '@/lib/phone';
import type { MyProfileInfo } from '@/lib/queries/me';
import type { SocialConnectionView } from '@/lib/queries/social-connections';
import { useUnsavedChangesWarning } from '@/lib/use-unsaved-changes-warning';

export function ProfileEditView({
  info,
  oauthEnabled = false,
  connections = [],
  applyReturnTo,
  hasPassword,
}: {
  info: MyProfileInfo;
  // 비밀번호 로그인 수단이 있는지(이메일 가입 또는 계정 통합 완료).
  hasPassword: boolean;
  oauthEnabled?: boolean;
  connections?: SocialConnectionView[];
  // 신청 폼에서 넘어왔을 때 돌아갈 캠페인 경로(?apply=1 포함). 있으면 상단에 돌아가기
  // 안내를 띄우고, 저장에 성공하면 그 신청 화면으로 바로 돌려보낸다.
  applyReturnTo?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(info.name);
  const [contactEmail, setContactEmail] = useState(info.contactEmail ?? '');
  // 직전 저장에서 이메일이 실제로 바뀌었을 때만 켜지는 표시. 다시 편집하면 꺼진다.
  const [contactEmailSaved, setContactEmailSaved] = useState(false);
  const [phoneDialogOpen, setPhoneDialogOpen] = useState(false);
  const [blogUrl, setBlogUrl] = useState(info.blogUrl ?? '');
  const [instagramUrl, setInstagramUrl] = useState(info.instagramUrl ?? '');
  const [youtubeUrl, setYoutubeUrl] = useState(info.youtubeUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [refreshing, startRefresh] = useTransition();

  // 인증된 블로그의 URL이 바뀐 채로 "저장"하면 소유권 인증이 폐기되므로, 저장
  // 시점에 한 번 확인 모달을 띄운다(편집만으로는 저장되지 않음).
  const blogOwnershipVerified = info.blogOwnership.status === 'verified';
  const [confirmOpen, setConfirmOpen] = useState(false);

  // 필드가 저장값과 다를 때(=사용자가 편집)만 라이브 검증을 돌린다. 그대로면
  // 빈 문자열을 넘겨 네트워크 요청 없이 저장된 스냅샷을 보여준다(페이지 로드마다
  // 무거운 채널 페이지를 받지 않도록).
  const blogDirty = blogUrl.trim() !== (info.blogUrl ?? '').trim();
  const instagramDirty = instagramUrl.trim() !== (info.instagramUrl ?? '').trim();
  const youtubeDirty = youtubeUrl.trim() !== (info.youtubeUrl ?? '').trim();
  const blogCheck = useNaverBlogCheck(blogDirty ? blogUrl : '');
  const instagramCheck = useInstagramCheck(instagramDirty ? instagramUrl : '');
  const youtubeCheck = useYouTubeCheck(youtubeDirty ? youtubeUrl : '');

  // 연락 이메일도 같은 dirty 규칙을 쓴다.
  const contactEmailDirty = contactEmail.trim() !== (info.contactEmail ?? '');
  // 비어 있으면 '해제'라서 형식 오류가 아니다.
  const contactEmailInvalid = contactEmail.trim() !== '' && !isValidEmail(contactEmail);
  const nameDirty = name.trim() !== info.name;

  // 저장 바가 세는 단위 = 사용자가 "한 군데 고쳤다"고 느끼는 단위(=필드)다.
  // 카드 수로 세면 연락처 카드에서 이메일만 고쳐도 "1곳"이라 같은 수가 나와 헷갈린다.
  const dirtyCount = [nameDirty, contactEmailDirty, blogDirty, instagramDirty, youtubeDirty].filter(
    Boolean,
  ).length;
  const isDirty = dirtyCount > 0;
  // 저장을 막는 이유. 바의 버튼이 잠겼는데 그 까닭이 저 위 필드에 적혀 있으면
  // 스크롤 밖이라 안 보인다 — 잠근 자리에서 같이 말해 준다.
  const blockReason = !name.trim()
    ? '이름을 입력해주세요.'
    : contactEmailInvalid
      ? '이메일 형식을 확인해주세요.'
      : null;
  // 저장이 성공하면 곧 refresh로 baseline이 바뀌지만 그 사이 잠깐 dirty로 남는다.
  // 저장 중에는 이탈 경고를 띄우지 않는다(사용자가 이미 저장을 택했다).
  const leaveGuard = useUnsavedChangesWarning(isDirty && !pending, '/me');

  // 편집 전 값으로 되돌린다. 저장 바에서만 부르므로 확인은 받지 않는다 —
  // 되돌린 직후 바가 사라지는 것 자체가 결과를 보여준다.
  const revert = () => {
    setName(info.name);
    setContactEmail(info.contactEmail ?? '');
    setBlogUrl(info.blogUrl ?? '');
    setInstagramUrl(info.instagramUrl ?? '');
    setYoutubeUrl(info.youtubeUrl ?? '');
    setContactEmailSaved(false);
    setError(null);
  };

  const emailIsReal = !isSyntheticEmail(info.email);
  // 이메일 로그인이 실제로 되는 계정. 카카오 전용 계정은 실제 이메일이 있어도 비밀번호가
  // 없어 그 주소로 로그인할 수 없다 — 아이디 칸에 주소를 보이면 로그인 아이디로 오해한다.
  const emailLogin = hasPassword && emailIsReal;

  const doSave = () => {
    setError(null);
    startTransition(async () => {
      const result = await updateMyProfileAction({
        name,
        contactEmail,
        blogUrl,
        instagramUrl,
        youtubeUrl,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (applyReturnTo) {
        // 신청하다 고치러 온 사람이다 — 저장했으면 할 일을 마친 것이니 바로 돌려보낸다.
        // 캠페인 상세가 ?apply=1을 보고 최신 프로필로 신청 모달을 다시 연다.
        toast.success('내 정보를 저장했습니다. 신청 화면으로 돌아갑니다.');
        // leaveTo — 편집 중 얹어 둔 가드 히스토리 엔트리를 덮어쓰며 떠난다(CampaignForm과 같은 방식).
        leaveGuard.leaveTo(applyReturnTo);
        return;
      }
      toast.success('내 정보를 저장했습니다.');
      setContactEmailSaved(contactEmailDirty);
      router.refresh();
    });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // 인증된 블로그의 URL이 바뀐 채로 저장하면 소유권 인증이 폐기됨 → 확인 모달.
    const blogChanged = blogUrl.trim() !== (info.blogUrl ?? '').trim();
    if (blogOwnershipVerified && blogChanged) {
      setConfirmOpen(true);
      return;
    }
    doSave();
  };

  const onRefresh = () => {
    startRefresh(async () => {
      const result = await refreshMySocialProfilesAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('채널의 최신 정보를 불러왔습니다.');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto max-w-3xl px-4 pt-6 pb-8">
      {applyReturnTo && (
        <div className="border-primary/30 bg-primary/5 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
          <p className="text-sm">
            캠페인 신청 중에 이동했습니다. 소셜 미디어를 수정해 저장하면 신청 화면으로 돌아갑니다.
          </p>
          <Button type="button" variant="outline" size="sm" asChild>
            <Link href={applyReturnTo}>
              <ArrowLeft className="mr-1 h-3.5 w-3.5" />
              신청으로 돌아가기
            </Link>
          </Button>
        </div>
      )}

      <div className="mb-6">
        <h2 className="mb-2">내 정보</h2>
        <p className="text-muted-foreground">
          이름·연락처와 소셜 미디어 URL을 관리하세요. 소셜 URL은 다음 캠페인 신청 시 자동으로
          입력됩니다.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">계정</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="name">이름 *</Label>
                <FieldState dirty={nameDirty} />
              </div>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="홍길동"
                required
              />
            </div>
            {/* 로그인 아이디. 앱에서 바꿀 수 없다 — auth.users와 트리거로 묶여 있고
                비밀번호 로그인이 이 값을 쓴다. 연락용 주소는 아래 「연락처」 카드.
                비밀번호 변경은 이메일 로그인이 있는 계정에만, 카카오 전용 계정에는 계정
                통합(이메일 로그인 추가)을 연결한다 — 변경 화면·서버도 같은 기준이다. */}
            <ReadOnlyRow
              label="아이디"
              value={emailLogin ? info.email : '카카오 로그인'}
              hint={
                emailLogin
                  ? '로그인에 사용하는 주소입니다.'
                  : '이메일 로그인을 추가하려면 계정 통합을 이용해주세요.'
              }
              action={
                <Button asChild variant="outline" size="sm">
                  <Link href={emailLogin ? '/change-password' : '/link-account'}>
                    {emailLogin ? '비밀번호 변경' : '계정 통합'}
                  </Link>
                </Button>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">연락처</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="contactEmail">이메일</Label>
                <FieldState dirty={contactEmailDirty} saved={contactEmailSaved} />
              </div>
              <Input
                id="contactEmail"
                type="email"
                value={contactEmail}
                onChange={(e) => {
                  setContactEmail(e.target.value);
                  // 다시 손대면 직전 저장 표시를 거둔다 — 남아 있으면 지금 화면의
                  // 값이 저장된 값이라고 잘못 읽힌다.
                  setContactEmailSaved(false);
                }}
                placeholder="you@example.com"
                aria-invalid={contactEmailInvalid || undefined}
              />
              {contactEmailInvalid ? (
                <p className="text-destructive text-xs">이메일 형식이 올바르지 않습니다.</p>
              ) : (
                <p className="text-muted-foreground text-xs">
                  운영팀이 연락할 주소입니다. 로그인 아이디와는 별개입니다.
                </p>
              )}
            </div>
            {/* 전화번호만 OTP 인증을 거친다 — 모든 알림톡의 수신처라서다. */}
            <ReadOnlyRow
              label="전화번호"
              value={info.phone ? formatKoreanMobile(info.phone) : '미등록'}
              hint="캠페인 안내 알림톡이 이 번호로 발송됩니다."
              action={
                // type="button" — 부모 form의 submit이 되면 안 된다.
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPhoneDialogOpen(true)}
                >
                  {info.phone ? '변경' : '등록'}
                </Button>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">소셜 미디어</CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? '불러오는 중...' : '소셜 정보 불러오기'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <SocialField
              id="blogUrl"
              dirty={blogDirty}
              label="블로그 URL"
              value={blogUrl}
              onChange={setBlogUrl}
              placeholder="https://blog.naver.com/yourname"
              status={
                blogDirty ? (
                  <NaverBlogStatus state={blogCheck} preview />
                ) : info.verifiedSocials.blog ? (
                  <VerifiedSocialRow
                    social={info.verifiedSocials.blog}
                    showLink={false}
                    showVerified={false}
                    showEmptyNote
                  />
                ) : null
              }
            />
            {/* 블로그 소유권 인증 — 저장된 blogUrl이 있고 수정 중이 아닐 때만. */}
            {info.blogUrl && !blogDirty && (
              <BlogOwnershipSection initial={info.blogOwnership} blogSaved />
            )}
            <SocialField
              id="instagramUrl"
              dirty={instagramDirty}
              label="인스타그램 URL"
              value={instagramUrl}
              onChange={setInstagramUrl}
              placeholder="https://instagram.com/yourname"
              status={
                instagramDirty ? (
                  <InstagramAccountStatus state={instagramCheck} />
                ) : info.verifiedSocials.instagram ? (
                  <VerifiedSocialRow
                    social={info.verifiedSocials.instagram}
                    showLink={false}
                    showVerified={false}
                    showEmptyNote
                  />
                ) : null
              }
            />
            <SocialField
              id="youtubeUrl"
              dirty={youtubeDirty}
              label="유튜브 URL"
              value={youtubeUrl}
              onChange={setYoutubeUrl}
              placeholder="https://youtube.com/@yourname"
              status={
                youtubeDirty ? (
                  <YouTubeChannelStatus state={youtubeCheck} />
                ) : info.verifiedSocials.youtube ? (
                  <VerifiedSocialRow
                    social={info.verifiedSocials.youtube}
                    showLink={false}
                    showVerified={false}
                    showEmptyNote
                  />
                ) : null
              }
            />
          </CardContent>
        </Card>

        <SocialConnectionsCard oauthEnabled={oauthEnabled} connections={connections} />

        {error && <p className="text-destructive text-sm">{error}</p>}

        {/* 변경이 있을 때만 올라오는 저장 바. 예전에는 카드 3장을 지나야 나오는
            맨 아래 버튼 하나였는데, 편집하는 동안 시야에 없어서 "저장해야 한다"는
            사실을 필드마다 문장으로 알려야 했다. 바가 그 역할을 대신하므로 필드에는
            조용한 「변경됨」 칩만 남긴다.

            submit 버튼이라 폼 안에 있어야 한다 — position:fixed는 DOM 위치와
            무관하게 화면에 고정되므로 폼 안에 두어도 시각적으로 같다. */}
        {isDirty && (
          <div className="border-border bg-card/95 supports-[backdrop-filter]:bg-card/75 fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur">
            <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3">
              {blockReason ? (
                <p className="text-destructive text-sm font-medium">{blockReason}</p>
              ) : (
                <p className="text-sm font-medium">저장하지 않은 변경 {dirtyCount}곳</p>
              )}
              <div className="ml-auto flex gap-2">
                <Button type="button" variant="ghost" onClick={revert} disabled={pending}>
                  되돌리기
                </Button>
                <Button type="submit" disabled={pending || blockReason !== null}>
                  {pending ? '저장 중...' : '저장'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </form>

      {/* 저장하지 않은 편집을 들고 떠나려 하면 한 번 되묻는다. 뒤로 가기·GNB 링크·
          탭 닫기를 훅이 가로챈다 — 캠페인 폼과 같은 훅·같은 창이다. */}
      <UnsavedChangesPrompt
        open={leaveGuard.prompting}
        onOpenChange={leaveGuard.setPrompting}
        onConfirm={leaveGuard.confirmLeave}
        description="지금 이 화면을 벗어나면 저장하지 않은 변경이 사라집니다."
        confirmLabel="저장하지 않고 나가기"
      />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>블로그 소유권 인증이 초기화됩니다</AlertDialogTitle>
            <AlertDialogDescription>
              블로그 URL을 변경하면 기존 소유권 인증이 폐기됩니다. 저장하시겠습니까?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmOpen(false)}>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                doSave();
              }}
            >
              저장
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 폼 바깥에 둔다 — 안에 넣으면 필드의 `name="phone" required`가 위 저장
          버튼의 네이티브 검증에 걸린다(PhoneChangeDialog 주석). */}
      <PhoneChangeDialog
        open={phoneDialogOpen}
        onOpenChange={setPhoneDialogOpen}
        currentPhone={info.phone}
      />

      <div className="mt-8">
        <WithdrawAccountSection phone={info.phone} />
      </div>

      {/* 저장 바가 화면 하단에 고정되므로 마지막 카드가 그 아래로 숨지 않도록
          바 높이만큼 비워 둔다. 폼이 아니라 페이지 끝에 두는 이유는 폼 뒤의
          「회원 탈퇴」 카드까지 가려지기 때문이다. */}
      {isDirty && <div aria-hidden className="h-20" />}
    </div>
  );
}

// 계정 연결(OAuth) 섹션. 연결이 켜지면 채널을 직접 인증해 팔로워·구독자 수를
// 받아온다(크롤링이 아니라 본인 동의 기반 API). 데모 단계에선 비활성이라
// "준비 중"만 안내한다. 토큰 등 민감 정보는 서버에만 있고 여기엔 표시용 핸들·
// 통계 스냅샷만 내려온다.
function SocialConnectionsCard({
  oauthEnabled,
  connections,
}: {
  oauthEnabled: boolean;
  connections: SocialConnectionView[];
}) {
  // 데모 단계에선 OAuth 연동이 꺼져 있어 카드 자체를 숨긴다(플래그를 켜면 노출).
  if (!oauthEnabled) return null;

  // 통계 수집이 가능한 채널만 노출(네이버 블로그는 공개 통계 API 없음).
  const platforms: SocialPlatform[] = ['youtube', 'instagram'];
  const byPlatform = new Map(connections.map((c) => [c.platform, c]));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">계정 연결</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-sm">
          채널을 직접 인증하면 구독자·팔로워 수를 자동으로 불러옵니다.
        </p>
        {platforms.map((platform) => {
          const conn = byPlatform.get(platform);
          return (
            <div
              key={platform}
              className="flex items-center justify-between rounded-md border px-3 py-2"
            >
              <div className="space-y-0.5">
                <p className="text-sm font-medium">{SOCIAL_PLATFORM_LABEL[platform]}</p>
                {conn ? (
                  <p className="text-xs text-emerald-600">연결됨 {conn.handle ?? ''}</p>
                ) : (
                  <p className="text-muted-foreground text-xs">연결 안 됨</p>
                )}
              </div>
              {conn ? (
                <a
                  href={`/api/social/${platform}/connect`}
                  className="text-muted-foreground text-xs underline"
                >
                  다시 연결
                </a>
              ) : (
                <a href={`/api/social/${platform}/connect`}>
                  <Button type="button" variant="outline" size="sm">
                    연결하기
                  </Button>
                </a>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

// 소셜 URL 입력 한 줄: 레이블 + (값이 있으면) 새 창 열기 버튼 + 입력 + 상태.
function SocialField({
  id,
  label,
  value,
  onChange,
  placeholder,
  status,
  dirty = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  status: React.ReactNode;
  dirty?: boolean;
}) {
  const trimmed = value.trim();
  const canOpen = /^https?:\/\//.test(trimmed);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>{label}</Label>
        {/* 「변경됨」은 우측 끝으로 밀어 다른 필드의 칩과 세로로 정렬시킨다. */}
        <span className="order-last ml-auto">
          <FieldState dirty={dirty} />
        </span>
        {canOpen && (
          <a
            href={trimmed}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground hover:text-primary inline-flex items-center"
            title="새 창에서 열기"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      {/* type="url"이 아니다 — 브라우저가 스킴 없는 주소(blog.naver.com/abc)를 제출 전에
          막아, 서버의 정규화(normalizeSocialUrl)가 돌 기회가 없다. 키보드만 URL용으로. */}
      <Input
        id={id}
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {status}
    </div>
  );
}

// 필드 라벨 옆의 조용한 상태 표시. 문장 대신 칩 하나로 줄인 이유는, "저장해야
// 반영된다"는 안내는 하단 저장 바가 한 번만 하면 충분하고 필드마다 반복하면
// 잔소리가 되기 때문이다. 여기서는 "어디를 고쳤는지"만 짚어 준다.
function FieldState({ dirty, saved = false }: { dirty: boolean; saved?: boolean }) {
  if (dirty) {
    return <span className="text-muted-foreground text-xs">변경됨</span>;
  }
  if (saved) {
    return (
      <span className="text-success flex items-center gap-1 text-xs">
        <Check className="h-3.5 w-3.5" /> 저장됨
      </span>
    );
  }
  return null;
}

function ReadOnlyRow({
  label,
  value,
  hint,
  action,
}: {
  label: string;
  value: string;
  hint?: string;
  // 라벨 줄 오른쪽에 붙는 조작(예: 전화번호 「변경」). 값 자체는 읽기 전용이고
  // 바꾸는 경로가 따로 있는 필드를 위한 자리다.
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-muted-foreground">{label}</Label>
        {action}
      </div>
      <p className="text-sm font-medium">{value}</p>
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}
