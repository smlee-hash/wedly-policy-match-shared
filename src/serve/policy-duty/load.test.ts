import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_GUIDE_STATE } from "../policy-deadline/guide-day";
import { loadGuideCompanies } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource, GuideStateRow } from "../policy-deadline/guide-types";
import type { ReadSource } from "../policy-deadline/types";
import { CLOCK, customerFacts, isDayOff, journey, material, outcome, promise, TODAY } from "./every-state.fixture";
import { EXTRA_PARTS, FACT_PARTS, type CallFact, type CustomerFacts, type FactPart, type PromiseFact } from "./facts";
import { DUTY_KINDS } from "./kinds";
import { dutyLoader, type DutyLoadDeps } from "./load";
import type { FactReaders, LoadContext } from "./load-context";
import type { SignalRecord, StoredMarkRow } from "./read-contact";
import { buildDuties } from "./rules";
import type * as Rules from "./rules";
import type { DutyLine } from "./types";

// 규칙에 무엇을 넘겼는지 본다 — 규칙 자체는 그대로 돈다.
vi.mock("./rules", async (original) => {
  const rules = await original<typeof Rules>();
  return { buildDuties: vi.fn(rules.buildDuties) };
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── 시험 자료 ──────────────────────────────────────────────────

const row = (over: Partial<GuideCompanyRow> = {}): GuideCompanyRow => ({
  customerKey: "c1",
  aliases: [],
  companyName: "가나상사",
  owner: "김담당",
  region: "서울",
  industry: "제조",
  ownerHasAccount: true,
  ...over,
});

const signal = (over: Partial<SignalRecord> = {}): SignalRecord => ({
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

const storedMark = (over: Partial<StoredMarkRow> = {}): StoredMarkRow => ({
  customerKey: "c1",
  itemKey: "",
  state: "done",
  note: "적음",
  until: null,
  byUserId: "u1",
  byName: "김담당",
  byAgent: "",
  version: 1,
  updatedAt: new Date("2026-12-21T01:00:00.000Z"),
  nextAt: "",
  missed: 0,
  blocked: "",
  ...over,
});

/** 주인 모르는 통화를 저장한 감사 기록. */
const looseSave = (line: { id: string; markKey: string }, over: { id?: string; action?: string; by?: string; version?: number; after?: number; undoes?: string; hour?: string } = {}) => {
  const { id = "a1", action = "consulting-duty-save", by = "u1", version = 7, after = 1, undoes, hour = "01" } = over;
  const mark = { customerKey: "", itemKey: line.markKey, row: null };
  return {
    id,
    action,
    entityId: line.id,
    createdAt: new Date(`2026-12-23T${hour}:00:00.000Z`),
    metadata: { by, byName: "김담당", customerKey: "", ownerName: "", kind: "call_note", version, before: { mark }, after: { mark: after }, ...(undoes && { undoes }) },
  };
};

/** 묶음이 저마다 줄을 내는 고객. */
const FILLED = customerFacts({
  policyDocs: [{ bucketKey: "b1", left: 1, docs: [{ name: "납세증명서", got: false }] }],
  promises: [promise()],
  callDocs: [{ key: "docs:tiro:s1:0000", name: "납세증명서", calledOn: "2026-12-10", got: false }],
  materials: { state: "ready", rows: [material()], judgedOn: "2026-12-01" },
  journeys: [journey({ guideDue: { on: "2026-12-24", at: null } })],
  outcomes: [outcome({ stage: "received", receivedOn: "2026-12-01", needsClaim: true })],
  claims: [{ id: "cl1", name: "성장 자금", claimedOn: "2026-12-01", since: "2026-12-01", dueOn: "2026-12-15", paidOn: null, version: 1 }],
  proofs: [{ key: "proof:1", name: "승인서", readOn: "2026-12-01", redo: true, version: 1 }],
  contract: { hasBasis: false },
  plans: [{ id: "pl1", name: "컨설팅 계획", madeOn: "2026-12-01", version: 1 }],
  calls: [{ key: "tiro:s9", on: "2026-12-10", trouble: "no_text" }],
});

function sourceOf(rows: GuideCompanyRow[]): GuideSource {
  return {
    companies: vi.fn(async ({ customerKeys }) => rows.filter((r) => !customerKeys || customerKeys.includes(r.customerKey))),
    states: async (list) => list.map(({ customerKey }) => ({ customerKey, state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] })),
    stages: async () => [],
    days: async () => [],
    lastRounds: async () => [],
    read: { progress: async () => [], buckets: async () => [], matchKeys: async () => [] } as unknown as ReadSource,
  };
}

function readersOf(facts: CustomerFacts = FILLED, over: Partial<FactReaders> = {}): FactReaders {
  const readers = Object.fromEntries(
    FACT_PARTS.map((part) => [part, async (ctx: LoadContext) => new Map(ctx.companies.map((c) => [c.key, facts[part]]))]),
  ) as unknown as FactReaders;
  return { ...readers, ...over };
}

const broken = (part: FactPart, facts: CustomerFacts = FILLED): FactReaders =>
  readersOf(facts, { [part]: async () => Promise.reject(new TypeError("통화 원문이 섞인 오류")) });

function depsOf(over: Partial<DutyLoadDeps> = {}, rows: GuideCompanyRow[] = [row()]): DutyLoadDeps {
  return {
    source: sourceOf(rows),
    signals: async (keys) => [signal()].filter((s) => keys.includes(s.customerKey)),
    readers: readersOf(),
    externalNames: async () => new Set<string>(),
    looseMarks: async () => [],
    storedMarks: async () => new Map(),
    dutySaves: async () => [],
    isDayOff,
    now: () => CLOCK.now,
    ...over,
  };
}

async function read(deps: DutyLoadDeps, rows: GuideCompanyRow[] = [row()]) {
  return dutyLoader(deps).read({ companies: rows, loaded: await loadGuideCompanies(rows, deps.source) });
}

/** 마지막으로 규칙에 넘긴 고객. */
const passed = () => vi.mocked(buildDuties).mock.calls.at(-1)![0].customers.map((facts) => facts.customer);

// ── 읽기 ──────────────────────────────────────────────────────

describe("read — 못 읽은 것", () => {
  it.each(["signals", "externalNames"] as const)("%s 를 못 읽으면 통째로 던지고 묶음은 읽지 않는다", async (name) => {
    const contacts = vi.fn(readersOf().contacts);
    const deps = depsOf({
      readers: readersOf(FILLED, { contacts }),
      [name]: async () => Promise.reject(new Error("끊김")),
    });
    await expect(read(deps)).rejects.toThrow("끊김");
    expect(contacts).not.toHaveBeenCalled();
  });

  it.each(FACT_PARTS)("%s 를 못 읽으면 그 묶음만 failed 이고 다른 줄은 그대로다", async (part) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const whole = await read(depsOf());
    const result = await read(depsOf({ readers: broken(part) }));

    expect(whole.failed).toEqual([]);
    expect(whole.duties.length).toBeGreaterThan(8);
    expect(result.failed).toEqual([{ customerKey: "c1", companyName: "가나상사", part }]);
    const others = whole.duties.filter((line) => {
      const { needs, uses = [] } = DUTY_KINDS.find((kind) => kind.kind === line.kind)!;
      return !needs.includes(part) && !uses.includes(part);
    });
    expect(others.length).toBeGreaterThan(0);
    // 밀린 일의 하루 몫 · 끊긴 고객 대표 줄 · 오늘 목록의 차례는 다른 줄에 따라 달라지므로 그 칸은 빼고 본다.
    const shared = { dueOn: "", dueAt: null, movedFrom: null, backlog: undefined, silent: undefined, card: undefined, section: undefined, pill: undefined, under: undefined, first: undefined, brief: undefined, follows: undefined };
    const steady = (line: DutyLine) => ({ ...line, ...shared });
    for (const line of others) expect(result.duties.map(steady)).toContainEqual(steady(line));
    expect(log.mock.calls).toEqual([[`[policy-duty] ${part} 읽기 실패`, "TypeError"]]);
  });

  it("선택 묶음은 꽂은 것만 읽는다 — 안 꽂으면 undefined, 못 읽으면 null 이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const facts = () => vi.mocked(buildDuties).mock.calls.at(-1)![0].customers[0]!;
    const bare = await read(depsOf());
    expect(EXTRA_PARTS.map((part) => facts()[part])).toEqual([undefined, undefined, undefined, undefined]);
    expect(bare.failed).toEqual([]);

    const interview = { filled: 3, total: 9, asks: [], doneOn: null, version: 1 };
    const assignedAt = new Date("2026-12-22T01:00:00.000Z");
    await read(
      depsOf({
        readers: readersOf(FILLED, {
          interview: async () => new Map([["c1", interview]]),
          terms: async () => Promise.reject(new Error("끊김")),
          assigned: async () => new Map([["c1", { at: assignedAt }]]),
        }),
      }),
    );
    expect(EXTRA_PARTS.map((part) => facts()[part])).toEqual([interview, undefined, null, undefined]);
    expect(facts().customer.assignedAt).toEqual(assignedAt);
    // assigned 의 null 은 기록 없음이며 실패로 알리지 않는다.
    const noAssigned = await read(depsOf({ readers: readersOf(FILLED, { assigned: async () => new Map([["c1", null]]) }) }));
    expect(noAssigned.failed).toEqual([]);
    expect(facts().customer.assignedAt).toBeNull();
  });

  it("계약금 입금과 해피콜은 꽂은 앱에서만 읽고, 못 읽으면 모른다고 한다", async () => {
    const customer = () => vi.mocked(buildDuties).mock.calls.at(-1)![0].customers[0]!.customer;
    const withIntake = (intake: NonNullable<FactReaders["intake"]>) => read(depsOf({ readers: readersOf(FILLED, { intake }) }));
    await read(depsOf());
    expect("intake" in customer()).toBe(false);
    await withIntake(async () => new Map([["c1", { paid: true, happycall: false }]]));
    expect(customer().intake).toEqual({ paid: true, happycall: false });
    // 읽었는데 그 고객의 기록이 없으면 입금 전이다.
    await withIntake(async () => new Map());
    expect(customer().intake).toEqual({ paid: false, happycall: false });
    await withIntake(async () => Promise.reject(new Error("끊김")));
    expect(customer().intake).toBeNull();
  });

  it("답에서 빠진 고객은 그 고객의 그 묶음만 못 읽음이다", async () => {
    const rows = [row(), row({ customerKey: "c2", companyName: "다라상사" })];
    const result = await read(depsOf({ readers: readersOf(FILLED, { promises: async () => new Map([["c1", []]]) }) }, rows), rows);
    expect(result.failed).toEqual([{ customerKey: "c2", companyName: "다라상사", part: "promises" }]);
  });

  it("companies 와 loaded 가 짝이 안 맞으면 던진다", async () => {
    const two = [row(), row({ customerKey: "c2", companyName: "다라상사" })];
    const deps = depsOf({}, two);
    const loaded = await loadGuideCompanies(two, deps.source);
    await expect(dutyLoader(deps).read({ companies: two, loaded: loaded.slice(0, 1) })).rejects.toThrow("고객 목록");
    await expect(dutyLoader(deps).read({ companies: two.slice(0, 1), loaded })).rejects.toThrow("고객 목록");
    await expect(dutyLoader(deps).read({ companies: [row(), row({ customerKey: "c3" })], loaded })).rejects.toThrow("고객 목록");
  });

  it("companies 와 loaded 는 순서가 달라도 열쇠로 짝짓는다", async () => {
    const two = [row(), row({ customerKey: "c2", companyName: "다라상사" })];
    const seen = vi.fn(readersOf().contacts);
    const deps = depsOf({ readers: readersOf(FILLED, { contacts: seen }) }, two);
    const loaded = await loadGuideCompanies(two, deps.source);
    await dutyLoader(deps).read({ companies: two, loaded: [...loaded].reverse() });
    expect(seen.mock.calls[0]![0].companies.map((c) => [c.key, c.loaded.company.key])).toEqual([
      ["c1", "c1"],
      ["c2", "c2"],
    ]);
  });
});

describe("read — 고객", () => {
  it("규칙이 본 마지막 연락 날을 고객마다 함께 넘기고, 모르는 고객은 넣지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rows = [row(), row({ customerKey: "c2", companyName: "다라상사" })];
    const seen = async () =>
      new Map([
        ["c1", { firstOn: "2026-11-02", lastOn: "2026-12-01" }],
        ["c2", { firstOn: null, lastOn: null }],
      ]);
    expect((await read(depsOf({ readers: readersOf(FILLED, { contacts: seen }) }, rows), rows)).lastContacts).toEqual({ c1: "2026-12-01" });
    expect((await read(depsOf({ readers: broken("contacts") }))).lastContacts).toEqual({});
  });

  const readOne = async (company: Partial<GuideCompanyRow>, signals: SignalRecord[], external: string[] = []) => {
    const rows = [row(company)];
    const result = await read(
      depsOf({ signals: async () => signals, externalNames: async () => new Set(external) }, rows),
      rows,
    );
    return { result, customer: passed()[0]! };
  };

  it("신호 줄과 업체 줄에서 고객을 만든다", async () => {
    expect((await readOne({}, [signal()])).customer).toEqual({
      key: "c1",
      name: "가나상사",
      version: 0,
      ownerName: "김담당",
      ownerHasAccount: true,
      needsBizCert: false,
      external: null,
      finished: false,
      finishedOn: null,
      startedOn: "2026-11-01",
      contractOn: "2026-11-01",
      assignedAt: null,
    });
  });

  const versionWith = async (state: Omit<GuideStateRow, "customerKey">) => {
    const rows = [row()];
    const source: GuideSource = {
      ...sourceOf(rows),
      states: async (list) => list.map(({ customerKey }) => ({ customerKey, ...state })),
    };
    await read(depsOf({ source }, rows), rows);
    return passed()[0]!.version;
  };

  it("연락 상태 줄의 판 번호를 싣는다", async () => {
    expect(await versionWith({ state: EMPTY_GUIDE_STATE, version: 5, staleKeys: [] })).toBe(5);
  });

  const talked = { ...EMPTY_GUIDE_STATE, nextContact: "2026-12-24" };

  it.each([
    ["값이 없는 판 1", { state: EMPTY_GUIDE_STATE, version: 1, staleKeys: [] }, 0],
    ["통화 약속만 합쳐진 판 1", { state: talked, stored: EMPTY_GUIDE_STATE, version: 1, staleKeys: [] }, 0],
    ["옛 열쇠 줄의 값만 있는 판 1", { state: talked, version: 1, staleKeys: [{ customerKey: "old", ownerName: "" }] }, 0],
    ["값이 있는 판 1", { state: talked, version: 1, staleKeys: [] }, 1],
    ["값은 없지만 여러 번 고친 줄", { state: EMPTY_GUIDE_STATE, version: 2, staleKeys: [] }, 2],
  ])("저장이 잠그며 만든 빈 줄은 줄이 없던 것과 같은 판이다 — %s", async (_name, state, expected) => {
    expect(await versionWith(state)).toBe(expected);
  });

  it.each([
    [{ startDate: "2026-11-02", contractDate: "2026-11-01", collectSince: "2026-10-01" }, "2026-11-02"],
    [{ startDate: null, contractDate: "2026-11-01", collectSince: "2026-10-01" }, "2026-11-01"],
    [{ startDate: null, contractDate: null, collectSince: "2026-10-01" }, "2026-10-01"],
    [{ startDate: null, contractDate: null, collectSince: null }, null],
  ])("시작일은 시작한 날 · 계약일 · 처음 잡힌 날 차례다 (%o)", async (dates, expected) => {
    expect((await readOne({}, [signal(dates)])).customer.startedOn).toBe(expected);
  });

  it("계약한 날은 시작한 날과 섞지 않는다", async () => {
    const only = { contractDate: null, startDate: "2026-11-02", collectSince: "2026-10-01" };
    expect((await readOne({}, [signal(only)])).customer).toMatchObject({ startedOn: "2026-11-02", contractOn: null });
    const both = { contractDate: "2026-10-30", startDate: "2026-11-02" };
    expect((await readOne({}, [signal(both)])).customer).toMatchObject({ startedOn: "2026-11-02", contractOn: "2026-10-30" });
  });

  it("담당 계정 · 끝난 계약 · 빈 담당", async () => {
    expect((await readOne({ ownerHasAccount: false }, [signal()])).customer.ownerHasAccount).toBe(false);
    expect((await readOne({}, [signal({ completed: true })])).customer.finished).toBe(true);
    expect((await readOne({ owner: "" }, [signal()])).customer.ownerName).toBeNull();
    expect((await readOne({}, [signal()])).customer.needsBizCert).toBe(false);
    expect((await readOne({ needsBizCert: true }, [signal()])).customer.needsBizCert).toBe(true);
  });

  it("신호 줄이 없는 새 고객은 계정이 있는 것으로 보고 날짜를 비운다", async () => {
    expect((await readOne({}, [])).customer).toMatchObject({
      ownerHasAccount: true,
      finished: false,
      startedOn: null,
      external: null,
    });
  });

  it("담당이 바뀐 고객의 일은 새 담당에게 간다", async () => {
    const { result } = await readOne({ owner: "박담당" }, [signal()]);
    expect(new Set(result.duties.filter((line) => line.ownerRole === "consultant").map((line) => line.ownerName))).toEqual(
      new Set(["박담당"]),
    );
  });

  it("외부 컨설턴트 고객의 일은 안의 확인 담당에게 간다", async () => {
    const managers = ["외부 둘", "이확인", "최확인"];
    const { result, customer } = await readOne({ owner: "외부 하나", ownerHasAccount: false }, [signal({ managers })], ["외부 하나", "외부 둘"]);
    expect(customer.external).toEqual({ reviewerName: "이확인" });
    expect(new Set(result.duties.filter((line) => line.ownerRole === "consultant").map((line) => line.ownerName))).toEqual(
      new Set(["이확인"]),
    );
  });

  it("확인 담당이 없는 외부 컨설턴트 고객은 맡은 사람이 없다", async () => {
    const { result, customer } = await readOne({ owner: "외부 하나", ownerHasAccount: false }, [signal({ managers: ["외부 하나"] })], ["외부 하나"]);
    expect(customer.external).toEqual({ reviewerName: null });
    expect(result.noOwner).toEqual(["c1"]);
    expect((await readOne({ owner: "외부 하나", ownerHasAccount: false }, [], ["외부 하나"])).customer.external).toEqual({ reviewerName: null });
  });

  it("신호 줄이 별칭에 남아 있으면 읽고, 본 열쇠 줄이 있으면 그것을 쓴다", async () => {
    const company = { aliases: ["c:old", "b:1234567890"] };
    const old = signal({ customerKey: "b:1234567890", contractDate: "2026-09-01" });
    const older = signal({ customerKey: "c:old", contractDate: "2026-10-01" });
    expect((await readOne(company, [old])).customer.startedOn).toBe("2026-09-01");
    expect((await readOne(company, [old, older])).customer.startedOn).toBe("2026-10-01");
    expect((await readOne(company, [old, signal()])).customer.startedOn).toBe("2026-11-01");
  });

  it("전화번호 열쇠의 신호 줄은 상호가 같아야 그 고객 것이다", async () => {
    const company = { customerKey: "p:01012345678" };
    const other = signal({ customerKey: "p:01012345678", companyName: "다른상사" });
    expect((await readOne(company, [other])).customer).toMatchObject({ startedOn: null });
    const mine = signal({ customerKey: "p:01012345678", companyName: "(주)가나상사" });
    expect((await readOne(company, [mine])).customer).toMatchObject({ startedOn: "2026-11-01" });
  });

  it("읽는 함수에는 고객 열쇠 · 신호 줄 · 오늘을 넘긴다", async () => {
    const contacts = vi.fn(readersOf().contacts);
    const rows = [row({ aliases: ["b:1234567890", "p:0212345678"] })];
    const signals = vi.fn(async () => [signal()]);
    await read(depsOf({ readers: readersOf(FILLED, { contacts }), signals }, rows), rows);
    expect(signals).toHaveBeenCalledWith(["c1", "b:1234567890"]);
    const ctx = contacts.mock.calls[0]![0];
    expect(ctx.today).toBe(TODAY);
    expect(ctx.companies).toMatchObject([{ key: "c1", name: "가나상사", keys: ["c1", "b:1234567890"], signal: signal() }]);
  });

  it("고객 1,001곳이 하나도 빠지지 않는다", async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => row({ customerKey: `c${i}`, companyName: `상사 ${i}` }));
    const signals = vi.fn(async () => rows.map((r) => signal({ customerKey: r.customerKey })));
    const result = await read(depsOf({ signals }, rows), rows);
    expect(new Set(result.duties.map((line) => line.customerKey)).size).toBe(1001);
    expect(result.failed).toEqual([]);
    expect(signals).toHaveBeenCalledTimes(1);
  });
});

