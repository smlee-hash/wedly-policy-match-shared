import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  afterCall,
  DAILY_PLAN_RULES,
  pickPolicies,
  planDay,
  promisedDayOf,
  quotaOf,
  type PlanCompany,
  type PlanPolicy,
} from "./daily-plan";
import { weekdaysOff } from "./business-days";
import type { JourneyCase, JourneyContext } from "../policy-journey/action-types";
import { contactStep, type ContactDb } from "../policy-journey/steps/contact";

const isDayOff = (key: string) => [0, 6].includes(new Date(`${key}T00:00:00Z`).getUTCDay());
const TODAY = "2026-12-23"; // 수요일

const policy = (over: Partial<PlanPolicy> = {}): PlanPolicy => ({
  bucketKey: "p1",
  category: "무상지원금",
  supportType: "cashShared",
  tier: "high",
  unstructured: false,
  applyEnd: null,
  amountMaxWon: null,
  state: "new",
  ...over,
});
const company = (key: string, over: Partial<PlanCompany> = {}): PlanCompany => ({
  key,
  policies: [policy()],
  done: false,
  nextContact: null,
  lastContact: null,
  openSince: null,
  ...over,
});
const many = (n: number, over: (i: number) => Partial<PlanCompany> = () => ({})) =>
  Array.from({ length: n }, (_, i) => company(`c${String(i).padStart(3, "0")}`, over(i)));
const plan = (companies: PlanCompany[], dayIndex = 0, today = TODAY) => planDay({ today, dayIndex, companies, isDayOff });
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

describe("addBusinessDays", () => {
  it("쉬는 날을 건너뛰고 센다", () => {
    expect(addBusinessDays(TODAY, 0, isDayOff)).toBe(TODAY);
    expect(addBusinessDays(TODAY, 3, isDayOff)).toBe("2026-12-28");
    expect(addBusinessDays("2026-12-26", 1, isDayOff)).toBe("2026-12-28");
  });
});

describe("weekdaysOff", () => {
  it("내일부터 days일 안의 평일 공휴일만 고른다 — 오늘·주말·범위 밖은 빼고, 날짜순이다", () => {
    const holidays = new Set(["2026-12-23", "2026-12-25", "2026-12-26", "2027-01-01", "2027-01-04"]);
    const off = (key: string) => isDayOff(key) || holidays.has(key);
    expect(weekdaysOff(TODAY, 9, off)).toEqual(["2026-12-25", "2027-01-01"]);
    expect(weekdaysOff(TODAY, 2, off)).toEqual(["2026-12-25"]);
    expect(weekdaysOff(TODAY, 1, off)).toEqual([]);
  });
});

describe("quotaOf", () => {
  it.each([79, 66, 48, 20, 5, 1, 0])("%i곳을 20영업일에 고르게 나누고 다 더하면 그 수가 된다", (total) => {
    const days = Array.from({ length: 20 }, (_, day) => quotaOf(total, day, 20));
    expect(days.reduce((a, b) => a + b, 0)).toBe(total);
    expect(Math.max(...days) - Math.min(...days)).toBeLessThanOrEqual(1);
  });

  it("바퀴가 밀려 20일을 넘겨도 하루 양은 늘지 않는다", () => {
    expect(quotaOf(79, 25, 20)).toBe(4);
  });
});

