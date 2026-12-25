// 「고객사」 탭의 신호와 거르기 — 값은 앱이 준다. 신호가 없는 앱은 넘기지 않고, 읽지 못했으면 null 을 넘긴다.
import type { WorkData } from "../../serve/policy-work/types";
import { ownsCompany, type WorkIndex } from "./work-rows";
import type { SignalLevel, WorkState } from "./work-state";

export interface WorkSignal {
  level: SignalLevel;
  /** 그 신호가 된 까닭 한 마디. */
  reason: string;
  /** 걸리는 빠른 거르기 열쇠. */
  quick: readonly string[];
  workTypes: readonly string[];
  /** 끝난 고객. 처음에는 목록에서 뺀다. */
  done: boolean;
  /** 고객이 한 불만 · 환불 말. */
  complaint: string | null;
}

export interface WorkSignals {
  byCustomer: Readonly<Record<string, WorkSignal>>;
  /** 이 사람에게 보일 빠른 거르기만 담는다. */
  quicks: readonly { value: string; label: string }[];
  workTypes: readonly { value: string; label: string }[];
  /** 신호 칸 · 칩 · 「거르기」를 두지 않는 앱. 성과 탭에서 넘어온 거르기와 그 알약만 쓴다. */
  quickOnly?: boolean;
}

export const SIGNAL_LEVELS: readonly { value: SignalLevel; label: string }[] = [
  { value: "ok", label: "정상 진행" },
  { value: "check", label: "확인 필요" },
  { value: "risk", label: "위험" },
];

const EMPTY_SIGNAL: Omit<WorkSignal, "level" | "reason"> = { quick: [], workTypes: [], done: false, complaint: null };

/**
 * 앱이 준 신호에 맡은 고객 모두를 채운다. 첫 연락 전이거나 담당이 없거나 앱이 신호를 아직 세지 않은 고객은 「확인 필요」다 —
 * 비워 두면 「전체」와 세 칸의 합이 어긋나고, 정상으로 두면 아무도 연락하지 않은 고객이 정상으로 보인다. 위험은 낮추지 않는다.
 */
export function fillSignals(data: WorkData, signals: WorkSignals): WorkSignals {
  const fresh = new Set(data.duties?.duties.filter((line) => line.kind === "first_contact").map((line) => line.customerKey));
  const byCustomer: Record<string, WorkSignal> = { ...signals.byCustomer };
  for (const { customerKey, owner } of data.companies) {
    const signal = signals.byCustomer[customerKey];
    const why = !owner ? "담당이 없습니다" : fresh.has(customerKey) ? "아직 첫 연락을 하지 않았습니다" : signal ? null : "아직 신호를 세지 않았습니다";
    if (why === null || (signal && signal.level !== "ok")) continue;
    byCustomer[customerKey] = { ...(signal ?? EMPTY_SIGNAL), level: "check", reason: why };
  }
  return { ...signals, byCustomer };
}

/** 신호 칸과 빠른 거르기의 수를 세는 범위 — 담당 · 업무 유형 · 진행 상태까지만 본다. */
export function inSignalScope(state: WorkState, signal: WorkSignal | undefined): boolean {
  return state.closed === (signal?.done ?? false) && (!state.workType || (signal?.workTypes.includes(state.workType) ?? false));
}

export function passesSignals(state: WorkState, signal: WorkSignal | undefined): boolean {
  return (
    inSignalScope(state, signal) &&
    (!state.signal || signal?.level === state.signal) &&
    (!state.quick || (signal?.quick.includes(state.quick) ?? false))
  );
}

export interface SignalCounts {
  all: number;
  levels: Record<SignalLevel, number>;
  /** 0곳은 뺀다. 지금 걸어 둔 것은 0곳이어도 남긴다. */
  quicks: { value: string; label: string; count: number }[];
}

export function signalCounts(index: WorkIndex, state: WorkState, signals: WorkSignals): SignalCounts {
  const keys = index.data.companies
    .map((company) => company.customerKey)
    .filter((key) => ownsCompany(index, state, key) && inSignalScope(state, signals.byCustomer[key]));
  const levels: Record<SignalLevel, number> = { ok: 0, check: 0, risk: 0 };
  const quick = new Map<string, number>();
  for (const key of keys) {
    const signal = signals.byCustomer[key];
    if (!signal) continue;
    levels[signal.level] += 1;
    for (const value of signal.quick) quick.set(value, (quick.get(value) ?? 0) + 1);
  }
  return {
    all: keys.length,
    levels,
    quicks: signals.quicks
      .map((item) => ({ ...item, count: quick.get(item.value) ?? 0 }))
      .filter((item) => item.count > 0 || item.value === state.quick),
  };
}