describe("read — 주인 모르는 통화", () => {
  const CALLS: CallFact[] = ["a", "b", "c"].map((id) => ({ key: `tiro:${id}`, on: "2026-12-10", trouble: "no_customer" }));
  const loose = { calls: async () => CALLS, promises: async (): Promise<PromiseFact[]> => [] };
  const failing = async () => Promise.reject(new Error("원문"));
  const lineOf = (lines: DutyLine[], key: string) => lines.find((line) => line.customerKey === "" && line.ref?.id === key);

  it("꽂지 않은 앱은 읽지 않고 못 읽음도 아니다", async () => {
    const looseMarks = vi.fn(async () => []);
    const result = await read(depsOf({ looseMarks }));
    expect(result.failed).toEqual([]);
    expect(result.duties.filter((line) => line.customerKey === "")).toEqual([]);
    expect(looseMarks).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<DutyLoadDeps>]>([
    ["통화", { loose: { ...loose, calls: failing } }],
    ["약속", { loose: { ...loose, promises: failing } }],
    ["표시", { loose, looseMarks: failing }],
  ])("%s 읽기에 실패하면 주인 모르는 것만 못 읽음이다", async (_, over) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await read(depsOf(over));
    expect(result.failed).toEqual([{ customerKey: "", companyName: "", part: "calls" }]);
    expect(result.duties.length).toBeGreaterThan(8);
    expect(log.mock.calls).toEqual([["[policy-duty] loose 읽기 실패", "Error"]]);
  });

  it("글을 적은 통화는 빼고, 그 가운데 오늘 적은 것은 끝낸 일이다", async () => {
    const before = await read(depsOf({ loose }));
    const [a, b, c] = CALLS.map((call) => lineOf(before.duties, call.key)!);
    const marks = [
      storedMark({ customerKey: "", itemKey: a!.markKey, updatedAt: new Date("2026-12-22T15:00:00.000Z") }),
      storedMark({ customerKey: "", itemKey: b!.markKey, updatedAt: new Date("2026-12-22T14:59:59.000Z") }),
      storedMark({ customerKey: "", itemKey: c!.markKey, byUserId: "u9", state: "later", until: "2027-01-04", updatedAt: new Date("2026-12-23T00:30:00.000Z") }),
    ];
    const dutySaves = async () => [looseSave(a!)];
    const result = await read(depsOf({ loose, looseMarks: async () => marks, dutySaves, viewer: { id: "u1", erpUserId: "u1", name: "김담당" } }));

    const left = result.duties.filter((line) => line.customerKey === "");
    expect(left).toMatchObject([{ id: c!.id, dueOn: "2027-01-04", movedFrom: c!.dueOn }]);
    const item = { kind: "call_note", card: DUTY_KINDS.find((kind) => kind.kind === "call_note")!.card, customerKey: "", companyName: "", bucketKey: null, ownerName: null };
    expect(result.doneToday).toEqual([
      { ...item, id: a!.id, againOn: null, at: "2026-12-22T15:00:00.000Z", undo: { by: "duty", version: 7 } },
      // 오늘 미룬 통화는 목록에도 남고 끝낸 일에도 다시 볼 날과 함께 선다.
      { ...item, id: c!.id, againOn: "2027-01-04", at: "2026-12-23T00:30:00.000Z", undo: null },
    ]);
  });

  it("주인 모르는 통화를 끝낸 일의 되돌릴 값은 살아 있는 가장 새 저장의 판 번호이고, 그 뒤로 표시가 바뀌었거나 내 저장이 아니면 없다", async () => {
    const viewer = { id: "u1", erpUserId: "u1", name: "김담당" };
    const line = lineOf((await read(depsOf({ loose }))).duties, CALLS[0]!.key)!;
    const undoOf = async (version: number, saves: ReturnType<typeof looseSave>[]) => {
      const marks = [storedMark({ customerKey: "", itemKey: line.markKey, version, updatedAt: new Date("2026-12-23T00:30:00.000Z") })];
      const result = await read(depsOf({ loose, viewer, looseMarks: async () => marks, dutySaves: async () => saves }));
      return result.doneToday[0]!.undo;
    };
    const first = looseSave(line);
    const second = looseSave(line, { id: "a2", version: 8, after: 2, hour: "02" });
    const undone = looseSave(line, { id: "a3", action: "consulting-duty-undo", undoes: "a2", hour: "03" });

    await expect(undoOf(1, [first])).resolves.toEqual({ by: "duty", version: 7 });
    await expect(undoOf(2, [first, second])).resolves.toEqual({ by: "duty", version: 8 });
    // 두 번째 저장을 되돌리면 표시의 판 번호가 또 올라 첫 저장은 되돌릴 수 없다.
    await expect(undoOf(3, [first, second, undone])).resolves.toBeNull();
    await expect(undoOf(1, [looseSave(line, { by: "u9" })])).resolves.toBeNull();
    // 옛 화면이 남긴 표시에는 저장 기록이 없다.
    await expect(undoOf(1, [])).resolves.toBeNull();
  });

  it("저장 기록을 못 읽으면 주인 모르는 통화만 못 읽음이다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await read(depsOf({ loose, dutySaves: async () => Promise.reject(new Error("원문")) }));
    expect(result.failed).toEqual([{ customerKey: "", companyName: "", part: "calls" }]);
    log.mockRestore();
  });
});

