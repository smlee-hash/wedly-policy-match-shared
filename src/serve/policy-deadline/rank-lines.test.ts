// 연락 예정을 두 번에 나눠 읽기(NO.762) — 줄을 고르는 칸만 모두 읽고, 고른 줄만 전 칸을 읽는다. 결과는 전부 읽을 때와 같아야 한다.
import { describe, expect, it, vi } from "vitest";

import { GENERIC_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../../funding/funding-map";
import { deadlineReadSource, MATCHES_AT_CHUNK, type DeadlineBriefDb, type DeadlineDb, type DeadlineNoticeDb } from "./db";
import { rankLineOf, readContacts, readSummary } from "./read";
import { readRankLines, type RankLineDb } from "./rank-lines";
import type { DeadlineScope } from "./scope";
import { mergeTierConfig, tierOf, type CheckItem } from "./tier";
import type { DeadlineBucket, ReadCompany, ReadMatch, ReadSource, StoredDismissal, StoredProgress } from "./types";

const CONFIG = mergeTierConfig(null);
const NOW = new Date("2026-11-12T01:00:00Z"); // 10:00 KST
const ALL: DeadlineScope = { kind: "all" };
const U1: DeadlineScope = { kind: "reader", readerId: "u1" };
const [GENERIC] = [...GENERIC_TO_CHECK];

const TAX: CheckItem = { label: "체납 여부 입력", what: "세금 체납", group: "company", rank: 7, field: "taxArrears", where: "기업상태표 › 국세 체납여부" };
const CALL: CheckItem = { label: "고용보험 가입 여부", what: "고용보험 가입 여부", group: "notice", rank: 5, where: "고객 통화로 확인" };
const REF: CheckItem = { label: "조건 확인: 출품 신청서 제출", what: "출품 신청서 제출", group: "ref", rank: 9, where: "공고 조건" };

function match(over: Partial<ReadMatch> = {}): ReadMatch {
  return {
    customerKey: "b:1",
    bucketKey: "T7",
    repAnnouncementId: "ann-T7",
    verdict: "unverified",
    fitLabels: ["업종", "지역"],
    toCheck: ["체납 여부 입력"],
    gaps: [],
    tier: "high",
    tierScore: 92,
    tierReason: "저장된 근거",
    checkItems: [TAX],
    amountMaxWon: null,
    ...over,
  };
}

describe("줄을 고르는 칸", () => {
  it("저장된 단계·점수를 쓰고, 참고 항목은 확인 수에서 뺀다", () => {
    expect(rankLineOf(match({ checkItems: [CALL, TAX, REF] }), CONFIG)).toEqual({
      customerKey: "b:1", bucketKey: "T7", unjudged: false, unstructured: false, tier: "high", tierScore: 92, checkCount: 2,
    });
  });

  it.each([
    ["뭉뚱그린 확인만 남음", { toCheck: [GENERIC!] }, true, true],
    ["확인할 것이 비어 있음", { toCheck: [] }, true, true],
    ["조건 정리 전 표시가 섞임", { toCheck: ["연매출 입력", PRE_STRUCTURE_TO_CHECK] }, false, true],
    ["확인할 것이 또렷함", { toCheck: ["연매출 입력"] }, false, false],
    ["맞는 판정", { verdict: "fit" as const, toCheck: [] }, false, false],
  ])("%s", (_name, over, unjudged, unstructured) => {
    expect(rankLineOf(match(over), CONFIG)).toMatchObject({ unjudged, unstructured });
  });

  it("조건 정리 전인데 확인 항목이 빈 채 저장된 줄은 읽을 때 계산한 점수와 확인 수를 쓴다", () => {
    const m = match({ toCheck: [PRE_STRUCTURE_TO_CHECK], tier: "low", tierScore: 0, checkItems: [] });
    const now = tierOf({ verdict: m.verdict, fit: [], toCheck: m.toCheck }, CONFIG);
    expect(rankLineOf(m, CONFIG)).toMatchObject({ tier: "low", tierScore: now.score, checkCount: 1 });
  });
});

const dbOf = (rows: { bucketKey: string; lines: string }[]) => {
  const query = vi.fn<(sql: string, ...values: unknown[]) => Promise<typeof rows>>(async () => rows);
  return { db: { $queryRawUnsafe: query } as Partial<RankLineDb> as RankLineDb, query };
};

describe("묶음마다 모아 읽기", () => {
  it("묶음 하나에 줄 하나로 온 답을 업체마다 푼다. 규칙이 쓰는 낱말은 값으로 넘긴다", async () => {
    const { db, query } = dbOf([
      { bucketKey: "T7", lines: JSON.stringify([["b:1", false, false, "high", 92, 2], ["b:2", true, true, "low", null, 1]]) },
      { bucketKey: "T9", lines: JSON.stringify([["b:1", false, true, "low", 40, 3]]) },
    ]);
    expect(await readRankLines(db, { customerKeys: null, bucketKeys: ["T7", "T9"] }, CONFIG)).toEqual([
      { customerKey: "b:1", bucketKey: "T7", unjudged: false, unstructured: false, tier: "high", tierScore: 92, checkCount: 2 },
      { customerKey: "b:2", bucketKey: "T7", unjudged: true, unstructured: true, tier: "low", tierScore: 0, checkCount: 1 },
      { customerKey: "b:1", bucketKey: "T9", unjudged: false, unstructured: true, tier: "low", tierScore: 40, checkCount: 3 },
    ]);
    const [sql, ...values] = query.mock.calls[0]!;
    expect(values).toEqual([["T7", "T9"], [...GENERIC_TO_CHECK], PRE_STRUCTURE_TO_CHECK]);
    expect(sql).not.toContain("$4");
  });

  it("먼저 읽는 자리는 순위 색인에 든 칸만 쓴다 — 다른 칸이 끼면 표를 통째로 읽는다", async () => {
    const { db, query } = dbOf([]);
    await readRankLines(db, { customerKeys: ["b:1"], bucketKeys: ["T7"] }, CONFIG);
    const packed = /WITH "packed" AS \(([\s\S]*?)GROUP BY/.exec(query.mock.calls[0]![0])?.[1] ?? "";
    const names = new Set([...packed.matchAll(/"(\w+)"/g)].map((m) => m[1]));
    for (const alias of ["ready", "lines", "PolicyDeadlineMatch"]) names.delete(alias);
    expect([...names].sort()).toEqual(["bucketKey", "checkCount", "customerKey", "tier", "tierScore", "unstructured"]);
  });

  it("업체를 정하면 색인을 읽을 때도 표를 읽을 때도 그 업체 줄만 묻는다", async () => {
    const { db, query } = dbOf([]);
    await readRankLines(db, { customerKeys: ["b:1"], bucketKeys: ["T7"] }, CONFIG);
    const [sql, ...values] = query.mock.calls[0]!;
    expect(sql.split(`"customerKey" IN (SELECT unnest($4::text[]))`)).toHaveLength(3);
    expect(values[3]).toEqual(["b:1"]);
  });

  it("업체 목록은 되풀이해 불러도 찾기표로 견주는 모양이다 — 배열로 바로 견주거나 조인으로 풀리면 다시 느려진다", async () => {
    const { db, query } = dbOf([]);
    await readRankLines(db, { customerKeys: ["b:1"], bucketKeys: ["T7"] }, CONFIG);
    const sql = query.mock.calls[0]![0];
    expect(sql).not.toMatch(/"customerKey"[^"]*= ANY\(/);
    expect(sql.split(`("customerKey" IN (SELECT unnest($4::text[]))) IS TRUE`)).toHaveLength(3);
  });

  it.each([
    ["단계가 비어 있음", { tier: null, tierScore: null, checkItems: null }],
    ["단계만 있고 확인 항목이 없음", { tier: "mid", tierScore: 66, checkItems: null }],
    ["모르는 단계", { tier: "모름", tierScore: 50, checkItems: [TAX] }],
    ["조건 정리 전인데 확인 항목이 빔", { tier: "low", tierScore: 0, checkItems: [], toCheck: [PRE_STRUCTURE_TO_CHECK] }],
  ])("저장 값만으로 못 정하는 줄은 함께 온 판정으로 계산한다 — %s", async (_name, over) => {
    const old = { verdict: "unverified", fitLabels: ["업력"], toCheck: ["연매출 입력", "업종 입력"], ...over };
    const { db } = dbOf([{ bucketKey: "T7", lines: JSON.stringify([["b:1", old]]) }]);
    const [line] = await readRankLines(db, { customerKeys: null, bucketKeys: ["T7"] }, CONFIG);
    const { tier, tierScore, checkItems, ...rest } = old;
    const known = tier === "low" || tier === "mid" ? { tier } as const : {};
    const plain: ReadMatch = {
      customerKey: "b:1", bucketKey: "T7", repAnnouncementId: "", gaps: [], ...rest, verdict: "unverified", ...known,
      ...(tierScore === null ? {} : { tierScore }), ...(checkItems === null ? {} : { checkItems }),
    };
    expect(line).toEqual(rankLineOf(plain, CONFIG));
  });

  it("업체나 묶음을 비워 주면 DB 를 부르지 않는다", async () => {
    const { db, query } = dbOf([]);
    expect(await readRankLines(db, { customerKeys: [], bucketKeys: ["T7"] }, CONFIG)).toEqual([]);
    expect(await readRankLines(db, { customerKeys: null, bucketKeys: [] }, CONFIG)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("앱의 읽는 자리에 꽂기", () => {
  const plain = {} as Partial<DeadlineDb> as DeadlineDb;
  const briefOf = (query: unknown) => ({ $queryRawUnsafe: query }) as Partial<DeadlineBriefDb & DeadlineNoticeDb> as DeadlineBriefDb & DeadlineNoticeDb;

  it("원본 질의 통로가 있을 때만 두 자리를 함께 꽂는다", () => {
    expect(deadlineReadSource(plain, { brief: briefOf(vi.fn()) })).toMatchObject({ rankLines: expect.any(Function), matchesAt: expect.any(Function) });
    expect(deadlineReadSource(plain)).not.toHaveProperty("rankLines");
    expect(deadlineReadSource(plain)).not.toHaveProperty("matchesAt");
  });

  it("짝으로 집은 줄은 묶음으로 읽을 때와 같은 모양이다", async () => {
    const row = {
      customerKey: "b:1", bucketKey: "T7", repAnnouncementId: "ann-T7", verdict: "이상한값", fitLabels: ["업력"], toCheck: [], gaps: [],
      tier: "high", tierScore: 92, tierReason: "근거", checkItems: [TAX, { label: "모양이 틀림" }], amountMaxWon: BigInt(300_000_000),
    };
    const query = vi.fn<(sql: string, ...values: unknown[]) => Promise<unknown>>(async () => [row]);
    const src = deadlineReadSource({ policyDeadlineMatch: { findMany: async () => [row] } } as unknown as DeadlineDb, { brief: briefOf(query) });
    const picked = await src.matchesAt?.([{ customerKey: "b:1", bucketKey: "T7" }, { customerKey: "b:2", bucketKey: "T9" }]);
    expect(query.mock.calls[0]!.slice(1)).toEqual([["b:1", "b:2"], ["T7", "T9"]]);
    expect(picked).toEqual(await src.matches({ customerKeys: null }));
    expect(picked?.[0]).toMatchObject({ verdict: "unverified", checkItems: [TAX], amountMaxWon: 300_000_000 });
  });

  it("짝이 많으면 나눠 묻고, 받은 줄을 빠짐없이 짝 순서로 잇는다", async () => {
    const pairs = Array.from({ length: MATCHES_AT_CHUNK * 2 + 1 }, (_, i) => ({ customerKey: `b:${i}`, bucketKey: "T7" }));
    const query = vi.fn(async (_sql: string, customerKeys: string[], bucketKeys: string[]) =>
      customerKeys.map((customerKey, i) => ({ ...match({ customerKey, bucketKey: bucketKeys[i]! }), amountMaxWon: null })));
    const picked = await deadlineReadSource(plain, { brief: briefOf(query) }).matchesAt?.(pairs);
    expect(query.mock.calls.map(([, keys]) => keys.length)).toEqual([MATCHES_AT_CHUNK, MATCHES_AT_CHUNK, 1]);
    expect(picked?.map(({ customerKey, bucketKey }) => ({ customerKey, bucketKey }))).toEqual(pairs);
  });

  it("집을 짝이 없으면 DB 를 부르지 않는다", async () => {
    const query = vi.fn();
    expect(await deadlineReadSource(plain, { brief: briefOf(query) }).matchesAt?.([])).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

// ── 전부 읽을 때와 같은 결과인가 ──────────────────────────────────────────

interface World {
  companies: ReadCompany[];
  buckets: DeadlineBucket[];
  matches: ReadMatch[];
  progress: StoredProgress[];
  dismissals: StoredDismissal[];
}

/** 씨앗 하나로 늘 같은 자료를 만든다 — 저장된 줄·옛 줄·조건 정리 전·참고·진행·해당 없음을 섞는다. */
function worldOf(seed: number): World {
  let state = seed;
  const rand = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const companies = Array.from({ length: 7 }, (_, i): ReadCompany => ({
    customerKey: `b:${i}`, companyName: `업체${(i * 5) % 7}`, consultant: "담당", consultantNames: ["담당"],
    readConsultantIds: i % 2 === 0 ? ["u1"] : ["u2"], statusText: "계약 완료", profileGaps: [], phone: i % 3 === 0 ? "01000000000" : null,
  }));
  const buckets = Array.from({ length: 24 }, (_, i): DeadlineBucket => {
    const day = 12 + (i % 20); // D-0 ~ D-19 — 14일 밖도 섞는다.
    return {
      bucketKey: `T${i}`, repAnnouncementId: `ann-T${i}`, announcementIds: [`ann-T${i}`], title: `공고 ${i}`, agency: "기관",
      category: pick(["정책자금", "무상지원금", "R&D", ""]), url: `https://example.com/${i}`,
      applyEnd: i % 11 === 10 ? null : new Date(`2026-11-${String(day).padStart(2, "0")}T14:00:00Z`),
      supportType: pick(["", "cash", "service", "unknown"]),
    };
  });
  const labels = ["체납 여부 입력", "고용보험 가입 여부", "업종 입력", "소재지 확인", "조건 확인: 수출 실적이 있는 기업", "조건 확인: 신청서 제출", GENERIC!, PRE_STRUCTURE_TO_CHECK];
  const matches: ReadMatch[] = [];
  for (const c of companies) {
    for (const b of buckets) {
      if (rand() < 0.35) continue;
      const toCheck = [...new Set(Array.from({ length: Math.floor(rand() * 4) }, () => pick(labels)))];
      const verdict = rand() < 0.4 ? "fit" : "unverified";
      const fitLabels = ["업종", "지역"].slice(0, Math.floor(rand() * 3));
      const t = tierOf({ verdict, fit: fitLabels.map((label) => ({ label, verdict: "pass" as const, note: "" })), toCheck }, CONFIG);
      const kind = rand();
      matches.push({
        customerKey: c.customerKey, bucketKey: b.bucketKey, repAnnouncementId: b.repAnnouncementId, verdict, fitLabels, toCheck, gaps: [],
        amountMaxWon: pick([null, 100_000_000]),
        // 저장된 줄 70% · 단계만 있는 줄 · 아무것도 없는 옛 줄 · 확인 항목이 빈 채 저장된 줄.
        ...(kind < 0.7
          ? { tier: t.tier, tierScore: t.score, tierReason: t.reason, checkItems: t.checkItems }
          : kind < 0.8 ? { tier: t.tier, tierScore: t.score, tierReason: t.reason } : kind < 0.9 ? {} : { tier: t.tier, tierReason: t.reason, checkItems: [] }),
      });
    }
  }
  const some = (rate: number) => matches.filter(() => rand() < rate).map(({ customerKey, bucketKey }) => ({ customerKey, bucketKey }));
  return {
    companies, buckets, matches,
    progress: some(0.12).map((k) => ({ ...k, trackId: "t", byUserId: "u1", byName: "김컨설", via: "web", createdAt: NOW })),
    dismissals: some(0.12).map((k) => ({ ...k, reason: "기타", byUserId: "u1", byName: "김컨설", createdAt: NOW })),
  };
}

type KeyFilter = { customerKeys: string[] | null; bucketKeys?: string[] };

function plainSource(world: World) {
  const inFilter = (f: KeyFilter) => (row: { customerKey: string; bucketKey: string }) =>
    (f.customerKeys === null || f.customerKeys.includes(row.customerKey)) && (!f.bucketKeys || f.bucketKeys.includes(row.bucketKey));
  return {
    companies: vi.fn(async (f: { readerId?: string }) => world.companies.filter((c) => f.readerId === undefined || c.readConsultantIds.includes(f.readerId))),
    buckets: vi.fn(async () => world.buckets),
    matchCounts: vi.fn(async (keys: string[] | null) => world.matches.filter(inFilter({ customerKeys: keys })).map((m) => ({ bucketKey: m.bucketKey, verdict: m.verdict, count: 1 }))),
    matches: vi.fn(async (f: KeyFilter) => world.matches.filter(inFilter(f))),
    matchKeys: vi.fn(async (f: KeyFilter) => world.matches.filter(inFilter(f))),
    progress: vi.fn(async (f: KeyFilter) => world.progress.filter(inFilter(f))),
    dismissals: vi.fn(async (f: KeyFilter) => world.dismissals.filter(inFilter(f))),
    lastRun: vi.fn(async () => null),
  } satisfies ReadSource;
}

/** 같은 자료를 두 번에 나눠 읽는 자리 — 줄 순서는 일부러 뒤집는다(DB 는 순서를 약속하지 않는다). */
function leanSource(world: World) {
  const src = plainSource(world);
  const matchesAt = vi.fn(async (pairs: readonly { customerKey: string; bucketKey: string }[]) =>
    world.matches.filter((m) => pairs.some((p) => p.customerKey === m.customerKey && p.bucketKey === m.bucketKey)).reverse());
  return {
    ...src,
    rankLines: vi.fn(async (f: KeyFilter) => world.matches.filter((m) => (f.customerKeys === null || f.customerKeys.includes(m.customerKey)) && f.bucketKeys!.includes(m.bucketKey)).map((m) => rankLineOf(m, CONFIG)).reverse()),
    matchesAt,
  } satisfies ReadSource;
}

const QUERIES = [
  { days: 14, includeUnstructured: false, includeProgress: false },
  { days: 14, includeUnstructured: true, includeProgress: true, sort: "tier" },
  { days: 7, includeUnstructured: false, includeProgress: true, tiers: ["high", "mid"], sort: "tier" },
  { days: "all", includeUnstructured: true, includeProgress: false, tiers: ["low"], sort: "deadline" },
] as const;

describe("두 번에 나눠 읽어도 전부 읽을 때와 같다", () => {
  it.each(Array.from({ length: 25 }, (_, i) => i + 1))("연락 예정·요약 — 자료 %i", async (seed) => {
    const world = worldOf(seed);
    for (const scope of [ALL, U1]) {
      for (const q of QUERIES) {
        const query = { ...q, ...("tiers" in q ? { tiers: [...q.tiers] } : {}) };
        const lean = leanSource(world);
        expect(await readContacts(scope, query, NOW, lean)).toEqual(await readContacts(scope, query, NOW, plainSource(world)));
        expect(lean.matches).not.toHaveBeenCalled();
      }
      const lean = leanSource(world);
      expect(await readSummary(scope, NOW, lean)).toEqual(await readSummary(scope, NOW, plainSource(world)));
      expect(lean.matchKeys).not.toHaveBeenCalled();
    }
  });

  it("고른 줄만 전 칸을 읽는다 — 같은 짝을 두 번 묻지 않는다", async () => {
    const world = worldOf(3);
    const lean = leanSource(world);
    const view = await readContacts(ALL, QUERIES[1], NOW, lean);
    const asked = lean.matchesAt.mock.calls.flatMap(([pairs]) => pairs.map((p) => `${p.customerKey}|${p.bucketKey}`));
    expect(new Set(asked).size).toBe(asked.length);
    const shown = view.companies.flatMap((c) => [c.best, ...c.kinds.flatMap((k) => [k.best, ...(k.supportPicks ?? [])])].map((b) => `${c.customerKey}|${b.bucketKey}`));
    expect(new Set(asked)).toEqual(new Set(shown));
    expect(asked.length).toBeLessThan(world.matches.length);
  });

  it("보일 줄이 없으면 전 칸 읽기를 부르지 않는다", async () => {
    const lean = leanSource({ ...worldOf(3), matches: [] });
    expect(await readContacts(ALL, QUERIES[0], NOW, lean)).toEqual({ companies: [] });
    expect(lean.matchesAt).not.toHaveBeenCalled();
  });
});

describe("두 번 읽는 사이에 대조가 줄을 바꿨을 때", () => {
  const world = worldOf(5);
  const shownPair = async () => {
    const view = await readContacts(ALL, QUERIES[1], NOW, plainSource(world));
    return { customerKey: view.companies[0]!.customerKey, bucketKey: view.companies[0]!.best.bucketKey };
  };
  const isPair = (p: { customerKey: string; bucketKey: string }) => (m: ReadMatch) => m.customerKey === p.customerKey && m.bucketKey === p.bucketKey;

  it("고른 줄이 지워졌으면 지금 자료를 전부 읽어 다시 고른다", async () => {
    const gone = await shownPair();
    const after = { ...world, matches: world.matches.filter((m) => !isPair(gone)(m)) };
    const lean = { ...leanSource(after), rankLines: leanSource(world).rankLines };
    expect(await readContacts(ALL, QUERIES[1], NOW, lean)).toEqual(await readContacts(ALL, QUERIES[1], NOW, plainSource(after)));
    expect(lean.matches).toHaveBeenCalled();
  });

  it("고른 줄의 단계가 바뀌었으면 지금 자료를 전부 읽어 다시 고른다", async () => {
    const moved = await shownPair();
    const after = {
      ...world,
      matches: world.matches.map((m) => (isPair(moved)(m) ? { ...m, verdict: "unverified" as const, toCheck: ["업종 입력"], tier: "low" as const, tierScore: 1, tierReason: "바뀜", checkItems: [TAX, CALL] } : m)),
    };
    const lean = { ...leanSource(after), rankLines: leanSource(world).rankLines };
    expect(await readContacts(ALL, QUERIES[1], NOW, lean)).toEqual(await readContacts(ALL, QUERIES[1], NOW, plainSource(after)));
    expect(lean.matches).toHaveBeenCalled();
  });
});
