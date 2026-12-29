import { describe, expect, it, vi } from "vitest";

import { EMPTY_GUIDE_STATE } from "../policy-deadline/guide-day";
import { loadGuideCompanies } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import type { ReadSource } from "../policy-deadline/types";
import { CLOCK, isDayOff, material } from "./every-state.fixture";
import { EXTERNAL_CONSULTANTS_KEY } from "./external-names";
import { PUBLISHED_FACTS_KEY } from "./read-published";
import { ADMIN_ONLY_MESSAGE } from "./save-mark";
import { dutyReader, readDutyStakes, type DutyReadApp, type DutyReadDb } from "./source";

type Row = Record<string, unknown>;

const ROW: GuideCompanyRow = {
  customerKey: "c1",
  aliases: [],
  companyName: "가나상사",
  owner: "김담당",
  region: "서울",
  industry: "제조",
  ownerHasAccount: true,
};
const SIGNAL: Row = {
  customerKey: "c1",
  companyName: "가나상사",
  consultants: ["김담당"],
  managers: ["김담당"],
  completed: false,
  contractDate: "2026-11-01",
  startDate: null,
  firstCallDate: "2026-11-02",
  lastContactDate: "2026-12-22",
  collectSince: null,
  collectable: true,
  lastContactChannel: "",
};
const OUTCOME: Row = {
  id: "o1",
  customerKey: "c1",
  companyName: "가나상사",
  kind: "fund",
  policyName: "성장 자금",
  stage: "applied",
  appliedAt: "2026-12-20",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  needsReview: false,
  version: 4,
  bucketKey: "b1",
  bucketAttempt: 1,
  updatedAt: new Date("2026-12-20T01:00:00.000Z"),
};
const PUBLISHED = {
  at: new Date(CLOCK.now.getTime() - 60_000).toISOString(),
  proofs: [{ outcomeId: "o1", key: "proof:o1:abc", readOn: "2026-12-20", redo: true }],
  calls: [
    { key: "tiro:s1", on: "2026-12-21", trouble: "no_customer" },
    { key: "tiro:s2", on: "2026-12-21", trouble: "no_customer" },
  ],
};
const LOOSE_MARK: Row = {
  customerKey: "",
  state: "done",
  note: "모르는 번호",
  until: null,
  byUserId: "u1",
  byName: "김담당",
  byAgent: "",
  version: 1,
  updatedAt: new Date("2026-12-21T09:00:00.000Z"),
  nextAt: "",
  missed: 0,
  blocked: "",
};

const TABLES = [
  "consultingCustomerSignal",
  "consultingPromise",
  "consultingCallReading",
  "consultingFollowupMark",
  "consultingEscalation",
  "policyGuideDay",
  "consultingPolicyJourneyEvent",
  "customerOutcome",
  "customerContractTerms",
  "clobeFeeInvoice",
  "customerOutcomeSettlementLink",
  "consultingPlan",
  "consultingPolicyReview",
  "policyAnnouncement",
  "auditLog",
  "policyDeadlineCompany",
] as const;

/** 고객 열쇠만 거르는 표. 읽은 표 이름을 차례로 적는다. */
function dbOf(tables: Partial<Record<(typeof TABLES)[number], Row[]>> = {}, published: unknown = PUBLISHED, external: string[] = []) {
  const log: string[] = [];
  const table = (name: (typeof TABLES)[number]) => ({
    findMany: async ({ where }: { where: { customerKey?: { in: string[] } } }) => {
      log.push(where.customerKey?.in.includes("") ? `${name}:주인 모름` : name);
      return (tables[name] ?? []).filter((row) => !where.customerKey || where.customerKey.in.includes(row.customerKey as string));
    },
  });
  const jsonCache = {
    findUnique: async ({ where }: { where: { key: string } }) => {
      log.push(where.key);
      if (where.key === EXTERNAL_CONSULTANTS_KEY) return { value: { names: external } };
      return where.key === PUBLISHED_FACTS_KEY && published ? { value: published } : null;
    },
  };
  const $queryRaw = async () => {
    log.push("판정표");
    return [];
  };
  const db = { ...Object.fromEntries(TABLES.map((name) => [name, table(name)])), jsonCache, $queryRaw } as unknown as DutyReadDb;
  return { db, log };
}

