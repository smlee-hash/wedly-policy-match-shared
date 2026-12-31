// 오늘 목록의 묶음 · 꼬리표 · 차례(2026-12-28 승인). 달력: 오늘은 수요일 12/23, 쉬는 날은 주말 · 12/25 · 1/1.
import { describe, expect, it } from "vitest";
import { arrange } from "./arrange";
import { CLOCK, customerFacts, everyState, journey, outcome, promise, TODAY, type Over } from "./every-state.fixture";
import { DUTY_LIMITS } from "./limits";
import { buildDuties } from "./rules";
import type { DutyLine } from "./types";

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const talked = { firstOn: "2026-12-02", lastOn: "2026-12-18" };
const NOBODY = { calls: [], promises: [], doneToday: [], marks: [] };
const build = (...customers: Over[]) => buildDuties({ customers: customers.map(customerFacts), loose: NOBODY }, CLOCK);
const own = (n: number, over: Over = {}): Over => ({ contacts: talked, ...over, customer: { key: `c${n}`, ...over.customer } });

const late = (n: number, dueOn = "2026-12-21"): Over => own(n, { promises: [promise({ id: `p${n}`, dueOn, madeOn: "2026-12-18" })] });
const calledAt = (n: number, dueTime: string): Over =>
  own(n, { promises: [promise({ id: `p${n}`, dueOn: TODAY, dueTime, madeOn: "2026-12-18" })] });
const silent = (n: number, lastOn = "2026-12-10"): Over => own(n, { contacts: { firstOn: "2026-12-02", lastOn } });
const toGuide = (n: number, applyEnd: string): Over => own(n, { journeys: [journey({ guideDue: { on: TODAY, at: null }, applyEnd })] });
const seen = ({ customerKey, section, pill }: DutyLine) => [customerKey, section, pill?.kind];
const todays = (duties: readonly DutyLine[]) => duties.filter((line) => line.dueOn <= TODAY);
const SEVEN = [1, 2, 3, 4, 5, 6, 7];

describe("가장 먼저", () => {
  it("늦은 일이 다섯 건을 넘으면 끊긴 고객이 여섯 번째에 온다", () => {
    const { duties } = build(...SEVEN.map((n) => late(n)), silent(8));
    expect(todays(duties).map(({ section }) => section)).toEqual(["first", "first", "first", "first", "first", "quiet", "today", "today"]);
    expect(todays(duties)[5]).toMatchObject({ customerKey: "c8", silent: true });
  });

  it("넘친 늦은 일은 「늦음」 꼬리표를 단 채 「오늘 안에」의 맨 앞에 온다", () => {
    const waiting = own(9, { outcomes: [outcome({ appliedOn: "2026-12-09" })] });
    const { duties } = build(waiting, ...SEVEN.map((n) => late(n, n < 6 ? "2026-12-21" : "2026-12-22")));
    const today = duties.filter(({ section }) => section === "today");
    expect(today.map(seen)).toEqual([
      ["c6", "today", "late"],
      ["c7", "today", "late"],
      ["c9", "today", "today"],
    ]);
    expect(today[0]!.pill).toEqual({ tone: "late", kind: "late", days: 1 });
  });

  it("담당마다 따로 세고, 첫 일도 담당마다 하나다", () => {
    const others = [11, 12].map((n) => ({ ...late(n), customer: { key: `c${n}`, ownerName: "박담당" } }));
    const { duties } = build(...SEVEN.map((n) => late(n)), ...others);
    const firsts = (name: string) => duties.filter((line) => line.ownerName === name && line.section === "first").length;
    expect([firsts("김담당"), firsts("박담당")]).toEqual([DUTY_LIMITS.firstMax, 2]);
    expect(duties.filter((line) => line.first).map((line) => line.ownerName).sort()).toEqual(["김담당", "박담당"]);
  });

  it("약속 시각 → 늦은 일(오래된 것부터) → 마감이 가까운 일의 차례다", () => {
    const { duties } = build(toGuide(1, "2026-12-29"), late(2, "2026-12-22"), late(3), calledAt(4, "16:00"), calledAt(5, "10:30"));
    expect(duties.filter((line) => line.section === "first").map(seen)).toEqual([
      ["c5", "first", "time"],
      ["c4", "first", "time"],
      ["c3", "first", "late"],
      ["c2", "first", "late"],
      ["c1", "first", "left"],
    ]);
    expect(duties[0]).toMatchObject({ first: true, pill: { tone: "now", kind: "time", at: "10:30" } });
  });
});

