// 「컨설팅 진행 관리」 한 묶음 읽기(NO.1092) — 메모리 가짜 자리로 건 · 기다리는 정책 · 정책 차례를 본다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { isWeekend } from "../policy-deadline/business-days";
import { supportTypeOf } from "../../engine/support-type";
import { EMPTY_GUIDE_STATE, type GuideState } from "../policy-deadline/guide-day";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import type { DeadlineScope } from "../policy-deadline/scope";
import type { DeadlineBucket, ReadMatch, ReadSource, StoredDismissal, StoredProgress } from "../policy-deadline/types";
import type { ProductAbout } from "../policy-journey/product";
import { mergeWork } from "../../ui/policy-work/merge-work";
import type { DutyLine, DutyResult } from "./duty";
import { handleNoFitsGet, type NoFitDeps } from "./no-fits";
import { readWork, type ReviewKey, type WorkDeps, type WorkSource, type WorkStageRow } from "./read";
import { casesOf, type WorkData, type WorkFit } from "./types";

const NOW = new Date("2026-03-02T01:00:00Z"); // KST 3월 2일 오전 10시
const TODAY = "2026-03-02";

type Company = GuideCompanyRow & { readers: string[] };

const NAMES: Record<number, string> = { 1: "가나다식품", 2: "라마바테크" };
const company = (n: number, over: Partial<Company> = {}): Company => ({
  customerKey: `b:${n}`,
  aliases: [],
  companyName: NAMES[n] ?? `업체${n}`,
  owner: "김담당",
  ownerHasAccount: true,
  region: "서울",
  industry: "제조",
  readers: ["u1"],
  ...over,
});
const bucket = (bucketKey: string, over: Partial<DeadlineBucket> = {}): DeadlineBucket => ({
  bucketKey,
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: `정책 ${bucketKey}`,
  agency: "중진공",
  category: "정책자금",
  url: "https://example.com",
  applyEnd: null,
  ...over,
});
const match = (customerKey: string, bucketKey: string, over: Partial<ReadMatch> = {}): ReadMatch => ({
  customerKey,
  bucketKey,
  repAnnouncementId: "a1",
  verdict: "fit",
  fitLabels: [],
  toCheck: [],
  gaps: [],
  tier: "high",
  amountMaxWon: null,
  ...over,
});
/** 아직 조건을 읽는 중인 정책의 판정 줄. */
const unread = (customerKey: string, bucketKey: string): ReadMatch => match(customerKey, bucketKey, { verdict: "unverified", tier: "low" });
const stageRow = (customerKey: string, bucketKey: string, over: Partial<WorkStageRow> = {}): WorkStageRow => ({
  id: `${customerKey}/${bucketKey}`,
  customerKey,
  ownerName: "",
  bucketKey,
  title: `정책 ${bucketKey}`,
  stage: "guided",
  decision: null,
  result: null,
  attempt: 1,
  applyEnd: null,
  decisionReason: "",
  decidedAt: null,
  decidedBy: "",
  retriedAt: null,
  followUpAt: null,
  firstSeenAt: NOW,
  guidedAt: null,
  appliedAt: null,
  closedAt: null,
  dutySince: null,
  dueAt: null,
  urgentSince: null,
  goneAt: null,
  version: 1,
  ...over,
});
const progressRow = (customerKey: string, bucketKey: string): StoredProgress => ({
  customerKey,
  bucketKey,
  trackId: "t1",
  byUserId: null,
  byName: "이담당",
  via: "web",
  createdAt: NOW,
});
const dismissal = (customerKey: string, bucketKey: string): StoredDismissal => ({
  customerKey,
  bucketKey,
  reason: "기타",
  byUserId: null,
  byName: "이담당",
  createdAt: NOW,
});
const dutyLine = (over: Partial<DutyLine> = {}): DutyLine => ({
  id: "d1",
  kind: "guide",
  group: "policy",
  customerKey: "b:1",
  companyName: "가나다식품",
  ownerName: "김담당",
  ownerRole: "consultant",
  bucketKey: "A",
  policyTitle: "정책 A",
  journeyId: null,
  attempt: 1,
  ref: null,
  markKey: "b:1|A",
  reason: "new",
  facts: {},
  dueOn: TODAY,
  dueAt: null,
  movedFrom: null,
  applyEnd: null,
  asks: [],
  doneWhen: "guided",
  contact: null,
  fields: [],
  version: 0,
  ...over,
});
const dutyResult = (over: Partial<DutyResult> = {}): DutyResult => ({
  duties: [],
  doneToday: [],
  failed: [],
  noDuty: [],
  noOwner: [],
  notJudged: [],
  checking: [],
  ...over,
});

interface World {
  companies: Company[];
  buckets: DeadlineBucket[];
  matches: ReadMatch[];
  progress: StoredProgress[];
  dismissals: StoredDismissal[];
  stages: WorkStageRow[];
  states: Map<string, { state: Partial<GuideState>; version: number }>;
  reviews: ReviewKey[];
}

function fake(over: Partial<World> = {}) {
  const w: World = {
    companies: [company(1)],
    buckets: [bucket("A"), bucket("B")],
    matches: [match("b:1", "A"), match("b:1", "B", { tier: "mid" })],
    progress: [],
    dismissals: [],
    stages: [],
    states: new Map(),
    reviews: [],
    ...over,
  };
  const picked = <T extends { customerKey: string }>(rows: T[], keys: string[] | null): T[] => {
    const wanted = keys === null ? null : new Set(keys);
    return rows.filter((r) => wanted === null || wanted.has(r.customerKey));
  };
  const read = {
    companies: async () => [],
    buckets: async () => w.buckets,
    matchCounts: async () => [],
    matches: vi.fn(async (f: { customerKeys: string[] | null }) => picked(w.matches, f.customerKeys)),
    matchKeys: vi.fn(async (f: { customerKeys: string[] | null }) => picked(w.matches, f.customerKeys)),
    progress: async (f: { customerKeys: string[] | null }) => picked(w.progress, f.customerKeys),
    dismissals: async (f: { customerKeys: string[] | null }) => picked(w.dismissals, f.customerKeys),
    lastRun: async () => null,
  } satisfies ReadSource;
  const guide = {
    read,
    companies: vi.fn(async (f: { readerId?: string; customerKeys?: string[] }) =>
      w.companies
        .filter((c) => !f.readerId || c.readers.includes(f.readerId))
        .filter((c) => !f.customerKeys || f.customerKeys.includes(c.customerKey))
        .map(({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry, employees }): GuideCompanyRow => ({ customerKey, aliases, companyName, owner, ownerHasAccount, region, industry, employees })),
    ),
    states: async (companies: readonly Pick<GuideCompanyRow, "customerKey">[]) =>
      companies.map(({ customerKey }) => {
        const saved = w.states.get(customerKey);
        return { customerKey, state: { ...EMPTY_GUIDE_STATE, ...saved?.state }, version: saved?.version ?? 0, staleKeys: [] };
      }),
    stages: async (keys: string[]) => picked(w.stages, keys),
    days: async () => [],
    lastRounds: async () => [],
  } satisfies GuideSource;
  const reviews = vi.fn(async (keys: string[]) => picked(w.reviews, keys));
  const src: WorkSource = { guide, reviews };
  return { src, guide, read, reviews, matches: w.matches };
}

