// 「내 컨설팅 성과」의 읽기·저장 호출 — 응답은 `{ success, data }` / `{ success:false, error:{ message } }` 꼴이다.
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

export const failureOf = (error: unknown): KpiFailure =>
  error instanceof KpiRequestError ? { status: error.status, message: error.message } : { status: 0, message: "" };
