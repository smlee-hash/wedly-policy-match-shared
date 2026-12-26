import { describe, expect, it } from "vitest";
import { NEWCOMER_DAYS, NEWCOMER_MIN, newcomerReport, type NewcomerInput, type NewcomerJourney } from "./newcomer";
import { warningsByStageOf } from "./stats";
import type { BlockerKind, CaseRow } from "./types";

/** 한국 낮 12시 */
const at = (day: string, utc = "03:00:00") => new Date(`${day}T${utc}.000Z`);
/** 토 · 일 과 한글날(2026-10-09 금) */
const isDayOff = (key: string) => [0, 6].includes(new Date(`${key}T00:00:00Z`).getUTCDay()) || key === "2026-10-09";

let seq = 0;
function journey(over: Partial<NewcomerJourney> = {}): NewcomerJourney {
  seq += 1;
  return {
    customerKey: `b:${seq}`,
    ownerName: "가상상사",
    bucketKey: "p1",
    owners: ["새담당"],
    firstSeenAt: at("2026-10-05"),
    guidedAt: null,
    decidedAt: null,
    appliedAt: null,
    closedAt: null,
    retryDecision: false,
    ...over,
  };
}
const many = (n: number, over: Partial<NewcomerJourney> = {}) => Array.from({ length: n }, () => journey(over));
/** 처음 맡은 사람 n건 */
const fresh = (n: number, over: Partial<NewcomerJourney> = {}) => many(n, over);
/** 그 밖 n건 — `옛담당` 의 첫날은 아래 FIRST_DAYS */
const old = (n: number, over: Partial<NewcomerJourney> = {}) => many(n, { owners: ["옛담당"], ...over });
const FIRST_DAYS = [{ name: "옛담당", at: at("2026-01-05") }];

const report = (over: Partial<NewcomerInput> = {}) =>
  newcomerReport({ journeys: [], cases: [], firstDays: FIRST_DAYS, uses: [], isDayOff, ...over });

const guided = { guidedAt: at("2026-10-05") };

describe("묶음과 5건", () => {
  it("값은 90일 · 5건이고 아무것도 없으면 빈 답", () => {
    expect([NEWCOMER_DAYS, NEWCOMER_MIN]).toEqual([90, 5]);
    expect(report()).toEqual({ speed: [], speedSkipped: 0, applied: null, stuckAgain: null, used: { opened: 0, taken: 0 } });
  });

  it("두 묶음 모두 5건이어야 비율을 낸다", () => {
    const applied = { ...guided, appliedAt: at("2026-10-07") };
    expect(report({ journeys: [...fresh(5, guided), ...old(4, guided)] }).applied).toBeNull();
    expect(report({ journeys: [...fresh(4, guided), ...old(5, guided)] }).applied).toBeNull();
    const both = report({ journeys: [...fresh(2, applied), ...fresh(3, guided), ...old(4, applied), ...old(1, guided), ...old(3)] });
    expect(both.applied).toEqual({ newcomer: { count: 2, of: 5 }, others: { count: 4, of: 5 } });
  });

  it("첫날을 1일째로 셀 때 90일째까지가 처음 맡은 사람", () => {
    // 2026-07-08 이 1일째면 2026-10-05 가 90일째, 10-06 이 91일째다.
    const firstDays = [{ name: "새담당", at: at("2026-07-08") }];
    const day90 = many(5, { ...guided, firstSeenAt: at("2026-10-05") });
    const day91 = many(6, { ...guided, firstSeenAt: at("2026-10-06") });
    const { applied } = report({ journeys: [...day90, ...day91], firstDays });
    expect([applied?.newcomer.of, applied?.others.of]).toEqual([5, 6]);
  });

  it("한국 자정을 기준으로 날을 센다", () => {
    // UTC 7월 7일 15시 = 한국 7월 8일 0시
    const firstDays = [{ name: "새담당", at: at("2026-07-07", "15:00:00") }];
    const lastMinute = many(5, { ...guided, firstSeenAt: at("2026-10-05", "14:59:00") });
    const nextDay = many(6, { ...guided, firstSeenAt: at("2026-10-05", "15:00:00") });
    const { applied } = report({ journeys: [...lastMinute, ...nextDay], firstDays });
    expect([applied?.newcomer.of, applied?.others.of]).toEqual([5, 6]);
  });

  it("담당이 둘이면 모두 처음이어야 처음 맡은 사람", () => {
    const { applied } = report({
      journeys: [...fresh(5, guided), ...many(6, { ...guided, owners: ["새담당", "옛담당"] })],
    });
    expect([applied?.newcomer.of, applied?.others.of]).toEqual([5, 6]);
  });

  it("담당이 없는 건은 어디에도 넣지 않는다", () => {
    const nobody = many(7, { ...guided, owners: [], appliedAt: at("2026-10-07"), decidedAt: at("2026-10-01") });
    const result = report({ journeys: [...fresh(5, guided), ...old(5, guided), ...nobody] });
    expect(result.applied).toEqual({ newcomer: { count: 0, of: 5 }, others: { count: 0, of: 5 } });
    expect(result.speedSkipped).toBe(0);
  });

  it("첫날은 업무 목록과 건 가운데 이른 쪽", () => {
    // 업무 목록이 더 이른 담당
    const byList = report({
      journeys: [...fresh(5, guided), ...many(6, { ...guided, owners: ["목록담당"] })],
      firstDays: [{ name: "목록담당", at: at("2026-01-05") }],
    });
    expect([byList.applied?.newcomer.of, byList.applied?.others.of]).toEqual([5, 6]);
    // 옛 건이 업무 목록보다 이른 담당 — 그 옛 건은 그때의 처음 맡은 사람이다
    const byJourney = report({
      journeys: [...many(5, { ...guided, firstSeenAt: at("2026-01-05") }), ...many(6, guided)],
      firstDays: [{ name: "새담당", at: at("2026-10-01") }],
    });
    expect([byJourney.applied?.newcomer.of, byJourney.applied?.others.of]).toEqual([5, 6]);
  });
});

