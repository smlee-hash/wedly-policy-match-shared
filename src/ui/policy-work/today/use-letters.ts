// 이 화면에서 보낸 글을 기억한다. 접수된 글은 10초 뒤에 나가고, 그 뒤에도 못 갈 수 있다.
// 못 간 글을 「보냄」으로 두지 않으려고 몇 번 물어보고, 못 갔으면 화면 위에 알린다.
import { useCallback, useEffect, useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkView } from "../screen-types";
import { cancelLetter, readLetter, WorkRequestError, type LetterState, type LostLetter } from "../work-api";
import { useDraft } from "../work-drafts";
import type { JobDraft } from "./job-desk";
import type { Undo } from "./today-save";

export interface Letter {
  sendId: string;
  line: DutyLine;
  text: string;
  state: LetterState;
  /** 나가는 시각. */
  at: string;
  /** 못 간 까닭. */
  why: string | null;
  /** 접수한 때(ms)와 그 뒤 물어본 횟수. */
  since: number;
  looks: number;
  /** 함께 저장한 것을 되돌리는 일과, 되돌렸을 때 카드에 다시 넣을 것. */
  undo: Undo;
  kept: Partial<JobDraft>;
}

/** 접수한 뒤 이만큼 지날 때마다 갔는지 물어본다(ms). */
const LOOK_AT = [14_000, 30_000, 60_000, 120_000];
const NONE: Letter[] = [];
const none = (): Letter[] => NONE;

/** 가지 않은 글. 이 화면에서 보낸 글이면 `letter` 로 저장까지 되돌릴 수 있다. */
export interface Lost extends LostLetter {
  letter?: Letter;
}

// 전화로 알리고 닫은 글은 새로 고쳐도 다시 띄우지 않는다. 글이 아니라 접수 번호만 남긴다.
const CLOSED = "wedly:today:closed-letters";
const closedLetters = (): string[] => {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(CLOSED) ?? "[]");
    return Array.isArray(kept) ? kept.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
};
const keepClosed = (ids: string[]): void => {
  try {
    window.localStorage.setItem(CLOSED, JSON.stringify(ids.slice(-50)));
  } catch {
    // 저장소를 못 쓰면 이 화면을 여는 동안만 닫아 둔다.
  }
};

export interface Letters {
  failed: Lost[];
  add: (letter: Letter) => void;
  /** 이 글의 알림을 닫는다. */
  drop: (sendId: string) => void;
  /** 이 할 일로 보낸 글을 멈춘다. `gone` 은 이미 나가서 멈출 수 없다는 뜻이다. */
  stop: (dutyId: string) => Promise<"none" | "stopped" | "gone">;
}

/** `listed` 는 서버가 알려 준 가지 않은 글이다. 화면을 새로 열기 전에 보낸 글도 들어 있다. */
export function useLetters(view: WorkView, listed: readonly LostLetter[]): Letters {
  const { drafts, endpoints } = view;
  const url = endpoints.dutySend;
  const [letters, setLetters] = useDraft<Letter[]>(drafts, "today:letters", none);
  const [closed, setClosed] = useState(closedLetters);
  const patch = useCallback(
    (sendId: string, over: Partial<Letter>) => setLetters((now) => now.map((one) => (one.sendId === sendId ? { ...one, ...over } : one))),
    [setLetters],
  );
  useEffect(() => {
    if (!url) return;
    const timers = letters
      .filter((one) => one.state === "waiting" && one.looks < LOOK_AT.length)
      .map((one) =>
        setTimeout(
          () => {
            const looks = one.looks + 1;
            readLetter(url, one.sendId).then(
              ({ state, at, why }) => patch(one.sendId, { state, at, why: why ?? null, looks }),
              () => patch(one.sendId, { looks }),
            );
          },
          Math.max(0, one.since + LOOK_AT[one.looks] - Date.now()),
        ),
      );
    return () => timers.forEach(clearTimeout);
  }, [url, letters, patch]);

  const stop: Letters["stop"] = async (dutyId) => {
    // 되돌리기는 몇 초 뒤에 눌린다. 그린 값이 아니라 보관함의 지금 값을 본다.
    const kept = drafts.get<Letter[]>("today:letters") ?? NONE;
    const one = kept.findLast(({ line, state }) => line.id === dutyId && state !== "canceled");
    if (!url || !one || one.state === "failed") return "none";
    if (one.state === "sent") return "gone";
    try {
      await cancelLetter(url, one.sendId);
    } catch (error) {
      if (!(error instanceof WorkRequestError) || error.code !== "SENT") throw error;
      patch(one.sendId, { state: "sent" });
      return "gone";
    }
    patch(one.sendId, { state: "canceled" });
    return "stopped";
  };

  const mine = letters
    .filter((one) => one.state === "failed")
    .map((letter): Lost => ({ sendId: letter.sendId, id: letter.line.id, companyName: letter.line.companyName, why: letter.why, text: letter.text, letter }));
  // 같은 할 일로 이 화면에서 다시 보냈으면 앞의 실패는 알리지 않는다.
  const again = new Set(letters.filter(({ state }) => state !== "canceled").map(({ line }) => line.id));
  return {
    failed: [...mine, ...listed.filter(({ id }) => !again.has(id))].filter(({ sendId }) => !closed.includes(sendId)),
    add: (letter) => setLetters((now) => [...now, letter]),
    drop: (sendId) => {
      const ids = [...closed, sendId];
      setClosed(ids);
      keepClosed(ids);
    },
    stop,
  };
}
