import { describe, expect, it, vi } from "vitest";

import type { HeldFile } from "../../engine/required-docs";
import type { GuideMatch } from "../policy-deadline/guide-day";
import { ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideDayRow, GuideStageRow } from "../policy-deadline/guide-types";
import { isDayOff, TODAY, CLOCK } from "./every-state.fixture";
import { FACT_PARTS, type FactPart } from "./facts";
import { dutyLoader, type DutyLoadDeps } from "./load";
import type { DeadlineBucket } from "../policy-deadline/types";
import type { DutyCompany, FactReaders, LoadContext, SignalRow } from "./load-context";
import {
  contactReaders,
  loosePromiseReader,
  markReader,
  saveReader,
  signalReader,
  type ContactApp,
  type DutyContactDb,
  type DutySignalDb,
} from "./read-contact";
import { journeyReader, type JourneyReadDb } from "./read-journeys";
import { contractTerms, outcomeRows, type MoneyReadDb } from "./read-money";

// ── 조건을 실제로 거르는 작은 메모리 표 ───────────────────────────

type Row = Record<string, unknown>;
interface Query {
  where: Row;
  select: Record<string, true>;
  orderBy?: Array<Record<string, "asc" | "desc">>;
  distinct?: string[];
}

function passes(row: Row, where: Row): boolean {
  return Object.entries(where).every(([column, condition]) => {
    const value = row[column];
    if (condition === null || typeof condition !== "object") return value === condition;
    const { in: list, gte, gt, lt, ...rest } = condition as { in?: unknown[]; gte?: Date; gt?: Date; lt?: string };
    if (Object.keys(rest).length > 0) throw new Error(`모르는 조건: ${column}`);
    const plain = (one: unknown) => (one instanceof Date ? one.getTime() : one);
    if (list !== undefined && !list.map(plain).includes(plain(value))) return false;
    if (gte !== undefined && !((value as Date) >= gte)) return false;
    if (gt !== undefined && !(value !== null && (value as Date) > gt)) return false;
    return lt === undefined || (value as string) < lt;
  });
}

/** `wrote` — 고객이 글을 쓴 카카오톡 하루치. */
function memory(tables: Record<string, readonly Row[]>, wrote: readonly string[] = []) {
  const log: { table: string; query: Query }[] = [];
  const table = (name: string) => ({
    findMany: async (query: Query) => {
      log.push({ table: name, query });
      let out = (tables[name] ?? []).filter((row) => passes(row, query.where));
      for (const order of [...(query.orderBy ?? [])].reverse()) {
        const [column, direction] = Object.entries(order)[0]!;
        const sign = direction === "asc" ? 1 : -1;
        out = [...out].sort((a, b) => sign * String(a[column]).localeCompare(String(b[column])));
      }
      if (query.distinct) {
        const seen = new Set<string>();
        out = out.filter((row) => {
          const key = JSON.stringify(query.distinct!.map((column) => row[column]));
          return !seen.has(key) && Boolean(seen.add(key));
        });
      }
      return out.map((row) =>
        Object.fromEntries(
          Object.keys(query.select).map((column) => {
            if (!(column in row)) throw new Error(`${name} 에 없는 칸: ${column}`);
            return [column, row[column]];
          }),
        ),
      );
    },
  });
  const $queryRaw = vi.fn(async (_: TemplateStringsArray, asked: string[]) =>
    asked.filter((sourceId) => wrote.includes(sourceId)).map((sourceId) => ({ sourceId })),
  );
  const named = Object.fromEntries(
    [
      "consultingCustomerSignal",
      "consultingPromise",
      "consultingCallReading",
      "consultingFollowupMark",
      "consultingEscalation",
      "policyGuideDay",
      "consultingPolicyJourneyEvent",
      "policyAnnouncement",
      "auditLog",
      "consultingPolicyReview",
      "customerOutcome",
      "customerContractTerms",
      "policyDeadlineCompany",
    ].map((name) => [name, table(name)]),
  );
  const db = { ...named, $queryRaw } as unknown as DutyContactDb & DutySignalDb & JourneyReadDb & MoneyReadDb;
  const queries = (name: string) => log.filter((entry) => entry.table === name).map((entry) => entry.query);
  return { db, log, queries, $queryRaw };
}

// ── 시험 자료 ──────────────────────────────────────────────────

const signal = (over: Partial<SignalRow & { companyName: string }> = {}): SignalRow & { companyName: string } => ({
  customerKey: "c1",
  companyName: "가나상사",
  consultants: ["김담당"],
  managers: ["김담당"],
  completed: false,
  contractDate: "2026-11-01",
  startDate: null,
  firstCallDate: null,
  lastContactDate: null,
  collectSince: null,
  collectable: true,
  lastContactChannel: "",
  ...over,
});

const reading = (over: Row = {}): Row => ({
  sourceKind: "tiro",
  sourceId: "s1",
  customerKey: "c1",
  calledOn: "2026-12-10",
  status: "done",
  skipWhy: "",
  attempts: 1,
  missingDocs: [],
  ...over,
});

const promiseRow = (over: Row = {}): Row => ({
  id: "p1",
  customerKey: "c1",
  sourceKind: "tiro",
  sourceId: "s1",
  kind: "contact",
  what: "다시 전화드리겠습니다",
  madeOn: "2026-12-10",
  fromDate: null,
  dueDate: "2026-12-22",
  dueTime: "",
  state: "planned",
  markedState: null,
  version: 2,
  createdAt: new Date("2026-12-10T05:00:00.000Z"),
  ...over,
});

const markRow = (over: Row = {}): Row => ({
  customerKey: "c1",
  itemKey: "promise:p1",
  state: "done",
  note: "통화함",
  until: null,
  byUserId: "u1",
  byName: "김담당",
  byAgent: "",
  version: 1,
  updatedAt: new Date("2026-12-22T01:00:00.000Z"),
  nextAt: "",
  missed: 0,
  blocked: "",
  ...over,
});

const escalation = (over: Row = {}): Row => ({
  customerKey: "c1",
  episodeStart: "2026-12-10",
  stage: "d7",
  state: "sent",
  sentAt: new Date("2026-12-17T00:00:00.000Z"),
  createdAt: new Date("2026-12-17T00:00:00.000Z"),
  ...over,
});

const event = (over: Row = {}): Row => ({
  id: "e1",
  journeyId: "j1",
  customerKey: "c1",
  bucketKey: "b1",
  attempt: 1,
  at: new Date(`${TODAY}T02:00:00.000Z`),
  seq: 0,
  action: "guide",
  toStage: "guided",
  decision: null,
  via: "track",
  byName: "김담당",
  byUserId: "u1",
  refKind: null,
  refId: null,
  fromStage: "found",
  before: null,
  ...over,
});

const ME = { id: "u1", erpUserId: "u1", name: "김담당" };

/** 할 일 저장의 감사 기록. 기본은 오늘 열한 시에 내가 적은 입금 확인. */
const saveRow = (over: Row = {}, meta: Row = {}): Row => ({
  id: "a1",
  entity: "ConsultingDuty",
  action: "consulting-duty-save",
  entityId: "c1|paid|cl1|1",
  createdAt: new Date(`${TODAY}T02:00:00.000Z`),
  metadata: { by: "u1", byName: "김담당", customerKey: "c1", ownerName: "", kind: "paid", version: 3, ...meta },
  ...over,
});

/** 단계 줄도 옮긴 할 일 저장이 남기는 되돌릴 값. */
const stageSave = (version: number, eventId = "e1") => ({
  before: { handled: { by: "guide", value: { on: "journey", bucketKey: "b1", version, eventId } } },
});

const announcement = (id: string, applyStart: string | null): Row => ({ id, applyStart: applyStart && new Date(applyStart) });

const matchOf = (bucketKey: string, over: Partial<GuideMatch> = {}): GuideMatch => ({
  bucket: { bucketKey, category: "정책자금", applyEnd: null },
  tier: "high",
  unstructured: false,
  amountMaxWon: null,
  stage: null,
  inProgress: false,
  dismissed: false,
  ...over,
});

const bucketOf = ({ bucket }: GuideMatch): DeadlineBucket => ({
  repAnnouncementId: `${bucket.bucketKey}-1`,
  announcementIds: [`${bucket.bucketKey}-1`, `${bucket.bucketKey}-2`],
  title: "",
  agency: "",
  url: "",
  ...bucket,
});

const sheet = (over: Partial<GuideDayRow> = {}): GuideDayRow => ({
  owner: "김담당",
  dateKey: TODAY,
  roundStartedOn: "2026-12-01",
  rows: [],
  later: [],
  empty: [],
  endsOn: "2026-12-31",
  ...over,
});

interface CompanyOver {
  key?: string;
  name?: string;
  owner?: string;
  aliases?: string[];
  stages?: [string, string, string?][];
  /** 단계 줄에 적힌 「다시 연락할 날」. */
  followUpAt?: Date;
  /** 단계 줄의 판 번호. */
  stageVersion?: number;
  nextContact?: string | null;
  lastContact?: string | null;
  /** 연달아 전화를 안 받은 횟수와 안내를 마친 날. */
  missed?: number;
  guidedOn?: string | null;
  /** 통화 약속을 합친 다음 연락일. 안 적으면 저장된 날과 같다. */
  mergedNext?: string;
  /** 고객사 줄의 판 번호와 합쳐 읽은 옛 열쇠 줄. */
  version?: number;
  staleKeys?: { customerKey: string; ownerName: string }[];
  matches?: GuideMatch[];
  signal?: (SignalRow & { companyName: string }) | null;
}

function company(over: CompanyOver = {}): DutyCompany {
  const key = over.key ?? "c1";
  const row: GuideCompanyRow = {
    customerKey: key,
    aliases: over.aliases ?? [],
    companyName: over.name ?? "가나상사",
    owner: over.owner ?? "김담당",
    region: "",
    industry: "",
    ownerHasAccount: true,
  };
  const stages = new Map(
    (over.stages ?? []).map(([bucketKey, id, customerKey]) => [
      bucketKey,
      { id, bucketKey, customerKey: customerKey ?? key, followUpAt: over.followUpAt ?? null, version: over.stageVersion ?? 1 } as GuideStageRow,
    ]),
  );
  const stored = {
    nextContact: over.nextContact ?? null,
    lastContact: over.lastContact ?? null,
    guidedOn: over.guidedOn ?? null,
    openSince: null,
    missed: over.missed ?? 0,
  };
  const state = { ...stored, nextContact: over.mergedNext ?? stored.nextContact };
  return {
    key,
    name: row.companyName,
    keys: ownKeysOf(row),
    row,
    loaded: { company: { key, state, matches: over.matches ?? [] }, stateRow: { customerKey: key, state, stored, version: over.version ?? 3, staleKeys: over.staleKeys ?? [] }, stages, buckets: new Map((over.matches ?? []).map((match) => [match.bucket.bucketKey, bucketOf(match)])) },
    signal: over.signal === undefined ? signal({ customerKey: key }) : over.signal,
  };
}

