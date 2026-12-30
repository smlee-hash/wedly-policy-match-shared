import { describe, expect, it } from "vitest";
import { isWeekend } from "../policy-deadline/business-days";
import { EMPTY_GUIDE_STATE, type GuideState } from "../policy-deadline/guide-day";
import { guideSource } from "../policy-deadline/guide-db";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import { GUIDE_BAD_DATE_MESSAGE, GUIDE_CONFLICT_MESSAGE } from "../policy-deadline/guide-save";
import { NOT_ASSIGNED_MESSAGE } from "../policy-deadline/progress";
import type { ReadSource } from "../policy-deadline/types";
import type { CompanyDb } from "../policy-journey/company-after";
import { readContactLines, type ContactLineDb } from "./contact-lines";
import { customerFacts, isDayOff, journey, outcome, promise, TODAY, type Over } from "./every-state.fixture";
import { FACT_PARTS } from "./facts";
import { dutyId, joinKey } from "./id";
import { DUTY_KINDS } from "./kinds";
import { dutyLoader, type DutyLoadDeps } from "./load";
import { ASKED_NOTE, type DutyFound, type FactReaders, type LoadContext } from "./load-context";
import { markFactOf, type SaveRecord, type StoredMarkRow } from "./read-contact";
import { buildDuties } from "./rules";
import { NEW_ASKS_MESSAGE, readDutySaveBody, saveDuty, setDateOf, type DutySaveDeps, type DutySaveInput, type DutyValues } from "./save";
import type { DutyAction, DutyActor, DutyAudit, DutyHandler, DutyWriteDb, HandledKind } from "./save-mark";
import type { DutyOutcomeId } from "./today-types";
import type { BlockReason, DutyAsk, DutyLine } from "./types";

type Row = Record<string, unknown>;
type SaveTx = DutyWriteDb & CompanyDb;

/** 조건을 실제로 거른다. 모르는 조건은 조용히 넘기지 않는다. */
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([column, condition]) => {
    if (column === "OR") return (condition as Row[]).some((inner) => matches(row, inner));
    if (condition === null || typeof condition !== "object") return row[column] === condition;
    if (condition instanceof Date) return (row[column] as Date).getTime() === condition.getTime();
    const { in: list, gte, ...rest } = condition as { in?: unknown[]; gte?: Date };
    if (Object.keys(rest).length > 0) throw new Error(`모르는 조건: ${column}`);
    return (list === undefined || list.includes(row[column])) && (gte === undefined || (row[column] as Date) >= gte);
  });
}

function patch(row: Row, data: Row): void {
  for (const [column, value] of Object.entries(data)) {
    const step = (value as { increment?: number } | null)?.increment;
    row[column] = step === undefined ? value : (row[column] as number) + step;
  }
}

function fakeDb() {
  let data: Record<"marks" | "guides" | "promises" | "audit", Row[]> = { marks: [], guides: [], promises: [], audit: [] };
  const wheres: [string, Row][] = [];
  const flags = { failAudit: false };
  /** 거래 안에서 읽고 쓰기 전 사이에 남이 끼어드는 것을 흉내 낸다. */
  const race: { afterRead?: (name: string) => void } = {};
  /** 다른 거래가 쓴 것 — 이 거래가 되돌아가도 남는다. */
  const outside: (() => void)[] = [];
  const other = (change: () => void) => {
    change();
    outside.push(change);
  };
  /** 고객사 줄 잠금 — 잡은 거래가 끝날 때까지 다음 거래가 기다린다. */
  let lock = Promise.resolve();
  let serial = 0;
  const model = (name: keyof typeof data, unique: string[]) => {
    const add = (row: Row) => {
      const taken = unique.length > 0 && data[name].some((other) => unique.every((column) => other[column] === row[column]));
      if (!taken) data[name].push({ ...row });
      return !taken;
    };
    const find = (where: Row) => {
      wheres.push([name, where]);
      return data[name].filter((row) => matches(row, where));
    };
    return {
      findMany: async ({ where, select, orderBy }: { where: Row; select?: Row; orderBy?: { createdAt: "desc" } }) => {
        const found = find(where);
        if (orderBy) found.sort((a, b) => +(b.createdAt as Date) - +(a.createdAt as Date));
        const read = found.map((row) => (select ? Object.fromEntries(Object.keys(select).map((column) => [column, row[column]])) : { ...row }));
        race.afterRead?.(name);
        return read;
      },
      create: async ({ data: row }: { data: Row }) => {
        if (!add(row)) throw Object.assign(new Error("unique"), { code: "P2002" });
      },
      createMany: async ({ data: rows }: { data: Row[] }) => {
        if (name === "audit" && flags.failAudit) throw new Error("감사 기록 실패");
        const made = rows.map((row) => {
          // 안 적은 칸은 DB 의 기본값이 채워진다.
          if (name === "guides") return { ...EMPTY_GUIDE_STATE, ...row };
          return name === "audit" ? { ...row, id: `a${(serial += 1)}`, metadata: JSON.parse(JSON.stringify(row.metadata)) as unknown } : row;
        });
        return { count: made.filter(add).length };
      },
      updateMany: async ({ where, data: change }: { where: Row; data: Row }) => {
        const found = find(where);
        for (const row of found) patch(row, change);
        return { count: found.length };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const found = find(where);
        data[name] = data[name].filter((row) => !found.includes(row));
        return { count: found.length };
      },
    };
  };
  const tables = {
    consultingFollowupMark: model("marks", ["customerKey", "itemKey"]),
    consultingPromise: model("promises", ["id"]),
    policyGuideCompany: model("guides", ["customerKey", "ownerName"]),
    auditLog: model("audit", []),
  };
  return {
    wheres,
    flags,
    race,
    other,
    get data() {
      return data;
    },
    transaction: async <T>(fn: (given: SaveTx) => Promise<T>): Promise<T> => {
      let before = structuredClone(data);
      let release: (() => void) | undefined;
      const { policyGuideCompany } = tables;
      const tx = {
        ...tables,
        policyGuideCompany: {
          ...policyGuideCompany,
          // 고객사 줄을 만드는 `createMany` 는 잠그는 쪽만 부른다.
          createMany: async (args: { data: Row[] }) => {
            const held = lock;
            lock = new Promise<void>((done) => (release = done));
            await held;
            before = structuredClone(data);
            return policyGuideCompany.createMany(args);
          },
        },
      } as unknown as SaveTx;
      outside.length = 0;
      try {
        return await fn(tx);
      } catch (error) {
        data = before;
        outside.forEach((change) => change());
        throw error;
      } finally {
        release?.();
      }
    },
  };
}

const person = (id: string, role = "USER"): DutyActor => ({ id, name: `이름-${id}`, email: `${id}@example.com`, role });
const MINE = person("u1");
const OTHER = person("u2");
const BOSS = person("erp-boss", "ADMIN");

interface Spec {
  kind: string;
  customerKey?: string;
  companyName?: string;
  target?: string;
  refId?: string;
  /** 한 줄로 합친 약속들. */
  refIds?: string[];
  over?: Partial<DutyLine>;
  facts?: Over;
}

const STATE: GuideState = { nextContact: "2026-12-24", lastContact: "2026-12-10", guidedOn: "2026-12-01", openSince: "2026-12-02", missed: 2 };

function world() {
  const db = fakeDb();
  const specs = new Map<string, Spec>();
  const lookups: string[] = [];
  const calls: { by: string; phase: "save" | "undo"; action?: DutyAction; values?: DutyValues; before?: unknown; entry?: unknown }[] = [];
  const clock = { now: new Date(`${TODAY}T01:00:00.000Z`) };
  /** `callPromise` 는 통화에서 읽은 더 이른 약속 — 읽을 때 다음 연락일에 합쳐진다. */
  const hooks: { afterLookup?: () => void; callPromise?: string } = {};

  const handler = (by: string, undoable = true): DutyHandler<SaveTx> => ({
    save: async (_tx, { action, values }) => {
      calls.push({ by, phase: "save", action, values });
      return { was: by };
    },
    ...(undoable
      ? {
          undo: async (_tx: SaveTx, { before, entry }: { before: unknown; entry: unknown }) => {
            calls.push({ by, phase: "undo", before, entry });
          },
        }
      : {}),
  });
  const HANDLED: HandledKind[] = ["guide", "answer", "review", "contract", "received", "invoice", "paid", "fill", "owner"];
  const handlers = Object.fromEntries(HANDLED.map((by) => [by, handler(by)])) as Record<HandledKind, DutyHandler<SaveTx>>;

  const found = (id: string): DutyFound | null => {
    const spec = specs.get(id);
    if (!spec) return null;
    const { customerKey = "c1", companyName = "가나상사", target = "", refIds } = spec;
    const refId = spec.refId ?? refIds?.[0];
    const kind = DUTY_KINDS.find((one) => one.kind === spec.kind)!;
    const markKey = joinKey(kind.markAs ?? kind.kind, target, 1);
    const mark = db.data.marks.find((row) => row.itemKey === markKey && (row.customerKey === customerKey || row.customerKey === "old")) ?? null;
    const sources = db.data.promises.filter((row) => (refIds ?? [refId]).includes(row.id as string));
    const line: DutyLine = {
      id,
      kind: kind.kind,
      group: kind.group,
      customerKey,
      companyName,
      ownerName: "김담당",
      ownerRole: kind.admin || customerKey === "" ? "admin" : "consultant",
      bucketKey: null,
      policyTitle: null,
      journeyId: null,
      attempt: 1,
      ref: refId ? { kind: "promise", id: refId } : null,
      markKey,
      reason: "test",
      facts: {},
      dueOn: TODAY,
      dueAt: null,
      movedFrom: null,
      applyEnd: null,
      asks: [],
      doneWhen: kind.doneWhen,
      contact: kind.contact,
      fields: kind.fields,
      version: sources.reduce((sum, row) => sum + (row.version as number), (mark?.version as number) ?? 0),
      ...(refIds && { promises: refIds.map((one) => ({ id: one, what: "", madeOn: "2026-12-14" })) }),
      ...spec.over,
    };
    if (customerKey === "") return { line, company: null, facts: null, mark: mark as DutyFound["mark"] };
    const rows = db.data.guides;
    const main = rows.find((row) => row.customerKey === customerKey);
    const { nextContact, lastContact, guidedOn, openSince, missed } = (main ?? EMPTY_GUIDE_STATE) as unknown as GuideState;
    return {
      line,
      mark: mark ? ({ ...mark } as unknown as DutyFound["mark"]) : null,
      facts: customerFacts({ promises: sources.map((row) => promise({ id: row.id as string, version: row.version as number })), ...spec.facts }),
      company: {
        key: customerKey,
        name: companyName,
        keys: [customerKey],
        row: { customerKey, aliases: ["old"], companyName, owner: "김담당", ownerHasAccount: true, region: "", industry: "" },
        loaded: {
          stateRow: {
            customerKey,
            state: { nextContact: hooks.callPromise ?? nextContact, lastContact, guidedOn, openSince, missed },
            stored: { nextContact, lastContact, guidedOn, openSince, missed },
            version: (main?.version as number) ?? 0,
            staleKeys: rows.filter((row) => row.customerKey === "old").map((row) => ({ customerKey: "old", ownerName: row.ownerName as string })),
          },
        } as unknown as GuideLoaded,
        signal: null,
      },
    };
  };

  const deps: DutySaveDeps<SaveTx> = {
    isDayOff,
    now: () => clock.now,
    readCompany: async (customerKey) =>
      customerKey === "other" ? null : { customerKey, aliases: [], companyName: "가나상사", readConsultantIds: ["u1", "u3"] },
    isAssigned: (actor, company) => company?.readConsultantIds.includes(actor.id) ?? false,
    isAdmin: (actor) => actor.role === "ADMIN",
    erpUserId: (actor) => (actor.id.startsWith("erp-") ? actor.id : null),
    lineOf: async (id) => {
      lookups.push(id);
      const line = found(id);
      hooks.afterLookup?.();
      return line;
    },
    transaction: db.transaction,
    handlers,
    followUp: handler("followUp", false),
  };

  const add = (spec: Spec): string => {
    const id = dutyId({ customerKey: spec.customerKey ?? "c1", kind: spec.kind, target: spec.target ?? "", attempt: 1 });
    specs.set(id, spec);
    return id;
  };
  const version = (id: string) => found(id)!.line.version;
  const send = (input: DutySaveInput, actor: DutyActor) => {
    clock.now = new Date(+clock.now + 60_000);
    return saveDuty(input, actor, deps);
  };
  const save = (id: string, values: DutyValues = {}, actor = MINE, seen = version(id)) =>
    send({ id, version: seen, action: "save", values }, actor);
  const delay = (id: string, date?: string, actor = MINE, seen = version(id), time?: string) =>
    send({ id, version: seen, action: "delay", values: { ...(date && { date }), ...(time && { time }) } }, actor);
  const blocked = (id: string, reason: BlockReason, memo?: string, actor = MINE) =>
    send({ id, version: version(id), action: "blocked", values: { reason, ...(memo && { memo }) } }, actor);
  const missed = (id: string, actor = MINE, seen = version(id)) => send({ id, version: seen, action: "missed", values: {} }, actor);
  const callback = (id: string, date?: string, time?: string, actor = MINE) =>
    send({ id, version: version(id), action: "callback", values: { ...(date && { date }), ...(time && { time }) } } as DutySaveInput, actor);
  /** 고른 결과의 코드까지 보내는 저장. */
  const pick = (id: string, action: "save" | "delay", outcome?: DutyOutcomeId, values: { date?: string } = {}, actor = MINE) =>
    send({ id, version: version(id), action, values, ...(outcome && { outcome }) }, actor);
  const undo = (id: string, seen: number, actor = MINE) => send({ id, version: seen, action: "undo", values: {} }, actor);

  const seedMark = (row: Row) =>
    db.data.marks.push({
      customerKey: "c1",
      state: "done",
      note: "",
      until: null,
      byUserId: "u9",
      byName: "옛 사람",
      byAgent: "",
      version: 1,
      updatedAt: new Date("2026-12-01T00:00:00.000Z"),
      nextAt: "",
      missed: 0,
      blocked: "",
      ...row,
    });
  const seedPromise = (row: Row = {}) =>
    db.data.promises.push({
      id: "p1",
      dueDate: null,
      dueTime: "14:00",
      fromDate: "2026-12-21",
      precision: "range",
      how: "talk",
      state: "missed",
      stateWhy: "marked",
      missedAlertedOn: "2026-12-20",
      editedBy: "",
      editedAt: null,
      version: 3,
      ...row,
    });
  const seedGuide = (row: Row = {}) =>
    db.data.guides.push({ customerKey: "c1", ownerName: "", ...STATE, version: 4, updatedBy: "", ...row });

  return { db, deps, lookups, calls, clock, hooks, add, version, send, save, delay, missed, blocked, callback, pick, undo, seedMark, seedPromise, seedGuide };
}

