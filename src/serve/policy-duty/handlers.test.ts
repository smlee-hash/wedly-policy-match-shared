/** 할 일 저장이 단계 · 성과 · 청구 줄을 바꾸고 그 할 일을 지우는지, 되돌리면 값이 칸까지 돌아오는지 본다. */
import { describe, expect, it, vi } from "vitest";
import type { JourneyCaseRow, JourneyContext } from "../policy-journey/action-types";
import { BLOCK_WHYS } from "../policy-journey/codes";
import { NEW_FIELDS } from "../policy-journey/fields";
import { productDb, productRecord, type ProductSeed } from "../policy-journey/product.fixture";
import { EMPTY_GUIDE_STATE } from "../policy-deadline/guide-day";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { customerFacts, isDayOff, journey, TODAY } from "./every-state.fixture";
import type { CustomerFacts, JourneyFact } from "./facts";
import { dutyMoneyOf } from "./fee-money";
import { dutyHandlers, type DutyAfter, type DutyHandlerDb } from "./handlers";
import type { DutyCompany, DutyFound, LoadContext } from "./load-context";
import { moneyReaders, type MoneyReadDb } from "./read-money";
import { buildDuties } from "./rules";
import { saveDuty } from "./save";
import type { DutyAction, DutyActor, DutyHandler, DutyValues } from "./save-mark";
import type { DutyLine } from "./types";

const NOW = new Date(`${TODAY}T10:00:00+09:00`);
const DAY = "2026-12-21";
const KEY = "b:1112223333";
const OLD_KEY = "p:01000000000";
const NAME = "한빛테크";
const SUM = BigInt(1_234_000);
const ACTOR: DutyActor = { id: "u1", name: "김담당", email: "staff@example.com", role: "consultant" };
const NO_PERMISSION = "성과를 저장할 권한이 없습니다.";

const COMPANY: DutyCompany = {
  key: KEY,
  name: NAME,
  keys: [KEY, OLD_KEY],
  row: { customerKey: KEY, aliases: [OLD_KEY], companyName: NAME, owner: "김담당", ownerHasAccount: true, region: "", industry: "" },
  loaded: {} as GuideLoaded,
  signal: {
    customerKey: KEY,
    consultants: [],
    managers: [],
    completed: false,
    contractDate: "2026-01-05",
    startDate: null,
    firstCallDate: null,
    lastContactDate: null,
    collectSince: null,
    collectable: true,
    lastContactChannel: "",
  },
};

type Row = Record<string, unknown>;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([column, want]) => {
    const have = row[column];
    if (typeof want !== "object" || want === null) return have === want;
    if (want instanceof Date) return have instanceof Date && have.getTime() === want.getTime();
    if ("in" in want) return (want.in as unknown[]).includes(have);
    if ("not" in want) return have !== want.not;
    if ("gte" in want) return (have as Date) >= (want.gte as Date);
    return false;
  });
}

function patch(row: Row, data: Row): void {
  for (const [column, value] of Object.entries(data)) {
    const step = typeof value === "object" && value !== null && "increment" in value ? (value.increment as number) : null;
    row[column] = step === null ? value : (row[column] as number) + step;
  }
}

/** `defaults` 는 DB 가 채우는 칸, `unique` 는 `skipDuplicates` 가 보는 칸. */
function table(name: string, seed: Row[] = [], defaults: Row = {}, unique: string[] = []) {
  const rows: Row[] = seed.map((row) => ({ ...defaults, ...row }));
  let made = 0;
  const add = (data: Row) => {
    made += 1;
    const row: Row = { id: `${name}-${made}`, ...defaults, ...data };
    // Json 칸은 글자로 되돌아온다.
    for (const column of ["before", "metadata"]) if (column in row) row[column] = JSON.parse(JSON.stringify(row[column]));
    rows.push(row);
    return { ...row };
  };
  const pick = (where: Row = {}) => rows.filter((row) => matches(row, where));
  return {
    rows,
    findMany: async (args?: { where?: Row }) => pick(args?.where).map((row) => ({ ...row })),
    findUnique: async ({ where }: { where: Row }) => {
      const [row] = pick(where);
      return row ? { ...row } : null;
    },
    findUniqueOrThrow: async ({ where }: { where: Row }) => ({ ...pick(where)[0]! }),
    create: async ({ data }: { data: Row }) => add(data),
    createMany: async ({ data }: { data: Row[] }) => {
      const fresh = data.filter((one) => unique.length === 0 || !rows.some((row) => unique.every((column) => row[column] === one[column])));
      fresh.forEach(add);
      return { count: fresh.length };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = pick(where);
      found.forEach((row) => patch(row, data));
      return { count: found.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const gone = pick(where);
      rows.splice(0, rows.length, ...rows.filter((row) => !gone.includes(row)));
      return { count: gone.length };
    },
    groupBy: async () => [],
  };
}

const journeyRow = (over: Partial<JourneyCaseRow> = {}): Row => ({
  ...NEW_FIELDS,
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "b1",
  title: "청년 창업 자금",
  agency: "서울시",
  applyEnd: null,
  firstSeenAt: new Date("2026-12-01T00:00:00Z"),
  goneAt: null,
  suggestDismissed: "",
  version: 1,
  ...over,
});
const at = (day: string) => new Date(`${day}T09:00:00+09:00`);
const GUIDED = { stage: "guided", guidedAt: at(DAY) };
const APPLIED = { stage: "applied", decision: "go", guidedAt: at("2026-12-01"), decidedAt: at("2026-12-02"), appliedAt: at("2026-12-03") };
const WON = { ...APPLIED, stage: "closed", result: "approved", closedAt: at(DAY) };

const outcomeRow = (over: Row = {}): Row => ({ id: "o1", ...over });
const OUTCOME_DEFAULTS: Row = {
  customerKey: KEY,
  companyName: NAME,
  kind: "fund",
  policyName: "성장 자금",
  stage: "applied",
  appliedAt: null,
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: NOW,
  updatedAt: NOW,
  createdByName: "",
  createdApp: "erp",
  updatedByName: "",
  updatedApp: "erp",
  version: 3,
  deletedAt: null,
  history: [],
  bucketKey: null,
  bucketAttempt: null,
};
const LINKED = { bucketKey: "b1", bucketAttempt: 1 };
const claim = (id: string, over: Row = {}): Row => ({
  id,
  claimedAt: "2026-12-01",
  amount: Number(SUM),
  paidAt: null,
  paidAmount: null,
  memo: "",
  ...over,
});

interface Seed {
  journeys?: Row[];
  outcomes?: Row[];
  failures?: Row[];
  claims?: Row[];
  links?: Row[];
  /** 정산 줄 — 읽기만 한다. */
  entries?: Row[];
  category?: string;
  products?: ProductSeed[];
}

function fake({ journeys, outcomes, failures, claims, links, entries = [], category = "정책자금", products }: Seed = {}) {
  const company = { customerKey: KEY, ownerName: "", ...EMPTY_GUIDE_STATE, version: 1, updatedBy: "" };
  const bucket = { bucketKey: "b1", repAnnouncementId: "a1", announcementIds: ["a1"], title: "청년 창업 자금", agency: "서울시", category, url: "", applyEnd: null };
  const terms = { version: 1, history: [], feeRates: {}, edition: "unknown", editionSource: "", signedAt: null, modusignDocumentId: null, updatedAt: NOW };
  const tables = {
    ...productDb(products),
    policyGuideCompany: table("g", [company], { ...EMPTY_GUIDE_STATE, version: 0 }, ["customerKey", "ownerName"]),
    consultingFollowupMark: table("mk", [], { version: 0 }, ["customerKey", "itemKey"]),
    policyGuideDay: table("day"),
    consultingPromise: table("p"),
    policyDeadlineCompany: table("c"),
    policyDeadlineBucket: table("b", [bucket]),
    policyDeadlineMatch: table("m"),
    policyDeadlineProgress: table("pr"),
    jsonCache: table("cache"),
    policyDeadlineDismiss: table("x"),
    consultingPolicyJourney: table("j", journeys),
    consultingPolicyJourneyEvent: table("ev"),
    consultingPolicyReview: table("rv"),
    consultingFunding: table("cf"),
    auditLog: table("a"),
    customerOutcome: table("o", outcomes, OUTCOME_DEFAULTS),
    customerOutcomeFailure: table("f", failures, { version: 1, history: [], whySentAt: null, replyText: "", replyFiles: [], replyAt: null, againSentAt: null }),
    customerContractTerms: table("t", claims && [{ customerKey: KEY, feeClaims: claims }], terms, ["customerKey"]),
    clobeFeeInvoice: table("i"),
    customerOutcomeSettlementLink: table("s", links),
    upload: table("u"),
    $queryRawUnsafe: vi.fn(async (_query: string, ids: string[]) => entries.filter((row) => ids.includes(row.id as string))),
  };
  return { ...tables, tx: tables as typeof tables & DutyHandlerDb & MoneyReadDb };
}

type Db = ReturnType<typeof fake>;

function journeyFact(stored: Row): JourneyFact {
  const row = Object.assign({} as JourneyCaseRow & { closedAt: Date | null; followUpAt: Date | null }, stored);
  const { id, bucketKey, title, version, attempt, stage, decision, result, guidedAt, decidedAt, retriedAt, appliedAt } = row;
  return journey({
    ...{ id, bucketKey, title, version, attempt, stage, decision, result, guidedAt, decidedAt, retriedAt, appliedAt },
    followUpOn: row.followUpAt && kstDateKey(row.followUpAt),
    closedOn: row.closedAt && kstDateKey(row.closedAt),
    guideDue: stage === "found" ? { on: TODAY, at: null } : null,
  });
}

async function factsOf(db: Db): Promise<CustomerFacts> {
  const load: LoadContext = { companies: [COMPANY], now: NOW, today: TODAY, isDayOff };
  const money = moneyReaders(db.tx);
  const [outcomes, claims] = await Promise.all([money.outcomes(load), money.claims(load)]);
  return customerFacts({
    customer: { key: KEY, name: NAME },
    journeys: db.consultingPolicyJourney.rows.map(journeyFact),
    outcomes: outcomes.get(KEY) ?? null,
    claims: claims.get(KEY) ?? null,
  });
}

const linesOf = (facts: CustomerFacts): DutyLine[] => buildDuties({ customers: [facts], loose: { calls: [], promises: [], marks: [], doneToday: [] } }, { now: NOW, today: TODAY, isDayOff }).duties;
const kindsOf = async (db: Db) => linesOf(await factsOf(db)).map((line) => line.kind);

async function foundOf(db: Db, kind: string): Promise<DutyFound> {
  const facts = await factsOf(db);
  const line = linesOf(facts).find((one) => one.kind === kind);
  if (!line) throw new Error(`${kind} 줄이 없습니다`);
  return { line, company: COMPANY, facts, mark: null };
}

function app(may: Partial<JourneyContext["may"]> = {}) {
  const afters: DutyAfter[] = [];
  const owner: DutyHandler<Db["tx"]> = { save: async () => null };
  const made = dutyHandlers<Db["tx"]>({
    contextOf: async (customerKey, actor, now) => ({
      customer: { customerKey, aliases: [], companyName: NAME },
      actor: { via: "track", name: actor.name, erpUserId: actor.id },
      accountId: actor.id,
      app: "erp",
      now,
      isDayOff,
      may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true, ...may },
    }),
    owner,
    after: (saved) => void afters.push(saved),
  });
  return { ...made, owner, afters };
}