const FULL = { consultingCustomerSignal: [SIGNAL], customerOutcome: [OUTCOME] };

function appOf(over: Partial<DutyReadApp> = {}): DutyReadApp {
  const source: GuideSource = {
    companies: async ({ customerKeys }) => [ROW].filter((row) => !customerKeys || customerKeys.includes(row.customerKey)),
    states: async (list) => list.map(({ customerKey }) => ({ customerKey, state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] })),
    stages: async () => [],
    days: async () => [],
    lastRounds: async () => [],
    read: { progress: async () => [], buckets: async () => [], matchKeys: async () => [] } as unknown as ReadSource,
  };
  return {
    source,
    companyFiles: async () => new Map(),
    seesUnknownCalls: false,
    isDayOff,
    now: () => CLOCK.now,
    ...over,
  };
}

async function readAll(db: DutyReadDb, app: DutyReadApp) {
  return dutyReader(db, app).read({ companies: [ROW], loaded: await loadGuideCompanies([ROW], app.source) });
}
const kindsOf = (duties: readonly { kind: string }[]) => duties.map((line) => line.kind);

describe("dutyReader — 앱은 표와 몇 가지 자리만 꽂는다", () => {
  it("모든 묶음을 읽고, 여러 묶음이 쓰는 성과와 표시는 한 번만 읽는다", async () => {
    const { db, log } = dbOf(FULL);
    const result = await readAll(db, appOf());
    expect(result.failed).toEqual([]);
    expect(kindsOf(result.duties)).toContain("proof");
    expect(log.filter((name) => name === "customerOutcome")).toHaveLength(1);
    expect(log.filter((name) => name === "consultingFollowupMark")).toHaveLength(1);
    expect(log.filter((name) => name === PUBLISHED_FACTS_KEY)).toHaveLength(1);
  });

  it("주인 모르는 통화는 볼 수 있는 사람에게만 읽는다 — 이미 적은 통화는 빠진다", async () => {
    const itemKey = await (async () => {
      const seen = await readAll(dbOf(FULL).db, appOf({ seesUnknownCalls: true }));
      const lines = seen.duties.filter((line) => line.customerKey === "");
      expect(lines).toHaveLength(2);
      return lines[0]!.markKey;
    })();

    const marked = { ...FULL, consultingFollowupMark: [{ ...LOOSE_MARK, itemKey }] };
    const admin = await readAll(dbOf(marked).db, appOf({ seesUnknownCalls: true }));
    expect(admin.duties.filter((line) => line.customerKey === "")).toHaveLength(1);

    const { db, log } = dbOf(marked);
    const other = await readAll(db, appOf());
    expect(other.duties.filter((line) => line.customerKey === "")).toEqual([]);
    expect(log).not.toContain("consultingFollowupMark:주인 모름");
  });

  it("주인 모르는 약속도 볼 수 있는 사람에게만 읽는다", async () => {
    const lost: Row = {
      id: "p9",
      customerKey: "c9",
      kind: "contact",
      what: "다시 연락",
      madeOn: "2026-12-14",
      fromDate: null,
      dueDate: "2026-12-18",
      dueTime: "",
      state: "planned",
      markedState: null,
      version: 1,
      createdAt: new Date("2026-12-14T05:00:00.000Z"),
    };
    const tables = { ...FULL, consultingPromise: [lost], policyDeadlineCompany: [{ customerKey: "c1", aliases: [] }] };
    const looseIds = async (db: DutyReadDb, app: DutyReadApp) =>
      (await readAll(db, app)).duties.filter((line) => line.customerKey === "" && line.kind === "promise").map((line) => line.ref?.id);

    expect(await looseIds(dbOf(tables).db, appOf({ seesUnknownCalls: true }))).toEqual(["p9"]);
    const { db, log } = dbOf(tables);
    expect(await looseIds(db, appOf())).toEqual([]);
    expect(log).not.toContain("policyDeadlineCompany");
  });

  it("보는 사람이 오늘 저장한 것에는 되돌릴 값이 실린다 — 고객의 할 일도, 주인 모르는 통화도", async () => {
    const seen = await readAll(dbOf(FULL).db, appOf({ seesUnknownCalls: true }));
    const { id, markKey } = seen.duties.find((line) => line.customerKey === "")!;
    const metadata = { by: "u1", customerKey: "c1", ownerName: "", kind: "paid", version: 2 };
    const mark = { customerKey: "", itemKey: markKey, row: null };
    const called = { by: "u1", customerKey: "", ownerName: "", kind: "call_note", version: 5, before: { mark }, after: { mark: 1 } };
    const tables = {
      ...FULL,
      consultingFollowupMark: [{ ...LOOSE_MARK, itemKey: markKey, updatedAt: CLOCK.now }],
      auditLog: [
        { id: "a1", action: "consulting-duty-save", entityId: "c1|paid|cl1|1", createdAt: CLOCK.now, metadata },
        { id: "a2", action: "consulting-duty-save", entityId: id, createdAt: CLOCK.now, metadata: called },
      ],
    };
    const viewer = { id: "u1", erpUserId: "u1", name: "김담당" };
    const { doneToday } = await readAll(dbOf(tables).db, appOf({ seesUnknownCalls: true, viewer }));
    expect(doneToday.map(({ kind, undo }) => [kind, undo])).toEqual([
      ["paid", { by: "duty", version: 2 }],
      ["call_note", { by: "duty", version: 5 }],
    ]);
  });

  it("볼 수 없는 지원 종류의 성과는 할 일에도 이름에도 없다", async () => {
    const cert = { ...OUTCOME, id: "o9", kind: "cert", policyName: "벤처기업 인증", bucketKey: null, bucketAttempt: null };
    const tables = { ...FULL, customerOutcome: [OUTCOME, cert] };
    const published = { ...PUBLISHED, proofs: [...PUBLISHED.proofs, { outcomeId: "o9", key: "proof:o9:abc", readOn: "2026-12-20", redo: true }] };
    const all = await readAll(dbOf(tables, published).db, appOf());
    expect(JSON.stringify(all)).toContain("벤처기업 인증");
    expect(JSON.stringify(all)).toContain("proof:o9");

    const mayUseKind = vi.fn((customerKey: string, kind: string) => customerKey === "c1" && kind !== "cert");
    const some = await readAll(dbOf(tables, published).db, appOf({ mayUseKind }));
    expect(JSON.stringify(some)).not.toContain("벤처기업 인증");
    expect(JSON.stringify(some)).not.toContain("o9");
    expect(JSON.stringify(some)).toContain("성장 자금");
    expect(mayUseKind).toHaveBeenCalledWith("c1", "cert");
  });

  it("시계의 기록이 없으면 승인서와 주인 모르는 통화만 못 읽음이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await readAll(dbOf(FULL, null).db, appOf({ seesUnknownCalls: true }));
    expect(result.failed).toEqual(
      expect.arrayContaining([
        { customerKey: "c1", companyName: "가나상사", part: "proofs" },
        { customerKey: "", companyName: "", part: "calls" },
      ]),
    );
    expect(result.failed).toHaveLength(2);
    expect(result.duties.length).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it("관리자가 정한 외부 컨설턴트의 고객은 안에서 확인할 담당에게 간다", async () => {
    const externalRow: GuideCompanyRow = { ...ROW, ownerHasAccount: false };
    const signal = { ...SIGNAL, managers: ["김담당", "박관리"] };
    const ownersOf = async (external: string[]) => {
      const app = appOf();
      const source: GuideSource = {
        ...app.source,
        companies: async ({ customerKeys }) => [externalRow].filter((row) => !customerKeys || customerKeys.includes(row.customerKey)),
      };
      const { duties } = await dutyReader(dbOf({ ...FULL, consultingCustomerSignal: [signal] }, PUBLISHED, external).db, { ...app, source }).read({
        companies: [externalRow],
        loaded: await loadGuideCompanies([externalRow], source),
      });
      return new Set(duties.filter((line) => line.ownerRole === "consultant").map((line) => line.ownerName));
    };
    expect(await ownersOf([])).toEqual(new Set());
    expect(await ownersOf(["김담당"])).toEqual(new Set(["박관리"]));
  });

  it("받을 자료는 앱이 판정표를 꽂은 때만 묻는다", async () => {
    const materials = vi.fn(async () => new Map([["c1", { state: "ready" as const, rows: [material({ doc: "통장 사본" })], judgedOn: "2026-12-22" }]]));
    const asked = async (app: DutyReadApp) =>
      (await readAll(dbOf(FULL).db, app)).duties.filter((line) => line.kind === "basics").flatMap((line) => line.asks.map((ask) => ask.factKey));
    expect(await asked(appOf({ materials }))).toContain(material().factKey);
    expect(await asked(appOf())).not.toContain(material().factKey);
  });

  it("공통 서류는 앱이 꽂은 표시와 함께 본다", async () => {
    const commonMarks = vi.fn(async () => new Map([["c1", new Map([["smeCert", "2026-12-20"]])]]));
    const app = appOf();
    const call = { sourceKind: "tiro", sourceId: "s1", customerKey: "c1", calledOn: "2026-12-19", status: "done", skipWhy: "", attempts: 1, missingDocs: [{ name: "중소기업 확인서", quote: "" }] };
    const { duties, failed } = await readAll(dbOf({ ...FULL, consultingCallReading: [call] }).db, { ...app, source: { ...app.source, read: { ...app.source.read, commonMarks } } });
    expect(failed).toEqual([]);
    expect(commonMarks).toHaveBeenCalledTimes(1);
    const asks = duties.filter((line) => line.kind === "basics").flatMap((line) => line.asks);
    const left = asks.filter((ask) => !ask.got).map((ask) => ask.factKey);
    expect(left).toContain("common:bizReg");
    expect(left).not.toContain("common:smeCert");
    // 받은 서류를 통화에서 들은 이름으로 다시 부탁하지 않고 「받음」으로만 보인다.
    expect(asks.find((ask) => ask.factKey === "doc:중소기업 확인서")).toMatchObject({ got: true });
  });

  it("addedOn 을 꽂으면 한 번만 읽어 단계 줄(addedOn)과 서류 읽기(extraKeys)에 함께 이어 준다", async () => {
    const bucket = {
      bucketKey: "b2",
      repAnnouncementId: "a-b2",
      announcementIds: ["a-b2"],
      title: "혁신 바우처",
      agency: "중기부",
      category: "바우처",
      url: "",
      applyEnd: new Date("2027-02-26T05:00:00Z"),
    };
    const stageRow = {
      id: "j2",
      customerKey: "c1",
      ownerName: "",
      bucketKey: "b2",
      title: "혁신 바우처",
      stage: "found",
      decision: null,
      decisionReason: "",
      decidedAt: null,
      decidedBy: "",
      retriedAt: null,
      followUpAt: null,
      version: 1,
      result: null,
      attempt: 1,
      applyEnd: "2027-02-26",
      firstSeenAt: new Date("2026-12-01T00:00:00Z"),
      guidedAt: null,
      appliedAt: null,
      closedAt: null,
      dutySince: null,
      dueAt: null,
      urgentSince: null,
      goneAt: null,
    };
    const base = appOf();
    const announcements = vi.fn(async () => [
      {
        id: "a-b2",
        summary: "",
        targetText: "",
        applyPeriodText: "",
        amountText: "",
        attachments: [],
        raw: {},
        structure: { documents: ["근로계약서 사본"] },
        structureStatus: "done",
      },
    ]);
    const source: GuideSource = {
      ...base.source,
      stages: async () => [stageRow],
      read: {
        progress: async () => [],
        dismissals: async () => [],
        buckets: async () => [bucket],
        matchKeys: async () => [
          {
            customerKey: "c1",
            bucketKey: "b2",
            fitLabels: ["제조"],
            toCheck: [],
            failLabels: [],
            blocked: false,
            hasRequiredDocGap: false,
            amountMaxWon: null,
          },
        ],
        announcements,
        companyFiles: async () => new Map(),
        docMarks: async () => [],
      } as unknown as ReadSource,
    };
    const addedOn = vi.fn(async () => new Map([["c1", new Map([["b2", "2026-12-23"]])]]));
    const result = await readAll(dbOf(FULL).db, appOf({ source, addedOn }));
    expect(result.failed).toEqual([]);
    expect(addedOn).toHaveBeenCalledTimes(1);
    expect(announcements).toHaveBeenCalledWith(["a-b2"]);
    expect(result.duties.find((line) => line.kind === "apply" && line.bucketKey === "b2")).toMatchObject({
      card: "docs",
      pill: { tone: "new", kind: "made" },
      asks: [expect.objectContaining({ doc: expect.stringContaining("근로계약서"), got: false })],
    });

    // addedOn 읽기 실패는 journeys · policyDocs 못 읽음으로 알린다.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = await readAll(dbOf(FULL).db, appOf({ source, addedOn: async () => Promise.reject(new Error("끊김")) }));
    expect(broken.failed).toEqual(
      expect.arrayContaining([
        { customerKey: "c1", companyName: "가나상사", part: "journeys" },
        { customerKey: "c1", companyName: "가나상사", part: "policyDocs" },
      ]),
    );
    vi.restoreAllMocks();
  });

  it("저장하기 전에 한 줄을 다시 읽을 때 그 줄의 표시를 함께 준다", async () => {
    const { db } = dbOf(FULL);
    const line = (await readAll(db, appOf())).duties.find((duty) => duty.kind === "proof")!;
    const mark = { ...LOOSE_MARK, customerKey: "c1", itemKey: line.markKey, state: "later", until: "2026-12-30" };
    const found = await dutyReader(dbOf({ ...FULL, consultingFollowupMark: [mark] }).db, appOf()).find(line.id);
    expect(found).toMatchObject({ line: { id: line.id, dueOn: "2026-12-30" }, mark: { state: "later", version: 1 } });
  });
});

describe("readDutyStakes — 고객마다 걸린 성공보수", () => {
  const TERMS: Row = { customerKey: "c1", edition: "unknown", editionSource: "", feeRates: { policy: 10 }, feeClaims: [], version: 1, updatedAt: CLOCK.now };
  const TABLES_OF = {
    consultingCustomerSignal: [SIGNAL],
    customerOutcome: [{ ...OUTCOME, amount: BigInt(50_000_000) }],
    customerContractTerms: [TERMS],
  };

  it("관리자에게 모든 고객의 것을 주고, 정책 자료는 읽지 않는다", async () => {
    const { db, log } = dbOf(TABLES_OF);
    const companies = vi.fn(async () => [ROW, { ...ROW, customerKey: "c2", companyName: "다라상사" }]);
    const got = await readDutyStakes(db, { source: { companies }, isAdmin: true, now: () => CLOCK.now });
    expect(got).toEqual({ customers: { c1: { sum: 5_000_000, known: 1, total: 1 } } });
    expect(companies).toHaveBeenCalledWith({});
    expect([...log].sort()).toEqual(["consultingCustomerSignal", "customerContractTerms", "customerOutcome"]);
  });

  it("계약한 날은 신호 줄에서 읽는다 — 없으면 계약 안의 돈인지 몰라 세지 않는다", async () => {
    const { db } = dbOf({ ...TABLES_OF, consultingCustomerSignal: [{ ...SIGNAL, contractDate: null }] });
    expect(await readDutyStakes(db, { ...appOf(), isAdmin: true })).toEqual({ customers: {} });
  });

  it("관리자가 아니면 아무것도 읽지 않고 거절한다", async () => {
    const { db, log } = dbOf(TABLES_OF);
    const refused = readDutyStakes(db, { ...appOf(), isAdmin: false });
    await expect(refused).rejects.toMatchObject({ status: 403, code: "FORBIDDEN", message: ADMIN_ONLY_MESSAGE });
    expect(log).toEqual([]);
  });
});