/** 저장이 진짜 읽기로 줄을 다시 읽게 한다. `facts` 를 바꾸면 다음 읽기부터 보인다. */
function useLoader(w: ReturnType<typeof world>, facts = customerFacts(), over: Partial<DutyLoadDeps> = {}) {
  const loader = (tx: SaveTx) =>
    dutyLoader({
      source: {
        ...guideSource(tx, {
          stages: async () => [],
          read: { progress: async () => [], buckets: async () => [], matchKeys: async () => [] } as unknown as ReadSource,
          appAccounts: async () => [],
          today: () => TODAY,
        }),
        companies: async () => [{ customerKey: "c1", aliases: [], companyName: "가나상사", owner: "김담당", ownerHasAccount: true, region: "", industry: "" }],
      },
      signals: async () => [],
      readers: Object.fromEntries(
        FACT_PARTS.map((part) => [part, async (ctx: LoadContext) => new Map(ctx.companies.map((c) => [c.key, facts[part]]))]),
      ) as unknown as FactReaders,
      externalNames: async () => new Set<string>(),
      looseMarks: async () => [],
      storedMarks: async () => new Map(),
      dutySaves: async () => [],
      isDayOff,
      now: () => w.clock.now,
      ...over,
    });
  w.deps.lineOf = (id, tx) => loader(tx).find(id);
  return Object.assign((id: string) => w.db.transaction((tx) => loader(tx).find(id)), {
    list: () => w.db.transaction((tx) => loader(tx).read({ companies: [], loaded: [] })),
  });
}

/** 고객에게 전화할 일이 있는 종류와 아닌 종류. 새 종류는 어느 쪽인지 정해야 한다. */
const STAGED = ["answer", "first_guide", "guide"];
const CALLS = [...STAGED, "first_contact", "interview", "promise", "set_date", "check_in", "next_chance", "docs", "basics", "proof", "contract", "received", "invoice", "paid", "apply"];
const FEEDBACKS = ["ai_feedback", "coach_feedback", "merge_feedback"];
const NO_CALLS = ["owner", ...FEEDBACKS, "review", "fill", "deal", "plan", "link", "look_back", "call_note"];

const failure = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => {
      throw new Error("거절되지 않았습니다");
    },
    (error: unknown) => error,
  );

const thrown = (work: () => unknown): unknown => {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error("거절되지 않았습니다");
};

describe("readDutySaveBody", () => {
  const id = dutyId({ customerKey: "c1", kind: "guide", target: "b1", attempt: 1 });
  const body = { id, version: 0, action: "save", values: { memo: "통화함" } };

  it("저장 · 미루기 · 되돌리기 본문을 읽는다", () => {
    expect(readDutySaveBody(body)).toEqual(body);
    expect(readDutySaveBody({ ...body, action: "delay", values: { date: "2026-12-28" } }).values).toEqual({ date: "2026-12-28" });
    expect(readDutySaveBody({ ...body, action: "undo", values: {} }).action).toBe("undo");
    expect(readDutySaveBody({ ...body, action: "missed", values: {} }).action).toBe("missed");
    const again = { date: "2026-12-28", time: "14:30" };
    expect(readDutySaveBody({ ...body, action: "callback", values: again })).toMatchObject({ action: "callback", values: again });
    expect(() => readDutySaveBody({ ...body, action: "callback", values: { ...again, memo: "바쁨" } })).toThrow();
    // 주인 모르는 통화는 고객 마디가 비어 있다.
    expect(readDutySaveBody({ ...body, id: "|call_note|c:k1|1" }).id).toBe("|call_note|c:k1|1");
    expect(readDutySaveBody({ ...body, values: { memo: "가".repeat(1000) } }).action).toBe("save");
    expect(readDutySaveBody({ ...body, values: { amount: "9007199254740991" } }).values).toEqual({ amount: "9007199254740991" });
  });

  it("고른 결과의 이름은 한 줄로 다듬어 읽고, 길면 자른다. 비었으면 없는 것이다", () => {
    expect(readDutySaveBody({ ...body, label: " 다시 걸어 달라고 함\n· 12월 29일(화) " }).label).toBe("다시 걸어 달라고 함 · 12월 29일(화)");
    expect(readDutySaveBody({ ...body, label: "가".repeat(500) }).label).toHaveLength(120);
    expect(readDutySaveBody({ ...body, label: "  " })).toEqual(body);
  });

  it("고른 결과의 코드와 보낸 글을 함께 읽는다. 글의 줄바꿈은 그대로 둔다", () => {
    const sent = "[WEDLY] 김하나입니다.\n\n내일 오전에 통화 가능하실까요?";
    expect(readDutySaveBody({ ...body, outcome: "go", sent })).toEqual({ ...body, outcome: "go", sent });
    expect(readDutySaveBody({ ...body, action: "missed", values: {}, outcome: "missed", sent }).outcome).toBe("missed");
    expect(readDutySaveBody({ ...body, action: "callback", values: { date: "2026-12-28" }, outcome: "callback" }).outcome).toBe("callback");
    // 다시 부탁한 날은 우리가 정한 날이라 「나중에 하기」로 온다.
    expect(readDutySaveBody({ ...body, action: "delay", values: { date: "2026-12-28" }, outcome: "asked_again" }).outcome).toBe("asked_again");
    expect(readDutySaveBody({ ...body, sent: " \n " })).toEqual(body);
    expect(readDutySaveBody({ ...body, seen: ["region", "common:taxNat"] })).toEqual({ ...body, seen: ["region", "common:taxNat"] });
  });

  it.each([
    ["객체가 아님", null],
    ["배열", []],
    ["모르는 칸", { ...body, extra: 1 }],
    ["글자가 아닌 결과 이름", { ...body, label: 1 }],
    ["모르는 결과 코드", { ...body, outcome: "maybe" }],
    ["물려받은 이름의 결과 코드", { ...body, outcome: "toString" }],
    ["안 받음인데 처리함", { ...body, outcome: "missed" }],
    ["안 받음에 다른 결과", { ...body, action: "missed", values: {}, outcome: "go" }],
    ["다시 걸어 달라고 했는데 우리가 미룸", { ...body, action: "delay", values: { date: "2026-12-28" }, outcome: "callback" }],
    ["되돌리기에 결과", { ...body, action: "undo", values: {}, outcome: "go" }],
    ["되돌리기에 보낸 글", { ...body, action: "undo", values: {}, sent: "글" }],
    ["글자가 아닌 보낸 글", { ...body, sent: 1 }],
    ["목록이 아닌 본 것", { ...body, seen: "region" }],
    ["글자가 아닌 본 것", { ...body, seen: ["region", 1] }],
    ["너무 많은 본 것", { ...body, seen: Array.from({ length: 1001 }, () => "a") }],
    ["너무 긴 본 것", { ...body, seen: ["가".repeat(1001)] }],
    ["되돌리기에 본 것", { ...body, action: "undo", values: {}, seen: [] }],
    ["너무 긴 보낸 글", { ...body, sent: "가".repeat(4001) }],
    ["모르는 값 칸", { ...body, values: { price: "1" } }],
    ["숫자인 금액", { ...body, values: { amount: 1 } }],
    ["빈 금액", { ...body, values: { amount: "" } }],
    ["0원", { ...body, values: { amount: "0" } }],
    ["0 으로 시작한 금액", { ...body, values: { amount: "01" } }],
    ["소수 금액", { ...body, values: { amount: "1.5" } }],
    ["음수 금액", { ...body, values: { amount: "-1" } }],
    ["쉼표 넣은 금액", { ...body, values: { amount: "1,000" } }],
    ["정확히 셀 수 없는 금액", { ...body, values: { amount: "9007199254740993" } }],
    ["미루기에 금액", { ...body, action: "delay", values: { amount: "1" } }],
    ["막힘에 금액", { ...body, action: "blocked", values: { reason: "no_docs", amount: "1" } }],
    ["글자가 아닌 값", { ...body, values: { memo: 1 } }],
    ["날짜 없는 시각", { ...body, values: { memo: "통화함", time: "14:30" } }],
    ["없는 시각", { ...body, values: { date: "2026-12-28", time: "24:00" } }],
    ["한 자리 시각", { ...body, action: "delay", values: { date: "2026-12-28", time: "9:00" } }],
    ["까닭 없는 막힘", { ...body, action: "blocked", values: { memo: "없는 번호" } }],
    ["모르는 까닭", { ...body, action: "blocked", values: { reason: "busy" } }],
    ["날짜를 적은 막힘", { ...body, action: "blocked", values: { reason: "no_docs", date: "2026-12-28" } }],
    ["저장에 적은 막힌 까닭", { ...body, values: { reason: "no_docs" } }],
    ["긴 메모", { ...body, values: { memo: "가".repeat(1001) } }],
    ["긴 날짜", { ...body, values: { date: "1".repeat(101) } }],
    ["마디가 셋", { ...body, id: "c1|guide|1" }],
    ["마디가 다섯", { ...body, id: "c1|guide|a|b|1" }],
    ["대문자 종류", { ...body, id: "c1|Guide||1" }],
    ["시도 번호 0", { ...body, id: "c1|guide||0" }],
    ["너무 긴 id", { ...body, id: `c1|guide|${"a".repeat(1000)}|1` }],
    ["음수 판 번호", { ...body, version: -1 }],
    ["소수 판 번호", { ...body, version: 1.5 }],
    ["글자 판 번호", { ...body, version: "1" }],
    ["파일 저장", { ...body, action: "file", values: {} }],
    ["미루기에 메모", { ...body, action: "delay", values: { memo: "x" } }],
    ["안 받음에 메모", { ...body, action: "missed", values: { memo: "x" } }],
    ["되돌리기에 값", { ...body, action: "undo", values: { memo: "x" } }],
    ["값 없음", { id, version: 0, action: "save" }],
  ])("%s 은 400", (_name, value) => {
    expect(thrown(() => readDutySaveBody(value))).toMatchObject({ status: 400 });
  });

  it("화면을 거치지 않고 불러도 본문을 다시 확인한다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    expect(await failure(w.save(line, { memo: "가".repeat(1001) }))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });
});

describe("권한", () => {
  it.each([
    ["check_in", ""],
    ["paid", "claim:c1"],
    ["paid", "claim:settle:o1"],
  ] as const)("담당이 아니면 할 일(%s %s)이 있든 없든 같은 403 이고 줄을 찾지 않는다", async (kind, target) => {
    const w = world();
    const line = w.add({ kind, target });
    const missing = dutyId({ customerKey: "c1", kind, target: "zzz", attempt: 1 });
    const answers = [
      await failure(w.save(line, {}, OTHER)),
      await failure(w.save(missing, {}, OTHER, 0)),
      await failure(w.undo(line, 0, OTHER)),
    ];
    for (const answer of answers) expect(answer).toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    expect(w.lookups).toEqual([]);
    expect(w.db.data.audit).toEqual([]);
  });

  it("관리자 전용 줄은 담당이 저장할 수 없다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    expect(await failure(w.save(line, { owner: "박담당" }))).toMatchObject({ status: 403 });
    expect(await failure(w.delay(line))).toMatchObject({ status: 403 });
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toEqual([]);
    await w.save(line, { owner: "박담당" }, BOSS);
    expect(w.calls).toMatchObject([{ by: "owner", values: { owner: "박담당" } }]);
  });

  it("주인 모르는 통화는 관리자만 적는다", async () => {
    const w = world();
    const line = w.add({ kind: "call_note", customerKey: "", target: "c:k1" });
    expect(await failure(w.save(line, { memo: "확인함" }))).toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    expect(w.lookups).toEqual([]);
    await w.save(line, { memo: "확인함" }, BOSS);
    expect(w.db.data.marks).toMatchObject([{ customerKey: "", itemKey: joinKey("call_note", "c:k1", 1), note: "확인함" }]);
    // 고객이 없는 통화는 잠글 고객사 줄도 없다.
    expect(w.db.data.guides).toEqual([]);
  });

  it("화면이 보낸 열쇠와 다른 고객의 줄이 돌아오면 쓰지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in", over: { customerKey: "c2" } });
    expect(await failure(w.save(line))).toMatchObject({ status: 409 });
    expect(w.db.data.marks).toEqual([]);
  });
});

describe("주인 모르는 약속", () => {
  it("관리자만 적고, 적으면 오늘 한 일이 되며 되돌릴 수 있다 — 고객 연락 기록에는 쓰지 않는다", async () => {
    const w = world();
    const find = useLoader(w, customerFacts(), {
      loose: { calls: async () => [], promises: async () => [promise({ id: "x1" })] },
      looseMarks: async () => w.db.data.marks as (Row & StoredMarkRow)[],
      dutySaves: async () => w.db.data.audit as (Row & SaveRecord)[],
      viewer: { id: BOSS.id, erpUserId: BOSS.id, name: BOSS.name },
    });
    const id = dutyId({ customerKey: "", kind: "promise", target: "m:x1", attempt: 1 });
    const seen = (await find(id))!.line.version;
    const itemKey = joinKey("promise", "m:x1", 1);

    expect(await failure(w.save(id, { memo: "확인함" }, MINE, seen))).toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    expect(w.db.data.marks).toEqual([]);

    await w.save(id, { memo: "확인함" }, BOSS, seen);
    expect(w.db.data.marks).toMatchObject([{ customerKey: "", itemKey, state: "done", note: "확인함" }]);
    expect(await find.list()).toMatchObject({ duties: [], doneToday: [{ id, kind: "promise", undo: { by: "duty", version: seen } }] });

    await w.undo(id, seen, BOSS);
    expect(await find.list()).toMatchObject({ duties: [{ id, dueOn: "2026-12-18" }], doneToday: [] });

    await w.delay(id, "2026-12-28", BOSS, (await find(id))!.line.version);
    expect(await find.list()).toMatchObject({ duties: [{ id, dueOn: "2026-12-28" }], doneToday: [{ id, againOn: "2026-12-28" }] });

    // 다음 연락일을 적어 저장해도 표시의 날만 바뀐다.
    await w.save(id, { memo: "다시 봄", date: "2026-12-29" }, BOSS, (await find(id))!.line.version);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-29", note: "다시 봄" }]);
    expect(w.db.data.guides).toEqual([]);
    expect(w.db.data.audit.map((row) => row.metadata)).not.toContainEqual(expect.objectContaining({ said: expect.anything() }));
  });
});