const contextOf = (...companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

interface Setup {
  tables?: Record<string, readonly Row[]>;
  sheets?: GuideDayRow[];
  files?: Record<string, HeldFile[]>;
  app?: Partial<ContactApp>;
  wrote?: string[];
}

function setup({ tables = {}, sheets = [], files = {}, app = {}, wrote }: Setup = {}) {
  const store = memory({ policyGuideDay: sheets as unknown as Row[], ...tables }, wrote);
  const companyFiles = vi.fn(async (biznos: string[]) => new Map(biznos.flatMap((b) => (files[b] ? [[b, files[b]!] as const] : []))));
  const days = vi.fn(async (dateKey: string) => sheets.filter((s) => s.dateKey === dateKey));
  const sources = { saves: saveReader(store.db), outcomes: outcomeRows(store.db), terms: contractTerms(store.db) };
  const readers = contactReaders(store.db, { companyFiles, days, ...app }, sources);
  return { ...store, readers, companyFiles, days };
}

async function answer<P extends keyof ReturnType<typeof contactReaders>>(
  input: Setup,
  part: P,
  target: DutyCompany = company(),
) {
  const { readers } = setup(input);
  return (await readers[part](contextOf(target))).get(target.key);
}

const byKey = <T extends { id: string }>(rows: readonly T[] | undefined) => rows?.map((row) => row.id);

// ── 신호 줄 ────────────────────────────────────────────────────

describe("signalReader", () => {
  it("준 열쇠의 줄만, 상호까지 읽는다", async () => {
    const store = memory({ consultingCustomerSignal: [signal() as unknown as Row, signal({ customerKey: "c2" }) as unknown as Row] });
    await expect(signalReader(store.db)(["c1"])).resolves.toEqual([signal()]);
    expect(store.queries("consultingCustomerSignal").map((q) => q.where)).toEqual([{ customerKey: { in: ["c1"] } }]);
  });

  it("열쇠가 없으면 DB 를 부르지 않는다", async () => {
    const store = memory({});
    await expect(signalReader(store.db)([])).resolves.toEqual([]);
    expect(store.log).toEqual([]);
  });
});

// ── 연락 ───────────────────────────────────────────────────────

describe("contacts", () => {
  it("첫 통화는 신호 줄, 마지막은 신호 줄과 통화 읽음 가운데 늦은 날", async () => {
    const target = company({
      aliases: ["b:1234567890"],
      signal: signal({ firstCallDate: "2026-11-02", lastContactDate: "2026-12-01" }),
    });
    const tables = {
      consultingCallReading: [
        reading({ sourceId: "a", calledOn: "2026-12-05" }),
        reading({ sourceId: "b", customerKey: "b:1234567890", calledOn: "2026-12-18", status: "skipped", skipWhy: "too_short" }),
        reading({ sourceId: "c", customerKey: "c2", calledOn: "2026-12-22" }),
      ],
    };
    await expect(answer({ tables }, "contacts", target)).resolves.toMatchObject({ firstOn: "2026-11-02", lastOn: "2026-12-18" });
  });

  it("첫 통화 날이 없으면 마지막 연락일을 쓴다", async () => {
    const target = company({ signal: signal({ lastContactDate: "2026-12-01" }) });
    await expect(answer({}, "contacts", target)).resolves.toMatchObject({ firstOn: "2026-12-01", lastOn: "2026-12-01" });
  });

  it("신호 줄에 연락 날짜가 없으면 통화 읽음에서 찾는다", async () => {
    const tables = { consultingCallReading: [reading({ calledOn: "2026-12-05" }), reading({ sourceId: "s2", calledOn: "2026-12-02" })] };
    await expect(answer({ tables }, "contacts")).resolves.toMatchObject({ firstOn: "2026-12-02", lastOn: "2026-12-05" });
  });

  it("신호 줄이 없으면 통화 읽음만으로 정한다", async () => {
    const tables = { consultingCallReading: [reading({ calledOn: "2026-12-05" }), reading({ sourceId: "b", calledOn: "2026-12-02" })] };
    await expect(answer({ tables }, "contacts", company({ signal: null }))).resolves.toMatchObject({ firstOn: "2026-12-02", lastOn: "2026-12-05" });
  });

  it("아무 연락도 없으면 빈 값이다(못 읽음이 아니다)", async () => {
    await expect(answer({}, "contacts")).resolves.toEqual({ firstOn: null, lastOn: null, talkedOn: null, delayedOn: [] });
  });

  // 할 일에서 적은 연락은 아침 목록의 마지막 연락일만 바꾼다 — 첫 연락은 통화가 연결돼야 끝난다.
  it("아침 목록의 마지막 연락일은 연결된 연락으로 세지 않는다", async () => {
    await expect(answer({}, "contacts", company({ lastContact: TODAY }))).resolves.toMatchObject({ firstOn: null, lastOn: null });
  });
});

describe("고객과 주고받은 날", () => {
  const talkedOn = async (over: CompanyOver, input: Setup = {}) => (await answer(input, "contacts", company(over)))?.talkedOn;
  const room = (day: string): Row => reading({ sourceKind: "linktalk", sourceId: `t:1:${day}`, calledOn: day });

  it("받지 않은 전화만 있으면 없고, 그 앞에 안내를 마친 날이 있으면 그날이다", async () => {
    await expect(talkedOn({ lastContact: "2026-12-22", missed: 1 })).resolves.toBeNull();
    await expect(talkedOn({ lastContact: "2026-12-22", missed: 2, guidedOn: "2026-12-10" })).resolves.toBe("2026-12-10");
    await expect(talkedOn({ lastContact: "2026-12-22" })).resolves.toBe("2026-12-22");
  });

  it("카카오톡은 고객이 글을 쓴 날만 센다", async () => {
    const tables = { consultingCallReading: [room("2026-12-14"), room("2026-12-21")] };
    const input = { tables, wrote: ["t:1:2026-12-14"] };
    const found = await answer(input, "contacts");
    // 우리 글도 연락이라 마지막 연락은 그대로다.
    expect(found).toMatchObject({ lastOn: "2026-12-21", talkedOn: "2026-12-14" });
    await expect(talkedOn({}, { tables })).resolves.toBeNull();
    // 신호 줄의 카카오톡 날짜도 우리 글일 수 있다.
    const last = (lastContactChannel: string) => ({ signal: signal({ lastContactDate: "2026-12-22", lastContactChannel }) });
    await expect(talkedOn(last("linktalk"), input)).resolves.toBe("2026-12-14");
    await expect(talkedOn(last("tiro"), input)).resolves.toBe("2026-12-22");
  });

  it("카카오톡이 있을 때만 묻고, 모양이 다른 번호는 묻지 않으며, 못 읽으면 던진다", async () => {
    const asked = async (rows: Row[]) => {
      const store = setup({ tables: { consultingCallReading: rows } });
      await store.readers.contacts(contextOf(company()));
      return store.$queryRaw.mock.calls.map(([, ids]) => ids);
    };
    expect(await asked([reading()])).toEqual([]);
    expect(await asked([room("2026-12-14"), { ...room("2026-12-14"), sourceId: "t:1" }])).toEqual([["t:1:2026-12-14"]]);
    const store = setup({ tables: { consultingCallReading: [room("2026-12-14")] } });
    store.$queryRaw.mockRejectedValue(new Error("표를 못 읽음"));
    await expect(store.readers.contacts(contextOf(company()))).rejects.toThrow("표를 못 읽음");
  });

  it("통화와 첫 통화 날은 세고, 앞날은 세지 않는다", async () => {
    const calls = { tables: { consultingCallReading: [reading({ calledOn: "2026-12-10" }), reading({ sourceId: "s2", calledOn: "2026-12-30" })] } };
    await expect(talkedOn({}, calls)).resolves.toBe("2026-12-10");
    await expect(talkedOn({ signal: signal({ firstCallDate: "2026-12-11" }) }, calls)).resolves.toBe("2026-12-11");
  });

  describe("이야기한 뒤에 전화를 안 받아도 이야기한 날은 남는다", () => {
    const missedNow = { lastContact: "2026-12-22", missed: 1, stages: [["b1", "j1"]] } satisfies CompanyOver;
    const on = (day: string) => new Date(`${day}T02:00:00.000Z`);
    const saved = (over: Row = {}, meta: Row = {}) => saveRow({ entityId: "c1|promise|m:p1|1", createdAt: on("2026-12-20"), ...over }, { kind: "promise", said: "", ...meta });
    const staged = (over: Row = {}) => event({ at: on("2026-12-20"), ...over });

    it("고객과 이야기했다고 적은 저장을 센다. 연락하지 않은 저장 · 미루기 · 되돌린 저장은 세지 않는다", async () => {
      const talkedBy = (...auditLog: Row[]) => talkedOn(missedNow, { tables: { auditLog } });
      expect(await talkedBy(saved())).toBe("2026-12-20");
      expect(await talkedBy(saved({}, { said: undefined }))).toBeNull();
      expect(await talkedBy(saved({ action: "consulting-duty-delay" }))).toBeNull();
      expect(await talkedBy(saved({ action: "consulting-duty-callback" }, { said: "다시 걸어 달라고 함" }))).toBe("2026-12-20");
      // 남은 답을 부탁한 인터뷰는 미루는 저장이지만 통화한 것이다. 글로만 부탁했으면 세지 않는다.
      const asked = (how: string) => saved({ action: "consulting-duty-delay" }, { talked: { how, text: "답 2개를 부탁했습니다." } });
      expect(await talkedBy(asked("phone"))).toBe("2026-12-20");
      expect(await talkedBy(asked("talk"))).toBeNull();
      // 고객사를 모르는 채로 남긴 저장은 이야기한 고객이 없다.
      expect(await talkedBy(saved({ action: "consulting-duty-callback" }, { said: undefined }))).toBeNull();
      expect(await talkedBy(saved(), saveRow({ id: "u1", action: "consulting-duty-undo", createdAt: on("2026-12-21") }, { undoes: "a1" }))).toBeNull();
    });

    it("작업판에 사람이 적은 안내와 고객 답을 센다. 저절로 적힌 것 · 남의 단계 · 되돌린 것은 세지 않는다", async () => {
      const talkedBy = (...consultingPolicyJourneyEvent: Row[]) => talkedOn(missedNow, { tables: { consultingPolicyJourneyEvent } });
      expect(await talkedBy(staged())).toBe("2026-12-20");
      expect(await talkedBy(staged({ action: "decide" }))).toBe("2026-12-20");
      expect(await talkedBy(staged({ via: "auto-call" }))).toBeNull();
      expect(await talkedBy(staged({ action: "missed" }))).toBeNull();
      expect(await talkedBy(staged({ journeyId: "남의 줄" }))).toBeNull();
      expect(await talkedBy(staged(), event({ id: "u2", action: "undo", refKind: "event", refId: "e1", at: on("2026-12-21") }))).toBeNull();
    });
  });

  it("통화가 모이지 않는 고객은 기록이 없다고 알린다", async () => {
    const noRecord = async (row: SignalRow | null) => (await answer({}, "contacts", company({ signal: row && signal(row) })))?.noRecord;
    expect(await noRecord(signal({ collectable: false }))).toBe(true);
    expect(await noRecord(signal())).toBeUndefined();
    expect(await noRecord(null)).toBeUndefined();
  });
});

describe("미룬 날", () => {
  const on = (day: string, hour = "02") => new Date(`${day}T${hour}:00:00.000Z`);
  const delay = (day: string, over: Row = {}, meta: Row = {}): Row =>
    saveRow({ id: `d-${day}`, action: "consulting-duty-delay", entityId: "c1|docs||1", createdAt: on(day), ...over }, { kind: "docs", ...meta });
  const moved = (day: string, over: Row = {}): Row => event({ id: `e-${day}`, action: "delay", fromStage: "guided", at: on(day), ...over });
  const delayedOn = async (tables: Record<string, Row[]>, target = company({ stages: [["b1", "j1"]] })) => (await answer({ tables }, "contacts", target))?.delayedOn;

  it("할 일과 정책에서 미룬 날을 모으고, 같은 날은 한 번이다", async () => {
    const auditLog = [delay("2026-12-21"), delay("2026-12-16"), delay("2026-12-16", { id: "d-again", createdAt: on("2026-12-16", "03") })];
    const consultingPolicyJourneyEvent = [moved("2026-12-21"), moved("2026-12-18")];
    await expect(delayedOn({ auditLog, consultingPolicyJourneyEvent })).resolves.toEqual(["2026-12-16", "2026-12-18", "2026-12-21"]);
  });

  it("되돌린 미루기는 세지 않는다", async () => {
    const auditLog = [delay("2026-12-21"), saveRow({ id: "u1", action: "consulting-duty-undo", createdAt: on("2026-12-21", "03") }, { undoes: "d-2026-12-21" })];
    const consultingPolicyJourneyEvent = [moved("2026-12-18"), event({ id: "u2", action: "undo", refKind: "event", refId: "e-2026-12-18", at: on("2026-12-18", "03") })];
    await expect(delayedOn({ auditLog, consultingPolicyJourneyEvent })).resolves.toEqual([]);
  });

  it("안 받음 · 막힘 · 저장과, 고객에게 연락하지 않는 일을 미룬 것은 세지 않는다", async () => {
    const auditLog = [
      delay("2026-12-21", { action: "consulting-duty-missed" }),
      delay("2026-12-20", { action: "consulting-duty-blocked" }),
      delay("2026-12-19", { action: "consulting-duty-save" }),
      delay("2026-12-18", {}, { kind: "call_note" }),
    ];
    const consultingPolicyJourneyEvent = [moved("2026-12-17", { action: "missed" }), moved("2026-12-16", { action: "stuck" }), moved("2026-12-15", { fromStage: "closed" })];
    await expect(delayedOn({ auditLog, consultingPolicyJourneyEvent })).resolves.toEqual([]);
  });

  it("고객이 다시 걸어 달라고 해서 옮긴 정책의 날은 미룬 날로 세지 않는다", async () => {
    const handled = { by: "followUp", value: { on: "journey", bucketKey: "b1", version: 2, eventId: "e-2026-12-18" } };
    const asked = delay("2026-12-18", { action: "consulting-duty-callback" }, { kind: "answer", said: "다시 걸어 달라고 함", before: { handled } });
    const consultingPolicyJourneyEvent = [moved("2026-12-18"), moved("2026-12-20")];
    await expect(delayedOn({ auditLog: [asked], consultingPolicyJourneyEvent })).resolves.toEqual(["2026-12-20"]);
  });

  it("같은 전화번호를 쓰는 다른 업체와 남의 단계의 미루기는 세지 않는다", async () => {
    const PHONE = "p:1011112222";
    const auditLog = [delay("2026-12-21", {}, { customerKey: PHONE, ownerName: "다른상사" }), delay("2026-12-20", {}, { customerKey: PHONE, ownerName: "가나상사" })];
    const consultingPolicyJourneyEvent = [moved("2026-12-18", { customerKey: PHONE, journeyId: "남의 줄" })];
    await expect(delayedOn({ auditLog, consultingPolicyJourneyEvent }, company({ key: PHONE, stages: [["b1", "j1"]] }))).resolves.toEqual(["2026-12-20"]);
  });

  it("14일 앞까지 읽고, 못 읽으면 던진다", async () => {
    const auditLog = [delay("2026-12-08"), delay("2026-12-09")];
    const consultingPolicyJourneyEvent = [moved("2026-12-08"), moved("2026-12-10")];
    await expect(delayedOn({ auditLog, consultingPolicyJourneyEvent })).resolves.toEqual(["2026-12-09", "2026-12-10"]);
    const store = setup();
    vi.spyOn(store.db.auditLog, "findMany").mockRejectedValue(new Error("표를 못 읽음"));
    await expect(store.readers.contacts(contextOf(company()))).rejects.toThrow("표를 못 읽음");
  });
});

describe("누구 통화인가", () => {
  it("전화번호로 적힌 메일은 번호 주인이 바뀌면 남의 메일이라 뺀다", async () => {
    const PHONE = "p:01011112222";
    const rows = (sourceKind: string, customerKey: string) => ({
      consultingCallReading: [reading({ sourceKind, customerKey, calledOn: "2026-12-10" })],
      consultingPromise: [promiseRow({ sourceKind, customerKey })],
    });
    const seen = async (sourceKind: string, key: string) => {
      const input = { tables: rows(sourceKind, key) };
      const target = company({ key, signal: null });
      return [(await answer(input, "contacts", target))?.lastOn, byKey(await answer(input, "promises", target))];
    };
    expect(await seen("email", PHONE)).toEqual([null, []]);
    expect(await seen("email", "b:1234567890")).toEqual(["2026-12-10", ["p1"]]);
    expect(await seen("tiro", PHONE)).toEqual(["2026-12-10", ["p1"]]);
  });
});

// ── 약속 ───────────────────────────────────────────────────────

describe("promises", () => {
  const stateOf = async (over: Row) => (await answer({ tables: { consultingPromise: [promiseRow(over)] } }, "promises"))?.[0]?.state;

  it.each([
    ["planned", "open"],
    ["missed", "open"],
    ["unchecked", "open"],
    ["no_date", "no_date"],
    ["kept", "kept"],
    ["kept_late", "kept"],
    ["replaced", "closed"],
    ["cancelled", "closed"],
    ["처음 보는 상태", "open"],
  ])("상태 %s → %s", async (state, expected) => {
    await expect(stateOf({ state })).resolves.toBe(expected);
  });

  it("날짜 없는 열린 약속은 날짜를 정해야 한다", async () => {
    await expect(stateOf({ dueDate: null })).resolves.toBe("no_date");
  });

  it("사람이 닫은 약속은 저장된 판단보다 앞선다", async () => {
    await expect(stateOf({ markedState: "kept_late" })).resolves.toBe("kept");
    await expect(stateOf({ markedState: "cancelled" })).resolves.toBe("closed");
  });

  it("칸을 옮기고, 닫힌 약속도 모두 넣으며, 본 열쇠가 먼저다", async () => {
    const tables = {
      consultingPromise: [
        promiseRow({ id: "old", customerKey: "b:1234567890", state: "cancelled" }),
        promiseRow({ id: "p1", kind: "task", what: "서류 보내기", fromDate: "2026-12-14", dueTime: "15:00", version: 7 }),
      ],
    };
    const rows = await answer({ tables }, "promises", company({ aliases: ["b:1234567890"] }));
    expect(byKey(rows)).toEqual(["p1", "old"]);
    expect(rows?.[0]).toEqual({
      id: "p1",
      kind: "task",
      what: "서류 보내기",
      madeOn: "2026-12-10",
      dueOn: "2026-12-22",
      dueTime: "15:00",
      fromOn: "2026-12-14",
      state: "open",
      version: 7,
      createdAt: Date.parse("2026-12-10T05:00:00.000Z"),
    });
  });

  it("고객이 직접 정한 다음 연락일을 약속으로 더한다", async () => {
    const rows = await answer({}, "promises", company({ nextContact: "2026-12-29", lastContact: "2026-12-15" }));
    expect(rows).toEqual([
      {
        id: "next:2026-12-29",
        kind: "contact",
        what: "",
        madeOn: "2026-12-15",
        dueOn: "2026-12-29",
        dueTime: "",
        fromOn: null,
        state: "open",
        version: 3,
      },
    ]);
  });

  it("전화를 안 받아 다시 걸기로 잡은 날은 고객과 정한 날이 아니다", async () => {
    const retry = async (nextContact: string, missed: number) =>
      (await answer({}, "promises", company({ nextContact, missed, lastContact: "2026-12-22" })))?.map((row) => row.retry);
    // 한 번 안 받으면 다음 근무일, 두 번이면 이틀 뒤, 세 번부터 닷새 뒤로 잡는다.
    expect(await retry("2026-12-23", 1)).toEqual([true]);
    expect(await retry("2026-12-24", 1)).toEqual([undefined]);
    expect(await retry("2026-12-24", 2)).toEqual([true]);
    expect(await retry("2026-12-30", 3)).toEqual([true]);
    expect(await retry("2026-12-31", 7)).toEqual([undefined]);
    expect(await retry("2026-12-23", 0)).toEqual([undefined]);
  });

  it("그날을 정한 가장 새 표시의 시각을 싣고, 표시를 못 읽어도 약속은 낸다", async () => {
    const target = company({ nextContact: "2026-12-29", lastContact: "2026-12-15" });
    const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
    const timeOf = async (...rows: Row[]) => (await answer({ tables: { consultingFollowupMark: rows } }, "promises", target))?.[0]?.dueTime;
    const timed = markRow({ itemKey: "check_in||1", nextAt: "2026-12-29 14:30", updatedAt: at("2026-12-20") });
    expect(await timeOf(timed)).toBe("14:30");
    expect(await timeOf(timed, markRow({ itemKey: "first_contact||1", nextAt: "2026-12-29", updatedAt: at("2026-12-21") }))).toBe("");
    expect(await timeOf(markRow({ nextAt: "2026-12-30 14:30" }))).toBe("");
    const store = setup();
    vi.spyOn(store.db.consultingFollowupMark, "findMany").mockRejectedValue(new Error("표를 못 읽음"));
    const rows = (await store.readers.promises(contextOf(target))).get("c1");
    expect(rows).toMatchObject([{ id: "next:2026-12-29", dueOn: "2026-12-29", dueTime: "" }]);
  });

  it("옛 열쇠의 날짜만 있는데 저장이 잠그며 빈 줄을 만든 고객은 판이 0 이다", async () => {
    const locked = company({ nextContact: "2026-12-29", version: 1, staleKeys: [{ customerKey: "old", ownerName: "" }] });
    expect(await answer({}, "promises", locked)).toMatchObject([{ id: "next:2026-12-29", version: 0 }]);
  });

  it.each([
    ["2026-12-29", "2026-12-29", "2026-12-28"],
    ["2026-12-29", "2026-12-30", "2026-12-28"],
    // 약속한 날의 앞날이 쉬는 날이면 그 앞 근무일이다.
    ["2026-12-28", "2026-12-28", "2026-12-24"],
    ["2026-12-29", "2026-12-28", "2026-12-28"],
  ])("다음 연락일 %s · 마지막 연락 %s 이면 그 날짜를 말한 날은 %s", async (nextContact, lastContact, madeOn) => {
    const rows = await answer({}, "promises", company({ nextContact, lastContact }));
    expect(rows?.map((row) => row.madeOn)).toEqual([madeOn]);
  });

  it("통화 약속이 더 이르면 그 약속과 고객이 직접 정한 날을 모두 낸다", async () => {
    const target = company({ nextContact: "2026-12-29", mergedNext: "2026-12-22", lastContact: "2026-12-15" });
    const rows = await answer({ tables: { consultingPromise: [promiseRow()] } }, "promises", target);
    expect(rows?.map((row) => [row.id, row.dueOn])).toEqual([
      ["p1", "2026-12-22"],
      ["next:2026-12-29", "2026-12-29"],
    ]);
    // 통화 약속만 있으면 그 약속을 두 번 내지 않는다.
    const only = company({ mergedNext: "2026-12-22" });
    expect(byKey(await answer({ tables: { consultingPromise: [promiseRow({ dueDate: "2026-12-24" })] } }, "promises", only))).toEqual(["p1"]);
  });

  it("마지막 연락일이 없으면 시작일, 그것도 없으면 그 날짜를 말한 날로 본다", async () => {
    const started = await answer({}, "promises", company({ nextContact: "2026-12-29" }));
    const unknown = await answer({}, "promises", company({ nextContact: "2026-12-29", signal: null }));
    expect([started?.[0]?.madeOn, unknown?.[0]?.madeOn]).toEqual(["2026-11-01", "2026-12-29"]);
  });

  it("같은 날의 열린 연락 약속이 있으면 더하지 않는다", async () => {
    const target = company({ nextContact: "2026-12-22" });
    const open = await answer({ tables: { consultingPromise: [promiseRow()] } }, "promises", target);
    expect(byKey(open)).toEqual(["p1"]);
    const kept = await answer({ tables: { consultingPromise: [promiseRow({ state: "kept" })] } }, "promises", target);
    expect(byKey(kept)).toEqual(["p1", "next:2026-12-22"]);
    const work = await answer({ tables: { consultingPromise: [promiseRow({ kind: "task" })] } }, "promises", target);
    expect(byKey(work)).toEqual(["p1", "next:2026-12-22"]);
  });

  it("같은 날 정책의 할 일이 이미 뜨는 고객에게는 약속을 더하지 않고, 그런 줄이 없는 고객에게는 남긴다", async () => {
    const hold = (dateKey: string) => ({ stage: "decided", decision: "hold", followUpAt: new Date(`${dateKey}T00:00:00Z`) });
    const policy = (over: Partial<GuideMatch> = {}, applyEnd: Date | null = null): GuideMatch => ({
      bucket: { bucketKey: "p1", category: "정책자금", applyEnd },
      tier: "high",
      unstructured: false,
      amountMaxWon: null,
      stage: hold("2026-12-29"),
      inProgress: false,
      dismissed: false,
      ...over,
    });
    const added = async (match: GuideMatch, row: Partial<GuideStageRow> = {}) => {
      const target = company({ nextContact: "2026-12-29", matches: [match] });
      if (match.stage) target.loaded.stages.set("p1", { ...match.stage, bucketKey: "p1", goneAt: null, applyEnd: null, ...row } as GuideStageRow);
      return byKey(await answer({}, "promises", target));
    };
    const asked = { stage: "guided", decision: null, followUpAt: null };
    const going = { stage: "decided", decision: "go", followUpAt: null };
    const passed = new Date("2026-12-22T05:00:00Z");

    // 미룬 날이 같거나, 따로 정한 날 없이 답을 기다리면 그 정책의 할 일이 그날 뜬다.
    for (const stage of [hold("2026-12-29"), asked, { ...hold("2026-12-29"), followUpAt: null }]) {
      expect(await added(policy({ stage }))).toEqual([]);
    }
    // 새 정책, 신청하기로 한 정책, 빠진 정책, 날짜가 다른 정책, 신청한 정책, 접수 마감이 지난 정책만 있으면 남긴다.
    for (const stage of [null, going, hold("2026-12-30"), { ...hold("2026-12-29"), stage: "applied" }]) {
      expect(await added(policy({ stage }))).toEqual(["next:2026-12-29"]);
    }
    expect(await added(policy({ stage: asked }), { goneAt: new Date("2026-12-20T00:00:00Z") })).toEqual(["next:2026-12-29"]);
    for (const stage of [hold("2026-12-29"), asked]) {
      expect(await added(policy({ stage }, passed))).toEqual(["next:2026-12-29"]);
    }
  });
});

// ── 통화에서 못 받았다고 한 서류 ────────────────────────────────

describe("loosePromiseReader", () => {
  const read = (tables: Record<string, readonly Row[]>) => loosePromiseReader(memory(tables).db)();

  it("어느 고객사 줄의 열쇠 · 별칭에도 없는 약속만 고객 약속과 같은 꼴로 돌려준다", async () => {
    const policyDeadlineCompany = [
      { customerKey: "c1", aliases: ["b:1234567890"] },
      { customerKey: "c2", aliases: [] },
    ];
    const consultingPromise = [
      promiseRow({ id: "main" }),
      promiseRow({ id: "alias", customerKey: "b:1234567890" }),
      promiseRow({ id: "other", customerKey: "c2" }),
      promiseRow({ id: "lost", customerKey: "c9", kind: "task", fromDate: "2026-12-14", dueTime: "15:00", version: 7 }),
      promiseRow({ id: "nobody", customerKey: "", markedState: "cancelled" }),
    ];
    await expect(read({ consultingPromise, policyDeadlineCompany })).resolves.toEqual([
      {
        id: "lost",
        kind: "task",
        what: "다시 전화드리겠습니다",
        madeOn: "2026-12-10",
        dueOn: "2026-12-22",
        dueTime: "15:00",
        fromOn: "2026-12-14",
        state: "open",
        version: 7,
        createdAt: Date.parse("2026-12-10T05:00:00.000Z"),
      },
      expect.objectContaining({ id: "nobody", state: "closed" }),
    ]);
  });

  it("고객 쪽이 읽지 않는 전화번호 별칭 · 메일의 약속도 빠뜨리지 않는다", async () => {
    const policyDeadlineCompany = [
      { customerKey: "b:1234567890", aliases: ["p:1011112222"] },
      { customerKey: "p:1033334444", aliases: [] },
    ];
    const consultingPromise = [
      promiseRow({ id: "phone-alias", customerKey: "p:1011112222" }),
      promiseRow({ id: "phone-main", customerKey: "p:1033334444" }),
      promiseRow({ id: "phone-mail", customerKey: "p:1033334444", sourceKind: "email" }),
    ];
    const found = await read({ consultingPromise, policyDeadlineCompany });
    expect(found.map(({ id }) => id)).toEqual(["phone-alias", "phone-mail"]);
  });

  it("고객사 줄을 하나도 못 읽었으면 모든 약속을 주인 없는 것으로 내지 않는다", async () => {
    await expect(read({ consultingPromise: [promiseRow({ customerKey: "c9" })] })).resolves.toEqual([]);
  });
});

describe("callDocs", () => {
  const BIZ = "b:1234567890";
  const target = () => company({ key: BIZ, signal: null });
  const rows = (names: string[], over: Row = {}) => ({
    consultingCallReading: [
      reading({ customerKey: BIZ, calledOn: "2026-12-10", missingDocs: names.map((name) => ({ name, quote: "원문" })), ...over }),
    ],
  });
  const file = (over: Partial<HeldFile> = {}): HeldFile => ({ url: "u", name: "납세증명서.pdf", uploadedYmd: "20261210", ...over });
  const listed = async (names: string[], files: HeldFile[]) =>
    answer({ tables: rows(names), files: { "1234567890": files } }, "callDocs", target());
  /** 아직 안 받은 것의 이름. */
  const left = async (names: string[], files: HeldFile[]) => (await listed(names, files))?.filter((d) => !d.got).map((d) => d.name);

  it("ERP 와 같은 열쇠를 만들고 원문은 싣지 않는다", async () => {
    await expect(answer({ tables: rows([" 납세증명서 ", "", "  "]) }, "callDocs", target())).resolves.toEqual([
      { key: "docs:tiro:s1:5f43ccc4d2481d10", name: "납세증명서", calledOn: "2026-12-10", got: false },
    ]);
  });

  it("읽음이 끝난 통화의 것만, 목록이 아니면 없는 것으로 본다", async () => {
    await expect(answer({ tables: rows(["납세증명서"], { status: "failed" }) }, "callDocs", target())).resolves.toEqual([]);
    await expect(answer({ tables: rows([], { missingDocs: { name: "납세증명서" } }) }, "callDocs", target())).resolves.toEqual([]);
  });

  it("받은 서류도 빼지 않고 「받음」으로 낸다", async () => {
    await expect(listed(["납세증명서", "사업자등록증"], [file()])).resolves.toMatchObject([
      { name: "납세증명서", calledOn: "2026-12-10", got: true },
      { name: "사업자등록증", calledOn: "2026-12-10", got: false },
    ]);
  });

  it("통화한 날이나 그 뒤에 올라온 그 서류가 있을 때만 받음이다", async () => {
    await expect(left(["납세증명서"], [file()])).resolves.toEqual([]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: "20261209" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: "20261209", docYmd: "20261215" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: undefined, docYmd: "20261215" })])).resolves.toEqual([]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: undefined })])).resolves.toEqual(["납세증명서"]);
  });

  it("다른 종류 · 다른 회사 · 시스템이 만든 파일로는 받음이 아니다", async () => {
    await expect(left(["납세증명서"], [file({ name: "사업자등록증.pdf" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ otherCompany: true })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ system: true })])).resolves.toEqual(["납세증명서"]);
  });

  it("이름만으로 종류를 모르는 서류는 받음이 아니다", async () => {
    await expect(left(["대표님이 말한 그 자료"], [file()])).resolves.toEqual(["대표님이 말한 그 자료"]);
  });

  it("두 서류를 함께 말했으면 하나만 올라와서는 받음이 아니다", async () => {
    const both = "사업자등록증, 납세증명서";
    await expect(left([both], [file()])).resolves.toEqual([both]);
    await expect(left([both], [file(), file({ name: "사업자등록증.pdf" })])).resolves.toEqual([]);
  });

  it("사업자번호가 없으면 첨부를 찾지 않고 받음이 아니다", async () => {
    const tables = { consultingCallReading: [reading({ missingDocs: [{ name: "납세증명서", quote: "" }] })] };
    const { readers, companyFiles } = setup({ tables });
    const found = (await readers.callDocs(contextOf(company()))).get("c1");
    expect(found?.map((d) => [d.name, d.got])).toEqual([["납세증명서", false]]);
    expect(companyFiles).not.toHaveBeenCalled();
  });

  it("통화한 날이나 그 뒤에 「받음」으로 표시한 공통 서류는 파일이 없어도 받음이다", async () => {
    const at = async (on: Record<string, string>, names = ["국세 납세증명서"], key = BIZ) => {
      const commonMarks = async () => new Map([[key, new Map(Object.entries(on))]]);
      return (await answer({ tables: rows(names), app: { commonMarks } }, "callDocs", target()))?.map((doc) => doc.got);
    };
    await expect(at({ taxNat: "2026-12-10" })).resolves.toEqual([true]);
    // 받은 뒤 통화에서 또 부탁했으면 새 부탁이다.
    await expect(at({ taxNat: "2026-12-09" })).resolves.toEqual([false]);
    await expect(at({ taxLocal: "2026-12-20" })).resolves.toEqual([false]);
    await expect(at({ taxNat: "2026-12-20" }, ["대표님이 말한 그 자료"])).resolves.toEqual([false]);
    await expect(at({ taxNat: "2026-12-20" }, ["국세 납세증명서"], "b:9999999999")).resolves.toEqual([false]);
  });

  it("통화에서 들은 서류가 없으면 표시를 읽지 않는다", async () => {
    const commonMarks = vi.fn(async () => new Map());
    await answer({ tables: rows([]), app: { commonMarks } }, "callDocs", target());
    expect(commonMarks).not.toHaveBeenCalled();
  });

  it("첨부를 못 읽으면 던진다", async () => {
    const companyFiles = async () => Promise.reject(new Error("끊김"));
    const { readers } = setup({ tables: rows(["납세증명서"]), app: { companyFiles } });
    await expect(readers.callDocs(contextOf(target()))).rejects.toThrow("끊김");
  });
});

