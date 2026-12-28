// 「오늘 할 일」이 지키기로 한 것(NO.1092) — P1 할 일 없는 상태 0, P2 네 칸, P5 못 읽음, 두 번 세지 않음, 금액 없음.
import { describe, expect, it } from "vitest";
import { CLOCK, customerFacts, everyState, journey, mark, outcome, TODAY } from "./every-state.fixture";
import { FACT_PARTS, type CustomerFacts } from "./facts";
import { DUTY_KINDS } from "./kinds";
import { buildDuties } from "./rules";
import type { DutyLine, DutyResult } from "./types";

const build = (customers: readonly CustomerFacts[]): DutyResult => buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);

const STATES = everyState();
const BASE = build(STATES);

/** 모든 줄에 표시 하나씩을 건다. id 의 뒤 두 마디는 표시 열쇠와 같은 방식으로 바꿔 둔 값이다. */
function markEveryLine(state: string, until: string | null, missed = false): CustomerFacts[] {
  const markAs = new Map(DUTY_KINDS.map((k) => [k.kind, k.markAs ?? k.kind]));
  const marks = new Map<string, ReturnType<typeof mark>[]>();
  for (const line of BASE.duties) {
    const [, kind, target, attempt] = line.id.split("|");
    const list = marks.get(line.customerKey) ?? [];
    list.push(mark({ key: `${markAs.get(kind!)}|${target}|${attempt}`, state, until, missed }));
    marks.set(line.customerKey, list);
  }
  return STATES.map((facts) => ({ ...facts, marks: marks.get(facts.customer.key) ?? [] }));
}

const isDate = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);

function faultsOf(lines: readonly DutyLine[]): string[] {
  const reasons = new Map(DUTY_KINDS.map((k) => [k.kind, k.reasons]));
  const faults: string[] = [];
  for (const line of lines) {
    if (!reasons.get(line.kind)?.includes(line.reason)) faults.push(`${line.id} 까닭 ${line.reason}`);
    if (!isDate(line.dueOn)) faults.push(`${line.id} 기한 ${line.dueOn}`);
    if (!line.doneWhen) faults.push(`${line.id} 끝나는 조건`);
    if (!line.ownerName && line.ownerRole !== "admin") faults.push(`${line.id} 맡은 사람`);
  }
  return faults;
}

/** 상태 천여 개에 규칙을 다시 돌린다 — 컴퓨터가 바쁘면 기본 5초를 넘긴다. */
const SLOW = { timeout: 30_000 };

describe("P1 할 일 없는 상태 0", SLOW, () => {
  it("곱해 만든 상태가 1,000개를 넘는다", () => {
    expect(STATES.length).toBeGreaterThan(1000);
    expect(new Set(STATES.map((s) => s.customer.key)).size).toBe(STATES.length);
  });

  it("어떤 상태의 고객도 할 일이 하나는 있다", () => {
    expect(BASE.failed).toEqual([]);
    expect(BASE.noDuty).toEqual([]);
    expect(new Set(BASE.duties.map((d) => d.customerKey)).size).toBe(STATES.length);
  });

  it.each([
    ["done", null],
    ["later", "2027-01-15"],
    ["dropped", null],
  ])("모든 줄에 %s 표시를 걸어도 줄이 사라지지 않는다", (state, until) => {
    const marked = build(markEveryLine(state, until));
    // 첫 연락을 적으면 판정 자료가 열려, 통화에서 들은 서류 줄이 「기본 자료 받기」 한 줄로 합쳐진다.
    const whole = (id: string) => id.replace("|docs|", "|basics|");
    const ids = new Set(marked.duties.map((d) => whole(d.id)));
    expect(BASE.duties.filter((d) => !ids.has(whole(d.id))).map((d) => d.id).slice(0, 5)).toEqual([]);
    expect(marked.noDuty).toEqual([]);
    expect(faultsOf(marked.duties).slice(0, 5)).toEqual([]);
    expect(marked.duties.some((d) => d.movedFrom !== null)).toBe(true);
  });

  it("안 받은 표시를 걸면 다시 걸기 종류만 까닭이 「안 받음」으로 바뀐다", () => {
    const marked = build(markEveryLine("later", TODAY, true));
    // 고객 답을 기다리다 안 받은 정책 줄은 표시가 없어도 같은 까닭이다.
    const already = new Set(BASE.duties.filter((d) => d.reason === "not_answered").map((d) => d.id));
    const missed = marked.duties.filter((d) => d.reason === "not_answered" && !already.has(d.id));
    const retryKinds = new Set(DUTY_KINDS.filter((k) => k.retries).map((k) => k.kind));
    expect(faultsOf(marked.duties).slice(0, 5)).toEqual([]);
    expect([...new Set(missed.map((d) => d.kind))].sort()).toEqual([...new Set(BASE.duties.map((d) => d.kind).filter((k) => retryKinds.has(k)))].sort());
    expect(missed.every((d) => d.facts.missedOn === TODAY)).toBe(true);
  });
});

