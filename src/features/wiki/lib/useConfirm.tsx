import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@chanho/react";

export interface ConfirmRequest {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 되돌릴 수 없는 동작 — 확인 버튼을 위험색으로 */
  danger?: boolean;
}

/** 확인을 묻고 답을 기다린다 — 확인이면 true, 취소·Esc·바깥 클릭이면 false. */
export type AskConfirm = (request: ConfirmRequest) => Promise<boolean>;

/**
 * 브라우저 기본 `window.confirm` 대신 DS ConfirmDialog로 묻는다(WIKI-1 B2 → WIKI-4 C).
 *
 * 기본 대화상자는 테마·글꼴·접근 이름이 우리 것이 아니고 탭 전체를 멈춘다. 호출부의 흐름은 그대로
 * 두려고 Promise로 묻는다: `if (!(await ask({...}))) return;`. 반환한 `dialog`를 화면 어딘가에 그려야 한다.
 * 새로 물으면 답을 못 받은 이전 질문은 거절로 끝내고, 화면이 사라지면 남은 질문도 거절로 끝낸다
 * (기다리던 호출부가 영영 매달리지 않게).
 */
export function useConfirm(): { ask: AskConfirm; dialog: ReactNode } {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const resolveRef = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback<AskConfirm>(
    (next) =>
      new Promise<boolean>((resolve) => {
        resolveRef.current?.(false);
        resolveRef.current = resolve;
        setRequest(next);
      }),
    [],
  );

  const settle = (ok: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setRequest(null);
    resolve?.(ok);
  };

  useEffect(
    () => () => {
      resolveRef.current?.(false);
      resolveRef.current = null;
    },
    [],
  );

  const dialog = (
    <ConfirmDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
      title={request?.title ?? ""}
      description={request?.description}
      confirmLabel={request?.confirmLabel}
      cancelLabel={request?.cancelLabel}
      danger={request?.danger}
      onConfirm={() => settle(true)}
    />
  );
  return { ask, dialog };
}
