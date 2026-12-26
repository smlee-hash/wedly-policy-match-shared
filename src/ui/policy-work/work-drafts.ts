// 저장하지 않은 글을 화면이 떠 있는 동안 맡아 두는 곳.
// 작업판은 다른 건 · 다른 탭으로 옮기면 사라졌다 다시 그려진다. 적던 글을 작업판 안에만 두면 그때 함께 지워진다.
import { useCallback, useState } from "react";

/** 가장 최근에 저장한 곳의 이름을 맡아 두는 이름. 「되돌리기」는 이 한 곳에만 있다. */
export const LATEST = "latest-save";

export interface WorkDrafts {
  get: <T>(key: string) => T | undefined;
  /** undefined 를 넣으면 지운다. */
  set: (key: string, value: unknown) => void;
}

export function createDrafts(): WorkDrafts {
  const kept = new Map<string, unknown>();
  return {
    get: <T,>(key: string) => kept.get(key) as T | undefined,
    set: (key, value) => {
      if (value === undefined) kept.delete(key);
      else kept.set(key, value);
    },
  };
}

/** `useState` 처럼 쓰되 값은 보관함에 있다. 저장에 성공하면 셋째 값으로 비운다. */
export function useDraft<T>(
  drafts: WorkDrafts,
  key: string,
  fresh: () => T,
): [T, (next: T | ((now: T) => T)) => void, () => void] {
  const [, redraw] = useState(0);
  const set = useCallback(
    (next: T | ((now: T) => T)) => {
      // 한 번에 두 번 불러도 앞의 값이 지워지지 않게 그린 값이 아니라 보관함의 값에서 잇는다.
      drafts.set(key, typeof next === "function" ? (next as (now: T) => T)(drafts.get<T>(key) ?? fresh()) : next);
      redraw((count) => count + 1);
    },
    [drafts, key, fresh],
  );
  const clear = useCallback(() => {
    drafts.set(key, undefined);
    redraw((count) => count + 1);
  }, [drafts, key]);
  return [drafts.get<T>(key) ?? fresh(), set, clear];
}