describe("겹친 저장", () => {
  it("이미 끝난 일은 409", async () => {
    const w = world();
    const gone = dutyId({ customerKey: "c1", kind: "check_in", target: "", attempt: 1 });
    expect(await failure(w.save(gone, {}, MINE, 0))).toMatchObject({ status: 409, message: "이미 끝난 할 일입니다. 목록을 새로 불러와 주세요." });
  });

  it("판 번호가 다르면 409 이고 아무것도 쓰지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    expect(await failure(w.save(line, { date: "2026-12-28" }, MINE, 7))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect([w.db.data.marks, w.db.data.guides, w.db.data.audit]).toEqual([[], [], []]);
  });

  it("읽은 뒤 다른 사람이 표시를 만들면 409", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.hooks.afterLookup = () => w.db.other(() => w.seedMark({ itemKey: joinKey("check_in", "", 1), note: "남의 것" }));
    expect(await failure(w.save(line))).toMatchObject({ status: 409 });
    expect(w.db.data.marks).toMatchObject([{ note: "남의 것", version: 1 }]);
    expect(w.db.data.audit).toEqual([]);
  });

  it("읽은 뒤 다른 사람이 표시를 고치면 409", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.seedMark({ itemKey: joinKey("check_in", "", 1) });
    w.hooks.afterLookup = () => w.db.other(() => Object.assign(w.db.data.marks[0]!, { version: 2, note: "남의 것" }));
    expect(await failure(w.save(line))).toMatchObject({ status: 409 });
    expect(w.db.data.marks).toMatchObject([{ note: "남의 것", version: 2 }]);
    expect(w.db.data.audit).toEqual([]);
  });

  it("표시를 읽고 고치는 사이에 남이 고쳐도 409", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.seedMark({ itemKey: joinKey("check_in", "", 1) });
    w.db.race.afterRead = (name) => {
      if (name === "marks") Object.assign(w.db.data.marks[0]!, { version: 2 });
    };
    expect(await failure(w.save(line))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data.audit).toEqual([]);
  });

  it("표시를 읽고 고치는 사이에 남이 지우고 다시 적어도 409", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.seedMark({ itemKey: joinKey("check_in", "", 1) });
    w.db.race.afterRead = (name) => {
      // 새로 만든 표시라 판 번호는 그대로 1이고 저장한 시각만 다르다.
      if (name === "marks") Object.assign(w.db.data.marks[0]!, { note: "남의 것", updatedAt: new Date("2026-12-02T00:00:00.000Z") });
    };
    expect(await failure(w.save(line))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data.audit).toEqual([]);
  });

  it("다음 연락 상태를 남이 먼저 바꿨으면 표시도 남지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.seedGuide();
    w.hooks.afterLookup = () => Object.assign(w.db.data.guides[0]!, { version: 5 });
    expect(await failure(w.save(line, { date: "2026-12-28" }))).toMatchObject({ status: 409 });
    expect(w.db.data.marks).toEqual([]);
  });

  it("겹쳐 온 같은 청구 저장은 뒤의 것이 409 이고 청구는 한 줄이다", async () => {
    const w = world();
    const line = w.add({ kind: "invoice" });
    const claims: unknown[] = [];
    w.deps.handlers.invoice = {
      save: async (_tx, { values }) => {
        claims.push(values);
        return null;
      },
    };
    // 청구가 적힌 고객에게는 청구할 일이 더 없다.
    const lineOf = w.deps.lineOf;
    w.deps.lineOf = async (id, tx) => (claims.length > 0 ? null : lineOf(id, tx));
    const version = w.version(line);
    const sent = await Promise.allSettled([1, 2].map(() => w.save(line, { date: TODAY }, MINE, version)));
    expect(sent.map((one) => one.status)).toEqual(["fulfilled", "rejected"]);
    expect(sent[1]).toMatchObject({ reason: { status: 409 } });
    expect(claims).toEqual([{ date: TODAY }]);
    expect(w.db.data.audit).toHaveLength(1);
  });

  it("고객사 줄이 없던 고객은 잠그며 줄이 생겨도 화면이 본 판 그대로 저장된다", async () => {
    const w = world();
    const find = useLoader(w);
    const id = dutyId({ customerKey: "c1", kind: "first_contact", target: "", attempt: 1 });
    const seen = await find(id);
    await expect(w.save(id, { memo: "통화함" }, MINE, seen!.line.version)).resolves.toEqual({});
    expect(w.db.data.guides).toMatchObject([{ customerKey: "c1", lastContact: TODAY, version: 2 }]);
  });

  describe("화면에 없던 받을 것", () => {
    const ask = (factKey: string, over: Partial<DutyAsk> = {}): DutyAsk => ({ factKey, label: factKey, doc: "", ask: "", policyCount: 1, got: false, ...over });
    const saving = (kind: string, asks: DutyAsk[], seen?: string[], more: Partial<Pick<DutySaveInput, "action" | "values">> = {}) => {
      const w = world();
      const id = w.add({ kind, over: { asks } });
      const input = { id, version: w.version(id), action: "save", values: {}, ...(seen && { seen }), ...more } as DutySaveInput;
      return { w, done: w.send(input, MINE) };
    };

    it.each(["basics", "docs"])("%s 줄에 새로 생긴 것이 있으면 판 번호가 같아도 409 이고 아무것도 쓰지 않는다", async (kind) => {
      const { w, done } = saving(kind, [ask("region"), ask("doc:특허증", { doc: "특허증" })], ["region"]);
      expect(await failure(done)).toMatchObject({ status: 409, message: NEW_ASKS_MESSAGE });
      expect([w.db.data.marks, w.db.data.audit]).toEqual([[], []]);
    });

    it("미루거나 안 받음으로 적을 때도 새로 생긴 것을 함께 미루지 않는다", async () => {
      const asks = [ask("region"), ask("patents")];
      expect(await failure(saving("basics", asks, ["region"], { action: "delay", values: { date: "2026-12-28" } }).done)).toMatchObject({ status: 409 });
      expect(await failure(saving("basics", asks, ["region"], { action: "missed", values: {} }).done)).toMatchObject({ status: 409 });
    });

    it("화면에서 본 것이 줄었거나 이미 받은 것이면 그대로 저장한다", async () => {
      const asks = [ask("region"), ask("patents", { got: true })];
      await expect(saving("basics", asks, ["common:taxNat", "region"]).done).resolves.toEqual({});
    });

    it("공통 서류로 본 것을 판정 자료의 이름으로 다시 물어도 본 것이다", async () => {
      const both = ask("flag:taxDelinquent", { doc: "국세·지방세 납세증명서" });
      await expect(saving("basics", [both], ["common:taxNat", "common:taxLocal"]).done).resolves.toEqual({});
      expect(await failure(saving("basics", [both], ["common:taxNat"]).done)).toMatchObject({ status: 409 });
    });

    it("공통 서류로 본 것을 받은 뒤에 말로 다시 물어도 본 것이다", async () => {
      const spoken = ask("flag:taxDelinquent", { doc: "", held: "국세 완납증명서", paper: "국세·지방세 납세증명서" });
      await expect(saving("basics", [spoken], ["common:taxNat", "common:taxLocal"]).done).resolves.toEqual({});
      // 둘 가운데 하나만 보았으면 밀린 세금이 있는지 묻는 말은 본 적이 없다.
      for (const seen of ["common:taxNat", "common:taxLocal"]) expect(await failure(saving("basics", [spoken], [seen]).done)).toMatchObject({ status: 409 });
    });

    it("해를 정해 부탁받은 서류는 공통 서류를 보았어도 새로 생긴 것이다", async () => {
      const [three, one] = ["재무제표", "25년 가결산 재무제표"].map((doc) => ask(`doc:${doc}`, { doc }));
      await expect(saving("basics", [ask("common:fin"), three!], ["common:fin"]).done).resolves.toEqual({});
      expect(await failure(saving("basics", [ask("common:fin"), one!], ["common:fin"]).done)).toMatchObject({ status: 409, message: NEW_ASKS_MESSAGE });
      await expect(saving("basics", [ask("common:fin"), one!], ["common:fin", one!.factKey]).done).resolves.toEqual({});
    });

    it("본 것을 보내지 않은 저장은 판 번호만 견준다", async () => {
      await expect(saving("basics", [ask("region")]).done).resolves.toEqual({});
    });

    it("받을 것을 세지 않는 종류는 견주지 않는다", async () => {
      await expect(saving("check_in", [ask("region")], []).done).resolves.toEqual({});
    });
  });

  it("종류에 없는 칸은 400", async () => {
    const w = world();
    const line = w.add({ kind: "guide" });
    expect(await failure(w.save(line, { date: "2026-12-28" }))).toMatchObject({ status: 400 });
    expect(w.calls).toEqual([]);
  });
});

describe("읽은 뒤 저장이 고칠 표가 바뀌면", () => {
  type Facts = ReturnType<typeof customerFacts>;
  type Change = (facts: Facts, w: ReturnType<typeof world>) => void;
  const up = <Row extends { version: number }>(rows: readonly Row[] | null) => rows!.map((row) => ({ ...row, version: row.version + 1 }));
  const state: Change = (_facts, w) => void Object.assign(w.db.data.guides[0]!, { version: 5 });

  const applied = journey({ stage: "applied", decision: "go", appliedAt: new Date("2026-12-01T00:00:00.000Z") });
  const closed = journey({
    stage: "decided",
    decision: "exclude",
    guidedAt: new Date("2026-09-01T00:00:00.000Z"),
    decidedAt: new Date("2026-09-02T00:00:00.000Z"),
  });
  const reviewed: Over = { journeys: [applied], outcomes: [outcome({ bucketKey: "b1", attempt: 1 })] };
  const promised: Over = { contacts: { firstOn: "2026-12-18", lastOn: "2026-12-18" }, promises: [promise({ madeOn: "2026-12-21" })] };

  it.each<[string, string, string, DutyValues, Over, Change]>([
    ["심사 결과의 단계 줄", "review", "b1", { result: "approved" }, reviewed, (facts) => void (facts.journeys = up(facts.journeys))],
    ["심사 결과의 성과 줄", "review", "b1", { result: "approved" }, reviewed, (facts) => void (facts.outcomes = up(facts.outcomes))],
    ["다음 기회의 고객사 연락 상태", "next_chance", "", {}, { journeys: [closed] }, state],
    ["약속 줄", "promise", "m:p1", { memo: "통화함" }, promised, (facts) => void (facts.promises = up(facts.promises))],
    ["약속의 고객사 연락 상태", "promise", "m:p1", { memo: "통화함" }, promised, state],
  ])("%s — 409 이고 아무 표도 안 바뀐다", async (_name, kind, target, values, over, change) => {
    const w = world();
    w.seedGuide();
    const facts = customerFacts(over);
    const find = useLoader(w, facts);
    const id = dutyId({ customerKey: "c1", kind, target, attempt: 1 });
    const seen = (await find(id))!.line.version;
    change(facts, w);
    const tables = structuredClone(w.db.data);
    expect(await failure(w.save(id, values, MINE, seen))).toMatchObject({ status: 409 });
    expect(w.db.data).toEqual(tables);
    expect(w.calls).toEqual([]);
  });
});

/** 종류마다 저장이 가는 곳. 종류를 더하면 여기서 먼저 걸린다. */
const ROUTES: Record<string, { values: DutyValues; to: HandledKind | "mark" | "promise" | "workbench" }> = {
  owner: { values: { owner: "박담당" }, to: "owner" },
  first_contact: { values: { memo: "통화함" }, to: "mark" },
  interview: { values: {}, to: "mark" },
  ai_feedback: { values: {}, to: "mark" },
  coach_feedback: { values: {}, to: "mark" },
  merge_feedback: { values: {}, to: "mark" },
  basics: { values: {}, to: "mark" },
  first_guide: { values: {}, to: "guide" },
  apply: { values: {}, to: "workbench" },
  answer: { values: { result: "go" }, to: "answer" },
  guide: { values: {}, to: "guide" },
  promise: { values: { memo: "통화함" }, to: "mark" },
  set_date: { values: { when: "unknown" }, to: "promise" },
  review: { values: { result: "ok" }, to: "review" },
  contract: { values: { date: TODAY }, to: "contract" },
  received: { values: { date: TODAY }, to: "received" },
  invoice: { values: { date: TODAY }, to: "invoice" },
  paid: { values: { date: TODAY }, to: "paid" },
  docs: { values: {}, to: "mark" },
  fill: { values: { date: TODAY }, to: "fill" },
  deal: { values: {}, to: "workbench" },
  plan: { values: {}, to: "workbench" },
  link: { values: {}, to: "workbench" },
  proof: { values: {}, to: "workbench" },
  look_back: { values: {}, to: "workbench" },
  call_note: { values: { memo: "통화함" }, to: "mark" },
  next_chance: { values: {}, to: "mark" },
  check_in: { values: {}, to: "mark" },
};

