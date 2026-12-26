// 「내 컨설팅 성과」의 읽기·저장 호출 — 응답은 `{ success, data }` / `{ success:false, error:{ message } }` 꼴이다.
import type { KpiPeerNames } from "../../serve/consulting-kpi/types";

export interface KpiFailure {
  status: number;
  message: string;
}

export class KpiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Envelope<T> {
  success?: boolean;
  data?: T;
  error?: { message?: string };
}

export async function requestKpi<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!response.ok || !body?.success || body.data === undefined) {
    throw new KpiRequestError(response.status, body?.error?.message ?? "");
  }
  return body.data;
}

interface KpiSettings {
  names: string[];
  version: string | number;
  peerNames: KpiPeerNames;
}

export const readPeerNames = async (url: string, signal?: AbortSignal): Promise<KpiPeerNames> =>
  (await requestKpi<KpiSettings>(url, { signal, cache: "no-store" })).peerNames;

/** 설정은 다른 값과 함께 저장되므로, 저장 직전에 다시 읽어 판 번호를 맞춘다. */
export async function savePeerNames(url: string, peerNames: KpiPeerNames): Promise<void> {
  const stored = await requestKpi<KpiSettings>(url, { cache: "no-store" });
  await requestKpi<unknown>(url, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ names: stored.names, baseVersion: stored.version, peerNames }),
  });
}

export const failureOf = (error: unknown): KpiFailure =>
  error instanceof KpiRequestError ? { status: error.status, message: error.message } : { status: 0, message: "" };