// ── 내용을 알 수 없는 통화 ──────────────────────────────────────

describe("calls", () => {
  const found = async (over: Row, more: Row[] = []) =>
    answer({ tables: { consultingCallReading: [reading(over)], consultingFollowupMark: more } }, "calls");

  it("네 번 실패했거나 원문이 없는 통화만 낸다", async () => {
    await expect(found({ status: "failed", attempts: 4 })).resolves.toEqual([{ key: "tiro:s1", on: "2026-12-10", trouble: "read_failed" }]);
    await expect(found({ status: "failed", attempts: 3 })).resolves.toEqual([]);
    await expect(found({ status: "skipped", skipWhy: "no_text" })).resolves.toEqual([{ key: "tiro:s1", on: "2026-12-10", trouble: "no_text" }]);
    await expect(found({ status: "skipped", skipWhy: "too_short" })).resolves.toEqual([]);
    await expect(found({ status: "skipped", skipWhy: "same_call" })).resolves.toEqual([]);
    await expect(found({ status: "done", attempts: 9 })).resolves.toEqual([]);
  });

  it("오늘부터 30일 전까지만 낸다", async () => {
    const failed = { status: "failed", attempts: 4 };
    await expect(found({ ...failed, calledOn: "2026-11-23" })).resolves.toHaveLength(1);
    await expect(found({ ...failed, calledOn: "2026-11-22" })).resolves.toEqual([]);
    await expect(found({ ...failed, calledOn: TODAY })).resolves.toHaveLength(1);
    await expect(found({ ...failed, calledOn: "2026-12-24" })).resolves.toEqual([]);
  });

  it("글을 적은 통화는 뺀다. 다시 보기 표시는 빼지 않는다", async () => {
    const failed = { status: "failed", attempts: 4 };
    const key = "call_note|c:tiro:s1|1";
    await expect(found(failed, [markRow({ itemKey: key })])).resolves.toEqual([]);
    await expect(found(failed, [markRow({ itemKey: key, state: "later" })])).resolves.toHaveLength(1);
    await expect(found(failed, [markRow({ itemKey: "call_note|c:tiro:s2|1" })])).resolves.toHaveLength(1);
  });
});

