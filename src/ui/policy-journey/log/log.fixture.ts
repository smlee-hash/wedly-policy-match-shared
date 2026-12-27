// 기록 시험용 꾸민 자료 — 진짜 고객 · 사람 · 금액은 넣지 않는다.
import type { HistoryLine, JourneyHistory } from "../../../serve/policy-journey/history";

export type EventLine = Extract<HistoryLine, { kind: "event" }>;

export const when = (day: string, time = "10:00"): Date => new Date(`${day}T${time}:00+09:00`);

export const eventLine = (over: Partial<EventLine> = {}): EventLine => ({
  kind: "event",
  id: "e1",
  at: when("2026-12-24"),
  byName: "김담당",
  canUndo: false,
  action: "guide",
  fromStage: "found",
  toStage: "guided",
  decision: null,
  result: null,
  via: "control",
  note: "안내함",
  attempt: 1,
  ...over,
});

export const history = (over: Partial<JourneyHistory> = {}): JourneyHistory => ({
  lines: [],
  suggested: [],
  ahead: [],
  unsorted: [],
  unsortedCount: 0,
  truncated: false,
  ...over,
});
