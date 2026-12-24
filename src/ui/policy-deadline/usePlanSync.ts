"use client";

// 맞춤 할 일의 만들기·다시 읽기(NO.1061) — 글이 만들어지는 동안 20초마다 최대 15번 읽고, 그 뒤에는 「다시 읽기」로만 읽는다.
import { useEffect, useRef, useState } from "react";
import type { ActionPlanState, ActionPlanView } from "../../engine/action-plan";
import { fetchPolicyBrief, postGuidePlan } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { ACTION_COPY } from "./guide-copy";
import { guideErrorText } from "./useGuideToday";

const WAIT_MS = 20_000;
const MAX_READS = 15;

interface Input {
  endpoints: DeadlineEndpoints;
  customerKey: string;
  bucketKey: string;
  state: ActionPlanState | undefined;
  /** 읽기를 시작하는 때에 받아 둔다 — 그 뒤에 저장한 것이 이긴다. */
  stamp: () => number;
  onPlan: (plan: ActionPlanView, since: number) => void;
}

export function usePlanSync(input: Input) {
  const { customerKey, bucketKey, state } = input;
  const [reads, setReads] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = useRef(false);
  // 다시 그려져도 타이머를 새로 걸지 않도록 최신 값을 따로 담아 둔다.
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });
  const polling = state === "making" && reads < MAX_READS;

  /** 한 번 읽는다 — 실패하면 조용히 두고 다음 차례에 다시 읽는다. */
  const read = async (signal?: AbortSignal) => {
    const { endpoints, stamp, onPlan } = latest.current;
    const since = stamp();
    const view = await fetchPolicyBrief(endpoints, { bucketKey, customerKey }, signal).catch(() => null);
    if (view?.plan && !signal?.aborted) onPlan(view.plan, since);
  };

  useEffect(() => {
    if (!polling) return;
    const abort = new AbortController();
    let timer = 0;
    const run = () => {
      // 화면이 가려져 있으면 읽지 않고 세지도 않는다.
      if (document.visibilityState === "hidden") {
        timer = window.setTimeout(run, WAIT_MS);
        return;
      }
      void read(abort.signal).then(() => {
        if (!abort.signal.aborted) setReads((n) => n + 1);
      });
    };
    timer = window.setTimeout(run, WAIT_MS);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [polling, reads, customerKey, bucketKey]);

  /** 만들기·다시 읽기는 한 번에 하나만. */
  const once = async (work: () => Promise<void>) => {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    await work();
    guard.current = false;
    setBusy(false);
  };

  const make = () =>
    once(async () => {
      const { endpoints, stamp, onPlan } = latest.current;
      const since = stamp();
      try {
        const result = await postGuidePlan(endpoints, { customerKey, bucketKey });
        onPlan(result.plan, since);
        setReads(0);
      } catch (cause) {
        setError(guideErrorText(cause, ACTION_COPY.makeFailed));
      }
    });

  return {
    /** 읽는 중이거나 읽을 차례를 기다리는 중. */
    polling,
    busy,
    error,
    make: () => void make(),
    reread: () => void once(() => read()),
  };
}