describe("종류별 저장", () => {
  it("종류 28개를 모두 다루고, 적는 칸이 없는 종류는 피드백 셋만 빼고 작업판으로 보낸다", () => {
    expect(Object.keys(ROUTES)).toEqual(DUTY_KINDS.map((kind) => kind.kind));
    expect(Object.keys(ROUTES)).toHaveLength(28);
    const workbench = Object.keys(ROUTES).filter((kind) => ROUTES[kind]!.to === "workbench");
    const noFields = DUTY_KINDS.filter((kind) => kind.fields.length === 0).map((kind) => kind.kind);
    expect(workbench).toEqual(noFields.filter((kind) => !FEEDBACKS.includes(kind)));
  });

  it.each(Object.entries(ROUTES))("%s", async (kind, { values, to }) => {
    const w = world();
    w.seedPromise();
    const line = w.add({ kind, refIds: to === "promise" ? ["p1"] : undefined, over: { bucketKey: "b1" } });
    const work = w.save(line, values, BOSS);
    if (to === "workbench") {
      expect(await failure(work)).toMatchObject({ status: 400, message: "이 일은 정책 작업판에서 처리해 주세요." });
      expect(w.db.data.audit).toEqual([]);
      return;
    }
    await work;
    expect(w.calls.map((call) => call.by)).toEqual(to === "mark" || to === "promise" ? [] : [to]);
    expect(w.db.data.marks.length).toBe(to === "mark" ? 1 : 0);
    expect(w.db.data.promises[0]!.version).toBe(to === "promise" ? 4 : 3);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-save", entity: "ConsultingDuty", entityId: line }]);
  });

  it.each(["first_contact", "promise"])("%s 은 고객이 말한 것이 필수다", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    expect(await failure(w.save(line, { memo: "  " }))).toMatchObject({ status: 400, message: "고객이 말한 것을 한 줄 적어 주세요." });
    expect(await failure(w.save(line, {}))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });

  it("call_note 는 통화 내용이 필수다", async () => {
    const w = world();
    const line = w.add({ kind: "call_note" });
    expect(await failure(w.save(line, { memo: " " }))).toMatchObject({ status: 400, message: "통화 내용을 한 줄 적어 주세요." });
  });

  it("연락 날짜를 적으면 처리함을 남기고 다음 연락일 · 오늘 연락함을 적는다", async () => {
    const w = world();
    w.seedGuide();
    w.seedGuide({ customerKey: "old", version: 9 });
    const line = w.add({ kind: "first_contact" });
    await w.save(line, { memo: " 다음 주에 다시 ", date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([
      { customerKey: "c1", itemKey: joinKey("first_contact", "", 1), state: "done", note: "다음 주에 다시", until: null, byUserId: "u1", byName: "이름-u1", byAgent: "", version: 1 },
    ]);
    // 옛 열쇠 줄은 합쳐 쓰고 지운다. 오늘 연락이 닿았으니 못 받은 횟수도 지운다. 다른 칸은 그대로다.
    expect(w.db.data.guides).toEqual([
      { customerKey: "c1", ownerName: "", ...STATE, nextContact: "2026-12-28", lastContact: TODAY, missed: 0, version: 5, updatedBy: "이름-u1" },
    ]);
    expect(w.db.wheres).toContainEqual(["guides", { customerKey: "c1", ownerName: "", version: 4 }]);
  });

  it.each(["first_contact", "next_chance", "check_in", "promise"])("%s 은 날짜 없이 적어도 마지막 연락이 오늘이 되고 다음 연락일은 그대로다", async (kind) => {
    const w = world();
    w.seedGuide();
    w.seedPromise();
    await w.save(w.add({ kind, refId: kind === "promise" ? "p1" : undefined }), { memo: "통화함" });
    expect(w.db.data.guides).toEqual([
      { customerKey: "c1", ownerName: "", ...STATE, lastContact: TODAY, missed: 0, version: 5, updatedBy: "이름-u1" },
    ]);
  });

  it.each([TODAY, "2026-12-21"])("날짜 없이 연락을 끝내면 때가 된 다음 연락일(%s)은 비우고, 되돌리면 돌아온다", async (nextContact) => {
    const w = world();
    w.seedGuide({ nextContact });
    const line = w.add({ kind: "check_in" });
    await w.save(line, { memo: "통화함" });
    expect(w.db.data.guides).toMatchObject([{ nextContact: null, lastContact: TODAY, version: 5 }]);
    await w.undo(line, 0);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, nextContact, version: 6 }]);
  });

  it("지난 통화의 내용을 적는 일은 마지막 연락을 바꾸지 않는다", async () => {
    const w = world();
    w.seedGuide();
    await w.save(w.add({ kind: "call_note" }), { memo: "지난 통화" });
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 4 }]);
    expect(w.db.data.audit[0]!.metadata).not.toHaveProperty("said");
  });

  it("전화번호 열쇠는 상호를 함께 적는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in", customerKey: "p:01012345678", companyName: "(주)가나 상사" });
    await w.save(line, { date: "2026-12-28" });
    expect(w.db.data.guides).toMatchObject([{ customerKey: "p:01012345678", ownerName: "가나상사", version: 2 }]);
  });

  it("약속은 날짜가 있으면 그날 다시 보고, 없으면 처리함", async () => {
    const w = world();
    const line = w.add({ kind: "promise", target: "m:p1", refId: "p1" });
    w.seedPromise();
    w.seedGuide();
    await w.save(line, { memo: "금요일에", date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28", note: "금요일에" }]);
    // 따로 잡아 둔 앞날의 다음 연락일은 이 약속의 것이 아니다.
    expect(w.db.data.guides).toMatchObject([{ ...STATE, nextContact: "2026-12-24", lastContact: TODAY, missed: 0, version: 5 }]);
    await w.save(line, { memo: "끝" });
    expect(w.db.data.marks).toMatchObject([{ state: "done", until: null, note: "끝", version: 2 }]);
    expect(w.db.data.promises).toMatchObject([{ version: 3 }]);
  });

  it.each<[string, string | null, string]>([
    ["비었으면", null, "2027-01-22"],
    ["지났으면", "2026-12-22", "2027-01-22"],
    ["옮기는 약속과 같은 날이면", "2026-12-28", "2027-01-22"],
    ["다른 앞날이면 그대로 두고", "2026-12-29", "2026-12-29"],
  ])("약속의 새 날 — 다음 연락일이 %s 고객이 정한 날을 잃지 않는다", async (_, nextContact, kept) => {
    for (const by of ["save", "callback"] as const) {
      const w = world();
      w.seedPromise();
      w.seedGuide({ nextContact });
      const line = w.add({ kind: "promise", target: "m:p1", refId: "p1", over: { dueOn: "2026-12-28" } });
      await (by === "save" ? w.save(line, { memo: "1월에", date: "2027-01-22" }) : w.callback(line, "2027-01-22"));
      expect(w.db.data.guides).toMatchObject([{ nextContact: kept, lastContact: TODAY, missed: 0 }]);
      expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2027-01-22" }]);
    }
  });

  it("다음 연락일에서 온 약속은 연락 상태를 바꾸고 말한 것은 표시에 남긴다", async () => {
    const w = world();
    w.seedGuide();
    const line = w.add({ kind: "promise", target: "m:next:2026-12-24", refId: "next:2026-12-24" });
    await w.save(line, { memo: "다음 주", date: "2026-12-29" });
    expect(w.db.data.guides).toMatchObject([{ nextContact: "2026-12-29", lastContact: TODAY, version: 5 }]);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-29", note: "다음 주" }]);
    await w.save(line, { memo: "통화 끝" });
    expect(w.db.data.guides).toMatchObject([{ nextContact: "2026-12-29", lastContact: TODAY, version: 6 }]);
    expect(w.db.data.marks).toMatchObject([{ state: "done", note: "통화 끝" }]);
  });

  it.each(["basics", "docs"])("%s: 받기로 한 날이 있으면 later, 없으면 done", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    await w.save(line, { date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([{ itemKey: joinKey("docs", "", 1), state: "later", until: "2026-12-28" }]);
    await w.save(line);
    expect(w.db.data.marks).toMatchObject([{ state: "done", until: null }]);
  });

  it.each(["basics", "docs"])("%s: 접수 마감까지 남은 근무일이 없으면 뒤 날짜로 적을 수 없다", async (kind) => {
    const w = world();
    const say = { status: 400, message: "접수 마감까지 남은 근무일이 없어 뒤 날짜로 적을 수 없습니다. 오늘 받을 수 있는지 고객에게 물어보세요." };
    const last = w.add({ kind, over: { applyEnd: TODAY } });
    expect(await failure(w.save(last, { date: "2026-12-24" }))).toMatchObject(say);
    expect(w.db.data.marks).toEqual([]);
    // 다 받았으면 마감 날에도 적는다.
    await w.save(last);
    expect(w.db.data.marks).toMatchObject([{ state: "done", until: null }]);
  });

  it("마감이 쉬는 날이면 그 앞 마지막 근무일부터 받기로 한 날을 뒤로 적을 수 없다", async () => {
    const w = world();
    const line = w.add({ kind: "docs", over: { applyEnd: "2026-12-27" } });
    await w.save(line, { date: "2026-12-24" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24" }]);
    w.clock.now = new Date("2026-12-24T01:00:00.000Z");
    expect(await failure(w.save(line, { date: "2026-12-28" }))).toMatchObject({ status: 400 });
  });

  it("이미 지난 마감은 받기로 한 날을 막지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "docs", over: { applyEnd: "2026-12-22" } });
    await w.save(line, { date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28" }]);
  });

  it("표시가 옛 열쇠에 있으면 그 줄을 고친다", async () => {
    const w = world();
    w.seedMark({ customerKey: "old", itemKey: joinKey("check_in", "", 1) });
    const line = w.add({ kind: "check_in" });
    await w.save(line);
    expect(w.db.data.marks).toMatchObject([{ customerKey: "old", byUserId: "u1", version: 2 }]);
    const updatedAt = new Date("2026-12-01T00:00:00.000Z");
    expect(w.db.wheres).toContainEqual(["marks", { customerKey: "old", itemKey: joinKey("check_in", "", 1), version: 1, updatedAt }]);
  });

  it.each(["first_guide", "guide"])("정책 없이 차례만 온 %s 은 처리함을 남긴다", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    await w.save(line, { memo: "안내함" });
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ itemKey: joinKey("guide", "", 1), state: "done", note: "안내함" }]);
  });
});

describe("날짜", () => {
  it.each([
    ["오늘", TODAY],
    ["지난 날", "2026-12-01"],
    ["주말", "2026-12-26"],
    ["공휴일", "2026-12-25"],
    ["1년 뒤", "2027-12-27"],
    ["없는 날짜", "2027-02-30"],
    ["옛 없는 날짜", "2026-02-30"],
    ["날짜 아닌 글", "내일"],
  ])("앞으로의 날짜에 %s 은 400", async (_name, date) => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    expect(await failure(w.save(line, { date }))).toMatchObject({ status: 400, message: GUIDE_BAD_DATE_MESSAGE });
    expect(await failure(w.delay(line, date))).toMatchObject({ status: 400, message: GUIDE_BAD_DATE_MESSAGE });
    expect(w.db.data.marks).toEqual([]);
  });

  it("1년 안의 마지막 영업일은 받는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line, { date: "2027-12-24" });
    expect(w.db.data.guides).toMatchObject([{ nextContact: "2027-12-24" }]);
  });

  it.each(["received", "invoice", "paid", "fill"])("%s 은 오늘이나 지난 날짜가 필수다", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    for (const date of ["", "2026-12-24", "2026-02-30"]) {
      expect(await failure(w.save(line, { date }))).toMatchObject({ status: 400, message: "오늘이나 지난 날짜를 골라 주세요." });
    }
    expect(await failure(w.save(line))).toMatchObject({ status: 400 });
    expect(w.calls).toEqual([]);
    await w.save(line, { date: "2026-12-22" });
    expect(w.calls).toMatchObject([{ by: kind, values: { date: "2026-12-22" } }]);
  });

  it("선정 뒤의 일은 날짜 없이 알린 것만 저장하거나, 약정한 날을 저장한다", async () => {
    const told = world();
    await told.save(told.add({ kind: "contract", over: { reason: "selected_waiting" } }), { date: "" });
    expect(told.calls).toEqual([]);
    expect(told.db.data.marks).toMatchObject([{ state: "done", until: null }]);
    expect(told.db.data.audit).toMatchObject([{ metadata: { said: "선정된 것을 알렸습니다." } }]);

    const w = world();
    const line = w.add({ kind: "contract", over: { reason: "selected_waiting" } });
    for (const date of ["2026-12-24", "2026-02-30"]) {
      expect(await failure(w.save(line, { date }))).toMatchObject({ status: 400, message: "오늘이나 지난 날짜를 골라 주세요." });
    }
    await w.save(line, { date: "2026-12-22" });
    expect(w.calls).toMatchObject([{ by: "contract", values: { date: "2026-12-22" } }]);
    // 약정이 없는 종류는 알리기만 한다.
    const grant = outcome({ kind: "grant", stage: "selected", selectedOn: "2026-12-14" });
    // 안 받아서 까닭이 바뀐 줄도 같다.
    for (const reason of ["selected_tell", "not_answered"]) {
      const tell = w.add({ kind: "contract", target: "o:o1", over: { reason, ref: { kind: "outcome", id: "o1" } }, facts: { outcomes: [grant] } });
      expect(await failure(w.save(tell, { date: "2026-12-22" }))).toMatchObject({ status: 400, message: "저장할 내용을 다시 확인해 주세요." });
    }
    expect(w.calls).toHaveLength(1);
  });
});