describe("고객 한 곳에 일 하나", () => {
  const two = (n: number, ends: [string, string]) =>
    own(n, { journeys: ends.map((applyEnd, i) => journey({ id: `j${i}`, bucketKey: `b${i}`, title: `정책 ${i}`, guideDue: { on: TODAY, at: null }, applyEnd })) });

  it("마감이 가장 가까운 정책이 보이고, 나머지 줄은 지우지 않고 그 줄에 딸린다", () => {
    const { duties, places } = build(two(1, ["2026-12-30", "2026-12-28"]));
    const [lead, ...rest] = todays(duties);
    expect(lead).toMatchObject({ bucketKey: "b1", section: "first", pill: { kind: "left", days: 5 } });
    expect(rest).toHaveLength(1);
    expect(rest[0]).toMatchObject({ bucketKey: "b0", under: lead!.id });
    expect([rest[0]!.section, rest[0]!.pill, rest[0]!.first]).toEqual([undefined, undefined, undefined]);
    expect(places![0]).toMatchObject({ place: "today", dutyId: lead!.id });
  });

  it("고객과 정한 시각이 있으면 마감이 가까운 정책보다 그 약속이 보인다", () => {
    const { duties } = build({ ...two(1, ["2026-12-30", "2026-12-28"]), promises: [promise({ dueOn: TODAY, dueTime: "16:00", madeOn: "2026-12-18" })] });
    expect(duties.filter((line) => line.section)).toMatchObject([{ kind: "promise", pill: { kind: "time" } }]);
  });

  it("늦은 일이 둘이면 마감이 가까운 정책이 보인다", () => {
    const late2 = own(1, {
      journeys: [
        journey({ id: "j0", bucketKey: "b0", guideDue: { on: "2026-12-18", at: null }, applyEnd: "2027-01-20" }),
        journey({ id: "j1", bucketKey: "b1", guideDue: { on: "2026-12-22", at: null }, applyEnd: "2026-12-28" }),
      ],
    });
    expect(build(late2).duties.filter((line) => line.section)).toMatchObject([{ bucketKey: "b1", pill: { kind: "late", days: 1 } }]);
  });

  it("「가장 먼저」의 다섯 건은 고객 다섯 곳이다", () => {
    const { duties } = build(...SEVEN.map((n) => two(n, ["2026-12-28", "2026-12-29"])));
    const first = duties.filter((line) => line.section === "first");
    expect(new Set(first.map((line) => line.customerKey)).size).toBe(DUTY_LIMITS.firstMax);
    expect(duties.filter((line) => line.section === "today")).toHaveLength(2);
  });

  it("끊긴 고객은 끊긴 줄만 보인다", () => {
    const { duties } = build({ ...two(1, ["2026-12-30", "2026-12-28"]), contacts: { firstOn: "2026-12-02", lastOn: "2026-12-10" } });
    expect(duties.filter((line) => line.section)).toMatchObject([{ section: "quiet", silent: true }]);
    expect(duties.filter((line) => line.under)).toHaveLength(1);
  });

  it("앞날의 줄은 딸리지 않는다", () => {
    const { duties } = build(own(1, { journeys: [journey({ id: "j0", bucketKey: "b0", guideDue: { on: TODAY, at: null } }), journey({ guideDue: { on: "2026-12-29", at: null } })] }));
    expect(duties.map((line) => [line.dueOn > TODAY, line.under])).toEqual([[false, undefined], [true, undefined]]);
  });
});

