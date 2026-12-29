// 줄을 만드는 공통 규칙(NO.1092) — 표시 · 합치기 · 하루 몫 · 차례.
import { describe, expect, it } from "vitest";
import { CLOCK, customerFacts, journey, mark, material, promise, TODAY, type Over } from "./every-state.fixture";
import type { CustomerFacts, DoneFact, MarkFact } from "./facts";
import { buildDuties } from "./rules";
import type { DutyLine } from "./types";

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const buildAll = (customers: readonly CustomerFacts[]) => buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
const of = (kind: string, over: Over) => buildAll([customerFacts(over)]).duties.filter((d) => d.kind === kind);
const plans = [{ id: "n1", name: "계획", madeOn: "2026-12-21", version: 2 }];
const planLine = (marks: ReturnType<typeof mark>[]) => of("plan", { plans, marks })[0]!;
const key = "plan||1";

describe("표시", () => {
  it("처리함을 눌렀는데 그대로면 근무일 3일 뒤에 다시 뜬다", () => {
    expect(planLine([mark({ key })])).toMatchObject({ dueOn: "2026-12-29", movedFrom: "2026-12-24" });
  });

  it.each([
    ["dropped", null, "2027-01-22"],
    ["later", "2027-01-11", "2027-01-11"],
    ["later", null, "2026-12-29"],
    ["모르는 표시", null, "2026-12-29"],
  ])("%s (%s) 는 %s 로 간다", (state, until, dueOn) => {
    expect(planLine([mark({ key, state, until })]).dueOn).toBe(dueOn);
  });

  it("일이 생기기 전에 남긴 표시는 걸리지 않는다", () => {
    expect(planLine([mark({ key, on: "2026-12-18", state: "dropped" })])).toMatchObject({ dueOn: "2026-12-24", movedFrom: null });
  });

  it("여러 개가 맞으면 가장 늦게 남긴 것을 따른다", () => {
    const marks = [mark({ key: "docs:a", state: "dropped", on: "2026-12-21" }), mark({ key: "docs||1", on: TODAY })];
    const over = { callDocs: [{ key: "docs:a", name: "등본", calledOn: "2026-12-21", got: false }], marks };
    expect(of("docs", over)[0]!.dueOn).toBe("2026-12-29");
  });

  it("새로 생긴 자료까지 옛 표시가 덮지 않는다", () => {
    const rows = [material(), material({ factKey: "number:employees", bucketKeys: ["b2"], closesOn: "2026-12-16" })];
    const over = {
      contacts: { firstOn: "2026-12-01", lastOn: "2026-12-01" },
      materials: { state: "ready" as const, rows, judgedOn: "2026-12-01" },
      journeys: [journey(), journey({ id: "j2", bucketKey: "b2", firstSeenOn: "2026-12-11" })],
      marks: [mark({ key: "docs||1", on: "2026-12-10" })],
    };
    expect(of("basics", over)).toMatchObject([{ dueOn: "2026-12-11", movedFrom: null, reason: "materials_closing", facts: { count: 2 } }]);
  });

  it("접수 마감을 넘겨 미뤄지지 않는다", () => {
    const row = journey({ stage: "guided", guidedAt: at("2026-12-21"), applyEnd: "2026-12-28" });
    const over = { journeys: [row], marks: [mark({ key: "answer|b1|1", state: "dropped" })] };
    expect(of("answer", over)).toMatchObject([{ dueOn: "2026-12-28", movedFrom: "2026-12-24" }]);
  });

  it.each(["2026-12-25", "2026-12-27"])("접수 마감(%s)이 쉬는 날이면 그 앞 마지막 근무일을 넘기지 않는다", (applyEnd) => {
    const row = journey({ stage: "guided", guidedAt: at("2026-12-22"), applyEnd });
    const marked = (state: string) => of("answer", { journeys: [row], marks: [mark({ key: "answer|b1|1", state })] })[0]!.dueOn;
    expect([marked("done"), marked("dropped")]).toEqual(["2026-12-24", "2026-12-24"]);
  });

  it("접수 마감이 이미 지난 일은 표시를 마감일로 되돌리지 않는다", () => {
    const row = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-10"), applyEnd: "2026-12-18" });
    const over = { journeys: [row], marks: [mark({ key: "apply|b1|1" })] };
    expect(of("apply", over)).toMatchObject([{ reason: "apply_closed", dueOn: "2026-12-29", movedFrom: "2026-12-18" }]);
  });

  it("차례가 온 안내도 처리함 · 다시 볼 날을 기억한다", () => {
    const over = { journeys: [journey()], turn: { on: "2026-12-21", nextOpenOn: null } };
    const marked = (on: string) => of("first_guide", { ...over, marks: [mark({ key: "guide||1", on })] })[0]!.dueOn;
    expect(marked("2026-12-22")).toBe("2026-12-28");
    const again = { ...over, journeys: [journey(), journey({ id: "j2", bucketKey: "b2", stage: "guided", guidedAt: at("2026-12-15"), gone: true })] };
    // 지난 바퀴에 남긴 표시는 새 차례에 걸리지 않는다.
    expect(of("guide", { ...again, marks: [mark({ key: "guide||1", on: "2026-12-14", state: "dropped" })] })[0]!.dueOn).toBe("2026-12-21");
  });

  it("늦게 배정받은 날 저녁에 남긴 표시도 걸린다", () => {
    const customer = { startedOn: "2026-12-22", assignedAt: new Date("2026-12-22T09:00:00.000Z") };
    const over = { customer, marks: [mark({ key: "first_contact||1", on: "2026-12-22" })] };
    expect(of("first_contact", over)).toMatchObject([{ dueOn: "2026-12-28", movedFrom: "2026-12-23" }]);
  });

  it("줄에 표시 열쇠와 원본 기록 번호가 있다", () => {
    expect(planLine([])).toMatchObject({ markKey: key, ref: { kind: "plan", id: "n1" } });
    const row = journey({ guideDue: { on: "2026-12-24", at: null } });
    expect(of("first_guide", { journeys: [row] })).toMatchObject([{ markKey: "guide|b1|1", ref: null, journeyId: "j1" }]);
    expect(of("promise", { promises: [promise()] })).toMatchObject([{ markKey: "promise|m:p1|1", ref: { kind: "promise", id: "p1" } }]);
  });

  it("옮겨진 줄은 24시간 기한 시각을 지운다", () => {
    const row = journey({ guideDue: { on: "2026-12-24", at: "2026-12-24T01:00:00.000Z" } });
    const over = { journeys: [row], marks: [mark({ key: "guide|b1|1" })] };
    expect(of("first_guide", over)).toMatchObject([{ dueOn: "2026-12-29", dueAt: null, movedFrom: "2026-12-24" }]);
  });

  it("다른 도전의 표시는 걸리지 않는다", () => {
    const row = journey({ stage: "guided", guidedAt: at("2026-12-21"), attempt: 2 });
    expect(of("answer", { journeys: [row], marks: [mark({ key: "answer|b1|1" })] })[0]!.movedFrom).toBeNull();
  });

  it("판 번호는 원본과 표시가 모두 그대로일 때만 같다", () => {
    const versionOf = (source: number, marks: MarkFact[]) =>
      of("plan", { plans: plans.map((plan) => ({ ...plan, version: source })), marks })[0]!.version;
    const old = mark({ key, version: 5 });
    // 앞의 둘은 더하면 같다. 일보다 앞선 표시(2026-12-01)도 저장하면 그 줄이 덮어쓰므로 본다.
    const seen = [
      versionOf(7, []),
      versionOf(2, [old]),
      versionOf(3, [old]),
      versionOf(2, [mark({ key, version: 6 })]),
      versionOf(2, [mark({ key, version: 5, at: old.at + 1 })]),
      versionOf(2, []),
      versionOf(2, [mark({ key, on: "2026-12-01", version: 7 })]),
    ];
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.every((version) => Number.isSafeInteger(version) && version >= 0)).toBe(true);
    expect(versionOf(2, [mark({ key, version: 5 })])).toBe(seen[1]);
  });
});