/** 감사 기록을 거친 모양으로 돌려준다. */
async function save(db: Db, handler: DutyHandler<Db["tx"]>, found: DutyFound, values: DutyValues, action: DutyAction = "save"): Promise<unknown> {
  return JSON.parse(JSON.stringify(await handler.save(db.tx, { action, found, values, actor: ACTOR, now: NOW })));
}

async function undo(db: Db, handler: DutyHandler<Db["tx"]>, { line }: DutyFound, before: unknown): Promise<void> {
  const entry = { id: "a1", dutyId: line.id, customerKey: line.customerKey, kind: line.kind, action: "save" as const, version: line.version };
  await handler.undo!(db.tx, { found: null, entry, before, actor: ACTOR, now: NOW });
}

const BOOKKEEPING = ["version", "history", "updatedAt", "updatedBy", "updatedById", "updatedByName", "updatedApp"];
const valuesOf = (rows: Row[]) => rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !BOOKKEEPING.includes(column))));
const liveOutcomes = (db: Db) => valuesOf(db.customerOutcome.rows.filter((row) => row.deletedAt === null));
/** 저장이 바꿀 수 있는 표 전부. */
const stored = (db: Db) =>
  structuredClone({
    journeys: db.consultingPolicyJourney.rows,
    events: db.consultingPolicyJourneyEvent.rows,
    company: db.policyGuideCompany.rows,
    outcomes: db.customerOutcome.rows,
    failures: db.customerOutcomeFailure.rows,
    terms: db.customerContractTerms.rows,
    audit: db.auditLog.rows,
  });

describe("단계 줄에 쓰는 할 일", () => {
  it("안내 — 메모와 함께 안내를 적고, 되돌리면 그대로 돌아온다", async () => {
    const db = fake({ journeys: [journeyRow(), journeyRow({ id: "j2", bucketKey: "b2", ...GUIDED })] });
    const { handlers, afters } = app();
    const found = await foundOf(db, "guide");
    const before = valuesOf(db.consultingPolicyJourney.rows);
    const company = valuesOf(db.policyGuideCompany.rows);

    const saved = await save(db, handlers.guide, found, { memo: " 문자로 안내 " });
    expect(saved).toEqual({ on: "journey", bucketKey: "b1", version: 2, eventId: expect.any(String) });
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "guided", guidedAt: NOW });
    expect(db.consultingPolicyJourneyEvent.rows.map((event) => event.memo)).toEqual(["문자로 안내"]);
    expect(afters).toEqual([{ bucketKey: "b1", outcomeIds: [] }]);

    await undo(db, handlers.guide, found, saved);
    expect(valuesOf(db.consultingPolicyJourney.rows)).toEqual(before);
    expect(valuesOf(db.policyGuideCompany.rows)).toEqual(company);
    expect(afters).toHaveLength(2);
  });

  it("고객 답 「신청」 — 진행 표시를 켜고, 되돌리면 거둔다", async () => {
    const db = fake({ journeys: [journeyRow(GUIDED)] });
    const { handlers, afters } = app();
    const found = await foundOf(db, "answer");
    const before = valuesOf(db.consultingPolicyJourney.rows);

    const saved = await save(db, handlers.answer, found, { result: "go" });
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "decided", decision: "go" });
    expect(await kindsOf(db)).not.toContain("answer");

    await undo(db, handlers.answer, found, saved);
    expect(valuesOf(db.consultingPolicyJourney.rows)).toEqual(before);
    expect(afters.map((one) => one.progress)).toEqual([{ to: "start" }, { to: "cancel", since: NOW }]);
  });

  it("진행 표시를 바꿀 수 없으면 고객 답 「신청」도 그 되돌리기도 받지 않고, 뒤처리를 부르지 않는다", async () => {
    const db = fake({ journeys: [journeyRow(GUIDED)] });
    const locked = app({ mark: () => false });
    const found = await foundOf(db, "answer");
    const before = stored(db);

    await expect(save(db, locked.handlers.answer, found, { result: "go" })).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(before);

    const saved = await save(db, app().handlers.answer, found, { result: "go" });
    const answered = stored(db);
    await expect(undo(db, locked.handlers.answer, found, saved)).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(answered);
    expect(locked.afters).toEqual([]);
  });

  it("고객 답은 「신청」과 「생각해 봄」만 받는다", async () => {
    const db = fake({ journeys: [journeyRow(GUIDED)] });
    const { handlers } = app();
    const found = await foundOf(db, "answer");
    const before = stored(db);
    await expect(save(db, handlers.answer, found, { result: "exclude" })).rejects.toThrow(
      "신청하지 않는 까닭은 정책 작업판에서 적어 주세요.",
    );
    expect(stored(db)).toEqual(before);
  });

  it("아무것도 바뀌지 않은 저장은 되돌려도 아무것도 쓰지 않는다", async () => {
    const db = fake({ journeys: [journeyRow({ stage: "decided", decision: "hold", decidedAt: at(DAY), followUpAt: at("2026-12-28") })] });
    const { handlers } = app();
    const found = await foundOf(db, "answer");
    const saved = await save(db, handlers.answer, found, { result: "hold" });
    expect(saved).toEqual({ on: "journey", bucketKey: "b1", version: 1, eventId: null });
    const before = stored(db);
    await undo(db, handlers.answer, found, saved);
    expect(stored(db)).toEqual(before);
  });

  it("다시 볼 날 — 그날 9시로 적고, 되돌리면 비운다", async () => {
    const db = fake({ journeys: [journeyRow(GUIDED)] });
    const { followUp } = app();
    const found = await foundOf(db, "answer");
    const before = valuesOf(db.consultingPolicyJourney.rows);

    const saved = await save(db, followUp, found, { date: "2026-12-28" });
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "guided", followUpAt: at("2026-12-28") });

    await undo(db, followUp, found, saved);
    expect(valuesOf(db.consultingPolicyJourney.rows)).toEqual(before);
  });

  it("정한 시각 · 전화를 안 받음 · 막힘을 단계 기록에 가려 적는다", async () => {
    const written = async (values: DutyValues, action: DutyAction) => {
      const db = fake({ journeys: [journeyRow(GUIDED)] });
      const { followUp } = app();
      await save(db, followUp, await foundOf(db, "answer"), values, action);
      const { stage, followUpAt } = db.consultingPolicyJourney.rows[0]!;
      const { action: moved, memo } = db.consultingPolicyJourneyEvent.rows.at(-1)!;
      return { stage, followUpAt, moved, memo };
    };
    const date = "2026-12-28";
    const guided = { stage: "guided", followUpAt: at(date) };
    expect(await written({ date, time: "14:30" }, "delay")).toEqual({ stage: "guided", followUpAt: new Date(`${date}T14:30:01+09:00`), moved: "delay", memo: "" });
    expect(await written({ date }, "missed")).toEqual({ ...guided, moved: "missed", memo: "" });
    expect(await written({ date, reason: "ask_lead", memo: "약정을 망설임" }, "blocked")).toEqual({
      ...guided,
      moved: "stuck",
      memo: `${BLOCK_WHYS.ask_lead}\n약정을 망설임`,
    });
  });

  it("단계 줄의 판 번호가 그사이 올랐으면 저장하지 않는다", async () => {
    const db = fake({ journeys: [journeyRow(GUIDED)] });
    const { handlers, afters } = app();
    const found = await foundOf(db, "answer");
    db.consultingPolicyJourney.rows[0]!.version = 2;
    const before = stored(db);
    await expect(save(db, handlers.answer, found, { result: "go" })).rejects.toMatchObject({ status: 409 });
    expect(stored(db)).toEqual(before);
    expect(afters).toEqual([]);
  });
});

