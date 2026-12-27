"use client";
import { useEffect, useState } from "react";
import type { JourneyHistory } from "../../../serve/policy-journey/history";
import type { WorkCase } from "../../../serve/policy-work/types";
import { WorkRequestError } from "../../policy-work/work-api";
import { readHistory } from "../journey-api";
import type { CaseRead } from "../types";

interface Held {
  status: CaseRead["status"];
  data: JourneyHistory | null;
}

/** 이 건의 기록. `version` 이 바뀌면 다시 읽고, 다시 읽는 동안과 실패했을 때는 보이던 것을 그대로 둔다. */
export function useHistory(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey">, version: string) {
  const { customerKey, bucketKey } = item;
  const [held, setHeld] = useState<Held>({ status: "loading", data: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    readHistory(url, { customerKey, bucketKey }, stop.signal).then(
      (data) => {
        if (!stop.signal.aborted) setHeld({ status: "ready", data });
      },
      (error: unknown) => {
        if (stop.signal.aborted) return;
        const denied = error instanceof WorkRequestError && (error.status === 403 || error.status === 404);
        setHeld((previous) => ({ status: denied ? "denied" : "error", data: denied ? null : previous.data }));
      },
    );
    return () => stop.abort();
  }, [url, customerKey, bucketKey, version, tick]);
  return {
    ...held,
    reload: () => {
      setHeld((previous) => (previous.data ? previous : { status: "loading", data: null }));
      setTick((count) => count + 1);
    },
  };
}
