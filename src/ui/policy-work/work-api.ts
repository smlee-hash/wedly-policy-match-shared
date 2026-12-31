// 「컨설팅 진행 관리」 통로 부르기 — 화면 부품은 이 함수만 쓴다. 주소는 앱이 `endpoints` 로 넘긴다.
import type { FailureCategory } from "../../customer-outcome/failure";
import type { OutcomeKind } from "../../customer-outcome/judgment";
import { SEEN_KINDS, type DutyOutcomeId } from "../../serve/policy-duty/today-types";
import type { JourneyView } from "../../serve/policy-journey/read";
import type { PolicyLibraryView } from "../../serve/policy-library/read";
import type { DutyLine } from "../../serve/policy-work/duty";
import type { NoFitRow, WaitingQuestions, WorkCase, WorkData } from "../../serve/policy-work/types";

/** 서버가 알려 준 까닭을 그대로 보이고, `status` 로 권한 없음(403)과 먼저 바뀜(409)을 가른다. */
export class WorkRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** 서버가 붙인 까닭 이름(`NO_PHONE` · `STALE` …). 글이 아니라 이 이름으로 가른다. */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "WorkRequestError";
  }
}

const READ_FAILED = "불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.";
const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";

async function send<T>(url: string, init: RequestInit, fallback: string): Promise<{ data: T; headers: Headers }> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new WorkRequestError(0, fallback);
  }
  const body = (await response.json().catch(() => null)) as { success: true; data: T } | { success: false; error?: { code?: string; message?: string } } | null;
  if (response.ok && body?.success) return { data: body.data, headers: response.headers };
  const error = body && !body.success ? body.error : undefined;
  throw new WorkRequestError(response.status, error?.message || fallback, error?.code ?? null);
}

const call = async <T>(url: string, init: RequestInit, fallback: string): Promise<T> => (await send<T>(url, init, fallback)).data;

export const post = <T>(url: string, body: object, { signal, fallback = SAVE_FAILED }: { signal?: AbortSignal; fallback?: string } = {}): Promise<T> =>
  call<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }, fallback);

/**
 * 번호를 본문에 실어 읽기만 하는 요청. 사람이 누른 저장이 아니라서, 볼 수만 있는 계정에게
 * 「수정 권한 없음」 알림을 띄우지 말라고 머리말을 싣는다(ERP `AUTO_SAVE_HEADER`). 권한은 서버가 그대로 본다.
 */
export const ask = <T>(url: string, body: object, signal?: AbortSignal): Promise<T> =>
  call<T>(url, { method: "POST", headers: { "Content-Type": "application/json", "x-wedly-auto": "1" }, body: JSON.stringify(body), signal }, READ_FAILED);

/** `only` 를 주면 그 고객들만 읽는다(20곳까지). 답의 모양은 같다. */
export function readWork(url: string, scope: "all" | "mine", signal?: AbortSignal, only?: readonly string[]): Promise<WorkData> {
  // 저장하면 목록부터 다시 읽는다. 그 전에 떠난 기록 읽기에 새 읽기가 붙으면 저장 전 기록이 보인다.
  journeys.clear();
  const query = new URLSearchParams({ scope });
  for (const key of only ?? []) query.append("only", key);
  return call<WorkData>(`${url}?${query}`, { signal }, READ_FAILED);
}

/** 방금 읽은 답이 아니라 서버가 쥐고 있던 답이라는 표시. */
export const KEPT_ANSWER_HEADER = "x-wedly-kept";
/** 쥐고 있던 답을 읽기 시작한 뒤에 바뀐 고객 열쇠들. */
const KEPT_BEHIND_HEADER = "x-wedly-kept-behind";

/** 바뀐 고객 열쇠. 없으면 null, 하나씩 읽기에 너무 많거나 알 수 없으면 `many`. */
export type KeptBehind = string[] | "many" | null;

function behindOf(raw: string | null): KeptBehind {
  if (!raw) return null;
  const parts = raw.split(",");
  if (raw === "many" || parts.length > 20) return "many";
  try {
    return parts.map((part) => decodeURIComponent(part));
  } catch {
    return "many";
  }
}