describe("read — 주인 모르는 약속", () => {
  const PROMISES = ["a", "b", "c"].map((id) => promise({ id }));
  const loose = { calls: async (): Promise<CallFact[]> => [], promises: async () => PROMISES };
  const looseOf = (lines: DutyLine[]) => lines.filter((line) => line.customerKey === "");

  it("처리한 것은 빼고 미룬 것은 그 날로 옮기며, 오늘 적은 것은 끝낸 일이다", async () => {
    const before = looseOf((await read(depsOf({ loose }))).duties);
    expect(before.map((line) => line.ref?.id)).toEqual(["a", "b", "c"]);
    const [a, b] = before;
    const marks = [
      storedMark({ customerKey: "", itemKey: a!.markKey, updatedAt: new Date("2026-12-23T00:30:00.000Z") }),
      storedMark({ customerKey: "", itemKey: b!.markKey, state: "later", until: "2027-01-04", updatedAt: new Date("2026-12-23T00:40:00.000Z") }),
    ];
    const result = await read(depsOf({ loose, looseMarks: async () => marks }));

    expect(looseOf(result.duties).map((line) => [line.ref?.id, line.dueOn])).toEqual([
      ["c", "2026-12-18"],
      ["b", "2027-01-04"],
    ]);
    const item = { kind: "promise", card: "talk", customerKey: "", companyName: "", bucketKey: null, ownerName: null, undo: null };
    expect(result.doneToday).toEqual([
      { ...item, id: a!.id, againOn: null, at: "2026-12-23T00:30:00.000Z" },
      { ...item, id: b!.id, againOn: "2027-01-04", at: "2026-12-23T00:40:00.000Z" },
    ]);
  });
});