/** 시험 자료의 등급을 판정 결과로 옮긴 것. */
const judge = (matches: readonly ReadMatch[]): NonNullable<WorkDeps["fits"]> => async (keys) => {
  const found = new Map<string, Map<string, WorkFit | "reading">>(keys.map((key) => [key, new Map()]));
  for (const m of matches) {
    found.get(m.customerKey)?.set(m.bucketKey, m.verdict === "unverified" ? "reading" : m.tier === "high" ? "can-apply" : "need-materials");
  }
  return found;
};
const run = (world: Partial<World> = {}, deps: Partial<WorkDeps> = {}, scope: DeadlineScope = { kind: "all" }) => {
  const made = fake(world);
  return readWork(scope, { now: NOW, isDayOff: isWeekend, src: made.src, fits: judge(made.matches), ...deps });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("쉬는 날", () => {
  it("평일인데 쉬는 날만 내일부터 싣는다", async () => {
    const data = await run({}, { isDayOff: (day) => isWeekend(day) || day === TODAY || day === "2026-05-05" });
    expect(data.daysOff).toEqual(["2026-05-05"]);
  });
});

describe("보는 범위", () => {
  const companies = [company(1, { aliases: ["p:01012345678"] }), company(2, { readers: ["u2"] })];

  it("맡은 사람의 고객사만 읽고, 돌아보기는 그 고객의 별칭 열쇠까지 묻는다", async () => {
    const world = fake({ companies });
    const data = await readWork({ kind: "reader", readerId: "u1" }, { now: NOW, isDayOff: isWeekend, src: world.src });

    expect(world.guide.companies).toHaveBeenCalledWith({ readerId: "u1" });
    expect(world.reviews).toHaveBeenCalledWith(["b:1", "p:01012345678"]);
    expect(data.companies.map((c) => c.customerKey)).toEqual(["b:1"]);
    expect(data).toMatchObject({ readAt: NOW.toISOString(), today: TODAY });
  });

  it("열쇠 목록이 비면 고객사를 묻지 않고 빈 결과를 낸다", async () => {
    const world = fake({ companies });
    const data = await readWork({ kind: "keys", customerKeys: [] }, { now: NOW, isDayOff: isWeekend, src: world.src });

    expect(world.guide.companies).not.toHaveBeenCalled();
    expect(data).toMatchObject({ companies: [], policies: [], cases: [], waiting: {}, reading: [], duties: null, failed: [] });
  });

  it("돌아보기 자리가 없는 앱도 읽는다", async () => {
    const data = await readWork({ kind: "all" }, { now: NOW, isDayOff: isWeekend, src: { guide: fake().guide } });
    expect(data.companies.map((c) => c.customerKey)).toEqual(["b:1"]);
  });
});

describe("손대지 않은 정책과 읽는 중인 정책", () => {
  it("판정 결과를 넘기지 않으면 등급이 높아도 신청 가능이라 하지 않고 모두 읽는 중으로 둔다", async () => {
    const data = await run({}, { fits: undefined });

    expect(data.waiting).toEqual({});
    expect(data.reading.map((p) => p.bucketKey)).toEqual(["A", "B"]);
  });

  it("신청할 수 있는 정책과 자료를 받을 정책을 나누고, 읽는 중인 정책은 따로 둔다", async () => {
    const data = await run({
      buckets: [bucket("A"), bucket("B"), bucket("C"), bucket("D")],
      matches: [match("b:1", "A"), match("b:1", "B", { tier: "mid" }), unread("b:1", "C"), match("b:1", "D", { tier: "low" })],
    });

    expect(data.policies.map((p) => p.bucketKey)).toEqual(["A", "B", "D"]);
    expect(data.waiting).toEqual({ "b:1": { ready: [0], materials: [1, 2] } });
    expect(data.reading).toEqual([{ bucketKey: "C", title: "정책 C" }]);
    expect(data.cases).toEqual([]);
  });

  it("판정 결과를 넘기면 그 값을 쓰고, 안 맞는 정책은 건으로 만들지 않는다", async () => {
    const data = await run({}, { fits: async () => new Map([["b:1", new Map([["B", "reading" as const]])]]) });

    expect(data.cases).toEqual([]);
    expect(data.waiting).toEqual({});
    expect(data.policies).toEqual([]);
    expect(data.reading).toEqual([{ bucketKey: "B", title: "정책 B" }]);
  });

  it("판정 결과에 없는 고객은 등급이 높아도 신청 가능이라 하지 않고 모두 읽는 중으로 둔다", async () => {
    const data = await run({}, { fits: async () => new Map() });

    expect(data.waiting).toEqual({});
    expect(data.reading.map((p) => p.bucketKey)).toEqual(["A", "B"]);
  });

  it("판정 결과는 고객 여럿을 한 번에 읽고, 다른 열쇠로 적힌 고객도 찾는다", async () => {
    const asked: string[][] = [];
    const data = await run(
      { companies: [company(1, { aliases: ["m:1"] }), company(2)], matches: [match("b:1", "A"), match("b:2", "A")] },
      {
        fits: async (keys) => {
          asked.push([...keys].sort());
          return new Map<string, ReadonlyMap<string, WorkFit | "reading">>([
            ["m:1", new Map([["A", "can-apply"]])],
            ["b:2", new Map([["A", "need-materials"]])],
          ]);
        },
      },
    );

    expect(asked).toEqual([["b:1", "b:2", "m:1"]]);
    expect(data.waiting).toEqual({ "b:1": { ready: [0], materials: [] }, "b:2": { ready: [], materials: [0] } });
  });

  it("전화번호로만 적힌 판정은 쓰지 않는다 — 두 업체가 같은 번호를 쓸 수 있다", async () => {
    const asked: string[][] = [];
    const data = await run(
      { companies: [company(1, { aliases: ["p:01012345678"] })], matches: [match("b:1", "A")] },
      {
        fits: async (keys) => {
          asked.push([...keys]);
          return new Map([["p:01012345678", new Map([["A", "can-apply" as const]])]]);
        },
      },
    );

    expect(asked).toEqual([["b:1"]]);
    expect(data.waiting).toEqual({});
    expect(data.reading.map((p) => p.bucketKey)).toEqual(["A"]);
  });

  it("판정 결과를 못 읽으면 맞는 정책이 없는 것처럼 보이지 않고 실패한다", async () => {
    const broken = async () => {
      throw new Error("판정 표 읽기 실패");
    };
    await expect(run({}, { fits: broken })).rejects.toThrow("판정 표 읽기 실패");
  });

  describe("정책자금 · 보증 상품", () => {
    const product = (key: string, over: Partial<ProductAbout> = {}): [string, ProductAbout] => [
      `canon:${key}`,
      { bucketKey: `canon:${key}`, title: `상품 ${key}`, agency: "신용보증기금", category: "정책자금", kind: "guarantee", applyEnd: null, retired: false, ...over },
    ];
    const withProducts = async (fits: [string, WorkFit | "reading"][], world: Partial<World> = {}, sold = [product("x"), product("y"), product("z"), product("old", { retired: true })]) => {
      const asked: string[][] = [];
      const { src } = fake({ matches: [], ...world });
      const products = async (keys: string[]) => {
        asked.push(keys);
        return new Map(sold);
      };
      const data = await readWork({ kind: "all" }, { now: NOW, isDayOff: isWeekend, src: { ...src, products }, fits: async () => new Map([["b:1", new Map(fits)]]) });
      return { data, asked };
    };

    it("확인이 끝나 맞는 상품은 공고 목록에 없어도 상시 접수로 낸다. 확인하는 중인 상품과 내려간 상품은 내지 않는다", async () => {
      const { data, asked } = await withProducts([["canon:x", "can-apply"], ["canon:y", "need-materials"], ["canon:z", "reading"], ["canon:old", "can-apply"]]);

      expect(asked).toEqual([["canon:x", "canon:y", "canon:z", "canon:old"]]);
      expect(data.policies.map((p) => p.bucketKey)).toEqual(["canon:x", "canon:y"]);
      expect(data.policies[0]).toEqual({
        bucketKey: "canon:x", title: "상품 x", agency: "신용보증기금", category: "정책자금", supportType: null,
        applyEnd: null, summary: null, amountText: null, url: null, gone: false,
      });
      expect(data.waiting).toEqual({ "b:1": { ready: [0], materials: [1] } });
      expect(data.reading).toEqual([]);
      expect(data.cases).toEqual([]);
    });

    it("진행하던 상품은 판정 그대로 적고 한 번만 낸다. 내려간 상품은 이름만 남긴다", async () => {
      const { data } = await withProducts([["canon:x", "can-apply"], ["canon:y", "reading"]], {
        stages: [stageRow("b:1", "canon:x"), stageRow("b:1", "canon:y"), stageRow("b:1", "canon:z"), stageRow("b:1", "canon:old", { title: "옛 상품" })],
      });

      expect(casesOf(data).map((c) => [c.bucketKey, c.fit])).toEqual([["canon:x", "can-apply"], ["canon:y", "reading"], ["canon:z", "not-fit"], ["canon:old", "not-fit"]]);
      expect(data.policies.map((p) => [p.bucketKey, p.title, p.gone])).toEqual([
        ["canon:old", "옛 상품", true], ["canon:x", "상품 x", false], ["canon:y", "상품 y", false], ["canon:z", "상품 z", false],
      ]);
      expect(data.waiting).toEqual({});
    });

    it("상품 표를 넘기지 않은 앱은 이름을 모르는 상품을 새로 내지 않는다", async () => {
      const data = await run({ matches: [] }, { fits: async () => new Map([["b:1", new Map([["canon:x", "can-apply" as const]])]]) });
      expect([data.policies, data.waiting]).toEqual([[], {}]);
    });
  });

  it("읽는 중인 정책은 여러 고객에게 걸려도 한 번만 적는다", async () => {
    const data = await run({
      companies: [company(1), company(2)],
      matches: [unread("b:1", "A"), unread("b:2", "A")],
    });
    expect(data.reading).toEqual([{ bucketKey: "A", title: "정책 A" }]);
    expect(casesOf(data)).toEqual([]);
  });

  it("단계 줄이 있으면 읽는 중이어도 건으로 남고 읽는 중으로 둔다", async () => {
    const data = await run({ matches: [unread("b:1", "A")], stages: [stageRow("b:1", "A")] });

    expect(data.cases).toMatchObject([{ id: "b:1|A", fit: "reading" }]);
    expect(data.reading).toEqual([]);
  });

  it("안 맞는다고 바뀌어도 진행하던 건은 남는다", async () => {
    const data = await run({ matches: [match("b:1", "A")], stages: [stageRow("b:1", "A")] }, { fits: async () => new Map([["b:1", new Map()]]) });
    expect(data.cases).toMatchObject([{ id: "b:1|A", fit: "not-fit" }]);
  });

  describe("새벽 맞춤이 만들었고 아무도 손대지 않은 「찾음」 줄", () => {
    const found = (bucketKey: string, over: Partial<WorkStageRow> = {}) => stageRow("b:1", bucketKey, { stage: "found", ...over });
    const noneFit = { fits: async () => new Map([["b:1", new Map()]]) };

    it("읽는 중이면 건이 아니라 읽는 중으로 둔다", async () => {
      const data = await run({ matches: [unread("b:1", "A")], stages: [found("A")] });
      expect(data.cases).toEqual([]);
      expect(data.reading).toEqual([{ bucketKey: "A", title: "정책 A" }]);
    });

    it("안 맞으면 건으로 만들지 않는다", async () => {
      const data = await run({ matches: [match("b:1", "A")], stages: [found("A")] }, noneFit);
      expect(data.cases).toEqual([]);
    });

    it("맞는 정책 목록에서 빠졌으면 건으로 만들지 않는다", async () => {
      const data = await run({ matches: [], stages: [found("A", { goneAt: NOW })] });
      expect(data.cases).toEqual([]);
      expect(data.policies).toEqual([]);
    });

    it("다른 화면에서 안 보기로 한 정책이면 건으로 만들지 않는다", async () => {
      const data = await run({ matches: [match("b:1", "A")], stages: [found("A")], dismissals: [dismissal("b:1", "A")] });
      expect(casesOf(data)).toEqual([]);
    });

    it("신청할 수 있으면 줄이 없을 때와 같은 단계로, 저장에 쓸 줄 번호와 판 번호를 가진 건으로 둔다", async () => {
      const data = await run({ matches: [match("b:1", "A")], stages: [found("A")] });
      expect(data.cases).toMatchObject([{ id: "b:1|A", fit: "can-apply", stage: 1, place: "found", since: null, journeyId: "b:1/A", version: 1 }]);
    });

    it.each([
      ["되돌려서 찾음이 된 줄", { version: 3 }],
      ["다시 볼 날을 잡은 줄", { followUpAt: NOW }],
      ["안내할 차례가 된 줄", { dutySince: NOW }],
      ["다시 도전하는 줄", { attempt: 2, retriedAt: NOW }],
    ])("%s은 안 맞거나 목록에서 빠져도 남긴다", async (_name, over) => {
      const judged = await run({ matches: [match("b:1", "A")], stages: [found("A", over)] }, noneFit);
      expect(judged.cases).toMatchObject([{ id: "b:1|A", fit: "not-fit" }]);
      const gone = await run({ matches: [], stages: [found("A", over)] });
      expect(gone.cases).toMatchObject([{ id: "b:1|A" }]);
    });
  });

  it("기다리는 정책을 펼치면 모두 찾음 건이 된다", async () => {
    const data = await run();
    expect(casesOf(data)).toMatchObject([
      { id: "b:1|A", fit: "can-apply", stage: 1, place: "found", journeyId: null, attempt: 1, version: 0 },
      { id: "b:1|B", fit: "need-materials", stage: 1, place: "found" },
    ]);
  });
});

describe("정책 목록", () => {
  it("한 번씩만 담고, 신청 마감이 빠른 것부터 · 마감 없는 것은 뒤 · 같은 날은 열쇠 순이다", async () => {
    const buckets = [
      bucket("E"),
      bucket("D", { applyEnd: new Date("2026-03-05T15:00:00Z") }),
      bucket("B", { applyEnd: new Date("2026-03-10T14:59:59Z") }),
      bucket("A"),
      bucket("C", { applyEnd: new Date("2026-03-05T15:30:00Z") }),
    ];
    const companies = [company(1), company(2)];
    const data = await run({ companies, buckets, matches: companies.flatMap((c) => buckets.map((b) => match(c.customerKey, b.bucketKey))) });

    expect(data.policies.map((p) => [p.bucketKey, p.applyEnd])).toEqual([
      ["C", "2026-03-06"],
      ["D", "2026-03-06"],
      ["B", "2026-03-10"],
      ["A", null],
      ["E", null],
    ]);
    expect(data.waiting["b:1"].ready).toEqual([0, 1, 2, 3, 4]);
    expect(data.waiting["b:2"]).toEqual(data.waiting["b:1"]);
  });

  it("지원 형태를 붙이고, 빈 글자는 없음으로 낸다", async () => {
    const data = await run({
      buckets: [
        bucket("A", { category: "무상지원금", supportType: "cashFree", summary: "장비 지원", amountText: "1억 원" }),
        bucket("B", { agency: "", url: "", summary: "", amountText: "" }),
      ],
    });

    expect(data.policies).toEqual([
      {
        bucketKey: "A",
        title: "정책 A",
        agency: "중진공",
        category: "무상지원금",
        supportType: supportTypeOf("무상지원금", "cashFree"),
        applyEnd: null,
        summary: "장비 지원",
        amountText: "1억 원",
        url: "https://example.com",
        gone: false,
      },
      {
        bucketKey: "B",
        title: "정책 B",
        agency: null,
        category: "정책자금",
        supportType: null,
        applyEnd: null,
        summary: null,
        amountText: null,
        url: null,
        gone: false,
      },
    ]);
  });

  it("접수 중인 목록에서 빠진 정책은 단계 줄의 이름만 남긴다", async () => {
    const data = await run({ matches: [], stages: [stageRow("b:1", "Z", { title: "지난 정책" })] });

    expect(data.policies).toEqual([
      {
        bucketKey: "Z",
        title: "지난 정책",
        agency: null,
        category: "",
        supportType: null,
        applyEnd: null,
        summary: null,
        amountText: null,
        url: null,
        gone: true,
      },
    ]);
    expect(data.cases).toMatchObject([{ id: "b:1|Z", fit: "not-fit", elsewhere: false }]);
  });

  it("접수 중인데 이 고객 판정에서만 빠진 건은 정책 정보를 그대로 쓴다", async () => {
    const data = await run({ matches: [], stages: [stageRow("b:1", "A")] });

    expect(data.policies).toMatchObject([{ bucketKey: "A", agency: "중진공", gone: false }]);
    expect(data.cases).toMatchObject([{ id: "b:1|A" }]);
  });

  it("줄이 많아도 자르지 않는다", async () => {
    const buckets = Array.from({ length: 600 }, (_, i) => bucket(`K${String(i).padStart(3, "0")}`));
    const data = await run({ buckets, matches: buckets.map((b) => match("b:1", b.bucketKey)) });

    expect(data.policies).toHaveLength(600);
    expect(data.waiting["b:1"].ready).toHaveLength(600);
  });
});

describe("건", () => {
  it("해당 없음으로 뺀 정책은 빼고, 단계 줄이 있으면 남긴다", async () => {
    const data = await run({
      dismissals: [dismissal("b:1", "A"), dismissal("b:1", "B")],
      progress: [progressRow("b:1", "A")],
      stages: [stageRow("b:1", "B")],
    });

    expect(data.cases.map((c) => c.id)).toEqual(["b:1|B"]);
    expect(data.waiting).toEqual({});
    expect(data.policies.map((p) => p.bucketKey)).toEqual(["B"]);
  });

  it("담당자가 다시 도전하기로 한 건만 까닭과 담당자를 낸다. 고객이 뒤에 답하면 고객 답이 된다", async () => {
    const retriedAt = new Date("2026-03-05T01:00:00Z");
    const go = { decision: "go" as const, decidedAt: retriedAt, decisionReason: "보완해서 다시 냅니다", decidedBy: "담당 하나", retriedAt, attempt: 2 };
    const data = await run({
      stages: [
        stageRow("b:1", "A", { ...go, id: "j1" }),
        stageRow("b:1", "B", { ...go, id: "j2", decidedAt: new Date("2026-03-06T01:00:00Z") }),
      ],
    });

    expect(data.cases.map((c) => [c.bucketKey, c.retry])).toEqual([
      ["A", { why: "보완해서 다시 냅니다", by: "담당 하나" }],
      ["B", null],
    ]);
  });

  it("단계 줄의 값으로 화면 단계를 정한다", async () => {
    const data = await run({
      stages: [stageRow("b:1", "A", { id: "j1", version: 3, followUpAt: new Date("2026-03-09T16:00:00Z") })],
      progress: [progressRow("b:1", "A")],
    });

    expect(data.cases).toEqual([
      {
        id: "b:1|A",
        customerKey: "b:1",
        bucketKey: "A",
        journeyId: "j1",
        attempt: 1,
        fit: "can-apply",
        elsewhere: false,
        retry: null,
        stuck: false,
        followUpOn: "2026-03-10",
        version: 3,
        stage: 3,
        place: "guided",
        finished: false,
        result: null,
        since: null,
        blanks: [2],
        stoppedAt: null,
      },
    ]);
    expect(data.waiting).toEqual({ "b:1": { ready: [], materials: [1] } });
  });

  it("단계 줄이 결과와 도전 번호를 주면 그대로 쓴다", async () => {
    const data = await run({ stages: [stageRow("b:1", "A", { stage: "closed", result: "rejected", attempt: 2 })] });
    expect(data.cases).toMatchObject([{ attempt: 2, stage: 6, place: "lost", finished: false }]);
  });

  it("단계 줄 없이 다른 화면에서 진행 중인 정책은 따로 표시한다", async () => {
    const data = await run({ progress: [progressRow("b:1", "B")] });

    expect(data.cases).toMatchObject([
      { id: "b:1|B", elsewhere: true, journeyId: null, attempt: 1, version: 0, stage: 1, place: "found", followUpOn: null },
    ]);
    expect(data.waiting).toEqual({ "b:1": { ready: [0], materials: [] } });
  });

  it("AI 판정이 없거나 안 맞는다고 나와도 다른 화면에서 진행하던 건은 남는다", async () => {
    const matches = [unread("b:1", "A")];
    const progress = [progressRow("b:1", "A")];
    const reading = await run({ matches, progress });
    const notFit = await run({ matches, progress }, { fits: async () => new Map([["b:1", new Map()]]) });

    expect(reading.cases).toMatchObject([{ id: "b:1|A", fit: "reading", elsewhere: true }]);
    expect(reading.reading).toEqual([]);
    expect(notFit.cases).toMatchObject([{ id: "b:1|A", fit: "not-fit", elsewhere: true }]);
  });

  describe("돌아보기", () => {
    const companies = [company(1, { aliases: ["p:01012345678"] })];
    const stages = [stageRow("b:1", "A", { stage: "closed", result: "rejected", attempt: 2 })];
    const review = (over: Partial<ReviewKey> = {}): ReviewKey => ({ customerKey: "b:1", ownerName: "", bucketKey: "A", attempt: 2, ...over });
    const finished = async (row: ReviewKey) => (await run({ companies, stages, reviews: [row] })).cases[0].finished;

    it("같은 고객 · 정책 · 도전 번호의 것이면 끝난 건이다", async () => {
      expect(await finished(review())).toBe(true);
      expect(await finished(review({ customerKey: "p:01012345678", ownerName: "가나다식품" }))).toBe(true);
    });

    it("도전 번호 · 정책 · 상호 · 고객 가운데 하나라도 다르면 아니다", async () => {
      expect(await finished(review({ attempt: 1 }))).toBe(false);
      expect(await finished(review({ bucketKey: "B" }))).toBe(false);
      expect(await finished(review({ customerKey: "p:01012345678", ownerName: "라마바테크" }))).toBe(false);
      expect(await finished(review({ customerKey: "b:2" }))).toBe(false);
    });
  });
});

describe("할 일", () => {
  it("할 일이 걸린 정책은 단계 줄이 없어도 건으로 만들고, 규칙에는 읽은 자료를 넘긴다", async () => {
    const result = dutyResult({ duties: [dutyLine()] });
    const duties = vi.fn<NonNullable<WorkDeps["duties"]>>(async () => result);
    const data = await run({}, { duties });

    expect(data.duties).toEqual(result);
    expect(data.cases).toMatchObject([{ id: "b:1|A", journeyId: null, elsewhere: false, stage: 1 }]);
    expect(data.waiting).toEqual({ "b:1": { ready: [], materials: [1] } });
    const [input] = duties.mock.calls[0];
    expect(input.today).toBe(TODAY);
    expect(input.companies.map((c) => c.customerKey)).toEqual(["b:1"]);
    expect(input.loaded[0].company.matches).toHaveLength(2);
  });

  it("AI가 읽는 중인 정책이라도 할 일이 걸리면 건으로 만든다", async () => {
    const data = await run({ matches: [unread("b:1", "A")] }, { duties: async () => dutyResult({ duties: [dutyLine()] }) });
    expect(data.cases).toMatchObject([{ id: "b:1|A", fit: "reading", journeyId: null }]);
  });

  it("아무도 손대지 않은 「찾음」 줄이 목록에서 빠졌어도 할 일이 걸리면 남긴다", async () => {
    const stages = [stageRow("b:1", "A", { stage: "found", goneAt: NOW })];
    const data = await run({ matches: [], stages }, { duties: async () => dutyResult({ duties: [dutyLine()] }) });
    expect(data.cases).toMatchObject([{ id: "b:1|A", journeyId: "b:1/A", version: 1 }]);
  });

  it("「막혔어요」로 멈춘 할 일이 걸린 건만 멈춘 건으로 낸다", async () => {
    const blocked = { reason: "ask_lead" as const, memo: "" };
    const duties = [
      dutyLine({ reason: "stuck" }),
      dutyLine({ id: "d2", bucketKey: "Z", policyTitle: "지난 정책" }),
      dutyLine({ id: "d3", kind: "received", bucketKey: "Y", policyTitle: "입금 기다림", blocked }),
    ];
    const data = await run({}, { duties: async () => dutyResult({ duties }) });
    expect(Object.fromEntries(data.cases.map((c) => [c.bucketKey, c.stuck]))).toEqual({ A: true, Y: true, Z: false });
  });

  it("판정 줄도 단계 줄도 없는 정책에 할 일이 걸리면 건을 한 번만 만든다", async () => {
    const duties = [dutyLine({ bucketKey: "Z", policyTitle: "지난 정책" }), dutyLine({ id: "d2", bucketKey: "Z", policyTitle: "지난 정책" })];
    const data = await run({ matches: [] }, { duties: async () => dutyResult({ duties }) });

    expect(data.cases).toMatchObject([{ id: "b:1|Z", fit: "not-fit", journeyId: null, elsewhere: false, stage: 1 }]);
    expect(data.policies).toMatchObject([{ bucketKey: "Z", title: "지난 정책", gone: true }]);
  });

  it("규칙을 넘기지 않으면 할 일은 없음이다", async () => {
    expect((await run()).duties).toBeNull();
  });

  it("어느 고객의 통화인지 모르는 줄은 고객이나 건을 만들지 않고 할 일에 남는다", async () => {
    const unknownCall = dutyLine({
      id: "d2",
      kind: "writeCall",
      group: "fill",
      customerKey: "",
      companyName: "",
      ownerName: null,
      bucketKey: null,
      policyTitle: null,
    });
    const data = await run({}, { duties: async () => dutyResult({ duties: [unknownCall] }) });
    const plain = await run();

    expect(data.duties?.duties).toEqual([unknownCall]);
    expect(data.companies).toEqual(plain.companies);
    expect(data.cases).toEqual([]);
    expect(data.waiting).toEqual(plain.waiting);
  });

  it("할 일에서 못 읽은 고객은 읽지 못한 목록으로도 알린다", async () => {
    const failed = [{ customerKey: "b:1", companyName: "가나다식품", part: "calls" }];
    const data = await run({}, { duties: async () => dutyResult({ failed }) });
    expect(data.failed).toEqual(failed);
  });

  it("할 일을 읽다 실패해도 나머지는 내고, 기록에는 오류 이름만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const data = await run({}, { duties: async () => Promise.reject(new TypeError("가나다식품 010-1234-5678")) });

    expect(data.duties).toBeNull();
    expect(data.failed).toEqual([]);
    expect(data.waiting["b:1"]).toEqual({ ready: [0], materials: [1] });
    expect(log.mock.calls).toEqual([["[policy-work] 할 일 읽기 실패", "TypeError"]]);
  });
});