/** 처음 열 때만 쓴다: 서버가 쥐고 있는 마지막 답을 받는다. 쥔 것이 없으면 방금 읽은 답이 오고 `kept` 가 거짓이다. */
export async function readLastWork(url: string, scope: "all" | "mine", signal?: AbortSignal): Promise<{ data: WorkData; kept: boolean; behind: KeptBehind }> {
  journeys.clear();
  const { data, headers } = await send<WorkData>(`${url}?${new URLSearchParams({ scope, last: "1" })}`, { signal }, READ_FAILED);
  return { data, kept: headers.get(KEPT_ANSWER_HEADER) === "1", behind: behindOf(headers.get(KEPT_BEHIND_HEADER)) };
}

/** 고객사 하나의 안 맞는 정책, 또는 정책 하나의 안 맞는 고객사. */
export type NoFitTarget = { customer: string } | { bucket: string };

export function readNoFits(url: string, target: NoFitTarget, scope: "all" | "mine", signal?: AbortSignal): Promise<NoFitRow[]> {
  return call<NoFitRow[]>(`${url}?${new URLSearchParams({ ...target, scope })}`, { signal }, READ_FAILED);
}

/** 「강사 질문함」의 답을 기다리는 질문. */
export function readWaitingQuestions(url: string, scope: "all" | "mine", signal?: AbortSignal): Promise<WaitingQuestions> {
  return call<WaitingQuestions>(`${url}?${new URLSearchParams({ scope })}`, { signal }, READ_FAILED);
}

const LIBRARY_FAILED = "정책 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.";

/** 정책 하나의 자료(확인이 끝난 것만). */
export function readPolicyLibrary(url: string, bucket: string, signal?: AbortSignal): Promise<PolicyLibraryView> {
  return call<PolicyLibraryView>(`${url}?${new URLSearchParams({ bucket })}`, { signal }, LIBRARY_FAILED);
}

interface Flight {
  answer: Promise<JourneyView>;
  abort: AbortController;
  waiting: number;
}
/** 읽는 중인 고객사 기록. 한 화면의 조각 여럿이 함께 불러도 요청은 하나다 — 끝나면 지워 다음에는 새로 읽는다. */
const journeys = new Map<string, Flight>();

/** 고객사 한 곳의 정책 줄과 지난 통화. */
export function readJourney(url: string, customer: string, signal?: AbortSignal): Promise<JourneyView> {
  const address = `${url}?${new URLSearchParams({ customer })}`;
  let flight = journeys.get(address);
  if (!flight) {
    const abort = new AbortController();
    const fresh: Flight = { abort, waiting: 0, answer: call<JourneyView>(address, { signal: abort.signal }, READ_FAILED) };
    const forget = () => {
      if (journeys.get(address) === fresh) journeys.delete(address);
    };
    void fresh.answer.then(forget, forget);
    journeys.set(address, fresh);
    flight = fresh;
  }
  const shared = flight;
  shared.waiting += 1;
  return new Promise((resolve, reject) => {
    // 한 곳이 그만 받아도 다른 곳의 답은 끊지 않는다. 받을 곳이 없으면 요청을 끊어, 저장 뒤 다시 읽기가 옛 답에 붙지 않게 한다.
    const leave = () => {
      shared.waiting -= 1;
      if (shared.waiting === 0) {
        if (journeys.get(address) === shared) journeys.delete(address);
        shared.abort.abort();
      }
      reject(signal!.reason);
    };
    if (signal?.aborted) return leave();
    signal?.addEventListener("abort", leave, { once: true });
    void shared.answer.then(resolve, reject).finally(() => signal?.removeEventListener("abort", leave));
  });
}

/** `time`(HH:MM)은 `date` 와 함께만, `amount` 는 원 단위 숫자 글자로 보낸다. */
export type DutyValues = Partial<Record<DutyLine["fields"][number] | "time" | "amount" | "reason", string>>;
/** 고객 단위 일이 막힌 까닭. 할 일은 끝나지 않고 다음 근무일에 다시 뜨며, 관리자 목록에도 보인다. */
export type BlockReason = "wrong_number" | "no_docs" | "more_docs" | "ask_lead";
/** 저장과 함께 남기는 기록 — 고른 결과의 번호와, 고객에게 보냈다고 표시한 글. */
export interface SaveMore {
  outcome?: DutyOutcomeId;
  sent?: string;
}

