import { describe, expect, it } from "vitest";
import { addBusinessDays, DAILY_PLAN_RULES } from "./daily-plan";
import {
  buildGuideDay,
  businessDaysBetween,
  EMPTY_GUIDE_STATE,
  mergeGuideStates,
  planPolicyOf,
  planStateOf,
  type GuideCompany,
  type GuideMatch,
  type GuideState,
} from "./guide-day";

const isDayOff = (key: string) => [0, 6].includes(new Date(`${key}T00:00:00Z`).getUTCDay());
const START = "2026-12-01"; // 화요일
const match = (over: Partial<GuideMatch> = {}, bucket: Partial<GuideMatch["bucket"]> = {}): GuideMatch => ({
  bucket: { bucketKey: "p1", category: "무상지원금", supportType: "cashShared", applyEnd: null, ...bucket },
  tier: "high",
  unstructured: false,
  amountMaxWon: null,
  stage: null,
  inProgress: false,
  dismissed: false,
  ...over,
});
const company = (key: string, state: Partial<GuideState> = {}, matches: GuideMatch[] = [match()]): GuideCompany => ({
  key,
  state: { ...EMPTY_GUIDE_STATE, ...state },
  matches,
});
const day = (companies: GuideCompany[], prevRound: string | null, today = START) => buildGuideDay({ today, prevRound, companies, isDayOff });
const keys = (rows: { key: string }[]) => rows.map((r) => r.key);

describe("planStateOf", () => {
  it.each([
    [null, "new"],
    [{ stage: "found", decision: null }, "new"],
    [{ stage: "guided", decision: null }, "follow"],
    [{ stage: "decided", decision: "go" }, "follow"],
    [{ stage: "decided", decision: "hold" }, "follow"],
    [{ stage: "decided", decision: "exclude" }, "closed"],
    [{ stage: "applied", decision: "go" }, "closed"],
    [{ stage: "closed", decision: "go" }, "closed"],
    [{ stage: "모르는 값", decision: null }, "closed"],
  ])("%j → %s", (stage, expected) => {
    expect(planStateOf(match({ stage }))).toBe(expected);
  });
  it("안내하기 전에 업무 현황에 올린 정책은 새로 권하지 않고, 안내한 뒤 올린 정책은 신청이 끝날 때까지 챙긴다", () => {
    expect(planStateOf(match({ inProgress: true }))).toBe("closed");
    expect(planStateOf(match({ inProgress: true, stage: { stage: "decided", decision: "go" } }))).toBe("follow");
    expect(planStateOf(match({ inProgress: true, stage: { stage: "applied", decision: "go" } }))).toBe("closed");
  });
  it("해당 없음을 누른 정책은 단계와 상관없이 다시 권하지 않는다", () => {
    expect(planStateOf(match({ dismissed: true }))).toBe("closed");
    expect(planStateOf(match({ dismissed: true, stage: { stage: "guided", decision: null } }))).toBe("closed");
  });
});

describe("businessDaysBetween", () => {
  it("시작한 날은 0, 쉬는 날은 세지 않는다", () => {
    expect(businessDaysBetween("2026-12-04", "2026-12-04", isDayOff)).toBe(0);
    expect(businessDaysBetween("2026-12-04", "2026-12-06", isDayOff)).toBe(0);
    expect(businessDaysBetween("2026-12-04", "2026-12-07", isDayOff)).toBe(1);
    expect(businessDaysBetween("2026-12-07", "2026-12-04", isDayOff)).toBe(0);
  });
  it("addBusinessDays 와 짝이 맞는다", () => {
    expect(businessDaysBetween(START, addBusinessDays(START, 20, isDayOff), isDayOff)).toBe(20);
  });
});

describe("mergeGuideStates", () => {
  it("약속은 이른 쪽, 연락한 날은 늦은 쪽을 남기고 순서를 바꿔도 같다", () => {
    const a: GuideState = { nextContact: "2026-12-10", lastContact: "2026-12-01", guidedOn: null, openSince: "2026-12-03", missed: 2 };
    const b: GuideState = { nextContact: "2026-12-08", lastContact: "2026-12-04", guidedOn: "2026-12-04", openSince: null, missed: 0 };
    const merged = { nextContact: "2026-12-08", lastContact: "2026-12-04", guidedOn: "2026-12-04", openSince: "2026-12-03", missed: 2 };
    expect(mergeGuideStates(a, b)).toEqual(merged);
    expect(mergeGuideStates(b, a)).toEqual(merged);
    expect(mergeGuideStates(a, EMPTY_GUIDE_STATE)).toEqual(a);
  });
});