// ── 안내 차례 ──────────────────────────────────────────────────

describe("turn", () => {
  const listed = { key: "c1", reason: "turn" as const, bucketKeys: ["b1"] };

  it("담당의 장에 올라 있으면 그 날, 기다리면 예상 날짜, 둘 다 아니면 없음", async () => {
    await expect(answer({ sheets: [sheet({ rows: [listed] })] }, "turn")).resolves.toEqual({ on: TODAY, nextOpenOn: null, ours: true });
    await expect(answer({ sheets: [sheet({ later: [{ key: "c1", on: "2026-12-29" }] })] }, "turn")).resolves.toEqual({
      on: "2026-12-29",
      nextOpenOn: null,
      ours: true,
    });
    await expect(answer({ sheets: [sheet()] }, "turn")).resolves.toEqual({ on: null, nextOpenOn: null });
    await expect(answer({}, "turn")).resolves.toEqual({ on: null, nextOpenOn: null });
  });

  it.each(["promise", "docs", "urgent"] as const)("고객과 정한 날이나 마감(%s)으로 오른 줄은 우리 순번이 아니다", async (reason) => {
    await expect(answer({ sheets: [sheet({ rows: [{ ...listed, reason }] })] }, "turn")).resolves.toEqual({ on: TODAY, nextOpenOn: null });
  });

  it("별칭으로 적힌 줄과 겹치면 하나라도 고객과 정한 날이면 우리 순번이 아니다", async () => {
    const rows = [listed, { ...listed, key: "b:1234567890", reason: "promise" as const }];
    await expect(answer({ sheets: [sheet({ rows })] }, "turn", company({ aliases: ["b:1234567890"] }))).resolves.toEqual({ on: TODAY, nextOpenOn: null });
  });

  it("오늘 이하 가장 새 장 하나만 본다 — 쉬는 날에는 지난 장이다", async () => {
    const sheets = [
      sheet({ dateKey: "2026-12-21", rows: [listed] }),
      sheet({ dateKey: "2026-12-18", later: [{ key: "c1", on: "2026-12-30" }] }),
      sheet({ dateKey: "2026-12-24", later: [{ key: "c1", on: "2026-12-31" }] }),
    ];
    await expect(answer({ sheets }, "turn")).resolves.toEqual({ on: "2026-12-21", nextOpenOn: null, ours: true });
  });

  it("다른 담당의 장은 보지 않고, 별칭으로 적힌 줄도 찾는다", async () => {
    const sheets = [
      sheet({ owner: "박담당", rows: [listed] }),
      sheet({ dateKey: "2026-12-22", rows: [{ ...listed, key: "b:1234567890" }] }),
    ];
    await expect(answer({ sheets }, "turn", company({ aliases: ["b:1234567890"] }))).resolves.toEqual({
      on: "2026-12-22",
      nextOpenOn: null,
      ours: true,
    });
  });

  it("담당이 여럿이고 장의 날짜가 달라도 저마다 자기 장을 본다", async () => {
    const sheets = [
      sheet({ dateKey: "2026-12-21", later: [{ key: "c1", on: "2027-01-04" }] }),
      sheet({ owner: "박담당", dateKey: TODAY, rows: [{ ...listed, key: "c2" }] }),
      sheet({ owner: "박담당", dateKey: "2026-12-21", rows: [listed] }),
    ];
    const { readers, queries } = setup({ sheets });
    const found = await readers.turn(contextOf(company(), company({ key: "c2", owner: "박담당" })));
    expect([found.get("c1")?.on, found.get("c2")?.on]).toEqual(["2027-01-04", TODAY]);
    expect(queries("policyGuideDay")).toEqual([
      {
        where: { dateKey: { lt: "2026-12-24" } },
        orderBy: [{ owner: "asc" }, { dateKey: "desc" }],
        distinct: ["owner"],
        select: { owner: true, dateKey: true },
      },
    ]);
  });

  it("맞는 정책의 접수 예정 공고 가운데 가장 이른 접수 시작일을 싣는다", async () => {
    const policyAnnouncement = [
      announcement("b1-1", "2027-01-20T00:00:00.000Z"),
      announcement("b1-2", "2027-01-11T15:00:00.000Z"),
      // 「해당 없음」으로 뺀 정책 · 맞지 않는 정책 · 이미 연 공고 · 날을 모르는 공고.
      announcement("b2-1", "2026-12-28T00:00:00.000Z"),
      announcement("b9-1", "2026-12-28T00:00:00.000Z"),
      announcement("b3-1", "2026-12-01T00:00:00.000Z"),
      announcement("b3-2", null),
    ];
    const target = company({ matches: [matchOf("b1"), matchOf("b2", { dismissed: true }), matchOf("b3")] });
    await expect(answer({ tables: { policyAnnouncement } }, "turn", target)).resolves.toEqual({ on: null, nextOpenOn: "2027-01-12" });
  });

  it("맞는 정책이 없으면 공고를 읽지 않는다", async () => {
    const { readers, queries } = setup();
    await readers.turn(contextOf(company({ matches: [matchOf("b2", { dismissed: true })] })));
    expect(queries("policyAnnouncement")).toEqual([]);
  });

  it("담당이 없으면 읽지 않는다", async () => {
    const { readers, log } = setup();
    await expect(readers.turn(contextOf(company({ owner: "" })))).resolves.toEqual(new Map([["c1", { on: null, nextOpenOn: null }]]));
    expect(log).toEqual([]);
  });
});

