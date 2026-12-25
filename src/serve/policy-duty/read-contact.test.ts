import { describe, expect, it, vi } from "vitest";

import type { HeldFile } from "../../engine/required-docs";
import { ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideDayRow, GuideStageRow } from "../policy-deadline/guide-types";
import { isDayOff, TODAY, CLOCK } from "./every-state.fixture";
import { FACT_PARTS, type FactPart } from "./facts";
import { dutyLoader, type DutyLoadDeps } from "./load";
import type { DutyCompany, FactReaders, LoadContext, SignalRow } from "./load-context";
import {
  contactReaders,
  markReader,
  signalReader,
  type ContactApp,
  type DutyContactDb,
  type DutySignalDb,
} from "./read-contact";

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
    const { in: list, gte, lt, ...rest } = condition as { in?: unknown[]; gte?: Date; lt?: string };
    if (Object.keys(rest).length > 0) throw new Error(`모르는 조건: ${column}`);
    if (list !== undefined && !list.includes(value)) return false;
    if (gte !== undefined && !((value as Date) >= gte)) return false;
    return lt === undefined || (value as string) < lt;
  });
}

function memory(tables: Record<string, readonly Row[]>) {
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
  const db = Object.fromEntries(
    [
      "consultingCustomerSignal",
      "consultingPromise",
      "consultingCallReading",
      "consultingFollowupMark",
      "consultingEscalation",
      "policyGuideDay",
      "consultingPolicyJourneyEvent",
    ].map((name) => [name, table(name)]),
  ) as unknown as DutyContactDb & DutySignalDb;
  const queries = (name: string) => log.filter((entry) => entry.table === name).map((entry) => entry.query);
  return { db, log, queries };
}

// ── 시험 자료 ──────────────────────────────────────────────────

const signal = (over: Partial<SignalRow & { companyName: string }> = {}): SignalRow & { companyName: string } => ({
  customerKey: "c1",
  companyName: "가나상사",
  consultants: ["김담당"],
  managers: ["김담당"],
  readConsultantIds: ["u1"],
  completed: false,
  contractDate: "2026-11-01",
  startDate: null,
  firstCallDate: null,
  lastContactDate: null,
  collectSince: null,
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
  action: "guide",
  byName: "김담당",
  byUserId: "u1",
  refKind: null,
  refId: null,
  ...over,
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
  nextContact?: string | null;
  lastContact?: string | null;
  /** 통화 약속을 합친 다음 연락일. 안 적으면 저장된 날과 같다. */
  mergedNext?: string;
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
  };
  const stages = new Map(
    (over.stages ?? []).map(([bucketKey, id, customerKey]) => [bucketKey, { id, bucketKey, customerKey: customerKey ?? key } as GuideStageRow]),
  );
  const stored = {
    nextContact: over.nextContact ?? null,
    lastContact: over.lastContact ?? null,
    guidedOn: null,
    openSince: null,
    missed: 0,
  };
  const state = { ...stored, nextContact: over.mergedNext ?? stored.nextContact };
  return {
    key,
    name: row.companyName,
    keys: ownKeysOf(row),
    row,
    loaded: { company: { key, state, matches: [] }, stateRow: { customerKey: key, state, stored, version: 3, staleKeys: [] }, stages, buckets: new Map() },
    signal: over.signal === undefined ? signal({ customerKey: key }) : over.signal,
  };
}

const contextOf = (...companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

interface Setup {
  tables?: Record<string, readonly Row[]>;
  sheets?: GuideDayRow[];
  files?: Record<string, HeldFile[]>;
  app?: Partial<ContactApp>;
}

function setup({ tables = {}, sheets = [], files = {}, app = {} }: Setup = {}) {
  const store = memory({ policyGuideDay: sheets as unknown as Row[], ...tables });
  const companyFiles = vi.fn(async (biznos: string[]) => new Map(biznos.flatMap((b) => (files[b] ? [[b, files[b]!] as const] : []))));
  const days = vi.fn(async (dateKey: string) => sheets.filter((s) => s.dateKey === dateKey));
  const readers = contactReaders(store.db, { companyFiles, days, ...app });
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
    await expect(answer({ tables }, "contacts", target)).resolves.toEqual({ firstOn: "2026-11-02", lastOn: "2026-12-18" });
  });

  it("첫 통화 날이 없으면 마지막 연락일을 쓴다", async () => {
    const target = company({ signal: signal({ lastContactDate: "2026-12-01" }) });
    await expect(answer({}, "contacts", target)).resolves.toEqual({ firstOn: "2026-12-01", lastOn: "2026-12-01" });
  });

  it("신호 줄에 연락 날짜가 없으면 통화 읽음에서 찾는다", async () => {
    const tables = { consultingCallReading: [reading({ calledOn: "2026-12-05" }), reading({ sourceId: "s2", calledOn: "2026-12-02" })] };
    await expect(answer({ tables }, "contacts")).resolves.toEqual({ firstOn: "2026-12-02", lastOn: "2026-12-05" });
  });

  it("신호 줄이 없으면 통화 읽음만으로 정한다", async () => {
    const tables = { consultingCallReading: [reading({ calledOn: "2026-12-05" }), reading({ sourceId: "b", calledOn: "2026-12-02" })] };
    await expect(answer({ tables }, "contacts", company({ signal: null }))).resolves.toEqual({ firstOn: "2026-12-02", lastOn: "2026-12-05" });
  });

  it("아무 연락도 없으면 빈 값이다(못 읽음이 아니다)", async () => {
    await expect(answer({}, "contacts")).resolves.toEqual({ firstOn: null, lastOn: null });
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
});