describe("이미 부탁한 날", () => {
  it("처음 줄에는 없다", () => {
    expect(planLine([]).facts).not.toHaveProperty("askedOn");
  });

  it("부탁을 마친 줄에는 그 날이 askedOn 이다", () => {
    expect(planLine([mark({ key, state: "done", on: "2026-12-22" })]).facts).toMatchObject({ askedOn: "2026-12-22" });
  });

  it.each([
    ["버린 일", mark({ key, state: "dropped" })],
    ["나중으로 미룬 일", mark({ key, state: "later", until: "2027-01-11" })],
    ["전화를 안 받은 일", mark({ key, missed: true })],
    ["일이 생기기 전 표시", mark({ key, on: "2026-12-18" })],
  ])("%s에는 없다", (_, one) => {
    expect(planLine([one]).facts).not.toHaveProperty("askedOn");
  });

  it("첫 연락을 안 받은 줄에는 없다", () => {
    const over = { marks: [mark({ key: "first_contact||1", missed: true })] };
    expect(of("first_contact", over)[0]).toMatchObject({ reason: "not_answered" });
    expect(of("first_contact", over)[0]!.facts).not.toHaveProperty("askedOn");
  });

  it("합친 줄은 기한이 가장 이른 것의 값을 쓴다", () => {
    const rows = [material(), material({ factKey: "number:employees", bucketKeys: ["b2"], closesOn: "2026-12-16" })];
    const over = {
      contacts: { firstOn: "2026-12-01", lastOn: "2026-12-01" },
      materials: { state: "ready" as const, rows, judgedOn: "2026-12-01" },
      journeys: [journey(), journey({ id: "j2", bucketKey: "b2", firstSeenOn: "2026-12-11" })],
      marks: [mark({ key: "docs||1", on: "2026-12-10" })],
    };
    expect(of("basics", over)[0]!.facts).not.toHaveProperty("askedOn");
  });
});