describe("결과", () => {
  const applied = () => fake({ journeys: [journeyRow(APPLIED)], outcomes: [outcomeRow({ appliedAt: "2026-12-03", ...LINKED })] });

  it.each([
    ["approved", { stage: "selected", selectedAt: TODAY }],
    ["dropped", { stage: "failed", failedAt: TODAY }],
  ])("정책이 있는 줄의 %s 는 단계 줄과 성과 줄을 함께 바꾼다", async (result, after) => {
    const db = applied();
    const { handlers, afters } = app();
    const found = await foundOf(db, "review");
    const before = { journeys: valuesOf(db.consultingPolicyJourney.rows), outcomes: liveOutcomes(db) };

    const saved = await save(db, handlers.review, found, { result });
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "closed", result });
    expect(db.customerOutcome.rows[0]).toMatchObject(after);
    expect(afters).toEqual([{ bucketKey: "b1", outcomeIds: ["o1"] }]);
    expect(await kindsOf(db)).not.toContain("review");

    await undo(db, handlers.review, found, saved);
    expect({ journeys: valuesOf(db.consultingPolicyJourney.rows), outcomes: liveOutcomes(db) }).toEqual(before);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
    expect(afters.at(-1)).toEqual({ bucketKey: "b1", outcomeIds: ["o1"] });
  });

  it("정책이 있는 줄의 탈락은 정책 작업판에서 적는다", async () => {
    const db = applied();
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = stored(db);
    await expect(save(db, handlers.review, found, { result: "rejected" })).rejects.toThrow("탈락한 이유는 정책 작업판에서 적어 주세요.");
    expect(stored(db)).toEqual(before);
  });

  const alone = (failures?: Row[]) => fake({ outcomes: [outcomeRow({ appliedAt: "2026-12-03" })], failures });

  it.each([
    ["approved", { stage: "selected", selectedAt: TODAY }, []],
    ["rejected", { stage: "failed", failedAt: TODAY }, []],
    ["dropped", { stage: "failed", failedAt: TODAY }, [{ outcomeId: "o1", category: "gaveup", notifiedAt: TODAY }]],
  ])("성과 줄만 있는 %s 는 성과 줄을 바꾸고 되돌리면 그대로 돌아온다", async (result, after, failures) => {
    const db = alone();
    const { handlers, afters } = app();
    const found = await foundOf(db, "review");
    const before = liveOutcomes(db);

    const saved = await save(db, handlers.review, found, { result });
    expect(db.customerOutcome.rows[0]).toMatchObject(after);
    expect(db.customerOutcomeFailure.rows).toMatchObject(failures);
    expect(afters).toEqual([{ bucketKey: null, outcomeIds: ["o1"] }]);
    expect(await kindsOf(db)).not.toContain("review");

    await undo(db, handlers.review, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
  });

  const old = {
    id: "f0",
    outcomeId: "o1",
    category: "gaveup",
    said: "서류를 못 냄",
    channel: "phone",
    files: [{ uploadId: "upload-0001", fileName: "통보.pdf" }],
    notifiedAt: "2026-11-02",
    recordedById: "u2",
    recordedByName: "이담당",
  };

  it("앞에 적은 안 된 이유가 있으면 파일을 남기고, 되돌리면 앞 이유로 돌아간다", async () => {
    const db = alone([old]);
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = valuesOf(db.customerOutcomeFailure.rows);

    const saved = await save(db, handlers.review, found, { result: "dropped" });
    expect(db.customerOutcomeFailure.rows[0]).toMatchObject({ said: old.said, files: old.files, notifiedAt: TODAY, recordedById: "u1" });

    await undo(db, handlers.review, found, saved);
    expect(valuesOf(db.customerOutcomeFailure.rows)).toEqual(before);
  });

  it("안 된 이유가 읽은 뒤에 바뀌었으면 덮어쓰지 않는다", async () => {
    const db = alone([old]);
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const read = db.customerOutcomeFailure.findUnique;
    let reads = 0;
    db.customerOutcomeFailure.findUnique = async (args) => {
      const row = await read(args);
      if ((reads += 1) === 1) Object.assign(db.customerOutcomeFailure.rows[0]!, { version: 2, said: "그사이 고침" });
      return row;
    };
    await expect(save(db, handlers.review, found, { result: "dropped" })).rejects.toMatchObject({ status: 409 });
    expect(db.customerOutcomeFailure.rows).toMatchObject([{ version: 2, said: "그사이 고침" }]);
  });

  const journeyValues = (db: Db) => valuesOf(db.consultingPolicyJourney.rows);

  it.each([
    ["approved", { stage: "selected", selectedAt: TODAY }],
    ["dropped", { stage: "failed", failedAt: TODAY }],
  ])("신청한 기록이 단계 줄에만 있는 %s 는 결과를 담은 성과 줄을 만들고, 되돌리면 지운다", async (result, made) => {
    const db = fake({ journeys: [journeyRow(APPLIED)] });
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = journeyValues(db);

    const saved = await save(db, handlers.review, found, { result });
    expect(liveOutcomes(db)).toMatchObject([{ ...made, policyName: "청년 창업 자금", ...LINKED }]);
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "closed", result });

    await undo(db, handlers.review, found, saved);
    expect(liveOutcomes(db)).toEqual([]);
    expect(journeyValues(db)).toEqual(before);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
  });

  it("같은 정책에 신청 기록이 둘이면 줄이 가리키는 기록에 결과를 적는다", async () => {
    const db = fake({
      journeys: [journeyRow(APPLIED)],
      outcomes: [outcomeRow({ appliedAt: "2026-12-03", ...LINKED }), outcomeRow({ id: "o2", appliedAt: "2026-12-05", ...LINKED })],
    });
    const { handlers } = app();
    const found = await foundOf(db, "review");
    expect(found.line.ref).toEqual({ kind: "outcome", id: "o1" });

    await save(db, handlers.review, found, { result: "approved" });
    expect(db.customerOutcome.rows.map((row) => row.stage)).toEqual(["selected", "applied"]);
  });

  const behind = () =>
    fake({
      journeys: [journeyRow({ ...APPLIED, stage: "decided", appliedAt: null })],
      outcomes: [outcomeRow({ appliedAt: "2026-12-03", ...LINKED })],
    });

  it.each([
    ["approved", { stage: "selected", selectedAt: TODAY }],
    ["dropped", { stage: "failed", failedAt: TODAY }],
  ])("단계가 신청 앞에 멈춘 건의 %s 는 성과 줄을 적고 단계 줄이 따라온다", async (result, after) => {
    const db = behind();
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = liveOutcomes(db);

    const saved = await save(db, handlers.review, found, { result });
    expect(db.customerOutcome.rows[0]).toMatchObject(after);
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "closed", result });

    await undo(db, handlers.review, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
    expect(db.customerOutcomeFailure.rows).toEqual([]);
    // 단계 줄은 성과 줄의 요약이라 「신청」 성과 줄에 맞는 자리가 된다.
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "applied", result: null });
  });

  it("이미 선정으로 닫힌 건의 남은 신청 기록은 그 기록만 고치고, 되돌리면 그대로 돌아온다", async () => {
    const db = fake({
      journeys: [journeyRow(WON)],
      outcomes: [
        outcomeRow({ appliedAt: "2026-12-03", ...LINKED }),
        outcomeRow({ id: "o2", stage: "selected", appliedAt: "2026-12-03", selectedAt: DAY, ...LINKED }),
      ],
    });
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = { journeys: journeyValues(db), outcomes: liveOutcomes(db) };

    const saved = await save(db, handlers.review, found, { result: "dropped" });
    expect(db.customerOutcome.rows.map((row) => row.stage)).toEqual(["failed", "selected"]);
    expect(journeyValues(db)).toEqual(before.journeys);

    await undo(db, handlers.review, found, saved);
    expect({ journeys: journeyValues(db), outcomes: liveOutcomes(db) }).toEqual(before);

    // 탈락 사유와 뽑힘 금액도 o1 만 고치고 o2·단계 줄은 그대로 둔다.
    const found2 = await foundOf(db, "review");
    const rejected = await save(db, handlers.review, found2, { result: "rejected", reason: "score", memo: "점수 부족" });
    expect(db.customerOutcome.rows.map((row) => row.stage)).toEqual(["failed", "selected"]);
    expect(db.customerOutcomeFailure.rows[0]).toMatchObject({ outcomeId: "o1", category: "score", said: "점수 부족" });
    expect(journeyValues(db)).toEqual(before.journeys);
    await undo(db, handlers.review, found2, rejected);
    expect({ journeys: journeyValues(db), outcomes: liveOutcomes(db) }).toEqual(before);

    const found3 = await foundOf(db, "review");
    const won = await save(db, handlers.review, found3, { result: "approved", amount: "15000000" });
    expect(db.customerOutcome.rows[0]).toMatchObject({ id: "o1", stage: "selected", amount: BigInt(15_000_000) });
    expect(db.customerOutcome.rows[1]).toMatchObject({ id: "o2", stage: "selected", selectedAt: DAY });
    expect(journeyValues(db)).toEqual(before.journeys);
    await undo(db, handlers.review, found3, won);
    expect({ journeys: journeyValues(db), outcomes: liveOutcomes(db) }).toEqual(before);
  });

  it("모르는 결과 값은 받지 않는다", async () => {
    const db = alone();
    const { handlers } = app();
    const found = await foundOf(db, "review");
    const before = stored(db);
    await expect(save(db, handlers.review, found, { result: "go" })).rejects.toMatchObject({ status: 400 });
    expect(stored(db)).toEqual(before);
  });
});

