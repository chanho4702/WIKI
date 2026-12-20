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

/** 확인을 묻고 답을 기다린다 — 확인이면 true, 취소·Esc·바깥 클릭·대상 변경이면 false. */
export type AskConfirm = (request: ConfirmRequest) => Promise<boolean>;

interface PendingConfirm {
  request: ConfirmRequest;
  resolve: (ok: boolean) => void;
}

/**
 * 브라우저 기본 `window.confirm` 대신 DS ConfirmDialog로 묻는다(WIKI-1 B2 → WIKI-4 C).
 *
 * 기본 대화상자는 테마·글꼴·접근 이름이 우리 것이 아니고 탭 전체를 멈춘다. 호출부의 흐름은 그대로
 * 두려고 Promise로 묻는다: `if (!(await ask({...}))) return;`. 반환한 `dialog`를 화면 어딘가에 그려야 한다.
 *
 * 기본 confirm과 달리 이 대화상자는 **화면을 멈추지 않는다** — 떠 있는 동안에도 이동·다른 작업이 가능하다.
 * 그래서 두 가지를 지킨다(WIKI-4 Codex 리뷰):
 * - **질문은 줄을 선다.** 답을 못 받은 질문이 있을 때 새 질문이 오면 덮어쓰지 않고 뒤에 세운다 — 덮어쓰면
 *   사용자가 보고 누른 답이 다른 작업에 묶인다. 각 답은 그때 화면에 보이던 질문의 것이다.
 * - **대상이 바뀌면 전부 거절로 끝낸다.** `resetKey`(예: spaceId·pageId)가 바뀌거나 화면이 사라지면 남은
 *   질문을 모두 false로 닫는다 — 라우트만 바뀌고 컴포넌트가 재사용되면 옛 대상의 삭제를 새 화면에서
 *   확인하게 되기 때문이다.
 */
export function useConfirm(resetKey?: unknown): { ask: AskConfirm; dialog: ReactNode } {
  const queueRef = useRef<PendingConfirm[]>([]);
  const [current, setCurrent] = useState<ConfirmRequest | null>(null);

  const show = useCallback(() => setCurrent(queueRef.current[0]?.request ?? null), []);

  const ask = useCallback<AskConfirm>(
    (request) =>
      new Promise<boolean>((resolve) => {
        queueRef.current.push({ request, resolve });
        show();
      }),
    [show],
  );

  const settle = (ok: boolean) => {
    const head = queueRef.current.shift();
    head?.resolve(ok);
    show();
  };

  useEffect(
    () => () => {
      const pending = queueRef.current;
      queueRef.current = [];
      pending.forEach((entry) => entry.resolve(false));
      setCurrent(null);
    },
    [resetKey],
  );

  const dialog = (
    <ConfirmDialog
      open={current !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
      title={current?.title ?? ""}
      description={current?.description}
      confirmLabel={current?.confirmLabel}
      cancelLabel={current?.cancelLabel}
      danger={current?.danger}
      onConfirm={() => settle(true)}
    />
  );
  return { ask, dialog };
}
