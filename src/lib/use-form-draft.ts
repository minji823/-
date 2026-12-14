'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// 저장 전에 폼을 벗어나도 작업물을 잃지 않게, 작성 중인 값을 **이 브라우저에** 담아
// 두고 다시 들어올 때 불러온다. 이탈 경고(use-unsaved-changes-warning)가 "잃기 전에
// 묻는" 쪽이고, 이쪽은 "잃어도 되찾는" 쪽이다.
//
// **서버 초안(DB 행)이 아니다.** 초안 상태를 DB에 두면 목록·권한·만료 정리 정책이 전부
// 딸려 오고, 이 레포는 그 draft 개념을 한 번 걷어냈다(2026-07-13). 여기서 필요한 건
// 사고 복구 하나뿐이라 브라우저 보관으로 충분하다. 대가는 명확하다 — 다른 기기·다른
// 브라우저에서는 보이지 않는다.
//
// 규약:
//  · save()는 값이 바뀔 때마다 불러도 된다. 실제 쓰기는 WRITE_DELAY_MS로 묶고, 값이
//    그대로면 쓰지 않는다.
//  · 탭을 닫거나 숨길 때(pagehide · visibilitychange) 그리고 언마운트 때 즉시 한 번 더
//    쓴다 — 마지막 타이핑이 타이머를 기다려 주지 않는 경로들.
//  · **화면에 들어온 시점에 담겨 있던 것만** available로 준다. 우리가 방금 쓴 값을 다시
//    「불러오기」로 권하면 안 되므로 마운트에 한 번만 읽고 메모리에 고정한다(그 뒤
//    localStorage가 새 값으로 덮여도 available은 그대로다).
//  · version이 다르거나 MAX_AGE_MS를 넘긴 것은 버린다. 폼 구조가 바뀌면 version을 올린다.
const WRITE_DELAY_MS = 700;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const KEY_PREFIX = 'campaignhub:draft:';

interface StoredDraft<T> {
  version: number;
  savedAt: number;
  baseline: string | null;
  data: T;
}

export interface AvailableDraft<T> {
  data: T;
  savedAt: number;
  // 이 초안이 기준으로 삼은 서버 값이 지금 화면의 것과 다르다 = 그 사이 캠페인이 다른
  // 곳에서 수정됐다. 불러오면 그 수정을 덮어쓰게 되므로 호출부가 경고 문구를 바꾼다.
  stale: boolean;
}

export interface FormDraft<T> {
  // 마운트 시점에 담겨 있던 초안. 없으면 null.
  available: AvailableDraft<T> | null;
  // 마지막으로 실제 쓰기가 성공한 시각. null이면 아직 보관된 것이 없다(용량 초과·
  // 시크릿 모드로 쓰기를 포기한 경우도 계속 null이라 「보관됨」 표시가 거짓말하지 않는다).
  savedAt: number | null;
  // 바뀐 값이 아직 안 써진 상태(쓰기를 묶는 동안). 표시용.
  saving: boolean;
  save: (data: T) => void;
  // 보관본을 지운다(배너의 [삭제], 저장·삭제 성공). 예약된 쓰기도 함께 취소한다.
  discard: () => void;
  // 배너만 닫는다. 보관본은 남는다(불러온 직후 — 계속 편집하면 그 위에 덮인다).
  dismiss: () => void;
}

export function useFormDraft<T>({
  key,
  version,
  // 초안을 만든 시점의 서버 값 지문. 수정 폼에서 stale 판정에 쓴다.
  baseline = null,
}: {
  key: string;
  version: number;
  baseline?: string | null;
}): FormDraft<T> {
  const storageKey = `${KEY_PREFIX}${key}`;
  const [available, setAvailable] = useState<AvailableDraft<T> | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // 직렬화된 data와 그 시각. 쓰기를 묶는 동안 여기 고여 있다가 flush가 한 번에 쓴다.
  const bodyRef = useRef<string | null>(null);
  const bodySavedAtRef = useRef(0);
  const writtenBodyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  // 한 번 실패하면(용량 초과·시크릿 모드) 더 시도하지 않는다.
  const givenUpRef = useRef(false);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const body = bodyRef.current;
    if (body === null || body === writtenBodyRef.current || givenUpRef.current) {
      setSaving(false);
      return;
    }
    const at = bodySavedAtRef.current;
    // data는 이미 직렬화된 문자열이라 그대로 끼운다 — parse해서 다시 stringify하지 않는다.
    const payload = `{"version":${version},"savedAt":${at},"baseline":${JSON.stringify(baseline)},"data":${body}}`;
    try {
      window.localStorage.setItem(storageKey, payload);
    } catch {
      // 임시 보관은 있으면 좋은 기능이다 — 실패해도 폼 자체는 멀쩡하니 조용히 접는다.
      givenUpRef.current = true;
      setSaving(false);
      return;
    }
    writtenBodyRef.current = body;
    setSavedAt(at);
    setSaving(false);
  }, [baseline, storageKey, version]);

  const save = useCallback(
    (data: T) => {
      if (givenUpRef.current) return;
      let body: string;
      try {
        body = JSON.stringify(data);
      } catch {
        // 직렬화할 수 없는 값이 섞였다(순환 참조 등). 보관을 접는다.
        givenUpRef.current = true;
        return;
      }
      if (body === bodyRef.current) return;
      bodyRef.current = body;
      bodySavedAtRef.current = Date.now();
      setSaving(true);
      // 예약이 이미 있으면 값만 갈아 둔다 — 쓰기는 WRITE_DELAY_MS에 한 번으로 묶인다.
      if (timerRef.current !== null) return;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        flush();
      }, WRITE_DELAY_MS);
    },
    [flush],
  );

  const discard = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    bodyRef.current = null;
    writtenBodyRef.current = null;
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // 지우기 실패는 무시한다 — 다음 save가 덮거나, 만료로 사라진다.
    }
    setSavedAt(null);
    setSaving(false);
    setAvailable(null);
  }, [storageKey]);

  const dismiss = useCallback(() => setAvailable(null), []);

  // 마운트에 한 번 읽는다. localStorage는 렌더 중에 읽을 수 없다 — 서버 렌더에는 없는
  // 값이라 배너가 하이드레이션을 어긋나게 한다. 그래서 이펙트에서 읽고 state로 올린다.
  useEffect(() => {
    let stored: StoredDraft<T> | null = null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      stored = raw ? (JSON.parse(raw) as StoredDraft<T>) : null;
    } catch {
      stored = null;
    }
    if (!stored) return;
    if (stored.version !== version || Date.now() - stored.savedAt > MAX_AGE_MS) {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // 무시 — 다음 save가 덮는다.
      }
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 위 사유(마운트 후 1회 읽기)
    setAvailable({
      data: stored.data,
      savedAt: stored.savedAt,
      stale: stored.baseline !== baseline,
    });
  }, [baseline, storageKey, version]);

  // 타이머를 기다려 주지 않는 이탈 경로들. 언마운트(앱 내 이동)도 여기서 잡는다.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
      flush();
    };
  }, [flush]);

  return { available, savedAt, saving, save, discard, dismiss };
}