// ── 무연락 경보 ────────────────────────────────────────────────

describe("alarm", () => {
  const off = { days: null, on: null };
  const found = async (rows: Row[], target = company()) => answer({ tables: { consultingEscalation: rows } }, "alarm", target);

  it("가장 새 경보를 낸다", async () => {
    const rows = [
      escalation(),
      escalation({ stage: "d14", sentAt: new Date("2026-12-22T15:30:00.000Z"), createdAt: new Date("2026-12-22T15:00:00.000Z") }),
    ];
    await expect(found(rows)).resolves.toEqual({ days: 14, on: "2026-12-23" });
    await expect(found([escalation({ stage: "d21", state: "claimed", sentAt: null })])).resolves.toEqual({ days: 21, on: "2026-12-17" });
    await expect(found([escalation({ state: "unsure" })])).resolves.toEqual({ days: 7, on: "2026-12-17" });
  });

  it("보내지 않은 것과 다른 갈래는 보지 않는다", async () => {
    await expect(found([escalation({ state: "failed" }), escalation({ state: "skipped" })])).resolves.toEqual(off);
    await expect(found([escalation({ stage: "claim" }), escalation({ stage: "policy" })])).resolves.toEqual(off);
  });

  it("조용해진 뒤에 연락이 있었으면 꺼진 것이다", async () => {
    const after = company({ signal: signal({ lastContactDate: "2026-12-11" }) });
    const same = company({ signal: signal({ lastContactDate: "2026-12-10" }) });
    await expect(found([escalation()], after)).resolves.toEqual(off);
    await expect(found([escalation()], same)).resolves.toEqual({ days: 7, on: "2026-12-17" });
  });

  it("신호 줄보다 새 통화 읽음이 있어도 꺼진다", async () => {
    const tables = { consultingEscalation: [escalation()], consultingCallReading: [reading({ calledOn: "2026-12-18" })] };
    await expect(answer({ tables }, "alarm")).resolves.toEqual(off);
  });
});

// ── 표시 ───────────────────────────────────────────────────────

describe("marks", () => {
  it("새것부터 담고 날짜는 KST 다", async () => {
    const tables = {
      consultingFollowupMark: [
        markRow({ itemKey: "a", updatedAt: new Date("2026-12-20T01:00:00.000Z") }),
        markRow({ itemKey: "b", state: "later", until: "2027-01-04", version: 4, updatedAt: new Date("2026-12-22T15:30:00.000Z") }),
      ],
    };
    await expect(answer({ tables }, "marks")).resolves.toEqual([
      { key: "b", state: "later", until: "2027-01-04", on: "2026-12-23", version: 4, at: Date.UTC(2026, 11, 22, 15, 30), missed: false },
      { key: "a", state: "done", until: null, on: "2026-12-20", version: 1, at: Date.UTC(2026, 11, 20, 1), missed: false },
    ]);
  });

  it("「전화를 안 받음」으로 넘긴 표시만 안 받은 것으로 읽는다", async () => {
    const tables = {
      consultingFollowupMark: [
        markRow({ itemKey: "a", state: "later", note: "전화를 안 받음", updatedAt: new Date("2026-12-22T01:00:00.000Z") }),
        markRow({ itemKey: "b", state: "done", note: "전화를 안 받음", updatedAt: new Date("2026-12-21T01:00:00.000Z") }),
        markRow({ itemKey: "c", state: "later", note: "내일 다시", updatedAt: new Date("2026-12-20T01:00:00.000Z") }),
      ],
    };
    const rows = await answer({ tables }, "marks");
    expect(rows).toMatchObject([{ key: "a", missed: true }, { key: "b", missed: false }, { key: "c", missed: false }]);
  });

  it("시각은 다시 볼 날의 것만, 횟수와 막힘은 있을 때만 싣는다", async () => {
    const until = "2026-12-29";
    const one = async (over: Row) => (await answer({ tables: { consultingFollowupMark: [markRow({ state: "later", until, ...over })] } }, "marks"))![0]!;
    const extras = async (over: Row) => {
      const { time, missedCount, blocked } = await one(over);
      return { time, missedCount, blocked };
    };
    const none = { time: undefined, missedCount: undefined, blocked: undefined };
    expect(await extras({ nextAt: "2026-12-29 14:30" })).toEqual({ ...none, time: "14:30" });
    expect(await extras({ nextAt: "2026-12-29" })).toEqual(none);
    expect(await extras({ nextAt: "2026-12-30 14:30" })).toEqual(none);
    expect(await extras({ missed: 2 })).toEqual({ ...none, missedCount: 2 });
    // 횟수 칸이 없던 때의 표시다.
    expect(await extras({ note: "전화를 안 받음" })).toEqual({ ...none, missedCount: 1 });
    expect(await extras({ blocked: "no_docs", note: "세무서가 쉬는 날" })).toEqual({ ...none, blocked: { reason: "no_docs", memo: "세무서가 쉬는 날" } });
    expect(await extras({ blocked: "모르는 까닭" })).toEqual(none);
  });

  describe("표시를 저장으로 남겼나, 미루기로 남겼나", () => {
    const itemKey = "promise|m:p1|1";
    const later = (day: string, over: Row = {}) => markRow({ itemKey, state: "later", until: "2027-01-20", updatedAt: new Date(`${day}T02:00:00.000Z`), ...over });
    const logged = (day: string, action: string, over: Row = {}) =>
      saveRow({ id: `a-${day}`, action: `consulting-duty-${action}`, createdAt: new Date(`${day}T02:00:00.000Z`), ...over }, { before: { mark: { customerKey: "c1", itemKey, row: null } } });
    const wroteOf = async (mark: Row, ...auditLog: Row[]) => (await answer({ tables: { consultingFollowupMark: [mark], auditLog } }, "marks"))![0]!.wrote;

    it("같은 때에 그 표시를 적은 저장 기록에서 안다", async () => {
      expect(await wroteOf(later("2026-12-20"), logged("2026-12-20", "save"))).toBe("save");
      expect(await wroteOf(later("2026-12-20"), logged("2026-12-20", "delay"))).toBe("delay");
      expect(await wroteOf(later("2026-12-20"), logged("2026-12-20", "callback"))).toBe("callback");
      expect(await wroteOf(later("2026-12-01"), logged("2026-12-01", "callback"))).toBe("callback");
      expect(await wroteOf(later("2026-12-20"), logged("2026-12-20", "missed"))).toBeUndefined();
      expect(await wroteOf(later("2026-12-20"), logged("2026-12-19", "save"))).toBeUndefined();
      expect(await wroteOf(later("2026-12-20", { itemKey: "promise|m:p2|1" }), logged("2026-12-20", "save"))).toBeUndefined();
      expect(await wroteOf(later("2026-12-20"))).toBeUndefined();
    });

    it("14일보다 오래된 표시는 앞날을 가리키거나 고객의 답이 아직 쓰일 때만 그 기록을 따로 찾는다", async () => {
      expect(await wroteOf(later("2026-12-01"), logged("2026-12-01", "save"))).toBe("save");
      expect(await wroteOf(later("2026-12-01"), logged("2026-12-01", "delay"))).toBe("delay");
      const asked = async (mark: Row) => {
        const store = setup({ tables: { consultingFollowupMark: [mark] } });
        await store.readers.marks(contextOf(company()));
        return store.queries("auditLog").length;
      };
      expect(await asked(later("2026-12-01"))).toBe(2);
      const past = { until: "2026-12-22" };
      const done = { state: "done", until: null };
      // 정한 날이 지났어도 고객과 정한 날이었는지, 「지금은 안 하기로 함」이었는지는 남는다.
      for (const key of [itemKey, "promise:p1", "interview||1", "first_contact||1", "contract|b1|1"]) {
        expect(await asked(later("2026-12-01", { ...past, itemKey: key })), key).toBe(2);
      }
      for (const key of ["docs||1", "check_in||1", "received|b1|1"]) expect(await asked(later("2026-12-01", { ...past, itemKey: key })), key).toBe(1);
      for (const key of ["interview||1", "first_contact||1"]) expect(await asked(later("2026-12-01", { ...done, itemKey: key })), key).toBe(2);
      expect(await asked(later("2026-12-01", done))).toBe(1);
      expect(await asked(later("2026-12-20"))).toBe(1);
    });

    it("저장 기록을 못 읽어도 표시는 낸다", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const store = setup({ tables: { consultingFollowupMark: [later("2026-12-20")] } });
      vi.spyOn(store.db.auditLog, "findMany").mockRejectedValue(new Error("표를 못 읽음"));
      const rows = (await store.readers.marks(contextOf(company()))).get("c1")!;
      expect(rows).toMatchObject([{ key: itemKey, until: "2027-01-20" }]);
      expect(rows[0]!.wrote).toBeUndefined();
    });
  });

  it("같은 열쇠가 본 열쇠와 별칭에 있으면 본 열쇠 것만 쓴다", async () => {
    const tables = {
      consultingFollowupMark: [
        markRow({ customerKey: "b:1234567890", state: "dropped", updatedAt: new Date("2026-12-22T09:00:00.000Z") }),
        markRow({ state: "done", updatedAt: new Date("2026-12-10T09:00:00.000Z") }),
      ],
    };
    const rows = await answer({ tables }, "marks", company({ aliases: ["b:1234567890"] }));
    expect(rows?.map((m) => m.state)).toEqual(["done"]);
  });

  it("저장용 읽기는 같은 적재에서 표를 한 번만 읽는다", async () => {
    const store = setup({ tables: { consultingFollowupMark: [markRow()] } });
    const ctx = contextOf(company());
    await store.readers.marks(ctx);
    const stored = await markReader(store.db)(ctx);
    expect(stored.get("c1")).toMatchObject([{ customerKey: "c1", itemKey: "promise:p1", note: "통화함", byName: "김담당", version: 1 }]);
    expect(store.queries("consultingFollowupMark")).toHaveLength(1);
  });
});