describe("pickPolicies", () => {
  it("자부담 없는 현금 → 마감 있는 지원금 → 정책자금 → 상시 지원금 → 현금 외 순으로 고른다", () => {
    const list = [
      policy({ bucketKey: "nonCash", supportType: "nonCash" }),
      policy({ bucketKey: "always", supportType: "cashShared" }),
      policy({ bucketKey: "fund", category: "정책자금", supportType: null }),
      policy({ bucketKey: "dated", supportType: "unknown", applyEnd: "2027-01-20" }),
      policy({ bucketKey: "free", supportType: "cashFree", tier: "mid" }),
    ];
    const all = pickPolicies(list, TODAY, { ...DAILY_PLAN_RULES, picksPerCompany: 5 });
    expect(all.map((p) => p.bucketKey)).toEqual(["free", "dated", "fund", "always", "nonCash"]);
    expect(pickPolicies(list, TODAY)).toHaveLength(3);
  });

  it("같은 종류면 맞을 확률 → 마감 → 금액 순이다", () => {
    const list = [
      policy({ bucketKey: "mid", tier: "mid", applyEnd: "2026-12-28" }),
      policy({ bucketKey: "late", applyEnd: "2027-02-01" }),
      policy({ bucketKey: "small", applyEnd: "2027-01-10", amountMaxWon: 1_000_000 }),
      policy({ bucketKey: "big", applyEnd: "2027-01-10", amountMaxWon: 9_000_000 }),
    ];
    const all = pickPolicies(list, TODAY, { ...DAILY_PLAN_RULES, picksPerCompany: 4 });
    expect(all.map((p) => p.bucketKey)).toEqual(["big", "small", "late", "mid"]);
  });

  it("지금 안내해도 서류 마감(공고 마감 7일 전)까지 3일이 안 남는 정책은 뒤로, 마감이 지난 정책은 뺀다", () => {
    const list = [
      policy({ bucketKey: "tight", supportType: "cashFree", applyEnd: "2027-01-01" }),
      policy({ bucketKey: "enough", supportType: "cashFree", tier: "mid", applyEnd: "2027-01-02" }),
      policy({ bucketKey: "past", supportType: "cashFree", applyEnd: "2026-12-22" }),
      policy({ bucketKey: "fund", category: "정책자금", supportType: null }),
    ];
    expect(pickPolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["enough", "fund", "tight"]);
  });

  it("답을 기다리는 정책이 먼저고, 끝난 정책과 조건 정리 전은 빼고, 「낮음」은 다른 것이 없을 때만 쓴다", () => {
    const low = policy({ bucketKey: "low", tier: "low" });
    const list = [
      policy({ bucketKey: "closed", state: "closed" }),
      policy({ bucketKey: "raw", unstructured: true }),
      policy({ bucketKey: "fresh", supportType: "cashFree" }),
      policy({ bucketKey: "asked", category: "정책자금", supportType: null, state: "follow" }),
      low,
    ];
    expect(pickPolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["asked", "fresh"]);
    expect(pickPolicies([low], TODAY)).toEqual([low]);
  });

  const unproven = ["g1", "g2", "g3"].map((bucketKey) => policy({ bucketKey, applyEnd: "2027-01-20", fitCount: 0 }));
  const provenFund = policy({ bucketKey: "fund", category: "정책자금", supportType: null, tier: "mid", fitCount: 1 });

  it("맞는 조건이 하나라도 확인된 정책자금이 확인된 조건이 없는 지원금보다 먼저다", () => {
    expect(pickPolicies([...unproven, provenFund], TODAY)[0].bucketKey).toBe("fund");
  });

  it("맞는 조건이 확인되지 않은 정책은 다른 후보가 없을 때만 고른다", () => {
    expect(pickPolicies([...unproven, provenFund], TODAY).map((p) => p.bucketKey)).toEqual(["fund"]);
    expect(pickPolicies(unproven, TODAY).map((p) => p.bucketKey)).toEqual(["g1", "g2", "g3"]);
  });

  it("확인된 정책이 모두 늦었으면 지금 준비할 수 있는 정책을 먼저 두고 함께 고른다", () => {
    const lateFund = { ...provenFund, applyEnd: "2027-01-01" };
    expect(pickPolicies([lateFund, ...unproven.slice(0, 2)], TODAY).map((p) => p.bucketKey)).toEqual(["g1", "g2", "fund"]);
  });

  it("자부담 없는 현금은 확인된 조건이 없어도 그대로 맨 앞이다", () => {
    const free = policy({ bucketKey: "free", supportType: "cashFree", tier: "mid", fitCount: 0 });
    expect(pickPolicies([provenFund, ...unproven, free], TODAY).map((p) => p.bucketKey)).toEqual(["free", "fund"]);
  });

  it("자부담 없는 현금끼리는 맞는 조건이 확인된 정책이 먼저고, 세 건에서 밀려나지 않는다", () => {
    const free = (bucketKey: string, applyEnd: string, fitCount: number) => policy({ bucketKey, supportType: "cashFree", tier: "mid", applyEnd, fitCount });
    const list = [free("c1", "2027-01-15", 0), free("c2", "2027-01-15", 0), free("c3", "2027-01-15", 0), free("known", "2027-01-20", 2)];
    expect(pickPolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["known", "c1", "c2"]);
  });

  it("고객 소재지를 몰라 지역이 맞는지 못 가린 현금은 확인된 정책보다 앞서지 않는다", () => {
    const local = policy({ bucketKey: "local", supportType: "cashFree", tier: "mid", fitCount: 0, placeUnknown: true });
    expect(pickPolicies([local, provenFund], TODAY).map((p) => p.bucketKey)).toEqual(["fund"]);
    expect(pickPolicies([{ ...local, fitCount: 2 }, provenFund], TODAY).map((p) => p.bucketKey)).toEqual(["fund"]);
  });

  it("지역을 못 가린 정책도 다른 후보가 없으면 남기고, 지역이 걸리지 않는 정책 뒤에 둔다", () => {
    const local = policy({ bucketKey: "local", supportType: "cashFree", tier: "mid", fitCount: 0, placeUnknown: true });
    const free = policy({ bucketKey: "free", supportType: "cashFree", tier: "mid", fitCount: 0 });
    expect(pickPolicies([local], TODAY).map((p) => p.bucketKey)).toEqual(["local"]);
    expect(pickPolicies([local, unproven[0]], TODAY).map((p) => p.bucketKey)).toEqual(["g1", "local"]);
    expect(pickPolicies([local, free], TODAY).map((p) => p.bucketKey)).toEqual(["free"]);
  });

  it("모두 늦었을 때도 맞는 조건이 확인된 정책이 먼저다", () => {
    const lateGrant = policy({ bucketKey: "grant", applyEnd: "2027-01-01", fitCount: 0 });
    const lateFund = { ...provenFund, applyEnd: "2027-01-01" };
    expect(pickPolicies([lateGrant, lateFund], TODAY).map((p) => p.bucketKey)).toEqual(["fund", "grant"]);
  });

  it("맞는 조건을 세지 않은 판정은 뒤로 보내지 않는다", () => {
    const uncounted = policy({ bucketKey: "uncounted", applyEnd: "2027-01-20" });
    expect(pickPolicies([provenFund, uncounted], TODAY).map((p) => p.bucketKey)).toEqual(["uncounted", "fund"]);
  });
});