describe("단계 진행 속도", () => {
  it("영업일로 세고 주말 · 휴일은 뺀다", () => {
    // 10-08(목) → 10-13(화): 10-09 는 휴일, 10·11 은 주말 → 2일
    const span = { guidedAt: at("2026-10-08"), decidedAt: at("2026-10-13") };
    expect(report({ journeys: [...fresh(5, span), ...old(5, span)] }).speed).toEqual([
      { from: "guided", to: "decided", newcomer: 2, others: 2 },
    ]);
  });

  it("한국 날짜로 센다", () => {
    const span = { guidedAt: at("2026-10-05", "14:59:00"), decidedAt: at("2026-10-05", "15:00:00") };
    expect(report({ journeys: [...fresh(5, span), ...old(5, span)] }).speed[0]).toMatchObject({ newcomer: 1, others: 1 });
  });

  it("가운데 값 — 짝수면 두 값의 평균, 홀수면 가운데", () => {
    // 10-12(월)부터 1~6 영업일 뒤
    const days = ["2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-19", "2026-10-30"];
    const spans = (owners: string[], count: number) =>
      days.slice(0, count).map((day) => journey({ owners, guidedAt: at("2026-10-12"), decidedAt: at(day) }));
    const six = report({ journeys: [...spans(["새담당"], 6), ...spans(["옛담당"], 5)] });
    expect(six.speed).toEqual([{ from: "guided", to: "decided", newcomer: 3.5, others: 3 }]);
  });

  it("구간마다 두 묶음 모두 5건일 때만 낸다", () => {
    const first = { guidedAt: at("2026-10-05"), decidedAt: at("2026-10-06") };
    const all = { ...first, appliedAt: at("2026-10-12"), closedAt: at("2026-10-15") };
    const result = report({ journeys: [...fresh(5, all), ...old(4, all), ...old(1, first)] });
    expect(result.speed).toEqual([{ from: "guided", to: "decided", newcomer: 1, others: 1 }]);
    expect(report({ journeys: [...fresh(5, all), ...old(5, all)] }).speed).toEqual([
      { from: "guided", to: "decided", newcomer: 1, others: 1 },
      { from: "decided", to: "applied", newcomer: 3, others: 3 },
      { from: "applied", to: "closed", newcomer: 3, others: 3 },
    ]);
    expect(report({ journeys: [...fresh(4, all), ...old(5, all)] }).speed).toEqual([]);
  });

  it("뒤 날짜가 아직 없으면 세지도 빼지도 않는다", () => {
    const result = report({ journeys: [...fresh(3, guided), ...old(3, guided)] });
    expect(result.speedSkipped).toBe(0);
  });

  it("신청하지 않고 끝난 건은 신청부터 결과까지에 들지 않을 뿐, 날짜가 빈 것이 아니다", () => {
    const done = { decidedAt: at("2026-10-06"), closedAt: at("2026-10-08") };
    const declined = journey({ ...guided, ...done });
    const result = report({ journeys: [...fresh(5, guided), ...old(5, guided), declined] });
    expect(result.speedSkipped).toBe(0);
    // 앞 구간이 어긋났으면 그 까닭으로 뺀다
    expect(report({ journeys: [journey(done)] }).speedSkipped).toBe(1);
  });

  it("앞 날짜가 없거나 뒤바뀐 건은 빼고 한 건을 한 번만 센다", () => {
    const span = { guidedAt: at("2026-10-05"), decidedAt: at("2026-10-07") };
    const good = [...fresh(5, span), ...old(5, span)];
    const noStart = journey({ decidedAt: at("2026-10-07") });
    const reversed = journey({ guidedAt: at("2026-10-08"), decidedAt: at("2026-10-05") });
    // 두 구간이 모두 어긋난 건
    const twice = journey({ decidedAt: at("2026-10-07"), appliedAt: at("2026-10-06") });
    const result = report({ journeys: [...good, noStart, reversed, twice] });
    expect(result.speed).toEqual([{ from: "guided", to: "decided", newcomer: 2, others: 2 }]);
    expect(result.speedSkipped).toBe(3);
  });

  it("같은 날 안에서 시각만 앞선 것은 뒤바뀐 것이 아니다", () => {
    const span = { guidedAt: at("2026-10-05", "05:00:00"), decidedAt: at("2026-10-05", "01:00:00") };
    const result = report({ journeys: [...fresh(5, span), ...old(5, span)] });
    expect(result.speed[0]).toMatchObject({ newcomer: 0, others: 0 });
    expect(result.speedSkipped).toBe(0);
  });

  it("「다시 도전」 결정은 안내부터 고객 답까지에서만 뺀다", () => {
    const span = { guidedAt: at("2026-10-05"), decidedAt: at("2026-10-07"), appliedAt: at("2026-10-12") };
    const retry = many(5, { ...span, retryDecision: true });
    const result = report({ journeys: [...retry, ...fresh(4, span), ...old(5, span)] });
    // 안내 → 고객 답은 처음 맡은 사람 4건뿐, 고객 답 → 신청은 9건
    expect(result.speed).toEqual([{ from: "decided", to: "applied", newcomer: 2, others: 2 }]);
    expect(result.speedSkipped).toBe(5);
  });
});

