import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  afterCall,
  DAILY_PLAN_RULES,
  pickPolicies,
  planDay,
  quotaOf,
  type PlanCompany,
  type PlanPolicy,
} from "./daily-plan";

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

  it("준비할 날이 3일이 안 되는 정책은 뒤로, 마감이 지난 정책은 뺀다", () => {
    const list = [
      policy({ bucketKey: "tomorrow", supportType: "cashFree", applyEnd: "2026-12-25" }),
      policy({ bucketKey: "past", supportType: "cashFree", applyEnd: "2026-12-22" }),
      policy({ bucketKey: "fund", category: "정책자금", supportType: null }),
    ];
    expect(pickPolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["fund", "tomorrow"]);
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
  const after = (answers: ("go" | "hold" | "no")[]) => afterCall({ today: TODAY, reached: true, answers, missed: 0, isDayOff });

  it("신청하기로 했거나 생각해 보겠다고 하면 3영업일 뒤, 모두 신청 안 하면 다음 바퀴다", () => {
    expect(after(["no", "go"])).toEqual({ nextContact: "2026-12-28", done: true });
    expect(after(["hold"])).toEqual({ nextContact: "2026-12-28", done: true });
    expect(after(["no", "no"])).toEqual({ nextContact: null, done: true });
  });

  it("안내할 정책이 남지 않은 곳과 통화했으면 다음 바퀴로 넘긴다", () => {
    expect(after([])).toEqual({ nextContact: null, done: true });
  });

  it("전화를 안 받으면 1 → 2 → 5영업일 뒤로 다시 잡고 이번 바퀴를 마친 것으로 치지 않는다", () => {
    expect([1, 2, 3, 4].map((missed) => afterCall({ today: TODAY, reached: false, answers: [], missed, isDayOff }))).toEqual([
      { nextContact: "2026-12-24", done: false },
      { nextContact: "2026-12-25", done: false },
      { nextContact: "2026-12-30", done: false },
      { nextContact: "2026-12-30", done: false },
    ]);
  });
});