describe("planDay", () => {
  it("약속한 날이 된 곳, 곧 마감되는 곳, 이번 바퀴 순서로 오늘 목록을 만든다", () => {
    const companies = [
      ...many(40),
      company("promise", { done: true, nextContact: "2026-12-22" }),
      company("future", { done: true, nextContact: "2026-12-29" }),
      company("urgent", { done: true, lastContact: "2026-12-18", policies: [policy({ supportType: "cashFree", applyEnd: "2026-12-30" })] }),
      company("empty", { policies: [] }),
    ];
    const day = plan(companies);
    expect(day.rows.map((r) => [r.key, r.reason])).toEqual([
      ["promise", "promise"],
      ["urgent", "urgent"],
      ["c000", "turn"],
      ["c001", "turn"],
      ["c002", "turn"],
    ]);
    // 기다리는 곳마다 순서가 올 날을 알려 준다 — 하루 2~3곳씩, 마지막 곳의 날이 이번 바퀴가 끝나는 날이다.
    expect(day.later).toHaveLength(37);
    expect(day.later[0]).toEqual({ key: "c003", on: "2026-12-24" });
    expect(day.later.at(-1)).toEqual({ key: "c039", on: day.endsOn });
    expect(day.empty).toEqual(["empty"]);
  });

  it("순서는 밀린 곳 → 1순위 정책 마감이 가까운 곳 → 연락한 지 오래된 곳이다", () => {
    const day = planDay({
      today: TODAY,
      dayIndex: 0,
      isDayOff,
      rules: { ...DAILY_PLAN_RULES, cycleDays: 1 },
      companies: [
        company("recent", { lastContact: "2026-12-20" }),
        company("old", { lastContact: "2026-11-01" }),
        company("never"),
        company("closing", { policies: [policy({ applyEnd: "2027-01-05" })] }),
        company("carried", { openSince: "2026-12-22", lastContact: "2026-12-21" }),
      ],
    });
    expect(keys(day.rows)).toEqual(["carried", "closing", "never", "old", "recent"]);
  });

  it("곧 마감은 자부담 없는 현금만, 그 업체 차례가 오기 전에 마감될 때만, 하루 2곳까지 앞당긴다", () => {
    const free = (applyEnd: string, over: Partial<PlanPolicy> = {}) => ({
      done: true,
      lastContact: TODAY,
      policies: [policy({ supportType: "cashFree", applyEnd, ...over })],
    });
    const day = plan([
      company("a", free("2027-01-08")),
      company("b", free("2027-01-04")),
      company("c", free("2027-01-06")),
      company("afterTurn", free("2027-03-01")),
      company("tooLate", free("2026-12-25")),
      company("shared", free("2027-01-04", { supportType: "cashShared" })),
      company("told", free("2027-01-04", { state: "follow" })),
    ]);
    expect(day.rows.filter((r) => r.reason === "urgent").map((r) => r.key)).toEqual(["b", "c"]);
  });

  it("고객 소재지를 몰라 지역이 맞는지 못 가린 현금으로는 앞당기지 않아, 확인된 고객사의 자리를 뺏지 않는다", () => {
    const cash = (applyEnd: string, placeUnknown: boolean) => ({
      done: true,
      lastContact: TODAY,
      policies: [policy({ supportType: "cashFree", applyEnd, fitCount: 0, placeUnknown })],
    });
    const day = plan([company("x", cash("2027-01-04", true)), company("y", cash("2027-01-04", true)), company("real", cash("2027-01-08", false))]);
    expect(day.rows.map((r) => [r.reason, r.key])).toEqual([["urgent", "real"]]);
  });

  it("다음 순서까지 기다리면 서류 마감을 못 지키는 곳을 앞당기고, 지금 말하면 지킬 수 있는 곳이 먼저다", () => {
    const free = (applyEnd: string) => ({ done: true, lastContact: TODAY, policies: [policy({ supportType: "cashFree", applyEnd })] });
    // 다음 차례는 2027-01-20 — 그날 말하고 서류 3일·서류 마감 14일을 지키려면 공고 마감이 02-06 이후여야 한다.
    const urgent = (...companies: PlanCompany[]) => keys(plan(companies).rows);
    expect(urgent(company("a", free("2027-02-05")), company("b", free("2027-02-06")))).toEqual(["a"]);
    // 마감 14일 전을 이미 지났어도 서두르면 되는 곳(c)은 뒤로 밀리지 않는다.
    expect(urgent(company("a", free("2026-12-30")), company("b", free("2027-01-20")), company("c", free("2027-01-10")))).toEqual(["c", "b"]);
    expect(urgent(company("a", free("2026-12-30")))).toEqual(["a"]);
  });

  it("앞당긴 곳에는 곧 마감되는 정책 하나에만 자리를 주고, 진행하던 정책을 둘씩 밀어내지 않는다", () => {
    const follows = ["f1", "f2", "f3"].map((bucketKey) => policy({ bucketKey, state: "follow" }));
    const cash = (bucketKey: string, applyEnd: string) => policy({ bucketKey, supportType: "cashFree", applyEnd });
    // 다음 연락일까지 기다리면 놓치는 것은 soon 뿐이고, 다음 바퀴까지 보면 later 가 앞선다.
    const policies = [...follows, cash("later", "2027-01-15"), cash("soon", "2026-12-30")];
    const day = plan([company("a", { nextContact: "2026-12-28", policies })]);
    expect(day.rows.map((r) => [r.reason, r.picks.map((p) => p.bucketKey)])).toEqual([["urgent", ["soon", "f1", "f2"]]]);
  });

  it("이번 바퀴가 늦어지면 이미 끝낸 곳의 새 현금 지원도 바퀴가 끝날 날까지 기다리지 않고 앞당긴다", () => {
    const told = company("told", { done: true, lastContact: "2026-11-20", policies: [policy({ supportType: "cashFree", applyEnd: "2027-01-15" })] });
    const waiting = Array.from({ length: 10 }, (_, at) => company(`w${at}`));
    expect(plan([told, ...waiting], 22, "2026-12-23").rows.filter((r) => r.reason === "urgent").map((r) => r.key)).toEqual(["told"]);
    // 바퀴가 오늘 끝나면 내일부터 새 바퀴의 순서로 올라온다.
    expect(plan([told], 22, "2026-12-23").rows).toEqual([]);
  });

  describe("서류 챙기기", () => {
    const go = (bucketKey: string, over: Partial<PlanPolicy> = {}) => policy({ bucketKey, state: "follow", applyEnd: "2027-01-05", ...over });
    it("서류 마감 3영업일 전부터 다 모일 때까지 날마다 올린다 — 다시 연락할 날이 남았어도, 이번 바퀴를 마쳤어도", () => {
      const waiting = company("a", { done: true, lastContact: "2026-12-22", nextContact: "2026-12-29", policies: [go("p1")], docs: [{ bucketKey: "p1", due: "2026-12-29" }] });
      expect(plan([waiting], 0, "2026-12-23").rows).toEqual([]);
      for (const today of ["2026-12-24", "2026-12-28"]) expect(plan([waiting], 0, today).rows).toMatchObject([{ key: "a", reason: "docs" }]);
      expect(plan([{ ...waiting, nextContact: "2027-01-05" }], 0, "2026-12-30").rows).toMatchObject([{ key: "a", reason: "docs" }]);
      expect(plan([{ ...waiting, docs: [] }], 0, "2026-12-24").rows).toEqual([]);
    });

    it("약속한 곳 다음, 곧 마감·이번 순서보다 앞에 서류 마감이 이른 순으로 놓고 하루 몫을 줄이지 않는다", () => {
      const doc = (key: string, due: string) => company(key, { policies: [go("p1")], docs: [{ bucketKey: "p1", due }] });
      const day = plan([...many(40), doc("late", "2026-12-24"), doc("early", "2026-12-21"), company("promise", { done: true, nextContact: TODAY })]);
      expect(day.rows.map((r) => [r.key, r.reason])).toEqual([
        ["promise", "promise"],
        ["early", "docs"],
        ["late", "docs"],
        ["c000", "turn"],
        ["c001", "turn"],
        ["c002", "turn"],
      ]);
      expect(day.empty).toEqual([]);
    });

    it("챙길 정책을 맨 앞에 놓고, 업무 현황에만 있는 정책이나 셋을 넘는 정책도 빼지 않는다", () => {
      const four = ["p1", "p2", "p3", "p4"].map((key) => go(key, { state: "closed" }));
      const docs = four.map(({ bucketKey }) => ({ bucketKey, due: "2026-12-24" }));
      const picksOf = (over: Partial<PlanCompany>) => plan([company("a", over)]).rows[0].picks.map((p) => p.bucketKey);
      expect(picksOf({ policies: [policy({ bucketKey: "new" }), ...four], docs })).toEqual(["p1", "p2", "p3", "p4"]);
      expect(picksOf({ policies: [policy({ bucketKey: "new" }), go("asked"), four[0]], docs: docs.slice(0, 1) })).toEqual(["p1", "asked", "new"]);
      // 약속한 날로 오른 곳도 챙길 정책이 앞이다.
      expect(picksOf({ policies: [go("asked"), four[0]], docs: docs.slice(0, 1), nextContact: TODAY })).toEqual(["p1", "asked"]);
    });
  });

  it("앞당긴 곳에는 곧 마감되는 정책을 맨 앞에 놓는다", () => {
    const closing = policy({ bucketKey: "closing", supportType: "cashFree", tier: "mid", applyEnd: "2026-12-30" });
    const day = plan([company("a", { done: true, lastContact: TODAY, policies: [policy({ bucketKey: "always", supportType: "cashFree" }), closing] })]);
    expect(day.rows[0]).toMatchObject({ reason: "urgent", picks: [{ bucketKey: "closing" }, { bucketKey: "always" }] });
  });

  it("다시 연락하기로 한 곳은 안내할 정책이 모두 마감돼도 목록에서 사라지지 않는다", () => {
    const day = plan([
      company("kept", { nextContact: TODAY, policies: [policy({ applyEnd: "2026-12-22", state: "follow" })] }),
      company("later", { nextContact: "2026-12-24", policies: [] }),
    ]);
    expect(day.rows).toEqual([{ key: "kept", reason: "promise", picks: [] }]);
    expect(day.empty).toEqual(["later"]);
  });

  it("답을 기다리는 정책이 셋이어도 다음 차례 전에 마감되는 자부담 없는 현금은 그날 함께 말한다", () => {
    const follows = ["f1", "f2", "f3"].map((bucketKey) => policy({ bucketKey, state: "follow" }));
    const cash = (applyEnd: string) => policy({ bucketKey: "cash", supportType: "cashFree", applyEnd });
    const picksOf = (over: Partial<PlanCompany>) => plan([company("a", over)]).rows[0].picks.map((p) => p.bucketKey);
    expect(picksOf({ policies: [...follows, cash("2027-01-05")] })).toEqual(["cash", "f1", "f2"]);
    expect(picksOf({ policies: [...follows, cash("2027-01-05")], nextContact: TODAY })).toEqual(["cash", "f1", "f2"]);
    expect(picksOf({ policies: [...follows, cash("2027-03-31")] })).toEqual(["f1", "f2", "f3"]);
    expect(picksOf({ policies: [follows[0], cash("2027-01-05")] })).toEqual(["f1", "cash"]);
  });

  it("업체가 없으면 빈 목록이고 끝나는 날은 오늘이다", () => {
    expect(plan([])).toEqual({ rows: [], later: [], empty: [], endsOn: TODAY });
  });

  it("앞당겨 안내하는 곳이 빠지면 뒤 순서도 당겨져 끝나는 날과 맞는다", () => {
    const closing = { policies: [policy({ supportType: "cashFree", applyEnd: "2026-12-30" })] };
    const day = plan(many(40, (i) => (i < 20 ? { openSince: "2026-12-22" } : i < 22 ? closing : {})));
    expect(keys(day.rows.filter((r) => r.reason === "urgent"))).toEqual(["c020", "c021"]);
    expect(day.later.at(-1)?.on).toBe(day.endsOn);
    expect(day.later.every(({ on }) => on <= day.endsOn)).toBe(true);
  });
});

