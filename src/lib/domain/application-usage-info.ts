// 확정 이후 관리자·입점사가 인플루언서에게 전달하는 「이용 정보」 — 이용권·바우처·
// 예약 확인서 같은 **파일**과 안내 **문구**.
//
// contentAssetUrls(콘텐츠 작성용 사진)와 방향은 같지만 성격이 다르다:
//   · contentAssetUrls — 리턴 콘텐츠를 쓰라고 주는 소재. 공개 버킷 URL. awaiting_return에서만 쓴다.
//   · 이용 정보        — 이 사람 앞으로 발급된 개인 지급물. **비공개 버킷 경로**를 담고
//                        열람은 5분 서명 URL로만 한다. 확정 직후부터 필요하다.
// 그래서 컬럼을 나눴고, 여기의 파일은 신청/확정 첨부와 같은 버킷(application-attachments)·
// 같은 경로 규칙(`{지원자프로필id}/{uuid}`)을 쓴다 — 관리자가 올려도 소유자 폴더는 지원자다.
//
// 저장 위치: Application.usageFiles / usageNote / usageInfoUpdatedAt / usageInfoNotifiedAt

import type { ApplicationStatus } from './application';

// 전달 파일 한 건. ExtraAnswerFile과 **구조적으로 동일**하지만(그래서
// AttachmentField<UsageFile>·AttachmentLinkList가 그대로 성립한다) 뜻이 반대라 —
// 저쪽은 인플루언서가 낸 것, 이쪽은 인플루언서가 받는 것 — 타입을 따로 둔다.
export interface UsageFile {
  path: string;
  // 관리자가 올린 원본 파일명. 인플루언서 화면에 그대로 보이고 다운로드 파일명이 된다.
  name: string;
  size: number;
  mimeType: string;
}

// 이용권 여러 장(성인/소아, 동반인 몫)에 예약 확인서·안내문까지 붙는 경우를 감안한 상한.
// 그 이상은 압축 파일 한 개로 올리는 편이 인플루언서에게도 낫다.
export const USAGE_FILE_MAX_COUNT = 10;

// 안내 문구. 화면은 5줄짜리 textarea지만 URL 한두 개가 섞이면 줄이 금방 넘어가므로
// 글자수로 잡는다(신청 답변의 textarea 상한 2000자보다 좁게 — 여긴 안내 한 문단이다).
export const USAGE_NOTE_MAX_LENGTH = 1000;

// 파일 용량·형식은 **버킷이 정한다** — application-attachments를 그대로 쓰므로
// validateExtraAnswerFile / EXTRA_ANSWER_FILE_MIME_TYPES를 그대로 재사용한다.
// 여기에 같은 값을 다시 선언하면 버킷 설정과 두 벌이 되어 갈라진다.

// 이용 정보를 다룰 수 있는 구간 — **확정이 완료된 이후 전체**.
//
// 두 확정 경로를 모두 담는다: 체험단은 confirmed에 머물지만 기자단은 확정 즉시
// awaiting_return으로 간다(selfServiceActions 참고).
//
// `confirmation_review`는 **제외한다** — 확정 정보를 낸 뒤 관리자 승인을 기다리는
// 단계이고, 승인 전에 이용권을 내주면 재제출 요청으로 되돌릴 때 회수할 방법이 없다.
// 종료·이탈 상태(rejected·cancelled·no_show)도 제외한다.
const USAGE_INFO_STATUSES: readonly ApplicationStatus[] = [
  'confirmed',
  'in_progress',
  'awaiting_return',
  'under_review',
  'completed',
  'paid',
];

export function showsUsageInfo(status: ApplicationStatus): boolean {
  return USAGE_INFO_STATUSES.includes(status);
}

// 전달된 것이 하나라도 있는가. 파일만 주거나 문구만 주는 경우가 다 있다
// (좌석 안내만 문자처럼 주기도 하고, 바우처 PDF만 주기도 한다).
export function hasUsageInfo(files: readonly UsageFile[], note: string | undefined): boolean {
  return files.length > 0 || Boolean(note && note.trim());
}

// 표시용 파서. 형태가 어긋난 원소는 버린다 — 최악이 "안 보인다"라 엄격해도 된다.
export function parseUsageFiles(raw: unknown): UsageFile[] {
  if (!Array.isArray(raw)) return [];
  const files: UsageFile[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const v = item as Record<string, unknown>;
    if (typeof v.path !== 'string' || v.path === '') continue;
    if (typeof v.name !== 'string') continue;
    files.push({
      path: v.path,
      name: v.name,
      size: typeof v.size === 'number' ? v.size : 0,
      mimeType: typeof v.mimeType === 'string' ? v.mimeType : '',
    });
  }
  return files;
}

// 경로만 긁어 오는 **관대한** 수집기. extraAnswerFilePathsFromJson과 같은 이유로
// 위 표시용 파서와 나눠 둔다: 쓰이는 자리가 "이 경로가 아직 참조 중인가"를 묻는 곳
// (삭제 거부·서명 URL 부착 검사)뿐이고, 그 판정에서는 **모르면 남긴다**가 맞다.
// 엄격한 파서를 여기 쓰면 name이 빠진 원소 하나 때문에 전달된 이용권이 삭제된다.
export function usageFilePathsFromJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const path = (item as Record<string, unknown>).path;
    if (typeof path === 'string' && path !== '') paths.push(path);
  }
  return paths;
}