describe("정한 시각 · 안 받은 날 수 · 막힘", () => {
  const EXTRAS = ["time", "missedCount", "blocked"];
  const extrasOf = (line: DutyLine | undefined) => Object.fromEntries(Object.entries(line!).filter(([column]) => EXTRAS.includes(column)));
  const blocked = { reason: "no_docs" as const, memo: "세무서가 쉬는 날" };
  const later = { key, state: "later", until: "2026-12-29", time: "14:30", missedCount: 2, blocked };

  it("적은 것이 없으면 칸도 없다", () => {
    expect(extrasOf(planLine([]))).toEqual({});
    expect(extrasOf(planLine([mark({ key })]))).toEqual({});
  });

  it("다시 볼 날을 적은 표시에서 읽는다", () => {
    expect(planLine([mark(later)])).toMatchObject({ dueOn: "2026-12-29", time: "14:30", missedCount: 2, blocked });
  });

  it("처리한 표시의 시각은 다음 연락의 것이라 이 줄에는 없다", () => {
    expect(extrasOf(planLine([mark({ ...later, state: "done", until: null, missedCount: undefined, blocked: undefined })]))).toEqual({});
  });

  it("일이 생기기 전에 남긴 표시의 것은 쓰지 않는다", () => {
    expect(extrasOf(planLine([mark({ ...later, on: "2026-12-18" })]))).toEqual({});
  });

  it("약속은 약속한 날의 시각이고, 미루면 표시의 시각이다", () => {
    const line = (marks: ReturnType<typeof mark>[]) =>
      of("promise", { promises: [promise({ dueOn: TODAY, dueTime: "15:00" })], marks })[0]!;
    const moved = { key: line([]).markKey, state: "later", until: "2026-12-29" };
    expect(line([])).toMatchObject({ dueOn: TODAY, time: "15:00" });
    expect(line([mark({ ...moved, time: "10:30" })])).toMatchObject({ dueOn: "2026-12-29", time: "10:30" });
    expect(extrasOf(line([mark(moved)]))).toEqual({});
  });

  it("정책 줄은 단계 줄에서 읽고, 접수 마감에 맞춰 날이 당겨지면 시각은 버린다", () => {
    const line = (over: Parameters<typeof journey>[0]) =>
      of("answer", {
        journeys: [journey({ stage: "guided", guidedAt: at("2026-12-10"), followUpOn: "2026-12-29", followUpTime: "14:30", missedCount: 1, blocked, ...over })],
      })[0]!;
    expect(line({})).toMatchObject({ dueOn: "2026-12-29", time: "14:30", missedCount: 1, blocked });
    const pulled = line({ applyEnd: "2026-12-28" });
    expect(pulled).toMatchObject({ dueOn: "2026-12-28", missedCount: 1, blocked });
    expect(pulled).not.toHaveProperty("time");
  });
});