// ── 오늘 끝낸 일 ───────────────────────────────────────────────

describe("doneToday", () => {
  const today = (hour = "01") => new Date(`${TODAY}T${hour}:00:00.000Z`);
  const marked = async (rows: Row[], target = company()) => answer({ tables: { consultingFollowupMark: rows } }, "doneToday", target);
  const recorded = async (rows: Row[], target = company({ stages: [["b1", "j1"], ["b2", "j2"]] })) =>
    answer({ tables: { consultingPolicyJourneyEvent: rows } }, "doneToday", target);

  it("오늘 처리한 새 열쇠 표시는 할 일 열쇠와 같은 모양이다", async () => {
    const rows = [markRow({ itemKey: "guide|b1|2", updatedAt: today() })];
    await expect(marked(rows, company({ stages: [["b1", "j1"]] }))).resolves.toEqual([
      {
        id: "c1|guide|b1|2",
        kind: "guide",
        customerKey: "c1",
        companyName: "가나상사",
        bucketKey: "b1",
        againOn: null,
        at: `${TODAY}T01:00:00.000Z`,
        undo: null,
      },
    ]);
  });

  it.each([
    ["promise:p1", "promise"],
    ["review:o1", "review"],
    ["contract:o1:selected", "contract"],
    ["docs:tiro:s1:abc", "docs"],
    ["proof:x1", "proof"],
    ["docs||1", "docs"],
    ["call_note|c:tiro:s1|1", "call_note"],
  ])("표시 %s → %s", async (itemKey, kind) => {
    const rows = await marked([markRow({ itemKey, updatedAt: today() })]);
    expect(rows).toMatchObject([{ kind, bucketKey: null }]);
  });

  it("오늘 미룬 표시는 다시 나올 날과 함께 넣는다", async () => {
    const rows = await marked([markRow({ itemKey: "deal||1", state: "later", until: "2026-12-31", updatedAt: today() })]);
    expect(rows).toMatchObject([{ id: "c1|deal||1", kind: "deal", againOn: "2026-12-31" }]);
  });

  it("어제 것 · 안 함 · 모르는 열쇠는 넣지 않는다", async () => {
    await expect(marked([markRow({ updatedAt: new Date("2026-12-22T14:59:00.000Z") })])).resolves.toEqual([]);
    await expect(marked([markRow({ state: "dropped", updatedAt: today() })])).resolves.toEqual([]);
    await expect(marked([markRow({ itemKey: "modusign:1", updatedAt: today() })])).resolves.toEqual([]);
    await expect(marked([markRow({ itemKey: "낯선|b1|1", updatedAt: today() })])).resolves.toEqual([]);
  });

  it.each([
    ["guide", "guide", {}],
    ["decide", "answer", {}],
    ["apply", "apply", { result: "신청 끝냄" }],
    ["result", "review", {}],
  ])("기록 %s → %s", async (action, kind, result) => {
    await expect(recorded([event({ action })])).resolves.toEqual([
      {
        id: `c1|${kind}|b1|1`,
        kind,
        customerKey: "c1",
        companyName: "가나상사",
        bucketKey: "b1",
        againOn: null,
        at: `${TODAY}T02:00:00.000Z`,
        ...result,
        undo: null,
      },
    ]);
  });

  it.each([
    ["delay", "found", null, "guide"],
    ["stuck", "guided", null, "answer"],
    ["missed", "decided", "hold", "answer"],
    ["delay", "decided", "go", "apply"],
    ["stuck", "applied", "go", "review"],
    ["delay", "closed", "go", "look_back"],
  ])("미룬 기록 %s 은 %s(%s) 자리의 %s 할 일이다", async (action, fromStage, decision, kind) => {
    const rows = await recorded([event({ action, fromStage, before: { decision } })]);
    expect(rows).toMatchObject([{ id: `c1|${kind}|b1|1`, kind, againOn: null }]);
  });

  it.each([
    ["2026-12-29T15:00:00.000Z", "2026-12-30"],
    // 오늘이거나 지난 날이면 다시 나올 날이 아니다.
    [`${TODAY}T09:00:00.000Z`, null],
  ])("미룬 기록은 단계 줄의 다시 연락할 날 %s 을 싣는다", async (followUpAt, againOn) => {
    const target = company({ stages: [["b1", "j1"]], followUpAt: new Date(followUpAt) });
    await expect(recorded([event({ action: "delay" })], target)).resolves.toMatchObject([{ againOn }]);
    // 끝낸 일에는 싣지 않는다.
    await expect(recorded([event()], target)).resolves.toMatchObject([{ againOn: null }]);
  });

  it("같은 할 일을 끝낸 뒤 미뤘으면 늦은 것 하나만 남고, 되돌린 미루기는 뺀다", async () => {
    const decided = event({ action: "decide" });
    const delayed = event({ id: "e2", action: "delay", fromStage: "guided", at: new Date(`${TODAY}T03:00:00.000Z`) });
    const target = company({ stages: [["b1", "j1"]], followUpAt: new Date("2026-12-29T00:00:00.000Z") });
    await expect(recorded([decided, delayed], target)).resolves.toMatchObject([{ id: "c1|answer|b1|1", againOn: "2026-12-29" }]);
    const undo = event({ id: "u1", action: "undo", refKind: "event", refId: "e2" });
    await expect(recorded([decided, delayed, undo], target)).resolves.toMatchObject([{ againOn: null }]);
  });

  it("되돌린 기록 · 사람이 아닌 기록 · 남의 단계 · 어제 · 다른 동작은 뺀다", async () => {
    await expect(recorded([event(), event({ id: "u1", action: "undo", refKind: "event", refId: "e1" })])).resolves.toEqual([]);
    await expect(recorded([event({ byName: "", byUserId: null })])).resolves.toEqual([]);
    await expect(recorded([event({ journeyId: "남의 줄" })])).resolves.toEqual([]);
    await expect(recorded([event({ at: new Date("2026-12-22T14:59:00.000Z") })])).resolves.toEqual([]);
    await expect(recorded([event({ action: "found" })])).resolves.toEqual([]);
    await expect(recorded([event({ at: new Date("2026-12-22T15:00:00.000Z") })])).resolves.toHaveLength(1);
  });

  it("같은 할 일을 표시와 기록이 함께 가리키면 한 번만, 늦은 때로 센다", async () => {
    const tables = {
      consultingFollowupMark: [markRow({ itemKey: "guide|b1|1", updatedAt: today("03") })],
      consultingPolicyJourneyEvent: [event()],
    };
    const rows = await answer({ tables }, "doneToday", company({ stages: [["b1", "j1"]] }));
    expect(rows).toMatchObject([{ id: "c1|guide|b1|1", at: `${TODAY}T03:00:00.000Z` }]);
  });

  describe("할 일 줄에서 한 저장", () => {
    const at = (hour: string) => new Date(`${TODAY}T${hour}:00:00.000Z`);
    const target = (over: CompanyOver = {}) => company({ stages: [["b1", "j1"]], stageVersion: 5, ...over });
    const saved = (auditLog: Row[], more: Record<string, Row[]> = {}, who = target(), viewer: typeof ME | null = ME) =>
      answer({ tables: { auditLog, ...more }, app: { viewer: viewer ?? undefined } }, "doneToday", who);

    it("표시도 단계 기록도 남기지 않는 저장이 담기고, 내 저장이면 되돌릴 수 있다", async () => {
      const line = { id: "c1|paid|cl1|1", kind: "paid", customerKey: "c1", companyName: "가나상사", bucketKey: null, againOn: null, at: at("02").toISOString() };
      await expect(saved([saveRow()])).resolves.toEqual([{ ...line, undo: { by: "duty", version: 3 } }]);
      await expect(saved([saveRow({}, { by: "u9" })])).resolves.toEqual([{ ...line, undo: null }]);
      await expect(saved([saveRow()], {}, target(), null)).resolves.toEqual([{ ...line, undo: null }]);
    });

    it("저장할 때 남긴 결과의 이름을 넘긴다", async () => {
      await expect(saved([saveRow({}, { label: "성공보수 받음" })])).resolves.toMatchObject([{ kind: "paid", result: "성공보수 받음" }]);
    });

    it("저장할 때 남긴 이야기를 넘긴다", async () => {
      const talked = { how: "phone", text: "「성장 자금」 일로 통화했습니다. 결과는 「성공보수 받음」입니다.", promise: null };
      await expect(saved([saveRow({}, { talked })])).resolves.toMatchObject([{ kind: "paid", talked }]);
      expect((await saved([saveRow()]))![0]).not.toHaveProperty("talked");
    });

    it("관리자 일이면 그렇다고 알린다", async () => {
      await expect(saved([saveRow({ entityId: "c1|owner||1" }, { kind: "owner", admin: true })])).resolves.toMatchObject([{ kind: "owner", admin: true }]);
    });

    it("어제 저장 · 되돌린 저장은 뺀다", async () => {
      await expect(saved([saveRow({ createdAt: new Date("2026-12-22T14:59:00.000Z") })])).resolves.toEqual([]);
      const undo = saveRow({ id: "a2", action: "consulting-duty-undo", createdAt: at("03") }, { undoes: "a1" });
      await expect(saved([saveRow(), undo])).resolves.toEqual([]);
    });

    it("표시 · 단계 기록과 함께 남은 저장은 한 줄이고, 다시 나올 날을 넘겨받는다", async () => {
      const more = {
        consultingFollowupMark: [markRow({ itemKey: "guide|b1|1", state: "later", until: "2026-12-31", updatedAt: at("02") })],
        consultingPolicyJourneyEvent: [event({ action: "delay", before: { saved: { version: 5, company: {}, sides: [] } } })],
      };
      const auditLog = [saveRow({ action: "consulting-duty-delay", entityId: "c1|first_guide|b1|1" }, { kind: "first_guide", ...stageSave(5) })];
      const who = target({ followUpAt: new Date("2026-12-31T00:00:00.000Z") });
      await expect(saved(auditLog, more, who)).resolves.toEqual([
        {
          id: "c1|first_guide|b1|1",
          kind: "first_guide",
          customerKey: "c1",
          companyName: "가나상사",
          bucketKey: "b1",
          againOn: "2026-12-31",
          at: at("02").toISOString(),
          undo: { by: "duty", version: 3 },
        },
      ]);
    });

    it("같은 할 일을 두 번 저장했으면 늦은 저장만 되돌릴 수 있게 남는다", async () => {
      const twice = [saveRow({ id: "a2", createdAt: at("03") }, { version: 4 }), saveRow()];
      await expect(saved(twice)).resolves.toMatchObject([{ at: at("03").toISOString(), undo: { by: "duty", version: 4 } }]);
    });

    it("정책 작업판에서 단계를 되돌렸으면 그 할 일 저장도 빠진다", async () => {
      const auditLog = [saveRow({ entityId: "c1|guide|b1|1" }, { kind: "guide", ...stageSave(5) })];
      const events = [event(), event({ id: "u1", action: "undo", refKind: "event", refId: "e1", at: at("03") })];
      await expect(saved(auditLog, { consultingPolicyJourneyEvent: events })).resolves.toEqual([]);
    });

    it("그 뒤로 단계가 또 바뀌었으면 되돌릴 수 없다", async () => {
      const auditLog = [saveRow({ entityId: "c1|guide|b1|1" }, { kind: "guide", ...stageSave(4) })];
      await expect(saved(auditLog)).resolves.toMatchObject([{ bucketKey: "b1", undo: null }]);
    });

    it("전화번호 열쇠를 같이 쓰는 다른 업체의 저장은 담지 않는다", async () => {
      const key = "p:01011112222";
      const auditLog = [
        saveRow({}, { customerKey: key, ownerName: "가나상사" }),
        saveRow({ id: "a2", entityId: "c1|paid|cl2|1" }, { customerKey: key, ownerName: "다라상사" }),
      ];
      await expect(saved(auditLog, {}, target({ key }))).resolves.toMatchObject([{ id: "c1|paid|cl1|1" }]);
    });

    const BACK = { by: "duty", version: 3 };
    const lineUndo = async (meta: Row, more: Record<string, Row[]> = {}) =>
      (await saved([saveRow({}, meta)], more))!.find((row) => row.id === "c1|paid|cl1|1")!.undo;
    const outcome = (over: Row = {}): Row => ({
      id: "o1",
      customerKey: "c1",
      companyName: "가나상사",
      kind: "fund",
      policyName: "",
      stage: "applied",
      appliedAt: null,
      selectedAt: null,
      guaranteedAt: null,
      receivedAt: null,
      failedAt: null,
      amount: null,
      needsReview: false,
      version: 2,
      bucketKey: "b1",
      bucketAttempt: 1,
      files: [],
      createdAt: at("00"),
      updatedAt: at("01"),
      deletedAt: null,
      ...over,
    });
    const terms = (version: number): Row => ({
      customerKey: "c1",
      edition: "unknown",
      editionSource: "",
      signedAt: null,
      modusignDocumentId: null,
      feeRates: {},
      feeClaims: [],
      version,
      updatedAt: at("01"),
    });
    const dealMark = (version: number) => markRow({ itemKey: "deal||1", version, updatedAt: at("02") });
    const handledBy = (value: Row) => ({ before: { handled: { by: "fill", value } } });
    const outcomeSaved = handledBy({ on: "outcome", id: "o1", bucketKey: "b1", version: 2, before: null, failure: null });
    const split = handledBy({ on: "outcome", id: "o1", bucketKey: "b1", version: 2, before: null, failure: null, rest: { id: "o2", version: 1 } });
    const left = (version: number) => outcome({ id: "o2", version });
    const marked = { before: { mark: { customerKey: "c1", itemKey: "deal||1", row: null } }, after: { mark: 1 } };
    const both = { before: { promises: [{ id: "p1", row: {} }, { id: "p2", row: {} }] }, after: { promises: [2, 2] } };

    it.each<[string, Row, Record<string, Row[]>, Record<string, Row[]>]>([
      ["표시가 바뀌면", marked, { consultingFollowupMark: [dealMark(1)] }, { consultingFollowupMark: [dealMark(2)] }],
      ["표시가 지워지면", marked, { consultingFollowupMark: [dealMark(1)] }, { consultingFollowupMark: [] }],
      ["약속이 바뀌면", { before: { promise: { id: "p1", row: {} } }, after: { promise: 2 } }, { consultingPromise: [promiseRow()] }, { consultingPromise: [promiseRow({ version: 3 })] }],
      ["합친 약속 가운데 하나가 바뀌면", both, { consultingPromise: [promiseRow(), promiseRow({ id: "p2" })] }, { consultingPromise: [promiseRow(), promiseRow({ id: "p2", version: 3 })] }],
      ["합친 약속 가운데 하나가 지워지면", both, { consultingPromise: [promiseRow(), promiseRow({ id: "p2" })] }, { consultingPromise: [promiseRow()] }],
      ["성과가 바뀌면", outcomeSaved, { customerOutcome: [outcome()] }, { customerOutcome: [outcome({ version: 3 })] }],
      ["성과가 지워지면", outcomeSaved, { customerOutcome: [outcome()] }, { customerOutcome: [] }],
      ["나눠 들어온 돈의 남은 줄이 바뀌면", split, { customerOutcome: [outcome(), left(1)] }, { customerOutcome: [outcome(), left(2)] }],
      ["청구 줄이 바뀌면", handledBy({ on: "claims", customerKey: "c1", version: 2, before: [] }), { customerContractTerms: [terms(2)] }, { customerContractTerms: [terms(3)] }],
    ])("저장이 적은 %s 되돌릴 값이 없다", async (_, meta, kept, changed) => {
      await expect(lineUndo(meta, kept)).resolves.toEqual(BACK);
      await expect(lineUndo(meta, changed)).resolves.toBeNull();
    });

    it("저장이 적은 고객사 연락 상태가 바뀌면 되돌릴 값이 없다", async () => {
      const contacted = (guide: number) => ({ before: { guide: { customerKey: "c1", ownerName: "", state: {} } }, after: { guide } });
      await expect(lineUndo(contacted(3))).resolves.toEqual(BACK);
      await expect(lineUndo(contacted(2))).resolves.toBeNull();
    });

    it("단계 저장은 작업판 통로가 남긴 기록이고 함께 바꾼 성과가 그대로일 때만 되돌릴 수 있다", async () => {
      const line = saveRow({ entityId: "c1|guide|b1|1" }, { kind: "guide", ...stageSave(5) });
      const after = (along: Row, outcomes: Row[] = []) =>
        saved([line], { consultingPolicyJourneyEvent: [event({ before: { saved: { version: 5, company: {}, sides: [], ...along } } })], customerOutcome: outcomes });
      const made = { sides: [{ on: "outcome", id: "o1", version: 2, did: "create" }] };
      await expect(after({})).resolves.toMatchObject([{ undo: BACK }]);
      await expect(after({ company: undefined })).resolves.toMatchObject([{ undo: null }]);
      await expect(after(made, [outcome()])).resolves.toMatchObject([{ undo: BACK }]);
      await expect(after(made, [outcome({ version: 3 })])).resolves.toMatchObject([{ undo: null }]);
      await expect(after({ sides: [{ on: "outcome", id: "o1", version: 2, did: "delete" }] })).resolves.toMatchObject([{ undo: BACK }]);
    });

    it("바꾼 것이 없던 단계 저장은 단계 줄의 판 번호를 견주지 않는다", async () => {
      await expect(lineUndo(handledBy({ on: "journey", bucketKey: "b1", version: 4, eventId: null }))).resolves.toEqual(BACK);
    });

    it("뒤에 남은 저장의 단계를 작업판에서 되돌렸으면 앞 저장도 되돌릴 수 없다", async () => {
      const auditLog = [saveRow(), saveRow({ id: "a2", createdAt: at("03") }, { version: 4, ...stageSave(5) })];
      const events = [event({ at: at("03") }), event({ id: "u1", action: "undo", refKind: "event", refId: "e1", at: at("04") })];
      await expect(saved(auditLog, { consultingPolicyJourneyEvent: events })).resolves.toMatchObject([{ at: at("02").toISOString(), undo: null }]);
    });

    it("같은 표시를 함께 쓰는 일은 다른 통로에서 고쳐도 한 줄이다", async () => {
      const basics = saveRow({ entityId: "c1|basics||1" }, { kind: "basics", before: { mark: { customerKey: "c1", itemKey: "docs||1", row: null } }, after: { mark: 1 } });
      const docs = (version: number, hour: string) => ({ consultingFollowupMark: [markRow({ itemKey: "docs||1", version, updatedAt: at(hour) })] });
      await expect(saved([basics], docs(1, "02"))).resolves.toMatchObject([{ id: "c1|basics||1", undo: BACK }]);
      await expect(saved([basics], docs(2, "03"))).resolves.toMatchObject([{ id: "c1|docs||1", undo: null }]);
    });

    it("전화번호 별칭에 남은 저장과 기록도 읽고, 번호를 함께 쓰는 업체의 것은 가른다", async () => {
      const shared = "p:01011112222";
      const auditLog = [
        saveRow({}, { customerKey: shared, ownerName: "가나상사" }),
        saveRow({ id: "a2", entityId: "c1|paid|cl2|1" }, { customerKey: shared, ownerName: "다라상사" }),
      ];
      const events = [event({ customerKey: shared, at: at("01") }), event({ id: "e2", journeyId: "남의 줄", customerKey: shared, at: at("01") })];
      const who = target({ aliases: [shared] });
      await expect(saved(auditLog, { consultingPolicyJourneyEvent: events }, who)).resolves.toMatchObject([{ id: "c1|guide|b1|1" }, { id: "c1|paid|cl1|1" }]);
    });
  });

  describe("정책 작업판에서 한 저장", () => {
    const save = (version: number, over: Row = {}) => event({ before: { saved: { version, company: {}, sides: [] } }, ...over });
    const shown = (events: Row[], viewer: typeof ME | null = ME) =>
      answer({ tables: { consultingPolicyJourneyEvent: events }, app: { viewer: viewer ?? undefined } }, "doneToday", company({ stages: [["b1", "j1"]], stageVersion: 5 }));

    it("내 저장이고 단계 줄이 그대로일 때만 되돌릴 수 있다", async () => {
      await expect(shown([save(5)])).resolves.toMatchObject([{ undo: { by: "journey", eventId: "e1", version: 5 } }]);
      await expect(shown([save(4)])).resolves.toMatchObject([{ undo: null }]);
      await expect(shown([save(5, { byUserId: "u9" })])).resolves.toMatchObject([{ undo: null }]);
      await expect(shown([save(5)], null)).resolves.toMatchObject([{ undo: null }]);
      await expect(shown([event()])).resolves.toMatchObject([{ undo: null }]);
    });

    it.each([
      [{ action: "decide", decision: "go", fromStage: "guided" }, "하겠다고 함"],
      [{ action: "decide", decision: "hold", fromStage: "guided" }, "생각해 보겠다고 함"],
      [{ action: "decide", decision: "exclude", fromStage: "guided" }, "신청 안 함"],
      [{ action: "decide", decision: "exclude", fromStage: "decided" }, "신청 안 함"],
      [{ action: "missed", fromStage: "guided" }, "전화를 안 받음"],
      [{ action: "apply", fromStage: "decided" }, "신청 끝냄"],
    ])("단계 기록 %j 의 결과는 「%s」이다", async (over, result) => {
      await expect(shown([save(5, over)])).resolves.toMatchObject([{ result }]);
    });

    it("무엇을 골랐는지 모르는 기록에는 결과를 붙이지 않는다", async () => {
      const [row] = (await shown([save(5)])) ?? [];
      expect(row).not.toHaveProperty("result");
    });

    it("다른 화면이 남긴 저장은 되돌릴 값이 없다", async () => {
      const bare = event({ before: { saved: { version: 5, sides: [] } }, via: "outcome-tab" });
      await expect(shown([bare])).resolves.toMatchObject([{ undo: null }]);
    });

    it("함께 바꾼 성과가 그 뒤에 바뀌었으면 되돌릴 수 없다", async () => {
      const made = event({ before: { saved: { version: 5, company: {}, sides: [{ on: "outcome", id: "o1", version: 2, did: "create" }] } } });
      await expect(shown([made])).resolves.toMatchObject([{ undo: null }]);
    });

    it("안내와 답을 함께 적은 저장을 되돌리면 두 줄이 모두 빠진다", async () => {
      const both = [save(4), save(4, { id: "e2", seq: 1, action: "decide", fromStage: "guided" })];
      await expect(shown(both)).resolves.toHaveLength(2);
      const undo = event({ id: "u1", action: "undo", refKind: "event", refId: "e2", at: new Date(`${TODAY}T03:00:00.000Z`) });
      await expect(shown([...both, undo])).resolves.toEqual([]);
    });
  });

  it("옛 별칭에 남은 단계 줄의 기록도 읽는다", async () => {
    const tables = { consultingPolicyJourneyEvent: [event({ customerKey: "p:01011112222" })] };
    const target = company({ aliases: ["p:01011112222"], stages: [["b1", "j1", "p:01011112222"]] });
    await expect(answer({ tables }, "doneToday", target)).resolves.toHaveLength(1);
  });
});