describe("약정 · 보증과 수령", () => {
  const selected = (over: Row = {}) => fake({ outcomes: [outcomeRow({ stage: "selected", selectedAt: "2026-12-10", ...over })] });
  const guaranteed = (over: Row = {}) => fake({ outcomes: [outcomeRow({ stage: "guaranteed", guaranteedAt: "2026-12-10", amount: SUM, ...over })] });

  it("약정 · 보증 — 성과 줄이 있으면 보증 완료로 옮긴다", async () => {
    const db = selected();
    const { handlers, afters } = app();
    const found = await foundOf(db, "contract");
    const before = liveOutcomes(db);

    const saved = await save(db, handlers.contract, found, { date: DAY });
    expect(db.customerOutcome.rows[0]).toMatchObject({ stage: "guaranteed", guaranteedAt: DAY });
    expect(afters).toEqual([{ bucketKey: null, outcomeIds: ["o1"] }]);
    expect(await kindsOf(db)).not.toContain("contract");

    await undo(db, handlers.contract, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
  });

  it.each([
    ["정책자금", { kind: "fund", stage: "guaranteed", guaranteedAt: DAY }],
    ["무상지원금", { kind: "grant", stage: "selected", selectedAt: DAY }],
  ])("선정만 적힌 %s 건은 이 정책에 이은 성과 줄을 만든다", async (category, made) => {
    const db = fake({ journeys: [journeyRow(WON)], category });
    const { handlers, afters } = app();
    const found = await foundOf(db, "contract");

    const before = valuesOf(db.consultingPolicyJourney.rows);

    const saved = await save(db, handlers.contract, found, { date: DAY });
    expect(liveOutcomes(db)).toMatchObject([{ ...made, policyName: "청년 창업 자금", companyName: NAME, customerKey: KEY, ...LINKED }]);
    expect(afters).toEqual([{ bucketKey: "b1", outcomeIds: ["o-1"] }]);
    const after = await kindsOf(db);
    // 정책자금은 보증까지 끝나 약정 줄이 사라지고, 무상지원금은 선정 알리기 줄과 수령 확인 줄이 이어진다.
    if (category === "정책자금") expect(after).not.toContain("contract");
    else expect(after).toEqual(expect.arrayContaining(["contract", "received"]));

    await undo(db, handlers.contract, found, saved);
    expect(liveOutcomes(db)).toEqual([]);
    expect(valuesOf(db.consultingPolicyJourney.rows)).toEqual(before);
    expect(await kindsOf(db)).toContain("contract");
  });

  it("선정만 적힌 보증 상품은 보증 성과로 만든다", async () => {
    const bucketKey = "canon:kodit-startup";
    const db = fake({ journeys: [journeyRow({ ...WON, bucketKey })], products: [productRecord({ customerKey: KEY })] });
    const { handlers, afters } = app();
    await save(db, handlers.contract, await foundOf(db, "contract"), { date: DAY });
    expect(liveOutcomes(db)).toMatchObject([{ kind: "guarantee", stage: "guaranteed", guaranteedAt: DAY, bucketKey }]);
    expect(afters).toEqual([{ bucketKey, outcomeIds: ["o-1"] }]);
  });

  it("긴 정책 이름은 200자까지만 성과 줄에 적는다", async () => {
    const db = fake({ journeys: [journeyRow({ ...WON, title: "가".repeat(250) })] });
    const { handlers } = app();
    await save(db, handlers.contract, await foundOf(db, "contract"), { date: DAY });
    expect(db.customerOutcome.rows.map((row) => row.policyName)).toEqual(["가".repeat(200)]);
  });

  it("분야로 종류를 정할 수 없으면 만들지 않는다", async () => {
    const db = fake({ journeys: [journeyRow(WON)], category: "기타" });
    const { handlers } = app();
    const found = await foundOf(db, "contract");
    const before = stored(db);
    await expect(save(db, handlers.contract, found, { date: DAY })).rejects.toThrow(
      "지원 종류를 알 수 없습니다. 고객사 상세의 성과 탭에서 결과를 먼저 적어 주세요.",
    );
    expect(stored(db)).toEqual(before);
  });

  it("만들 수 없는 종류면 403", async () => {
    const db = fake({ journeys: [journeyRow(WON)] });
    const { handlers } = app({ useKind: () => false });
    const found = await foundOf(db, "contract");
    const before = stored(db);
    await expect(save(db, handlers.contract, found, { date: DAY })).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(before);
  });

  it("지정된 계정만 다루는 종류의 성과 줄은 고치지 않는다", async () => {
    const db = guaranteed();
    const { handlers, afters } = app({ useKind: (kind) => kind !== "fund" });
    const found = await foundOf(db, "received");
    const before = stored(db);
    await expect(save(db, handlers.received, found, { date: DAY })).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(before);
    expect(afters).toEqual([]);
  });

  it("저장한 뒤 종류 지정이 풀리면 되돌리지도 못한다", async () => {
    const db = guaranteed();
    const found = await foundOf(db, "received");
    const saved = await save(db, app().handlers.received, found, { date: DAY });
    const before = stored(db);
    const { handlers, afters } = app({ useKind: () => false });
    await expect(undo(db, handlers.received, found, saved)).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(before);
    expect(afters).toEqual([]);
  });

  it("수령 — 수령 완료로 옮기고, 되돌리면 그대로 돌아온다", async () => {
    const db = guaranteed();
    const { handlers, afters } = app();
    const found = await foundOf(db, "received");
    const before = liveOutcomes(db);

    const saved = await save(db, handlers.received, found, { date: DAY });
    expect(db.customerOutcome.rows[0]).toMatchObject({ stage: "received", receivedAt: DAY, amount: SUM });
    expect(JSON.stringify(saved)).not.toContain(String(SUM));
    expect(afters).toEqual([{ bucketKey: null, outcomeIds: ["o1"] }]);
    expect(await kindsOf(db)).not.toContain("received");

    await undo(db, handlers.received, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
  });

  it("인증은 선정에서 끝나 입금 확인이 없다", async () => {
    expect(await kindsOf(selected({ kind: "cert", amount: null }))).not.toContain("received");
  });

  it("기타는 금액이 없으면 돈이 나오지 않는 지원을 닫는 법을 알려 주고, 0 을 적으면 끝난다", async () => {
    const db = selected({ kind: "other", amount: null });
    const { handlers } = app();
    const before = stored(db);
    await expect(save(db, handlers.received, await foundOf(db, "received"), { date: DAY })).rejects.toThrow(
      "받은 금액이 없습니다. 고객사 상세의 성과 탭에서 금액과 수령일을 함께 적어 주세요. 돈이 나오지 않는 지원이면 단계는 그대로 두고 금액에 0 을 적어 주세요.",
    );
    expect(stored(db)).toEqual(before);
    db.customerOutcome.rows[0]!.amount = BigInt(0);
    expect(await kindsOf(db)).not.toContain("received");
  });

  it("받은 금액이 없으면 성과 탭으로 보낸다", async () => {
    const db = guaranteed({ amount: null });
    const { handlers, afters } = app();
    const found = await foundOf(db, "received");
    const before = stored(db);
    // 돈이 나오는 자금에는 0 을 적으라는 말을 붙이지 않는다.
    await expect(save(db, handlers.received, found, { date: DAY })).rejects.toThrow(
      /^받은 금액이 없습니다\. 고객사 상세의 성과 탭에서 금액과 수령일을 함께 적어 주세요\.$/,
    );
    expect(stored(db)).toEqual(before);
    expect(afters).toEqual([]);
  });

  it("그사이 고친 성과 줄은 저장하지도 되돌리지도 않는다", async () => {
    const db = guaranteed();
    const { handlers } = app();
    const found = await foundOf(db, "received");
    const row = db.customerOutcome.rows[0]!;

    row.version = 4;
    const before = stored(db);
    await expect(save(db, handlers.received, found, { date: DAY })).rejects.toMatchObject({ status: 409 });
    expect(stored(db)).toEqual(before);

    row.version = 3;
    const saved = await save(db, handlers.received, found, { date: DAY });
    row.version = 5;
    const after = stored(db);
    await expect(undo(db, handlers.received, found, saved)).rejects.toMatchObject({ status: 409 });
    expect(stored(db)).toEqual(after);
  });
});

describe("나눠 들어온 지원금", () => {
  const FULL = Number(SUM);
  const LEFT = 234_000;
  const PART = FULL - LEFT;
  const waiting = (over: Row = {}) =>
    fake({ outcomes: [outcomeRow({ stage: "guaranteed", appliedAt: "2026-11-20", selectedAt: "2026-12-01", guaranteedAt: "2026-12-10", amount: SUM, ...over })] });
  const take = async (db: Db, amount: number, made = app()) => {
    const found = await foundOf(db, "received");
    return { found, made, saved: await save(db, made.handlers.received, found, { date: DAY, amount: String(amount) }) };
  };

  it("받은 만큼은 입금으로, 남은 금액은 같은 고객과 정책의 새 기다리는 줄로 나눈다", async () => {
    const db = waiting({ customerKey: OLD_KEY, companyName: `(주)${NAME}`, ...LINKED });
    db.consultingPolicyJourney.rows.push(journeyRow({ ...WON, customerKey: OLD_KEY, ownerName: NAME }));
    const { made } = await take(db, PART);
    const [first, rest] = db.customerOutcome.rows;
    expect(first).toMatchObject({ stage: "received", receivedAt: DAY, amount: BigInt(PART) });
    expect(rest).toMatchObject({
      ...{ customerKey: OLD_KEY, companyName: `(주)${NAME}`, kind: "fund", policyName: "성장 자금", stage: "guaranteed", ...LINKED },
      ...{ appliedAt: "2026-11-20", selectedAt: "2026-12-01", guaranteedAt: "2026-12-10", receivedAt: null, amount: BigInt(LEFT) },
      memo: "나눠 들어오는 지원금의 남은 금액",
    });
    expect(made.afters.flatMap((one) => one.outcomeIds).sort()).toEqual([first!.id, rest!.id].sort());
  });

  it("들어온 돈의 성공보수 청구와 남은 돈의 입금 확인이 함께 열린다", async () => {
    const db = waiting();
    await take(db, PART);
    const lines = linesOf(await factsOf(db));
    const refOf = (kind: string) => lines.filter((line) => line.kind === kind).map((line) => line.ref?.id);
    expect([refOf("invoice"), refOf("received")]).toEqual([["o1"], [db.customerOutcome.rows[1]!.id]]);
  });

  it("정책에 이은 돈은 남은 줄이 같은 할 일 번호로 나오고, 판 번호가 달라 같은 화면에서 두 번 적지 못한다", async () => {
    const db = waiting(LINKED);
    db.consultingPolicyJourney.rows.push(journeyRow(WON));
    const { found } = await take(db, PART);
    const again = await foundOf(db, "received");
    expect(again.line.id).toBe(found.line.id);
    expect(again.line.version).not.toBe(found.line.version);
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "closed", result: "approved" });
    await take(db, LEFT);
    expect(await kindsOf(db)).not.toContain("received");
    expect(db.customerOutcome.rows.map((row) => [row.stage, Number(row.amount)])).toEqual([
      ["received", PART],
      ["received", LEFT],
    ]);
  });

  it("되돌리면 나눈 줄이 없어지고 처음 금액으로 돌아온다", async () => {
    const db = waiting();
    const before = liveOutcomes(db);
    const { found, made, saved } = await take(db, PART);
    made.afters.length = 0;
    await undo(db, made.handlers.received, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
    expect(made.afters).toEqual([{ bucketKey: null, outcomeIds: ["o1", db.customerOutcome.rows[1]!.id] }]);
  });

  it("남은 줄을 그사이 고쳤으면 되돌리지 않는다", async () => {
    const db = waiting();
    const { found, made, saved } = await take(db, PART);
    (db.customerOutcome.rows[1]!.version as number) += 1;
    const before = stored(db);
    await expect(undo(db, made.handlers.received, found, saved)).rejects.toMatchObject({ status: 409 });
    expect(stored(db)).toEqual(before);
  });

  it.each([
    ["다 들어온", FULL, SUM],
    ["더 들어온", FULL + 1, SUM],
    ["금액을 몰랐던", 7_000_000, null],
  ])("%s 돈은 적은 금액으로 끝나고, 되돌리면 앞 금액으로 돌아온다", async (_name, amount, was) => {
    const db = waiting({ amount: was });
    const before = liveOutcomes(db);
    const { found, made, saved } = await take(db, amount);
    expect(db.customerOutcome.rows).toHaveLength(1);
    expect(db.customerOutcome.rows[0]).toMatchObject({ stage: "received", receivedAt: DAY, amount: BigInt(amount) });
    await undo(db, made.handlers.received, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
  });

  it("선정에서 바로 돈이 나오는 지원금도 선정에서 기다리는 줄로 나눈다", async () => {
    const db = waiting({ kind: "grant", stage: "selected", guaranteedAt: null });
    await take(db, PART);
    expect(db.customerOutcome.rows[1]).toMatchObject({ kind: "grant", stage: "selected", selectedAt: "2026-12-01", guaranteedAt: null, amount: BigInt(LEFT) });
    expect(await kindsOf(db)).toContain("received");
  });

  it("지정된 계정만 다루는 종류는 금액을 적어도 고치지 않는다", async () => {
    const db = waiting();
    const before = stored(db);
    await expect(take(db, PART, app({ useKind: () => false }))).rejects.toMatchObject({ status: 403 });
    expect(stored(db)).toEqual(before);
  });
});

describe("청구와 입금", () => {
  const received = () => fake({ outcomes: [outcomeRow({ stage: "received", receivedAt: "2026-12-10", amount: SUM })] });
  const unpaid = () => fake({ claims: [claim("m0", { paidAt: "2026-11-02", paidAmount: Number(SUM) }), claim("m1")] });

  it("청구 — 청구 줄을 더하고, 되돌리면 없앤다", async () => {
    const db = received();
    const { handlers, afters } = app();
    const found = await foundOf(db, "invoice");

    const saved = await save(db, handlers.invoice, found, { date: DAY });
    expect(db.customerContractTerms.rows).toMatchObject([
      { customerKey: KEY, feeClaims: [{ claimedAt: DAY, amount: null, paidAt: null, paidAmount: null, memo: "성장 자금", outcomeId: db.customerOutcome.rows[0]!.id }] },
    ]);
    expect(await kindsOf(db)).not.toContain("invoice");
    expect(afters).toEqual([]);

    await undo(db, handlers.invoice, found, saved);
    expect(db.customerContractTerms.rows).toEqual([]);
  });

  it("청구할 차례에 이미 들어온 돈 — 정책에 이은 줄도 그 정책 이름이 입금 줄에 남는다", async () => {
    const db = fake({ journeys: [journeyRow(WON)], outcomes: [outcomeRow({ stage: "received", receivedAt: "2026-12-10", amount: SUM, ...LINKED })] });
    const { handlers } = app();
    const found = await foundOf(db, "invoice");
    await save(db, handlers.paid, found, { date: DAY, amount: "100000" });
    expect(db.customerContractTerms.rows).toMatchObject([{ customerKey: KEY, feeClaims: [{ paidAt: DAY, memo: "청년 창업 자금" }] }]);
  });

  it("청구 — 적은 금액이 청구 줄에 남아 그만큼 받을 돈이 된다", async () => {
    const db = received();
    const { handlers } = app();
    await save(db, handlers.invoice, await foundOf(db, "invoice"), { date: DAY, amount: "2500000" });
    expect(db.customerContractTerms.rows).toMatchObject([{ feeClaims: [{ claimedAt: DAY, amount: 2_500_000 }] }]);
    expect(dutyMoneyOf(await foundOf(db, "paid"))).toMatchObject({ fee: 2_500_000, paid: null });
  });

  it("청구 — 받은 자금이 둘이면 누른 자금만 끝나고, 남은 줄의 판 번호가 바뀐다", async () => {
    const db = fake({
      outcomes: [
        outcomeRow({ id: "a", policyName: "첫 자금", stage: "received", receivedAt: "2026-12-10", amount: SUM }),
        outcomeRow({ id: "b", policyName: "둘째 자금", stage: "received", receivedAt: "2026-12-20", amount: SUM }),
      ],
    });
    const { handlers } = app();
    const invoices = async () => linesOf(await factsOf(db)).filter((line) => line.kind === "invoice");
    const [first, second] = await invoices();
    expect([first?.ref?.id, second?.ref?.id]).toEqual(["a", "b"]);

    const found = { ...(await foundOf(db, "invoice")), line: first! };
    const saved = await save(db, handlers.invoice, found, { date: "2026-12-23" });
    const left = await invoices();
    expect(left.map((line) => line.ref?.id)).toEqual(["b"]);
    expect(left[0]!.version).not.toBe(second!.version);

    await undo(db, handlers.invoice, found, saved);
    expect((await invoices()).map((line) => line.ref?.id)).toEqual(["a", "b"]);
  });

  it("입금 — 받은 날을 적고, 되돌리면 청구 줄이 그대로 돌아온다", async () => {
    const db = unpaid();
    const { handlers } = app();
    const found = await foundOf(db, "paid");
    const before = valuesOf(db.customerContractTerms.rows);

    const saved = await save(db, handlers.paid, found, { date: DAY });
    expect(db.customerContractTerms.rows[0]!.feeClaims).toEqual([
      claim("m0", { paidAt: "2026-11-02", paidAmount: Number(SUM) }),
      claim("m1", { paidAt: DAY, paidAmount: Number(SUM) }),
    ]);
    expect(await kindsOf(db)).not.toContain("paid");

    await undo(db, handlers.paid, found, saved);
    expect(valuesOf(db.customerContractTerms.rows)).toEqual(before);
  });

  it("입금 — 덜 들어오면 할 일이 남고, 다음에 적은 금액을 더해 다 들어오면 끝난다", async () => {
    const db = unpaid();
    const { handlers } = app();
    const first = await foundOf(db, "paid");
    await save(db, handlers.paid, first, { date: "2026-12-20", amount: "1000000" });
    const second = await foundOf(db, "paid");
    expect(dutyMoneyOf(second)).toMatchObject({ fee: Number(SUM), paid: 1_000_000 });
    // 같은 화면에서 두 번 누르면 판 번호가 달라 저장되지 않는다.
    expect([second.line.id, second.line.version !== first.line.version]).toEqual([first.line.id, true]);

    const before = valuesOf(db.customerContractTerms.rows);
    const saved = await save(db, handlers.paid, second, { date: DAY, amount: String(Number(SUM) - 1_000_000) });
    expect(db.customerContractTerms.rows[0]!.feeClaims).toMatchObject([{ id: "m0" }, { id: "m1", paidAt: DAY, paidAmount: Number(SUM) }]);
    expect(await kindsOf(db)).not.toContain("paid");
    await undo(db, handlers.paid, second, saved);
    expect(valuesOf(db.customerContractTerms.rows)).toEqual(before);
  });

  it("입금 — 정산에 이어진 성과도 덜 들어오면 남고, 다음에는 들어온 돈에 더한다", async () => {
    const tier = { id: "t1", 총액: String(SUM), 수령일: "2026-12-10", 정산일: "", 성공보수총액: "2,500,000" };
    const tiers = [{ ...tier }];
    const db = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-10", amount: SUM })],
      links: [{ outcomeId: "o1", entryId: "e1", tierId: "t1", status: "active" }],
      entries: [{ id: "e1", tiers }],
    });
    const { handlers } = app();
    const first = await foundOf(db, "paid");
    expect(dutyMoneyOf(first)).toMatchObject({ fee: 2_500_000, paid: null });
    await save(db, handlers.paid, first, { date: "2026-12-20", amount: "1000000" });
    const second = await foundOf(db, "paid");
    expect(dutyMoneyOf(second)).toMatchObject({ fee: 2_500_000, paid: 1_000_000 });
    await save(db, handlers.paid, second, { date: DAY, amount: "1500000" });
    expect(db.customerContractTerms.rows[0]!.feeClaims).toMatchObject([{ outcomeId: "o1", claimedAt: null, amount: 2_500_000, paidAt: DAY, paidAmount: 2_500_000 }]);
    expect(await kindsOf(db)).not.toContain("paid");
    expect(tiers).toEqual([tier]);
  });

  it.each([["청구 기록이 없는 고객", undefined], ["다른 성과의 청구가 있는 고객", [claim("m0", { outcomeId: "o0", paidAt: "2026-11-02", paidAmount: Number(SUM) })]]])(
    "정산에 이어진 성과의 입금(%s) — 성과 쪽에만 받은 날을 적고, 되돌리면 그대로 돌아온다",
    async (_label, claims) => {
      const tiers = [{ id: "t1", 정산일: "" }];
      const db = fake({
        outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-10", amount: SUM })],
        links: [{ outcomeId: "o1", entryId: "e1", tierId: "t1", status: "active" }],
        entries: [{ id: "e1", tiers }],
        claims,
      });
      const { handlers } = app();
      const before = valuesOf(db.customerContractTerms.rows);
      const found = await foundOf(db, "paid");
      expect(found.line).toMatchObject({ reason: "settle_unpaid", ref: { kind: "outcome", id: "o1" } });

      const saved = await save(db, handlers.paid, found, { date: DAY });
      const lines = db.customerContractTerms.rows[0]!.feeClaims as Row[];
      expect(lines.slice(0, -1)).toEqual(claims ?? []);
      expect(lines.at(-1)).toMatchObject({ claimedAt: null, amount: null, paidAt: DAY, paidAmount: null, memo: "성장 자금", outcomeId: "o1" });
      expect(tiers).toEqual([{ id: "t1", 정산일: "" }]);
      expect(await kindsOf(db)).not.toContain("paid");
      expect(await kindsOf(db)).not.toContain("invoice");

      await undo(db, handlers.paid, found, saved);
      expect(valuesOf(db.customerContractTerms.rows)).toEqual(before);
      expect(await kindsOf(db)).toContain("paid");
    },
  );
});

