/** 정책 단계 읽기(NO.1092). */
import { describe, expect, it, vi } from "vitest";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import { ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideStageRow } from "../policy-deadline/guide-types";
import type { DeadlineBucket } from "../policy-deadline/types";
import { CLOCK, TODAY, customerFacts, isDayOff } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import { type JourneyReadDb, journeyReader } from "./read-journeys";
import { type MoneyReadDb, outcomeRows } from "./read-money";
import { buildDuties } from "./rules";

type Row = Record<string, unknown>;

/** 조건을 실제로 거르고, 고른 칸만 돌려주는 메모리 표. */
function table(rows: Row[]) {
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([column, wanted]) => {
      if (wanted === null) return (row[column] ?? null) === null;
      if (typeof wanted !== "object") return row[column] === wanted;
      const { in: list } = wanted as { in?: unknown[] };
      if (!list) throw new Error(`모르는 조건: ${column}`);
      return list.includes(row[column]);
    });
  return {
    findMany: vi.fn(async ({ where, select }: { where: Row; select: Row }) =>
      rows.filter((row) => matches(row, where)).map((row) => Object.fromEntries(Object.keys(select).map((c) => [c, row[c] ?? null]))),
    ),
  };
}

const KEY = "b:1234567890";
const PHONE = "p:01012345678";
const at = (day: string) => new Date(`${day}T01:00:00.000Z`);

const stage = (over: Partial<GuideStageRow> = {}): GuideStageRow => ({
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "b1",
  title: "청년 창업 자금",
  stage: "found",
  decision: null,
  decisionReason: "",
  decidedAt: null,
  decidedBy: "",
  retriedAt: null,
  followUpAt: null,
  version: 2,
  result: null,
  attempt: 1,
  applyEnd: "2026-12-31",
  firstSeenAt: at("2026-12-01"),
  guidedAt: null,
  appliedAt: null,
  closedAt: null,
  dutySince: null,
  dueAt: null,
  urgentSince: null,
  goneAt: null,
  ...over,
});

const bucket = (over: Partial<DeadlineBucket> = {}): DeadlineBucket => ({
  bucketKey: "b1",
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: "묶음 이름",
  agency: "",
  category: "",
  url: "",
  applyEnd: new Date("2027-01-09T15:00:00.000Z"),
  ...over,
});

function company({ key = KEY, aliases = [] as string[], name = "가나상사", stages = [stage()], buckets = [] as DeadlineBucket[] } = {}): DutyCompany {
  const row = { customerKey: key, aliases, companyName: name, owner: "", region: "", industry: "" };
  const loaded = {
    stages: new Map(stages.map((s) => [s.bucketKey, s])),
    buckets: new Map(buckets.map((b) => [b.bucketKey, b])),
  } as unknown as GuideLoaded;
  return { key, name, keys: ownKeysOf(row), row, loaded, signal: null };
}