/** 날마다 목록에 오른 곳을 처리하며 바퀴를 돌린다. skip 날에는 아무 곳도 처리하지 않는다. */
function runCycle(total: number, skip: number[] = []) {
  let companies = many(total, (i) => (i % 7 === 0 ? { policies: [policy({ applyEnd: "2027-03-31" })] } : {}));
  let today = TODAY;
  const perDay: number[] = [];
  const guided = new Map<string, number>();
  let firstEnd = "";
  for (let day = 0; companies.some((c) => !c.done) && day < 60; day++) {
    const { rows, endsOn } = plan(companies, day, today);
    if (day === 0) firstEnd = endsOn;
    perDay.push(rows.length);
    const listed = new Set(keys(rows));
    const works = !skip.includes(day);
    if (works) for (const key of listed) guided.set(key, (guided.get(key) ?? 0) + 1);
    companies = companies.map((c) =>
      !listed.has(c.key) ? c : works ? { ...c, done: true, lastContact: today, openSince: null } : { ...c, openSince: c.openSince ?? today },
    );
    today = addBusinessDays(today, 1, isDayOff);
  }
  return { perDay, guided, firstEnd };
}

describe("한 바퀴", () => {
  it.each([79, 66, 48, 5])("%i곳을 맡아도 하루 몫만 끝내면 20영업일 안에 모두 한 번씩 안내한다", (total) => {
    const { perDay, guided, firstEnd } = runCycle(total);
    expect(perDay.length).toBeLessThanOrEqual(20);
    expect(guided.size).toBe(total);
    expect([...guided.values()].every((n) => n === 1)).toBe(true);
    expect(firstEnd <= addBusinessDays(TODAY, 19, isDayOff)).toBe(true);
  });

  it.each([1, 2, 3, 4])("업체마다 정책이 %i건이고 모두 거절돼도 하루 몫이 줄지 않아 20영업일 안에 끝난다", (count) => {
    const offers = (state: PlanPolicy["state"]) => Array.from({ length: count }, (_, i) => policy({ bucketKey: `p${i}`, state: i < DAILY_PLAN_RULES.picksPerCompany ? state : "new" }));
    let companies = many(80, () => ({ policies: offers("new") }));
    let today = TODAY;
    const perDay: number[] = [];
    for (let day = 0; day < 20; day++) {
      const listed = new Set(keys(plan(companies, day, today).rows));
      perDay.push(listed.size);
      const at = today;
      companies = companies.map((c) => (listed.has(c.key) ? { ...c, policies: offers("closed"), done: true, lastContact: at } : c));
      today = addBusinessDays(today, 1, isDayOff);
    }
    expect(perDay).toEqual(Array(20).fill(4));
    expect(companies.every((c) => c.done)).toBe(true);
  });

  it("업체가 적어 오늘 몫이 0인 날에도 어제 못 한 곳은 목록에 남고, 제때 하고 있으면 쉬어 간다", () => {
    const five = many(5);
    expect(keys(plan(five, 0).rows)).toEqual(["c000"]);
    expect(quotaOf(5, 1, 20)).toBe(0);
    expect(keys(plan(five, 1).rows)).toEqual(["c000"]);
    const onTime = many(5, (i) => ({ done: i === 0, lastContact: i === 0 ? TODAY : null }));
    expect(plan(onTime, 1).rows).toEqual([]);
    expect(keys(plan(onTime, 4).rows)).toEqual(["c001"]);
  });

  it("이틀을 쉬어도 하루 양은 늘지 않고 끝나는 날만 밀리며 빠지는 곳이 없다", () => {
    const { perDay, guided } = runCycle(79, [2, 3]);
    expect(Math.max(...perDay)).toBe(4);
    expect(perDay.length).toBe(22);
    expect(guided.size).toBe(79);
  });
});