describe("미루기", () => {
  it("날짜가 비면 5영업일 뒤에 다시 보고, 앞 메모는 남긴다", async () => {
    const w = world();
    w.seedMark({ itemKey: joinKey("deal", "", 1), note: "서류 기다림" });
    const line = w.add({ kind: "deal" });
    await w.delay(line);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-31", note: "서류 기다림", version: 2 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-delay" }]);
  });

  it("접수 마감 뒤로는 미룰 수 없고, 날짜가 비면 마감 날까지만 미룬다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in", over: { applyEnd: "2026-12-29" } });
    expect(await failure(w.delay(line, "2026-12-30"))).toMatchObject({ status: 400, message: "접수 마감 전 날짜로 골라 주세요." });
    await w.delay(line);
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-29" }]);
  });

  it.each(["2026-12-24", undefined])("오늘이 접수 마감이면 미룰 수 없다(%s)", async (date) => {
    const w = world();
    const line = w.add({ kind: "check_in", over: { applyEnd: "2026-12-23" } });
    expect(await failure(w.delay(line, date))).toMatchObject({ status: 400, message: "접수 마감까지 남은 근무일이 없어 미룰 수 없습니다." });
  });

  it.each(["2026-12-25", "2026-12-27"])("접수 마감(%s)이 쉬는 날이면 그 앞 마지막 근무일까지만 미룬다", async (applyEnd) => {
    const w = world();
    const line = w.add({ kind: "check_in", over: { applyEnd } });
    expect(await failure(w.delay(line, "2026-12-28"))).toMatchObject({ status: 400, message: "접수 마감 전 날짜로 골라 주세요." });
    await w.delay(line);
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-24" }]);
    // 마지막 근무일이 되면 더 미룰 날이 없다.
    w.clock.now = new Date("2026-12-24T01:00:00.000Z");
    const last = w.add({ kind: "deal", over: { applyEnd } });
    for (const date of [undefined, "2026-12-28"]) {
      expect(await failure(w.delay(last, date))).toMatchObject({ status: 400, message: "접수 마감까지 남은 근무일이 없어 미룰 수 없습니다." });
    }
  });

  it("오늘도 쉬는 날이고 마감까지 남은 근무일이 없으면 미룰 수 없다", async () => {
    const w = world();
    w.clock.now = new Date("2026-12-25T01:00:00.000Z");
    const line = w.add({ kind: "deal", over: { applyEnd: "2026-12-27" } });
    for (const date of [undefined, "2026-12-26"]) {
      expect(await failure(w.delay(line, date))).toMatchObject({ status: 400, message: "접수 마감까지 남은 근무일이 없어 미룰 수 없습니다." });
    }
  });

  it("접수 마감이 이미 지난 일은 미룰 수 있다", async () => {
    const w = world();
    await w.delay(w.add({ kind: "check_in", over: { applyEnd: "2026-12-22" } }), "2026-12-29");
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-29" }]);
  });

  it("접수 마감이 지난 신청은 표시에 적어 다음 날부터 그 날짜로 뜬다", async () => {
    const w = world();
    const applyEnd = "2026-12-22";
    await w.delay(w.add({ kind: "apply", target: "b1", over: { bucketKey: "b1", applyEnd } }), "2026-12-29");
    expect(w.calls).toEqual([]);

    const decided = journey({ stage: "decided", decision: "go", decidedAt: new Date("2026-12-01T00:00:00.000Z"), applyEnd });
    const facts = customerFacts({ journeys: [decided], marks: w.db.data.marks.map((row) => markFactOf(row as Row & StoredMarkRow)) });
    const clock = { now: new Date("2026-12-24T01:00:00.000Z"), today: "2026-12-24", isDayOff };
    const { duties } = buildDuties({ customers: [facts], loose: { calls: [], promises: [], marks: [], doneToday: [] } }, clock);
    expect(duties.find((line) => line.kind === "apply")).toMatchObject({ reason: "apply_closed", dueOn: "2026-12-29" });
  });

  it.each(["guide", "first_guide", "answer", "apply"])("정책이 있는 %s 은 단계 줄에 적는다", async (kind) => {
    const w = world();
    const line = w.add({ kind, over: { bucketKey: "b1" } });
    await w.delay(line, "2026-12-28");
    expect(w.calls).toMatchObject([{ by: "followUp", values: { date: "2026-12-28" } }]);
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(["guide", "first_guide", "check_in"])("정책이 없는 %s 은 표시에 적는다", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    await w.delay(line, "2026-12-28");
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28" }]);
  });
});

describe("고른 결과의 이름", () => {
  const labeled = async (kind: string, input: Pick<DutySaveInput, "action" | "values">, label?: string) => {
    const w = world();
    w.seedGuide();
    const id = w.add({ kind });
    await w.send({ id, version: w.version(id), ...input, label } as DutySaveInput, MINE);
    return w.db.data.audit[0]!.metadata as Row;
  };

  it("저장 기록에 남는다. 안 보냈으면 칸이 없다", async () => {
    const again = { action: "delay" as const, values: { date: "2026-12-28", time: "10:00" } };
    await expect(labeled("check_in", again, "다시 걸어 달라고 함 · 12월 28일(월) 오전 10시")).resolves.toMatchObject({ label: "다시 걸어 달라고 함 · 12월 28일(월) 오전 10시" });
    await expect(labeled("check_in", again)).resolves.not.toHaveProperty("label");
  });

  it("결과 코드와 보낸 글도 저장 기록에 남는다. 안 보냈으면 칸이 없다", async () => {
    const w = world();
    const id = w.add({ kind: "check_in" });
    const sent = "안녕하세요.\n통화 가능한 시각을 알려 주세요.";
    await w.send({ id, version: w.version(id), action: "missed", values: {}, outcome: "missed", sent }, MINE);
    expect(w.db.data.audit[0]!.metadata).toMatchObject({ outcome: "missed", sent });

    const plain = world();
    const line = plain.add({ kind: "check_in" });
    await plain.send({ id: line, version: plain.version(line), action: "missed", values: {} }, MINE);
    expect(plain.db.data.audit[0]!.metadata).not.toHaveProperty("outcome");
    expect(plain.db.data.audit[0]!.metadata).not.toHaveProperty("sent");
  });

  it("성공보수 금액은 볼 수 없는 사람도 있어, 청구와 입금은 금액 없는 이름으로 남긴다", async () => {
    const save = { action: "save" as const, values: { date: TODAY, amount: "3000000" } };
    await expect(labeled("invoice", save, "청구서 보냄 · 300만원")).resolves.toMatchObject({ label: "청구서 보냄" });
    await expect(labeled("paid", save, "성공보수 300만 원 받음")).resolves.toMatchObject({ label: "성공보수 받음" });
    // 미룬 것에는 금액이 없다.
    await expect(labeled("paid", { action: "delay", values: { date: "2026-12-28" } }, "보내 주기로 함 · 12월 28일(월)")).resolves.toMatchObject({ label: "보내 주기로 함 · 12월 28일(월)" });
  });
});

describe("전화를 안 받음", () => {
  it("첫 연락을 다음 근무일로 넘기고, 연락 상태는 그대로 둔다", async () => {
    const w = world();
    w.seedGuide();
    const line = w.add({ kind: "first_contact" });
    await w.missed(line);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24", note: "전화를 안 받음", byName: "이름-u1", version: 1 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-missed", entityId: line, metadata: { by: "u1", kind: "first_contact" } }]);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 4 }]);
  });

  it("안 받은 줄을 다시 미루면 「전화를 안 받음」 메모는 남기지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "first_contact" });
    await w.missed(line);
    await w.delay(line, "2026-12-28");
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28", note: "", version: 2 }]);
  });

  it("쉬는 날은 건너뛴다", async () => {
    const w = world();
    w.clock.now = new Date("2026-12-24T01:00:00.000Z");
    await w.missed(w.add({ kind: "first_contact" }));
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-28" }]);
  });

  it("되돌리면 앞 표시로 돌아간다", async () => {
    const w = world();
    w.seedMark({ itemKey: joinKey("first_contact", "", 1), state: "later", until: "2026-12-23", note: "오전에 다시" });
    const line = w.add({ kind: "first_contact" });
    await w.missed(line);
    expect(w.db.data.marks).toMatchObject([{ note: "전화를 안 받음", version: 2 }]);
    await w.undo(line, 1);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-23", note: "오전에 다시", version: 3 }]);
  });

  it("담당이 아니면 403, 판 번호가 다르면 409", async () => {
    const w = world();
    const line = w.add({ kind: "first_contact" });
    expect(await failure(w.missed(line, OTHER))).toMatchObject({ status: 403 });
    expect(await failure(w.missed(line, MINE, 7))).toMatchObject({ status: 409 });
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(CALLS)("%s 은 다음 근무일로 넘어가고 안 받은 날을 센다", async (kind) => {
    const w = world();
    const line = w.add({ kind, over: { missedCount: 2 } });
    await w.missed(line);
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24", note: "전화를 안 받음", missed: 3, blocked: "" }]);
  });

  it.each([...STAGED, "apply"])("정책이 있는 %s 은 단계 줄에 적는다", async (kind) => {
    const w = world();
    await w.missed(w.add({ kind, over: { bucketKey: "b1" } }));
    expect(w.calls).toEqual([{ by: "followUp", phase: "save", action: "missed", values: { date: "2026-12-24" } }]);
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(NO_CALLS)("%s 에는 쓰지 않는다", async (kind) => {
    const w = world();
    expect(await failure(w.missed(w.add({ kind }), BOSS))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });

  it("같은 날 여러 번 눌러도 하루로 세고, 다음 날 또 안 받으면 하나 는다", async () => {
    const w = world();
    const id = w.add({ kind: "contract" });
    const again = async (missedCount?: number) => {
      w.add({ kind: "contract", over: { missedCount } });
      await w.missed(id);
      return w.db.data.marks[0]!.missed;
    };
    expect([await again(), await again(1), await again(1)]).toEqual([1, 1, 1]);
    w.clock.now = new Date("2026-12-24T01:00:00.000Z");
    expect(await again(1)).toBe(2);
  });

  it("횟수 칸이 없던 때 같은 날 남긴 표시도 한 번이다", async () => {
    const w = world();
    const updatedAt = new Date("2026-12-23T00:30:00.000Z");
    w.seedMark({ itemKey: joinKey("contract", "", 1), state: "later", until: "2026-12-24", note: "전화를 안 받음", updatedAt });
    await w.missed(w.add({ kind: "contract" }));
    expect(w.db.data.marks).toMatchObject([{ missed: 1 }]);
  });

  it("미루면 횟수가 남고, 고객의 말을 적으면 지워진다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in", over: { missedCount: 2 } });
    await w.delay(line, "2026-12-28");
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-28", missed: 2 }]);
    await w.save(line, { memo: "통화함" });
    expect(w.db.data.marks).toMatchObject([{ state: "done", missed: 0 }]);
  });
});

/** 저장하면서 남긴 기록. */
const auditOf = (w: ReturnType<typeof world>): Row => w.db.data.audit.at(-1)!.metadata as Row;