export type DutySave =
  | { action: "save"; values: DutyValues }
  | { action: "delay"; values: { date: string; time?: string } }
  /** 고객이 정해 준 날. 우리가 미룬 날과 달리 고객과의 약속으로 남는다. */
  | { action: "callback"; values: { date: string; time?: string } }
  | { action: "blocked"; values: { reason: BlockReason; memo?: string } }
  /** 전화를 안 받음 — 통화 기록을 남기고 다음 근무일로 옮긴다. 할 일은 끝나지 않는다. */
  | { action: "missed"; values: Record<string, never> }
  | { action: "undo"; values: Record<string, never> };

/** 저장할 줄. 방금 저장한 것을 되돌릴 때는 줄이 이미 사라져 번호와 판만 남는다. */
export type SavedLine = Pick<DutyLine, "id" | "version"> & Partial<Pick<DutyLine, "kind" | "asks">>;

/** 받은 것으로 보인 것은 싣지 않는다. 그사이 다시 못 받은 것이 되면 서버가 새로 생긴 것으로 알려야 한다. */
const seenOf = ({ kind = "", asks }: SavedLine, { action }: DutySave) =>
  asks && action !== "undo" && SEEN_KINDS.includes(kind) ? { seen: asks.filter(({ got }) => !got).map(({ factKey }) => factKey) } : null;

/**
 * 고객 단위 할 일 저장. 판 번호와 화면에서 아직 못 받은 것을 함께 보내, 남이 먼저 바꾼 것을 덮어쓰지 않는다.
 * `label` 은 「오늘 끝낸 일」에 남길 결과의 이름이다.
 */
export function saveDuty(
  url: string,
  line: SavedLine,
  save: DutySave,
  label?: string,
  more?: SaveMore,
): Promise<{ text?: string }> {
  return post(url, { id: line.id, version: line.version, ...save, label, ...seenOf(line, save), ...more });
}

export type JourneySave =
  | { action: "guide"; memo?: string }
  | { action: "decide"; decision: "go" | "hold"; followUpAt?: string; memo?: string }
  | { action: "decide"; decision: "exclude"; dismissReason: string; memo?: string }
  | { action: "later"; kind: "delay" | "missed"; followUpAt?: string; memo?: string }
  | { action: "later"; kind: "stuck"; why: string; followUpAt?: string; memo?: string }
  | { action: "apply"; uploadId: null; receiptNo: string; appliedOn: string; kind: OutcomeKind | null }
  | { action: "result"; result: "approved"; on: string; amount: string | null; uploadIds: []; reason: null; note: string }
  | { action: "result"; result: "rejected"; on: string; amount: null; uploadIds: []; reason: { category: FailureCategory; said: string; channel: null }; note: string }
  | { action: "link-outcome"; outcomeId: string }
  | { action: "rewind"; to: "found" | "guided" | "decided" }
  | { action: "undo"; eventId: string };

/** 저장한 뒤의 판 번호와 남긴 기록 번호. 되돌릴 때는 둘을 함께 보낸다. */
export interface JourneySaved {
  version?: number;
  eventIds?: string[];
}

/** 정책 한 건의 단계 저장. 돌려받은 `eventIds` 로 방금 저장한 것을 되돌린다. */
export function saveJourney(
  url: string,
  item: Pick<WorkCase, "customerKey" | "bucketKey" | "version">,
  save: JourneySave,
  more?: SaveMore,
): Promise<JourneySaved> {
  return post(url, { customerKey: item.customerKey, bucketKey: item.bucketKey, version: item.version, ...save, ...more });
}

/** 「다시 볼 때」 — 오전은 9시, 오후는 1시. 때를 고르지 않았으면 그날 아침에 나온다. */
export const followUpAt = (day: string, part: "am" | "pm" | null): string => `${day}T${part === "pm" ? "13" : "09"}:00:00+09:00`;

/** 시각까지 정한 「다시 볼 때」. 초를 1로 적으면 서버가 그 시각에 알린다(`policy-duty/next-at.ts`). */
export const followUpOn = (day: string, time: string): string => `${day}T${time}:01+09:00`;

/** 입금 · 청구 할 일의 금액(원). 모르는 값은 null, `rate` 는 퍼센트 숫자다. */
export interface DutyMoney {
  grant: number | null;
  rate: number | null;
  fee: number | null;
  paid: number | null;
}
/** 할 일 번호에는 고객 번호가 들어 있어 주소 줄이 아니라 본문으로 보낸다. */
export const readDutyMoney = (url: string, id: string, signal?: AbortSignal): Promise<DutyMoney> => ask<DutyMoney>(url, { id }, signal);