describe("afterCall", () => {
  const after = (answers: ("go" | "hold" | "no")[]) => afterCall({ today: TODAY, reached: true, answers, missed: 0, closing: [], isDayOff });
  // 12/25(금)가 쉬는 날이면 12/23(수)에서 3영업일 뒤는 12/29(화)다.
  const holiday = (key: string) => isDayOff(key) || key === "2026-12-25";
  const next = (closing: (string | null)[], over: { today?: string; reached?: boolean; missed?: number; answers?: ("go" | "hold" | "no")[] } = {}) =>
    afterCall({ today: TODAY, reached: true, answers: ["hold"], missed: 0, closing, isDayOff: holiday, ...over }).nextContact;

  it("신청하기로 했거나 생각해 보겠다고 하면 3영업일 뒤, 모두 신청 안 하면 다음 바퀴다", () => {
    expect(after(["no", "go"])).toEqual({ nextContact: "2026-12-28", done: true });
    expect(after(["hold"])).toEqual({ nextContact: "2026-12-28", done: true });
    expect(after(["no", "no"])).toEqual({ nextContact: null, done: true });
  });

  it("안내할 정책이 남지 않은 곳과 통화했으면 다음 바퀴로 넘긴다", () => {
    expect(after([])).toEqual({ nextContact: null, done: true });
  });

  it("전화를 안 받으면 1 → 2 → 5영업일 뒤로 다시 잡고 이번 바퀴를 마친 것으로 치지 않는다", () => {
    expect([1, 2, 3, 4].map((missed) => afterCall({ today: TODAY, reached: false, answers: [], missed, closing: [], isDayOff }))).toEqual([
      { nextContact: "2026-12-24", done: false },
      { nextContact: "2026-12-25", done: false },
      { nextContact: "2026-12-30", done: false },
      { nextContact: "2026-12-30", done: false },
    ]);
  });

  it("다음 연락일은 평일 공휴일도 건너뛰고 센다", () => {
    expect(next([])).toBe("2026-12-29");
    expect(next([null, "2027-01-15"])).toBe("2026-12-29");
  });

  it("답을 기다리는 정책의 마감이 그보다 이르면 마감 전 마지막 영업일로 당긴다 — 가장 이른 마감이 기준이다", () => {
    expect(next(["2026-12-28"])).toBe("2026-12-24");
    expect(next(["2027-01-15", "2026-12-28", null])).toBe("2026-12-24");
    expect(next(["2026-12-29"])).toBe("2026-12-28");
  });

  it("마감이 내일이거나 오늘이면 다음 영업일이고, 이미 지난 마감은 보지 않는다", () => {
    expect(next(["2026-12-24"])).toBe("2026-12-24");
    expect(next(["2026-12-23"])).toBe("2026-12-24");
    expect(next(["2026-12-22"])).toBe("2026-12-29");
  });

  it.each(["2026-12-21", "2026-12-22"])("마감이 쉬는 날이면 앞 근무일의 하루 앞으로 당긴다 — 오늘 %s", (today) => {
    expect(next(["2026-12-27"], { today })).toBe("2026-12-23");
  });

  it("쉬는 날 마감까지 근무일이 모자라면 다음 영업일이다", () => {
    expect(next(["2026-12-27"])).toBe("2026-12-24");
    expect(next(["2026-12-27"], { today: "2026-12-24" })).toBe("2026-12-28");
  });

  it("전화를 안 받아 다시 잡을 때도 같은 마감 상한을 지킨다", () => {
    expect(next([], { reached: false, missed: 3, answers: [] })).toBe("2026-12-31");
    expect(next(["2026-12-30"], { reached: false, missed: 3, answers: [] })).toBe("2026-12-29");
    expect(next(["2026-12-24"], { reached: false, missed: 1, answers: [] })).toBe("2026-12-24");
  });
});

