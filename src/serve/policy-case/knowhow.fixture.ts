/**
 * 정책 노하우 시험이 쓰는 메모리 DB 와 줄 만들기(시험만 쓴다).
 * where 조건은 통로가 쓰는 만큼만 흉내 낸다. Serializable 거래는 한 번에 하나씩 돌려 직렬 결과를 낸다.
 */
import { normalizeOwnerName } from "../policy-deadline/owner-name";
import type {
  KnowhowCaseRecord,
  KnowhowDb,
  KnowhowFitRecord,
  KnowhowTables,
  KnowhowTipRecord,
  KnowhowUseRecord,
} from "./db";
import type { KnowhowCustomer, KnowhowDeps, KnowhowViewer } from "./handler";

export interface FakeTables {
  cases: KnowhowCaseRecord[];
  tips: KnowhowTipRecord[];
  uses: KnowhowUseRecord[];
  journeys: { customerKey: string; ownerName: string; bucketKey: string; stage: string }[];
  reviews: { customerKey: string; ownerName: string; bucketKey: string; attempt: number; blockerNote: string; solvedNote: string }[];
  buckets: { bucketKey: string; category: string; agency: string }[];
  companies: { customerKey: string; companyName: string; profile: unknown }[];
  matches: { customerKey: string; bucketKey: string; checkItems: unknown }[];
  cards: { id: string; domain: string; kind: string; confidence: string; archivedAt: Date | null; taskRef: string | null }[];
  cache: { key: string; value: unknown }[];
  fits: KnowhowFitRecord[];
}

type Where = Record<string, unknown>;

function matches(row: object, where: object): boolean {
  const values = new Map<string, unknown>(Object.entries(row));
  return Object.entries(where as Where).every(([key, wanted]) => {
    if (key === "OR") return (wanted as Where[]).some((one) => matches(row, one));
    const value = values.get(key);
    if (wanted === null) return value === null || value === undefined;
    if (typeof wanted === "object") {
      const rule = wanted as { in?: unknown[]; not?: unknown };
      if (rule.in) return rule.in.includes(value);
      return "not" in rule && value !== rule.not;
    }
    return value === wanted;
  });
}

function applyChange(row: object, data: object): void {
  const target = row as Record<string, unknown>;
  for (const [key, value] of Object.entries(data as Where)) {
    const step = (value as { increment?: number } | null)?.increment;
    target[key] = typeof step === "number" ? (target[key] as number) + step : structuredClone(value);
  }
}

const tick = () => Promise.resolve();

export function fakeDb(tables: Partial<FakeTables> = {}) {
  const state: FakeTables = {
    cases: [],
    tips: [],
    uses: [],
    journeys: [],
    reviews: [],
    buckets: [],
    companies: [],
    matches: [],
    cards: [],
    cache: [],
    fits: [],
    // 저장이 줄을 고치므로 복사해 둔다 — 같은 원본을 쓰는 시험끼리 섞이지 않는다.
    ...structuredClone(tables),
  };
  const calls: string[] = [];

  function table<T extends object>(name: string, rows: () => T[]) {
    const read = async (method: string, where: object): Promise<T[]> => {
      calls.push(`${name}.${method}`);
      await tick();
      return structuredClone(rows().filter((row) => matches(row, where)));
    };
    return {
      findMany: (args: { where: object }) => read("findMany", args.where),
      findUnique: async (args: { where: object }) => (await read("findUnique", args.where))[0] ?? null,
      findFirst: async (args: { where: object }) => (await read("findFirst", args.where))[0] ?? null,
      updateMany: async (args: { where: object; data: object }) => {
        calls.push(`${name}.updateMany`);
        await tick();
        const hit = rows().filter((row) => matches(row, args.where));
        hit.forEach((row) => applyChange(row, args.data));
        return { count: hit.length };
      },
    };
  }

  const useKey = (u: KnowhowUseRecord) =>
    JSON.stringify([u.dayKey, u.viewerKey, u.kind, u.bucketKey, u.customerKey, u.caseId, u.tipId]);

  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    consultingPolicyCase: table("case", () => state.cases),
    consultingPolicyTip: table("tip", () => state.tips),
    consultingKnowhowUse: {
      createMany: async (args: { data: KnowhowUseRecord[]; skipDuplicates: boolean }) => {
        calls.push("use.createMany");
        await tick();
        for (const row of args.data) {
          if (!state.uses.some((old) => useKey(old) === useKey(row))) state.uses.push(structuredClone(row));
        }
        return { count: 0 };
      },
    },
    consultingPolicyJourney: table("journey", () => state.journeys),
    consultingPolicyReview: table("review", () => state.reviews),
    policyDeadlineBucket: table("bucket", () => state.buckets),
    policyDeadlineCompany: table("company", () => state.companies),
    policyDeadlineMatch: table("match", () => state.matches),
    consultingCard: table("card", () => state.cards),
    jsonCache: table("cache", () => state.cache),
    consultingPolicyFitCheck: {
      ...table("fit", () => state.fits),
      create: async (args: { data: object }) => {
        calls.push("fit.create");
        await tick();
        const data = structuredClone(args.data) as KnowhowFitRecord;
        if (state.fits.some((old) => old.bucketKey === data.bucketKey && old.ruleKey === data.ruleKey)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row = { ...data, id: `fit-${state.fits.length + 1}`, version: 1 };
        state.fits.push(row);
        return structuredClone(row);
      },
    },
    $transaction<T>(fn: (tx: KnowhowTables) => Promise<T>, options?: { isolationLevel?: "Serializable" }): Promise<T> {
      calls.push(`$transaction:${options?.isolationLevel ?? "default"}`);
      if (options?.isolationLevel !== "Serializable") return fn(db);
      const run = queue.then(() => fn(db));
      queue = run.catch(() => undefined);
      return run;
    },
  };
  const typed: KnowhowDb = db;
  return { db: typed, state, calls };
}