// ── 통화에서 못 받았다고 한 서류 ────────────────────────────────

describe("callDocs", () => {
  const BIZ = "b:1234567890";
  const target = () => company({ key: BIZ, signal: null });
  const rows = (names: string[], over: Row = {}) => ({
    consultingCallReading: [
      reading({ customerKey: BIZ, calledOn: "2026-12-10", missingDocs: names.map((name) => ({ name, quote: "원문" })), ...over }),
    ],
  });
  const file = (over: Partial<HeldFile> = {}): HeldFile => ({ url: "u", name: "납세증명서.pdf", uploadedYmd: "20261210", ...over });
  const left = async (names: string[], files: HeldFile[]) =>
    (await answer({ tables: rows(names), files: { "1234567890": files } }, "callDocs", target()))?.map((d) => d.name);

  it("ERP 와 같은 열쇠를 만들고 원문은 싣지 않는다", async () => {
    await expect(answer({ tables: rows([" 납세증명서 ", "", "  "]) }, "callDocs", target())).resolves.toEqual([
      { key: "docs:tiro:s1:5f43ccc4d2481d10", name: "납세증명서", calledOn: "2026-12-10" },
    ]);
  });

  it("읽음이 끝난 통화의 것만, 목록이 아니면 없는 것으로 본다", async () => {
    await expect(answer({ tables: rows(["납세증명서"], { status: "failed" }) }, "callDocs", target())).resolves.toEqual([]);
    await expect(answer({ tables: rows([], { missingDocs: { name: "납세증명서" } }) }, "callDocs", target())).resolves.toEqual([]);
  });

  it("통화한 날이나 그 뒤에 올라온 그 서류가 있을 때만 뺀다", async () => {
    await expect(left(["납세증명서"], [file()])).resolves.toEqual([]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: "20261209" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: "20261209", docYmd: "20261215" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: undefined, docYmd: "20261215" })])).resolves.toEqual([]);
    await expect(left(["납세증명서"], [file({ uploadedYmd: undefined })])).resolves.toEqual(["납세증명서"]);
  });

  it("다른 종류 · 다른 회사 · 시스템이 만든 파일로는 빼지 않는다", async () => {
    await expect(left(["납세증명서"], [file({ name: "사업자등록증.pdf" })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ otherCompany: true })])).resolves.toEqual(["납세증명서"]);
    await expect(left(["납세증명서"], [file({ system: true })])).resolves.toEqual(["납세증명서"]);
  });

  it("이름만으로 종류를 모르는 서류는 빼지 않는다", async () => {
    await expect(left(["대표님이 말한 그 자료"], [file()])).resolves.toEqual(["대표님이 말한 그 자료"]);
  });

  it("두 서류를 함께 말했으면 하나만 올라와서는 빼지 않는다", async () => {
    const both = "사업자등록증, 납세증명서";
    await expect(left([both], [file()])).resolves.toEqual([both]);
    await expect(left([both], [file(), file({ name: "사업자등록증.pdf" })])).resolves.toEqual([]);
  });

  it("사업자번호가 없으면 첨부를 찾지 않고 그대로 둔다", async () => {
    const tables = { consultingCallReading: [reading({ missingDocs: [{ name: "납세증명서", quote: "" }] })] };
    const { readers, companyFiles } = setup({ tables });
    const found = (await readers.callDocs(contextOf(company()))).get("c1");
    expect(found?.map((d) => d.name)).toEqual(["납세증명서"]);
    expect(companyFiles).not.toHaveBeenCalled();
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
    await expect(answer({ sheets: [sheet({ rows: [listed] })] }, "turn")).resolves.toEqual({ on: TODAY, nextOpenOn: null });
    await expect(answer({ sheets: [sheet({ later: [{ key: "c1", on: "2026-12-29" }] })] }, "turn")).resolves.toEqual({
      on: "2026-12-29",
      nextOpenOn: null,
    });
    await expect(answer({ sheets: [sheet()] }, "turn")).resolves.toEqual({ on: null, nextOpenOn: null });
    await expect(answer({}, "turn")).resolves.toEqual({ on: null, nextOpenOn: null });
  });

  it("오늘 이하 가장 새 장 하나만 본다 — 쉬는 날에는 지난 장이다", async () => {
    const sheets = [
      sheet({ dateKey: "2026-12-21", rows: [listed] }),
      sheet({ dateKey: "2026-12-18", later: [{ key: "c1", on: "2026-12-30" }] }),
      sheet({ dateKey: "2026-12-24", later: [{ key: "c1", on: "2026-12-31" }] }),
    ];
    await expect(answer({ sheets }, "turn")).resolves.toEqual({ on: "2026-12-21", nextOpenOn: null });
  });

  it("다른 담당의 장은 보지 않고, 별칭으로 적힌 줄도 찾는다", async () => {
    const sheets = [
      sheet({ owner: "박담당", rows: [listed] }),
      sheet({ dateKey: "2026-12-22", rows: [{ ...listed, key: "b:1234567890" }] }),
    ];
    await expect(answer({ sheets }, "turn", company({ aliases: ["b:1234567890"] }))).resolves.toEqual({
      on: "2026-12-22",
      nextOpenOn: null,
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
      { key: "b", state: "later", until: "2027-01-04", on: "2026-12-23", version: 4, at: Date.UTC(2026, 11, 22, 15, 30) },
      { key: "a", state: "done", until: null, on: "2026-12-20", version: 1, at: Date.UTC(2026, 11, 20, 1) },
    ]);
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
        at: `${TODAY}T01:00:00.000Z`,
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

  it("어제 것 · 다시 보기 · 모르는 열쇠는 넣지 않는다", async () => {
    await expect(marked([markRow({ updatedAt: new Date("2026-12-22T14:59:00.000Z") })])).resolves.toEqual([]);
    await expect(marked([markRow({ state: "later", updatedAt: today() })])).resolves.toEqual([]);
    await expect(marked([markRow({ itemKey: "modusign:1", updatedAt: today() })])).resolves.toEqual([]);
    await expect(marked([markRow({ itemKey: "낯선|b1|1", updatedAt: today() })])).resolves.toEqual([]);
  });

  it.each([
    ["guide", "guide"],
    ["decide", "answer"],
    ["apply", "apply"],
    ["result", "review"],
  ])("기록 %s → %s", async (action, kind) => {
    await expect(recorded([event({ action })])).resolves.toEqual([
      {
        id: `c1|${kind}|b1|1`,
        kind,
        customerKey: "c1",
        companyName: "가나상사",
        bucketKey: "b1",
        at: `${TODAY}T02:00:00.000Z`,
      },
    ]);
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
    const companies = Array.from({ length: count }, (_, i) => company({ key: `c${i}`, stages: [["b1", `j${i}`]] }));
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

  it("고객 1,001곳의 약속 1,001건이 하나도 빠지지 않고, 표마다 질의 수가 같다", async () => {
    const one = await run(1);
    const many = await run(1001);
    expect(many.answers.map((found) => found.size)).toEqual(parts.map(() => 1001));
    const promises = many.answers[1] as ReadonlyMap<string, readonly unknown[]>;
    expect([...promises.values()].reduce((sum, rows) => sum + rows.length, 0)).toBe(1001);
    expect(many.perTable).toEqual(one.perTable);
    expect(Object.values(many.perTable)).toEqual(Object.values(many.perTable).map(() => 1));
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
  };

  async function read(tables: Record<string, readonly Row[]>, target = company()) {
    const store = setup({ tables: { consultingCustomerSignal: target.signal ? [target.signal as unknown as Row] : [], ...tables } });
    const readers = { ...others, ...store.readers } satisfies FactReaders;
    const deps: DutyLoadDeps = {
      source: {} as DutyLoadDeps["source"],
      signals: signalReader(store.db),
      readers,
      externalNames: async () => new Set<string>(),
      looseMarks: async () => [],
      storedMarks: markReader(store.db),
      isDayOff,
      now: () => CLOCK.now,
    };
    const result = await dutyLoader(deps).read({ companies: [target.row], loaded: [target.loaded] });
    expect(result.failed).toEqual([]);
    return result;
  }

  it("묶음 열다섯 가운데 여덟을 이 파일이 낸다", () => {
    const mine = Object.keys(setup().readers) as FactPart[];
    expect([...mine, ...(Object.keys(others) as FactPart[])].sort()).toEqual([...FACT_PARTS].sort());
  });

  it("7일 경보가 켜진 고객에게 할 일이 있다", async () => {
    const target = company({ signal: signal({ firstCallDate: "2026-12-10", lastContactDate: "2026-12-10" }) });
    const result = await read({ consultingEscalation: [escalation()] }, target);
    expect(result.duties).toMatchObject([{ kind: "check_in", reason: "silent", dueOn: "2026-12-17", ownerName: "김담당" }]);
    expect(result.noDuty).toEqual([]);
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
    const stale = signal({ customerKey: "p:01011112222", companyName: "다라상사", readConsultantIds: [], lastContactDate: "2026-01-02" });
    const result = await read({ consultingCustomerSignal: [stale as unknown as Row] }, target);
    expect(result.duties).toMatchObject([{ kind: "first_contact", ownerName: "김담당" }]);
    expect(result.noOwner).toEqual([]);
  });
});