/* ───────── 같은 곳에서 다시 막힘 ───────── */

function caseRow(over: Partial<CaseRow> = {}): CaseRow {
  seq += 1;
  return {
    id: `c${seq}`,
    customerKey: `b:${seq}`,
    ownerName: "가상상사",
    bucketKey: "p1",
    attempt: 1,
    policyTitle: "정책 하나",
    category: "자금",
    agency: "기관 하나",
    result: "approved",
    closedAt: at("2026-10-01"),
    bands: {},
    tier: "high",
    checkKeys: [],
    blockerKinds: [],
    reviewedAt: at("2026-10-02"),
    rejectKind: "",
    shared: null,
    confirmedByName: "",
    confirmedAt: null,
    hiddenAt: null,
    ...over,
  };
}
/** 경고 재료 — 9월에 끝나고 돌아보기까지 마친 사례 */
const prior = (kinds: BlockerKind[], n = 3, over: Partial<CaseRow> = {}) =>
  Array.from({ length: n }, () =>
    caseRow({ blockerKinds: kinds, closedAt: at("2026-09-01"), reviewedAt: at("2026-09-02"), ...over }),
  );
/** 그 뒤 끝난 건 한 벌 — 건과 사례 줄 */
function pair(owners: string[], blockerKinds: BlockerKind[], over: Partial<CaseRow> = {}) {
  const row = caseRow({ blockerKinds, ...over });
  return { row, journey: journey({ owners, customerKey: row.customerKey, bucketKey: row.bucketKey }) };
}
const pairs = (owners: string[], again: number, clear: number, over: Partial<CaseRow> = {}) => [
  ...Array.from({ length: again }, () => pair(owners, ["docs"], over)),
  ...Array.from({ length: clear }, () => pair(owners, ["finance"], over)),
];
const stuck = (sets: ReturnType<typeof pairs>, rows: CaseRow[] = prior(["docs"])) =>
  report({ journeys: sets.map((set) => set.journey), cases: [...rows, ...sets.map((set) => set.row)] }).stuckAgain;