describe("고객사", () => {
  it.each([
    ["할 일 규칙이 본 날이 늦으면 그날이고 통화라고 하지 않는다", "2026-02-20", "2026-02-27", "2026-02-27", false],
    ["적은 날이 늦으면 그대로 통화다", "2026-02-27", "2026-02-20", "2026-02-27", true],
    ["같은 날이면 통화다", "2026-02-27", "2026-02-27", "2026-02-27", true],
    ["적은 날이 없으면 규칙이 본 날이다", null, "2026-02-20", "2026-02-20", false],
    ["규칙이 본 날이 없으면 적은 날이다", "2026-02-20", null, "2026-02-20", true],
  ])("마지막 연락: %s", async (_, lastContact, seen, on, called) => {
    const lastContacts: Record<string, string> = seen ? { "b:1": seen } : {};
    const data = await run(
      { companies: [company(1)], states: new Map([["b:1", { state: { lastContact }, version: 1 }]]) },
      { duties: async () => ({ ...dutyResult(), lastContacts }) },
    );
    expect(data.companies[0]).toMatchObject({ lastContactOn: on, lastContactCalled: called });
    expect(data.duties).toEqual(dutyResult());
  });

  describe("AI 가 맞는 정책을 확인하는 중인가", () => {
    const checkingOf = async (fits: WorkDeps["fits"], over: Partial<WorkDeps> = {}, world: Partial<World> = {}) =>
      (await run(world, { fits, ...over })).companies.map((c) => c.checking);

    it.each([
      ["판정 없음", undefined, true],
      ["판정표에 그 고객이 없음", async () => new Map(), true],
      ["확인하는 중", async () => new Map([["b:1", new Map([["A", "reading" as const]])]]), true],
      ["판정 끝 · 0건", async () => new Map([["b:1", new Map()]]), false],
      ["판정 끝 · 1건 이상", async () => new Map([["b:1", new Map([["A", "can-apply" as const]])]]), false],
    ] as [string, WorkDeps["fits"], boolean][])("%s", async (_, fits, want) => {
      expect(await checkingOf(fits)).toEqual([want]);
    });

    it("걸린 정책이 하나도 없어도 판정 전이면 확인하는 중이고, 판정이 끝났으면 아니다", async () => {
      expect(await checkingOf(async () => new Map(), {}, { matches: [] })).toEqual([true]);
      expect(await checkingOf(async () => new Map([["b:1", new Map()]]), {}, { matches: [] })).toEqual([false]);
    });

    it("이미 안내했거나 끝난 건, 목록에서 빠진 정책을 다시 확인하는 것은 확인하는 중으로 세지 않는다", async () => {
      const reading = async () => new Map([["b:1", new Map([["B", "reading" as const]])]]);
      const rows = [stageRow("b:1", "B", { stage: "guided" }), stageRow("b:1", "B", { stage: "closed", result: "approved" }), stageRow("b:1", "B", { stage: "found", followUpAt: NOW, goneAt: NOW })];
      for (const row of rows) expect(await checkingOf(reading, {}, { matches: [], stages: [row] })).toEqual([false]);
    });

    it("다시 볼 날을 정한 정책은 목록에 남아 있거나 돌아왔으면 확인하는 중으로 센다", async () => {
      const reading = async () => new Map([["b:1", new Map([["A", "reading" as const]])]]);
      const row = stageRow("b:1", "A", { stage: "found", followUpAt: NOW });
      expect(await checkingOf(reading, {}, { matches: [], stages: [row] })).toEqual([true]);
      expect(await checkingOf(reading, {}, { matches: [match("b:1", "A")], stages: [{ ...row, goneAt: NOW }] })).toEqual([true]);
    });

    it("할 일 규칙이 안내를 숨겼으면 확인하는 중이다", async () => {
      const none = async () => new Map([["b:1", new Map<string, WorkFit>()]]);
      expect(await checkingOf(none, { duties: async () => ({ ...dutyResult({ checking: [{ customerKey: "b:1", ownerName: "김담당" }] }), lastContacts: {} }) })).toEqual([true]);
    });

    it("읽은 판정을 할 일 규칙에도 넘겨 두 번 읽지 않는다", async () => {
      const fits = new Map([["b:1", new Map([["A", "can-apply" as const]])]]);
      const rules = vi.fn(async () => ({ ...dutyResult(), lastContacts: {} }));
      await run({}, { fits: async () => fits, duties: rules });
      expect(rules).toHaveBeenCalledWith(expect.objectContaining({ fits }));
      // 판정을 넘기지 않은 앱에서도 할 일 규칙이 따로 읽어 화면과 다른 말을 하지 않는다.
      await run({}, { fits: undefined, duties: rules });
      expect(rules).toHaveBeenLastCalledWith(expect.objectContaining({ fits: new Map() }));
    });
  });

  it("전화 · 연락일 · 판 번호를 담고, 빈 값은 없음으로 낸다", async () => {
    const data = await run({
      companies: [company(1, { aliases: ["p:01012345678"], employees: 0 }), company(2, { owner: "", region: "", industry: "" })],
      states: new Map([["b:1", { state: { lastContact: "2026-02-27", nextContact: "2026-03-09" }, version: 4 }]]),
    });

    expect(data.companies).toEqual([
      {
        customerKey: "b:1",
        aliases: ["p:01012345678"],
        companyName: "가나다식품",
        owner: "김담당",
        region: "서울",
        industry: "제조",
        employees: 0,
        phone: "01012345678",
        lastContactOn: "2026-02-27",
        lastContactCalled: true,
        nextContactOn: "2026-03-09",
        checking: false,
        version: 4,
      },
      {
        customerKey: "b:2",
        aliases: [],
        companyName: "라마바테크",
        owner: "",
        region: null,
        industry: null,
        employees: null,
        phone: null,
        lastContactOn: null,
        lastContactCalled: false,
        nextContactOn: null,
        checking: false,
        version: 0,
      },
    ]);
  });

  it("1,001곳이면 1,001곳을 모두 낸다", async () => {
    const companies = Array.from({ length: 1001 }, (_, i) => company(i + 1));
    const data = await run({ companies, matches: companies.map((c) => match(c.customerKey, "A")) });

    expect(data.companies).toHaveLength(1001);
    expect(Object.keys(data.waiting)).toHaveLength(1001);
  });

  it("고객사를 못 읽으면 빈 목록이 아니라 오류다", async () => {
    const world = fake();
    world.guide.companies.mockRejectedValueOnce(new Error("끊김"));
    await expect(readWork({ kind: "all" }, { now: NOW, isDayOff: isWeekend, src: world.src })).rejects.toThrow("끊김");
  });

  it("판정을 못 읽어도 빈 목록이 아니라 오류다", async () => {
    const world = fake();
    world.read.matchKeys.mockRejectedValueOnce(new Error("끊김"));
    await expect(readWork({ kind: "all" }, { now: NOW, isDayOff: isWeekend, src: world.src })).rejects.toThrow("끊김");
  });
});