describe("오늘 끝낸 일에서 이어진 일", () => {
  const asked = { id: "c1|answer|b1|1", kind: "answer", customerKey: "c1", companyName: "가나상사", bucketKey: "b1", againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: null };
  const go = (over = {}) =>
    journey({ stage: "decided", decision: "go", guidedAt: at("2026-12-18"), decidedAt: at(TODAY), applyEnd: "2026-12-28", ...over });
  const papers = (got: boolean) => ({ policyDocs: [{ bucketKey: "b1", left: got ? 0 : 1, docs: [{ name: "재무제표", got }] }] });
  const lead = (over: Over) => build(own(1, { doneToday: [asked], ...over })).duties.find((line) => line.section)!;

  it("마감이 가까워도 이어진 일이라는 것부터 알린다", () => {
    expect(lead({ journeys: [go()], ...papers(true) })).toMatchObject({ kind: "apply", card: "apply", follows: asked.id, pill: { tone: "now", kind: "next" } });
    expect(lead({ journeys: [go()], ...papers(false) })).toMatchObject({ card: "docs", pill: { tone: "now", kind: "added" } });
    // 이어진 일이 아니면 마감까지 남은 날이다.
    expect(lead({ journeys: [go()], ...papers(true), doneToday: [] })).toMatchObject({ pill: { kind: "left", days: 5 } });
  });

  it("급한 일이 아니면 마감이 더 가까운 정책보다 이어진 일이 보인다", () => {
    const other = journey({ id: "j2", bucketKey: "b2", title: "다른 정책", guideDue: { on: TODAY, at: null }, applyEnd: "2026-12-24" });
    expect(lead({ journeys: [go(), other], ...papers(true) })).toMatchObject({ kind: "apply", bucketKey: "b1" });
    expect(lead({ journeys: [go(), other], ...papers(true), doneToday: [] })).toMatchObject({ bucketKey: "b2" });
    // 고객과 정한 시각과 늦은 일은 이어진 일보다 먼저다.
    const call = (over: Parameters<typeof promise>[0]) => [promise({ madeOn: "2026-12-18", ...over })];
    expect(lead({ journeys: [go()], ...papers(true), promises: call({ dueOn: TODAY, dueTime: "16:00" }) })).toMatchObject({ kind: "promise", pill: { kind: "time" } });
    expect(lead({ journeys: [go()], ...papers(true), promises: call({ dueOn: "2026-12-22" }) })).toMatchObject({ kind: "promise", pill: { kind: "late" } });
  });
});

describe("모든 일", () => {
  const { duties, places } = buildDuties({ customers: everyState(), loose: NOBODY }, CLOCK);

  it("세 묶음의 줄과 딸린 줄의 합이 오늘 할 일의 수와 같다", () => {
    const count = (section: DutyLine["section"]) => duties.filter((line) => line.section === section).length;
    const under = duties.filter((line) => line.under);
    expect(count("first") + count("quiet") + count("today") + under.length).toBe(todays(duties).length);
    expect(todays(duties).filter((line) => !line.pill && !line.under)).toEqual([]);
    const shown = new Map(duties.filter((line) => line.section).map((line) => [line.id, line]));
    // 딸린 줄은 늘 화면에 보이는 같은 고객 · 같은 담당의 줄을 가리킨다.
    expect(under.filter((line) => shown.get(line.under!)?.customerKey !== line.customerKey || shown.get(line.under!)?.ownerName !== line.ownerName)).toEqual([]);
  });

  it("오늘 할 일이 있는 고객은 담당마다 정확히 한 줄이 보이고, 묶음이 가리키는 줄도 그 줄이다", () => {
    const rows = duties.filter((line) => line.section && line.customerKey);
    expect(new Set(rows.map((line) => `${line.customerKey}|${line.ownerRole}|${line.ownerName}`)).size).toBe(rows.length);
    const waiting = new Set(todays(duties).filter((line) => line.customerKey).map((line) => line.customerKey));
    expect(new Set(rows.map((line) => line.customerKey))).toEqual(waiting);
    const ids = new Set(rows.map((line) => line.id));
    expect(places!.filter(({ place, dutyId }) => place === "today" && !ids.has(dutyId!))).toEqual([]);
  });

  it("앞날의 줄에는 묶음과 꼬리표가 없고, 카드는 모든 줄에 있다", () => {
    expect(duties.filter((line) => line.dueOn > TODAY && (line.section || line.pill || line.first))).toEqual([]);
    expect(duties.filter((line) => !line.card)).toEqual([]);
  });

  it("담당 한 사람의 줄만 남겨도 묶음의 차례가 섞이지 않는다", () => {
    const place = { first: 0, quiet: 1, today: 2 };
    for (const name of new Set(duties.map((line) => line.ownerName))) {
      const order = duties.filter((line) => line.ownerName === name).map((line) => (line.section ? place[line.section] : 3));
      expect(order).toEqual([...order].sort());
    }
  });
});

