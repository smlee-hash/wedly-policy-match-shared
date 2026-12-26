// 「컨설팅 진행 관리」 통로 부르기 — 화면 부품은 이 함수만 쓴다. 주소는 앱이 `endpoints` 로 넘긴다.
import type { JourneyView } from "../../serve/policy-journey/read";
import type { DutyLine } from "../../serve/policy-work/duty";
import type { NoFitRow, WorkCase, WorkData } from "../../serve/policy-work/types";

/** 서버가 알려 준 까닭을 그대로 보이고, `status` 로 권한 없음(403)과 먼저 바뀜(409)을 가른다. */
export class WorkRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "WorkRequestError";
  }
}

const READ_FAILED = "불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.";
const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";

async function call<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new WorkRequestError(0, fallback);
  }
  const body = (await response.json().catch(() => null)) as { success: true; data: T } | { success: false; error?: { message?: string } } | null;
  if (response.ok && body?.success) return body.data;
  throw new WorkRequestError(response.status, (body && !body.success && body.error?.message) || fallback);
}

const post = <T>(url: string, body: object): Promise<T> =>
  call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, SAVE_FAILED);

export function readWork(url: string, scope: "all" | "mine", signal?: AbortSignal): Promise<WorkData> {
  return call<WorkData>(`${url}?${new URLSearchParams({ scope })}`, { signal }, READ_FAILED);
}

/** 고객사 하나의 안 맞는 정책, 또는 정책 하나의 안 맞는 고객사. */
export type NoFitTarget = { customer: string } | { bucket: string };

export function readNoFits(url: string, target: NoFitTarget, scope: "all" | "mine", signal?: AbortSignal): Promise<NoFitRow[]> {
  return call<NoFitRow[]>(`${url}?${new URLSearchParams({ ...target, scope })}`, { signal }, READ_FAILED);
}

/** 고객사 한 곳의 정책 줄과 지난 통화. */
export function readJourney(url: string, customer: string, signal?: AbortSignal): Promise<JourneyView> {
  return call<JourneyView>(`${url}?${new URLSearchParams({ customer })}`, { signal }, READ_FAILED);
}

export type DutyValues = Partial<Record<DutyLine["fields"][number], string>>;
export type DutySave =
  | { action: "save"; values: DutyValues }
  | { action: "delay"; values: { date: string } }
  /** 전화를 안 받음 — 통화 기록을 남기고 다음 근무일로 옮긴다. 할 일은 끝나지 않는다. */
  | { action: "missed"; values: Record<string, never> }
  | { action: "undo"; values: Record<string, never> };

/** 고객 단위 할 일 저장. 판 번호를 함께 보내 남이 먼저 바꾼 것을 덮어쓰지 않는다. */
export function saveDuty(url: string, line: Pick<DutyLine, "id" | "version">, save: DutySave): Promise<{ text?: string }> {
  return post(url, { id: line.id, version: line.version, ...save });
}

export type JourneySave =
  | { action: "guide"; memo?: string }
  | { action: "decide"; decision: "go" | "hold"; followUpAt?: string; memo?: string }
  | { action: "decide"; decision: "exclude"; dismissReason: string; memo?: string }
  | { action: "later"; kind: "delay" | "missed"; followUpAt?: string; memo?: string }
  | { action: "later"; kind: "stuck"; why: string; followUpAt?: string; memo?: string }
  | { action: "link-outcome"; outcomeId: string }
  | { action: "rewind"; to: "found" | "guided" | "decided" }
  | { action: "undo"; eventId: string };

/** 저장한 뒤의 판 번호와 남긴 기록 번호. 되돌릴 때는 둘을 함께 보낸다. */
export interface JourneySaved {
  version?: number;
  eventIds?: string[];
}

/** 정책 한 건의 단계 저장. 돌려받은 `eventIds` 로 방금 저장한 것을 되돌린다. */
export function saveJourney(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey" | "version">, save: JourneySave): Promise<JourneySaved> {
  return post(url, { customerKey: item.customerKey, bucketKey: item.bucketKey, version: item.version, ...save });
}

/** 「다시 볼 때」 — 오전은 9시, 오후는 1시. 때를 고르지 않았으면 그날 아침에 나온다. */
export const followUpAt = (day: string, part: "am" | "pm" | null): string => `${day}T${part === "pm" ? "13" : "09"}:00:00+09:00`;