describe("promisedDayOf", () => {
  it("다음 연락일이 어느 정책의 「다시 볼 날」도 아닐 때만 고객과 잡은 날이다", () => {
    const policies = [policy({ followUpOn: "2027-01-22" }), policy({ bucketKey: "p2" })];
    expect(["2027-01-04", "2027-01-22", null].map((day) => promisedDayOf(day, policies))).toEqual(["2027-01-04", null, null]);
  });
});

/** NO.1092 — 건마다의 「다시 볼 날」. 1번(날짜가 하나도 없는 지금 자료)은 guide-day.test.ts 에 있다. */
describe("고객이 생각해 본다고 한 답의 저장", () => {
  const at = (day: string) => new Date(`${day}T09:00:00+09:00`);
  const tables = { policyDeadlineDismiss: { findMany: async () => [] } };
  const tx = tables as typeof tables & ContactDb;

  // 12/27 은 일요일, 12/25 는 공휴일 — 일할 수 있는 마지막 날이 12/24 다.
  it.each(["2026-12-21", "2026-12-22"])("마감이 쉬는 날이면 앞 근무일의 하루 앞에 다시 본다 — 오늘 %s", async (today) => {
    const now = at(today);
    const policyOf = { bucketKey: "b1", title: "청년 지원금", agency: "서울시" };
    const found: JourneyCase = {
      row: null,
      journey: { ...policyOf, customerKey: "b:111", ownerName: "", applyEnd: null, firstSeenAt: now },
      state: null,
      bucket: { ...policyOf, category: "정책자금", applyEnd: at("2026-12-27") },
      outcomes: [],
      review: null,
    };
    const ctx: JourneyContext = {
      customer: { customerKey: "b:111", aliases: [], companyName: "한빛테크" },
      actor: { via: "track", name: "김담당", erpUserId: "u1" },
      accountId: "u1",
      app: "erp",
      now,
      isDayOff: (key) => isDayOff(key) || key === "2026-12-25",
      may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
    };
    const answer = { action: "decide", decision: "hold", dismissReason: null, followUpAt: null, memo: "" } as const;
    const step = await contactStep(tx, found, answer, ctx);
    expect(step.change.followUpAt).toEqual(at("2026-12-23"));
  });
});