describe("빠진 기록 채우기", () => {
  it.each([
    ["no_date", { stage: "received", amount: SUM }, { stage: "received", receivedAt: DAY }],
    ["no_stage", { stage: "applied", appliedAt: "2026-12-01", selectedAt: "2026-12-10" }, { stage: "selected", selectedAt: DAY }],
    ["no_stage", { stage: "applied", appliedAt: "2026-12-01", selectedAt: "2026-12-05", failedAt: "2026-12-10" }, { stage: "failed", failedAt: DAY }],
  ])("%s — 채우고, 되돌리면 그대로 돌아온다", async (reason, over, after) => {
    const db = fake({ outcomes: [outcomeRow(over)] });
    const { handlers } = app();
    const found = await foundOf(db, "fill");
    expect(found.line.reason).toBe(reason);
    const before = liveOutcomes(db);

    const saved = await save(db, handlers.fill, found, { date: DAY });
    expect(db.customerOutcome.rows[0]).toMatchObject(after);
    expect(await kindsOf(db)).not.toContain("fill");

    await undo(db, handlers.fill, found, saved);
    expect(liveOutcomes(db)).toEqual(before);
  });

  it("날짜가 적힌 단계가 하나도 없으면 성과 탭으로 보낸다", async () => {
    const db = fake({ outcomes: [outcomeRow({ stage: "" })] });
    const { handlers } = app();
    const found = await foundOf(db, "fill");
    const before = stored(db);
    await expect(save(db, handlers.fill, found, { date: DAY })).rejects.toThrow("고객사 상세의 성과 탭에서 단계를 골라 주세요.");
    expect(stored(db)).toEqual(before);
  });
});