export function caseRecord(over: Partial<KnowhowCaseRecord> & { id: string }): KnowhowCaseRecord {
  return {
    customerKey: `b:${over.id}`,
    ownerName: "",
    bucketKey: "p1",
    attempt: 1,
    policyTitle: "정책 하나",
    category: "정책자금",
    agency: "기관 하나",
    result: "approved",
    closedAt: new Date("2026-11-17T03:00:00Z"),
    bands: {},
    tier: "high",
    checkKeys: [],
    blockerKinds: [],
    reviewedAt: null,
    rejectKind: "",
    draft: null,
    draftedAt: null,
    shared: { blocker: "서류가 늦었다", solution: "미리 받아 두었다" },
    shareStatus: "shared",
    writeStatus: "ready",
    confirmedById: "erp:1",
    confirmedByName: "관리자A",
    confirmedAt: new Date("2026-12-01T00:00:00Z"),
    editedAt: null,
    hiddenAt: null,
    sourceChangedAt: null,
    undoState: null,
    version: 1,
    ...over,
  };
}

export function tipRecord(over: Partial<KnowhowTipRecord> & { id: string }): KnowhowTipRecord {
  return {
    bucketKey: "p1",
    sortOrder: 0,
    text: `요령 ${over.id}`,
    status: "ok",
    confirmedById: "erp:1",
    confirmedByName: "관리자A",
    confirmedAt: new Date("2026-12-01T00:00:00Z"),
    flags: [],
    flaggedAt: null,
    nextText: null,
    proposedAt: null,
    proposedFromCaseId: null,
    sourceCaseIds: [],
    retiredAt: null,
    undoState: null,
    version: 1,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...over,
  };
}

export const MEMBER: KnowhowViewer = { key: "erp:10", name: "담당자", app: "erp", isManager: false, showCounts: true };
export const OTHER: KnowhowViewer = { ...MEMBER, key: "erp:11", name: "다른 담당자" };
export const MANAGER: KnowhowViewer = { key: "erp:1", name: "관리자A", app: "erp", isManager: true, showCounts: true };
export const ILLUA: KnowhowViewer = { key: "illua:3", name: "컨설턴트", app: "illua", isManager: false, showCounts: false };

export const NOW = new Date("2026-12-26T03:00:00Z");

export const CUSTOMER: KnowhowCustomer = {
  customerKey: "b:1111111111",
  ownerName: "",
  companyName: "시험상사",
  keys: ["b:1111111111"],
};

const GROUPS = new Map<string, string>([
  ["requirement", "요건이 안 맞음"],
  ["sales", "요건이 안 맞음"],
  ["score", "심사 점수"],
  ["priority", "심사 점수"],
]);

/** 판정 점검 제안이 쓰는 자세한 이유 이름. 컨설턴트 앱처럼 없는 앱이 기본이라 `fakeDeps` 에는 넣지 않는다. */
export const failureLabelOf = (category: string) => (category === "sales" ? "매출 조건" : null);

/** 「높음」인데 요건으로 탈락한 줄 `n`개 — 5개면 missing 제안이 나온다. */
export function unmetRecords(n: number, over: Partial<KnowhowCaseRecord> = {}): KnowhowCaseRecord[] {
  return Array.from({ length: n }, (_, i) =>
    caseRecord({ id: `unmet-${i + 1}`, result: "rejected", rejectKind: i < 3 ? "sales" : "requirement", ...over }),
  );
}

export function fakeDeps(db: KnowhowDb, over: Partial<KnowhowDeps> = {}): KnowhowDeps {
  return {
    db,
    now: () => NOW,
    failureGroupOf: (category) => GROUPS.get(category) ?? null,
    customerOf: async (customerKey) => (customerKey === CUSTOMER.customerKey ? CUSTOMER : null),
    namesOf: async () => [],
    ownsRow: (row, customer) => row.ownerName === normalizeOwnerName(customer.companyName),
    ...over,
  };
}
