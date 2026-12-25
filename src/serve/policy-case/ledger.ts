/**
 * 기록 줄을 세는 차례(정책별 노하우, NO.1092) — 뼈대 표의 줄에서 지금 유효한 것만 남긴다.
 *
 * 차례: ① 되돌린 줄(undo)을 뺀다 ② 「이 단계로 되돌리기」(rewind)보다 뒤 단계의 앞 줄을 뺀다
 * ③ 단계를 옮기지 않는 줄을 뺀다.
 */
import type { CaseEvent } from "./types";

/** 단계 차례. 뒤에 있을수록 더 나아간 단계다. */
const STAGES: readonly string[] = ["found", "guided", "decided", "applied", "closed"];

/** toStage 가 빈 줄은 동작으로 도착 단계를 안다. */
const STAGE_BY_ACTION: ReadonlyMap<string, string> = new Map([
  ["guide", "guided"],
  ["decide", "decided"],
  ["retry", "decided"],
  ["apply", "applied"],
  ["result", "closed"],
]);

/** 단계를 옮기는 줄. 사례는 이 줄만 센다 — 돌아보기 · 미룸처럼 자리가 그대로인 줄과 모르는 동작은 세지 않는다. */
const MOVES: ReadonlySet<string> = new Set(["guide", "decide", "retry", "apply", "result", "reopen", "settle"]);

/** 한 번 저장에 함께 생길 수 있는 줄. 「같은 때 함께 되돌리기」는 이 줄끼리만 묶는다. */
const SAVED: ReadonlySet<string> = new Set([...MOVES, "review"]);

/** 앞 줄을 무르는 줄. 한 번 저장에 다른 줄과 함께 생기지 않으므로 한 저장의 경계가 된다. */
const CONTROL: ReadonlySet<string> = new Set(["undo", "rewind"]);

function order(a: CaseEvent, b: CaseEvent): number {
  const byTime = a.at.getTime() - b.at.getTime();
  if (byTime !== 0) return byTime;
  if (a.seq !== b.seq) return a.seq - b.seq;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/**
 * `at` 줄과 한 번에 저장된 줄들. 같은 때로 이어진 자리만 보고, 무르는 줄을 만나면 멈춘다 —
 * 같은 때에 저장이 두 번 있었어도 되돌리기 앞뒤의 저장을 하나로 묶지 않는다.
 */
function savedWith(sorted: readonly CaseEvent[], at: number): CaseEvent[] {
  const target = sorted[at];
  const together: CaseEvent[] = [];
  for (const step of [-1, 1]) {
    for (let i = at + step; i >= 0 && i < sorted.length; i += step) {
      const other = sorted[i];
      if (other.at.getTime() !== target.at.getTime() || CONTROL.has(other.action)) break;
      if (other.attempt === target.attempt && SAVED.has(other.action)) together.push(other);
    }
  }
  return together;
}

/**
 * undo 가 없앤 줄의 번호. 뒤에서 앞으로 보며, 살아 있는 undo 만 힘을 갖는다.
 * 한 번 저장에 줄이 둘 생기면 undo 는 하나만 가리키므로 함께 저장된 줄도 없앤다.
 */
function undoneIds(sorted: readonly CaseEvent[]): Set<string> {
  const indexOf = new Map(sorted.map((event, index) => [event.id, index]));
  const dead = new Set<string>();
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const event = sorted[i];
    if (event.action !== "undo" || dead.has(event.id) || !event.refId) continue;
    const at = indexOf.get(event.refId);
    if (at === undefined) continue;
    dead.add(sorted[at].id);
    if (!SAVED.has(sorted[at].action)) continue;
    for (const other of savedWith(sorted, at)) dead.add(other.id);
  }
  return dead;
}

/** 그 줄이 도착한 단계의 차례. 단계를 모르면 -1. */
function stageIndex(event: CaseEvent): number {
  return STAGES.indexOf(event.toStage || STAGE_BY_ACTION.get(event.action) || "");
}

/** 지금 유효한 줄만, 때 → 차례 → 번호 순으로. */
export function countedEvents(events: readonly CaseEvent[]): CaseEvent[] {
  const sorted = [...events].sort(order);
  const dead = undoneIds(sorted);
  const alive = sorted.filter((event) => event.action !== "undo" && !dead.has(event.id));

  const rewound = new Set<string>();
  alive.forEach((rewind, index) => {
    if (rewind.action !== "rewind") return;
    const limit = STAGES.indexOf(rewind.toStage ?? "");
    if (limit < 0) return;
    for (const before of alive.slice(0, index)) {
      if (before.attempt === rewind.attempt && stageIndex(before) > limit) rewound.add(before.id);
    }
  });

  return alive.filter((event) => MOVES.has(event.action) && !rewound.has(event.id));
}

/* ───────── 도움 함수 — countedEvents 를 거친(차례가 선) 목록을 받는다 ───────── */

export function firstOf(events: readonly CaseEvent[], attempt: number, action: string): CaseEvent | null {
  return events.find((event) => event.attempt === attempt && event.action === action) ?? null;
}

export function lastOf(events: readonly CaseEvent[], attempt: number, action: string): CaseEvent | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.attempt === attempt && event.action === action) return event;
  }
  return null;
}

/** 마지막 `action` 줄. 그 뒤에 `cancel` 줄이 있으면 더는 유효하지 않으므로 null. */
function lastSince(events: readonly CaseEvent[], attempt: number, action: string, cancel: string): CaseEvent | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event.attempt !== attempt) continue;
    if (event.action === cancel) return null;
    if (event.action === action) return event;
  }
  return null;
}

/** 고객 답 — 마지막으로 다시 연(reopen) 뒤의 decide 만. */
export function lastDecide(events: readonly CaseEvent[], attempt: number): CaseEvent | null {
  return lastSince(events, attempt, "decide", "reopen");
}

/** 결과 — 마지막으로 결과를 무른(settle) 뒤의 result 만. */
export function lastResult(events: readonly CaseEvent[], attempt: number): CaseEvent | null {
  return lastSince(events, attempt, "result", "settle");
}