describe("결과와 나눈 이야기", () => {
  const ask = (over: Partial<DutyAsk> = {}): DutyAsk => ({ factKey: "doc:a", label: "등본", doc: "등본", ask: "", policyCount: 1, got: false, ...over });
  const onPolicy = { bucketKey: "b1", policyTitle: "청년 창업 자금" };

  it("서류를 모두 받으면 고객이 준 것이라 이야기한 날로 남는다", async () => {
    const w = world();
    const line = w.add({ kind: "docs", target: "b1", over: onPolicy });
    await w.pick(line, "save", "got_all");
    expect(w.db.data.marks).toMatchObject([{ state: "done", until: null }]);
    expect(auditOf(w)).toMatchObject({ kind: "docs", outcome: "got_all", said: "「청년 창업 자금」에 필요한 것을 모두 확인했습니다." });
    // 결과를 고르지 않은 저장은 이야기한 것인지 알 수 없다.
    const plain = world();
    await plain.save(plain.add({ kind: "docs", target: "b1", over: onPolicy }));
    expect(auditOf(plain)).not.toHaveProperty("said");
  });

  it("신청 줄에서 다 받으면 「서류 받기」를 끝낸 것으로 남고, 표시가 남아 중복 저장을 막는다", async () => {
    const w = world();
    const line = w.add({ kind: "apply", target: "b1", over: { ...onPolicy, asks: [ask({ got: true })] } });
    const seen = w.version(line);
    await w.pick(line, "save", "got_all");
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ itemKey: joinKey("apply", "b1", 1), state: "done", until: null }]);
    expect(w.db.data.audit).toMatchObject([{ entityId: dutyId({ customerKey: "c1", kind: "docs", target: "b1", attempt: 1 }) }]);
    expect(auditOf(w)).toMatchObject({ kind: "docs", said: "「청년 창업 자금」에 필요한 것을 모두 확인했습니다." });
    // 같은 판 번호로 다시 저장하면 409 로 막는다.
    expect(await failure(saveDuty({ id: line, version: seen, action: "save", outcome: "got_all", values: {} }, MINE, w.deps))).toMatchObject({ status: 409 });
  });

  it.each(["received", "paid"] as const)("%s 에서 「아직 안 들어옴」(unpaid)으로 미루면 앞선 부재 · 막힘이 지워진다", async (kind) => {
    const w = world();
    const line = w.add({ kind, over: { missedCount: 1, blocked: { reason: "ask_lead", memo: "확인 중" } } });
    await w.pick(line, "delay", "unpaid", { date: "2026-12-24" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24", missed: 0, blocked: "" }]);
  });

  it("신청 줄은 다 받았을 때만 저장한다 — 신청은 정책 작업판에서 한다", async () => {
    const w = world();
    const left = w.add({ kind: "apply", target: "b1", over: { ...onPolicy, asks: [ask({ got: true }), ask({ factKey: "doc:b" })] } });
    const message = "이 일은 정책 작업판에서 처리해 주세요.";
    expect(await failure(w.pick(left, "save", "got_all"))).toMatchObject({ status: 400, message });
    const ready = w.add({ kind: "apply", target: "b1", over: { ...onPolicy, asks: [] } });
    expect(await failure(w.save(ready))).toMatchObject({ status: 400, message });
    expect(w.db.data.audit).toEqual([]);
  });

  it("서류를 다시 부탁한 날은 우리가 정한 날이다 — 신청 줄이면 단계 줄에 그 말을 남긴다", async () => {
    const w = world();
    await w.pick(w.add({ kind: "docs", target: "b1", over: onPolicy }), "delay", "asked_again", { date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28" }]);
    expect(auditOf(w)).toMatchObject({ outcome: "asked_again" });
    expect(auditOf(w)).not.toHaveProperty("said");
    expect(w.db.data.guides).toMatchObject([{ lastContact: null }]);

    const staged = world();
    await staged.pick(staged.add({ kind: "apply", target: "b1", over: onPolicy }), "delay", "asked_again", { date: "2026-12-28" });
    expect(staged.calls).toMatchObject([{ by: "followUp", action: "delay", values: { date: "2026-12-28", memo: ASKED_NOTE } }]);
    await staged.pick(staged.add({ kind: "apply", target: "b1", over: onPolicy }), "delay", undefined, { date: "2026-12-28" });
    expect(staged.calls[1]!.values).not.toHaveProperty("memo");
  });

  it("인터뷰에서 못 들은 답을 부탁한 것은 고객과 이야기한 저장이다", async () => {
    const w = world();
    w.seedGuide({ nextContact: null });
    const line = w.add({ kind: "interview", over: { missedCount: 2, blocked: { reason: "ask_lead", memo: "" } } });
    await w.pick(line, "delay", "asked_again", { date: "2026-12-28" });
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-28", missed: 0, blocked: "" }]);
    expect(w.db.data.guides).toMatchObject([{ lastContact: TODAY, missed: 0 }]);
    // 결과 없이 미루기만 하면 이야기한 것이 아니다.
    const only = world();
    only.seedGuide();
    await only.delay(only.add({ kind: "interview", over: { missedCount: 2 } }), "2026-12-28");
    expect(only.db.data.marks).toMatchObject([{ missed: 2 }]);
    expect(only.db.data.guides).toMatchObject([{ lastContact: STATE.lastContact }]);
  });

  it.each(["received", "invoice", "paid"])("check-06 — %s 에서 안 받으면 다시 전화할 일만 남고 성과는 그대로다", async (kind) => {
    const w = world();
    w.seedGuide();
    await w.missed(w.add({ kind }));
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24", note: "전화를 안 받음", missed: 1 }]);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 4 }]);
    expect(auditOf(w)).not.toHaveProperty("talked");
    expect(auditOf(w)).not.toHaveProperty("said");
  });

  it("나눈 이야기 한 줄과 바뀐 약속을 함께 남긴다", async () => {
    const w = world();
    await w.callback(w.add({ kind: "check_in" }), "2027-01-22", "14:30");
    expect(auditOf(w).talked).toMatchObject({ customerKey: "c1", how: "phone", promise: "1월 22일(금) 14:30 다시 전화하기" });
    // 안 받은 전화 · 막힘 · 결과를 고르지 않은 미루기는 이야기한 것이 아니다.
    const quiet = world();
    const line = quiet.add({ kind: "check_in" });
    await quiet.missed(line);
    await quiet.blocked(line, "ask_lead");
    await quiet.delay(line, "2026-12-28");
    for (const row of quiet.db.data.audit) expect(row.metadata).not.toHaveProperty("talked");
  });
});

describe("다시 걸어 달라고 함", () => {
  const DATE = "2027-01-22";
  const AGAIN = { state: "later", until: DATE, note: "다시 걸어 달라고 함", nextAt: `${DATE} 14:30`, missed: 0, blocked: "" };

  it("날짜 정하기는 합친 약속 모두에 그날을 적고, 따로 잡아 둔 다음 연락일은 그대로 둔다", async () => {
    const w = world();
    w.seedGuide({ nextContact: "2027-01-05" });
    w.seedPromise();
    w.seedPromise({ id: "p2", version: 7 });
    const line = w.add({ kind: "set_date", refIds: ["p1", "p2"] });
    const seen = w.version(line);
    await w.callback(line, DATE, "14:30");
    const day = { dueDate: DATE, dueTime: "14:30", fromDate: null, precision: "day", state: "planned" };
    expect(w.db.data.promises).toMatchObject([{ id: "p1", ...day, version: 4 }, { id: "p2", ...day, version: 8 }]);
    expect(w.db.data.marks).toEqual([]);
    expect(w.db.data.guides).toMatchObject([{ nextContact: "2027-01-05", lastContact: TODAY, missed: 0 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-callback", metadata: { said: "다시 걸어 달라고 함" } }]);
    await w.undo(line, seen);
    expect(w.db.data.promises).toMatchObject([{ id: "p1", dueDate: null, state: "missed" }, { id: "p2", dueDate: null, state: "missed" }]);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, nextContact: "2027-01-05" }]);
  });

  it.each(["first_contact", "check_in", "interview"])("%s — 고객이 정한 날을 다음 연락일에도 적고, 이야기한 날로 남긴다", async (kind) => {
    const w = world();
    w.seedGuide();
    const line = w.add({ kind, over: { missedCount: 2, blocked: { reason: "ask_lead", memo: "" } } });
    await w.callback(line, DATE, "14:30");
    expect(w.db.data.marks).toMatchObject([AGAIN]);
    expect(w.db.data.guides).toMatchObject([{ nextContact: DATE, lastContact: TODAY, missed: 0, version: 5 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-callback", entityId: line, metadata: { kind, said: "다시 걸어 달라고 함" } }]);
  });

  it.each(["docs", "proof", "paid", "next_chance"])("%s — 줄이 그날까지 남으니 다음 연락일은 그대로 둔다", async (kind) => {
    const w = world();
    w.seedGuide({ nextContact: "2027-01-05" });
    await w.callback(w.add({ kind }), DATE, "14:30");
    expect(w.db.data.marks).toMatchObject([AGAIN]);
    expect(w.db.data.guides).toMatchObject([{ nextContact: "2027-01-05", lastContact: TODAY, missed: 0 }]);
  });

  it.each(["guide", "first_guide", "answer", "apply"])("정책이 있는 %s 은 단계 줄에 적고, 이야기한 것은 기록에 남긴다", async (kind) => {
    const w = world();
    w.seedGuide();
    await w.callback(w.add({ kind, over: { bucketKey: "b1" } }), DATE, "14:30");
    expect(w.calls).toEqual([{ by: "followUp", phase: "save", action: "callback", values: { date: DATE, time: "14:30", memo: "다시 걸어 달라고 함" } }]);
    expect(w.db.data.marks).toEqual([]);
    // 단계 저장이 같은 거래에서 고객 상태 줄을 고칠 수 있어 여기서는 쓰지 않는다.
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 4 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-callback", metadata: { said: "다시 걸어 달라고 함" } }]);
  });

  it("고객사를 모르는 약속은 표시만 남긴다", async () => {
    const w = world();
    await w.callback(w.add({ kind: "promise", customerKey: "", refId: "p1" }), DATE, undefined, BOSS);
    expect(w.db.data.marks).toMatchObject([{ ...AGAIN, nextAt: DATE }]);
    expect(w.db.data.guides).toEqual([]);
  });

  it("날짜가 없거나 접수 마감을 넘기면 받지 않는다", async () => {
    const w = world();
    expect(await failure(w.callback(w.add({ kind: "check_in" })))).toMatchObject({ status: 400, message: "다시 걸 날짜를 골라 주세요." });
    const closing = w.add({ kind: "docs", over: { applyEnd: "2026-12-29" } });
    expect(await failure(w.callback(closing, "2026-12-30"))).toMatchObject({ status: 400, message: "접수 마감 전 날짜로 골라 주세요." });
    const last = w.add({ kind: "proof", over: { applyEnd: TODAY } });
    expect(await failure(w.callback(last, "2026-12-24"))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(NO_CALLS)("고객에게 전화하지 않는 %s 은 받지 않는다", async (kind) => {
    const w = world();
    expect(await failure(w.callback(w.add({ kind }), DATE, undefined, BOSS))).toMatchObject({ status: 400 });
  });

  it("되돌리면 표시와 다음 연락일이 앞으로 돌아간다", async () => {
    const w = world();
    w.seedGuide({ nextContact: "2027-01-05" });
    const line = w.add({ kind: "check_in" });
    await w.callback(line, DATE);
    await w.undo(line, 0);
    expect(w.db.data.marks).toEqual([]);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, nextContact: "2027-01-05" }]);
  });
});

describe("막혔어요", () => {
  it("모든 종류가 전화할 일인지 아닌지 정해져 있다", () => {
    expect([...CALLS, ...NO_CALLS].sort()).toEqual(DUTY_KINDS.map((one) => one.kind).sort());
  });

  it.each(CALLS)("%s 은 까닭을 단 채 다음 근무일에 다시 나온다", async (kind) => {
    const w = world();
    const line = w.add({ kind, over: { missedCount: 1 } });
    await w.blocked(line, "no_docs", "세무서가 쉬는 날");
    expect(w.calls).toEqual([]);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-24", note: "세무서가 쉬는 날", blocked: "no_docs", missed: 1 }]);
    expect(w.db.data.audit).toMatchObject([{ action: "consulting-duty-blocked", entityId: line, metadata: { by: "u1", kind } }]);
  });

  it.each([...STAGED, "apply"])("정책이 있는 %s 은 단계 줄에 적는다", async (kind) => {
    const w = world();
    await w.blocked(w.add({ kind, over: { bucketKey: "b1" } }), "ask_lead");
    expect(w.calls).toEqual([{ by: "followUp", phase: "save", action: "blocked", values: { date: "2026-12-24", reason: "ask_lead", memo: "" } }]);
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(NO_CALLS)("%s 에는 쓰지 않는다", async (kind) => {
    const w = world();
    expect(await failure(w.blocked(w.add({ kind }), "ask_lead", "", BOSS))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });

  it("접수 마감까지 남은 근무일이 없어도 적는다", async () => {
    const w = world();
    await w.blocked(w.add({ kind: "basics", over: { applyEnd: TODAY } }), "no_docs");
    await w.blocked(w.add({ kind: "apply", target: "b1", over: { bucketKey: "b1", applyEnd: "2026-12-22" } }), "more_docs");
    expect(w.db.data.marks).toMatchObject([
      { until: "2026-12-24", blocked: "no_docs" },
      { until: "2026-12-24", blocked: "more_docs" },
    ]);
  });

  it("미루면 까닭과 메모가 남고, 안 받음이나 고객의 말을 적으면 지워진다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.blocked(line, "wrong_number", "없는 번호");
    w.add({ kind: "check_in", over: { blocked: { reason: "wrong_number", memo: "없는 번호" } } });
    await w.delay(line, "2026-12-28");
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-28", note: "없는 번호", blocked: "wrong_number" }]);
    await w.missed(line);
    expect(w.db.data.marks).toMatchObject([{ note: "전화를 안 받음", blocked: "" }]);
    await w.blocked(line, "wrong_number");
    await w.save(line, { memo: "통화함" });
    expect(w.db.data.marks).toMatchObject([{ state: "done", blocked: "" }]);
  });

  it("남의 담당 고객의 할 일 번호로는 적지 못한다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    expect(await failure(w.blocked(line, "ask_lead", "", OTHER))).toMatchObject({ status: 403 });
    expect(await failure(w.delay(line, "2026-12-29", OTHER, 0, "14:30"))).toMatchObject({ status: 403 });
    expect(w.lookups).toEqual([]);
    expect(w.db.data).toMatchObject({ marks: [], audit: [] });
  });

  it("되돌리면 막히기 전 표시로 돌아간다", async () => {
    const w = world();
    w.seedMark({ itemKey: joinKey("docs", "", 1), state: "later", until: "2026-12-23", nextAt: "2026-12-23 10:00", missed: 2 });
    const line = w.add({ kind: "docs" });
    await w.blocked(line, "no_docs");
    await w.undo(line, 1);
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-23", nextAt: "2026-12-23 10:00", missed: 2, blocked: "" }]);
  });
});

describe("들어온 돈과 청구한 돈", () => {
  it.each(["received", "invoice", "paid"])("%s 은 날짜와 함께 금액을 넘긴다", async (kind) => {
    const w = world();
    const id = w.add({ kind });
    await w.save(id, { date: TODAY, amount: "3000000" });
    expect(w.calls).toMatchObject([{ by: kind, values: { date: TODAY, amount: "3000000" } }]);
  });

  it("청구할 줄에서 「이미 입금됨」을 고르면 청구가 아니라 입금으로 적는다", async () => {
    const w = world();
    const id = w.add({ kind: "invoice" });
    const body = { id, version: w.version(id), action: "save" as const, values: { date: TODAY, amount: "3000000" } };
    await w.send({ ...body, outcome: "paid", label: "성공보수 300만 원 받음" }, MINE);
    expect(w.calls).toMatchObject([{ by: "paid", values: { date: TODAY, amount: "3000000" } }]);
    expect(w.db.data.audit[0]!.metadata).toMatchObject({ label: "성공보수 받음", outcome: "paid" });
  });

  it.each(["contract", "fill", "check_in", "docs", "set_date"])("%s 은 금액을 받지 않는다", async (kind) => {
    const w = world();
    const id = w.add({ kind });
    expect(await failure(w.save(id, { date: TODAY, amount: "3000000" }))).toMatchObject({ status: 400 });
    expect([w.calls, w.db.data.marks, w.db.data.audit]).toEqual([[], [], []]);
  });

  it("금액만 적고 날짜가 없으면 받지 않는다", async () => {
    const w = world();
    const id = w.add({ kind: "received" });
    expect(await failure(w.save(id, { amount: "3000000" }))).toMatchObject({ status: 400, message: "오늘이나 지난 날짜를 골라 주세요." });
    expect(w.calls).toEqual([]);
  });

  it.each(["received", "invoice", "paid"])("다른 담당은 %s 금액을 적지 못한다", async (kind) => {
    const w = world();
    const id = w.add({ kind });
    expect(await failure(w.save(id, { date: TODAY, amount: "3000000" }, OTHER))).toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    expect([w.calls, w.lookups, w.db.data.audit]).toEqual([[], [], []]);
  });
});

describe("고객과 정한 시각", () => {
  const WHEN = { date: "2026-12-29", time: "14:30" };

  it.each(["first_contact", "check_in", "promise"])("%s 은 다음에 연락할 날의 시각을 표시에 적는다", async (kind) => {
    const w = world();
    const line = w.add({ kind });
    await w.save(line, { memo: "통화함", ...WHEN });
    expect(w.db.data.marks).toMatchObject([{ note: "통화함", nextAt: "2026-12-29 14:30" }]);
    await w.save(line, { memo: "통화함", date: "2026-12-30" });
    expect(w.db.data.marks).toMatchObject([{ nextAt: "2026-12-30" }]);
    await w.save(line, { memo: "통화함" });
    expect(w.db.data.marks).toMatchObject([{ nextAt: "" }]);
  });

  it.each(["docs", "basics"])("%s 은 받기로 한 시각을 적는다", async (kind) => {
    const w = world();
    await w.save(w.add({ kind }), WHEN);
    expect(w.db.data.marks).toMatchObject([{ state: "later", until: "2026-12-29", nextAt: "2026-12-29 14:30" }]);
  });

  it("날짜 정하기는 약속에 시각을 적고, 날짜만 정하면 옛 시각을 비운다", async () => {
    const w = world();
    w.seedPromise();
    const line = w.add({ kind: "set_date", refIds: ["p1"] });
    await w.save(line, WHEN);
    expect(w.db.data.promises).toMatchObject([{ dueDate: "2026-12-29", dueTime: "14:30", precision: "day" }]);
    await w.save(line, { date: "2026-12-30" });
    expect(w.db.data.promises).toMatchObject([{ dueDate: "2026-12-30", dueTime: "" }]);
  });

  it("미룰 때도 적고, 정책이 있으면 단계 줄에 넘긴다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.delay(line, "2026-12-29", MINE, 0, "09:05");
    expect(w.db.data.marks).toMatchObject([{ until: "2026-12-29", nextAt: "2026-12-29 09:05" }]);
    const staged = w.add({ kind: "answer", over: { bucketKey: "b1" } });
    await w.delay(staged, "2026-12-29", MINE, w.version(staged), "09:05");
    expect(w.calls).toEqual([{ by: "followUp", phase: "save", action: "delay", values: { date: "2026-12-29", time: "09:05" } }]);
  });

  it.each([TODAY, "2026-12-22"])("오늘이나 지난 날(%s)의 시각은 받지 않는다", async (date) => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    expect(await failure(w.save(line, { memo: "통화함", date, time: "23:59" }))).toMatchObject({ status: 400 });
    expect(await failure(w.delay(line, date, MINE, 0, "23:59"))).toMatchObject({ status: 400 });
    expect(w.db.data.marks).toEqual([]);
  });

  it.each(["contract", "received", "invoice", "paid", "fill"])("%s 의 날짜는 지난 일이라 시각을 받지 않는다", async (kind) => {
    const w = world();
    expect(await failure(w.save(w.add({ kind }), { date: TODAY, time: "10:00" }))).toMatchObject({ status: 400 });
    expect(w.calls).toEqual([]);
  });

  it("날짜 칸이 없는 일은 시각도 받지 않는다", async () => {
    const w = world();
    expect(await failure(w.save(w.add({ kind: "guide" }), { memo: "안내함", ...WHEN }))).toMatchObject({ status: 400 });
  });
});

describe("저장한 것을 다시 읽으면", () => {
  /** 저장이 적은 표시를 그대로 읽어 줄을 만든다. */
  function reading() {
    const w = world();
    const facts = customerFacts({ contacts: { firstOn: "2026-10-01", lastOn: "2026-10-01" } });
    const storedMarks = async () => new Map([["c1", structuredClone(w.db.data.marks) as unknown as StoredMarkRow[]]]);
    const find = useLoader(w, facts, {
      storedMarks,
      readers: {
        ...(Object.fromEntries(FACT_PARTS.map((part) => [part, async () => new Map([["c1", facts[part]]])])) as unknown as FactReaders),
        marks: async () => new Map([["c1", (w.db.data.marks as unknown as StoredMarkRow[]).map(markFactOf)]]),
      },
    });
    const id = dutyId({ customerKey: "c1", kind: "check_in", target: "", attempt: 1 });
    const line = async () => (await find(id))!.line;
    const act = async (input: Pick<DutySaveInput, "action" | "values">) => {
      await w.send({ id, version: (await line()).version, ...input } as DutySaveInput, MINE);
      return line();
    };
    return { w, line, act };
  }

  it("시각 · 안 받은 날 수 · 막힘이 줄에 실린다", async () => {
    const { w, line, act } = reading();
    for (const key of ["time", "missedCount", "blocked"]) expect(await line()).not.toHaveProperty(key);
    expect(await act({ action: "missed", values: {} })).toMatchObject({ dueOn: "2026-12-24", missedCount: 1 });
    w.clock.now = new Date("2026-12-24T01:00:00.000Z");
    expect(await act({ action: "missed", values: {} })).toMatchObject({ dueOn: "2026-12-28", missedCount: 2 });
    const stopped = await act({ action: "blocked", values: { reason: "ask_lead", memo: "계약을 안 하겠다고 함" } });
    const blocked = { reason: "ask_lead", memo: "계약을 안 하겠다고 함" };
    expect(stopped).toMatchObject({ dueOn: "2026-12-28", missedCount: 2, blocked });
    expect(stopped).not.toHaveProperty("time");
    const moved = await act({ action: "delay", values: { date: "2026-12-30", time: "14:30" } });
    expect(moved).toMatchObject({ dueOn: "2026-12-30", time: "14:30", missedCount: 2, blocked });
  });
});

describe("날짜 정하기", () => {
  it("다음 주는 다음 월요일부터 금요일까지의 영업일이다", () => {
    expect(setDateOf("next_week", TODAY, isDayOff)).toEqual({ fromDate: "2026-12-28", dueDate: "2026-12-31", precision: "range" });
    expect(setDateOf("next_week", "2026-12-13", isDayOff).fromDate).toBe("2026-12-14");
    expect(setDateOf("next_week", "2026-12-14", isDayOff)).toEqual({ fromDate: "2026-12-21", dueDate: "2026-12-24", precision: "range" });
  });

  it("다음 달은 해를 넘겨 센다", () => {
    expect(setDateOf("next_month", TODAY, isDayOff)).toEqual({ fromDate: "2027-01-04", dueDate: "2027-01-29", precision: "range" });
    expect(setDateOf("next_month", "2026-01-31", isDayOff)).toEqual({ fromDate: "2026-02-02", dueDate: "2026-02-27", precision: "range" });
  });

  it("다음 주가 모두 쉬면 그 뒤 첫 영업일 하루다", () => {
    const holidays = (key: string) => isWeekend(key) || (key >= "2026-12-28" && key <= "2027-01-05");
    expect(setDateOf("next_week", TODAY, holidays)).toEqual({ fromDate: null, dueDate: "2027-01-06", precision: "day" });
  });

  it("때를 모르면 20영업일 뒤다", () => {
    expect(setDateOf("unknown", TODAY, isDayOff)).toEqual({ fromDate: null, dueDate: "2027-01-22", precision: "day" });
  });

  const setup = () => {
    const w = world();
    w.seedPromise();
    w.seedMark({ itemKey: joinKey("set_date", "", 1), version: 2 });
    return { w, line: w.add({ kind: "set_date", refIds: ["p1"] }) };
  };

  it("약속의 판 번호로 약속을 고친다", async () => {
    const { w, line } = setup();
    expect(w.version(line)).toBe(5);
    await w.save(line, { when: "next_week" });
    expect(w.db.data.promises).toEqual([
      {
        id: "p1",
        dueDate: "2026-12-31",
        dueTime: "",
        fromDate: "2026-12-28",
        precision: "range",
        how: "",
        state: "planned",
        stateWhy: "",
        missedAlertedOn: null,
        editedBy: "u1",
        editedAt: w.clock.now,
        version: 4,
      },
    ]);
    expect(w.db.wheres).toContainEqual(["promises", { id: "p1", version: 3 }]);
    expect(w.db.data.marks).toMatchObject([{ version: 2 }]);
  });

  it("직접 고른 날짜는 그 하루다", async () => {
    const { w, line } = setup();
    await w.save(line, { date: "2026-12-29" });
    expect(w.db.data.promises).toMatchObject([{ dueDate: "2026-12-29", fromDate: null, precision: "day" }]);
  });

  it.each([
    ["둘 다", { when: "next_week", date: "2026-12-29" }],
    ["둘 다 없음", {}],
    ["빈 글자", { when: "", date: "" }],
    ["모르는 말", { when: "someday" }],
  ])("%s 은 400", async (_name, values: DutyValues) => {
    const { w, line } = setup();
    expect(await failure(w.save(line, values))).toMatchObject({ status: 400, message: "고객이 말한 때를 고르거나 날짜를 적어 주세요." });
    expect(w.db.data.promises).toMatchObject([{ version: 3 }]);
  });

  it("직접 고른 날짜도 앞날의 영업일이어야 한다", async () => {
    const { w, line } = setup();
    expect(await failure(w.save(line, { date: TODAY }))).toMatchObject({ status: 400, message: GUIDE_BAD_DATE_MESSAGE });
  });

  it("읽은 뒤 약속이 바뀌었으면 409", async () => {
    const { w, line } = setup();
    w.hooks.afterLookup = () => Object.assign(w.db.data.promises[0]!, { version: 4 });
    expect(await failure(w.save(line, { when: "unknown" }))).toMatchObject({ status: 409 });
    expect(w.db.data.audit).toEqual([]);
  });

  it("약속을 읽고 고치는 사이에 남이 고쳐도 409", async () => {
    const { w, line } = setup();
    w.db.race.afterRead = (name) => {
      if (name === "promises") Object.assign(w.db.data.promises[0]!, { version: 4 });
    };
    expect(await failure(w.save(line, { when: "unknown" }))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data.audit).toEqual([]);
  });
});

describe("한 줄로 합친 약속의 날짜 정하기", () => {
  const setup = () => {
    const w = world();
    w.seedPromise();
    w.seedPromise({ id: "p2", version: 7, dueTime: "", how: "", fromDate: null });
    w.seedPromise({ id: "p9", version: 1 });
    return { w, line: w.add({ kind: "set_date", refIds: ["p1", "p2"] }) };
  };
  const datesOf = (w: ReturnType<typeof world>) => w.db.data.promises.map(({ id, dueDate, version }) => [id, dueDate, version]);

  it("한 번 저장하면 합친 약속 모두에 날짜와 시각이 들어가고, 다른 약속은 그대로다", async () => {
    const { w, line } = setup();
    await w.save(line, { date: "2026-12-29", time: "14:30" });
    expect(datesOf(w)).toEqual([["p1", "2026-12-29", 4], ["p2", "2026-12-29", 8], ["p9", null, 1]]);
    expect(w.db.data.promises.slice(0, 2)).toMatchObject(Array(2).fill({ dueTime: "14:30", state: "planned", precision: "day" }));
    expect(w.db.data.audit).toHaveLength(1);
    expect(w.db.data.audit).toMatchObject([{ metadata: { before: { promises: [{ id: "p1" }, { id: "p2" }] }, after: { promises: [4, 8] } } }]);
  });

  it("한 번 되돌리면 모두 앞 값으로 돌아온다", async () => {
    const { w, line } = setup();
    const before = structuredClone(w.db.data.promises);
    const seen = w.version(line);
    await w.save(line, { when: "next_month" });
    await w.undo(line, seen);
    expect(w.db.data.promises).toEqual([{ ...before[0], version: 5 }, { ...before[1], version: 9 }, before[2]]);
  });

  it.each([0, 1])("읽고 고치는 사이에 %s번째 약속만 바뀌어도 아무것도 저장하지 않는다", async (index) => {
    const { w, line } = setup();
    const { version } = w.db.data.promises[index]!;
    w.db.race.afterRead = (name) => {
      if (name === "promises") w.db.data.promises[index]!.version = (version as number) + 1;
    };
    expect(await failure(w.save(line, { date: "2026-12-29" }))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data.promises.map((row) => row.dueDate)).toEqual([null, null, null]);
    expect(w.db.data.audit).toEqual([]);
  });

  it.each([0, 1])("화면을 연 뒤 %s번째 약속만 바뀌었어도 409 이고 아무것도 저장하지 않는다", async (index) => {
    const { w, line } = setup();
    const seen = w.version(line);
    const row = w.db.data.promises[index]!;
    row.version = (row.version as number) + 1;
    const saved = structuredClone(w.db.data);
    expect(await failure(w.save(line, { date: "2026-12-29" }, MINE, seen))).toMatchObject({ status: 409 });
    expect(w.db.data).toEqual(saved);
  });

  it("합친 약속 하나가 사라졌으면 나머지에도 적지 않는다", async () => {
    const { w, line } = setup();
    const seen = w.version(line);
    const { lineOf } = w.deps;
    w.deps.lineOf = async (id, tx) => {
      const found = await lineOf(id, tx);
      return found && { ...found, facts: customerFacts({ promises: [promise({ id: "p1", version: 3 })] }) };
    };
    expect(await failure(w.save(line, { date: "2026-12-29" }, MINE, seen))).toMatchObject({ status: 409 });
    expect(w.db.data.promises.map((row) => row.dueDate)).toEqual([null, null, null]);
  });

  it.each([0, 1])("저장한 뒤 %s번째 약속만 누가 바꿨으면 되돌리기는 409 이고 하나도 되돌리지 않는다", async (index) => {
    const { w, line } = setup();
    const seen = w.version(line);
    await w.save(line, { date: "2026-12-29" });
    const row = w.db.data.promises[index]!;
    row.version = (row.version as number) + 1;
    const saved = structuredClone(w.db.data);
    expect(await failure(w.undo(line, seen))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data).toEqual(saved);
  });

  it("미루기와 안 받음은 줄에 한 번만 적고 약속은 건드리지 않는다", async () => {
    const { w, line } = setup();
    await w.missed(line);
    expect(w.db.data.marks).toMatchObject([{ itemKey: "set_date||1", missed: 1 }]);
    await w.delay(line, "2026-12-29");
    expect(w.db.data.marks).toMatchObject([{ itemKey: "set_date||1", state: "later", until: "2026-12-29" }]);
    expect(datesOf(w)).toEqual([["p1", null, 3], ["p2", null, 7], ["p9", null, 1]]);
  });

  it("합치기 전에 저장한 기록도 되돌린다", async () => {
    const { w, line } = setup();
    const seen = w.version(line);
    const before = structuredClone(w.db.data.promises);
    await w.save(line, { date: "2026-12-29" });
    const meta = w.db.data.audit[0]!.metadata as { before: Row; after: Row };
    // 배포 전 서버가 적은 모양 — 약속 하나가 배열이 아니라 그대로 들어 있다.
    const [first] = meta.before.promises as unknown[];
    Object.assign(meta, { before: { promise: first }, after: { promise: 4 } });
    await w.undo(line, seen);
    expect(w.db.data.promises[0]).toEqual({ ...before[0], version: 5 });
  });

  it("진짜로 읽은 줄도 한 번에 저장되고, 그사이 새 약속이 생기면 409 다", async () => {
    const { w } = setup();
    const facts = customerFacts({
      promises: [
        promise({ id: "p1", state: "no_date", dueOn: null, version: 3 }),
        promise({ id: "p2", state: "no_date", dueOn: null, version: 7 }),
      ],
    });
    const find = useLoader(w, facts);
    const id = dutyId({ customerKey: "c1", kind: "set_date", target: "", attempt: 1 });
    const { version } = (await find(id))!.line;
    facts.promises = [...facts.promises!, promise({ id: "p9", state: "no_date", dueOn: null, version: 1 })];
    expect(await failure(w.save(id, { date: "2026-12-29" }, MINE, version))).toMatchObject({ status: 409 });
    expect(datesOf(w)).toEqual([["p1", null, 3], ["p2", null, 7], ["p9", null, 1]]);
    await w.save(id, { date: "2026-12-29" }, MINE, (await find(id))!.line.version);
    expect(datesOf(w)).toEqual([["p1", "2026-12-29", 4], ["p2", "2026-12-29", 8], ["p9", "2026-12-29", 2]]);
  });
});

describe("감사 기록", () => {
  it("누가 · 무엇을 · 앞뒤를 남기고 새로 적은 글은 said 에만 넣는다", async () => {
    const w = world();
    const line = w.add({ kind: "first_contact" });
    await w.save(line, { memo: "비밀 통화 내용", date: "2026-12-28" }, { ...MINE, agent: "도우미" });
    const [record] = w.db.data.audit;
    expect(record).toMatchObject({
      userId: null,
      action: "consulting-duty-save",
      entity: "ConsultingDuty",
      entityId: line,
      createdAt: w.clock.now,
      metadata: {
        by: "u1",
        byName: "이름-u1",
        agent: "도우미",
        customerKey: "c1",
        ownerName: "",
        kind: "first_contact",
        said: "비밀 통화 내용",
        version: 0,
        before: { mark: { customerKey: "c1", itemKey: joinKey("first_contact", "", 1), row: null } },
        after: { mark: 1, guide: 2 },
      },
    });
    const others = Object.entries(record!.metadata as Record<string, unknown>).filter(([key]) => key !== "said");
    expect(JSON.stringify(others)).not.toContain("비밀 통화 내용");
    expect(w.db.data.marks).toMatchObject([{ byAgent: "도우미" }]);
  });

  const contactLines = (w: ReturnType<typeof world>, customer: { customerKey: string; aliases: string[]; companyName: string }) =>
    readContactLines(
      { auditLog: { findMany: async () => w.db.data.audit as unknown as Awaited<ReturnType<ContactLineDb["auditLog"]["findMany"]>> } },
      { customer, seesMemo: true },
    );

  it("저장한 연락과 안 받은 것은 「지난 통화」에 보이고, 되돌리면 사라진다", async () => {
    const w = world();
    const line = w.add({ kind: "first_contact", customerKey: "p:01012345678", companyName: "(주)가나 상사" });
    const customer = { customerKey: "p:01012345678", aliases: [], companyName: "(주)가나 상사" };
    await w.save(line, { memo: "서류는 다음 주에" });
    const seen = w.version(line);
    await w.missed(line);
    expect(await contactLines(w, customer)).toEqual([
      { on: TODAY, result: "안 받음", line: "" },
      { on: TODAY, result: "통화함", line: "서류는 다음 주에" },
    ]);
    await w.undo(line, seen);
    expect(await contactLines(w, customer)).toEqual([{ on: TODAY, result: "통화함", line: "서류는 다음 주에" }]);
    expect(w.db.data.audit.at(-1)!.metadata).toMatchObject({ ownerName: "가나상사" });
  });

  it("ERP 계정이면 그 번호를 남긴다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line, {}, BOSS);
    expect(w.db.data.audit).toMatchObject([{ userId: "erp-boss" }]);
  });

  it("저장 도중 실패하면 표시도 감사 기록도 남지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    w.db.flags.failAudit = true;
    await failure(w.save(line, { date: "2026-12-28" }));
    expect([w.db.data.marks, w.db.data.guides, w.db.data.audit]).toEqual([[], [], []]);
  });

  it("넘겨받은 저장 함수가 던지면 감사 기록이 남지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    w.deps.handlers.owner = {
      save: async () => {
        throw new Error("실패");
      },
    };
    await failure(w.save(line, { owner: "박담당" }, BOSS));
    expect(w.db.data.audit).toEqual([]);
  });
});