// ── 건수와 질의 수 ─────────────────────────────────────────────

describe("많은 고객", () => {
  const parts: (keyof ReturnType<typeof contactReaders>)[] = [
    "contacts",
    "promises",
    "callDocs",
    "calls",
    "turn",
    "alarm",
    "marks",
    "doneToday",
  ];

  async function run(count: number) {
    const companies = Array.from({ length: count }, (_, i) => company({ key: `c${i}`, stages: [["b1", `j${i}`]], matches: [matchOf("b1")] }));
    const tables = {
      consultingPromise: companies.map((c, i) => promiseRow({ id: `p${i}`, customerKey: c.key })),
      consultingCallReading: [reading({ customerKey: "c0", missingDocs: [{ name: "납세증명서", quote: "" }] })],
    };
    const store = setup({ tables, sheets: [sheet()] });
    const ctx = contextOf(...companies);
    const answers = await Promise.all(parts.map((part) => store.readers[part](ctx)));
    const perTable: Record<string, number> = {};
    for (const { table } of store.log) perTable[table] = (perTable[table] ?? 0) + 1;
    return { answers, perTable };
  }

  it("고객 1,001곳의 약속 1,001건이 하나도 빠지지 않고, 고객이 많아도 표마다 질의 수가 같다", async () => {
    const one = await run(1);
    const many = await run(1001);
    expect(many.answers.map((found) => found.size)).toEqual(parts.map(() => 1001));
    const promises = many.answers[1] as ReadonlyMap<string, readonly unknown[]>;
    expect([...promises.values()].reduce((sum, rows) => sum + rows.length, 0)).toBe(1001);
    expect(many.perTable).toEqual(one.perTable);
    // 저장 기록과 단계 기록만 두 번이다 — 오늘 한 일과, 두 주 동안 이야기하거나 미룬 일.
    const twice = new Set(["auditLog", "consultingPolicyJourneyEvent"]);
    expect(many.perTable).toEqual(Object.fromEntries(Object.keys(many.perTable).map((table) => [table, twice.has(table) ? 2 : 1])));
  });
});