// ── 한 줄 다시 읽기 ───────────────────────────────────────────

describe("find", () => {
  const promiseLine = async () => (await read(depsOf())).duties.find((line) => line.kind === "promise")!;

  it("있는 줄은 고객 · 사실 · 저장 표시와 함께 돌려준다", async () => {
    const line = await promiseLine();
    const mine = storedMark({ itemKey: line.markKey, state: "later", until: "2027-01-04" });
    const marks = new Map([["c1", [storedMark({ itemKey: "other" }), mine]]]);
    const rows = [row(), row({ customerKey: "c2", companyName: "다라상사" })];
    const source = sourceOf(rows);
    const found = await dutyLoader(depsOf({ source, storedMarks: async () => marks })).find(line.id);

    expect(found).toMatchObject({ line, company: { key: "c1", name: "가나상사" }, facts: { customer: { key: "c1" } }, mark: mine });
    expect(source.companies).toHaveBeenCalledWith({ customerKeys: ["c1"] });
  });

  it("표시가 없으면 mark 는 null 이다", async () => {
    const line = await promiseLine();
    expect((await dutyLoader(depsOf()).find(line.id))?.mark).toBeNull();
  });

  it("끝난 줄과 없는 고객은 null 이다", async () => {
    const line = await promiseLine();
    const done = readersOf({ ...FILLED, promises: [] });
    expect(await dutyLoader(depsOf({ readers: done })).find(line.id)).toBeNull();
    expect(await dutyLoader(depsOf()).find("c9|promise|p1|1")).toBeNull();
  });

  it("원천이 다른 고객을 함께 돌려줘도 그 고객만 본다", async () => {
    const source = sourceOf([row()]);
    source.companies = async () => [row()];
    expect(await dutyLoader(depsOf({ source })).find("c9|promise|p1|1")).toBeNull();
  });

  it("줄에 필요한 묶음을 못 읽었으면 null 이 아니라 던진다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const line = await promiseLine();
    await expect(dutyLoader(depsOf({ readers: broken("promises") })).find(line.id)).rejects.toThrow("다시 읽지 못했습니다");
    await expect(dutyLoader(depsOf({ readers: broken("claims") })).find(line.id)).resolves.toMatchObject({ line });
  });

  it("연락이 끊긴 고객의 안부는 못 읽은 묶음이 있어도 나온다. 연락 기록을 못 읽었으면 없다고 하지 않는다", async () => {
    const quiet = customerFacts({ contacts: { firstOn: "2026-11-02", lastOn: "2026-12-01" }, contract: { hasBasis: true } });
    const [line] = (await read(depsOf({ readers: readersOf(quiet) }))).duties;
    expect(line).toMatchObject({ kind: "check_in", reason: "silent", silent: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unread = depsOf({ readers: broken("promises", quiet) });
    expect((await read(unread)).duties).toEqual([line]);
    await expect(dutyLoader(unread).find(line!.id)).resolves.toMatchObject({ line });
    await expect(dutyLoader(depsOf({ readers: broken("contacts", quiet) })).find(line!.id)).rejects.toThrow("다시 읽지 못했습니다");
    // 무연락 경보는 다른 일을 못 읽어도 떠 있다.
    const alarm = { days: 14, on: "2026-12-23" };
    expect((await read(depsOf({ readers: broken("promises", { ...quiet, alarm }) }))).duties).toMatchObject([{ kind: "check_in", reason: "silent" }]);
  });

  it("표시를 못 읽었으면 줄이 있어도 던진다 — 판 번호와 날짜를 알 수 없다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const line = await promiseLine();
    await expect(dutyLoader(depsOf({ readers: broken("marks") })).find(line.id)).rejects.toThrow("다시 읽지 못했습니다");
    const storedMarks = async () => Promise.reject(new Error("끊김"));
    await expect(dutyLoader(depsOf({ storedMarks })).find(line.id)).rejects.toThrow("끊김");
  });

  it("신호 줄을 못 읽으면 던진다", async () => {
    const signals = async () => Promise.reject(new Error("끊김"));
    await expect(dutyLoader(depsOf({ signals })).find("c1|promise|p1|1")).rejects.toThrow("끊김");
  });

  describe("주인 모르는 통화", () => {
    const loose = {
      calls: async (): Promise<CallFact[]> => [{ key: "tiro:a", on: "2026-12-10", trouble: "no_customer" }],
      promises: async (): Promise<PromiseFact[]> => [],
    };
    const looseLine = async () => (await read(depsOf({ loose }))).duties.find((line) => line.customerKey === "")!;

    it("줄을 고객 없이 돌려주고 업체는 읽지 않는다", async () => {
      const line = await looseLine();
      const source = sourceOf([row()]);
      expect(await dutyLoader(depsOf({ source, loose })).find(line.id)).toEqual({ line, company: null, facts: null, mark: null });
      expect(source.companies).not.toHaveBeenCalled();
    });

    it("남긴 표시를 함께 돌려주고, 글을 적었으면 null 이다", async () => {
      const line = await looseLine();
      const later = storedMark({ customerKey: "", itemKey: line.markKey, state: "later" });
      const found = await dutyLoader(depsOf({ loose, looseMarks: async () => [later] })).find(line.id);
      expect(found).toMatchObject({ mark: later, line: { id: line.id } });
      expect(found!.line.version).not.toBe(line.version);
      const done = storedMark({ customerKey: "", itemKey: line.markKey });
      expect(await dutyLoader(depsOf({ loose, looseMarks: async () => [done] })).find(line.id)).toBeNull();
    });

    it("못 읽으면 던지고, 꽂지 않은 앱에는 없다", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const line = await looseLine();
      const failing = async () => Promise.reject(new Error("끊김"));
      await expect(dutyLoader(depsOf({ loose: { ...loose, calls: failing } })).find(line.id)).rejects.toThrow("다시 읽지 못했습니다");
      expect(await dutyLoader(depsOf()).find(line.id)).toBeNull();
    });

    it("약속 줄도 고객 없이 다시 읽는다", async () => {
      const promises = { ...loose, promises: async () => [promise({ id: "x1" })] };
      const line = (await read(depsOf({ loose: promises }))).duties.find((duty) => duty.ref?.id === "x1")!;
      expect(await dutyLoader(depsOf({ loose: promises })).find(line.id)).toEqual({ line, company: null, facts: null, mark: null });
    });
  });
});