const context = (companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

const review = (over: Row = {}): Row => ({ customerKey: KEY, ownerName: "", bucketKey: "b1", attempt: 1, ...over });

const outcomeRow = (over: Row = {}): Row => ({
  id: "o1",
  customerKey: KEY,
  companyName: "가나상사",
  kind: "fund",
  policyName: "청년창업 자금",
  stage: "applied",
  appliedAt: "2026-12-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  needsReview: false,
  version: 1,
  deletedAt: null,
  bucketKey: null,
  bucketAttempt: null,
  updatedAt: at("2026-12-10"),
  ...over,
});

function fake({ reviews = [] as Row[], outcomes = [] as Row[] } = {}) {
  const tables = { consultingPolicyReview: table(reviews), customerOutcome: table(outcomes) };
  return { tables, db: tables as unknown as JourneyReadDb & MoneyReadDb };
}

async function read(data: Parameters<typeof fake>[0] = {}, companies = [company()]) {
  const { db, tables } = fake(data);
  const got = await journeyReader(db, outcomeRows(db))(context(companies));
  return { tables, got, rows: got.get(companies[0]!.key)! };
}

describe("단계 줄", () => {
  it("정책 묶음이 있으면 묶음의 이름과 마감을 쓴다", async () => {
    const [row] = (await read({}, [company({ buckets: [bucket()] })])).rows;
    expect(row).toEqual({
      id: "j1",
      bucketKey: "b1",
      title: "묶음 이름",
      attempt: 1,
      version: 2,
      applyEnd: "2027-01-10",
      gone: false,
      guideDue: null,
      followUpOn: null,
      firstSeenOn: "2026-12-01",
      closedOn: null,
      linkHint: null,
      stage: "found",
      decision: null,
      result: null,
      guidedAt: null,
      decidedAt: null,
      retriedAt: null,
      appliedAt: null,
      reviewed: false,
    });
  });

  it("상시 묶음은 마감이 없고, 묶음이 없으면 저장된 이름과 마감이다", async () => {
    const always = (await read({}, [company({ buckets: [bucket({ applyEnd: null })] })])).rows[0]!;
    const stored = (await read()).rows[0]!;
    expect([always.applyEnd, stored.title, stored.applyEnd]).toEqual([null, "청년 창업 자금", "2026-12-31"]);
  });

  it("단계 칸 · 사라짐 · 날짜를 옮긴다", async () => {
    const times = {
      guidedAt: at("2026-12-02"),
      decidedAt: at("2026-12-03"),
      retriedAt: at("2026-12-04"),
      appliedAt: at("2026-12-05"),
    };
    const saved = stage({
      ...times,
      stage: "closed",
      decision: "go",
      result: "approved",
      followUpAt: new Date("2026-12-06T16:00:00.000Z"),
      firstSeenAt: new Date("2026-11-30T16:00:00.000Z"),
      closedAt: new Date("2026-12-07T16:00:00.000Z"),
      goneAt: at("2026-12-08"),
    });
    expect((await read({}, [company({ stages: [saved] })])).rows[0]).toMatchObject({
      ...times,
      stage: "closed",
      decision: "go",
      result: "approved",
      followUpOn: "2026-12-07",
      firstSeenOn: "2026-12-01",
      closedOn: "2026-12-08",
      gone: true,
    });
  });

  it("안내 기한은 차례가 된 때와 기한이 모두 있을 때만, 시각은 24시간 기한일 때만", async () => {
    const dueAt = new Date("2026-12-22T16:00:00.000Z");
    const dueOf = async (over: Partial<GuideStageRow>) => (await read({}, [company({ stages: [stage(over)] })])).rows[0]!.guideDue;
    expect(await dueOf({ dutySince: at("2026-12-21"), dueAt })).toEqual({ on: "2026-12-23", at: null });
    expect(await dueOf({ dutySince: at("2026-12-21"), dueAt, urgentSince: at("2026-12-22") })).toEqual({
      on: "2026-12-23",
      at: dueAt.toISOString(),
    });
    expect(await dueOf({ dutySince: at("2026-12-21") })).toBeNull();
    expect(await dueOf({ dueAt })).toBeNull();
  });

  it("단계 줄이 없는 고객도 빈 목록을 받는다", async () => {
    expect((await read({}, [company({ stages: [] })])).got).toEqual(new Map([[KEY, []]]));
  });
});

describe("돌아보기", () => {
  it("같은 정책의 같은 회차를 적었을 때만 true", async () => {
    const reviewedBy = async (row: Row) => (await read({ reviews: [row] })).rows[0]!.reviewed;
    expect(await reviewedBy(review())).toBe(true);
    expect(await reviewedBy(review({ attempt: 2 }))).toBe(false);
    expect(await reviewedBy(review({ bucketKey: "b2" }))).toBe(false);
    expect(await reviewedBy(review({ customerKey: "b:2222222222" }))).toBe(false);
  });

  it("별칭 열쇠에 적은 것도 센다. 전화번호 줄은 상호가 같아야 한다", async () => {
    const companies = [company({ aliases: [PHONE] })];
    const reviewedBy = async (ownerName: string) =>
      (await read({ reviews: [review({ customerKey: PHONE, ownerName })] }, companies)).rows[0]!.reviewed;
    expect(await reviewedBy("가나상사")).toBe(true);
    expect(await reviewedBy("다라상회")).toBe(false);
  });

  it("업체가 늘어도 한 번만, 별칭까지 묻는다", async () => {
    const companies = [company({ aliases: [PHONE] }), company({ key: "b:2222222222" })];
    const { tables } = await read({}, companies);
    expect(tables.consultingPolicyReview.findMany).toHaveBeenCalledTimes(1);
    expect(tables.consultingPolicyReview.findMany.mock.calls[0]![0].where).toEqual({
      customerKey: { in: [KEY, PHONE, "b:2222222222"] },
    });
  });
});

describe("잇지 않은 신청 기록", () => {
  const hintOf = async (outcomes: Row[], stages = [stage()]) => (await read({ outcomes }, [company({ stages })])).rows[0]!.linkHint;

  it("띄어쓰기만 다른 같은 이름이면 그 기록이다", async () => {
    expect(await hintOf([outcomeRow()])).toBe("o1");
  });

  it("이름이 다르면 짐작하지 않는다", async () => {
    expect(await hintOf([outcomeRow({ policyName: "청년 창업 자금 2차" })])).toBeNull();
    expect(await hintOf([outcomeRow({ policyName: "" })], [stage({ title: " " })])).toBeNull();
  });

  it("이미 다른 정책에 이은 기록은 고르지 않는다", async () => {
    expect(await hintOf([outcomeRow({ bucketKey: "b2", bucketAttempt: 1 })])).toBeNull();
  });

  it("이번 도전에 이어진 기록이 있으면 더 잇지 않는다", async () => {
    const linked = outcomeRow({ id: "linked", bucketKey: "b1", bucketAttempt: 1 });
    expect(await hintOf([outcomeRow(), linked])).toBeNull();
    expect(await hintOf([outcomeRow(), linked], [stage({ attempt: 2 })])).toBe("o1");
  });

  it("둘 이상이면 가장 최근에 고친 것", async () => {
    const rows = [outcomeRow({ id: "old", updatedAt: at("2026-12-02") }), outcomeRow({ id: "new", updatedAt: at("2026-12-20") })];
    expect(await hintOf(rows)).toBe("new");
    expect(await hintOf([...rows].reverse())).toBe("new");
  });
});

describe("읽기 실패", () => {
  it.each(["consultingPolicyReview", "customerOutcome"] as const)("%s 를 못 읽으면 던진다", async (name) => {
    const { db, tables } = fake();
    tables[name].findMany.mockRejectedValue(new Error("끊김"));
    await expect(journeyReader(db, outcomeRows(db))(context([company()]))).rejects.toThrow("끊김");
  });

  it("고객이 없으면 묻지 않는다", async () => {
    const { db, tables } = fake();
    expect(await journeyReader(db, outcomeRows(db))(context([]))).toEqual(new Map());
    for (const one of Object.values(tables)) expect(one.findMany).not.toHaveBeenCalled();
  });
});

describe("할 일까지", () => {
  it("잇지 않은 기록이 있으면 「기록 잇기」 줄", async () => {
    const { rows } = await read({ outcomes: [outcomeRow()] });
    const { duties } = buildDuties({ customers: [customerFacts({ journeys: rows })], loose: null }, CLOCK);
    expect(duties.filter((d) => d.kind === "link")).toMatchObject([{ ref: { kind: "outcome", id: "o1" }, bucketKey: "b1" }]);
  });
});