describe("P2 네 칸", SLOW, () => {
  it("모든 줄에 까닭 · 기한 · 끝나는 조건 · 맡은 사람이 있다", () => {
    expect(faultsOf(BASE.duties).slice(0, 5)).toEqual([]);
  });

  it("받을 것이 적힌 줄에는 아직 안 받은 것이 하나는 있다", () => {
    expect(BASE.duties.filter((d) => d.asks.length > 0 && d.asks.every((ask) => ask.got)).slice(0, 5)).toEqual([]);
    expect(BASE.duties.some((d) => d.asks.some((ask) => ask.got))).toBe(true);
  });

  it("모든 조합에서 id 가 서로 다르다", () => {
    expect(new Set(BASE.duties.map((d) => d.id)).size).toBe(BASE.duties.length);
  });

  it("28개 종류 가운데 조합이 만들 수 있는 것은 실제로 나온다", () => {
    const made = new Set(BASE.duties.map((d) => d.kind));
    const missing = DUTY_KINDS.map((k) => k.kind).filter((k) => !made.has(k));
    // 약속 · 청구 · 승인서 · 계획 · 통화 · 잇기 안내는 조합에 넣지 않았다 — kinds.test.ts 가 본다. 인터뷰와 피드백은 meet.test.ts 가 본다.
    expect(missing).toEqual(["interview", "ai_feedback", "coach_feedback", "merge_feedback", "promise", "set_date", "paid", "plan", "link", "proof", "call_note"]);
  });

  it("줄 어디에도 고객 성공보수 · 수령 금액이 실리지 않는다", () => {
    // 말 재료(brief)에는 공고 안내 글(amount: string | null)과 비워 둔 fee: null 만 있다.
    const withoutBrief = BASE.duties.map((line) => ({ ...line, brief: undefined }));
    expect(JSON.stringify(withoutBrief)).not.toMatch(/"[^"]*(amount|won|fee)[^"]*":/i);
    expect(BASE.duties.every((d) => d.brief?.policy?.fee === null || d.brief?.policy?.fee === undefined)).toBe(true);
    expect(JSON.stringify(BASE.duties)).not.toMatch(/"[^"]*(amount|won|fee)[^"]*":\s*\d/i);
  });
});

describe("P5 못 읽음", SLOW, () => {
  const rich = customerFacts({
    contacts: { firstOn: "2026-12-02", lastOn: "2026-12-18" },
    journeys: [journey()],
    outcomes: [outcome()],
  });

  it.each(FACT_PARTS)("%s 를 못 읽으면 알리고, 할 일 없는 고객으로 세지 않는다", (part) => {
    const result = build([{ ...rich, [part]: null }]);
    expect(result.failed).toContainEqual({ customerKey: "c1", companyName: "가나상사", part });
    expect(result.failed.filter((f) => f.part === part)).toHaveLength(1);
    expect(result.noDuty).toEqual([]);
  });

  it("줄이 하나도 못 나올 만큼 못 읽어도 noDuty 에 넣지 않는다", () => {
    const result = build([customerFacts({ customer: { finished: true }, journeys: null })]);
    expect(result.duties).toEqual([]);
    expect(result.noDuty).toEqual([]);
    expect(result.failed.map((f) => f.part)).toEqual(["journeys"]);
  });

  it("어느 고객의 것인지 모르는 통화를 못 읽으면 알린다", () => {
    const result = buildDuties({ customers: [], loose: null }, CLOCK);
    expect(result.failed).toEqual([{ customerKey: "", companyName: "", part: "calls" }]);
  });

  it("고객 1,001곳을 넣으면 1,001곳 모두의 줄이 나온다", () => {
    const many = Array.from({ length: 1001 }, (_, i) => customerFacts({ customer: { key: `m${i}` } }));
    const result = build(many);
    expect(new Set(result.duties.map((d) => d.customerKey)).size).toBe(1001);
    expect(result.noDuty).toEqual([]);
  });
});

describe("두 번 세지 않음", SLOW, () => {
  const applied = journey({ stage: "applied", decision: "go", guidedAt: new Date("2026-12-03T01:00:00Z"), appliedAt: new Date("2026-12-09T01:00:00Z") });

  it("이어진 단계 줄과 성과 줄에서 결과를 묻는 줄은 하나다", () => {
    const result = build([customerFacts({ journeys: [applied], outcomes: [outcome({ bucketKey: "b1", attempt: 1 })] })]);
    const review = result.duties.filter((d) => d.kind === "review");
    expect(review).toHaveLength(1);
    expect(review[0]).toMatchObject({ bucketKey: "b1", journeyId: "j1", facts: { count: 1 } });
  });

  it("오늘 끝낸 일은 그대로 돌려준다", () => {
    const done = { id: "c1|plan||1", kind: "plan", customerKey: "c1", companyName: "가나상사", bucketKey: null, againOn: null, at: `${TODAY}T00:00:00.000Z`, undo: null };
    expect(build([customerFacts({ doneToday: [done] })]).doneToday).toEqual([{ ...done, card: "meet", ownerName: customerFacts().customer.ownerName }]);
  });
});