describe("하루 몫", () => {
  const old = [{ id: "n1", name: "계획", madeOn: "2026-12-01", version: 1 }];
  const many = (count: number, over: Over = { plans: old }) =>
    Array.from({ length: count }, (_, i) =>
      customerFacts({ ...over, customer: { ...over.customer, key: `m${String(i).padStart(3, "0")}` } }),
    );
  const planned = (customers: CustomerFacts[]) => buildAll(customers).duties.filter((d) => d.kind === "plan");
  const perDay = (lines: DutyLine[]) => {
    const days = new Map<string, number>();
    for (const line of lines) days.set(line.dueOn, (days.get(line.dueOn) ?? 0) + 1);
    return days;
  };
  const done = (kind: string, n: number): DoneFact => ({
    id: `x${n}`,
    kind,
    customerKey: "m000",
    companyName: "가나상사",
    bucketKey: null,
    againOn: null,
    at: `${TODAY}T00:00:00.000Z`,
    undo: null,
  });

  it("밀린 100건이면 오늘 5건만 밀리고 나머지는 다음 근무일부터 하루 5건씩이다", () => {
    const lines = planned(many(100));
    const late = lines.filter((d) => d.dueOn < TODAY);
    expect(late.map((d) => d.customerKey)).toEqual(["m000", "m001", "m002", "m003", "m004"]);
    // 기한은 그대로 두고, 우리가 나눈 오늘 몫이라는 표시만 붙인다.
    expect(late.every((d) => d.movedFrom === null && d.dueOn === "2026-12-04" && d.backlog === true)).toBe(true);
    const moved = lines.filter((d) => d.movedFrom !== null);
    expect(moved).toHaveLength(95);
    expect(moved.filter((d) => "backlog" in d)).toEqual([]);
    expect([...perDay(moved).keys()].slice(0, 4)).toEqual(["2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30"]);
    expect([...perDay(moved).values()]).toEqual(Array<number>(19).fill(5));
  });

  it("오늘 2건을 끝냈으면 오늘은 3건이다", () => {
    const customers = many(98);
    // 미룬 일도 센다 — 미룬 자리에 새 일이 끌려 나오지 않는다.
    customers[0] = { ...customers[0]!, doneToday: [done("plan", 1), { ...done("fill", 2), againOn: "2026-12-28" }] };
    expect(planned(customers).filter((d) => d.dueOn < TODAY)).toHaveLength(3);
  });

  it("관리자가 끝낸 일에는 담당 이름을 붙이지 않는다", () => {
    const facts = customerFacts({ doneToday: [{ ...done("owner", 1), admin: true }, done("plan", 2)] });
    const { doneToday } = buildAll([facts]);
    expect(doneToday).toEqual([
      { ...done("owner", 1), card: "talk", ownerName: null },
      { ...done("plan", 2), card: "meet", ownerName: facts.customer.ownerName },
    ]);
  });

  it("나누지 않는 종류를 끝낸 것은 세지 않는다", () => {
    const customers = many(100);
    customers[0] = { ...customers[0]!, doneToday: [done("promise", 1), done("paid", 2)] };
    expect(planned(customers).filter((d) => d.dueOn < TODAY)).toHaveLength(5);
  });

  it("적어도 하루 3건이고 담당마다 따로 센다", () => {
    const mine = many(10);
    const theirs = many(10, { plans: old, customer: { ownerName: "박담당" } }).map((facts) => ({
      ...facts,
      customer: { ...facts.customer, key: `p${facts.customer.key}` },
    }));
    const late = planned([...mine, ...theirs]).filter((d) => d.dueOn < TODAY);
    expect(late.map((d) => d.ownerName).sort()).toEqual(["김담당", "김담당", "김담당", "박담당", "박담당", "박담당"]);
  });

  it.each([
    ["약속", { promises: [promise()] }, "promise"],
    ["입금 확인", { claims: [{ id: "f1", name: "자금", claimedOn: "2026-12-01", since: "2026-12-01", dueOn: null, paidOn: null, version: 1 }] }, "paid"],
    ["지난 접수 마감", { journeys: [journey({ stage: "decided", decision: "go", applyEnd: "2026-12-18" })] }, "apply"],
  ])("%s 줄은 아무리 많아도 나누지 않는다", (_, over, kind) => {
    const lines = buildAll(many(100, over)).duties.filter((d) => d.kind === kind);
    expect(lines).toHaveLength(100);
    // 약속 · 돈 · 마감은 늦은 일 그대로다.
    expect(lines.every((d) => d.movedFrom === null && d.dueOn < TODAY && !("backlog" in d))).toBe(true);
  });

  it("표시로 옮겨진 줄은 몫에 넣지 않는다", () => {
    const customers = many(10).map((facts) => ({ ...facts, marks: [mark({ key, state: "later", until: "2026-12-21" })] }));
    expect(planned(customers).every((d) => d.dueOn === "2026-12-21" && !("backlog" in d))).toBe(true);
  });

  it("고객과 정한 날이 우리 차례의 날과 같아도 늦은 일로 남는다", () => {
    // 기한(12/4) 전에 미리 열어 바로 그날 다시 하기로 했다.
    const chosen = mark({ key, state: "later", until: "2026-12-04", time: "10:00", on: "2026-12-02" });
    const lines = planned(many(10).map((facts) => ({ ...facts, marks: [chosen] })));
    expect(lines.map((d) => d.dueOn)).toEqual(Array(10).fill("2026-12-04"));
    expect(lines.every((d) => d.movedFrom === null && d.time === "10:00" && !("backlog" in d))).toBe(true);
    // 정책을 안내할 차례도 같다.
    const turn = { journeys: [journey({ firstSeenOn: "2026-12-10" })], turn: { on: "2026-12-21", nextOpenOn: null, ours: true as const } };
    const late = (marks: MarkFact[]) => of("first_guide", { ...turn, marks })[0]!;
    expect(late([])).toMatchObject({ dueOn: "2026-12-21", backlog: true });
    expect(late([mark({ key: "guide||1", state: "later", until: "2026-12-21", on: "2026-12-18" })])).not.toHaveProperty("backlog");
  });

  it("합친 줄에도 고객과 정한 날이 있으면 그날을 따른다", () => {
    // 첫째에 다시 볼 날을 정한 뒤 둘째가 생겨 한 줄로 합쳐졌다. 둘째의 차례는 12/15 다.
    const two = { plans: [{ id: "n2", name: "둘째", madeOn: "2026-12-10", version: 1 }, ...old] };
    const mixed = (until: string) => {
      const marks = [mark({ key, state: "later", until, time: "14:00", on: "2026-12-02" })];
      const seen = planned(many(10, two).map((facts) => ({ ...facts, marks }))).map((d) => [d.dueOn, d.movedFrom, d.time, d.backlog]);
      expect(seen).toEqual(Array(10).fill(seen[0]));
      return seen[0];
    };
    // 정한 날이 지났으면 늦은 일이다.
    expect(mixed("2026-12-18")).toEqual(["2026-12-15", null, undefined, undefined]);
    // 같은 날이면 정한 시각도 남는다.
    expect(mixed("2026-12-15")).toEqual(["2026-12-15", "2026-12-04", "14:00", undefined]);
    // 아직 안 왔으면 우리 차례지만, 정한 날을 넘길 수 있어 다른 날로 나누지 않는다.
    expect(mixed("2026-12-30")).toEqual(["2026-12-15", null, undefined, true]);
  });

  it("기한이 오늘이거나 앞날인 줄에는 하루 몫 표시가 없다", () => {
    const lines = planned(many(2, { plans: [{ id: "n1", name: "계획", madeOn: "2026-12-18", version: 1 }] }));
    expect(lines.map((d) => d.dueOn)).toEqual([TODAY, TODAY]);
    expect(lines.filter((d) => "backlog" in d)).toEqual([]);
  });

  it("주인 모를 통화는 관리자 몫으로 나눈다", () => {
    const calls = Array.from({ length: 10 }, (_, i) => ({ key: `t:${i}`, on: "2026-12-01", trouble: "no_customer" as const }));
    const { duties } = buildDuties({ customers: [], loose: { calls, promises: [], doneToday: [], marks: [] } }, CLOCK);
    expect(duties.filter((d) => d.dueOn < TODAY)).toHaveLength(3);
    const doneToday = [done("call_note", 1), done("call_note", 2)];
    const after = buildDuties({ customers: [], loose: { calls: calls.slice(2), promises: [], doneToday, marks: [] } }, CLOCK);
    expect(after.duties.filter((d) => d.dueOn < TODAY)).toHaveLength(1);
    expect(after.doneToday).toHaveLength(2);
  });

  it("주인 모를 통화도 「나중에」를 누르면 그날로 옮긴다", () => {
    const calls = [{ key: "t:1", on: "2026-12-21", trouble: "no_customer" as const }];
    const build = (marks: MarkFact[]) => buildDuties({ customers: [], loose: { calls, promises: [], doneToday: [], marks } }, CLOCK).duties[0]!;
    const plain = build([]);
    const moved = build([mark({ key: plain.markKey, state: "later", until: "2027-01-04", version: 2 })]);
    expect(moved).toMatchObject({ id: plain.id, dueOn: "2027-01-04", movedFrom: plain.dueOn });
    expect(moved.version).not.toBe(plain.version);
  });
});