describe("buildGuideDay", () => {
  it("처음이면 오늘 바퀴를 시작하고, 저장할 목록에는 열쇠만 담는다", () => {
    expect(day([company("a"), company("b", {}, [])], null)).toEqual({
      dateKey: START,
      roundStartedOn: START,
      rows: [{ key: "a", reason: "turn", bucketKeys: ["p1"] }],
      later: [],
      empty: ["b"],
      endsOn: START,
    });
  });

  it("무상지원금이 아닌 분야의 지원 형태 값은 쓰지 않고, 마감은 한국 날짜로 본다", () => {
    // UTC 12-01 14:59 = KST 12-01 23:59 — 오늘 마감이라 아직 살아 있다. 15:00 이면 KST 12-02.
    const alive = match({}, { bucketKey: "today", applyEnd: new Date("2026-12-01T14:59:00Z") });
    const dead = match({}, { bucketKey: "past", applyEnd: new Date("2026-11-30T14:59:00Z") });
    const fund = match({}, { bucketKey: "fund", category: "정책자금", supportType: "cashFree" });
    const free = match({}, { bucketKey: "free", supportType: "cashFree" });
    expect(day([company("a", {}, [alive, dead, fund, free])], null).rows[0].bucketKeys).toEqual(["free", "fund", "today"]);
  });

  it("이번 바퀴에 안내한 곳은 빠지고, 앞 바퀴에 안내한 곳은 다시 들어온다", () => {
    const list = [company("now", { guidedOn: "2026-12-02", lastContact: "2026-12-02" }), company("before", { guidedOn: "2026-11-20", lastContact: "2026-11-20" })];
    // 두 곳을 20영업일에 고르게 나누면 두 번째 순서는 열한 번째 영업일이다.
    expect(keys(day(list, START, "2026-12-03").rows)).toEqual([]);
    const made = day(list, START, addBusinessDays(START, 10, isDayOff));
    expect(made.roundStartedOn).toBe(START);
    expect(keys(made.rows)).toEqual(["before"]);
  });

  it("일찍 다 끝내도 한 바퀴 영업일이 지나기 전에는 다시 전화하지 않는다", () => {
    const list = [company("a", { guidedOn: START, lastContact: START })];
    const lastDay = addBusinessDays(START, DAILY_PLAN_RULES.cycleDays - 1, isDayOff);
    const nextRound = addBusinessDays(START, DAILY_PLAN_RULES.cycleDays, isDayOff);
    expect(day(list, START, lastDay)).toMatchObject({ roundStartedOn: START, rows: [] });
    expect(day(list, START, nextRound)).toMatchObject({ roundStartedOn: nextRound, rows: [{ key: "a", reason: "turn" }] });
  });

  it("못 끝낸 곳이 남아 있으면 20영업일이 지나도 바퀴를 새로 시작하지 않는다", () => {
    const late = addBusinessDays(START, 25, isDayOff);
    const made = day([company("done", { guidedOn: "2026-12-05" }), company("left", { openSince: "2026-12-10" })], START, late);
    expect(made.roundStartedOn).toBe(START);
    expect(keys(made.rows)).toEqual(["left"]);
  });

  it("전화를 안 받아 다시 걸 날을 잡아 둔 곳은 새 바퀴를 막지 않고, 약속한 날에 올라온다", () => {
    const later = addBusinessDays(START, 20, isDayOff);
    const retry = addBusinessDays(later, 2, isDayOff);
    const made = day([company("done", { guidedOn: "2026-12-05" }), company("retry", { nextContact: retry, missed: 3 })], START, later);
    expect(made.roundStartedOn).toBe(later);
    expect(keys(made.rows)).toEqual(["done"]);
  });

  it("담당 고객사 66곳을 하루 몫만 끝내면 매 바퀴 모두 한 번씩 안내한다", () => {
    const state = new Map(Array.from({ length: 66 }, (_, i) => [`c${String(i).padStart(2, "0")}`, { ...EMPTY_GUIDE_STATE }]));
    const times = new Map<string, number>();
    let round: string | null = null;
    const rounds = new Set<string>();
    for (let i = 0; i < DAILY_PLAN_RULES.cycleDays * 2; i++) {
      const today = addBusinessDays(START, i, isDayOff);
      const made = day([...state].map(([key, s]) => company(key, s)), round, today);
      round = made.roundStartedOn;
      rounds.add(round);
      expect(made.rows.length).toBeLessThanOrEqual(4);
      for (const { key } of made.rows) {
        times.set(key, (times.get(key) ?? 0) + 1);
        state.set(key, { ...EMPTY_GUIDE_STATE, guidedOn: today, lastContact: today });
      }
    }
    expect(rounds.size).toBe(2);
    expect(times.size).toBe(66);
    expect([...new Set(times.values())]).toEqual([2]);
  });
});