describe("다시 볼 날", () => {
  const NEXT_MONTH = "2027-01-22";
  const delayed = policy({ bucketKey: "delayed", followUpOn: NEXT_MONTH });
  const one = (over: Partial<PlanCompany> = {}) => company("a", { policies: [delayed, policy({ bucketKey: "rest" })], nextContact: NEXT_MONTH, ...over });
  const picked = (rows: { key: string; reason: string; picks: PlanPolicy[] }[]) => rows.map((r) => [r.key, r.reason, r.picks.map((p) => p.bucketKey)]);
  const held = (over: Partial<PlanCompany> = {}) =>
    company("held", {
      policies: [
        policy({ bucketKey: "p1", state: "follow", followUpOn: NEXT_MONTH }),
        policy({ bucketKey: "p2", supportType: "cashFree", applyEnd: "2027-01-29", followUpOn: "2027-01-25" }),
      ],
      nextContact: NEXT_MONTH,
      ...over,
    });

  it("2. 새 정책 둘 가운데 하나만 미루면 차례에 남고 나머지 하나만 고른다", () => {
    expect(picked(plan([one()]).rows)).toEqual([["a", "turn", ["rest"]]]);
    // 이번 바퀴를 마쳤거나 날짜 없는 새 정책이 안 남았으면 그 날까지 기다린다.
    expect(plan([one({ done: true })]).rows).toEqual([]);
    expect(plan([one({ policies: [delayed, policy({ bucketKey: "asked", state: "follow" })] })]).rows).toEqual([]);
  });

  it("3. 전화를 안 받은 횟수가 1 이상이면 다시 걸 날까지 기다린다", () => {
    expect(keys(plan([one({ missed: 0 })]).rows)).toEqual(["a"]);
    expect(plan([one({ missed: 1 })]).rows).toEqual([]);
  });

  it("4. 고객과 잡은 약속이 있으면 약속한 날까지 기다린다", () => {
    expect(keys(plan([one()]).rows)).toEqual(["a"]);
    expect(plan([one({ nextContact: "2026-12-30" })]).rows).toEqual([]);
  });

  it("5. 모두 미뤄졌으면 오늘 목록에도 「안내할 정책 없음」에도 없고 전체 수에는 든다", () => {
    const day = plan([...many(20), held({ docs: [{ bucketKey: "p1", due: "2026-12-24" }] })]);
    // 21곳이라 첫날 몫이 2곳이다. 미룬 곳을 전체 수에서 빼면 1곳이 된다.
    expect(keys(day.rows)).toEqual(["c000", "c001"]);
    expect(day.empty).toEqual([]);
    expect(keys(day.later)).not.toContain("held");
  });

  it("지난 「다시 볼 날」이 남은 정책이 있어도 미룬 날짜에서 온 고객사 날짜는 차례를 막지 않는다", () => {
    const past = policy({ bucketKey: "past", state: "follow", followUpOn: "2026-12-18" });
    const lastContact = "2026-12-21"; // 그날 뒤에 이미 연락했다
    expect(picked(plan([one({ lastContact, policies: [past, delayed, policy({ bucketKey: "rest" })] })]).rows)).toEqual([["a", "turn", ["past", "rest"]]]);
    // 더 이른 미룬 날이 따로 있어도 고객사 날짜가 미룬 건의 것이면 같다.
    const sooner = policy({ bucketKey: "sooner", followUpOn: "2027-01-08" });
    expect(picked(plan([one({ policies: [sooner, delayed, policy({ bucketKey: "rest" })] })]).rows)).toEqual([["a", "turn", ["rest"]]]);
  });

  it("끝났거나 마감이 지난 정책에만 앞날이 남은 곳은 미룬 곳이 아니라 「안내할 정책 없음」이다", () => {
    const closed = policy({ state: "closed", followUpOn: NEXT_MONTH });
    const expired = policy({ applyEnd: "2026-12-22", followUpOn: NEXT_MONTH });
    for (const left of [closed, expired]) {
      const day = plan([...many(20), company("over", { policies: [left] })]);
      expect(day.empty).toEqual(["over"]);
      expect(keys(day.rows)).toEqual(["c000"]);
    }
  });

  it("6. 가장 이른 「다시 볼 날」이 되면 「약속」 줄로 오르고 그 건만 고른다", () => {
    expect(picked(plan([held()], 0, NEXT_MONTH).rows)).toEqual([["held", "promise", ["p1"]]]);
  });

  describe("고객과 잡은 날이 정책의 「다시 볼 날」보다 늦을 때", () => {
    const held = (over: Partial<PlanCompany> = {}) =>
      company("held", { nextContact: "2027-01-08", lastContact: "2026-12-18", policies: [policy({ state: "follow", followUpOn: TODAY })], ...over });
    const listed = (over: Partial<PlanCompany> = {}) => plan([held(over)]).rows.map((row) => [row.key, row.reason]);

    it("정책의 「다시 볼 날」이 되면 「약속」 줄로 오른다", () => {
      expect(listed()).toEqual([["held", "promise"]]);
    });

    it("그날이나 그 뒤에 연락했으면 다시 올리지 않는다", () => {
      expect(listed({ lastContact: TODAY })).toEqual([]);
      expect(listed({ lastContact: "2026-12-21", policies: [policy({ state: "follow", followUpOn: "2026-12-21" })] })).toEqual([]);
    });

    it("끝난 정책과 아직 오지 않은 날은 올리지 않는다", () => {
      expect(listed({ policies: [policy({ state: "closed", followUpOn: TODAY })] })).toEqual([]);
      expect(listed({ policies: [policy({ state: "follow", followUpOn: "2026-12-24" })] })).toEqual([]);
    });

    it("약속 줄은 정책 날짜와 고객과 잡은 날 가운데 이른 날 순서다", () => {
      const rows = plan([held(), company("late", { nextContact: "2026-12-22", lastContact: "2026-12-18" })]).rows;
      expect(keys(rows)).toEqual(["late", "held"]);
    });
  });

  it("7. 남은 정책의 마감 급함은 미룬 날이 아니라 예상 차례 날로 본다", () => {
    const others = many(40, () => ({ openSince: "2026-12-22" }));
    const urgentOf = (followUpOn: string) => {
      const rest = policy({ bucketKey: "rest", supportType: "cashFree", applyEnd: "2027-01-15" });
      const last = company("z", { policies: [policy({ bucketKey: "delayed", followUpOn }), rest], nextContact: followUpOn });
      return picked(plan([...others, last]).rows.filter((r) => r.reason === "urgent"));
    };
    // 마감이 미룬 날보다 앞이다.
    expect(urgentOf(NEXT_MONTH)).toEqual([["z", "urgent", ["rest"]]]);
    // 미룬 날이 가까워도 차례는 한참 뒤라, 차례를 기다리면 서류 마감을 놓친다.
    expect(urgentOf("2026-12-28")).toEqual([["z", "urgent", ["rest"]]]);
  });
});

