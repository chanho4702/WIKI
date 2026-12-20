import { useCallback, useEffect, useRef, useState } from "react";
import { type LocalDraft, type LocalDraftSaveResult, clearLocalDraft, saveLocalDraft } from "./localDraft";

export type LocalDraftStatus = "idle" | "pending" | LocalDraftSaveResult;

/** 입력이 멈춘 뒤 이만큼 지나면 브라우저에 담는다 — 키마다 직렬화하지 않는다. */
export const LOCAL_DRAFT_DEBOUNCE_MS = 800;

export interface LocalDraftAutosave {
  status: LocalDraftStatus;
  /** 브라우저가 오프라인이라고 알린 상태 — 서버 저장이 안 되는 동안 "이 브라우저에만" 남는다는 뜻을 보인다. */
  online: boolean;
  /** 편집이 바뀌었다 — 디바운스 뒤 `read()`로 지금 내용을 읽어 담는다. */
  schedule: () => void;
  /** 복구본을 지운다(저장·게시 성공, 사용자가 버림). 진행 중인 디바운스도 취소한다. */
  clear: () => void;
}

/**
 * 로컬 복구본 디바운스 저장(WIKI-4) — 공동 편집이 꺼진 설치의 편집 화면이 쓴다.
 *
 * `read`가 null을 주면(바뀐 게 없음 — 되돌렸거나 아직 손대지 않음) 남은 복구본을 지우고, undefined면(편집기가
 * 이미 닫혀 지금 내용을 읽을 수 없음) 남은 복구본을 그대로 둔다. 탭을 닫는 순간
 * (pagehide) 남은 디바운스는 바로 담는다 — 마지막 몇 글자가 사라지지 않게.
 */
export function useLocalDraftAutosave(options: {
  enabled: boolean;
  key: string | null;
  read: () => Omit<LocalDraft, "savedAt"> | null | undefined;
}): LocalDraftAutosave {
  const { enabled, key } = options;
  const [status, setStatus] = useState<LocalDraftStatus>("idle");
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const readRef = useRef(options.read);
  readRef.current = options.read;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persist = useCallback(() => {
    timer.current = null;
    if (!enabled || key === null) return;
    const draft = readRef.current();
    if (draft === undefined) return;
    if (draft === null) {
      clearLocalDraft(key);
      setStatus("idle");
      return;
    }
    setStatus(saveLocalDraft(key, draft));
  }, [enabled, key]);

  const schedule = useCallback(() => {
    if (!enabled || key === null) return;
    if (timer.current !== null) clearTimeout(timer.current);
    setStatus("pending");
    timer.current = setTimeout(persist, LOCAL_DRAFT_DEBOUNCE_MS);
  }, [enabled, key, persist]);

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    if (key !== null) clearLocalDraft(key);
    setStatus("idle");
  }, [key]);

  // 문서가 바뀌면(키 변경) 앞 문서의 디바운스를 그 문서 키로 마저 담고 상태를 비운다
  useEffect(() => {
    setStatus("idle");
    const flush = () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        persist();
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [persist]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  return { status, online, schedule, clear };
}