describe("같은 곳에서 다시 막힘", () => {
  it("그때 떠 있던 경고 분류로 또 막힌 수", () => {
    expect(stuck([...pairs(["새담당"], 3, 2), ...pairs(["옛담당"], 1, 5)])).toEqual({
      newcomer: { count: 3, of: 5 },
      others: { count: 1, of: 6 },
    });
  });

  it("두 묶음 모두 5건이어야 낸다", () => {
    expect(stuck([...pairs(["새담당"], 5, 0), ...pairs(["옛담당"], 4, 0)])).toBeNull();
    expect(stuck([...pairs(["새담당"], 4, 0), ...pairs(["옛담당"], 5, 0)])).toBeNull();
  });

  const both = () => [...pairs(["새담당"], 5, 0), ...pairs(["옛담당"], 5, 0)];

  it("그 건이 끝난 뒤에 돌아보기가 끝난 사례는 경고 재료가 아니다", () => {
    expect(stuck(both(), prior(["docs"], 3, { reviewedAt: at("2026-10-01", "04:00:00") }))).toBeNull();
    expect(stuck(both(), prior(["docs"], 3, { reviewedAt: at("2026-10-01") }))).toBeNull();
  });

  it("자기 자신은 경고 재료가 아니다", () => {
    // 정책마다 재료가 둘뿐이라 자기까지 세야만 경고가 뜬다.
    const sets = both().map((set, i) => {
      const bucketKey = `q${i}`;
      return {
        row: { ...set.row, bucketKey, reviewedAt: at("2026-09-30") },
        journey: { ...set.journey, bucketKey },
      };
    });
    const rows = sets.flatMap((set) => prior(["docs"], 2, { bucketKey: set.row.bucketKey }));
    expect(stuck(sets, rows)).toBeNull();
  });

  it("다른 정책의 사례는 경고 재료가 아니다", () => {
    expect(stuck(both(), prior(["docs"], 3, { bucketKey: "p2" }))).toBeNull();
  });

  it("가린 줄 · 신청 안 함 · 결과 없음 · 끝난 날 없음 · 돌아보기 없음은 세지 않는다", () => {
    const left: Partial<CaseRow>[] = [
      { hiddenAt: at("2026-10-03") },
      { result: "excluded" },
      { result: null },
      { closedAt: null },
      { reviewedAt: null },
    ];
    for (const over of left) {
      expect(stuck([...pairs(["새담당"], 4, 0), ...pairs(["새담당"], 1, 0, over), ...pairs(["옛담당"], 5, 0)])).toBeNull();
    }
  });

  it("같은 업체의 앞 도전도 다른 줄로 세고, 맞는 건이 없는 줄은 뺀다", () => {
    const sets = [...pairs(["새담당"], 4, 0), ...pairs(["옛담당"], 5, 0)];
    const second = { ...sets[0].row, id: "second", attempt: 2 };
    const orphan = { ...sets[0].row, id: "orphan", ownerName: "다른 상호" };
    const result = report({
      journeys: sets.map((set) => set.journey),
      cases: [...prior(["docs"]), ...sets.map((set) => set.row), second, orphan],
    });
    expect(result.stuckAgain?.newcomer).toEqual({ count: 5, of: 5 });
  });

  it("한 정책에 사례 300건이어도 끝까지 센다", () => {
    const kinds: BlockerKind[] = ["eligibility", "finance", "docs", "customer", "agency", "deadline", "budget"];
    const sets = Array.from({ length: 300 }, (_, i) => {
      const closedAt = new Date(Date.UTC(2026, 0, 1) + i * 86_400_000);
      return pair([i % 2 ? "새담당" : "옛담당"], kinds, { closedAt, reviewedAt: new Date(closedAt.getTime() + 3_600_000) });
    });
    // 앞의 세 건은 돌아보기가 셋이 안 되어 경고가 없다.
    expect(stuck(sets, [])).toEqual({ newcomer: { count: 149, of: 149 }, others: { count: 148, of: 148 } });
  });
});

