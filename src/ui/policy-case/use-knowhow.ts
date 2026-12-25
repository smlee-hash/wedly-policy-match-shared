"use client";
// 읽기 훅 둘과 보내기. 읽지 못한 것은 빈 목록이 아니라 「오류」나 「권한 없음」이다.
import { useEffect, useRef, useState } from "react";
import type { KnowhowForPolicy, KnowhowForWork } from "../../serve/policy-case/answer";
import type { CaseView, WorkStage } from "../../serve/policy-case/types";
import { COPY } from "./copy";

export type ReadState<T> = { status: "loading" } | { status: "error" } | { status: "denied" } | { status: "ready"; data: T };
export interface Knowhow<T> {
  state: ReadState<T>;
  reload: () => void;
}

const LOADING = { status: "loading" } as const;
/** 정책 사례는 이만큼씩. 서버가 한 번에 주는 것은 PAGE_MAX 까지다. */
const PAGE = 20;
const PAGE_MAX = 50;

export type Shape = Record<string, unknown>;
export const isObject = (value: unknown): value is Shape => typeof value === "object" && value !== null && !Array.isArray(value);
const hasLists = (data: Shape, names: string[]) => names.every((name) => Array.isArray(data[name]));

const isWork = (data: Shape) =>
  typeof data.level === "string" && typeof data.more === "number" && isObject(data.warningsByStage) && hasLists(data, ["cases", "others"]);
const isPolicy = (data: Shape) =>
  typeof data.total === "number" &&
  isObject(data.head) &&
  (data.blockers === null || Array.isArray(data.blockers)) &&
  hasLists(data, ["cases", "others", "tips", "rejectKinds"]);

export async function readKnowhow<T>(url: string, fits: (data: Shape) => boolean): Promise<ReadState<T>> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (res.status === 403 || res.status === 404) return { status: "denied" };
    if (!res.ok) return { status: "error" };
    const body: unknown = await res.json();
    if (!isObject(body) || body.success !== true || !isObject(body.data) || !fits(body.data)) return { status: "error" };
    const data: unknown = body.data;
    return { status: "ready", data: data as T };
  } catch {
    return { status: "error" };
  }
}

/** `url` 이 바뀌면 첫 그림부터 loading 이고 늦게 온 앞 답은 버린다. `read` 는 모듈 함수여야 한다. */
export function useRead<T>(url: string, read: (url: string, shown: T | null) => Promise<ReadState<T>>) {
  const [held, setHeld] = useState<{ url: string; state: ReadState<T> }>({ url, state: LOADING });
  const [tick, setTick] = useState(0);
  const state: ReadState<T> = held.url === url ? held.state : LOADING;

  // 다시 읽기가 「지금 보이는 만큼」을 알아야 한다. 아래 읽기 효과보다 먼저 있어야 한다.
  const shown = useRef<T | null>(null);
  useEffect(() => {
    shown.current = state.status === "ready" ? state.data : null;
  });

  useEffect(() => {
    let live = true;
    setHeld((prev) => (prev.url === url ? prev : { url, state: LOADING }));
    void read(url, shown.current).then((next) => {
      if (!live) return;
      // 보이는 것이 있는데 다시 읽기가 실패하면 그대로 둔다. 권한이 거둬진 것은 그대로 두지 않는다.
      setHeld((prev) => (next.status === "error" && prev.url === url && prev.state.status === "ready" ? prev : { url, state: next }));
    });
    return () => {
      live = false;
    };
  }, [url, tick, read]);

  const reload = () => {
    setHeld((prev) => (prev.url !== url || prev.state.status === "ready" ? prev : { url, state: LOADING }));
    setTick((n) => n + 1);
  };
  return { state, reload, setHeld };
}

const readWork = (url: string) => readKnowhow<KnowhowForWork>(url, isWork);

export function useWorkKnowhow(a: { endpoint: string; customerKey: string; bucketKey: string }): Knowhow<KnowhowForWork> {
  const query = new URLSearchParams({ customer: a.customerKey, bucket: a.bucketKey });
  const { state, reload } = useRead(`${a.endpoint}?${query}`, readWork);
  return { state, reload };
}

