"use client";
// 「푼 방법 가져오기」가 돌아보기의 「어떻게 풀었나요」 칸에 닿는 길. 적는 칸이 떠 있는 동안에만 열린다.
import { useEffect, useRef, useState } from "react";

export interface FillTarget {
  field: "solvedNote";
  /** 붙이거나 뺐으면 true. */
  fill: (fill: { slot: "C1"; field: "solvedNote" | "memo"; text: string; undo: boolean }) => boolean;
}

/** 건 번호별로 지금 떠 있는 칸. */
const targets = new Map<string, FillTarget>();
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

/** 이 건에 지금 붙일 수 있는 칸. 없으면 null. */
export function useSolvedField(caseId: string): FillTarget | null {
  const target = targets.get(caseId) ?? null;
  const [, setTurn] = useState(0);
  useEffect(() => {
    const check = () => {
      if ((targets.get(caseId) ?? null) !== target) setTurn((turn) => turn + 1);
    };
    listeners.add(check);
    // 그린 뒤 듣기 시작하기 전에 바뀌었을 수 있다.
    check();
    return () => {
      listeners.delete(check);
    };
  }, [caseId, target]);
  return target;
}

/** 적는 칸이 떠 있는 동안 자기를 붙일 칸으로 내놓는다. `fill` 은 늘 지금 그려진 것을 부른다. */
export function useSolvedFieldTarget(caseId: string, fill: FillTarget["fill"]): void {
  const latest = useRef(fill);
  useEffect(() => {
    latest.current = fill;
  });
  useEffect(() => {
    const target: FillTarget = { field: "solvedNote", fill: (request) => latest.current(request) };
    targets.set(caseId, target);
    changed();
    return () => {
      // 같은 건의 다른 칸이 이미 들어섰으면 그것을 지우지 않는다.
      if (targets.get(caseId) !== target) return;
      targets.delete(caseId);
      changed();
    };
  }, [caseId]);
}