describe("같은 곳에서 다시 막힘 — 한꺼번에 센 것이 하나씩 센 것과 같다", () => {
  const KINDS: BlockerKind[] = ["eligibility", "finance", "docs", "customer", "agency", "deadline", "budget", "other"];
  /** 늘 같은 차례로 나오는 난수 */
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  /** 규칙을 글자 그대로 옮긴 셈 — 건마다 그때 떠 있던 경고를 화면과 같은 함수로 다시 낸다 */
  const slow = (rows: CaseRow[], groupOf: (row: CaseRow) => "newcomer" | "others") => {
    const shares = { newcomer: { count: 0, of: 0 }, others: { count: 0, of: 0 } };
    for (const row of rows) {
      const { closedAt } = row;
      if (row.hiddenAt || !row.result || row.result === "excluded" || !closedAt || !row.reviewedAt) continue;
      const before = rows.filter(
        (other) => other !== row && other.bucketKey === row.bucketKey && other.reviewedAt !== null && other.reviewedAt < closedAt,
      );
      const kinds = Object.values(warningsByStageOf(before)).flat().map((warning) => warning.kind);
      if (kinds.length === 0) continue;
      shares[groupOf(row)].of += 1;
      if (kinds.some((kind) => row.blockerKinds.includes(kind))) shares[groupOf(row)].count += 1;
    }
    return shares;
  };

  it("뒤섞인 사례 40벌", () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const next = random(seed);
      const pick = <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)];
      const day = () => new Date(Date.UTC(2026, 0, 1) + Math.floor(next() * 40) * 86_400_000);
      const sets = Array.from({ length: 120 }, () => {
        const kinds = KINDS.filter(() => next() < 0.3);
        return pair([pick(["새담당", "옛담당"])], next() < 0.2 ? [...kinds, ...kinds] : kinds, {
          bucketKey: pick(["p1", "p2"]),
          result: pick(["approved", "rejected", "dropped", "excluded", null] as const),
          closedAt: next() < 0.1 ? null : day(),
          reviewedAt: next() < 0.1 ? null : day(),
          hiddenAt: next() < 0.1 ? day() : null,
        });
      });
      const owner = new Map(sets.map((set) => [set.row, set.journey.owners[0]]));
      const want = slow(sets.map((set) => set.row), (row) => (owner.get(row) === "새담당" ? "newcomer" : "others"));
      expect(Math.min(want.newcomer.of, want.others.of), `벌 ${seed}`).toBeGreaterThanOrEqual(NEWCOMER_MIN);
      expect(stuck(sets, []), `벌 ${seed}`).toEqual(want);
    }
  });

  it("한 정책에 사례가 몰려도 사례 한 줄을 몇 번만 본다", () => {
    let reads = 0;
    const sets = Array.from({ length: 3_000 }, (_, i) => {
      const closedAt = new Date(Date.UTC(2026, 0, 1) + i * 3_600_000);
      const set = pair([i % 2 ? "새담당" : "옛담당"], [], { closedAt, reviewedAt: new Date(closedAt.getTime() + 60_000) });
      Object.defineProperty(set.row, "blockerKinds", {
        get: () => {
          reads += 1;
          return ["docs"];
        },
      });
      return set;
    });
    expect(stuck(sets, [])).toEqual({ newcomer: { count: 1_499, of: 1_499 }, others: { count: 1_498, of: 1_498 } });
    expect(reads).toBeLessThanOrEqual(3_000 * 4);
  });
});

describe("노하우가 쓰이나", () => {
  it("연 건은 (고객, 정책) 한 번씩, 가져오기는 누른 수", () => {
    const use = (kind: string, customerKey: string, bucketKey = "p1") => ({ kind, customerKey, bucketKey });
    const uses = [
      use("opened", "b:1"),
      use("opened", "b:1"),
      use("opened", "b:1", "p2"),
      use("opened", "b:2"),
      use("opened", ""),
      use("taken", "b:1"),
      use("taken", "b:1"),
      use("taken", ""),
      use("closed", "b:9"),
    ];
    expect(report({ uses }).used).toEqual({ opened: 3, taken: 3 });
  });
});