/** 고객에게 전할 말. `made` 는 AI가 이 고객에 맞춰 썼다는 뜻이다. */
export interface DutyScript {
  call: { label: string; text: string }[];
  asks: { q: string; a: string }[];
  sms: string;
  /** 전화를 안 받을 때 남길 글. 없으면 빈 글. */
  missed: string;
  made: boolean;
}

/** `amount` 는 컨설턴트가 카드에서 확인한 성공보수(원)다. 청구하는 일에서만 보낸다. */
export const readDutyScript = (
  url: string,
  id: string,
  amount: number | null,
  signal?: AbortSignal,
): Promise<DutyScript | null> =>
  ask<DutyScript | null>(url, amount === null ? { id } : { id, amount }, signal);

/** 이 화면에서 글을 보낼 수 있는지. `at` 은 지금 누르면 나가는 시각(서버가 알려 줄 때만). */
export interface SendOn {
  on: boolean;
  /** 지금 누르면 곧 가는지, 정해진 시각에 가는지. */
  state?: "waiting" | "scheduled";
  at?: string | null;
  /** 내가 보냈는데 가지 않은 글. 새것이 먼저 온다. */
  failed?: LostLetter[];
}

/** `id` 는 할 일 번호다. 그 할 일로 다시 보내거나 저장하면 서버가 뺀다. */
export interface LostLetter {
  sendId: string;
  id: string;
  companyName: string;
  why: string | null;
  text: string;
}

export const readSendOn = (url: string, signal?: AbortSignal): Promise<SendOn> =>
  call<SendOn>(url, { signal }, READ_FAILED);

/** 관리자가 담당에게 알릴 수 있는지. */
export const readNudgeOn = (url: string, signal?: AbortSignal): Promise<{ on: boolean }> => call<{ on: boolean }>(url, { signal }, READ_FAILED);

const NUDGE_FAILED = "담당에게 알리지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.";
export const nudgeOwner = (url: string, id: string): Promise<{ told: boolean; at: string }> =>
  post<{ told: boolean; at: string }>(url, { id }, { fallback: NUDGE_FAILED });

/** 고객 열쇠 → 걸린 성공보수. `sum` 은 금액을 아는 `known` 건만 더한 값이다. */
export interface DutyStake {
  customers: Record<string, { sum: number; known: number; total: number }>;
}
export const readDutyStake = (url: string, signal?: AbortSignal): Promise<DutyStake> => call<DutyStake>(url, { signal }, READ_FAILED);

export type LetterState = "waiting" | "scheduled" | "sent" | "failed" | "canceled";

export interface SentLetter {
  sendId: string;
  state: LetterState;
  /** 나가는 시각. */
  at: string;
  cancelUntil: string;
}

/** `key` 는 한 번 누를 때 하나다. 통신이 끊겨 다시 눌러도 같은 열쇠면 한 번만 나간다. */
export const sendLetter = (
  url: string,
  body: { id: string; version: number; text: string; key: string },
): Promise<SentLetter> => post<SentLetter>(url, body, { fallback: "글을 보내지 못했습니다. 다시 눌러 주세요." });

export const cancelLetter = (url: string, sendId: string): Promise<{ canceled: true }> =>
  post<{ canceled: true }>(`${url}/cancel`, { sendId }, { fallback: "보낸 글을 되돌리지 못했습니다." });

export const readLetter = (url: string, sendId: string): Promise<{ state: LetterState; at: string; why?: string }> =>
  ask<{ state: LetterState; at: string; why?: string }>(`${url}/status`, { sendId });

/** 고객 자료로 확인한 신청 조건. */
export interface PolicyConds {
  /** 「can-apply」일 때만 신청할 수 있다고 말한다. */
  fit: string;
  /** 못 읽었거나 못 정한 조건이 하나도 없다. 안 맞는 정책도 참일 수 있다. */
  allRead: boolean;
  /** 하나로 정해진 직원 수. 모르거나 자료끼리 다르면 `null`. */
  employees: number | null;
  conds: { text: string; ok: boolean }[];
  /** 고객 자료로 확인한 것이 아니다: 신청하면서 맞출 것(plan), 기관이 심사에서 정할 것(agency). */
  assumed?: { by: "plan" | "agency"; label: string; text: string }[];
}

export const readConds = (
  url: string,
  of: { customerKey: string; bucketKey: string },
  signal?: AbortSignal,
): Promise<PolicyConds | null> => ask<PolicyConds | null>(url, of, signal);