describe("접수 중인 공고가 하나도 남지 않은 정책", () => {
  const closed = policy({ bucketKey: "gone", noticeClosed: true });

  it("새로 고르지 않는다 — 다른 정책이 없으면 안내할 정책이 없는 곳이다", () => {
    expect(pickPolicies([closed, policy({ bucketKey: "live", tier: "low" })], TODAY).map((p) => p.bucketKey)).toEqual(["live"]);
    const day = plan([company("a", { policies: [closed] })]);
    expect([keys(day.rows), day.empty]).toEqual([[], ["a"]]);
  });

  it("곧 마감되는 자부담 없는 현금이어도 앞당기지 않는다", () => {
    const cash = policy({ bucketKey: "cash", supportType: "cashFree", applyEnd: "2027-01-08" });
    const full = [1, 2, 3].map((n) => policy({ bucketKey: `f${n}`, state: "follow" }));
    const picked = (over: Partial<PlanPolicy>) =>
      plan([company("a", { policies: [...full, { ...cash, ...over }] })]).rows.flatMap((r) => r.picks.map((p) => p.bucketKey));
    expect(picked({})).toContain("cash");
    expect(picked({ noticeClosed: true })).not.toContain("cash");
  });

  it("「다시 볼 날」을 잡아 둔 것은 아직 안내하기 전이어도 그날 그대로 보인다", () => {
    const promised = (followUpOn: string) =>
      plan([company("a", { policies: [{ ...closed, followUpOn }], nextContact: followUpOn })]).rows.map((r) => [r.key, r.reason, r.picks.map((p) => p.bucketKey)]);
    expect(promised(TODAY)).toEqual([["a", "promise", ["gone"]]]);
    expect(promised("2026-12-24")).toEqual([]);
  });

  it("이미 안내해 답을 기다리는 것과 서류를 챙기는 것은 그대로 보인다", () => {
    const waiting = { ...closed, state: "follow" as const };
    expect(pickPolicies([waiting], TODAY)).toEqual([waiting]);
    const going = { ...closed, state: "closed" as const, applyEnd: "2027-01-04" };
    const day = plan([company("a", { policies: [going], done: true, docs: [{ bucketKey: "gone", due: TODAY }] })]);
    expect(day.rows.map((r) => [r.key, r.reason, r.picks.map((p) => p.bucketKey)])).toEqual([["a", "docs", ["gone"]]]);
  });
});