describe("정책에 이은 성과 줄을 적으면 단계 줄이 따라온다", () => {
  const linked = (over: Row, stage: Partial<JourneyCaseRow> = APPLIED) =>
    fake({ journeys: [journeyRow(stage)], outcomes: [outcomeRow({ amount: SUM, ...LINKED, ...over })] });
  const both = (db: Db) => ({ journeys: valuesOf(db.consultingPolicyJourney.rows), outcomes: liveOutcomes(db) });

  it.each<[string, "contract" | "received" | "fill", Row]>([
    ["약정 · 보증", "contract", { stage: "selected", selectedAt: "2026-12-10" }],
    ["수령", "received", { stage: "guaranteed", guaranteedAt: "2026-12-10" }],
    ["빠진 기록", "fill", { stage: "applied", appliedAt: "2026-12-03", selectedAt: "2026-12-10" }],
  ])("%s — 신청에 멈춘 단계 줄이 선정으로 닫힌다", async (_name, kind, outcome) => {
    const db = linked(outcome);
    const { handlers } = app();
    await save(db, handlers[kind], await foundOf(db, kind), { date: DAY });
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "closed", result: "approved" });
  });

  it("되돌린 성과 줄이 다시 「신청」이면 단계 줄도 돌아온다", async () => {
    const db = linked({ stage: "applied", appliedAt: "2026-12-03", selectedAt: "2026-12-10" });
    const { handlers } = app();
    const found = await foundOf(db, "fill");
    const before = both(db);
    const saved = await save(db, handlers.fill, found, { date: DAY });
    await undo(db, handlers.fill, found, saved);
    expect(both(db)).toEqual(before);
  });

  it("단계 줄이 이미 맞으면 저장해도 되돌려도 그대로다", async () => {
    const db = linked({ stage: "selected", selectedAt: "2026-12-10" }, WON);
    const { handlers } = app();
    const found = await foundOf(db, "contract");
    const before = both(db);
    const saved = await save(db, handlers.contract, found, { date: DAY });
    expect(both(db).journeys).toEqual(before.journeys);
    await undo(db, handlers.contract, found, saved);
    expect(both(db)).toEqual(before);
  });
});

describe("성과를 저장할 권한", () => {
  const SEEDS: [string, "review" | "contract" | "received" | "invoice" | "paid" | "fill", Seed, DutyValues][] = [
    ["review", "review", { outcomes: [outcomeRow({ appliedAt: "2026-12-03" })] }, { result: "approved" }],
    ["contract", "contract", { journeys: [journeyRow(WON)] }, { date: DAY }],
    ["received", "received", { outcomes: [outcomeRow({ stage: "guaranteed", guaranteedAt: "2026-12-10", amount: SUM })] }, { date: DAY }],
    ["invoice", "invoice", { outcomes: [outcomeRow({ stage: "received", receivedAt: "2026-12-10", amount: SUM })] }, { date: DAY }],
    ["paid", "paid", { claims: [claim("m1")] }, { date: DAY }],
    ["fill", "fill", { outcomes: [outcomeRow({ stage: "received", amount: SUM })] }, { date: DAY }],
  ];

  it.each(SEEDS)("%s 는 권한이 없으면 403 이고 아무것도 쓰지 않는다", async (kind, handler, seed, values) => {
    const db = fake(seed);
    const { handlers, afters } = app({ saveOutcome: false });
    const found = await foundOf(db, kind);
    const before = stored(db);
    await expect(save(db, handlers[handler], found, values)).rejects.toMatchObject({ status: 403, message: NO_PERMISSION });
    expect(stored(db)).toEqual(before);
    expect(afters).toEqual([]);
  });

  it.each(SEEDS)("%s 는 권한이 없으면 되돌리지 않는다", async (kind, handler, seed, values) => {
    const db = fake(seed);
    const found = await foundOf(db, kind);
    const saved = await save(db, app().handlers[handler], found, values);
    const before = stored(db);
    await expect(undo(db, app({ saveOutcome: false }).handlers[handler], found, saved)).rejects.toMatchObject({
      status: 403,
      message: "성과를 저장할 권한이 없어 되돌릴 수 없습니다.",
    });
    expect(stored(db)).toEqual(before);
  });
});

describe("저장 통로와 함께", () => {
  it("담당 지정은 앱의 저장을 그대로 쓴다", () => {
    const { handlers, owner } = app();
    expect(handlers.owner).toBe(owner);
  });

  it("저장한 뒤 되돌리면 감사 기록만으로 돌아온다", async () => {
    const db = fake({ outcomes: [outcomeRow({ stage: "guaranteed", guaranteedAt: "2026-12-10", amount: SUM })] });
    const { handlers, followUp } = app();
    const found = await foundOf(db, "received");
    const before = liveOutcomes(db);
    const deps = {
      isDayOff,
      now: () => NOW,
      readCompany: async () => null,
      isAssigned: () => true,
      isAdmin: () => false,
      erpUserId: () => "u1",
      lineOf: async () => found,
      transaction: <T>(fn: (tx: Db["tx"]) => Promise<T>) => fn(db.tx),
      handlers,
      followUp,
    };
    const { id, version } = found.line;

    await expect(saveDuty({ id, version, action: "save", values: { date: DAY } }, ACTOR, deps)).resolves.toEqual({});
    expect(db.customerOutcome.rows[0]).toMatchObject({ stage: "received", receivedAt: DAY });
    expect(JSON.stringify(db.auditLog.rows.map((row) => row.metadata))).not.toContain(String(SUM));

    await saveDuty({ id, version, action: "undo", values: {} }, ACTOR, deps);
    expect(liveOutcomes(db)).toEqual(before);
  });

  it("금액 빈 손 청구와 합쳐진 계산서 줄에 입금을 적으면 새 줄을 더하지 않고 기존 손 청구를 계산서에 이어 고쳐 매출이 두 번 세지지 않는다", async () => {
    const bill = {
      id: "i1",
      bizno: "1112223333",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      item: "성공보수",
      supplyValue: BigInt(5_003_000),
      totalAmount: BigInt(5_503_300),
      status: "",
      paidAmount: BigInt(0),
      paidAt: null,
      createdAt: new Date("2026-12-12T00:00:00Z"),
    };
    const manual = claim("c1", {
      outcomeId: "o1",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: null,
      paidAmount: null,
      savedAt: "2026-12-10T01:00:00Z",
    });
    const db = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-01", amount: BigInt(50_000_000) })],
      claims: [manual],
    });
    db.clobeFeeInvoice.rows.push(bill);
    const { handlers } = app();
    const before = valuesOf(db.customerContractTerms.rows);
    const found = await foundOf(db, "paid");
    expect(found.line.ref).toEqual({ kind: "claim", id: "clobe:i1" });
    expect(dutyMoneyOf(found)).toMatchObject({ fee: 5_503_300, paid: null });

    const saved = await save(db, handlers.paid, found, { date: DAY, amount: "5503300" });
    const storedClaims = db.customerContractTerms.rows[0]!.feeClaims as Row[];
    expect(storedClaims).toHaveLength(1);
    expect(storedClaims[0]).toMatchObject({
      id: "c1",
      outcomeId: "o1",
      invoiceId: "i1",
      amount: 5_503_300,
      paidAt: DAY,
      paidAmount: 5_503_300,
    });
    expect(await kindsOf(db)).not.toContain("paid");

    // 뒤에 같은 날 받은 새 성과 o2 가 생겨도 c1 은 o1 에 그대로 묶여 있고 o2 는 청구할 일로 열린다.
    db.customerOutcome.rows.push({
      ...OUTCOME_DEFAULTS,
      ...outcomeRow({ id: "o2", stage: "received", receivedAt: "2026-12-11", amount: BigInt(50_000_000) }),
    });
    expect(await kindsOf(db)).toContain("invoice");
    expect(await kindsOf(db)).not.toContain("paid");

    await undo(db, handlers.paid, found, saved);
    expect(valuesOf(db.customerContractTerms.rows)).toEqual(before);
  });

  it("계산서 입금액이 동기화로 바뀌거나 합쳐진 손 청구가 다른 화면에서 바뀐 뒤 옛 판 번호로 부분 입금을 저장하면 409 로 막는다", async () => {
    const bill = {
      id: "i1",
      bizno: "1112223333",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      item: "성공보수",
      supplyValue: BigInt(5_003_000),
      totalAmount: BigInt(5_503_300),
      status: "",
      paidAmount: BigInt(0),
      paidAt: null as string | null,
      createdAt: new Date("2026-12-12T00:00:00Z"),
    };
    const manual = claim("c1", {
      outcomeId: "o1",
      claimedAt: "2026-12-10",
      amount: null,
      savedAt: "2026-12-10T01:00:00Z",
    });
    const db = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-01", amount: BigInt(50_000_000) })],
      claims: [manual],
    });
    db.clobeFeeInvoice.rows.push(bill);
    const { handlers, followUp } = app();
    const initial = await foundOf(db, "paid");
    expect(initial.line.ref).toEqual({ kind: "claim", id: "clobe:i1" });
    const deps = {
      isDayOff,
      now: () => NOW,
      readCompany: async () => null,
      isAssigned: () => true,
      isAdmin: () => false,
      erpUserId: () => "u1",
      lineOf: async () => await foundOf(db, "paid"),
      transaction: <T>(fn: (tx: Db["tx"]) => Promise<T>) => fn(db.tx),
      handlers,
      followUp,
    };

    // (1) 클로브 동기화로 300만 원이 먼저 반영된 상태에서 옛 판 번호로 300만 원을 다시 저장하면 409.
    bill.paidAmount = BigInt(3_000_000);
    bill.paidAt = "2026-12-20";
    await expect(
      saveDuty({ id: initial.line.id, version: initial.line.version, action: "save", values: { date: "2026-12-20", amount: "3000000" } }, ACTOR, deps),
    ).rejects.toMatchObject({ status: 409 });

    // (2) 계산서 입금액은 그대로인데 합쳐진 손 청구가 다른 화면에서 수정(version 증가)돼도 옛 판 번호는 409.
    bill.paidAmount = BigInt(0);
    bill.paidAt = null;
    db.customerContractTerms.rows[0]!.version = Number(db.customerContractTerms.rows[0]!.version) + 1;
    await expect(
      saveDuty({ id: initial.line.id, version: initial.line.version, action: "save", values: { date: "2026-12-20", amount: "3000000" } }, ACTOR, deps),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("계산서와 짝지어진 금액 미상 일부 입금 청구를 금액 없이(DutyBench) 입금 완료 저장하면 계산서 총액으로 완납되고 할 일이 닫힌다", async () => {
    const bill = {
      id: "i-a",
      bizno: "1112223333",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      item: "성공보수",
      supplyValue: BigInt(1_000_000),
      totalAmount: BigInt(1_100_000),
      status: "",
      paidAmount: BigInt(400_000),
      paidAt: "2026-12-11",
      createdAt: new Date("2026-12-12T00:00:00Z"),
    };
    const partial = claim("c1", {
      outcomeId: "o1",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: "2026-12-10",
      paidAmount: 400_000,
      savedAt: "2026-12-10T01:00:00Z",
    });
    const db = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-01", amount: BigInt(50_000_000) })],
      claims: [partial],
    });
    db.clobeFeeInvoice.rows.push(bill);
    const { handlers } = app();
    const before = valuesOf(db.customerContractTerms.rows);
    const found = await foundOf(db, "paid");
    expect(found.line.ref).toEqual({ kind: "claim", id: "c1" });
    expect(dutyMoneyOf(found)).toMatchObject({ fee: 1_100_000, paid: 400_000 });

    const saved = await save(db, handlers.paid, found, { date: DAY });
    const storedClaims = db.customerContractTerms.rows[0]!.feeClaims as Row[];
    expect(storedClaims).toHaveLength(1);
    expect(storedClaims[0]).toMatchObject({
      id: "c1",
      invoiceId: "i-a",
      amount: 1_100_000,
      paidAt: DAY,
      paidAmount: 1_100_000,
    });
    expect(await kindsOf(db)).not.toContain("paid");

    await undo(db, handlers.paid, found, saved);
    expect(valuesOf(db.customerContractTerms.rows)).toEqual(before);
  });

  it("Pass 2A 가 거부한 금액 확정 청구(amount !== null)는 선행 완납 계산서·타 invoiceId 완납 청구와 섞이지 않아 409 없이 본인 줄만 갱신된다", async () => {
    const prePaidBill = {
      id: "i1",
      bizno: "1112223333",
      reportingDate: "2026-12-05",
      issueDate: "2026-12-05",
      item: "성공보수",
      supplyValue: BigInt(5_000_000),
      totalAmount: BigInt(5_500_000),
      status: "",
      paidAmount: BigInt(5_500_000),
      paidAt: "2026-12-05",
      createdAt: new Date("2026-12-06T00:00:00Z"),
    };
    const c1 = claim("c1", {
      outcomeId: "o1",
      claimedAt: "2026-12-10",
      amount: 5_000_000,
      paidAt: "2026-12-10",
      paidAmount: 3_000_000,
      savedAt: "2026-12-10T01:00:00Z",
    });

    // 재현 1: 선행 완납 계산서(clobe:i1)가 있어도 c1 이 그대로 paid 할 일로 열려 409 없이 잔액 200만 원 완납 저장된다.
    const db1 = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-01", amount: BigInt(50_000_000) })],
      claims: [c1],
    });
    db1.clobeFeeInvoice.rows.push(prePaidBill);
    const app1 = app();
    const found1 = await foundOf(db1, "paid");
    expect(found1.line.ref).toEqual({ kind: "claim", id: "c1" });
    expect(dutyMoneyOf(found1)).toMatchObject({ fee: 5_000_000, paid: 3_000_000 });
    await save(db1, app1.handlers.paid, found1, { date: DAY, amount: "2000000" });
    expect(db1.customerContractTerms.rows[0]!.feeClaims).toMatchObject([{ id: "c1", amount: 5_000_000, paidAt: DAY, paidAmount: 5_000_000 }]);
    expect(await kindsOf(db1)).not.toContain("paid");

    // 재현 3: invoiceId 로 완납 저장된 p-i1 이 함께 있어도 c1 에 100만 원 추가 입금 저장 시 p-i1(550만)을 덮어쓰지 않고 c1(400만)만 갱신한다.
    const pI1 = claim("p-i1", {
      claimedAt: "2026-12-05",
      amount: 5_500_000,
      paidAt: "2026-12-08",
      paidAmount: 5_500_000,
      invoiceId: "i1",
    });
    const db3 = fake({
      outcomes: [outcomeRow({ id: "o1", stage: "received", receivedAt: "2026-12-01", amount: BigInt(50_000_000) })],
      claims: [pI1, c1],
    });
    db3.clobeFeeInvoice.rows.push({ ...prePaidBill, paidAmount: BigInt(0), paidAt: null });
    const app3 = app();
    const found3 = await foundOf(db3, "paid");
    expect(found3.line.ref).toEqual({ kind: "claim", id: "c1" });
    expect(dutyMoneyOf(found3)).toMatchObject({ fee: 5_000_000, paid: 3_000_000 });
    await save(db3, app3.handlers.paid, found3, { date: DAY, amount: "1000000" });
    expect(db3.customerContractTerms.rows[0]!.feeClaims).toMatchObject([
      { id: "p-i1", amount: 5_500_000, paidAt: "2026-12-08", paidAmount: 5_500_000, invoiceId: "i1" },
      { id: "c1", amount: 5_000_000, paidAt: DAY, paidAmount: 4_000_000 },
    ]);
  });
});