describe("안 맞는 정책과 고객사", () => {
  /** b:1 은 A 만 맞고, b:2 는 B 만 맞고, b:3 은 아직 판정 전이다. */
  const fits: NonNullable<WorkDeps["fits"]> = async () =>
    new Map<string, ReadonlyMap<string, WorkFit | "reading">>([
      ["b:1", new Map([["A", "can-apply"]])],
      ["b:2", new Map([["B", "need-materials"]])],
    ]);
  const world: Partial<World> = {
    companies: [company(1), company(2, { owner: "이담당", readers: ["u2"] }), company(3)],
    buckets: [bucket("A"), bucket("B"), bucket("C")],
    matches: ["b:1", "b:2", "b:3"].flatMap((key) => ["A", "B", "C"].map((policy) => match(key, policy))),
  };
  const open = (query: string, scope: DeadlineScope = { kind: "all" }, over: Partial<World> = {}, deps: Partial<NoFitDeps> = {}) => {
    const made = fake({ ...world, ...over });
    const whys = vi.fn<NoFitDeps["whys"]>(async (keys, buckets) =>
      new Map(keys.map((key) => [key, buckets.filter((policy) => policy !== "C").map((bucketKey) => ({ bucketKey, why: `${key} ${bucketKey} 까닭` }))])),
    );
    return { whys, res: handleNoFitsGet(new URLSearchParams(query), () => scope, { src: made.src, fits, whys, ...deps }) };
  };

  it("고객사마다, 화면에 나오는 정책은 담당마다 센다. 판정 전인 고객은 세지 않는다", async () => {
    const data = await run(world, { fits });

    expect(data.policies.map((p) => p.bucketKey)).toEqual(["A", "B"]);
    expect(data.noFits).toEqual({ companies: { "b:1": 2, "b:2": 2 }, policies: { A: { 이담당: 1 }, B: { 김담당: 1 } } });
  });

  it("담당자가 목록에서 뺀 정책은 세지 않고, 진행하던 건은 센다", async () => {
    const dismissals = [dismissal("b:1", "B"), dismissal("b:1", "C")];
    const data = await run({ ...world, dismissals, stages: [stageRow("b:1", "C")] }, { fits });

    expect(data.noFits.companies["b:1"]).toBe(1);
  });

  it("판정을 넘기지 않으면 안 맞는 정책이 없다고도 있다고도 하지 않는다", async () => {
    expect((await run(world, { fits: undefined })).noFits).toEqual({ companies: {}, policies: {} });
  });

  it("같은 전화번호가 다른 고객사의 다른 열쇠로 적혀 있어도 그 고객사의 줄만 낸다", async () => {
    const phone = "p:01012345678";
    const companies = [company(1, { customerKey: phone, aliases: [] }), company(2, { aliases: [phone] })];
    const matches = [phone, "b:2"].flatMap((key) => ["A", "B", "C"].map((policy) => match(key, policy)));
    const judged: NoFitDeps["fits"] = async () =>
      new Map<string, ReadonlyMap<string, WorkFit | "reading">>([
        [phone, new Map([["A", "can-apply"], ["B", "can-apply"]])],
        ["b:2", new Map([["A", "can-apply"]])],
      ]);
    const { res, whys } = open(`customer=${phone}`, undefined, { companies, matches }, { fits: judged });

    expect((await res).body).toMatchObject({ success: true, data: [{ customerKey: phone, bucketKey: "C" }] });
    expect(whys).toHaveBeenCalledWith([phone], ["C"]);
  });

  it("옛 링크의 다른 열쇠는 한 고객사만 가리킬 때만 연다", async () => {
    const phone = "p:01012345678";
    const one = open(`customer=${phone}`, undefined, { companies: [company(1), company(2, { aliases: [phone] })] });
    expect((await one.res).body).toMatchObject({ data: [{ customerKey: "b:2" }, { customerKey: "b:2" }] });

    const two = open(`customer=${phone}`, undefined, { companies: [company(1, { aliases: [phone] }), company(2, { aliases: [phone] })] });
    expect((await two.res).status).toBe(404);
  });

  it("고객사를 펼치면 센 정책의 이름과 까닭을 내고, 까닭을 못 찾은 줄도 빼지 않는다", async () => {
    const { res, whys } = open("customer=b:1");

    expect((await res).body).toEqual({
      success: true,
      data: [
        { customerKey: "b:1", companyName: "가나다식품", owner: "김담당", bucketKey: "B", title: "정책 B", why: "b:1 B 까닭" },
        { customerKey: "b:1", companyName: "가나다식품", owner: "김담당", bucketKey: "C", title: "정책 C", why: null },
      ],
    });
    expect(whys).toHaveBeenCalledWith(["b:1"], ["B", "C"]);
  });

  it("까닭이 옛 열쇠에도 남아 있으면 본 열쇠의 까닭을 낸다. 본 열쇠에 까닭이 비었을 때만 옛 까닭을 쓴다", async () => {
    const companies = [company(1, { aliases: ["old:1"] })];
    const whys: NoFitDeps["whys"] = async () =>
      new Map([
        ["b:1", [{ bucketKey: "B", name: "정책 B", why: "새 까닭" }, { bucketKey: "C", name: "정책 C", why: "" }]],
        ["old:1", [{ bucketKey: "B", name: "정책 B", why: "옛 까닭" }, { bucketKey: "C", name: "정책 C", why: "남은 까닭" }]],
      ]);
    const { res } = open("customer=b:1", undefined, { companies }, { whys });

    expect((await res).body).toMatchObject({ success: true, data: [{ bucketKey: "B", why: "새 까닭" }, { bucketKey: "C", why: "남은 까닭" }] });
  });

  it("정책을 펼치면 볼 수 있는 고객사만 낸다", async () => {
    const all = open("bucket=B");
    expect((await all.res).body).toMatchObject({ success: true, data: [{ customerKey: "b:1", why: "b:1 B 까닭" }] });
    expect(all.whys).toHaveBeenCalledWith(["b:1"], ["B"]);

    const mine = open("bucket=B&scope=mine", { kind: "reader", readerId: "u2" });
    expect(await mine.res).toEqual({ status: 200, body: { success: true, data: [] } });
    expect(mine.whys).not.toHaveBeenCalled();
  });

  it("맡지 않은 고객사는 까닭을 읽지 않고 막는다", async () => {
    const { res, whys } = open("customer=b:1&scope=mine", { kind: "reader", readerId: "u2" });

    expect(await res).toMatchObject({ status: 404, body: { success: false, error: { code: "NOT_FOUND" } } });
    expect(whys).not.toHaveBeenCalled();
  });

  it("고객사와 정책을 둘 다 주거나 둘 다 빼면 400 이다", async () => {
    expect((await open("").res).status).toBe(400);
    expect((await open("customer=b:1&bucket=A").res).status).toBe(400);
  });

  it("까닭 읽기가 실패하면 빈 목록이 아니라 실패로 낸다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { res } = open("customer=b:1", undefined, {}, { whys: async () => Promise.reject(new RangeError("가나다식품")) });

    expect(await res).toMatchObject({ status: 500, body: { success: false, error: { code: "INTERNAL" } } });
    expect(log.mock.calls).toEqual([["[policy-work] 안 맞는 까닭 읽기 실패", "RangeError"]]);
  });
});