describe("다시 세우기", () => {
  /** 화면은 합친 목록의 묶음을 떼고 다시 세운다. 답에 이미 단 꼬리표가 있어도 처음과 같아야 한다. */
  const again = ({ duties, places }: ReturnType<typeof build>) =>
    arrange(duties.map((line) => ({ ...line, section: undefined, first: undefined, under: undefined })), places ?? [], TODAY);

  it("이미 세운 목록을 다시 세워도 같다", () => {
    const states = everyState().filter((_, index) => index % 211 === 0);
    const all = buildDuties({ customers: states, loose: NOBODY }, CLOCK);
    expect(all.duties.length).toBeGreaterThan(100);
    expect(again(all)).toEqual(all.duties);
  });

  it("마감이 가까운 이어진 일의 꼬리표도 그대로다", () => {
    const go = journey({ stage: "decided", decision: "go", guidedAt: at("2026-12-18"), decidedAt: at(TODAY), applyEnd: "2026-12-28" });
    const done = { id: "c1|answer|b1|1", kind: "answer", customerKey: "c1", companyName: "가나상사", bucketKey: "b1", againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: null };
    const all = build(own(1, { doneToday: [done], journeys: [go], policyDocs: [{ bucketKey: "b1", left: 0, docs: [{ name: "재무제표", got: true }] }] }));
    expect(all.duties.find((line) => line.section)).toMatchObject({ follows: done.id, pill: { kind: "next" } });
    expect(again(all)).toEqual(all.duties);
  });
});