// ── 규칙까지 이어서 ────────────────────────────────────────────

describe("읽기부터 할 일까지", () => {
  const stub = <T,>(value: T) => async (ctx: LoadContext) => new Map(ctx.companies.map((c) => [c.key, value]));
  const others = {
    materials: stub({ state: "ready" as const, rows: [], judgedOn: "2026-12-01" }),
    journeys: stub([]),
    outcomes: stub([]),
    claims: stub([]),
    proofs: stub([]),
    contract: stub({ hasBasis: true }),
    plans: stub([]),
    policyDocs: stub([]),
  };

  async function read(tables: Record<string, readonly Row[]>, target = company(), staged = false, today = TODAY) {
    const store = setup({ tables: { consultingCustomerSignal: target.signal ? [target.signal as unknown as Row] : [], ...tables } });
    const journeys = staged ? { journeys: journeyReader(store.db, outcomeRows(store.db), markReader(store.db), async () => new Map()) } : {};
    const readers = { ...others, ...journeys, ...store.readers } satisfies FactReaders;
    const deps: DutyLoadDeps = {
      source: {} as DutyLoadDeps["source"],
      signals: signalReader(store.db),
      readers,
      externalNames: async () => new Set<string>(),
      looseMarks: async () => [],
      storedMarks: markReader(store.db),
      dutySaves: saveReader(store.db),
      isDayOff,
      now: () => new Date(`${today}T01:00:00.000Z`),
    };
    const result = await dutyLoader(deps).read({ companies: [target.row], loaded: [target.loaded] });
    expect(result.failed).toEqual([]);
    return result;
  }

  it("묶음 열여섯 가운데 여덟을 이 파일이 낸다", () => {
    const mine = Object.keys(setup().readers) as FactPart[];
    expect([...mine, ...(Object.keys(others) as FactPart[])].sort()).toEqual([...FACT_PARTS].sort());
  });

  it("7일 경보가 켜진 고객에게 할 일이 있다", async () => {
    const target = company({ signal: signal({ firstCallDate: "2026-12-10", lastContactDate: "2026-12-10" }) });
    const result = await read({ consultingEscalation: [escalation()] }, target);
    expect(result.duties).toMatchObject([{ kind: "check_in", reason: "silent", dueOn: "2026-12-17", ownerName: "김담당" }]);
    expect(result.noDuty).toEqual([]);
  });

  it("통화한 날에 약속을 미뤄도 14일이 지나면 끊긴 고객으로 다시 나온다", async () => {
    const at = new Date("2026-12-05T02:00:00.000Z");
    const itemKey = "promise|m:p1|1";
    const tables = (action: string) => ({
      consultingPromise: [promiseRow({ madeOn: "2026-12-01", dueDate: "2026-12-10", createdAt: new Date("2026-12-01T05:00:00.000Z") })],
      consultingCallReading: [reading({ calledOn: "2026-12-05" })],
      consultingFollowupMark: [markRow({ itemKey, state: "later", note: "", until: "2027-01-20", updatedAt: at })],
      auditLog: [saveRow({ action: `consulting-duty-${action}`, entityId: `c1|${itemKey}`, createdAt: at }, { kind: "promise", before: { mark: { customerKey: "c1", itemKey, row: null } } })],
    });
    const placeOn = async (action: string, today: string) => (await read(tables(action), company(), false, today)).places![0];
    expect(await placeOn("delay", "2026-12-18")).toMatchObject({ place: "dated", nextOn: "2026-12-19" });
    for (const today of ["2026-12-19", "2026-12-20", "2026-12-21"]) {
      expect(await placeOn("delay", today)).toMatchObject({ place: "silent", since: "2026-12-05" });
      // 고객과 다시 정한 날이면 멀어도 믿는다.
      expect(await placeOn("save", today)).toMatchObject({ place: "dated", nextOn: "2027-01-20" });
    }
  });

  it("원문 없는 통화와 네 번 실패한 통화가 「통화 내용 적기」로 나오고, 적으면 사라진다", async () => {
    const calls = {
      consultingCallReading: [
        reading({ sourceId: "a", status: "skipped", skipWhy: "no_text" }),
        reading({ sourceId: "b", status: "failed", attempts: 4 }),
      ],
    };
    const before = (await read(calls)).duties.filter((d) => d.kind === "call_note");
    expect(before.map((d) => d.reason).sort()).toEqual(["no_text", "read_failed"]);
    const written = before.map((d) => markRow({ itemKey: d.markKey, updatedAt: new Date(`${TODAY}T01:00:00.000Z`) }));
    const after = await read({ ...calls, consultingFollowupMark: written });
    expect(after.duties.filter((d) => d.kind === "call_note")).toEqual([]);
    expect(after.doneToday).toMatchObject([
      { kind: "call_note", ownerName: "김담당" },
      { kind: "call_note", ownerName: "김담당" },
    ]);
    expect(after.doneToday.map((d) => d.id).sort()).toEqual(before.map((d) => d.id).sort());
  });

  it("옛 약속 표시가 새 규칙에서도 먹고, 3영업일 뒤 다시 뜬다", async () => {
    const tables = { consultingPromise: [promiseRow()] };
    const promised = async (more: Record<string, readonly Row[]> = {}) =>
      (await read({ ...tables, ...more })).duties.filter((d) => d.kind === "promise");
    expect(await promised()).toMatchObject([{ dueOn: "2026-12-22", movedFrom: null }]);
    // 12/22(화)에 처리함 → 근무일 3일 뒤. 12/25 는 쉬는 날이라 12/28 이다.
    expect(await promised({ consultingFollowupMark: [markRow()] })).toMatchObject([{ dueOn: "2026-12-28", movedFrom: "2026-12-22" }]);
  });

  describe("고객과 잡은 날은 약속 줄이나 정책 줄 가운데 한 곳에만 선다", () => {
    const stageRow = (over: Partial<GuideStageRow> = {}): GuideStageRow => ({
      id: "j1",
      customerKey: "c1",
      ownerName: "",
      bucketKey: "p1",
      title: "청년 창업 자금",
      stage: "guided",
      decision: null,
      decisionReason: "",
      decidedAt: null,
      decidedBy: "",
      retriedAt: null,
      followUpAt: null,
      version: 1,
      result: null,
      attempt: 1,
      applyEnd: null,
      firstSeenAt: new Date("2026-12-01T05:00:00Z"),
      guidedAt: new Date("2026-12-10T05:00:00Z"),
      appliedAt: null,
      closedAt: null,
      dutySince: null,
      dueAt: null,
      urgentSince: null,
      goneAt: null,
      ...over,
    });
    const day = (dateKey: string) => new Date(`${dateKey}T00:00:00Z`);

    /** `listed` 가 아니면 판정 목록에서는 빠지고 단계 줄만 남은 정책이다. */
    const dated = async (on: string, rows: { row: GuideStageRow; listed?: boolean; dismissed?: boolean }[]) => {
      const matches = rows
        .filter(({ listed = true }) => listed)
        .map(({ row, dismissed = false }): GuideMatch => ({
          bucket: { bucketKey: row.bucketKey, category: "정책자금", applyEnd: null },
          tier: "high",
          unstructured: false,
          amountMaxWon: null,
          stage: row,
          inProgress: false,
          dismissed,
        }));
      const target = company({ nextContact: on, lastContact: "2026-12-15", matches });
      for (const { row } of rows) target.loaded.stages.set(row.bucketKey, row);
      const { duties } = await read({}, target, true);
      return duties.filter((line) => line.dueOn === on).map((line) => [line.kind, line.ref?.id ?? line.bucketKey]);
    };

    it("답을 기다리는 정책이 그날 뜨면 약속 줄은 더하지 않는다", async () => {
      expect(await dated("2026-12-29", [{ row: stageRow() }])).toEqual([["answer", "p1"]]);
    });

    it("잡은 날 뒤에 안내했으면 약속 줄이 남는다", async () => {
      const row = stageRow({ guidedAt: day("2026-12-22") });
      expect(await dated("2026-12-20", [{ row }])).toEqual([["promise", "next:2026-12-20"]]);
    });

    it.each(["found", "guided"])("사라진 %s 정책의 「다시 볼 날」은 줄이 되지 않으니 약속 줄이 남는다", async (stage) => {
      const row = stageRow({ stage, followUpAt: day("2026-12-29"), goneAt: day("2026-12-20") });
      expect(await dated("2026-12-29", [{ row }])).toEqual([["promise", "next:2026-12-29"]]);
    });

    it("「해당 없음」 정책은 잡은 날을 대신 보여 주지 않는다", async () => {
      const hold = stageRow({ stage: "decided", decision: "hold", decidedAt: day("2026-12-10") });
      for (const row of [stageRow(), hold]) {
        expect(await dated("2026-12-29", [{ row, dismissed: true }])).toEqual([["promise", "next:2026-12-29"]]);
      }
    });

    it("목록에서 빠진 신청 예정 정책의 「다시 볼 날」은 고객과 잡은 날이 아니다", async () => {
      const going = stageRow({
        id: "j2",
        bucketKey: "p2",
        stage: "decided",
        decision: "go",
        decidedAt: day("2026-12-10"),
        followUpAt: day("2027-01-04"),
        goneAt: day("2026-12-20"),
      });
      const gone = { row: going, listed: false };
      expect(await dated("2027-01-04", [gone])).toEqual([["apply", "p2"]]);
      // 답을 기다리는 다른 정책에 그 날짜를 옮기지 않는다.
      expect(await dated("2027-01-04", [gone, { row: stageRow() }])).toEqual([["apply", "p2"]]);
    });
  });

  it("옛 서류 표시(docs:…)가 새 규칙에서도 먹는다", async () => {
    const tables = {
      consultingCallReading: [reading({ calledOn: "2026-12-15", missingDocs: [{ name: "납세증명서", quote: "" }] })],
    };
    const plain = (await read(tables)).duties.find((d) => d.kind === "docs" || d.kind === "basics");
    const later = markRow({
      itemKey: "docs:tiro:s1:5f43ccc4d2481d10",
      state: "later",
      until: "2027-01-11",
      updatedAt: new Date("2026-12-22T01:00:00.000Z"),
    });
    const moved = (await read({ ...tables, consultingFollowupMark: [later] })).duties.find((d) => d.kind === plain?.kind);
    expect(plain?.movedFrom).toBeNull();
    expect(moved).toMatchObject({ dueOn: "2027-01-11", movedFrom: plain?.dueOn });
  });

  it("전화번호 열쇠 고객에게 그 번호를 쓰던 다른 업체의 신호 줄이 섞이지 않는다", async () => {
    const target = company({ key: "p:01011112222", signal: null });
    const stale = signal({ customerKey: "p:01011112222", companyName: "다라상사", lastContactDate: "2026-01-02" });
    const result = await read({ consultingCustomerSignal: [stale as unknown as Row] }, target);
    expect(result.duties).toMatchObject([{ kind: "first_contact", ownerName: "김담당" }]);
    expect(result.noOwner).toEqual([]);
  });
});