describe("고객 몇 곳만 다시 읽기(only)", () => {
  const companies = [company(1, { aliases: ["m:1"] }), company(2), company(3, { owner: "이담당", readers: ["u2"] })];
  const only = (scope: DeadlineScope, keys: string[], world = fake({ companies })) =>
    readWork(scope, { now: NOW, isDayOff: isWeekend, src: world.src, fits: judge(world.matches) }, keys);

  it("본 열쇠나 별칭이 든 고객만 같은 모양으로 낸다", async () => {
    const data = await only({ kind: "all" }, ["m:1", "b:3"]);

    expect(data.companies.map((c) => c.customerKey)).toEqual(["b:1", "b:3"]);
    expect(Object.keys(data.waiting)).toEqual(["b:1"]);
  });

  it("볼 범위 밖 고객은 오류 없이 답에 없다", async () => {
    const data = await only({ kind: "reader", readerId: "u1" }, ["b:3", "b:9"]);

    expect(data).toMatchObject({ companies: [], cases: [], waiting: {}, policies: [] });
  });

  /** 받은 고객사마다 할 일 한 줄과 목록을 만드는 가짜 규칙 — 고객 사이의 셈은 없다. */
  const rules: NonNullable<WorkDeps["duties"]> = async ({ companies: given, loaded }) => {
    const lines = given.map((c, i) => {
      const [bucketKey = null] = [...loaded[i].stages.keys()];
      return dutyLine({ id: `${c.customerKey}|x|${bucketKey}`, customerKey: c.customerKey, companyName: c.companyName, ownerName: c.owner, bucketKey });
    });
    const keys = given.map((c) => c.customerKey);
    return dutyResult({
      duties: lines,
      noOwner: keys,
      notJudged: keys,
      finished: [],
      stages: Object.fromEntries(given.map((c) => [c.customerKey, "assigned" as const])),
    });
  };
  const threeCompanies = [company(1), company(2), company(3, { owner: "이담당" })];
  const startMatches = [match("b:1", "A"), match("b:1", "B", { tier: "mid" }), match("b:2", "A", { tier: "mid" }), match("b:2", "C"), match("b:3", "D")];
  const world = (over: Partial<World> = {}): Partial<World> => ({
    companies: threeCompanies,
    buckets: [
      bucket("A", { applyEnd: new Date("2026-04-01T03:00:00Z") }),
      bucket("B", { applyEnd: new Date("2026-03-20T03:00:00Z") }),
      bucket("C"),
      bucket("D", { applyEnd: new Date("2026-03-05T03:00:00Z") }),
    ],
    matches: startMatches,
    stages: [stageRow("b:1", "B"), stageRow("b:2", "C")],
    ...over,
  });
  const readAll = (given: Partial<World>, scope: DeadlineScope = { kind: "all" }, keys?: string[]) => {
    const made = fake(given);
    return readWork(scope, { now: NOW, isDayOff: isWeekend, src: made.src, fits: judge(made.matches), duties: rules }, keys);
  };
  const by = <T>(rows: readonly T[], keyOf: (row: T) => string): T[] => [...rows].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  /** 합친 답은 화면이 묶음과 꼬리표를 다시 단다. 여기의 가짜 줄에는 처음부터 없어 견주지 않는다(`merge-work.test.ts` 가 견준다). */
  const ARRANGED = new Set(["section", "first", "under", "pill"]);
  const bare = (line: object) => Object.fromEntries(Object.entries(line).filter(([name]) => !ARRANGED.has(name)));
  /** 줄 차례는 견주지 않는다. 정책의 차례와 번호는 그대로 견주고, 정책마다의 안 맞는 수는 뺀다. */
  const unordered = (data: WorkData | null) => {
    if (!data?.duties) throw new Error("할 일이 있어야 합니다.");
    return {
      ...data,
      companies: by(data.companies, (c) => c.customerKey),
      cases: by(data.cases, (c) => c.id),
      reading: by(data.reading, (p) => p.bucketKey),
      duties: {
        ...data.duties,
        duties: by(data.duties.duties, (line) => line.id).map(bare),
        noOwner: by(data.duties.noOwner, (key) => key),
        notJudged: by(data.duties.notJudged, (key) => key),
      },
      noFits: data.noFits.companies,
    };
  };

  it.each<[string, Partial<World>, DeadlineScope, string]>([
    [
      "단계 · 판정 · 연락 날이 바뀐 고객",
      world({
        matches: [match("b:1", "A"), match("b:1", "D"), match("b:2", "A", { tier: "mid" }), match("b:2", "C"), match("b:3", "D")],
        stages: [stageRow("b:1", "A", { version: 2 }), stageRow("b:2", "C")],
        states: new Map([["b:1", { state: { nextContact: "2026-03-09" }, version: 1 }]]),
      }),
      { kind: "all" },
      "b:1",
    ],
    ["담당이 바뀌어 내 목록에서 나간 고객", world({ companies: [company(1, { readers: ["u2"] }), company(2), company(3, { owner: "이담당" })] }), { kind: "reader", readerId: "u1" }, "b:1"],
    ["새로 맡은 고객", world({ companies: [...threeCompanies, company(4)], matches: [...startMatches, match("b:4", "B")] }), { kind: "all" }, "b:4"],
  ])("부분을 합친 결과는 그 고객만 바뀐 전체를 새로 읽은 결과와 같다 — %s", async (_name, after, scope, key) => {
    const prev = await readAll(world(), scope);
    const part = await readAll(after, scope, [key]);
    const full = await readAll(after, scope);

    expect(unordered(full)).not.toEqual(unordered(prev));
    expect(unordered(mergeWork(prev, part, [key]))).toEqual(unordered(full));
  });
});