/** NO.1092 — 단계 줄의 「다시 볼 때」를 하루 몫으로 옮긴다. */
describe("다시 볼 때", () => {
  const guided = (followUpAt: Date | null) => ({ stage: "guided", decision: null, followUpAt });

  it("1. 날짜가 든 건이 하나도 없으면 목록·뒤로 미룬 줄·「안내할 정책 없음」·끝나는 날이 그대로다", () => {
    const asked = match({ stage: guided(null) });
    const made = day(
      [
        company("promise", { nextContact: START }, [asked]),
        company("appointment", { nextContact: "2026-12-08" }, [asked, match({}, { bucketKey: "p2" })]),
        company("missed", { nextContact: "2026-12-08", missed: 2 }),
        company("turn1"),
        company("turn2"),
        company("done", { guidedOn: START }),
        company("empty", {}, []),
      ],
      null,
    );
    expect(made).toEqual({
      dateKey: START,
      roundStartedOn: START,
      rows: [
        { key: "promise", reason: "promise", bucketKeys: ["p1"] },
        { key: "turn1", reason: "turn", bucketKeys: ["p1"] },
      ],
      later: [{ key: "turn2", on: "2026-12-04" }],
      empty: ["empty"],
      endsOn: "2026-12-04",
    });
  });

  it("열린 건의 「다시 볼 때」만 한국 날짜로 옮긴다", () => {
    // UTC 12-01 15:00 = KST 12-02 00:00
    const at = new Date("2026-12-01T15:00:00Z");
    const followUpOn = (over: Partial<GuideMatch>) => planPolicyOf(match(over)).followUpOn;
    expect(followUpOn({ stage: guided(at) })).toBe("2026-12-02");
    expect(followUpOn({ stage: { stage: "found", decision: null, followUpAt: at }, inProgress: true })).toBeNull();
    expect(followUpOn({ stage: { stage: "applied", decision: "go", followUpAt: at } })).toBeNull();
    expect(followUpOn({ stage: guided(at), dismissed: true })).toBeNull();
    expect(followUpOn({ stage: guided(null) })).toBeNull();
    expect(followUpOn({})).toBeNull();
  });

  it("한 건만 미룬 곳은 남은 새 정책으로 차례에 오르고, 전화를 안 받은 곳은 그 날까지 기다린다", () => {
    const matches = [match({ stage: guided(new Date("2026-12-08T00:00:00Z")) }), match({}, { bucketKey: "p2" })];
    const rows = (missed: number) => day([company("a", { nextContact: "2026-12-08", missed }, matches)], null).rows;
    expect(rows(0)).toEqual([{ key: "a", reason: "turn", bucketKeys: ["p2"] }]);
    expect(rows(1)).toEqual([]);
  });

  it("이미 업무 현황에 올려 끝난 정책의 날짜는 미룬 건으로 치지 않아, 고객사 날짜까지 기다린다", () => {
    const stage = { stage: "found", decision: null, followUpAt: new Date("2026-12-08T00:00:00Z") };
    const matches = [match({ stage, inProgress: true }), match({}, { bucketKey: "p2" })];
    expect(day([company("a", { nextContact: "2026-12-08" }, matches)], null).rows).toEqual([]);
  });
});