describe("차례", () => {
  it("기한, 접수 마감(없으면 뒤), id 차례로 돌려준다", () => {
    const go = (bucketKey: string, applyEnd: string | null) =>
      journey({ id: bucketKey, bucketKey, stage: "decided", decision: "go", followUpOn: "2026-12-28", applyEnd });
    const journeys = [go("b4", null), go("b3", "2027-01-20"), go("b2", "2027-01-08"), go("b1", null)];
    const { duties } = buildAll([customerFacts({ journeys, contacts: { firstOn: "2026-12-18", lastOn: "2026-12-18" } })]);
    expect(duties.filter((d) => d.kind === "apply").map((d) => d.bucketKey)).toEqual(["b2", "b3", "b1", "b4"]);
    expect(duties.map((d) => d.dueOn)).toEqual([...duties.map((d) => d.dueOn)].sort());
  });
});

describe("서류 받는 곳", () => {
  const asks = (name: string) => of("docs", { callDocs: [{ key: `docs:${name}`, name, calledOn: "2026-12-21", got: false }] })[0]!.asks;

  it("떼는 곳을 아는 서류에만 싣는다", () => {
    expect(asks("부가가치세 과세표준증명")[0]).toMatchObject({ source: "국세청 홈택스 누리집" });
    expect(asks("사업 계획서")[0]).not.toHaveProperty("source");
  });

  it("오래된 할 일 표시는 더 최신 단계 줄의 날짜·막힘·안 받은 횟수를 덮어쓰지 않는다", () => {
    const t21 = Date.parse("2026-12-21T01:00:00Z");
    const j = journey({
      id: "j1",
      bucketKey: "b1",
      stage: "applied",
      appliedAt: new Date("2026-12-01T00:00:00Z"),
      followUpOn: "2026-12-28",
      laterAt: t21,
      missedCount: 2,
      blocked: { reason: "ask_lead", memo: "확인 필요" },
    });
    const oldMark = mark({ key: "review|b1|1", state: "later", on: "2026-12-20", until: "2026-12-21", at: t21 - 86_400_000, missedCount: 0, blocked: undefined });
    const [line] = of("review", { journeys: [j], marks: [oldMark] });
    expect(line).toMatchObject({ dueOn: "2026-12-28", missedCount: 2, blocked: { reason: "ask_lead", memo: "확인 필요" } });
  });

  it("돌아보기를 미뤄도 같은 정책의 수령 확인 표시는 다른 날·같은 날 모두 무시되지 않는다", () => {
    const t21 = Date.parse("2026-12-21T01:00:00Z");
    const j = journey({ id: "j1", bucketKey: "b1", stage: "closed", result: "approved", followUpOn: "2026-12-24", laterAt: t21 });
    const o = {
      id: "o1",
      name: "새싹 자금",
      kind: "grant",
      stage: "selected",
      appliedOn: "2026-12-01",
      selectedOn: "2026-12-10",
      guaranteedOn: null,
      receivedOn: null,
      failedOn: null,
      bucketKey: "b1",
      attempt: 1,
      needsClaim: false,
      claimsVersion: 0,
      changedOn: "2026-12-10",
      version: 1,
    };
    const otherDay = mark({ key: "received|b1|1", state: "later", on: "2026-12-20", until: "2026-12-30", at: t21 - 86_400_000 });
    expect(of("received", { journeys: [j], outcomes: [o], marks: [otherDay] })[0]).toMatchObject({ dueOn: "2026-12-30" });
    const sameDayAfter = mark({ key: "received|b1|1", state: "later", on: "2026-12-21", until: "2026-12-30", at: t21 + 60_000 });
    expect(of("received", { journeys: [j], outcomes: [o], marks: [sameDayAfter] })[0]).toMatchObject({ dueOn: "2026-12-30" });
  });

  it("돌아보기(look_back)를 작업판에서 새로 미뤘으면 그보다 앞선 할 일 표시가 덮어쓰지 않는다", () => {
    const t1 = Date.parse("2026-12-21T02:00:00.000Z");
    const t2 = Date.parse("2026-12-21T05:00:00.000Z");
    const j = journey({ id: "j1", bucketKey: "b1", stage: "closed", result: "approved", reviewed: false, followUpOn: "2027-01-05", laterAt: t2 });
    const oldMark = mark({ key: "look_back|b1|1", state: "later", on: "2026-12-21", until: "2026-12-28", at: t1 });
    expect(of("look_back", { journeys: [j], marks: [oldMark] })[0]).toMatchObject({ dueOn: "2027-01-05" });
    const newerMark = mark({ key: "look_back|b1|1", state: "later", on: "2026-12-21", until: "2027-01-08", at: t2 + 60_000 });
    expect(of("look_back", { journeys: [j], marks: [newerMark] })[0]).toMatchObject({ dueOn: "2027-01-08" });
  });
});