describe("P1-3 통합: brief.policy 가 붙은 promise·check_in·next_chance 의 go·think·no 단일 트랜잭션 저장과 되돌리기", () => {
  async function runCombo(kind: "promise" | "check_in" | "next_chance", outcome: "go" | "think" | "no") {
    const db = fake({ journeys: [journeyRow({ ...GUIDED, applyEnd: "2027-01-15" })] });
    db.policyGuideCompany.rows[0]!.lastContact = "2026-12-10";
    db.policyGuideCompany.rows[0]!.version = 3;
    const { handlers, followUp } = app();
    const facts = await factsOf(db);
    const line: DutyLine = {
      id: `${KEY}|${kind}|${kind === "promise" ? "m:p1" : ""}|1`,
      kind,
      group: kind === "next_chance" ? "fill" : "contact",
      card: "talk",
      customerKey: KEY,
      companyName: NAME,
      ownerName: "김담당",
      ownerRole: "consultant",
      bucketKey: null,
      policyTitle: null,
      journeyId: null,
      attempt: 1,
      reason: kind === "promise" ? "promised_contact" : kind === "check_in" ? "silent" : "all_closed",
      facts: {},
      dueOn: TODAY,
      dueAt: null,
      movedFrom: null,
      applyEnd: null,
      ref: kind === "promise" ? { kind: "promise", id: "p1" } : null,
      markKey: `${kind}|${kind === "promise" ? "m:p1" : ""}|1`,
      asks: [],
      doneWhen: "call_linked",
      contact: "phone",
      fields: kind === "next_chance" ? ["memo"] : ["memo", "date"],
      version: 10,
      brief: {
        today: TODAY,
        askBy: "2026-12-28",
        tomorrow: "2026-12-24",
        againOn: "2026-12-29",
        careOn: "2027-01-22",
        policy: {
          bucketKey: "b1",
          name: "청년 창업 자금",
          pays: "loan",
          amount: null,
          closeOn: "2027-01-15",
          closeNote: null,
          answers: [],
          docs: [],
          owedOn: null,
          resultOn: null,
          reviewText: null,
          payText: null,
          promiseText: null,
          fee: null,
        },
        others: [],
        interview: null,
        feedback: null,
        promise: null,
      },
    };
    const companyWithState: DutyCompany = {
      ...COMPANY,
      loaded: { stateRow: { customerKey: KEY, version: 3, staleKeys: [], stored: null, state: EMPTY_GUIDE_STATE } } as unknown as GuideLoaded,
    };
    const found: DutyFound = { line, company: companyWithState, facts, mark: null };
    const beforeJourney = valuesOf(db.consultingPolicyJourney.rows);
    const deps = {
      isDayOff,
      now: () => NOW,
      erpUserId: (actor: DutyActor) => actor.id,
      isAdmin: () => false,
      readCompany: async () => ({ customerKey: KEY, aliases: [OLD_KEY], companyName: NAME, readConsultantIds: [] }),
      isAssigned: () => true,
      lineOf: async () => found,
      transaction: async <T,>(fn: (tx: Db["tx"]) => Promise<T>) => fn(db.tx),
      handlers,
      followUp,
    };

    const action = kind === "next_chance" && outcome === "think" ? ("delay" as const) : ("save" as const);
    const values: DutyValues =
      outcome === "go"
        ? { memo: "통화 결과: 신청하기로 함" }
        : outcome === "think"
          ? action === "delay"
            ? { date: "2026-12-29" }
            : { memo: "통화 결과: 생각해 보겠다고 함", date: "2026-12-29" }
          : { memo: "통화 결과: 이번에는 안 하기로 함", ...(kind !== "next_chance" && { date: "2026-12-29" }), reason: "고객이 원하지 않음" };

    // 409 충돌 없이 단일 트랜잭션 1회 호출로 정책 단계·할 일 표시·고객사 상태가 함께 저장된다.
    await saveDuty({ id: line.id, version: line.version, action, values, outcome }, ACTOR, deps);
    const wantDecision = outcome === "go" ? "go" : outcome === "think" ? "hold" : "exclude";
    expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "decided", decision: wantDecision });
    expect(db.consultingFollowupMark.rows).toHaveLength(1);
    expect(db.policyGuideCompany.rows[0]).toMatchObject({ lastContact: TODAY });
    if (outcome === "no") expect(db.consultingPolicyJourney.rows[0]).toMatchObject({ decisionReason: "고객이 원하지 않음" });

    // 1회 undo 호출로 정책 단계와 할 일 표시가 409 없이 원자적으로 원복된다.
    await saveDuty({ id: line.id, version: line.version, action: "undo", values: {} }, ACTOR, deps);
    expect(valuesOf(db.consultingPolicyJourney.rows)).toEqual(beforeJourney);
    expect(db.consultingFollowupMark.rows).toHaveLength(0);
  }

  it.each([
    ["promise", "go"],
    ["promise", "think"],
    ["promise", "no"],
    ["check_in", "go"],
    ["check_in", "think"],
    ["check_in", "no"],
    ["next_chance", "go"],
    ["next_chance", "think"],
    ["next_chance", "no"],
  ] as const)("%s × %s 가 단일 트랜잭션으로 저장되고 되돌리기도 409 없이 원복된다", async (kind, outcome) => {
    await runCombo(kind, outcome);
  });

  it("동시성 보호: 조회와 저장 사이에 brief.policy 대상이 b1→b2 로 바뀌거나 b1 판 번호가 오르거나 journeys 읽기가 실패하면 409 로 막아 오기록·덮어쓰기를 방지한다", async () => {
    const p1 = {
      id: "p1",
      kind: "contact" as const,
      what: "다시 연락",
      madeOn: "2026-12-18",
      fromOn: null,
      dueOn: TODAY,
      dueTime: "",
      state: "open" as const,
      version: 1,
      createdAt: NOW.getTime() - 10_000,
    };
    const b1Row = journeyRow({ ...GUIDED, id: "j1", bucketKey: "b1", title: "청년 창업 자금", applyEnd: "2027-01-10", version: 1 });
    const b2Row = journeyRow({ ...GUIDED, id: "j2", bucketKey: "b2", title: "스마트공장 지원사업", applyEnd: "2027-01-25", version: 1 });
    const db = fake({ journeys: [b1Row, b2Row] });
    db.policyDeadlineBucket.rows.push({
      bucketKey: "b2",
      repAnnouncementId: "a2",
      announcementIds: ["a2"],
      title: "스마트공장 지원사업",
      agency: "중기부",
      category: "정책자금",
      url: "",
      applyEnd: null,
    });
    db.policyGuideCompany.rows[0]!.lastContact = "2026-12-10";
    db.policyGuideCompany.rows[0]!.version = 3;
    const { handlers, followUp } = app();
    const companyWithState: DutyCompany = {
      ...COMPANY,
      loaded: { stateRow: { customerKey: KEY, version: 3, staleKeys: [], stored: null, state: EMPTY_GUIDE_STATE } } as unknown as GuideLoaded,
    };
    const buildPromise = async (journeysNull = false): Promise<DutyFound> => {
      const base = await factsOf(db);
      const facts: CustomerFacts = {
        ...base,
        customer: { ...base.customer, version: 3 },
        promises: [p1],
        ...(journeysNull ? { journeys: null } : {}),
      };
      const line = linesOf(facts).find((one) => one.kind === "promise")!;
      return { line, company: companyWithState, facts, mark: null };
    };

    // 1) 조회 시점: brief.policy 는 마감 빠른 b1.
    const initial = await buildPromise();
    expect(initial.line.brief?.policy?.bucketKey).toBe("b1");

    const depsWith = (journeysNull = false) => ({
      isDayOff,
      now: () => NOW,
      erpUserId: (actor: DutyActor) => actor.id,
      isAdmin: () => false,
      readCompany: async () => ({ customerKey: KEY, aliases: [OLD_KEY], companyName: NAME, readConsultantIds: [] }),
      isAssigned: () => true,
      lineOf: async () => buildPromise(journeysNull),
      transaction: async <T,>(fn: (tx: Db["tx"]) => Promise<T>) => fn(db.tx),
      handlers,
      followUp,
    });

    // 2) 시나리오 A: 저장 전에 b1 이 신청됨(applied)으로 바뀌어 재조회 시 brief.policy 가 b2 로 밀림(company.version 은 3 그대로).
    db.consultingPolicyJourney.rows[0]!.stage = "applied";
    const afterSwap = await buildPromise();
    expect(afterSwap.line.brief?.policy?.bucketKey).toBe("b2");
    expect(afterSwap.line.version).not.toBe(initial.line.version);
    const b2Before = structuredClone(db.consultingPolicyJourney.rows[1]);
    await expect(
      saveDuty(
        { id: initial.line.id, version: initial.line.version, action: "save", values: { memo: "안 함", date: "2026-12-29", reason: "자격이 안 됨" }, outcome: "no" },
        ACTOR,
        depsWith(),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.consultingPolicyJourney.rows[1]).toEqual(b2Before);
    expect(db.consultingFollowupMark.rows).toHaveLength(0);

    // 3) 시나리오 B: b1 은 그대로 guided 이지만 다른 사람이 b1.version 만 1→2 로 수정(company.version 은 3 그대로).
    db.consultingPolicyJourney.rows[0]!.stage = "guided";
    db.consultingPolicyJourney.rows[0]!.version = 2;
    await expect(
      saveDuty(
        { id: initial.line.id, version: initial.line.version, action: "save", values: { memo: "신청하기로 함" }, outcome: "go" },
        ACTOR,
        depsWith(),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.consultingPolicyJourney.rows[0]!.stage).toBe("guided");
    expect(db.consultingFollowupMark.rows).toHaveLength(0);

    // 4) 시나리오 C: 저장 시 journeys 읽기만 일시 실패(null)하면 조용히 200 누락하지 않고 409 로 막는다.
    db.consultingPolicyJourney.rows[0]!.version = 1;
    await expect(
      saveDuty(
        { id: initial.line.id, version: initial.line.version, action: "save", values: { memo: "신청하기로 함" }, outcome: "go" },
        ACTOR,
        depsWith(true),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.consultingFollowupMark.rows).toHaveLength(0);
  });

  it("동시성 보호(확장): 앞날(dueOn > today) 약속의 saveDuty 도 정책 변경·판 번호 증가를 409 로 막고, next_chance 는 하루 몫 재조회(dueOn > today)에서도 판 번호가 일치해 저장된다", async () => {
    // 1) 앞날(dueOn: 2026-12-24 > TODAY) 약속 p1 에서 b1→b2 전환 및 b1 판 번호 증가 시 409 차단.
    const futureP1 = {
      id: "p-future",
      kind: "contact" as const,
      what: "내일 통화",
      madeOn: "2026-12-18",
      fromOn: null,
      dueOn: "2026-12-24",
      dueTime: "",
      state: "open" as const,
      version: 1,
      createdAt: NOW.getTime() - 10_000,
    };
    const b1Row = journeyRow({ ...GUIDED, id: "j1", bucketKey: "b1", title: "청년 창업 자금", applyEnd: "2027-01-10", version: 1 });
    const b2Row = journeyRow({ ...GUIDED, id: "j2", bucketKey: "b2", title: "스마트공장 지원사업", applyEnd: "2027-01-25", version: 1 });
    const db = fake({ journeys: [b1Row, b2Row] });
    db.policyDeadlineBucket.rows.push({
      bucketKey: "b2",
      repAnnouncementId: "a2",
      announcementIds: ["a2"],
      title: "스마트공장 지원사업",
      agency: "중기부",
      category: "정책자금",
      url: "",
      applyEnd: null,
    });
    db.policyGuideCompany.rows[0]!.lastContact = "2026-12-10";
    db.policyGuideCompany.rows[0]!.version = 3;
    const { handlers, followUp } = app();
    const companyWithState: DutyCompany = {
      ...COMPANY,
      loaded: { stateRow: { customerKey: KEY, version: 3, staleKeys: [], stored: null, state: EMPTY_GUIDE_STATE } } as unknown as GuideLoaded,
    };
    const buildFuture = async (): Promise<DutyFound> => {
      const base = await factsOf(db);
      const facts: CustomerFacts = { ...base, customer: { ...base.customer, version: 3 }, promises: [futureP1] };
      const line = linesOf(facts).find((one) => one.kind === "promise")!;
      return { line, company: companyWithState, facts, mark: null };
    };
    const initialFuture = await buildFuture();
    expect(initialFuture.line.dueOn).toBe("2026-12-24");
    expect(initialFuture.line.brief).toBeUndefined();

    const futureDeps = {
      isDayOff,
      now: () => NOW,
      erpUserId: (actor: DutyActor) => actor.id,
      isAdmin: () => false,
      readCompany: async () => ({ customerKey: KEY, aliases: [OLD_KEY], companyName: NAME, readConsultantIds: [] }),
      isAssigned: () => true,
      lineOf: async () => buildFuture(),
      transaction: async <T,>(fn: (tx: Db["tx"]) => Promise<T>) => fn(db.tx),
      handlers,
      followUp,
    };
    // b1 → applied 로 빠지면 b2 로 오기록하지 않고 409.
    db.consultingPolicyJourney.rows[0]!.stage = "applied";
    const b2Before = structuredClone(db.consultingPolicyJourney.rows[1]);
    await expect(
      saveDuty(
        { id: initialFuture.line.id, version: initialFuture.line.version, action: "save", values: { memo: "안 함", date: "2026-12-29", reason: "자격이 안 됨" }, outcome: "no" },
        ACTOR,
        futureDeps,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.consultingPolicyJourney.rows[1]).toEqual(b2Before);

    // b1.version 만 1→2 로 올라도 덮어쓰지 않고 409.
    db.consultingPolicyJourney.rows[0]!.stage = "guided";
    db.consultingPolicyJourney.rows[0]!.version = 2;
    await expect(
      saveDuty(
        { id: initialFuture.line.id, version: initialFuture.line.version, action: "save", values: { memo: "신청하기로 함" }, outcome: "go" },
        ACTOR,
        futureDeps,
      ),
    ).rejects.toMatchObject({ status: 409 });

    // 2) next_chance 하루 몫 분배 차이(전체 고객 read: dueOn <= TODAY vs 단일 고객 find: dueOn > TODAY)에서도 판 번호가 일치해 저장된다.
    const ncDb = fake({
      journeys: [journeyRow({ id: "j-nc", bucketKey: "b1", stage: "found", decision: null, guidedAt: null, applyEnd: "2027-01-15", version: 1 })],
    });
    ncDb.policyGuideCompany.rows[0]!.lastContact = "2026-06-01";
    ncDb.policyGuideCompany.rows[0]!.version = 1;
    const ncFacts = async (): Promise<CustomerFacts> => {
      const base = await factsOf(ncDb);
      return {
        ...base,
        customer: { ...base.customer, finished: true, startedOn: "2026-06-01", version: 1 },
        doneToday: [1, 2, 3].map((n) => ({
          id: `${KEY}|call_note|c${n}|1`,
          kind: "call_note",
          customerKey: KEY,
          companyName: NAME,
          ownerName: "김담당",
          bucketKey: null,
          againOn: null,
          at: NOW.toISOString(),
          undo: null,
        })),
      };
    };
    const c0 = await ncFacts();
    const others: CustomerFacts[] = Array.from({ length: 65 }, (_, i) =>
      customerFacts({
        customer: { key: `other-${i}`, name: `타사${i}`, finished: true, startedOn: "2026-08-01" },
        journeys: [],
      }),
    );
    const readAll = buildDuties({ customers: [c0, ...others], loose: { calls: [], promises: [], marks: [], doneToday: [] } }, { now: NOW, today: TODAY, isDayOff });
    const readLine = readAll.duties.find((one) => one.customerKey === KEY && one.kind === "next_chance")!;
    expect(readLine.dueOn <= TODAY).toBe(true);
    const findSingle = buildDuties({ customers: [c0], loose: { calls: [], promises: [], marks: [], doneToday: [] } }, { now: NOW, today: TODAY, isDayOff });
    const foundLine = findSingle.duties.find((one) => one.customerKey === KEY && one.kind === "next_chance")!;
    expect(foundLine.dueOn > TODAY).toBe(true);
    // 하루 몫 분배로 dueOn 이 달라져도 version 이 정확히 일치해야 409 없이 저장된다.
    expect(foundLine.version).toBe(readLine.version);

    const ncApp = app();
    await saveDuty(
      { id: readLine.id, version: readLine.version, action: "save", values: { memo: "신청하기로 함" }, outcome: "go" },
      ACTOR,
      {
        isDayOff,
        now: () => NOW,
        erpUserId: (actor: DutyActor) => actor.id,
        isAdmin: () => false,
        readCompany: async () => ({ customerKey: KEY, aliases: [OLD_KEY], companyName: NAME, readConsultantIds: [] }),
        isAssigned: () => true,
        lineOf: async () => ({ line: foundLine, company: companyWithState, facts: c0, mark: null }),
        transaction: async <T,>(fn: (tx: Db["tx"]) => Promise<T>) => fn(ncDb.tx),
        handlers: ncApp.handlers,
        followUp: ncApp.followUp,
      },
    );
    expect(ncDb.consultingPolicyJourney.rows[0]).toMatchObject({ stage: "decided", decision: "go" });
  });
});
