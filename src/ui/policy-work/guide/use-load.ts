"use client";

// 대상(key)이 바뀌면 앞 읽기를 끊고 다시 읽는다. 같은 대상을 다시 읽을 때(stamp 만 바뀜)는 옛 값을 둔 채 바꾼다.
import { useEffect, useState } from "react";
import type { Load } from "./guide-types";

type Got<T> = { key: string } & ({ state: "ready"; value: T } | { state: "error" });

export function useLoad<T>(key: string | null, stamp: string, read: (signal: AbortSignal) => Promise<T>): Load<T> | null {
  const [got, setGot] = useState<Got<T> | null>(null);
  const [tick, setTick] = useState(0);
  // 대상이 바뀌면 앞 값을 버린다. 되돌아왔을 때 옛 값부터 보이지 않게.
  if (got && got.key !== key) setGot(null);

  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    read(abort.signal).then(
      (value) => {
        if (!abort.signal.aborted) setGot({ key, state: "ready", value });
      },
      () => {
        // 저장 뒤 다시 읽다 실패하면 보던 값을 그대로 둔다.
        if (!abort.signal.aborted) setGot((old) => (old?.key === key && old.state === "ready" ? old : { key, state: "error" }));
      },
    );
    return () => abort.abort();
    // `read` 는 그릴 때마다 새로 생긴다. 대상과 바뀜 표시가 바뀔 때만 다시 읽는다.
  }, [key, stamp, tick]);

  if (key === null) return null;
  if (got?.key !== key) return { state: "loading" };
  if (got.state === "ready") return { state: "ready", value: got.value };
  return {
    state: "error",
    retry: () => {
      setGot(null);
      setTick((n) => n + 1);
    },
  };
}