/** 뒤에 이어 붙이되 같은 id 는 하나만. */
function append(head: CaseView[], tail: CaseView[]): CaseView[] {
  const seen = new Set(head.map((item) => item.id));
  return [...head, ...tail.filter((item) => !seen.has(item.id))];
}

const readPage = (url: string, offset: number, limit: number) =>
  readKnowhow<KnowhowForPolicy>(`${url}&offset=${offset}&limit=${limit}`, isPolicy);

/** 처음에는 20건, 다시 읽을 때는 지금 보이는 만큼(한 번에 50까지 나눠서). */
async function readPolicy(url: string, shown: KnowhowForPolicy | null): Promise<ReadState<KnowhowForPolicy>> {
  const want = Math.max(PAGE, shown?.cases.length ?? 0);
  let cases: CaseView[] = [];
  for (;;) {
    const limit = Math.min(PAGE_MAX, want - cases.length);
    const next = await readPage(url, cases.length, limit);
    if (next.status !== "ready") return next;
    const merged = append(cases, next.data.cases);
    const done = merged.length >= want || next.data.cases.length < limit || merged.length === cases.length;
    cases = merged;
    if (done) return { status: "ready", data: { ...next.data, cases } };
  }
}

export function usePolicyKnowhow(a: {
  endpoint: string;
  bucketKey: string;
}): Knowhow<KnowhowForPolicy> & { more: () => void; moreBusy: boolean; moreFailed: boolean } {
  const url = `${a.endpoint}?${new URLSearchParams({ bucket: a.bucketKey })}`;
  const { state, reload, setHeld } = useRead(url, readPolicy);
  const [busyUrl, setBusyUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);

  const more = () => {
    if (state.status !== "ready" || inFlight.current === url) return;
    const before = state.data.cases;
    inFlight.current = url;
    setBusyUrl(url);
    setFailedUrl(null);
    void readPage(url, before.length, PAGE).then((next) => {
      if (inFlight.current === url) inFlight.current = null;
      setBusyUrl((prev) => (prev === url ? null : prev));
      // 실패하면 보이던 것은 두고 실패했다고만 알린다. 그사이 정책이 바뀌었으면 버린다.
      if (next.status === "error") return setFailedUrl(url);
      // 새 사례가 앞에 끼어 자리가 밀렸다 — 이어 붙일 것이 없으니 처음부터 다시 읽는다.
      if (next.status === "ready" && append(before, next.data.cases).length === before.length) return reload();
      setHeld((prev) => {
        if (prev.url !== url || prev.state.status !== "ready") return prev;
        if (next.status !== "ready") return { url, state: next };
        const cases = append(prev.state.data.cases, next.data.cases);
        return { url, state: { status: "ready", data: { ...next.data, cases } } };
      });
    });
  };

  return { state, reload, more, moreBusy: busyUrl === url, moreFailed: failedUrl === url };
}

const post = (body: object): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export interface UseRecord {
  kind: "seen" | "opened" | "help" | "taken";
  bucketKey: string;
  customerKey?: string;
  stage?: WorkStage;
  caseId?: string;
}

/** 쓰임 기록 — 기다리지 않고, 실패해도 화면에는 아무 일이 없다. */
export function recordUse(endpoint: string, { kind, bucketKey, customerKey, stage, caseId }: UseRecord): void {
  void fetch(endpoint, post({ action: kind, bucket: bucketKey, customer: customerKey, stage, caseId })).catch(() => {});
}

export type SendResult<T> = { ok: true; data: T } | { ok: false; message: string; conflict: boolean };

/** 누른 것 보내기. 400 · 409 는 서버가 한 말을, 그 밖의 실패는 다시 눌러 달라는 말을 준다. */
export async function sendKnowhow<T = unknown>(endpoint: string, body: object): Promise<SendResult<T>> {
  try {
    const res = await fetch(endpoint, post(body));
    const reply = (await res.json()) as { success?: boolean; data?: T; error?: { message?: string } };
    if (res.ok && reply.success === true && reply.data !== undefined) return { ok: true, data: reply.data };
    if (res.status === 400 || res.status === 409) {
      return { ok: false, message: reply.error?.message || COPY.saveFailed, conflict: res.status === 409 };
    }
  } catch {
    // 통신이 끊겼거나 답이 JSON 이 아니다 — 아래 말을 쓴다.
  }
  return { ok: false, message: COPY.saveFailed, conflict: false };
}