describe("꼬리표", () => {
  it("끊긴 고객은 며칠째인지 보이고, 오래된 고객이 앞이다", () => {
    const { duties } = build(silent(1, "2026-12-14"), silent(2, "2026-12-04"));
    expect(duties.filter((line) => line.section === "quiet").map((line) => [line.customerKey, line.pill])).toEqual([
      ["c2", { tone: "late", kind: "days", days: 19 }],
      ["c1", { tone: "late", kind: "days", days: 9 }],
    ]);
  });

  it.each([
    ["2026-12-26", 3, "late", "first"],
    ["2027-01-02", 10, "soon", "first"],
    ["2026-12-27", 4, "soon", "first"],
    ["2027-01-03", 11, "soon", "today"],
  ])("마감이 %s 이면 %d일 남음이고 색은 %s, 묶음은 %s", (applyEnd, days, tone, section) => {
    const line = build(toGuide(1, applyEnd)).duties.find((one) => one.bucketKey === "b1");
    expect(line).toMatchObject({ section, pill: { kind: "left", days, tone } });
  });

  it("하루 몫으로 나눠 지난 날이 적힌 줄은 늦은 일이 아니다", () => {
    const old = own(1, { journeys: [journey({ linkHint: "R-1", firstSeenOn: "2026-10-01" })] });
    const { duties } = build(old);
    const backlog = duties.filter((line) => line.backlog && line.section);
    expect(backlog.map((line) => line.pill?.kind)).not.toContain("late");
  });

  it("신청할 서류가 남은 정책은 서류 받기, 다 받은 정책은 정책 신청 카드다", () => {
    const go = journey({ stage: "decided", decision: "go", guidedAt: at("2026-12-18"), decidedAt: at("2026-12-18"), applyEnd: "2026-12-28" });
    const card = (got: boolean) =>
      build(own(1, { journeys: [go], policyDocs: [{ bucketKey: "b1", left: got ? 0 : 1, docs: [{ name: "재무제표", got }] }] })).duties.find(
        (line) => line.bucketKey === "b1",
      )?.card;
    expect([card(false), card(true)]).toEqual(["docs", "apply"]);
  });

  it("끊긴 고객도 오늘 마감이나 연체 약속이 기본 자료 · 먼 마감보다 먼저 대표 줄이 된다", () => {
    const go = (id: string, bucketKey: string, applyEnd: string) =>
      journey({ id, bucketKey, stage: "decided", decision: "go", guidedAt: at("2026-12-10"), decidedAt: at("2026-12-10"), applyEnd });
    const withUrgentApply = silent(1, "2026-12-13");
    withUrgentApply.customer = { ...withUrgentApply.customer, needsBizCert: true };
    withUrgentApply.journeys = [go("j0", "b0", "2027-03-31"), go("j1", "b1", TODAY)];
    const lead1 = build(withUrgentApply).duties.find((line) => line.section === "quiet")!;
    expect(lead1).toMatchObject({ kind: "apply", bucketKey: "b1" });

    const withLatePromise = silent(2, "2026-12-13");
    withLatePromise.customer = { ...withLatePromise.customer, needsBizCert: true };
    withLatePromise.promises = [promise({ id: "p1", madeOn: "2026-12-13", dueOn: "2026-12-21" })];
    const lead2 = build(withLatePromise).duties.find((line) => line.section === "quiet")!;
    expect(lead2).toMatchObject({ kind: "promise", ref: { id: "p1" } });
  });

  it("state-12 할 일로 만들기(addedOn)로 만든 일은 같은 고객의 마지막 일 뒤(없으면 끝)에 「새로 만듦」 꼬리표로 들어간다", () => {
    const madePolicy = journey({ id: "j2", bucketKey: "b2", title: "혁신 바우처", applyEnd: "2027-01-15", addedOn: TODAY });
    // 고객 c1 은 이미 급한 약속(first)이 있고, c2 는 오늘 일반 할 일이 있고, c3 는 만든 일만 있다.
    const c1 = { ...late(1), journeys: [madePolicy], policyDocs: [{ bucketKey: "b2", left: 1, docs: [{ name: "재무제표", got: false }] }] };
    const c2 = own(2, { outcomes: [outcome({ appliedOn: "2026-12-09" })] });
    const c3 = own(3, { journeys: [madePolicy], policyDocs: [{ bucketKey: "b2", left: 0, docs: [{ name: "재무제표", got: true }] }] });
    const res = build(c1, c2, c3);
    const visible = res.duties.filter((line) => line.section !== undefined);
    expect(visible.map((line) => [line.customerKey, line.kind, line.card, line.pill?.kind])).toEqual([
      ["c1", "promise", "talk", "late"],
      ["c1", "apply", "docs", "made"],
      ["c2", "review", "money", "today"],
      ["c3", "apply", "apply", "made"],
    ]);
    // 이미 같은 정책의 apply 가 떠 있으면 두 번 만들지 않는다.
    const goAdded = journey({ id: "j1", bucketKey: "b1", stage: "decided", decision: "go", guidedAt: at("2026-12-10"), decidedAt: at("2026-12-10"), addedOn: TODAY });
    const once = build(own(4, { journeys: [goAdded] })).duties.filter((line) => line.bucketKey === "b1");
    expect(once).toHaveLength(1);
    expect(once[0]!.pill).toEqual({ tone: "new", kind: "made" });
  });

  it("arrange 로 접힌 딸린 정책 줄(under)의 steps.dutyId 는 대표 줄 번호로 치환한다", () => {
    const go = journey({ id: "j1", bucketKey: "b1", stage: "decided", decision: "go", guidedAt: at("2026-12-10"), decidedAt: at("2026-12-10"), applyEnd: "2027-02-20" });
    const c1 = {
      ...late(1),
      journeys: [go],
      policyDocs: [{ bucketKey: "b1", left: 0, docs: [{ name: "재무제표", got: true }] }],
    };
    const res = build(c1);
    const lead = res.duties.find((line) => line.customerKey === "c1" && line.section !== undefined)!;
    const folded = res.duties.find((line) => line.customerKey === "c1" && line.kind === "apply")!;
    expect(folded.under).toBe(lead.id);
    const step = res.steps!.find((one) => one.customerKey === "c1" && one.bucketKey === "b1")!;
    expect(step.dutyId).toBe(lead.id);
  });

  it("끊긴 고객(quiet)에 할 일로 만들기(made) 줄이 함께 있어도 quiet 묶음과 비-quiet 묶음이 뒤섞이지 않는다", () => {
    const madePolicy = journey({ id: "j2", bucketKey: "b2", title: "혁신 바우처", applyEnd: "2027-01-15", addedOn: TODAY });
    const c1 = silent(1, "2026-12-13");
    c1.journeys = [madePolicy];
    c1.promises = [promise({ id: "p1", madeOn: "2026-12-13", dueOn: "2026-12-21" })];
    const res = build(c1);
    const visible = res.duties.filter((line) => line.customerKey === "c1" && line.section !== undefined);
    const quietLine = visible.find((line) => line.silent);
    const madeLine = visible.find((line) => line.pill?.kind === "made");
    expect(quietLine?.section).toBe("quiet");
    expect(madeLine?.section).toBe("today");
  });
});