describe("되돌리기", () => {
  it("새로 만든 표시는 지운다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line);
    await w.undo(line, 0);
    expect(w.db.data.marks).toEqual([]);
    const updatedAt = w.db.data.audit[0]!.createdAt;
    expect(w.db.wheres).toContainEqual(["marks", { customerKey: "c1", itemKey: joinKey("check_in", "", 1), version: 1, updatedAt }]);
    expect(w.db.data.audit).toMatchObject([{}, { action: "consulting-duty-undo", metadata: { undoes: "a1", by: "u1", version: 0 } }]);
  });

  it("고친 표시는 앞 값과 앞 시각으로 되돌리고 판 번호는 하나 더 올린다", async () => {
    const w = world();
    const extras = { nextAt: "2026-12-30 14:30", missed: 3, blocked: "no_docs" };
    w.seedMark({ itemKey: joinKey("check_in", "", 1), state: "later", until: "2026-12-30", note: "앞 메모", byAgent: "옛 도우미", ...extras });
    const line = w.add({ kind: "check_in" });
    await w.save(line, { memo: "새 메모" });
    expect(w.db.data.marks).toMatchObject([{ note: "새 메모", nextAt: "", missed: 0, blocked: "" }]);
    await w.undo(line, 1);
    expect(w.db.data.marks).toEqual([
      {
        customerKey: "c1",
        itemKey: joinKey("check_in", "", 1),
        state: "later",
        note: "앞 메모",
        until: "2026-12-30",
        byUserId: "u9",
        byName: "옛 사람",
        byAgent: "옛 도우미",
        version: 3,
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        ...extras,
      },
    ]);
  });

  it("새 칸이 생기기 전에 남긴 저장도 되돌린다", async () => {
    const w = world();
    w.seedMark({ itemKey: joinKey("check_in", "", 1), state: "later", until: "2026-12-30", note: "앞 메모" });
    const line = w.add({ kind: "check_in" });
    await w.save(line, { memo: "새 메모", date: "2026-12-29", time: "14:30" });
    const { before } = w.db.data.audit[0]!.metadata as { before: { mark: { row: Row } } };
    for (const column of ["nextAt", "missed", "blocked"]) delete before.mark.row[column];
    await w.undo(line, 1);
    expect(w.db.data.marks).toMatchObject([{ note: "앞 메모", nextAt: "", missed: 0, blocked: "" }]);
  });

  it("다음 연락일을 앞 값으로 되돌린다", async () => {
    const w = world();
    w.seedGuide();
    const line = w.add({ kind: "check_in" });
    await w.save(line, { date: "2026-12-29" });
    await w.undo(line, 0);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 6 }]);
    expect(w.db.data.marks).toEqual([]);
  });

  it("통화에서 읽은 약속을 저장된 다음 연락일로 되살리지 않는다", async () => {
    const w = world();
    w.seedGuide();
    w.hooks.callPromise = "2026-12-23";
    const line = w.add({ kind: "check_in" });
    await w.save(line, { date: "2026-12-29" });
    expect(w.db.data.audit).toMatchObject([{ metadata: { before: { guide: { state: STATE } } } }]);
    await w.undo(line, 0);
    expect(w.db.data.guides).toMatchObject([{ ...STATE, version: 6 }]);
  });

  it("약속을 앞 값으로 되돌린다", async () => {
    const w = world();
    w.seedPromise({ editedAt: new Date("2026-12-02T00:00:00.000Z"), editedBy: "옛 사람" });
    const before = structuredClone(w.db.data.promises[0]!);
    const line = w.add({ kind: "set_date", refIds: ["p1"] });
    await w.save(line, { when: "next_month" });
    await w.undo(line, 3);
    expect(w.db.data.promises).toEqual([{ ...before, version: 5 }]);
  });

  it.each([
    ["표시", "marks"],
    ["다음 연락 상태", "guides"],
    ["약속", "promises"],
  ] as const)("그 뒤에 누가 %s를 바꿨으면 409 이고 아무것도 되돌리지 않는다", async (_name, table) => {
    const w = world();
    w.seedGuide();
    w.seedPromise();
    const line =
      table === "promises" ? w.add({ kind: "set_date", refIds: ["p1"] }) : w.add({ kind: "check_in" });
    const seen = w.version(line);
    await w.save(line, table === "promises" ? { when: "unknown" } : { date: "2026-12-29" });
    const row = w.db.data[table][0]!;
    row.version = (row.version as number) + 1;
    const saved = structuredClone(w.db.data);
    expect(await failure(w.undo(line, seen))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.db.data).toEqual(saved);
  });

  it("두 번째 되돌리기 · 남의 저장 · 다른 판 번호는 409", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line);
    expect(await failure(w.undo(line, 0, person("u3")))).toMatchObject({ status: 409, message: "되돌릴 기록이 없습니다." });
    expect(await failure(w.undo(line, 1))).toMatchObject({ status: 409, message: "되돌릴 기록이 없습니다." });
    await w.undo(line, 0);
    expect(await failure(w.undo(line, 0))).toMatchObject({ status: 409, message: "이미 되돌린 저장입니다." });
  });

  it("되돌린 저장은 건너뛰고 그 앞의 살아 있는 저장을 되돌린다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    await w.save(line, { owner: "첫째" }, BOSS);
    await w.save(line, { owner: "둘째" }, BOSS);
    await w.undo(line, 0, BOSS);
    await w.undo(line, 0, BOSS);
    expect(w.calls.filter((call) => call.phase === "undo")).toMatchObject([{ entry: { id: "a2" } }, { entry: { id: "a1" } }]);
    expect(await failure(w.undo(line, 0, BOSS))).toMatchObject({ status: 409, message: "이미 되돌린 저장입니다." });
  });

  it("되돌리기도 저장처럼 고객사 줄부터 잠근다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = w.db.transaction(async (tx) => {
      await tx.policyGuideCompany.createMany({ data: [{ customerKey: "c1", ownerName: "", version: 1, updatedBy: "" }], skipDuplicates: true });
      await held;
    });
    let undone = false;
    const undoing = w.undo(line, 0).then(() => (undone = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(undone).toBe(false);
    release();
    await Promise.all([other, undoing]);
    expect(undone).toBe(true);
    expect(w.db.data.marks).toEqual([]);
  });

  it("다른 할 일의 기록은 되돌리지 않는다", async () => {
    const w = world();
    const saved = w.add({ kind: "check_in" });
    const untouched = w.add({ kind: "deal" });
    await w.save(saved);
    expect(await failure(w.undo(untouched, 0))).toMatchObject({ status: 409 });
  });

  it("오늘(KST 0시부터) 것만 되돌린다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    // 저장 · 되돌리기 때마다 시계가 1분 흐른다.
    w.clock.now = new Date("2026-12-22T14:58:00.000Z");
    await w.save(line);
    w.clock.now = new Date("2026-12-22T15:30:00.000Z");
    expect(await failure(w.undo(line, 0))).toMatchObject({ status: 409 });
    const next = w.add({ kind: "deal" });
    w.clock.now = new Date("2026-12-22T14:59:00.000Z");
    await w.delay(next);
    await w.undo(next, 0);
    expect(w.db.data.marks).toHaveLength(1);
  });

  it("두 번 저장한 뒤 되돌리면 마지막 것만 되돌린다", async () => {
    const w = world();
    const line = w.add({ kind: "check_in" });
    await w.save(line, { memo: "첫 저장" });
    await w.delay(line, "2026-12-29");
    await w.undo(line, 1);
    expect(w.db.data.marks).toMatchObject([{ state: "done", note: "첫 저장", until: null, version: 3 }]);
  });

  it("같은 판 번호로 두 번 저장했으면 새 것을 되돌린다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    await w.save(line, { owner: "첫째" }, BOSS);
    await w.save(line, { owner: "둘째" }, BOSS);
    await w.undo(line, 0, BOSS);
    expect(w.calls.at(-1)).toMatchObject({ phase: "undo", before: { was: "owner" }, entry: { id: "a2", dutyId: line, customerKey: "c1", kind: "owner", action: "save", version: 0 } });
  });

  it("내 뒤에 다른 사람이 저장했으면 되돌리지 않는다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    await w.save(line, { owner: "첫째" }, BOSS);
    await w.save(line, { owner: "둘째" }, person("u9", "ADMIN"));
    expect(await failure(w.undo(line, 0, BOSS))).toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(w.calls.filter((call) => call.phase === "undo")).toEqual([]);
    // 뒷사람이 되돌리면 앞사람 것이 다시 마지막 저장이다.
    await w.undo(line, 0, person("u9", "ADMIN"));
    await w.undo(line, 0, BOSS);
    expect(w.calls.filter((call) => call.phase === "undo")).toHaveLength(2);
  });

  it("되돌릴 수 없는 저장 함수는 작업판으로 보낸다", async () => {
    const w = world();
    const line = w.add({ kind: "guide", over: { bucketKey: "b1" } });
    await w.delay(line, "2026-12-28");
    expect(await failure(w.undo(line, 0))).toMatchObject({ status: 409, message: "정책 작업판에서 되돌려 주세요." });
    expect(w.db.data.audit).toHaveLength(1);
  });

  it("관리자 일의 저장은 관리자만 되돌린다", async () => {
    const w = world();
    const line = w.add({ kind: "owner" });
    await w.save(line, { owner: "박담당" }, { ...BOSS, id: "u1" });
    expect(await failure(w.undo(line, 0))).toMatchObject({ status: 403 });
    expect(w.calls).toHaveLength(1);
  });

  it("DutyAudit 은 Prisma InputJsonObject 모양에 그대로 대입된다", () => {
    type InputJsonValue = string | number | boolean | InputJsonObject | readonly (InputJsonValue | null)[];
    type InputJsonObject = { readonly [Key in string]?: InputJsonValue | null };
    const sample: DutyAudit = {
      by: "u1",
      byName: "김담당",
      customerKey: "c1",
      ownerName: "",
      kind: "promise",
      version: 1,
      talked: { customerKey: "c1", how: "phone", text: "안부 통화를 마쳤습니다.", promise: null },
    };
    const asJson: InputJsonObject = sample;
    expect(asJson.kind).toBe("promise");
  });
});
