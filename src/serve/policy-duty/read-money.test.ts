/** 성과 · 청구 · 계약 · 계획 읽기(NO.1092). */
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, vi } from "vitest";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import { ownKeysOf } from "../policy-deadline/guide-load";
import { CLOCK, TODAY, customerFacts, isDayOff } from "./every-state.fixture";
import type { DutyCompany, LoadContext, SignalRow } from "./load-context";
import { type MoneyReadDb, moneyReaders, outcomeRows } from "./read-money";
import { buildDuties } from "./rules";

type Row = Record<string, unknown>;

/** 조건을 실제로 거르고, 고른 칸만 돌려주는 메모리 표. */
function table(rows: Row[]) {
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([column, wanted]) => {
      if (wanted === null) return (row[column] ?? null) === null;
      if (typeof wanted !== "object") return row[column] === wanted;
      const { in: list } = wanted as { in?: unknown[] };
      if (!list) throw new Error(`모르는 조건: ${column}`);
      return list.includes(row[column]);
    });
  return {
    findMany: vi.fn(async ({ where, select }: { where: Row; select: Row }) =>
      rows.filter((row) => matches(row, where)).map((row) => Object.fromEntries(Object.keys(select).map((c) => [c, row[c] ?? null]))),
    ),
  };
}

const KEY = "b:1234567890";
const won = (n: number) => BigInt(n);

const outcomeRow = (over: Row = {}): Row => ({
  id: "o1",
  customerKey: KEY,
  companyName: "가나상사",
  kind: "fund",
  policyName: "성장 자금",
  stage: "received",
  appliedAt: null,
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: "2026-12-10",
  failedAt: null,
  amount: won(50_000_000),
  needsReview: false,
  version: 1,
  deletedAt: null,
  bucketKey: null,
  bucketAttempt: null,
  updatedAt: new Date("2026-12-10T01:00:00.000Z"),
  ...over,
});

const claim = (over: Row = {}): Row => ({
  id: "c1",
  claimedAt: "2026-12-11",
  amount: 5_000_000,
  paidAt: null,
  paidAmount: null,
  memo: "",
  ...over,
});

const termsRow = (over: Row = {}): Row => ({
  customerKey: KEY,
  edition: "unknown",
  editionSource: "contract-date",
  modusignDocumentId: null,
  signedAt: null,
  feeRates: {},
  feeClaims: [],
  version: 3,
  updatedAt: new Date("2026-12-15T01:00:00.000Z"),
  ...over,
});

const invoiceRow = (over: Row = {}): Row => ({
  id: "i1",
  bizno: "1234567890",
  reportingDate: "2026-12-11",
  issueDate: "2026-12-11",
  item: "성공보수",
  supplyValue: won(5_000_000),
  totalAmount: won(5_500_000),
  status: "",
  paidAmount: won(0),
  paidAt: null,
  createdAt: new Date("2026-12-12T00:00:00Z"),
  ...over,
});

/** 정산 줄 하나(차수 `t1`)와 그 줄에 이어진 성과. `paid` = 「정산일」(성공보수 수금일) 칸의 값. 줄은 오늘 고쳤다. */
const linkTo = (outcomeId: string, over: Row = {}): Row => ({ outcomeId, entryId: `e-${outcomeId}`, tierId: "t1", status: "active", ...over });
const entryOf = (outcomeId: string, paid: unknown, over: Row = {}): Row => ({ id: `e-${outcomeId}`, tiers: [{ id: "t1", 정산일: paid }], updatedAt: CLOCK.now, ...over });

const planRow = (over: Row = {}): Row => ({
  id: "n1",
  customerKey: KEY,
  companyName: "가나상사",
  status: "draft",
  createdAt: new Date("2026-12-13T16:00:00.000Z"),
  ...over,
});

type Company = { key?: string; aliases?: string[]; name?: string; contractDate?: string | null; noSignal?: boolean };

function company({ key = KEY, aliases = [], name = "가나상사", contractDate = "2026-04-01", noSignal }: Company = {}): DutyCompany {
  const row = { customerKey: key, aliases, companyName: name, owner: "", ownerHasAccount: true, region: "", industry: "" };
  const signal: SignalRow = {
    customerKey: key,
    consultants: [],
    managers: [],
    completed: false,
    contractDate,
    startDate: null,
    firstCallDate: null,
    lastContactDate: null,
    collectSince: null,
    collectable: true,
    lastContactChannel: "",
  };
  const loaded = { stages: new Map(), buckets: new Map() } as unknown as GuideLoaded;
  return { key, name, keys: ownKeysOf(row), row, loaded, signal: noSignal ? null : signal };
}

const context = (companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

type Data = Partial<Record<"outcomes" | "terms" | "invoices" | "links" | "entries" | "plans" | "sheets" | "labor" | "cache", Row[]>>;

/** 읽는 SQL 을 표 이름으로 가려 흉내 낸다. 열쇠로 찾는 줄은 사업자번호나 전화번호가 맞는 줄이다. */
function raw(data: Data) {
  const found = (rows: Row[] = [], biznos: string[], phones: string[]) =>
    rows.filter((row) => biznos.includes(row.bizno as string) || phones.includes(row.phone as string));
  return vi.fn(async (query: string, ids: string[], phones: string[] = []) => {
    if (query.includes('"LaborSubsidyEntry"')) return found(data.labor, ids, phones);
    if (query.includes('"JsonCache"')) return (data.cache ?? []).filter((row) => ids.includes(row.key as string));
    if (query.includes("'04사업자번호'")) return found(data.sheets, ids, phones);
    return (data.entries ?? []).filter((row) => ids.includes(row.id as string));
  });
}

function fake(data: Data) {
  const tables = {
    customerOutcome: table(data.outcomes ?? []),
    customerContractTerms: table(data.terms ?? []),
    clobeFeeInvoice: table(data.invoices ?? []),
    customerOutcomeSettlementLink: table(data.links ?? []),
    consultingPlan: table(data.plans ?? []),
  };
  const $queryRawUnsafe = raw(data);
  return { tables, $queryRawUnsafe, db: { ...tables, $queryRawUnsafe } as unknown as MoneyReadDb };
}

async function read(data: Data, companies: DutyCompany[] = [company()]) {
  const { db, tables, $queryRawUnsafe } = fake(data);
  const readers = moneyReaders(db, outcomeRows(db));
  const ctx = context(companies);
  const [outcomes, claims, contract, plans] = await Promise.all([
    readers.outcomes(ctx),
    readers.claims(ctx),
    readers.contract(ctx),
    readers.plans(ctx),
  ]);
  const key = companies[0]!.key;
  return {
    tables,
    $queryRawUnsafe,
    all: { outcomes, claims, contract, plans },
    outcomes: outcomes.get(key)!,
    claims: claims.get(key)!,
    contract: contract.get(key)!,
    plans: plans.get(key)!,
    unbilled: outcomes.get(key)!.filter((o) => o.needsClaim).map((o) => o.id),
  };
}

const three = [
  outcomeRow({ id: "a", receivedAt: "2026-12-01", policyName: "첫 자금" }),
  outcomeRow({ id: "b", receivedAt: "2026-12-10", policyName: "둘째 자금" }),
  outcomeRow({ id: "c", receivedAt: "2026-12-20", policyName: "셋째 자금" }),
];

describe("성과 줄", () => {
  it("1,001건이 모두 나오고 표마다 한 번만 묻는다", async () => {
    const outcomes = Array.from({ length: 1001 }, (_, i) => outcomeRow({ id: `o${i}` }));
    const other = company({ key: "b:2222222222" });
    const got = await read({ outcomes: [...outcomes, outcomeRow({ id: "x", customerKey: "b:2222222222" })] }, [company(), other]);
    expect(got.outcomes).toHaveLength(1001);
    expect(got.all.outcomes.get("b:2222222222")).toHaveLength(1);
    for (const one of Object.values(got.tables)) expect(one.findMany).toHaveBeenCalledTimes(1);
    expect(got.tables.customerOutcome.findMany.mock.calls[0]![0].where).toEqual({
      customerKey: { in: [KEY, "b:2222222222"] },
      deletedAt: null,
    });
  });

  it("저장된 칸을 옮기고 고친 날은 한국 날짜다", async () => {
    const row = outcomeRow({
      stage: "guaranteed",
      appliedAt: "2026-12-01",
      selectedAt: "2026-12-02",
      guaranteedAt: "2026-12-03",
      receivedAt: null,
      failedAt: null,
      bucketKey: "b1",
      bucketAttempt: 2,
      version: 4,
      updatedAt: new Date("2026-12-09T16:00:00.000Z"),
    });
    expect((await read({ outcomes: [row] })).outcomes).toEqual([
      {
        id: "o1",
        name: "성장 자금",
        kind: "fund",
        stage: "guaranteed",
        appliedOn: "2026-12-01",
        selectedOn: "2026-12-02",
        guaranteedOn: "2026-12-03",
        receivedOn: null,
        failedOn: null,
        bucketKey: "b1",
        attempt: 2,
        needsClaim: false,
        claimsVersion: 0,
        noMoney: false,
        changedOn: "2026-12-10",
        version: 4,
        money: { grant: 50_000_000, rate: null, fee: null, paid: null },
      },
    ]);
  });

  it("지운 줄은 나오지 않는다", async () => {
    const got = await read({ outcomes: [outcomeRow(), outcomeRow({ id: "gone", deletedAt: new Date() })] });
    expect(got.outcomes.map((o) => o.id)).toEqual(["o1"]);
  });

  it("별칭 열쇠의 줄은 본 고객에게 오고, 별칭이 두 고객에 걸리면 둘 다 받는다", async () => {
    const rows = [outcomeRow({ id: "old", customerKey: "b:3333333333" }), outcomeRow({ id: "own" })];
    const got = await read({ outcomes: rows }, [
      company({ aliases: ["b:3333333333"] }),
      company({ key: "b:2222222222", aliases: ["b:3333333333"] }),
    ]);
    expect(got.outcomes.map((o) => o.id)).toEqual(["own", "old"]);
    expect(got.all.outcomes.get("b:2222222222")!.map((o) => o.id)).toEqual(["old"]);
  });

  it("전화번호 별칭에 적힌 줄도 상호가 같으면 받는다", async () => {
    const phone = "p:01012345678";
    const rows = [
      outcomeRow({ id: "mine", customerKey: phone, companyName: "(주)가나상사" }),
      outcomeRow({ id: "other", customerKey: phone, companyName: "다라상회" }),
    ];
    const plans = [planRow({ customerKey: phone }), planRow({ id: "n2", customerKey: phone, companyName: "다라상회" })];
    const got = await read({ outcomes: rows, plans }, [company({ aliases: [phone] })]);
    expect(got.outcomes.map((o) => o.id)).toEqual(["mine"]);
    expect(got.plans.map((p) => p.id)).toEqual(["n1"]);
  });

  it("전화번호 고객은 상호가 같은 줄만 받는다", async () => {
    const phone = "p:01012345678";
    const rows = [
      outcomeRow({ id: "mine", customerKey: phone, companyName: "(주) 가나 상사" }),
      outcomeRow({ id: "other", customerKey: phone, companyName: "다라상회" }),
      outcomeRow({ id: "nameless", customerKey: phone, companyName: "" }),
    ];
    const got = await read({ outcomes: rows }, [company({ key: phone, name: "가나상사" })]);
    expect(got.outcomes.map((o) => o.id)).toEqual(["mine"]);
  });

  it("금액이 안전한 정수를 넘으면 던진다", async () => {
    const rows = [outcomeRow({ amount: BigInt("9007199254740993") })];
    await expect(read({ outcomes: rows })).rejects.toThrow("금액");
  });
});

describe("청구 전 판정", () => {
  it("받은 성과 셋에 청구 둘이면 청구일이 가장 먼 하나만 남는다", async () => {
    const feeClaims = [claim({ id: "c1", claimedAt: "2026-12-11" }), claim({ id: "c2", claimedAt: "2026-12-21" })];
    const got = await read({ outcomes: three, terms: [termsRow({ feeClaims })] });
    expect(got.unbilled).toEqual(["a"]);
  });

  it("같은 날 받은 둘에 청구 하나면 하나만 남고, 줄 순서가 달라도 같다", async () => {
    const two = [outcomeRow({ id: "a" }), outcomeRow({ id: "b" })];
    const terms = [termsRow({ feeClaims: [claim()] })];
    const forward = await read({ outcomes: two, terms });
    const backward = await read({ outcomes: [...two].reverse(), terms });
    expect(forward.unbilled).toHaveLength(1);
    expect(backward.unbilled).toEqual(forward.unbilled);
  });

  it("받은 날보다 먼저 청구한 것도 청구다", async () => {
    const got = await read({ outcomes: [outcomeRow()], terms: [termsRow({ feeClaims: [claim({ claimedAt: "2026-10-01" })] })] });
    expect(got.unbilled).toEqual([]);
  });

  it("청구일을 안 적은 청구도 청구로 치되, 날짜 있는 청구보다 뒤에 짝짓는다", async () => {
    const feeClaims = [claim({ id: "c1", claimedAt: null }), claim({ id: "c2", claimedAt: "2026-12-02" })];
    const got = await read({ outcomes: three, terms: [termsRow({ feeClaims })] });
    expect(got.unbilled).toHaveLength(1);
    expect(got.claims.map((c) => [c.id, c.name])).toEqual([["c1", "둘째 자금"], ["c2", "첫 자금"]]);
  });

  it("청구가 성과보다 많으면 날짜 있는 청구가 먼저 짝을 갖는다", async () => {
    const feeClaims = [claim({ id: "c1", claimedAt: null }), claim({ id: "c2" })];
    const got = await read({ outcomes: [outcomeRow()], terms: [termsRow({ feeClaims })] });
    expect(got.claims.map((c) => [c.id, c.name])).toEqual([["c1", ""], ["c2", "성장 자금"]]);
  });

  it("청구일을 안 적은 청구도 입금 확인에서 빠지지 않는다 — 돈을 받은 날부터, 짝이 없으면 청구를 고친 날부터 센다", async () => {
    const feeClaims = [claim({ id: "c1", claimedAt: null }), claim({ id: "c2", claimedAt: null })];
    const got = await read({ outcomes: [outcomeRow()], terms: [termsRow({ feeClaims })] });
    expect(got.claims.map((c) => [c.claimedOn, c.since, c.paidOn])).toEqual([[null, "2026-12-10", null], [null, "2026-12-15", null]]);
    expect(got.claims.map((c) => c.undated)).toEqual([undefined, true]);
  });

  it.each(["cert", "other", "모르는 종류"])("성공보수가 없는 종류(%s)는 청구할 것이 없다", async (kind) => {
    expect((await read({ outcomes: [outcomeRow({ kind })] })).unbilled).toEqual([]);
  });

  it("확인 필요 줄은 청구할 것이 없고 청구와 짝짓지도 않는다", async () => {
    const rows = [outcomeRow({ id: "draft", needsReview: true, receivedAt: "2026-12-11", policyName: "초안" }), outcomeRow({ id: "real" })];
    expect((await read({ outcomes: rows })).unbilled).toEqual(["real"]);
    const billed = await read({ outcomes: rows, terms: [termsRow({ feeClaims: [claim()] })] });
    expect(billed.unbilled).toEqual([]);
    expect(billed.claims[0]!.name).toBe("성장 자금");
  });

  it("정산에서 성공보수까지 받은 성과는 청구할 것도 입금을 확인할 것도 없다", async () => {
    const got = await read({ outcomes: [outcomeRow()], links: [linkTo("o1")], entries: [entryOf("o1", "2026-12-15")] });
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toEqual([]);
  });

  it("정산에 이어진 성과의 청구가 다른 성과를 덮지 않는다", async () => {
    const rows = [outcomeRow({ id: "settled", receivedAt: "2026-12-10" }), outcomeRow({ id: "open", receivedAt: "2026-12-20" })];
    const got = await read({
      outcomes: rows,
      terms: [termsRow({ feeClaims: [claim({ claimedAt: "2026-12-11" })] })],
      links: [linkTo("settled")],
      entries: [entryOf("settled", "2026-12-15")],
    });
    expect(got.unbilled).toEqual(["open"]);
  });

  // 계약 2026-04-01. 「이번 자금」만 청구할 수 있는 돈이고, 이미 청구했다.
  it.each([
    ["계약 전에 받은 돈 · 청구일 없음", { receivedAt: "2026-03-20" }, "2026-05-01", null],
    ["계약 전에 받은 돈 · 그쪽에 더 가까운 청구일", { receivedAt: "2026-03-20" }, "2026-05-01", "2026-04-05"],
    ["금액을 안 적은 돈 · 그쪽에 더 가까운 청구일", { receivedAt: "2026-12-10", amount: null }, "2026-12-05", "2026-12-11"],
    ["계약 1년 뒤에 받은 돈 · 그쪽에 더 가까운 청구일", { receivedAt: "2027-04-03" }, "2027-03-20", "2027-04-05"],
  ])("청구할 수 없는 돈이 다른 성과의 청구를 가져가지 않는다 — %s", async (_label, other, receivedAt, claimedAt) => {
    const rows = [outcomeRow({ id: "a", policyName: "다른 자금", ...other }), outcomeRow({ id: "b", policyName: "이번 자금", receivedAt })];
    const byHand = await read({ outcomes: rows, terms: [termsRow({ feeClaims: [claim({ claimedAt })] })] });
    expect(byHand.unbilled).toEqual([]);
    expect(byHand.claims.map((c) => [c.name, c.since])).toEqual([["이번 자금", claimedAt ?? receivedAt]]);
    if (claimedAt === null) return;
    const byInvoice = await read({ outcomes: rows, invoices: [invoiceRow({ reportingDate: claimedAt })] });
    expect(byInvoice.unbilled).toEqual([]);
    expect(byInvoice.claims[0]!.name).toBe("이번 자금");
  });

  it("앞 계약의 청구는 이번 계약에서 받은 돈의 청구가 아니다", async () => {
    const before = outcomeRow({ id: "a", policyName: "지난 자금", receivedAt: "2025-10-01" });
    const now = outcomeRow({ id: "b", policyName: "이번 자금", receivedAt: "2026-05-01" });
    const terms = [termsRow({ feeClaims: [claim({ claimedAt: "2025-10-15" })] })];
    const both = await read({ outcomes: [before, now], terms });
    expect(both.unbilled).toEqual(["b"]);
    expect(both.claims[0]!.name).toBe("지난 자금");
    const alone = await read({ outcomes: [now], terms });
    expect(alone.unbilled).toEqual(["b"]);
    expect(alone.claims[0]!.name).toBe("");
  });

  it("앞 계약의 청구와 청구일 없는 청구가 함께 있으면 저마다 제 계약의 돈에 붙는다", async () => {
    const rows = [
      outcomeRow({ id: "a", policyName: "지난 자금", receivedAt: "2025-10-01" }),
      outcomeRow({ id: "b", policyName: "이번 자금", receivedAt: "2026-05-01" }),
    ];
    const feeClaims = [claim({ id: "c1", claimedAt: null }), claim({ id: "c2", claimedAt: "2025-10-15" })];
    const got = await read({ outcomes: rows, terms: [termsRow({ feeClaims })] });
    expect(got.unbilled).toEqual([]);
    expect(got.claims.map((c) => [c.id, c.name])).toEqual([["c1", "이번 자금"], ["c2", "지난 자금"]]);
  });

  it.each(["2026-12-05", ""])("청구일 없는 청구는 정산에 이어진 돈(수금일 %j)보다 여기서 청구할 돈에 먼저 붙는다", async (paid) => {
    const rows = [
      outcomeRow({ id: "a", policyName: "정산 자금", receivedAt: "2026-12-01" }),
      outcomeRow({ id: "b", policyName: "이번 자금", receivedAt: "2026-12-10" }),
    ];
    const got = await read({
      outcomes: rows,
      terms: [termsRow({ feeClaims: [claim({ claimedAt: null })] })],
      links: [linkTo("a")],
      entries: [entryOf("a", paid)],
    });
    expect(got.unbilled).toEqual([]);
    expect(got.claims[0]!.name).toBe("이번 자금");
  });

  it("청구일이 비었으면 맞은 계산서의 날짜를 보고, 입금된 날은 앞 계약의 돈인지 가릴 때만 본다", async () => {
    const rows = [
      outcomeRow({ id: "a", policyName: "첫 자금", receivedAt: "2026-05-01" }),
      outcomeRow({ id: "b", policyName: "둘째 자금", receivedAt: "2026-12-10" }),
    ];
    const byInvoice = await read({ outcomes: rows, invoices: [invoiceRow()], terms: [termsRow({ feeClaims: [claim({ claimedAt: null })] })] });
    expect(byInvoice.unbilled).toEqual(["a"]);
    const paid = (paidAt: string) => [termsRow({ feeClaims: [claim({ claimedAt: null, paidAt, paidAmount: 5_000_000 })] })];
    expect((await read({ outcomes: rows, terms: paid("2026-12-15") })).unbilled).toEqual(["b"]);
    expect((await read({ outcomes: rows, terms: paid("2025-11-01") })).unbilled).toEqual(["a", "b"]);
  });

  it("청구일 없는 청구는 입금일을 적어도 짝이 옮겨 가지 않는다 — 옮겨 가면 안 들어온 다른 돈이 빠진다", async () => {
    const outcomes = [
      outcomeRow({ id: "a", policyName: "첫 자금", receivedAt: "2026-12-10" }),
      outcomeRow({ id: "b", policyName: "둘째 자금", receivedAt: "2026-12-15" }),
    ];
    const settled = { outcomes, links: [linkTo("b")], entries: [entryOf("b", "")] };
    const at = (over: Row) => read({ ...settled, terms: [termsRow({ feeClaims: [claim({ claimedAt: null, ...over })] })] });
    const shown = (got: Awaited<ReturnType<typeof read>>) => ({ unbilled: got.unbilled, open: got.claims.filter((c) => c.paidOn === null).map((c) => c.name) });
    expect(shown(await at({}))).toEqual({ unbilled: [], open: ["첫 자금", "둘째 자금"] });
    expect(shown(await at({ paidAt: "2026-12-21", paidAmount: 5_000_000 }))).toEqual({ unbilled: [], open: ["둘째 자금"] });
  });

  it("청구일도 금액도 없이 입금된 날만 적은 줄은 그 무렵의 계산서와 한 줄로 합쳐진다", async () => {
    const line = claim({ outcomeId: "a", amount: null, claimedAt: null, paidAt: "2026-12-12", paidAmount: null });
    const got = await read({ outcomes: [outcomeRow({ id: "a" })], invoices: [invoiceRow()], terms: [termsRow({ feeClaims: [line] })] });
    expect(got.claims.map(({ paidOn }) => paidOn)).toEqual(["2026-12-12"]);
    expect(got.unbilled).toEqual([]);
  });

  it("청구할 수 있는 돈이 없으면 청구할 수 없는 돈에라도 붙여 무슨 돈인지 알린다", async () => {
    const got = await read({
      outcomes: [outcomeRow({ policyName: "금액 없는 자금", amount: null })],
      terms: [termsRow({ feeClaims: [claim()] })],
    });
    expect(got.claims[0]!.name).toBe("금액 없는 자금");
  });

  it("계약 1년 밖 · 계약일 모름 · 금액 없음은 청구할 것이 없다", async () => {
    const outside = await read({ outcomes: [outcomeRow({ receivedAt: "2026-03-31" })] });
    const noContract = await read({ outcomes: [outcomeRow()] }, [company({ contractDate: null })]);
    const newCustomer = await read({ outcomes: [outcomeRow()] }, [company({ noSignal: true })]);
    const noAmount = await read({ outcomes: [outcomeRow({ amount: null })] });
    for (const got of [outside, noContract, newCustomer, noAmount]) expect(got.unbilled).toEqual([]);
  });

  it("계약서 판의 환불 기준 밖 종류도 성공보수는 청구한다", async () => {
    const got = await read({
      outcomes: [outcomeRow({ kind: "investment" })],
      terms: [termsRow({ edition: "v1", editionSource: "manual" })],
    });
    expect(got.unbilled).toEqual(["o1"]);
  });

  it("계산서로만 청구해도 청구다", async () => {
    const got = await read({ outcomes: [outcomeRow()], invoices: [invoiceRow()], terms: [termsRow()] });
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toEqual([
      {
        id: "clobe:i1",
        name: "성장 자금",
        claimedOn: "2026-12-11",
        since: "2026-12-11",
        dueOn: null,
        paidOn: null,
        version: 3,
        pairedOutcomeId: "o1",
        money: { grant: null, rate: null, fee: 5_500_000, paid: null },
      },
    ]);
    expect(got.outcomes[0]!.feeOpen).toBe(true);
    // 완납 계산서와 짝지어지면 성공보수가 끝난 것이다.
    const paid = await read({ outcomes: [outcomeRow()], invoices: [invoiceRow({ paidAt: "2026-12-15", paidAmount: won(5_500_000) })], terms: [termsRow()] });
    expect(paid.outcomes[0]!.feeOpen).toBeUndefined();
    // 수령일 · 금액이 비었거나 검토가 필요한 수령 성과도 끝나지 않았다.
    for (const bad of [{ receivedAt: null }, { amount: null }, { needsReview: true }]) {
      const open = await read({ outcomes: [outcomeRow(bad)], terms: [termsRow()] });
      expect(open.outcomes[0]!.feeOpen).toBe(true);
    }
  });

  it("취소 계산서가 있으면 다시 청구 전이다", async () => {
    const cancel = invoiceRow({ id: "i2", reportingDate: "2026-12-12", supplyValue: won(-5_000_000), totalAmount: won(-5_500_000) });
    const got = await read({ outcomes: [outcomeRow()], invoices: [invoiceRow(), cancel] });
    expect(got.unbilled).toEqual(["o1"]);
    expect(got.claims).toEqual([]);
  });

  it("계산서는 그 고객의 사업자번호(별칭 포함)로만 읽는다", async () => {
    const phone = "p:01012345678";
    const got = await read({ outcomes: [outcomeRow()], invoices: [invoiceRow({ bizno: "3456789012" })] }, [
      company({ aliases: ["b:3456789012"] }),
      company({ key: phone }),
      company({ key: "b:0000000000" }),
    ]);
    expect(got.unbilled).toEqual([]);
    expect(got.all.claims.get(phone)).toEqual([]);
    expect(got.tables.clobeFeeInvoice.findMany.mock.calls[0]![0].where).toEqual({ bizno: { in: ["1234567890", "3456789012"] } });
  });
});

describe("성과 번호가 적힌 청구", () => {
  const first = outcomeRow({ id: "a", policyName: "첫 자금", receivedAt: "2026-12-10" });
  const second = outcomeRow({ id: "b", policyName: "둘째 자금", receivedAt: "2026-12-20" });
  const byHand = (over: Partial<ReturnType<typeof claim>> = {}) => ({ ...claim({ id: "hand", claimedAt: "2026-12-23", amount: null, ...over }), outcomeId: "a" });
  const bill = (id: string, on: string) => invoiceRow({ id, reportingDate: on, issueDate: on });
  const nameOf = (got: Awaited<ReturnType<typeof read>>) => Object.fromEntries(got.claims.map((c) => [c.id, c.name]));
  const paidOf = (got: Awaited<ReturnType<typeof read>>) => Object.fromEntries(got.claims.map((c) => [c.id, c.paidOn]));

  it("날짜가 다른 성과에 더 가까워도 적힌 성과의 청구다", async () => {
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [byHand()] })] });
    expect(got.unbilled).toEqual(["b"]);
    expect(nameOf(got)).toEqual({ hand: "첫 자금" });
  });

  it("번호 없는 옛 청구는 남은 성과와 날짜로 짝짓는다", async () => {
    const old = claim({ id: "old", claimedAt: "2026-12-11" });
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [old, byHand()] })] });
    expect(got.unbilled).toEqual([]);
    expect(nameOf(got)).toEqual({ old: "둘째 자금", hand: "첫 자금" });
    // 사람이 고른 짝만 성과 번호를 싣는다. 날짜로 어림한 짝은 정책 단계를 정하지 않는다.
    expect(Object.fromEntries(got.claims.map((c) => [c.id, c.outcomeId]))).toEqual({ old: undefined, hand: "a" });
  });

  it.each([
    ["지워졌으면", [second]],
    ["수령이 아니게 바뀌었으면", [{ ...first, stage: "selected", receivedAt: null }, second]],
  ])("적힌 성과가 %s 다른 성과에 붙지 않는다", async (_, outcomes) => {
    const got = await read({ outcomes, terms: [termsRow({ feeClaims: [byHand()] })] });
    expect(got.unbilled).toEqual(["b"]);
  });

  it("뒤에 들어온 그 청구의 계산서가 다른 성과를 청구한 것으로 만들지 않는다", async () => {
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [byHand()] })], invoices: [bill("i1", "2026-12-23")] });
    expect(got.unbilled).toEqual(["b"]);
    expect(nameOf(got)).toEqual({ "clobe:i1": "첫 자금" });
  });

  it("그 계산서의 입금을 적어도 같다", async () => {
    const paid = claim({ id: "paid", claimedAt: "2026-12-23", amount: 5_500_000, paidAt: "2026-12-24", paidAmount: 5_500_000, invoiceId: "i1" });
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [byHand(), paid] })], invoices: [bill("i1", "2026-12-23")] });
    expect(got.unbilled).toEqual(["b"]);
    expect(paidOf(got)).toEqual({ paid: "2026-12-24" });
  });

  describe("청구한 날을 적은 뒤 그 계산서가 들어오면 청구는 하나다", () => {
    const partly = { paidAmount: won(1_000_000), paidAt: "2026-12-24" };
    const fully = { paidAmount: won(5_500_000), paidAt: "2026-12-24" };
    it.each([
      ["아직 입금 전이면 받을 돈이 한 줄이다", {}, {}, null],
      ["다 들어왔으면 더 확인할 것이 없다", {}, fully, "2026-12-24"],
      ["일부만 들어왔으면 아직 받을 돈이 있다", {}, partly, null],
      ["계산서보다 먼저 적은 입금은 그대로 남는다", { paidAt: "2026-12-22" }, {}, "2026-12-22"],
      ["먼저 입금을 적었어도 일부만 들어왔으면 받을 돈이 있다", { paidAt: "2026-12-22" }, partly, null],
    ])("%s", async (_, hand, money, paidOn) => {
      const terms = [termsRow({ feeClaims: [byHand(hand)] })];
      const got = await read({ outcomes: [first], terms, invoices: [{ ...bill("i1", "2026-12-23"), ...money }] });
      expect(got.unbilled).toEqual([]);
      expect(paidOf(got)).toEqual({ "clobe:i1": paidOn });
    });

    it("적힌 성과가 지워졌어도 한 줄이다", async () => {
      const got = await read({ outcomes: [], terms: [termsRow({ feeClaims: [byHand()] })], invoices: [bill("i1", "2026-12-23")] });
      expect(nameOf(got)).toEqual({ "clobe:i1": "" });
    });
  });

  it("날짜 차이의 합이 같으면 먼저 받은 성과가 먼저 청구한 것이다 — 적힌 차례와 상관없다", async () => {
    const third = { ...second, id: "c", policyName: "셋째 자금", receivedAt: "2026-12-21" };
    const late = claim({ id: "late", claimedAt: "2026-12-24", amount: 3_000_000 });
    const data = { outcomes: [third, second, first], invoices: [bill("i1", "2026-12-22"), bill("i2", "2026-12-23")] };
    const got = await read({ ...data, terms: [termsRow({ feeClaims: [late] })] });
    expect(nameOf(got)).toEqual({ "clobe:i1": "첫 자금", "clobe:i2": "둘째 자금", late: "셋째 자금" });
  });

  it("다른 성과의 계산서가 더 가까우면 그 성과의 청구로 둔다", async () => {
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [byHand()] })], invoices: [bill("i1", "2026-12-21")] });
    expect(got.unbilled).toEqual([]);
    expect(nameOf(got)).toEqual({ hand: "첫 자금", "clobe:i1": "둘째 자금" });
  });

  describe("한 성과의 청구를 적어도 이미 청구한 다른 성과는 다시 청구하지 않는다", () => {
    const a = { ...first, receivedAt: "2026-12-01" };
    const b = (receivedAt: string) => ({ ...second, receivedAt });
    const hand = { ...byHand({ claimedAt: "2026-12-06" }), savedAt: "2026-12-06T03:00:00.000Z" };
    const here = new Date("2026-12-06T00:00:00Z");
    const later = new Date("2026-12-07T00:00:00Z");
    const oldClaim = claim({ id: "old", claimedAt: "2026-12-05", amount: 5_500_000 });
    const paidUp = { paidAmount: won(5_500_000), paidAt: "2026-12-05" };
    it.each([
      ["계산서만 있을 때", "2026-12-03", "2026-12-05", {}, []],
      ["손으로 적은 옛 청구와 계산서가 있을 때", "2026-12-03", "2026-12-05", {}, [oldClaim]],
      ["그 계산서의 입금까지 끝났을 때", "2026-12-03", "2026-12-05", paidUp, []],
      ["그 계산서가 적은 성과의 수령보다 먼저 끊겼을 때", "2026-11-10", "2026-11-28", {}, []],
      ["두 성과를 같은 날 받았을 때", "2026-12-01", "2026-12-05", {}, []],
    ])("%s", async (_, receivedAt, on, money, others) => {
      const terms = [termsRow({ feeClaims: [...others, hand] })];
      const got = await read({ outcomes: [a, b(receivedAt)], terms, invoices: [{ ...bill("i1", on), createdAt: here, ...money }] });
      expect(got.unbilled).toEqual([]);
      expect(nameOf(got)).toEqual({ hand: "첫 자금", [others.length > 0 ? "old" : "clobe:i1"]: "둘째 자금" });
    });

    const typedOld = (on: string) => claim({ id: "old", claimedAt: on, amount: 5_500_000 });
    const paidRow = (on: string) => claim({ id: "paid", claimedAt: on, amount: 5_500_000, paidAt: on, paidAmount: 5_500_000, invoiceId: "i1" });
    it.each([
      ["계산서만 있을 때", {}, []],
      ["그 계산서의 입금까지 끝났을 때", paidUp, []],
      ["작업판에서 그 계산서의 입금을 적었을 때", {}, [paidRow]],
      ["손으로 적은 옛 청구와 계산서가 있을 때", {}, [typedOld]],
    ])("적기 전에 와 있던 계산서로는 어떤 날짜에도 다른 성과의 상태가 바뀌지 않는다 — %s", async (_, money, lines) => {
      const day = (n: number) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);
      const wrong: string[] = [];
      for (const [aOn, bOn, billedOn, claimedOn] of [0, 12, 30].flatMap((x) =>
        [0, 5, 13, 40].flatMap((y) => [3, 12, 14, 33].flatMap((z) => [1, 12, 15, 34, 60].map((w) => [x, y, z, w] as const))),
      )) {
        const outcomes = [{ ...first, receivedAt: day(aOn) }, { ...second, receivedAt: day(bOn) }];
        const invoices = [{ ...bill("i1", day(billedOn)), createdAt: here, ...money }];
        const others = lines.map((make) => make(day(billedOn)));
        const before = await read({ outcomes, terms: [termsRow({ feeClaims: others })], invoices });
        // 청구를 적는 것은 「청구 전」인 성과뿐이다.
        if (!before.unbilled.includes("a")) continue;
        const line = { ...hand, claimedAt: day(claimedOn) };
        const after = await read({ outcomes, terms: [termsRow({ feeClaims: [...others, line] })], invoices });
        const same = isDeepStrictEqual(
          [after.unbilled, nameOf(after), paidOf(after)],
          [before.unbilled.filter((id) => id !== "a"), { ...nameOf(before), hand: "첫 자금" }, { ...paidOf(before), hand: null }],
        );
        if (!same) wrong.push([day(aOn), day(bOn), day(billedOn), day(claimedOn)].join(" "));
      }
      expect(wrong).toEqual([]);
    });

    it("적은 뒤에 들어온 계산서는 하루 먼저 끊겼어도 적은 청구의 것이다", async () => {
      const invoices = [{ ...bill("i1", "2026-12-05"), createdAt: later }];
      const got = await read({ outcomes: [a, b("2026-12-03")], terms: [termsRow({ feeClaims: [hand] })], invoices });
      expect(got.unbilled).toEqual(["b"]);
      expect(nameOf(got)).toEqual({ "clobe:i1": "첫 자금" });
    });

    it("적은 뒤에 들어온 계산서는 작성일을 앞으로 적었어도 끊은 날이 같으면 적은 청구의 것이다", async () => {
      const invoices = [{ ...bill("i1", "2026-11-30"), issueDate: "2026-12-06", createdAt: later }];
      const got = await read({ outcomes: [a, b("2026-12-03")], terms: [termsRow({ feeClaims: [hand] })], invoices });
      expect(got.unbilled).toEqual(["b"]);
      expect(nameOf(got)).toEqual({ "clobe:i1": "첫 자금" });
    });

    it.each([
      ["청구를 적은 뒤에 손으로 적었을 때", "2026-12-07", new Date("2026-12-07T01:00:00Z")],
      ["청구를 적기 전에 손으로 적었을 때", "2026-12-05", new Date("2026-12-06T04:00:00Z")],
    ])("다른 성과 몫으로 손으로 적고 다 받은 청구는 그 계산서가 나중에 들어와도 그 성과의 것이다 — %s", async (_, on, createdAt) => {
      const old = claim({ id: "old", claimedAt: on, amount: 5_500_000, paidAt: on, paidAmount: 5_500_000 });
      const got = await read({
        outcomes: [a, b("2026-12-03")],
        terms: [termsRow({ feeClaims: [old, hand] })],
        invoices: [{ ...bill("i1", on), createdAt }],
      });
      expect(got.unbilled).toEqual([]);
      expect(nameOf(got)).toEqual({ old: "둘째 자금", hand: "첫 자금" });
      expect(paidOf(got)).toEqual({ old: on, hand: null });
    });

    it("손으로 따로 적은 청구는 짝이 없어도 적은 청구를 대신하지 않는다", async () => {
      const old = claim({ id: "old", claimedAt: "2026-12-06", amount: 5_500_000, paidAt: "2026-12-06", paidAmount: 5_500_000 });
      const invoices = [{ ...bill("i1", "2026-12-06"), createdAt: here }];
      const got = await read({ outcomes: [a], terms: [termsRow({ feeClaims: [old, hand] })], invoices });
      expect(paidOf(got)).toEqual({ old: "2026-12-06", hand: null });
    });

    it("적힌 성과가 지워졌으면 뒤에 들어온 계산서는 남은 성과의 것이다", async () => {
      const got = await read({ outcomes: [b("2026-12-03")], terms: [termsRow({ feeClaims: [hand] })], invoices: [{ ...bill("i1", "2026-12-07"), createdAt: later }] });
      expect(got.unbilled).toEqual([]);
      expect(nameOf(got)).toEqual({ hand: "", "clobe:i1": "둘째 자금" });
    });

    it.each([
      ["성과가 하나뿐이면", [a], "첫 자금"],
      ["적힌 성과가 지워졌고 다른 성과도 없으면", [], ""],
    ])("%s 이미 와 있던 더 이른 계산서도 한 줄로 합친다", async (_, outcomes, name) => {
      const got = await read({ outcomes, terms: [termsRow({ feeClaims: [hand] })], invoices: [{ ...bill("i1", "2026-12-05"), createdAt: here }] });
      expect(nameOf(got)).toEqual({ "clobe:i1": name });
    });
  });

  it("같은 날 끊은 계산서 가운데 하나의 입금을 적어도 청구한 성과의 이름은 그대로다", async () => {
    const outcomes = [{ ...first, receivedAt: "2026-12-02" }, { ...second, receivedAt: "2026-12-04" }];
    const invoices = [bill("i1", "2026-12-06"), { ...bill("i2", "2026-12-06"), supplyValue: won(3_000_000), totalAmount: won(3_300_000) }];
    const before = nameOf(await read({ outcomes, invoices }));
    expect(before).toEqual({ "clobe:i1": "첫 자금", "clobe:i2": "둘째 자금" });
    const paid = claim({ id: "a-paid", claimedAt: "2026-12-06", amount: 3_300_000, paidAt: "2026-12-08", paidAmount: 3_300_000, invoiceId: "i2" });
    const after = nameOf(await read({ outcomes, invoices, terms: [termsRow({ feeClaims: [paid] })] }));
    expect(after).toEqual({ "clobe:i1": "첫 자금", "a-paid": "둘째 자금" });
  });

  it.each(["a1", "da", "z9"])("한 성과의 청구를 금액 없이 적어도 손으로 적은 다른 청구와 계산서의 짝은 그대로다 — %s", async (id) => {
    const got = (n: number, on: string) => outcomeRow({ id: `o${n}`, policyName: `자금 ${n}`, receivedAt: on });
    const outcomes = [got(0, "2026-10-20"), got(1, "2026-10-23"), got(2, "2026-10-22"), got(3, "2026-10-24")];
    const invoices = [
      { ...bill("i7", "2026-10-23"), supplyValue: won(2_000_000), totalAmount: won(2_200_000) },
      { ...bill("if", "2026-10-20"), supplyValue: won(2_000_000), totalAmount: won(2_200_000), paidAmount: won(2_200_000), paidAt: "2026-10-23" },
    ];
    const typed = [
      claim({ id: "d9", claimedAt: "2026-10-23", amount: 2_200_000 }),
      claim({ id: "e4", claimedAt: null, amount: 2_000_000 }),
    ];
    const settled = { links: [linkTo("o1")], entries: [entryOf("o1", "2026-11-01")] };
    const before = await read({ outcomes, invoices, ...settled, terms: [termsRow({ feeClaims: typed })] });
    expect(before.unbilled).toContain("o3");
    const line = { ...claim({ id, claimedAt: "2026-11-12", amount: null }), outcomeId: "o3", savedAt: "2026-11-12T03:00:00.000Z" };
    const after = await read({ outcomes, invoices, ...settled, terms: [termsRow({ feeClaims: [...typed, line] })] });
    expect(after.unbilled).toEqual(before.unbilled.filter((id) => id !== "o3"));
  });

  it("계산서가 둘이면 하나씩 붙는다", async () => {
    const invoices = [bill("i1", "2026-12-23"), bill("i2", "2026-12-24")];
    const got = await read({ outcomes: [first, second], terms: [termsRow({ feeClaims: [byHand()] })], invoices });
    expect(got.unbilled).toEqual([]);
  });

  it("한 달 넘게 벌어진 계산서는 그 청구의 것이 아니다", async () => {
    const got = await read({
      outcomes: [first, second],
      terms: [termsRow({ feeClaims: [byHand({ claimedAt: "2026-11-20" })] })],
      invoices: [bill("i1", "2026-12-24")],
    });
    expect(got.unbilled).toEqual([]);
  });
});

describe("청구 줄", () => {
  it("다 받은 청구만 받은 날이 있다", async () => {
    const feeClaims = [
      claim({ id: "full", paidAt: "2026-12-15", paidAmount: 5_000_000 }),
      claim({ id: "part", paidAt: "2026-12-15", paidAmount: 1_000_000 }),
      claim({ id: "dated", paidAt: "2026-12-15", paidAmount: null }),
      claim({ id: "none" }),
      claim({ id: "amount-only", paidAmount: 5_000_000 }),
    ];
    const got = await read({ terms: [termsRow({ feeClaims })] });
    expect(got.claims.map((c) => [c.id, c.paidOn, c.version, c.name])).toEqual([
      ["full", "2026-12-15", 3, ""],
      ["part", null, 3, ""],
      ["dated", "2026-12-15", 3, ""],
      ["none", null, 3, ""],
      ["amount-only", null, 3, ""],
    ]);
  });

  it("계산서를 가리키는 청구는 화면과 같게 그 계산서와 짝이 된다", async () => {
    const feeClaims = [claim({ paidAt: "2026-12-15", paidAmount: 5_500_000, amount: 5_500_000, invoiceId: "own" })];
    const invoices = [invoiceRow({ id: "own", reportingDate: "2026-11-20", issueDate: "2026-11-20" }), invoiceRow({ id: "near" })];
    const got = await read({ terms: [termsRow({ feeClaims })], invoices });
    expect(got.claims.map((c) => c.id)).toEqual(["c1", "clobe:near"]);
  });

  it("일부만 입금된 계산서는 받은 날이 없다", async () => {
    const rows = [
      invoiceRow({ id: "part", paidAmount: won(1_000_000), paidAt: "2026-12-15" }),
      invoiceRow({ id: "full", reportingDate: "2026-12-12", paidAmount: won(5_500_000), paidAt: "2026-12-16" }),
    ];
    const got = await read({ invoices: rows });
    expect(got.claims.map((c) => [c.id, c.paidOn])).toEqual([
      ["clobe:part", null],
      ["clobe:full", "2026-12-16"],
    ]);
  });

  it("금액은 돈 칸에만 있고 할 일 줄에는 없다. 메모와 품목은 어디에도 싣지 않는다", async () => {
    const got = await read({
      outcomes: [outcomeRow({ amount: won(987_654_321) }), outcomeRow({ id: "o2" })],
      terms: [termsRow({ feeRates: { policy: 7.7 }, feeClaims: [claim({ amount: 13_579_246, paidAmount: 2_468_013, paidAt: "2026-12-12", memo: "비밀 메모 글" })] })],
      invoices: [invoiceRow({ totalAmount: won(7_654_321), supplyValue: won(6_958_473), item: "비밀 품목" })],
    });
    expect(got.claims).toHaveLength(2);
    const { outcomes, claims, contract, plans } = got;
    expect(JSON.stringify([outcomes, claims, contract, plans])).not.toContain("비밀");
    const { duties } = buildDuties({ customers: [customerFacts({ outcomes, claims, contract, plans })], loose: null }, CLOCK);
    expect(duties.filter((d) => d.group === "money")).toHaveLength(2);
    const lines = JSON.stringify(duties);
    const withoutMoney = JSON.stringify([outcomes, claims].flat().map((fact) => ({ ...fact, money: null })));
    for (const secret of ["987654321", "13579246", "2468013", "7654321", "6958473", "7.7", "76049383", "비밀"]) {
      expect(lines).not.toContain(secret);
      expect(withoutMoney).not.toContain(secret);
    }
  });

  it.each([
    ["목록이 아님", {}],
    ["빈 값", null],
    ["줄이 깨짐", [claim(), { id: "c2" }]],
    ["금액이 글자", [claim({ amount: "500" })]],
  ])("청구 기록이 깨진(%s) 고객만 못 읽은 것으로 두고 다른 고객은 그대로 낸다", async (_label, feeClaims) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const other = "b:2222222222";
    const { db } = fake({
      outcomes: [outcomeRow(), outcomeRow({ id: "o2", customerKey: other })],
      terms: [termsRow({ feeClaims }), termsRow({ customerKey: other, feeClaims: [claim({ id: "c9", paidAt: null })] })],
    });
    const readers = moneyReaders(db);
    const ctx = context([company(), company({ key: other, name: "다라상회" })]);
    const [claims, outcomes, plans] = await Promise.all([readers.claims(ctx), readers.outcomes(ctx), readers.plans(ctx)]);
    // 답에 없는 고객은 「못 읽음」이 된다. 빈 목록이면 청구가 없는 것처럼 보인다.
    expect([...claims.keys()]).toEqual([other]);
    expect(claims.get(other)).toMatchObject([{ id: "c9" }]);
    expect([...outcomes.keys()]).toEqual([other]);
    expect([...plans.keys()]).toEqual([KEY, other]);
    // 금액 · 메모가 섞일 수 있는 원문은 적지 않는다.
    expect(logged.mock.calls).toEqual([["[policy-duty] 청구 기록 읽기 실패", expect.any(String)]]);
    logged.mockRestore();
  });
});

describe("걸린 돈", () => {
  const rates = (over: Row = {}) => [termsRow({ feeRates: { policy: 5, grant: 10 }, ...over })];
  const moneyOf = async (data: Data, companies?: DutyCompany[]) => {
    const { outcomes, claims } = await read(data, companies);
    return { outcome: outcomes[0]?.money, claims: Object.fromEntries(claims.map((c) => [c.id, c.money])) };
  };

  it("청구할 성과는 약속한 비율로 성공보수를 안다", async () => {
    expect((await moneyOf({ outcomes: [outcomeRow()], terms: rates() })).outcome).toEqual({ grant: 50_000_000, rate: 5, fee: 2_500_000, paid: null });
  });

  it("약속한 비율이 없으면 기본 요율로 어림하지 않는다", async () => {
    const unknown = { grant: 50_000_000, rate: null, fee: null, paid: null };
    expect((await moneyOf({ outcomes: [outcomeRow()] })).outcome).toEqual(unknown);
    expect((await moneyOf({ outcomes: [outcomeRow()], terms: [termsRow({ signedAt: "2026-06-10" })] })).outcome).toEqual(unknown);
  });

  it.each([
    ["선정만 된 지원금", { kind: "grant", stage: "selected", selectedAt: "2026-12-10" }, { grant: 50_000_000, rate: 10, fee: 5_000_000 }],
    ["보증까지 난 자금", { stage: "guaranteed", guaranteedAt: "2026-12-10" }, { grant: 50_000_000, rate: 5, fee: 2_500_000 }],
    ["금액을 아직 모르는 자금", { stage: "guaranteed", amount: null }, { grant: null, rate: 5, fee: null }],
  ])("아직 안 들어온 돈(%s)도 들어오면 받을 성공보수를 안다", async (_, over, money) => {
    const row = outcomeRow({ receivedAt: null, needsReview: true, ...over });
    expect((await moneyOf({ outcomes: [row], terms: rates() })).outcome).toEqual({ ...money, paid: null });
  });

  it.each([
    ["인증", { kind: "cert", amount: null }, {}],
    ["확인이 필요한 수령", { needsReview: true }, {}],
    ["계약 앞에 받은 돈", { receivedAt: "2026-03-01" }, {}],
    ["지금 들어와도 계약 1년이 지난 돈", { stage: "guaranteed", receivedAt: null }, { contractDate: "2025-01-02" }],
  ])("청구할 수 없는 돈(%s)은 성공보수를 말하지 않는다", async (_, over, contract) => {
    const { outcome } = await moneyOf({ outcomes: [outcomeRow(over)], terms: rates() }, [company(contract)]);
    expect(outcome).toMatchObject({ rate: null, fee: null });
  });

  it("정산 줄에 적힌 비율과 금액이 계약 조건보다 먼저다", async () => {
    const tier = (over: Row) => [{ id: "t1", 정산일: "", 총액: "50,000,000", 수령일: "2026-12-10", ...over }];
    const settle = async (over: Row) =>
      (await moneyOf({ outcomes: [outcomeRow()], terms: rates(), links: [linkTo("o1")], entries: [entryOf("o1", "", { tiers: tier(over) })] })).claims["settle:o1"];
    expect(await settle({ 성공보수_수수료율: "3" })).toEqual({ grant: 50_000_000, rate: 3, fee: 1_500_000, paid: null });
    expect(await settle({ 성공보수_수수료율: "3", 매출: "1,650,000" })).toEqual({ grant: 50_000_000, rate: 3, fee: 1_650_000, paid: null });
    expect(await settle({ 성공보수_수수료율: "0" })).toEqual({ grant: 50_000_000, rate: 5, fee: 2_500_000, paid: null });
  });

  it("청구한 금액이 있으면 그 금액이 받을 돈이고, 없으면 고른 성과에서 센다", async () => {
    const claims = [claim({ outcomeId: "o1", amount: 2_000_000 }), claim({ id: "c2", outcomeId: "o2", amount: null })];
    const outcomes = [outcomeRow(), outcomeRow({ id: "o2", amount: won(20_000_000) })];
    expect((await moneyOf({ outcomes, terms: rates({ feeClaims: claims }) })).claims).toEqual({
      c1: { grant: 50_000_000, rate: 5, fee: 2_000_000, paid: null },
      c2: { grant: 20_000_000, rate: 5, fee: 1_000_000, paid: null },
    });
  });

  it("날짜로 짐작한 짝의 금액은 말하지 않는다 — 다른 돈일 수 있다", async () => {
    const got = await moneyOf({ outcomes: [outcomeRow()], terms: rates({ feeClaims: [claim({ amount: null })] }) });
    expect(got.claims).toEqual({ c1: { grant: null, rate: null, fee: null, paid: null } });
  });

  it("먼저 들어온 돈은 아직 받을 돈이 남은 청구에만 있다", async () => {
    const feeClaims = [
      claim({ id: "part", paidAt: "2026-12-15", paidAmount: 1_000_000 }),
      claim({ id: "full", paidAt: "2026-12-15", paidAmount: 5_000_000 }),
      claim({ id: "none", paidAmount: 0 }),
    ];
    const { claims } = await moneyOf({ terms: rates({ feeClaims }) });
    expect(Object.entries(claims).map(([id, money]) => [id, money!.fee, money!.paid])).toEqual([
      ["part", 5_000_000, 1_000_000],
      ["full", 5_000_000, null],
      ["none", 5_000_000, null],
    ]);
  });
});

describe("금액을 적은 청구와 뒤에 들어온 계산서", () => {
  const typed = (over: Row = {}) => claim({ outcomeId: "a", claimedAt: "2026-12-10", savedAt: "2026-12-10T01:00:00Z", ...over });
  const [first, second] = three;
  const after = async (hand: Row, bill: Row) => {
    const got = await read({ outcomes: [first!, second!], terms: [termsRow({ feeClaims: [typed(hand)] })], invoices: [invoiceRow(bill)] });
    return { unbilled: got.unbilled, claims: got.claims.map((c) => [c.id, c.paidOn, c.money!.fee, c.money!.paid]) };
  };
  const bill = { totalAmount: won(5_503_300), supplyValue: won(5_003_000) };

  it.each([
    ["공급가를 만 원 단위로 적은", { amount: 5_000_000 }],
    ["총액을 만 원 단위로 적은", { amount: 5_500_000 }],
  ])("%s 청구는 그 계산서와 한 줄이다", async (_, hand) => {
    expect(await after(hand, bill)).toEqual({ unbilled: ["b"], claims: [["c1", null, hand.amount, null]] });
  });

  it("만 원부터는 다른 돈이고, 그보다 적은 차이는 끝자리를 뗀 같은 돈이다", async () => {
    expect(await after({ amount: 4_993_000 }, bill)).toEqual({
      unbilled: [],
      claims: [
        ["c1", null, 4_993_000, null],
        ["clobe:i1", null, 5_503_300, null],
      ],
    });
    expect((await after({ amount: 4_993_001 }, bill)).claims).toHaveLength(1);
  });

  it("일부만 들어온 만 원 단위 청구는 계산서에 전액이 들어와도 매출 집계와 같게 한 줄로 유지되며 확인을 기다린다", async () => {
    const part = { amount: 5_000_000, paidAt: "2026-12-11", paidAmount: 3_000_000 };
    expect((await after(part, bill)).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
    expect((await after(part, { ...bill, paidAmount: won(3_000_000), paidAt: "2026-12-11" })).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
    expect((await after(part, { ...bill, paidAmount: won(5_503_300), paidAt: "2026-12-20" })).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
  });

  it("다 받은 만 원 단위 청구는 계산서가 늦게 들어와도 한 줄로 끝난 것이다", async () => {
    const full = { amount: 5_000_000, paidAt: "2026-12-11", paidAmount: 5_000_000 };
    expect((await after(full, bill)).claims).toEqual([["c1", "2026-12-11", 5_000_000, null]]);
  });

  it("손으로 일부 입금을 적은 청구는 계산서에 전액이 들어와도 매출 집계와 같게 아직 덜 받은 상태로 남아 확인을 기다린다", async () => {
    const part = { amount: 5_000_000, paidAt: "2026-12-11", paidAmount: 3_000_000 };
    expect((await after(part, {})).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
    expect((await after(part, { paidAmount: won(5_500_000), paidAt: "2026-12-20" })).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
    expect((await after(part, { paidAmount: won(4_000_000), paidAt: "2026-12-20" })).claims).toEqual([["c1", null, 5_000_000, 3_000_000]]);
  });

  it("금액을 적은 청구와 정산 부분 입금은 적기 전부터 다른 성과에 붙어 있던 계산서를 가로채지 않는다", async () => {
    const oldBill = invoiceRow({
      id: "i1",
      reportingDate: "2026-12-05",
      issueDate: "2026-12-05",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(5_500_000),
      paidAt: "2026-12-05",
      createdAt: new Date("2026-12-06T00:00:00Z"),
    });
    for (const amount of [5_000_000, 5_500_000]) {
      const got = await read({
        outcomes: [first!, second!],
        terms: [termsRow({ feeClaims: [typed({ outcomeId: "a", amount })] })],
        invoices: [oldBill],
      });
      expect(got.unbilled).toEqual([]);
      expect(got.claims.map((c) => [c.id, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
        ["c1", null, amount, null],
        ["clobe:i1", "2026-12-05", 5_500_000, null],
      ]);
    }
    const settledPart = typed({ outcomeId: "a", claimedAt: null, amount: 5_000_000, paidAt: "2026-12-10", paidAmount: 1_000_000 });
    const got = await read({
      outcomes: [first!, second!],
      terms: [termsRow({ feeClaims: [settledPart] })],
      invoices: [oldBill],
    });
    expect(got.unbilled).toEqual([]);
    expect(got.claims.map((c) => [c.id, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
      ["c1", null, 5_000_000, 1_000_000],
      ["clobe:i1", "2026-12-05", 5_500_000, null],
    ]);

    // 정산 부분 입금(claimedAt: null) 뒤에 다른 성과의 신규 계산서(createdAt > savedAt)가 와도 가로채지 않는다.
    const newBill = invoiceRow({ id: "i2", reportingDate: "2026-12-11", issueDate: "2026-12-11", createdAt: new Date("2026-12-12T00:00:00Z") });
    const gotNew = await read({
      outcomes: [first!, second!],
      terms: [termsRow({ feeClaims: [settledPart] })],
      invoices: [newBill],
      links: [linkTo("a")],
      entries: [entryOf("a", "")],
    });
    expect(gotNew.unbilled).toEqual([]);
    expect(gotNew.claims.map((c) => [c.id, c.name, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
      ["c1", "첫 자금", null, 5_000_000, 1_000_000],
      ["clobe:i2", "둘째 자금", null, 5_500_000, null],
    ]);

    // 받을 금액을 모르는 A 청구에 일부(40만) 입금 뒤 A 계산서(총액 110만)가 와도 A 와 합쳐져 B 의 미청구 할 일이 남고,
    // 미수금 70만 원(paidOn: null, stakes: 700_000, paid 할 일 1건)이 증발하지 않는다.
    const unknownPart = typed({ outcomeId: "a", claimedAt: "2026-12-10", amount: null, paidAt: "2026-12-10", paidAmount: 400_000 });
    const settledUnknownPart = typed({ outcomeId: "a", claimedAt: null, amount: null, paidAt: "2026-12-10", paidAmount: 400_000 });
    const aBillBase = {
      id: "i-a",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: won(1_000_000),
      totalAmount: won(1_100_000),
      createdAt: new Date("2026-12-12T00:00:00Z"),
    };
    for (const [claimRow, billOver, expectedUnbilled, expectedStakes] of [
      // 경로 (가) 클로브에 동일 일부 입금 40만 반영 (Pass 2B 정확 일치 → 미청구 B 보존, 미수금 70만 유지)
      [unknownPart, { paidAmount: won(400_000), paidAt: "2026-12-11" }, ["b"], { sum: 700_000, known: 1, total: 2 }],
      // 정산 연계(claimedAt: null, amount: null) 일부 입금 40만 + 클로브 동일 일부 입금 40만
      [settledUnknownPart, { paidAmount: won(400_000), paidAt: "2026-12-11" }, ["b"], { sum: 700_000, known: 1, total: 2 }],
    ] as const) {
      const data = {
        outcomes: [first!, second!],
        terms: [termsRow({ feeClaims: [claimRow], feeRates: {} })],
        invoices: [invoiceRow({ ...aBillBase, ...billOver })],
      };
      const readers = moneyReaders(fake(data).db);
      const ctx = context([company()]);
      const gotPart = {
        unbilled: (await readers.outcomes(ctx)).get(KEY)!.filter((o) => o.needsClaim).map((o) => o.id),
        claims: (await readers.claims(ctx)).get(KEY)!,
        stakes: (await readers.stakes(ctx)).get(KEY),
      };
      expect(gotPart.unbilled).toEqual(expectedUnbilled);
      expect(gotPart.claims).toHaveLength(1);
      expect(gotPart.claims[0]).toMatchObject({
        name: "첫 자금",
        paidOn: null,
        money: { fee: 1_100_000, paid: 400_000 },
      });
      expect(gotPart.stakes).toEqual(expectedStakes);
      const { duties } = buildDuties({ customers: [customerFacts({ claims: gotPart.claims })], loose: null }, CLOCK);
      expect(duties.filter((d) => d.kind === "paid")).toHaveLength(1);
    }

    // 5차 [P1 #3]: 미청구 성과 B 가 있고 40만과 금액이 다른 B 의 미입금·부분 입금·완납 계산서 1건만 들어오면
    // effectiveFeeClaimsOf 와 read-money 모두 c1 이 i-b 를 가로채지 않고 B 에 배정한다.
    for (const [bPaid, bPaidOn] of [
      [0, null],
      [2_000_000, null],
      [5_500_000, "2026-12-15"],
    ] as const) {
      const bBillCase = invoiceRow({
        id: "i-b",
        reportingDate: "2026-12-11",
        issueDate: "2026-12-11",
        supplyValue: won(5_000_000),
        totalAmount: won(5_500_000),
        paidAmount: won(bPaid),
        paidAt: bPaid > 0 ? "2026-12-15" : null,
        createdAt: new Date("2026-12-12T00:00:00Z"),
      });
      const r = moneyReaders(
        fake({
          outcomes: [first!, second!],
          terms: [termsRow({ feeClaims: [unknownPart], feeRates: {} })],
          invoices: [bBillCase],
        }).db,
      );
      const c = context([company()]);
      expect((await r.outcomes(c)).get(KEY)!.filter((o) => o.needsClaim)).toEqual([]);
      expect((await r.claims(c)).get(KEY)!.map((one) => [one.id, one.name, one.paidOn, one.money!.fee, one.money!.paid])).toEqual([
        ["c1", "첫 자금", "2026-12-10", null, null],
        ["clobe:i-b", "둘째 자금", bPaidOn, 5_500_000, bPaidOn === null && bPaid > 0 ? bPaid : null],
      ]);
    }

    // 6차 [P1 #4]: effectiveFeeClaimsOf 가 거부한 unknownPartial 쌍(소액 미입금, 선행 완납, 사후 빈 청구 경쟁, 계약일 없음)을
    // pairClaims 가 강제로 합치지 않아 미수금·할 일·타 성과 귀속이 보존된다.
    const cOver = typed({ outcomeId: "a", claimedAt: "2026-12-10", amount: null, paidAt: "2026-12-10", paidAmount: 2_000_000 });
    const smallUnpaid = invoiceRow({ ...aBillBase, id: "i-small", paidAmount: won(0), paidAt: null });
    const rSmall = moneyReaders(fake({ outcomes: [first!], terms: [termsRow({ feeClaims: [cOver], feeRates: {} })], invoices: [smallUnpaid] }).db);
    const cSmall = context([company()]);
    expect((await rSmall.claims(cSmall)).get(KEY)!.map((x) => [x.id, x.paidOn, x.money!.fee])).toEqual([
      ["c1", "2026-12-10", null],
      ["clobe:i-small", null, 1_100_000],
    ]);
    expect((await rSmall.stakes(cSmall)).get(KEY)).toEqual({ sum: 1_100_000, known: 1, total: 1 });

    const oldPaidBill = invoiceRow({
      id: "i-old",
      reportingDate: "2026-12-05",
      issueDate: "2026-12-05",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(5_500_000),
      paidAt: "2026-12-05",
      createdAt: new Date("2026-12-06T00:00:00Z"),
    });
    const rOld = moneyReaders(fake({ outcomes: [first!], terms: [termsRow({ feeClaims: [unknownPart], feeRates: {} })], invoices: [oldPaidBill] }).db);
    expect((await rOld.claims(context([company()]))).get(KEY)!.map((x) => x.id)).toEqual(["c1", "clobe:i-old"]);

    const c2LateBlank = typed({
      id: "c2",
      outcomeId: "b",
      claimedAt: "2026-12-10",
      amount: null,
      paidAt: null,
      paidAmount: null,
      savedAt: "2026-12-11T05:00:00Z",
    });
    const bFullEarly = invoiceRow({
      id: "i-b",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(5_500_000),
      paidAt: "2026-12-11",
      createdAt: new Date("2026-12-11T01:00:00Z"),
    });
    const c1On11 = typed({ outcomeId: "a", claimedAt: "2026-12-11", amount: null, paidAt: "2026-12-11", paidAmount: 400_000, savedAt: "2026-12-10T01:00:00Z" });
    const rCompete = moneyReaders(
      fake({ outcomes: [first!, second!], terms: [termsRow({ feeClaims: [c1On11, c2LateBlank], feeRates: {} })], invoices: [bFullEarly] }).db,
    );
    expect((await rCompete.claims(context([company()]))).get(KEY)!.map((x) => [x.id, x.name, x.paidOn])).toEqual([
      ["c1", "첫 자금", "2026-12-11"],
      ["clobe:i-b", "둘째 자금", "2026-12-11"],
    ]);

    const noContractCo = company({ contractDate: null });
    const bUnpaid = invoiceRow({
      id: "i-b",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(0),
      paidAt: null,
      createdAt: new Date("2026-12-12T00:00:00Z"),
    });
    const rNoContract = moneyReaders(
      fake({ outcomes: [first!, second!], terms: [termsRow({ feeClaims: [unknownPart], feeRates: {} })], invoices: [bUnpaid] }).db,
    );
    const cNoContract = context([noContractCo]);
    expect((await rNoContract.claims(cNoContract)).get(KEY)!.map((x) => [x.id, x.name, x.money!.fee, x.money!.paid])).toEqual([
      ["c1", "첫 자금", null, null],
      ["clobe:i-b", "둘째 자금", 5_500_000, null],
    ]);
    expect((await rNoContract.stakes(cNoContract)).get(KEY)).toEqual({ sum: 5_500_000, known: 1, total: 1 });

    // 단일 성과에서도 Pass 2B(40만 정확 일치)만 합쳐지고, 금액이 다른 계산서(0·30·70·110만)는 effectiveFeeClaimsOf 와 같게 분리 유지된다.
    for (const claimRow of [unknownPart, settledUnknownPart]) {
      const exactSingle = moneyReaders(
        fake({
          outcomes: [first!],
          terms: [termsRow({ feeClaims: [claimRow], feeRates: {} })],
          invoices: [invoiceRow({ ...aBillBase, paidAmount: won(400_000), paidAt: "2026-12-15" })],
        }).db,
      );
      const cExact = context([company()]);
      const exactList = (await exactSingle.claims(cExact)).get(KEY)!;
      expect(exactList).toHaveLength(1);
      expect(exactList[0]).toMatchObject({ paidOn: null, money: { fee: 1_100_000, paid: 400_000 } });
      expect((await exactSingle.stakes(cExact)).get(KEY)).toEqual({ sum: 700_000, known: 1, total: 1 });

      for (const invPaid of [0, 300_000, 700_000, 1_100_000]) {
        const diffSingle = moneyReaders(
          fake({
            outcomes: [first!],
            terms: [termsRow({ feeClaims: [claimRow], feeRates: {} })],
            invoices: [invoiceRow({ ...aBillBase, paidAmount: won(invPaid), paidAt: invPaid > 0 ? "2026-12-15" : null })],
          }).db,
        );
        const diffList = (await diffSingle.claims(context([company()]))).get(KEY)!;
        expect(diffList.map((x) => x.id)).toEqual(["c1", "clobe:i-a"]);
      }
    }

    // 사례 B: A 계산서(40만 일치)와 B 완납 계산서(550만)가 함께 들어오면 A 는 70만 미수, B 는 완납으로 바르게 갈린다.
    const bFullBill = invoiceRow({
      id: "i-b",
      reportingDate: "2026-12-11",
      issueDate: "2026-12-11",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(5_500_000),
      paidAt: "2026-12-15",
      createdAt: new Date("2026-12-12T00:00:00Z"),
    });
    const caseB1 = moneyReaders(
      fake({
        outcomes: [first!, second!],
        terms: [termsRow({ feeClaims: [unknownPart], feeRates: {} })],
        invoices: [invoiceRow({ ...aBillBase, paidAmount: won(400_000), paidAt: "2026-12-11" }), bFullBill],
      }).db,
    );
    const ctxB1 = context([company()]);
    expect((await caseB1.outcomes(ctxB1)).get(KEY)!.filter((o) => o.needsClaim)).toEqual([]);
    expect((await caseB1.claims(ctxB1)).get(KEY)!.map((c) => [c.name, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
      ["첫 자금", null, 1_100_000, 400_000],
      ["둘째 자금", "2026-12-15", 5_500_000, null],
    ]);
    expect((await caseB1.stakes(ctxB1)).get(KEY)).toEqual({ sum: 700_000, known: 1, total: 1 });

    // 사례 B 괄호: i-a 없이 미청구 성과 B 와 완납 계산서 i-b(550만)만 있으면 i-b 는 B 에 붙어 중복 청구 할 일이 열리지 않는다.
    const caseB2 = moneyReaders(
      fake({
        outcomes: [first!, second!],
        terms: [termsRow({ feeClaims: [unknownPart], feeRates: {} })],
        invoices: [bFullBill],
      }).db,
    );
    const ctxB2 = context([company()]);
    expect((await caseB2.outcomes(ctxB2)).get(KEY)!.filter((o) => o.needsClaim)).toEqual([]);
    expect((await caseB2.claims(ctxB2)).get(KEY)!.map((c) => [c.name, c.paidOn, c.money!.fee])).toEqual([
      ["첫 자금", "2026-12-10", null],
      ["둘째 자금", "2026-12-15", 5_500_000],
    ]);

    // 9차 [P1]: effectiveFeeClaimsOf Pass 2A 가 거부한 금액 확정 청구(amount !== null)는 단일 성과 환경에서도
    // 선행 완납 계산서(createdAt < savedAt)나 타 invoiceId 완납 청구와 awaitingCost 에서 강제 합병되지 않는다.
    const prePaidBill = invoiceRow({
      id: "i1",
      reportingDate: "2026-12-05",
      issueDate: "2026-12-05",
      supplyValue: won(5_000_000),
      totalAmount: won(5_500_000),
      paidAmount: won(5_500_000),
      paidAt: "2026-12-05",
      createdAt: new Date("2026-12-06T00:00:00Z"),
    });
    const c1Part = typed({ outcomeId: "a", claimedAt: "2026-12-10", amount: 5_000_000, paidAt: "2026-12-10", paidAmount: 3_000_000 });
    const c1Unpaid = typed({ outcomeId: "a", claimedAt: "2026-12-10", amount: 5_000_000, paidAt: null, paidAmount: null });
    for (const [cRow, expPaid, expStake] of [
      [c1Part, 3_000_000, { sum: 2_000_000, known: 1, total: 1 }],
      [c1Unpaid, null, { sum: 5_000_000, known: 1, total: 1 }],
    ] as const) {
      const rPre = moneyReaders(fake({ outcomes: [first!], terms: [termsRow({ feeClaims: [cRow], feeRates: {} })], invoices: [prePaidBill] }).db);
      const ctxPre = context([company()]);
      expect((await rPre.claims(ctxPre)).get(KEY)!.map((c) => [c.id, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
        ["c1", null, 5_000_000, expPaid],
        ["clobe:i1", "2026-12-05", 5_500_000, null],
      ]);
      expect((await rPre.stakes(ctxPre)).get(KEY)).toEqual(expStake);
    }

    const pI1 = claim({ id: "p-i1", claimedAt: "2026-12-05", amount: 5_500_000, paidAt: "2026-12-08", paidAmount: 5_500_000, invoiceId: "i1" });
    const rOwned = moneyReaders(fake({ outcomes: [first!], terms: [termsRow({ feeClaims: [pI1, c1Part], feeRates: {} })], invoices: [prePaidBill] }).db);
    const ctxOwned = context([company()]);
    expect((await rOwned.claims(ctxOwned)).get(KEY)!.map((c) => [c.id, c.paidOn, c.money!.fee, c.money!.paid])).toEqual([
      ["p-i1", "2026-12-08", 5_500_000, null],
      ["c1", null, 5_000_000, 3_000_000],
    ]);
    expect((await rOwned.stakes(ctxOwned)).get(KEY)).toEqual({ sum: 2_000_000, known: 1, total: 1 });
  });

  it("계산서 줄과 계산서 연동 청구의 판 번호는 계약 조건 판이나 계산서 입금액이 바뀌면 달라진다", async () => {
    const vClobe0 = (await read({ outcomes: [first!], invoices: [invoiceRow()], terms: [termsRow({ version: 1 })] })).claims[0]!.version;
    const vClobeTerms = (await read({ outcomes: [first!], invoices: [invoiceRow()], terms: [termsRow({ version: 2 })] })).claims[0]!.version;
    const vClobePaid = (await read({ outcomes: [first!], invoices: [invoiceRow({ paidAmount: won(3_000_000), paidAt: "2026-12-20" })], terms: [termsRow({ version: 1 })] })).claims[0]!.version;
    expect(vClobeTerms).not.toBe(vClobe0);
    expect(vClobePaid).not.toBe(vClobe0);

    const linked = typed({ amount: 5_000_000, invoiceId: "i1" });
    const vManual0 = (await read({ outcomes: [first!], invoices: [invoiceRow()], terms: [termsRow({ version: 1, feeClaims: [linked] })] })).claims[0]!.version;
    const vManualPaid = (await read({ outcomes: [first!], invoices: [invoiceRow({ paidAmount: won(3_000_000), paidAt: "2026-12-20" })], terms: [termsRow({ version: 1, feeClaims: [linked] })] })).claims[0]!.version;
    expect(vManualPaid).not.toBe(vManual0);
  });
});

describe("고객마다 걸린 성공보수", () => {
  const TERMS = termsRow({ feeRates: { policy: 10, grant: 20 } });
  const pending = (id: string, stage: string, over: Row = {}): Row => outcomeRow({ id, stage, receivedAt: null, ...over });

  async function stakes(data: Data, companies: DutyCompany[] = [company()]) {
    return Object.fromEntries(await moneyReaders(fake(data).db).stakes(context(companies)));
  }
  const stake = async (data: Data) => (await stakes({ terms: [TERMS], ...data }))[KEY];

  it("아직 안 들어온 지원금은 약속한 비율로 세고, 금액을 모르는 정책은 수에만 든다", async () => {
    const outcomes = [
      pending("a", "applied"),
      pending("b", "selected", { kind: "grant", amount: won(10_000_000) }),
      pending("c", "guaranteed", { kind: "guarantee", amount: null }),
    ];
    expect(await stake({ outcomes })).toEqual({ sum: 7_000_000, known: 2, total: 3 });
  });

  it("약속한 비율을 모르면 기본 요율로 어림하지 않는다", async () => {
    expect(await stake({ outcomes: [pending("a", "applied")], terms: [termsRow()] })).toEqual({ sum: 0, known: 0, total: 1 });
  });

  it("떨어진 정책 · 돈이 걸리지 않은 종류 · 확인이 필요한 돈 · 계약 밖의 돈은 세지 않는다", async () => {
    const outcomes = [
      pending("a", "failed", { failedAt: "2026-12-10" }),
      pending("b", "applied", { kind: "cert" }),
      pending("c", "selected", { kind: "other" }),
      outcomeRow({ id: "d", needsReview: true }),
      outcomeRow({ id: "e", receivedAt: "2025-01-10" }),
    ];
    expect(await stake({ outcomes })).toBeUndefined();
  });

  it("들어온 지원금은 청구하기 전에도, 청구한 뒤에도 한 번만 센다", async () => {
    const outcomes = [outcomeRow({ id: "a" })];
    const billed = (over: Row) => [termsRow({ feeRates: { policy: 10 }, feeClaims: [claim({ outcomeId: "a", ...over })] })];
    expect(await stake({ outcomes })).toEqual({ sum: 5_000_000, known: 1, total: 1 });
    expect(await stake({ outcomes, terms: billed({ amount: 4_000_000 }) })).toEqual({ sum: 4_000_000, known: 1, total: 1 });
    expect(await stake({ outcomes, terms: billed({ paidAt: "2026-12-15" }) })).toBeUndefined();
  });

  it("먼저 청구한 정책은 지원금이 아직 안 들어왔어도 한 번만 센다", async () => {
    const terms = [termsRow({ feeRates: { policy: 10 }, feeClaims: [claim({ outcomeId: "a", amount: 3_000_000 })] })];
    expect(await stake({ outcomes: [pending("a", "selected")], terms })).toEqual({ sum: 3_000_000, known: 1, total: 1 });
  });

  it("일부만 들어온 청구는 남은 금액만 센다", async () => {
    const terms = [termsRow({ feeClaims: [claim({ paidAt: "2026-12-15", paidAmount: 2_000_000 })] })];
    expect(await stake({ terms })).toEqual({ sum: 3_000_000, known: 1, total: 1 });
  });

  it("받을 금액보다 많이 들어온 줄이 다른 정책의 돈을 깎지 않는다", async () => {
    const feeClaims = [claim({ paidAmount: 9_000_000 }), claim({ id: "c2", amount: 1_000_000 })];
    expect(await stake({ terms: [termsRow({ feeClaims })] })).toEqual({ sum: 1_000_000, known: 2, total: 2 });
  });

  it("한 정책을 나눠 청구하면 정책은 하나이고, 한쪽 금액을 모르면 그 정책의 금액은 모르는 것이다", async () => {
    const outcomes = [outcomeRow({ id: "a" })];
    const split = (second: Row) => [
      termsRow({ feeClaims: [claim({ outcomeId: "a", amount: 2_000_000 }), claim({ id: "c2", outcomeId: "a", ...second })] }),
    ];
    expect(await stake({ outcomes, terms: split({ amount: 1_000_000 }) })).toEqual({ sum: 3_000_000, known: 1, total: 1 });
    expect(await stake({ outcomes, terms: split({ amount: null }) })).toEqual({ sum: 0, known: 0, total: 1 });
  });

  it("나눠 청구한 정책의 금액 빈 청구에 그 정책의 성공보수를 통째로 싣지 않는다", async () => {
    const outcomes = [outcomeRow({ id: "a" })];
    const first = claim({ outcomeId: "a", amount: 2_000_000, paidAt: "2026-12-15" });
    const terms = [termsRow({ feeRates: { policy: 10 }, feeClaims: [first, claim({ id: "c2", outcomeId: "a", amount: null })] })];
    expect(await stake({ outcomes, terms })).toEqual({ sum: 0, known: 0, total: 1 });
    const claims = (await moneyReaders(fake({ outcomes, terms }).db).claims(context([company()]))).get(KEY)!;
    expect(claims.map(({ id, money }) => [id, money])).toEqual([
      ["c1", { grant: 50_000_000, rate: 10, fee: 2_000_000, paid: null }],
      ["c2", { grant: 50_000_000, rate: 10, fee: null, paid: null }],
    ]);
  });

  it("정산에 이어진 성과는 성공보수가 들어올 때까지 센다", async () => {
    const outcomes = [outcomeRow({ id: "a" })];
    const links = [linkTo("a")];
    expect(await stake({ outcomes, links, entries: [entryOf("a", "")] })).toEqual({ sum: 5_000_000, known: 1, total: 1 });
    expect(await stake({ outcomes, links, entries: [entryOf("a", "2026-12-20")] })).toBeUndefined();
  });

  it("기록이 깨진 고객만 빠지고 다른 고객은 그대로 센다. 한 고객의 표는 한 번만 묻는다", async () => {
    const OTHER = "b:2222222222";
    const data: Data = {
      outcomes: [pending("a", "applied"), pending("b", "applied", { customerKey: OTHER })],
      terms: [TERMS, termsRow({ customerKey: OTHER, feeRates: { policy: 10 }, feeClaims: "깨짐" })],
    };
    const { db, tables } = fake(data);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const got = await moneyReaders(db).stakes(context([company(), company({ key: OTHER })]));
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
    expect([...got]).toEqual([[KEY, { sum: 5_000_000, known: 1, total: 1 }]]);
    expect(tables.customerOutcome.findMany).toHaveBeenCalledTimes(1);
    expect(tables.consultingPlan.findMany).not.toHaveBeenCalled();
  });

  it("성과를 못 읽으면 0원으로 답하지 않고 던진다", async () => {
    const { db, tables } = fake({ terms: [TERMS] });
    tables.customerOutcome.findMany.mockRejectedValueOnce(new Error("끊김"));
    await expect(moneyReaders(db).stakes(context([company()]))).rejects.toThrow("끊김");
  });
});

describe("계약 · 계획", () => {
  it.each([
    ["계약일", "2026-04-01", [], true],
    ["서명일", null, [termsRow({ signedAt: "2026-04-01" })], true],
    ["전자서명 문서", null, [termsRow({ modusignDocumentId: "doc" })], true],
    ["조건 줄만", null, [termsRow()], false],
    ["아무것도 없음", null, [], false],
  ])("계약 근거: %s", async (_label, contractDate, terms, hasBasis) => {
    expect((await read({ terms }, [company({ contractDate })])).contract).toEqual({ hasBasis, paidBeforeOn: null });
  });

  it("조건 줄은 성과 탭처럼 본 열쇠의 것을, 없으면 옛 열쇠의 것을 본다", async () => {
    const old = termsRow({ customerKey: "b:9999999999", signedAt: "2026-04-01", feeClaims: [claim()] });
    const target = () => [company({ aliases: ["b:9999999999"], contractDate: null })];
    const moved = await read({ outcomes: [outcomeRow()], terms: [old] }, target());
    expect(moved.contract).toEqual({ hasBasis: true, paidBeforeOn: null });
    expect(moved.outcomes).toMatchObject([{ needsClaim: false }]);
    expect((await read({ terms: [old, termsRow()] }, target())).contract).toEqual({ hasBasis: false, paidBeforeOn: null });
  });

  it("전화번호를 함께 쓰는 다른 업체의 계약 조건은 어느 쪽에도 붙이지 않는다", async () => {
    const phone = "p:01011112222";
    const { db, tables } = fake({ terms: [termsRow({ customerKey: phone, signedAt: "2026-04-01", feeClaims: [claim()] })] });
    const readers = moneyReaders(db);
    const ctx = context([
      company({ aliases: [phone], contractDate: null }),
      company({ key: "b:2222222222", name: "다라상회", aliases: [phone], contractDate: null }),
    ]);
    expect([...(await readers.contract(ctx)).values()]).toEqual([
      { hasBasis: false, paidBeforeOn: null },
      { hasBasis: false, paidBeforeOn: null },
    ]);
    expect([...(await readers.claims(ctx)).values()]).toEqual([[], []]);
    expect(JSON.stringify(tables.customerContractTerms.findMany.mock.calls)).not.toContain(phone);
  });

  it("확정 전 계획만, 한국 날짜로 나온다", async () => {
    const got = await read({ plans: [planRow(), planRow({ id: "n2", status: "confirmed" })] });
    expect(got.plans).toEqual([{ id: "n1", name: "컨설팅 계획", madeOn: "2026-12-14", version: 0 }]);
    expect(got.tables.consultingPlan.findMany.mock.calls[0]![0].where).toEqual({ customerKey: { in: [KEY] }, status: "draft" });
  });

  it("전화번호 고객은 상호가 같은 계획만 받는다", async () => {
    const phone = "p:01012345678";
    const got = await read({ plans: [planRow({ customerKey: phone, companyName: "다라상회" })] }, [company({ key: phone })]);
    expect(got.plans).toEqual([]);
  });
});

describe("읽기 실패", () => {
  it("성과를 못 읽으면 성과 · 청구만 실패한다", async () => {
    const { db, tables } = fake({ plans: [planRow()] });
    tables.customerOutcome.findMany.mockRejectedValue(new Error("끊김"));
    const readers = moneyReaders(db);
    const ctx = context([company()]);
    await expect(readers.outcomes(ctx)).rejects.toThrow("끊김");
    await expect(readers.claims(ctx)).rejects.toThrow("끊김");
    expect((await readers.contract(ctx)).get(KEY)).toEqual({ hasBasis: true });
    expect((await readers.plans(ctx)).get(KEY)).toHaveLength(1);
  });

  it("고객이 없으면 묻지 않는다", async () => {
    const { db, tables } = fake({});
    const readers = moneyReaders(db);
    const ctx = context([]);
    for (const reader of Object.values(readers)) expect(await reader(ctx)).toEqual(new Map());
    for (const one of Object.values(tables)) expect(one.findMany).not.toHaveBeenCalled();
  });
});

describe("할 일까지", () => {
  const dutiesOf = async (data: Data) => {
    const got = await read(data);
    const { outcomes, claims, contract, plans } = got;
    return buildDuties({ customers: [customerFacts({ outcomes, claims, contract, plans })], loose: null }, CLOCK).duties;
  };

  it("청구 안 한 수령은 「계산서 청구」, 안 받은 청구는 「입금 확인」", async () => {
    const duties = await dutiesOf({ outcomes: three, terms: [termsRow({ feeClaims: [claim({ claimedAt: "2026-12-11" })] })] });
    expect(duties.filter((d) => d.kind === "invoice").map((d) => d.ref?.id)).toHaveLength(2);
    expect(duties.filter((d) => d.kind === "paid")).toMatchObject([{ ref: { kind: "claim", id: "c1" } }]);
  });

  it.each([
    ["인증", { kind: "cert", amount: null }, []],
    ["금액에 0 을 적은 기타", { kind: "other", amount: won(0) }, []],
    ["금액을 안 적은 기타", { kind: "other", amount: null }, ["contract", "received"]],
    ["금액을 적은 기타", { kind: "other", amount: won(3_000_000) }, ["contract", "received"]],
    ["무상지원금", { kind: "grant", amount: null }, ["contract", "received"]],
    ["금액에 0 을 적은 무상지원금", { kind: "grant", amount: won(0) }, ["contract", "received"]],
    ["정책자금", { kind: "fund", amount: null }, ["contract"]],
  ])("선정된 %s 에 남는 돈 할 일", async (_, over, kinds) => {
    const duties = await dutiesOf({ outcomes: [outcomeRow({ stage: "selected", selectedAt: "2026-12-10", receivedAt: null, ...over })] });
    expect(duties.filter((d) => d.group === "money").map((d) => d.kind)).toEqual(kinds);
  });

  it("이미 수령 완료로 적힌 인증은 할 일도 저장된 단계도 그대로다", async () => {
    const got = await read({ outcomes: [outcomeRow({ kind: "cert", amount: null })] });
    expect(got.outcomes).toMatchObject([{ stage: "received", receivedOn: "2026-12-10", needsClaim: false }]);
    expect(await dutiesOf({ outcomes: [outcomeRow({ kind: "cert", amount: null })] }).then((all) => all.filter((d) => d.group === "money"))).toEqual([]);
  });

  it("신청만 한 기록은 「결과 확인」", async () => {
    const duties = await dutiesOf({ outcomes: [outcomeRow({ stage: "applied", appliedAt: "2026-12-01", receivedAt: null })] });
    expect(duties.filter((d) => d.kind === "review")).toMatchObject([{ reason: "applied_waiting", ref: { kind: "outcome", id: "o1" } }]);
  });
});

describe("정산에 이어졌지만 성공보수가 안 들어온 성과", () => {
  const linked = (paid: unknown, over: Data = {}) =>
    read({ outcomes: [outcomeRow()], links: [linkTo("o1")], entries: [entryOf("o1", paid)], ...over });

  it.each([[""], [null], [undefined], ["  "], ["미정"], ["1월 말 예정"], ["2026.12.15"]])("성공보수 수금일이 비어 있으면(%j) 청구가 아니라 입금 확인으로 나온다", async (paid) => {
    const got = await linked(paid);
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toEqual([
      {
        id: "settle:o1",
        name: "성장 자금",
        claimedOn: null,
        since: "2026-12-10",
        dueOn: null,
        paidOn: null,
        version: 1,
        unsettled: { outcomeId: "o1", receivedOn: "2026-12-10" },
        money: { grant: 50_000_000, rate: null, fee: null, paid: null },
      },
    ]);
  });

  it("차수 목록이 글자로 저장돼 있어도 같다", async () => {
    const text = (paid: string) => [entryOf("o1", "", { tiers: JSON.stringify([{ id: "t1", 정산일: paid }]) })];
    expect((await linked("", { entries: text("") })).claims).toHaveLength(1);
    expect((await linked("", { entries: text("2026-12-15") })).claims).toEqual([]);
  });

  it("수금일이 아직 오지 않은 날이면 그날 입금을 확인한다", async () => {
    expect((await linked("2027-01-08")).claims).toMatchObject([{ id: "settle:o1", dueOn: "2027-01-08", paidOn: null }]);
    expect((await linked(TODAY)).claims).toEqual([]);
  });

  it.each([
    ["그날", TODAY, "2026-12-22T14:59:59.000Z"],
    ["지난 뒤", "2026-12-20", "2026-12-10T01:00:00.000Z"],
  ])("미리 적어 둔 수금일은 %s에도 사람이 확인할 때까지 남는다", async (_label, on, writtenAt) => {
    const got = await linked(on, { entries: [entryOf("o1", on, { updatedAt: new Date(writtenAt) })] });
    expect(got.claims).toMatchObject([{ id: "settle:o1", dueOn: on, paidOn: null }]);
    expect(got.unbilled).toEqual([]);
  });

  it("받은 날 한국 시각으로 적은 수금일은 받은 것이다", async () => {
    const entries = [entryOf("o1", "2026-12-20", { updatedAt: new Date("2026-12-19T15:00:00.000Z") })];
    expect((await linked("", { entries })).claims).toEqual([]);
  });

  it("해제 표시가 붙은 이음이어도 받은 날이 적혀 있으면 끝난 돈이다 — 다시 청구하지 않는다", async () => {
    const links = [linkTo("o1", { status: "flagged" })];
    const got = await linked("2026-12-15", { links });
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toEqual([]);
    const early = [entryOf("o1", "2026-12-20", { updatedAt: new Date("2026-12-10T01:00:00.000Z") })];
    expect((await linked("", { links, entries: early })).unbilled).toEqual(["o1"]);
  });

  it.each([
    ["수금일이 빈 채 해제 표시가 붙은 이음", { links: [linkTo("o1", { status: "flagged" })], entries: [entryOf("o1", "")] }],
    ["차수가 지워진 이음", { entries: [entryOf("o1", "", { tiers: [{ id: "t2", 정산일: "2026-12-15" }] })] }],
    ["차수가 하나도 없는 줄", { entries: [entryOf("o1", "", { tiers: null })] }],
    ["차수 칸이 빈칸 글자인 줄", { entries: [entryOf("o1", "", { tiers: "  " })] }],
    ["정산 줄이 지워진 이음", { entries: [] }],
  ])("%s은 이어지지 않은 성과다 — 청구할 일로 나온다", async (_label, over) => {
    const got = await linked("2026-12-15", over);
    expect(got.unbilled).toEqual(["o1"]);
    expect(got.claims).toEqual([]);
  });

  it("같은 정산 줄의 다른 차수가 들어왔어도 제 차수만 본다", async () => {
    const tiers = [{ id: "t1", 정산일: "" }, { id: "t2", 정산일: "2026-12-15" }];
    const got = await read({
      outcomes: [outcomeRow({ id: "a" }), outcomeRow({ id: "b" })],
      links: [linkTo("a", { entryId: "e" }), linkTo("b", { entryId: "e", tierId: "t2" })],
      entries: [entryOf("a", "", { id: "e", tiers })],
    });
    expect(got.claims.map((c) => c.id)).toEqual(["settle:a"]);
    expect(got.unbilled).toEqual([]);
  });

  it("이음에 해제 표시가 붙은 성과만 청구할 일로 나오고 같은 정산 줄의 다른 성과는 그대로다", async () => {
    const got = await read({
      outcomes: [outcomeRow({ id: "a" }), outcomeRow({ id: "b" })],
      links: [linkTo("a", { entryId: "e" }), linkTo("b", { entryId: "e", tierId: "t2", status: "flagged" })],
      entries: [entryOf("a", "", { id: "e", tiers: [{ id: "t1", 정산일: "" }, { id: "t2", 정산일: "" }] })],
    });
    expect(got.claims.map((c) => c.id)).toEqual(["settle:a"]);
    expect(got.unbilled).toEqual(["b"]);
  });

  it("인증 · 확인 필요 · 계약 밖의 돈은 이어져 있어도 나오지 않는다", async () => {
    for (const over of [{ kind: "cert" }, { needsReview: true }, { receivedAt: "2025-01-01" }, { stage: "guaranteed" }]) {
      expect((await linked("", { outcomes: [outcomeRow(over)] })).claims, JSON.stringify(over)).toEqual([]);
    }
  });

  it("이미 청구 줄이 있으면 그 줄 하나가 입금 확인을 맡는다", async () => {
    const got = await linked("", { terms: [termsRow({ feeClaims: [claim({ outcomeId: "o1" })] })] });
    expect(got.claims.map((c) => [c.id, c.paidOn])).toEqual([["c1", null]]);
    const byDate = await linked("", { terms: [termsRow({ feeClaims: [claim()] })] });
    expect(byDate.claims.map((c) => [c.id, c.name])).toEqual([["c1", "성장 자금"]]);
  });

  it("성과 쪽에 입금한 날이 적히면 끝난다", async () => {
    const paid = claim({ claimedAt: null, amount: null, paidAt: "2026-12-20", outcomeId: "o1" });
    const got = await linked("", { terms: [termsRow({ feeClaims: [paid] })] });
    expect(got.claims.map((c) => c.paidOn)).toEqual(["2026-12-20"]);
    expect(got.unbilled).toEqual([]);
  });

  it("성과를 골라 청구한 줄은 정산에서 받은 날 함께 끝난다", async () => {
    const terms = [termsRow({ feeClaims: [claim({ outcomeId: "o1" })] })];
    expect((await linked("2026-12-18", { terms })).claims.map((c) => c.paidOn)).toEqual(["2026-12-18"]);
    // 날짜로만 짝지은 청구는 다른 돈일 수 있어 그대로 둔다.
    const guessed = [termsRow({ feeClaims: [claim()] })];
    expect((await linked("2026-12-18", { terms: guessed })).claims.map((c) => c.paidOn)).toEqual([null]);
  });

  it("고른 성과의 계산서가 뒤에 들어왔어도 정산에서 받은 날 끝난다", async () => {
    const terms = [termsRow({ feeClaims: [claim({ amount: null, outcomeId: "o1", savedAt: "2026-12-11T00:00:00Z" })] })];
    const got = await linked("2026-12-18", { terms, invoices: [invoiceRow()] });
    expect(got.claims.map((c) => [c.id, c.paidOn])).toEqual([["clobe:i1", "2026-12-18"]]);
  });

  it("청구 기록이나 성과가 바뀌면 판 번호가 바뀐다", async () => {
    const version = async (over: Data) => (await linked("", over)).claims[0]!.version;
    expect(await version({})).toBe(1);
    expect(await version({ outcomes: [outcomeRow({ version: 2 })] })).toBe(2);
    expect(await version({ terms: [termsRow({ version: 5 })] })).toBe(6);
  });

  it.each([["{깨진 글"], [{ id: "t1" }], [["글자"]]])("정산 칸이 깨진 고객(%j)만 못 읽음이고 다른 고객은 그대로 나온다", async (tiers) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const other = company({ key: "b:2222222222" });
    const got = await read(
      {
        outcomes: [outcomeRow(), outcomeRow({ id: "x", customerKey: "b:2222222222" })],
        links: [linkTo("o1"), linkTo("x")],
        entries: [entryOf("o1", "", { tiers }), entryOf("x", "")],
      },
      [other, company()],
    );
    expect(got.claims.map((c) => c.id)).toEqual(["settle:x"]);
    expect(got.all.claims.has(KEY)).toBe(false);
    expect(got.all.outcomes.has(KEY)).toBe(false);
    expect(error).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.mock.calls)).not.toContain("깨진 글");
    error.mockRestore();
  });

  it("이어진 정산 줄의 차수만 한 번 묻고, 지운 줄과 합친 줄은 뺀다", async () => {
    const got = await read({
      outcomes: [outcomeRow({ id: "a" }), outcomeRow({ id: "b" }), outcomeRow({ id: "c" })],
      links: [linkTo("a", { entryId: "e" }), linkTo("b", { entryId: "e" }), linkTo("c", { status: "flagged" })],
      entries: [entryOf("a", "", { id: "e" })],
    });
    const tierCalls = ({ $queryRawUnsafe }: typeof got) => $queryRawUnsafe.mock.calls.filter(([query]) => query.includes('"id" = ANY('));
    expect(tierCalls(got)).toHaveLength(1);
    const [query, ids] = tierCalls(got)[0]!;
    expect(ids).toEqual(["e", "e-c"]);
    expect(query).toMatch(/^\s*SELECT/);
    for (const column of ['"updatedAt"', "_deletedAt", "_mergedInto"]) expect(query).toContain(column);
    expect(tierCalls(await read({ outcomes: [outcomeRow()] }))).toHaveLength(0);
  });
});

describe("성과와 이어지지 않은 정산", () => {
  const BIZNO = "1234567890";
  const tier = (over: Row = {}): Row => ({ id: "t1", 총액: 50_000_000, 수령일: "2026-12-10", 정산일: "2026-12-12", 매출: 5_000_000, ...over });
  const sheet = (tiers: unknown, over: Row = {}): Row => ({ id: "s1", tiers, updatedAt: CLOCK.now, bizno: BIZNO, phone: "", companyName: "가나상사", ...over });
  const laborTier = (over: Row = {}): Row => ({ id: "h1", 확정_노무지원금: 3_000_000, 지원금_수령일: "2026-12-10", 수수료_수금일: "2026-12-12", 확정_수수료: 300_000, ...over });
  const stored = (value: unknown): Row => ({ key: `secstore:${BIZNO}:labor-subsidy:settlement`, value, updatedAt: CLOCK.now });
  const rates = () => [termsRow({ feeRates: { policy: 10, grant: 10 } })];
  const grant = (over: Row = {}) => outcomeRow({ id: "g", kind: "grant", policyName: "고용 지원금", amount: won(3_000_000), ...over });
  const dutiesFrom = async (data: Data) => {
    const { outcomes, claims, contract, plans } = await read(data);
    return buildDuties({ customers: [customerFacts({ outcomes, claims, contract, plans })], loose: null }, CLOCK).duties;
  };
  const kindsOf = async (data: Data) => (await dutiesFrom(data)).map((duty) => duty.kind).filter((kind) => kind === "invoice" || kind === "paid");
  const stakeOf = async (data: Data) => (await moneyReaders(fake(data).db).stakes(context([company()]))).get(KEY);

  it("수금한 차수가 날과 금액으로 맞으면 청구도 입금 확인도 내지 않는다", async () => {
    const data: Data = { outcomes: [outcomeRow()], terms: rates(), sheets: [sheet([tier()])] };
    const got = await read(data);
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toEqual([]);
    expect(got.outcomes[0]!.feeOpen).toBeUndefined();
    expect(got.contract).toEqual({ hasBasis: true, paidBeforeOn: "2026-12-12" });
    expect(await kindsOf(data)).toEqual([]);
  });

  it.each([
    ["금액이 다르다", tier({ 총액: 40_000_000 })],
    ["수령일이 32일 떨어져 있다", tier({ 수령일: "2026-11-08" })],
    ["수령일이 없다", tier({ 수령일: "" })],
  ])("%s → 청구 그대로", async (_, one) => {
    expect((await read({ outcomes: [outcomeRow()], sheets: [sheet([one])] })).unbilled).toEqual(["o1"]);
  });

  it("수령일이 31일 안이면 같은 돈이다", async () => {
    expect((await read({ outcomes: [outcomeRow()], sheets: [sheet([tier({ 수령일: "2026-11-09" })])] })).unbilled).toEqual([]);
  });

  it("후보 둘이 똑같이 맞으면 짝짓지 않는다", async () => {
    const two = await read({ outcomes: [outcomeRow()], sheets: [sheet([tier(), tier({ id: "t2" })])] });
    expect(two.unbilled).toEqual(["o1"]);
    const shared = await read({ outcomes: [outcomeRow({ id: "a" }), outcomeRow({ id: "b" })], sheets: [sheet([tier()])] });
    expect(shared.unbilled).toEqual(["a", "b"]);
  });

  it("달마다 같은 금액이면 날이 똑같은 차수가 먼저다", async () => {
    const outcomes = [outcomeRow({ id: "a", receivedAt: "2026-11-10" }), outcomeRow({ id: "b" })];
    const got = await read({ outcomes, sheets: [sheet([tier({ 수령일: "2026-11-10", 정산일: "2026-11-12" }), tier({ id: "t2", 정산일: "" })])] });
    expect(got.unbilled).toEqual([]);
    expect(got.claims.map((c) => c.id)).toEqual(["settle:b"]);
  });

  it("수금일이 없으면 청구가 아니라 입금 확인이다", async () => {
    const data: Data = { outcomes: [outcomeRow()], terms: rates(), sheets: [sheet([tier({ 정산일: "" })])] };
    const got = await read(data);
    expect(got.unbilled).toEqual([]);
    expect(got.claims).toMatchObject([
      { id: "settle:o1", paidOn: null, dueOn: null, unsettled: { outcomeId: "o1", receivedOn: "2026-12-10" }, money: { fee: 5_000_000 } },
    ]);
    expect(got.contract.paidBeforeOn).toBeNull();
    expect((await dutiesFrom(data)).filter((duty) => duty.kind === "invoice" || duty.kind === "paid")).toMatchObject([
      { kind: "paid", reason: "settle_unpaid" },
    ]);
  });

  it("줄을 고친 날보다 뒤의 수금일은 들어올 날이다", async () => {
    const got = await read({ outcomes: [outcomeRow()], sheets: [sheet([tier({ 정산일: "2026-12-30" })])] });
    expect(got.claims).toMatchObject([{ id: "settle:o1", paidOn: null, dueOn: "2026-12-30" }]);
    expect(got.contract.paidBeforeOn).toBeNull();
  });

  it("성과가 없어도 고용 정산의 수금일이 받은 적이 있는 날이다. 보관함 값이 있으면 줄의 값은 버린다", async () => {
    expect((await read({ labor: [sheet([laborTier()])] })).contract.paidBeforeOn).toBe("2026-12-12");
    expect((await read({ cache: [stored([laborTier({ 수수료_수금일: "2026-12-14" })])] })).contract.paidBeforeOn).toBe("2026-12-14");
    expect((await read({ labor: [sheet([laborTier()])], cache: [stored([])] })).contract.paidBeforeOn).toBeNull();
  });

  it("금액 · 수령일 없이 수금일만 적은 차수도 받은 것이다", async () => {
    expect((await read({ sheets: [sheet([{ id: "t9", 정산일: "2026-12-05" }])] })).contract.paidBeforeOn).toBe("2026-12-05");
  });

  it("받은 청구의 날도 근거이고, 일부만 들어온 청구도 받은 것이다. 가장 늦은 날이다", async () => {
    const terms = [termsRow({ feeClaims: [claim({ paidAt: "2026-12-15", paidAmount: 2_000_000 })] })];
    expect((await read({ terms, sheets: [sheet([tier({ 총액: 1_000_000 })])] })).contract.paidBeforeOn).toBe("2026-12-15");
  });

  it("고용 정산은 무상지원금 성과만 닫는다", async () => {
    const labor = [sheet([laborTier()], { id: "h" })];
    expect((await read({ outcomes: [grant()], labor })).unbilled).toEqual([]);
    expect((await read({ outcomes: [grant({ kind: "fund" })], labor })).unbilled).toEqual(["g"]);
  });

  it("이미 성과와 이어진 차수와 그 사본은 다른 성과에 쓰지 않는다", async () => {
    const outcomes = [outcomeRow({ id: "a" }), outcomeRow({ id: "b" })];
    const links = [linkTo("a", { entryId: "s1" })];
    const entries = [{ id: "s1", tiers: [tier()], updatedAt: CLOCK.now }];
    const one = await read({ outcomes, links, entries, sheets: [sheet([tier()])] });
    expect(one.unbilled).toEqual(["b"]);
    const copied = await read({ outcomes, links, entries, sheets: [sheet([tier()]), sheet([tier()], { id: "s2" })] });
    expect(copied.unbilled).toEqual(["b"]);
  });

  it("다른 고객의 성과에 이어진 차수는 쓰지 않는다", async () => {
    const links = [linkTo("elsewhere", { entryId: "s1" })];
    expect((await read({ outcomes: [outcomeRow()], links, sheets: [sheet([tier()])] })).unbilled).toEqual(["o1"]);
  });

  it("합계는 새로 읽은 줄의 금액으로 커지거나 줄지 않고, 닫힌 성과만 빠진다", async () => {
    const data: Data = { outcomes: [outcomeRow()], terms: rates() };
    const base = { sum: 5_000_000, known: 1, total: 1 };
    expect(await stakeOf(data)).toEqual(base);
    expect(await stakeOf({ ...data, sheets: [sheet([tier({ 총액: 7_000_000, 정산일: "" })])] })).toEqual(base);
    expect(await stakeOf({ ...data, sheets: [sheet([tier({ 정산일: "", 매출: 999, 성공보수_수수료율: 99 })])] })).toEqual(base);
    expect(await stakeOf({ ...data, sheets: [sheet([tier()])] })).toBeUndefined();
  });

  it("날짜로 짐작해 붙인 청구는 금액이 차수의 성공보수와 같을 때만 닫는다", async () => {
    const invoices = [invoiceRow()];
    const paidOf = async (over: Row) =>
      (await read({ outcomes: [outcomeRow()], terms: rates(), invoices, sheets: [sheet([tier(over)])] })).claims.map((c) => c.paidOn);
    expect(await paidOf({})).toEqual(["2026-12-12"]);
    expect(await paidOf({ 매출: 9_000_000 })).toEqual([null]);
    expect(await paidOf({ 매출: "" })).toEqual([null]);
    // 매출 칸이 비어 있어도 총액 × 성공보수_수수료율이 계산서 공급가액과 같으면 수금일로 닫는다.
    expect(await paidOf({ 매출: null, 성공보수_수수료율: 10 })).toEqual(["2026-12-12"]);
    expect(await paidOf({ 매출: null, 성공보수_수수료율: 3 })).toEqual([null]);
  });

  it("성과 줄이 없는 미입금 계산서도 같은 업체 정산정보의 수금일·금액·날짜가 1:1로 맞으면 완납으로 닫는다", async () => {
    const clobe = (over: Row = {}) =>
      invoiceRow({ id: "i-unmatched", reportingDate: "2026-11-19", issueDate: "2026-12-02", supplyValue: won(3_000_000), totalAmount: won(3_300_000), ...over });
    const settledTier = (over: Row = {}) =>
      tier({ id: "t-vera", 총액: 100_000_000, 수령일: "2026-11-18", 정산일: "2026-12-04", 매출: null, 성공보수_수수료율: 3, ...over });

    // 정상 매칭: 매출 null이어도 총액 1억 × 3% = 300만 원이 계산서 공급가액과 일치하고 날짜도 31일 안
    const ok: Data = { invoices: [clobe()], sheets: [sheet([settledTier()])] };
    expect((await read(ok)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04"]);
    expect(await stakeOf(ok)).toBeUndefined();
    expect(await kindsOf(ok)).toEqual([]);

    // 수금일이 비어 있으면 닫지 않는다
    const unpaidTier: Data = { invoices: [clobe()], sheets: [sheet([settledTier({ 정산일: "" })])] };
    expect((await read(unpaidTier)).claims.map((c) => c.paidOn)).toEqual([null]);

    // 금액이 다르면 닫지 않는다
    const wrongFee: Data = { invoices: [clobe()], sheets: [sheet([settledTier({ 성공보수_수수료율: 5 })])] };
    expect((await read(wrongFee)).claims.map((c) => c.paidOn)).toEqual([null]);

    // 날짜가 31일을 넘으면 닫지 않는다
    const tooFar: Data = { invoices: [clobe({ reportingDate: "2026-09-01", issueDate: "2026-09-01" })], sheets: [sheet([settledTier()])] };
    expect((await read(tooFar)).claims.map((c) => c.paidOn)).toEqual([null]);

    // 일부 입금이 이미 기록된 청구는 날짜·금액이 차수와 맞아도 정산일로 덮어쓰지 않는다 (P3 강화)
    const partial: Data = {
      invoices: [clobe({ paidAmount: won(1_000_000), paidAt: "2026-12-04" })],
      sheets: [sheet([settledTier()])],
    };
    expect((await read(partial)).claims.map((c) => c.paidOn)).toEqual([null]);

    // 같은 금액·기간(31일) 안에 수금 완료 차수와 미수금 차수가 함께 있으면 거리가 달라도 보수적으로 닫지 않는다 (P2 회귀 방지)
    const ambiguous: Data = {
      invoices: [clobe({ reportingDate: "2026-12-01", issueDate: "2026-12-01" })],
      sheets: [
        sheet([
          settledTier({ id: "t-paid", 수령일: "2026-11-10", 정산일: "2026-11-26" }),
          settledTier({ id: "t-open", 수령일: "2026-11-21", 정산일: "" }),
        ]),
      ],
    };
    expect((await read(ambiguous)).claims.map((c) => c.paidOn)).toEqual([null]);

    // 이미 읽힌 성과와 이어진 차수는 성과 없는 다른 계산서를 또 닫지 않는다
    const usedByOutcome: Data = {
      outcomes: [outcomeRow({ id: "o-used", amount: won(100_000_000), receivedAt: "2026-11-18" })],
      terms: rates(),
      invoices: [clobe({ id: "i1" }), clobe({ id: "i2" })],
      sheets: [sheet([settledTier()])],
    };
    expect((await read(usedByOutcome)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04", null]);

    // 이미 완납된 계산서가 설명하는 차수는 같은 금액의 뒤따른 미입금 계산서를 다시 닫지 않는다 (P1 회귀 방지)
    const twice: Data = {
      invoices: [
        clobe({ id: "i-paid", paidAmount: won(3_300_000), paidAt: "2026-12-04" }),
        clobe({ id: "i-open", reportingDate: "2026-12-10", issueDate: "2026-12-10" }),
      ],
      sheets: [sheet([settledTier()])],
    };
    expect((await read(twice)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04", null]);
    expect(await stakeOf(twice)).toEqual({ sum: 3_300_000, known: 1, total: 1 });

    // 다른 성과에 날짜로 짝지어진 완납 계산서나 일부 입금 계산서도 자신의 수금 차수를 소진한다 (2차 리뷰 P1 회귀 방지)
    const twiceWithOtherOutcome: Data = {
      ...twice,
      outcomes: [outcomeRow({ id: "o-other", receivedAt: "2026-11-20" })],
    };
    expect((await read(twiceWithOtherOutcome)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04", null]);
    expect(await stakeOf(twiceWithOtherOutcome)).toEqual({ sum: 3_300_000, known: 1, total: 1 });

    const partialThenOpen: Data = {
      invoices: [
        clobe({ id: "i-partial", paidAmount: won(1_000_000), paidAt: "2026-12-04" }),
        clobe({ id: "i-open", reportingDate: "2026-12-10", issueDate: "2026-12-10" }),
      ],
      sheets: [sheet([settledTier()])],
    };
    expect((await read(partialThenOpen)).claims.map((c) => c.paidOn)).toEqual([null, null]);

    // 미수금 차수가 붙은 성과에 완납 계산서가 날짜로 짝지어져도, 완납 계산서가 수금 차수를 소진해 뒤 미입금 계산서를 닫지 않는다 (3차 리뷰 P1 회귀 방지)
    const paidToTieredOutcome: Data = {
      outcomes: [outcomeRow({ id: "o-a", amount: won(100_000_000), receivedAt: "2026-11-25" })],
      invoices: [
        clobe({ id: "i-paid", paidAmount: won(3_300_000), paidAt: "2026-12-04" }),
        clobe({ id: "i-open", reportingDate: "2026-12-10", issueDate: "2026-12-10" }),
      ],
      sheets: [sheet([settledTier(), settledTier({ id: "t-a", 수령일: "2026-11-25", 정산일: "" })])],
    };
    expect((await read(paidToTieredOutcome)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04", null]);
    expect(await stakeOf(paidToTieredOutcome)).toEqual({ sum: 3_300_000, known: 1, total: 1 });

    // 이미 쓰인 차수와 금액·수령일이 같은 다른 정산 줄의 사본은 두 번째 계산서를 닫지 않는다 (P2 회귀 방지)
    const copiedSheet: Data = {
      outcomes: [outcomeRow({ id: "a" })],
      links: [linkTo("a", { entryId: "s1" })],
      entries: [{ id: "s1", tiers: [tier()], updatedAt: CLOCK.now }],
      invoices: [invoiceRow({ id: "i1" }), invoiceRow({ id: "i2" })],
      sheets: [sheet([tier()]), sheet([tier()], { id: "s2" })],
    };
    expect((await read(copiedSheet)).claims.map((c) => c.paidOn)).toEqual(["2026-12-12", null]);

    // 성과 줄이 없더라도 서로 다른 정산 줄에 중복 저장된 사본 차수는 한 번만 닫는다
    const dupUnmatched: Data = {
      invoices: [clobe({ id: "i1" }), clobe({ id: "i2", reportingDate: "2026-11-25", issueDate: "2026-11-25" })],
      sheets: [sheet([settledTier()], { id: "s1" }), sheet([settledTier()], { id: "s2" })],
    };
    expect((await read(dupUnmatched)).claims.map((c) => c.paidOn)).toEqual(["2026-12-04", null]);
  });

  describe("날짜로 짐작해 성과에 붙인 청구는 같은 수금이 확실할 때만 수금일로 닫는다 — 안 받은 계산서를 받은 것으로 만들지 않는다", () => {
    const paidDays = async (data: Data) => (await read(data)).claims.map((c) => [c.id, c.paidOn]);
    const open = { sum: 5_500_000, known: 1, total: 1 };
    /** 매출 칸이 있는 차수와, 비어 있어 총액 × 요율로 세는 차수. */
    const fees: [string, Row][] = [
      ["매출이 적힌 차수", {}],
      ["매출이 빈 차수", { 매출: null, 성공보수_수수료율: 10 }],
    ];

    it.each(fees)("반년 뒤에 끊은 같은 금액 계산서는 앞 수금일로 닫지 않는다 (%s)", async (_, fee) => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-06-10" })],
        terms: rates(),
        invoices: [invoiceRow()],
        sheets: [sheet([tier({ 수령일: "2026-06-10", 정산일: "2026-06-12", ...fee })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", null]]);
      expect(await stakeOf(data)).toEqual(open);
    });

    it("반년 뒤 계산서라도 그 계산서의 차수가 따로 있고 수금됐으면 그 수금일로 닫는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-06-10" })],
        terms: rates(),
        invoices: [invoiceRow()],
        sheets: [sheet([tier({ 수령일: "2026-06-10", 정산일: "2026-06-12" }), tier({ id: "t2", 수령일: "2026-12-09", 정산일: "2026-12-15" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-12-15"]]);
      expect(await stakeOf(data)).toBeUndefined();
    });

    it("수령일과는 멀어도 수금일과 가까운 계산서는 닫는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-09-10" })],
        terms: rates(),
        invoices: [invoiceRow()],
        sheets: [sheet([tier({ 수령일: "2026-09-10", 정산일: "2026-12-15" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-12-15"]]);
    });

    it("받은 날과 수금한 날 사이에 끊은 계산서는 양쪽과 한 달 넘게 떨어져도 닫는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-06-10" })],
        terms: rates(),
        invoices: [invoiceRow({ reportingDate: "2026-07-20", issueDate: "2026-07-20" })],
        sheets: [sheet([tier({ 수령일: "2026-06-10", 정산일: "2026-09-01" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-09-01"]]);
      expect(await stakeOf(data)).toBeUndefined();
      // 그 계산서가 완납이면 제 차수의 것이다. 성과를 아직 안 적은 다른 차수의 수금을 가져가지 않는다.
      const withNext: Data = {
        ...data,
        invoices: [
          invoiceRow({ reportingDate: "2026-07-20", issueDate: "2026-07-20", paidAmount: won(5_500_000), paidAt: "2026-09-01" }),
          invoiceRow({ id: "i2", reportingDate: "2026-08-22", issueDate: "2026-08-22" }),
        ],
        sheets: [sheet([tier({ 수령일: "2026-06-10", 정산일: "2026-09-01" }), tier({ id: "t2", 수령일: "2026-08-20", 정산일: "2026-09-03" })])],
      };
      expect(Object.fromEntries(await paidDays(withNext))).toEqual({ "clobe:i1": "2026-09-01", "clobe:i2": "2026-09-03" });
      expect(await stakeOf(withNext)).toBeUndefined();
    });

    const second = (over: Row = {}) =>
      invoiceRow({ id: "i2", reportingDate: "2026-12-18", issueDate: "2026-12-18", paidAmount: won(5_500_000), paidAt: "2026-12-21", ...over });

    it.each(fees)("입금 한 번으로 청구 둘을 닫지 않는다 (%s)", async (_, fee) => {
      const data: Data = { outcomes: [outcomeRow()], terms: rates(), invoices: [invoiceRow(), second()], sheets: [sheet([tier({ 정산일: "2026-12-21", ...fee })])] };
      expect(await paidDays(data)).toEqual([["clobe:i1", null], ["clobe:i2", "2026-12-21"]]);
      expect(await stakeOf(data)).toEqual(open);
      // 정산에 적은 날이 통장 날과 며칠 어긋나도 같은 입금이다.
      const shifted: Data = { ...data, sheets: [sheet([tier({ 정산일: "2026-12-22", ...fee })])] };
      expect(await stakeOf(shifted)).toEqual(open);
    });

    it("같은 수금을 설명하는 완납 계산서가 다른 성과에 날짜로 붙어 있어도 마찬가지다", async () => {
      const data: Data = {
        outcomes: [outcomeRow(), outcomeRow({ id: "o2", policyName: "둘째 자금", receivedAt: "2026-12-17" })],
        terms: rates(),
        invoices: [invoiceRow(), second()],
        sheets: [sheet([tier({ 정산일: "2026-12-21" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", null], ["clobe:i2", "2026-12-21"]]);
      expect(await stakeOf(data)).toEqual(open);
    });

    it("완납 계산서가 반년 전 성과에 밀려 붙었으면 그 성과의 수금으로 보지 않는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ id: "old", policyName: "앞 자금", receivedAt: "2026-06-10" }), outcomeRow()],
        terms: rates(),
        invoices: [invoiceRow(), second()],
        sheets: [sheet([tier({ id: "t0", 수령일: "2026-06-10", 정산일: "2026-06-12" }), tier({ 정산일: "2026-12-21" })])],
      };
      // 완납 계산서가 나중에 끊겼든 먼저 끊겼든, 입금 한 번은 청구 하나만 닫는다.
      const paidFirst: Data = { ...data, invoices: [second({ reportingDate: "2026-12-05", issueDate: "2026-12-05" }), invoiceRow()] };
      for (const one of [data, paidFirst]) {
        expect(Object.fromEntries(await paidDays(one))).toEqual({ "clobe:i1": null, "clobe:i2": "2026-12-21" });
        expect(await stakeOf(one)).toEqual(open);
      }
    });

    it("다른 달에 따로 받은 같은 금액 계산서는 이 차수의 수금이 아니다 — 매달 같은 돈을 받는 고객의 앞 달은 닫힌 그대로다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-11-10" }), outcomeRow({ id: "o2", policyName: "둘째 자금", receivedAt: "2026-12-10" })],
        terms: rates(),
        invoices: [
          invoiceRow({ reportingDate: "2026-11-11", issueDate: "2026-11-11" }),
          invoiceRow({ id: "i2", paidAmount: won(5_500_000), paidAt: "2026-12-15" }),
        ],
        sheets: [sheet([tier({ 수령일: "2026-11-10", 정산일: "2026-11-20" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-11-20"], ["clobe:i2", "2026-12-15"]]);
      expect(await stakeOf(data)).toBeUndefined();
    });

    it("수금이 두 번이고 차수도 둘이면 둘 다 닫는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow()],
        terms: rates(),
        invoices: [invoiceRow(), second()],
        sheets: [sheet([tier(), tier({ id: "t2", 수령일: "2026-12-17", 정산일: "2026-12-21" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-12-12"], ["clobe:i2", "2026-12-21"]]);
      expect(await stakeOf(data)).toBeUndefined();
    });

    /** 11월에 받은 성과와 그 수금 차수, 11월에 끊은 미입금 계산서, 그리고 같은 금액의 다른 계산서 하나. */
    const november = (other: Row, outcomes: Row[] = []): Data => ({
      outcomes: [outcomeRow({ receivedAt: "2026-11-10" }), ...outcomes],
      terms: rates(),
      invoices: [invoiceRow({ reportingDate: "2026-11-11", issueDate: "2026-11-11" }), invoiceRow({ id: "i2", ...other })],
      sheets: [sheet([tier({ 수령일: "2026-11-10", 정산일: "2026-11-20" })])],
    });
    const nextMonth = { paidAmount: won(5_500_000), paidAt: "2026-12-15" };

    // 셋째 칸은 둘째 성과, 넷째 칸은 남는 성공보수다. 보증 단계 성과는 아직 안 들어온 약속한 돈(5천만 원의 10%)으로 센다.
    it.each<[string, Row, Row[], { sum: number; known: number; total: number } | undefined]>([
      ["둘째 성과를 아직 적지 않았다", nextMonth, [], undefined],
      [
        "둘째 성과가 보증 단계다",
        nextMonth,
        [outcomeRow({ id: "o2", policyName: "둘째 자금", stage: "guaranteed", guaranteedAt: "2026-12-10", receivedAt: null })],
        { sum: 5_000_000, known: 1, total: 1 },
      ],
      ["둘째 성과가 확인 전이다", nextMonth, [outcomeRow({ id: "o2", policyName: "둘째 자금", needsReview: true })], undefined],
      ["앞 달에 받은 계산서다", { reportingDate: "2026-10-15", issueDate: "2026-10-15", paidAmount: won(5_500_000), paidAt: "2026-10-25" }, [], undefined],
    ])("다른 달에 입금된 같은 금액 계산서가 이미 받은 성공보수를 다시 열지 않는다 — %s", async (_, other, outcomes, stake) => {
      const data = november(other, outcomes);
      expect(Object.fromEntries(await paidDays(data))).toEqual({ "clobe:i1": "2026-11-20", "clobe:i2": other.paidAt });
      expect(await stakeOf(data)).toEqual(stake);
    });

    it("다른 달에 일부만 들어온 계산서는 저만 열려 있고 앞 달은 닫힌 그대로다", async () => {
      const data = november({ paidAmount: won(1_000_000), paidAt: "2026-12-15" });
      expect(Object.fromEntries(await paidDays(data))).toEqual({ "clobe:i1": "2026-11-20", "clobe:i2": null });
    });

    it("입금일을 모르는 완납 계산서는 청구일이 수금일과 맞을 때만 그 수금의 것으로 본다", async () => {
      const undated = { paidAmount: won(5_500_000), paidAt: null };
      // 다음 달에 끊은 계산서 — 둘째 성과가 있든 없든 앞 달은 닫힌 그대로다.
      for (const outcomes of [[], [outcomeRow({ id: "o2", policyName: "둘째 자금" })]]) {
        expect(Object.fromEntries(await paidDays(november(undated, outcomes)))["clobe:i1"]).toBe("2026-11-20");
      }
      // 수금일 사흘 전에 끊은 계산서 — 입금 한 번으로 청구 둘을 닫지 않는다.
      const near: Data = { outcomes: [outcomeRow()], terms: rates(), invoices: [invoiceRow(), second(undated)], sheets: [sheet([tier({ 정산일: "2026-12-21" })])] };
      expect(Object.fromEntries(await paidDays(near))["clobe:i1"]).toBeNull();
    });

    it("청구일을 안 적은 완납 청구는 입금일로 견준다 — 반년 전 성과에 붙어 있어도 제 입금과 같은 날의 수금을 먼저 쓴다", async () => {
      const paidByHand = claim({ id: "c0", claimedAt: null, paidAt: "2026-12-21", paidAmount: 5_000_000 });
      const data: Data = {
        outcomes: [outcomeRow({ id: "old", policyName: "앞 자금", receivedAt: "2026-06-10" }), outcomeRow()],
        terms: [termsRow({ feeRates: { policy: 10 }, feeClaims: [paidByHand, claim({ claimedAt: "2026-12-11" })] })],
        sheets: [sheet([tier({ id: "t0", 수령일: "2026-06-10", 정산일: "2026-06-12" }), tier({ 정산일: "2026-12-21" })])],
      };
      expect(Object.fromEntries(await paidDays(data))).toEqual({ c0: "2026-12-21", c1: null });
    });

    it("수금일을 완납 계산서에 내준 청구도 남는 수금 차수가 있으면 그 수금일로 닫는다", async () => {
      const data: Data = {
        outcomes: [outcomeRow()],
        terms: rates(),
        invoices: [invoiceRow(), second()],
        sheets: [sheet([tier({ 정산일: "2026-12-21" }), tier({ id: "t2", 수령일: "2026-12-17", 정산일: "2026-12-23" })])],
      };
      expect(await paidDays(data)).toEqual([["clobe:i1", "2026-12-23"], ["clobe:i2", "2026-12-21"]]);
      expect(await stakeOf(data)).toBeUndefined();
      // 남는 차수가 아직 수금 전이면 닫지 않는다.
      const waiting: Data = { ...data, sheets: [sheet([tier({ 정산일: "2026-12-21" }), tier({ id: "t2", 수령일: "2026-12-17", 정산일: "" })])] };
      expect(await paidDays(waiting)).toEqual([["clobe:i1", null], ["clobe:i2", "2026-12-21"]]);
      expect(await stakeOf(waiting)).toEqual(open);
    });

    it("남는 수금 차수가 완납 계산서의 것이었을 줄이면, 내준 청구와 한 달 넘게 떨어져도 닫는다", async () => {
      const t1 = tier({ 수령일: "2026-11-10", 정산일: "2026-12-21" });
      const t2 = tier({ id: "t2", 수령일: "2026-12-17", 정산일: "2026-12-23" });
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-11-10" })],
        terms: rates(),
        invoices: [invoiceRow({ reportingDate: "2026-11-11", issueDate: "2026-11-11" }), second()],
        sheets: [sheet([t1, t2])],
      };
      expect(Object.fromEntries(await paidDays(data))).toEqual({ "clobe:i1": "2026-12-23", "clobe:i2": "2026-12-21" });
      expect(await stakeOf(data)).toBeUndefined();
      // 청구일을 안 적은 손 입력 청구도 같다.
      const paidByHand = claim({ id: "c2", claimedAt: "2026-12-18", paidAt: "2026-12-21", paidAmount: 5_000_000 });
      const undatedClaim: Data = {
        ...data,
        outcomes: [...data.outcomes!, outcomeRow({ id: "o2", policyName: "둘째 자금", amount: won(30_000_000), receivedAt: "2026-12-15" })],
        terms: [termsRow({ feeRates: { policy: 10 }, feeClaims: [claim({ claimedAt: null }), paidByHand] })],
        invoices: [],
      };
      expect(Object.fromEntries(await paidDays(undatedClaim))).toEqual({ c1: "2026-12-23", c2: "2026-12-21" });
      // 그 차수에 제 날짜로 맞는 미입금 계산서가 따로 있으면 그 계산서가 먼저다. 수금 두 번으로 청구 셋을 닫지 않는다.
      const three: Data = { ...data, invoices: [...data.invoices!, invoiceRow({ id: "i3", reportingDate: "2026-12-19", issueDate: "2026-12-19" })] };
      expect(Object.fromEntries(await paidDays(three))).toEqual({ "clobe:i1": null, "clobe:i2": "2026-12-21", "clobe:i3": "2026-12-23" });
      expect(await stakeOf(three)).toEqual(open);
    });

    it("사람이 다른 성과의 것이라고 고른 완납 청구는 이 차수의 수금이 아니다", async () => {
      const data: Data = {
        outcomes: [outcomeRow(), outcomeRow({ id: "o2", policyName: "둘째 자금", receivedAt: "2026-12-17" })],
        terms: [termsRow({ feeRates: { policy: 10 }, feeClaims: [claim({ id: "c2", outcomeId: "o2", claimedAt: "2026-12-18", paidAt: "2026-12-21", paidAmount: 5_000_000 })] })],
        invoices: [invoiceRow({ reportingDate: "2026-12-10", issueDate: "2026-12-10" })],
        sheets: [sheet([tier({ 정산일: "2026-12-21" })])],
      };
      expect(await stakeOf(data)).toBeUndefined();
    });
  });

  it("사람이 고른 청구는 닫되, 나눠 청구했거나 일부만 들어온 청구는 그대로 둔다", async () => {
    const paidOf = async (feeClaims: Row[]) =>
      (await read({ outcomes: [outcomeRow()], terms: [termsRow({ feeClaims })], sheets: [sheet([tier()])] })).claims.map((c) => c.paidOn);
    const mine = claim({ outcomeId: "o1" });
    expect(await paidOf([mine])).toEqual(["2026-12-12"]);
    expect(await paidOf([mine, claim({ id: "c2", outcomeId: "o1", amount: 1_000_000 })])).toEqual([null, null]);
    expect(await paidOf([claim({ outcomeId: "o1", paidAt: "2026-12-12", paidAmount: 1_000_000 })])).toEqual([null]);
  });

  describe("정산에 이어진 성과라도 청구마다 적은 입금이 먼저다", () => {
    const linkedTo = (feeClaims: Row[]): Data => ({
      outcomes: [outcomeRow()],
      terms: [termsRow({ feeClaims })],
      links: [linkTo("o1")],
      entries: [entryOf("o1", "2026-12-18")],
    });
    const paidOf = async (data: Data) => (await read(data)).claims.map((c) => [c.id, c.paidOn]);

    it("일부만 들어온 청구는 정산에 수금일이 있어도 남은 금액이 열려 있다", async () => {
      const data = linkedTo([claim({ outcomeId: "o1", paidAt: "2026-12-12", paidAmount: 2_000_000 })]);
      expect(await paidOf(data)).toEqual([["c1", null]]);
      expect((await read(data)).claims[0]!.money!.paid).toBe(2_000_000);
      expect(await stakeOf(data)).toEqual({ sum: 3_000_000, known: 1, total: 1 });
    });

    it("나눠 청구한 것 가운데 하나만 입금을 적었으면 나머지는 열려 있다", async () => {
      const first = claim({ outcomeId: "o1", amount: 2_000_000, paidAt: "2026-12-12", paidAmount: 2_000_000 });
      const data = linkedTo([first, claim({ id: "c2", outcomeId: "o1", amount: 3_000_000 })]);
      expect(await paidOf(data)).toEqual([["c1", "2026-12-12"], ["c2", null]]);
      expect(await stakeOf(data)).toEqual({ sum: 3_000_000, known: 1, total: 1 });
    });

    it("나눠 청구하고 입금을 하나도 적지 않았으면 정산의 수금일로 모두 끝난다", async () => {
      const data = linkedTo([claim({ outcomeId: "o1", amount: 2_000_000 }), claim({ id: "c2", outcomeId: "o1", amount: 3_000_000 })]);
      expect(await paidOf(data)).toEqual([["c1", "2026-12-18"], ["c2", "2026-12-18"]]);
      expect(await stakeOf(data)).toBeUndefined();
    });
  });

  describe("날짜만으로 다른 성과에 붙은 계산서도 제 수금 차수를 찾는다", () => {
    /** 1억 원의 3% — 공급가액 300만 원인 계산서와 그 수금 차수. */
    const bill = (over: Row = {}) =>
      invoiceRow({ id: "i2", reportingDate: "2026-12-01", issueDate: "2026-12-01", supplyValue: won(3_000_000), totalAmount: won(3_300_000), ...over });
    const own = (over: Row = {}) => tier({ id: "t2", 총액: 100_000_000, 수령일: "2026-11-28", 정산일: "2026-12-04", 매출: null, 성공보수_수수료율: 3, ...over });
    const old = { id: "old", policyName: "앞 자금", receivedAt: "2026-06-10" };

    it.each<[string, Row[]]>([
      ["그 성과의 수금과 금액이 다르다", [tier({ 수령일: "2026-06-10", 정산일: "2026-06-12" }), own()]],
      ["그 성과는 정산 차수가 없다", [own()]],
      ["그 성과의 차수는 금액이 다르고 아직 수금 전이다", [tier({ 수령일: "2026-06-10", 정산일: "" }), own()]],
    ])("%s", async (_, tiers) => {
      const got = await read({ outcomes: [outcomeRow(old)], terms: rates(), invoices: [bill()], sheets: [sheet(tiers)] });
      expect(got.claims.filter((c) => c.id === "clobe:i2").map((c) => c.paidOn)).toEqual(["2026-12-04"]);
    });

    it("금액이 맞는 제 차수가 아직 수금 전이면 다른 수금으로 닫지 않는다", async () => {
      const mine = outcomeRow({ id: "o2", amount: won(100_000_000), receivedAt: "2026-11-28" });
      const other = own({ id: "t3", 수령일: "2026-11-10", 정산일: "2026-11-20" });
      const got = await read({ outcomes: [mine], terms: rates(), invoices: [bill()], sheets: [sheet([own({ 정산일: "" }), other])] });
      expect(got.claims.map((c) => c.paidOn)).toEqual([null]);
    });

    it("금액이 같아도 반년 전 차수면 제 차수가 아니다. 그 차수가 수금 전이어도 가까운 수금 차수로 닫는다", async () => {
      const sameFee = outcomeRow({ ...old, amount: won(100_000_000) });
      const waiting = own({ id: "t1", 수령일: "2026-06-10", 정산일: "" });
      const got = await read({ outcomes: [sameFee], terms: rates(), invoices: [bill()], sheets: [sheet([waiting, own()])] });
      expect(got.claims.map((c) => c.paidOn)).toEqual(["2026-12-04"]);
    });
  });

  describe("재계약한 고객은 앞 계약의 수금으로 이번 계약의 계산서를 닫지 않는다", () => {
    const renewed = [company({ contractDate: "2026-11-01" })];
    const paidOf = async (data: Data) => Object.fromEntries((await read(data, renewed)).claims.map((c) => [c.id, c.paidOn]));
    /** 앞 계약의 청구·입금과 31일 넘게 떨어져 따로 세는 계산서. 수금 차수(11-10)와는 31일 안이다. */
    const fresh = invoiceRow({ reportingDate: "2026-12-10", issueDate: "2026-12-10" });
    const late = tier({ 수령일: "2026-10-20", 정산일: "2026-11-10" });

    it("앞 계약 때 청구하고 재계약한 뒤에 다 받은 청구가 그 수금의 것이다", async () => {
      const before = claim({ claimedAt: "2026-10-21", paidAt: "2026-11-08", paidAmount: 5_000_000 });
      const data: Data = { terms: [termsRow({ feeClaims: [before] })], invoices: [fresh], sheets: [sheet([late])] };
      expect(await paidOf(data)).toEqual({ c1: "2026-11-08", "clobe:i1": null });
    });

    it("앞 계약의 성과에 이어진 차수는 그 성과의 청구 것이다. 그 차수의 사본도 마찬가지다", async () => {
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-10-20" })],
        terms: [termsRow({ feeClaims: [claim({ claimedAt: "2026-10-21" })] })],
        links: [linkTo("o1", { entryId: "s1" })],
        invoices: [fresh],
      };
      expect((await paidOf({ ...data, sheets: [sheet([late])] }))["clobe:i1"]).toBeNull();
      expect((await paidOf({ ...data, sheets: [sheet([late], { id: "s2" }), sheet([late])] }))["clobe:i1"]).toBeNull();
    });

    /** 재계약한 뒤 보름 만에 끊은 계산서. 앞 계약 성과(10-20)와도 31일 안이라 날짜만 보면 그 성과에 붙는다. */
    const soon = invoiceRow({ reportingDate: "2026-11-15", issueDate: "2026-11-15" });
    const before = outcomeRow({ receivedAt: "2026-10-20" });
    it.each<[string, Data]>([
      ["그 성과에 이어졌고 청구 줄은 없다", { outcomes: [before], links: [linkTo("o1", { entryId: "s1" })], sheets: [sheet([late])] }],
      ["성과에 이어지지 않았다", { outcomes: [before], sheets: [sheet([late])] }],
      ["성과에 이어지지 않았고 수금도 계약 전이다", { outcomes: [before], sheets: [sheet([{ ...late, 정산일: "2026-10-25" }])] }],
      ["성과를 적지 않았다", { sheets: [sheet([late])] }],
    ])("계약 전에 받은 지원금의 수금은 계약 뒤에 들어왔어도 앞 계약의 것이다 — %s", async (_, data) => {
      expect(await paidOf({ ...data, terms: rates(), invoices: [soon] })).toEqual({ "clobe:i1": null });
      // 그 수금을 설명하는 앞 계약 계산서가 이미 완납이어도 같다.
      const settled = invoiceRow({ id: "i0", reportingDate: "2026-10-21", issueDate: "2026-10-21", paidAmount: won(5_500_000), paidAt: "2026-11-10" });
      expect((await paidOf({ ...data, terms: rates(), invoices: [settled, soon] }))["clobe:i1"]).toBeNull();
    });

    it("이번 계약에서 받은 지원금의 수금이거나, 사람이 그 성과의 것이라고 고른 청구면 닫는다", async () => {
      const now = tier({ 수령일: "2026-11-05", 정산일: "2026-11-20" });
      expect(await paidOf({ invoices: [soon], sheets: [sheet([late, { ...now, id: "t2" }])] })).toEqual({ "clobe:i1": "2026-11-20" });
      const picked = [termsRow({ feeClaims: [claim({ outcomeId: "o1", claimedAt: "2026-11-15" })] })];
      expect(await paidOf({ outcomes: [before], terms: picked, sheets: [sheet([late])] })).toEqual({ c1: "2026-11-10" });
    });

    it("앞 계약 성과에 짐작으로 이어졌어도 차수의 수령일이 이번 계약이면 이번 계약의 수금이다", async () => {
      const now = tier({ 수령일: "2026-11-05", 정산일: "2026-11-20" });
      expect(await paidOf({ outcomes: [before], terms: rates(), invoices: [soon], sheets: [sheet([now])] })).toEqual({ "clobe:i1": "2026-11-20" });
    });

    it("이번 계약의 완납 청구는 이번 계약의 차수를 먼저 쓴다 — 남은 차수가 못 받은 계산서를 닫지 않는다", async () => {
      const paidNow = invoiceRow({ id: "i2", reportingDate: "2026-11-12", issueDate: "2026-11-12", paidAmount: won(5_500_000), paidAt: "2026-11-20" });
      const next = invoiceRow({ reportingDate: "2026-12-05", issueDate: "2026-12-05" });
      const tiers = [tier({ 수령일: "2026-10-08", 정산일: "2026-11-12" }), tier({ id: "t2", 수령일: "2026-11-05", 정산일: "2026-11-21" })];
      const data: Data = { invoices: [paidNow, next], sheets: [sheet(tiers)] };
      expect(await paidOf(data)).toEqual({ "clobe:i1": null, "clobe:i2": "2026-11-20" });
      // 앞 계약 차수가 그 성과의 청구 것으로 정해져 있을 때도 같다.
      const first = claim({ claimedAt: "2026-10-09" });
      const held: Data = { ...data, outcomes: [outcomeRow({ receivedAt: "2026-10-08" })], terms: [termsRow({ feeClaims: [first] })], links: [linkTo("o1", { entryId: "s1" })] };
      expect(await paidOf(held)).toEqual({ c1: null, "clobe:i1": null, "clobe:i2": "2026-11-20" });
    });

    it("앞 계약의 완납 청구에 제 차수가 있으면, 이번 계약에서 수금일로 닫힌 계산서를 다시 열지 않는다", async () => {
      const past = invoiceRow({ id: "i0", reportingDate: "2026-11-11", issueDate: "2026-11-11", paidAmount: won(5_500_000), paidAt: "2026-11-24" });
      const mine = invoiceRow({ reportingDate: "2026-11-09", issueDate: "2026-11-09" });
      const tiers = [tier({ 수령일: "2026-10-14", 정산일: "2026-11-27" }), tier({ id: "t2", 수령일: "2026-11-03", 정산일: "2026-11-18" })];
      const data: Data = {
        outcomes: [outcomeRow({ receivedAt: "2026-11-03" })],
        terms: rates(),
        invoices: [past, mine],
        links: [linkTo("o1", { entryId: "s1", tierId: "t2" })],
        entries: [{ id: "s1", tiers, updatedAt: CLOCK.now }],
        sheets: [sheet(tiers)],
      };
      expect(await paidOf(data)).toEqual({ "clobe:i0": "2026-11-24", "clobe:i1": "2026-11-18" });
    });
  });

  it("옛 열쇠에 남은 성과에 이어진 차수는 그 수금의 계산서를 그대로 닫는다 — 받은 돈을 안 받았다고 하지 않는다", async () => {
    const data: Data = { links: [linkTo("elsewhere", { entryId: "s1" })], invoices: [invoiceRow()], sheets: [sheet([tier()])] };
    expect((await read(data)).claims.map((c) => c.paidOn)).toEqual(["2026-12-12"]);
    expect(await stakeOf(data)).toBeUndefined();
  });

  it("다른 고객의 차수와 섞이지 않는다 — 번호가 다르거나, 같이 쓰는 전화번호에 상호가 다르면 남의 것이다", async () => {
    const other = sheet([tier()], { bizno: "2222222222" });
    const got = await read({ outcomes: [outcomeRow()], sheets: [other] });
    expect(got.unbilled).toEqual(["o1"]);
    expect(got.contract.paidBeforeOn).toBeNull();
    const phone = "01011112222";
    const shared = sheet([tier()], { bizno: "", phone, companyName: "다라상회" });
    const mine = await read({ outcomes: [outcomeRow()], sheets: [shared] }, [company({ aliases: [`p:${phone}`] })]);
    expect(mine.unbilled).toEqual(["o1"]);
    const same = await read({ outcomes: [outcomeRow()], sheets: [{ ...shared, companyName: "가나상사" }] }, [company({ aliases: [`p:${phone}`] })]);
    expect(same.unbilled).toEqual([]);
  });

  it("청구일 없는 청구는 차수로 끝난 성과가 아니라 아직 안 끝난 성과의 것이다 — 아니면 같은 돈을 두 번 달라고 한다", async () => {
    const outcomes = [outcomeRow({ receivedAt: "2026-12-01" }), outcomeRow({ id: "o2", policyName: "둘째 자금", amount: won(30_000_000), receivedAt: "2026-12-10" })];
    const at = (over: Row): Data => ({
      outcomes,
      terms: [termsRow({ feeRates: { policy: 10 }, feeClaims: [claim({ claimedAt: null, amount: 3_000_000, ...over })] })],
      sheets: [sheet([tier({ 수령일: "2026-12-01", 정산일: "2026-12-05" })])],
    });
    const paid = at({ paidAt: "2026-12-15", paidAmount: 3_000_000 });
    expect((await read(paid)).unbilled).toEqual([]);
    expect(await stakeOf(paid)).toBeUndefined();
    const open = await read(at({}));
    expect(open.unbilled).toEqual([]);
    expect(open.claims.filter((c) => c.paidOn === null).map((c) => c.name)).toEqual(["둘째 자금"]);
    expect(await stakeOf(at({}))).toEqual({ sum: 3_000_000, known: 1, total: 1 });
  });

  it("청구일이 없어도 계산서가 붙었으면 그 날짜의 청구다 — 언제 것인지 모르는 돈이 아니다", async () => {
    const from = (on: string): Data => ({
      terms: [termsRow({ feeClaims: [claim({ claimedAt: null, invoiceId: "i1" })] })],
      invoices: [invoiceRow({ id: "i1", reportingDate: on, issueDate: on, supplyValue: won(5_000_000), totalAmount: won(5_500_000) })],
    });
    for (const on of ["2026-10-02", "2026-12-11"]) {
      const { claims } = await read(from(on));
      expect(claims.map(({ since, undated }) => ({ since, undated }))).toEqual([{ since: on, undated: undefined }]);
    }
  });

  describe("청구일 없는 청구는 금액이 같은 성과의 것이다", () => {
    const first = outcomeRow({ policyName: "첫 자금", receivedAt: "2026-12-01" });
    const second = (over: Row = {}) => outcomeRow({ id: "o2", policyName: "둘째 자금", amount: won(30_000_000), receivedAt: "2026-12-10", ...over });
    const paidTier = tier({ 수령일: "2026-12-01", 정산일: "2026-12-05" });
    const undated = (over: Row = {}) => claim({ claimedAt: null, ...over });
    const data = (feeClaims: Row[], over: Data = {}): Data => ({
      outcomes: [first, second()],
      terms: [termsRow({ feeRates: { policy: 10 }, feeClaims })],
      sheets: [sheet([paidTier])],
      ...over,
    });
    const shown = async (from: Data) => {
      const { unbilled, claims } = await read(from);
      return { unbilled, open: claims.filter((c) => c.paidOn === null).map((c) => c.name) };
    };

    it.each<[string, Data]>([
      ["입금까지 적은 청구", data([undated({ paidAt: "2026-12-05", paidAmount: 5_000_000 })])],
      ["입금은 정산에만 적힌 청구", data([undated()])],
      ["금액 없이 입금일만 적은 청구", data([undated({ amount: null, paidAt: "2026-12-05" })])],
      ["정산이 성과에 이어진 청구", data([undated()], { sheets: [], links: [linkTo("o1")], entries: [entryOf("o1", "2026-12-05", { tiers: [paidTier] })] })],
    ])("%s가 정산에서 끝난 성과의 돈이면, 아직 청구하지 않은 성과는 청구할 것으로 남는다", async (_, from) => {
      expect(await shown(from)).toEqual({ unbilled: ["o2"], open: [] });
      expect(await stakeOf(from)).toEqual({ sum: 3_000_000, known: 1, total: 1 });
    });

    it("청구가 둘이면 저마다 금액이 같은 성과로 간다", async () => {
      const two = [undated(), undated({ id: "c2", amount: 3_000_000 })];
      for (const feeClaims of [two, [...two].reverse()]) expect(await shown(data(feeClaims))).toEqual({ unbilled: [], open: ["둘째 자금"] });
    });

    it("두 성과의 성공보수가 같으면 아직 안 끝난 성과의 것이고, 정산과 같은 날 들어온 돈이면 끝난 성과의 것이다", async () => {
      const outcomes = [first, second({ amount: won(50_000_000) })];
      expect(await shown(data([undated()], { outcomes }))).toEqual({ unbilled: [], open: ["둘째 자금"] });
      const paid = data([undated({ paidAt: "2026-12-05", paidAmount: 5_000_000 })], { outcomes });
      expect(await shown(paid)).toEqual({ unbilled: ["o2"], open: [] });
    });
  });

  describe("청구일 있는 청구도 금액이 다른 받은 성과의 것이면 그 성과로 간다 — 날짜만 가깝다고 붙이면 청구할 돈이 사라진다", () => {
    const first = outcomeRow({ policyName: "첫 자금", receivedAt: "2026-12-08" });
    const second = outcomeRow({ id: "o2", policyName: "둘째 자금", amount: won(30_000_000), receivedAt: "2026-12-10" });
    const paidTier = tier({ 수령일: "2026-12-08", 정산일: "2026-12-12" });
    const mine = (over: Row = {}) => claim({ claimedAt: "2026-12-10", ...over });
    const paidUp = { paidAt: "2026-12-12", paidAmount: 5_000_000 };
    const billOf = (id: string, supply: number, on: string, over: Row = {}): Row =>
      invoiceRow({ id, reportingDate: on, issueDate: on, supplyValue: won(supply), totalAmount: won(supply + supply / 10), ...over });
    const data = (feeClaims: Row[], over: Data = {}): Data => ({
      outcomes: [first, second],
      terms: [termsRow({ feeRates: { policy: 10 }, feeClaims })],
      sheets: [sheet([paidTier])],
      ...over,
    });
    const shown = async (from: Data) => {
      const { unbilled, claims } = await read(from);
      return { unbilled, open: claims.filter((c) => c.paidOn === null).map((c) => c.name) };
    };

    it.each<[string, Data]>([
      ["입금까지 적은 청구", data([mine(paidUp)])],
      ["정산이 성과에 이어진 청구", data([mine(paidUp)], { sheets: [], links: [linkTo("o1")], entries: [entryOf("o1", "2026-12-12", { tiers: [paidTier] })] })],
      ["입금은 정산에만 적힌 청구", data([mine()])],
      ["정산이 없는 청구", data([mine(paidUp)], { sheets: [] })],
      ["입금된 계산서", data([], { invoices: [billOf("i1", 5_000_000, "2026-12-10", { paidAmount: won(5_500_000), paidAt: "2026-12-12" })] })],
      ["제 성과의 수령일에 청구한 것", data([mine({ ...paidUp, claimedAt: "2026-12-08" })])],
    ])("%s — 아직 청구하지 않은 성과는 청구할 것으로 남는다", async (_, from) => {
      expect(await shown(from)).toEqual({ unbilled: ["o2"], open: [] });
      expect(await stakeOf(from)).toEqual({ sum: 3_000_000, known: 1, total: 1 });
    });

    it("다른 성과가 정산으로 끝났어도, 아직 못 받은 청구는 금액이 같은 성과에 선다", async () => {
      const from = data([mine()], { sheets: [sheet([tier({ 총액: 30_000_000, 매출: 3_000_000 })])] });
      expect(await shown(from)).toEqual({ unbilled: [], open: ["첫 자금"] });
      expect(await stakeOf(from)).toEqual({ sum: 5_000_000, known: 1, total: 1 });
    });

    it("같은 날 끊은 계산서 두 장은 번호 차례와 상관없이 저마다 금액이 같은 성과로 간다", async () => {
      for (const [one, two] of [["i1", "i2"], ["i2", "i1"]] as const) {
        const from = data([], { invoices: [billOf(one, 5_000_000, "2026-12-12"), billOf(two, 3_000_000, "2026-12-12")] });
        expect(await shown(from)).toEqual({ unbilled: [], open: ["둘째 자금"] });
      }
    });

    it("금액이 어느 성과의 것도 아니면 지금처럼 날짜로 짝짓는다", async () => {
      const from = data([mine({ amount: 4_000_000 })], { sheets: [] });
      expect(await shown(from)).toEqual({ unbilled: ["o1"], open: ["둘째 자금"] });
    });
  });

  it.each([
    ["지웠으면", []],
    ["수금일을 비웠으면", [{ id: "h1", 확정_노무지원금: 3_000_000, 지원금_수령일: "2026-12-10", 수수료_수금일: "", 확정_수수료: 300_000 }]],
  ])("고용 정산을 보관함에서 %s 사업자번호 없는 옛 줄로 되살리지 않는다", async (_, value) => {
    const phone = "01011112222";
    for (const bizno of ["", "0000000000"]) {
      const data: Data = { outcomes: [grant()], terms: rates(), labor: [sheet([laborTier()], { bizno, phone })], cache: [stored(value)] };
      const got = await read(data, [company({ aliases: [`p:${phone}`] })]);
      expect(got.contract.paidBeforeOn).toBeNull();
      expect([...got.unbilled, ...got.claims.map((c) => c.id)]).toEqual([value.length === 0 ? "g" : "settle:g"]);
    }
  });

  it("자리만 채운 사업자번호가 적힌 줄은 전화번호와 상호로 찾는다 — 버리지도, 남에게 주지도 않는다", async () => {
    const phone = "01011112222";
    const row = sheet([tier()], { bizno: "0000000000", phone });
    for (const mine of [company({ key: `p:${phone}` }), company({ aliases: [`p:${phone}`] })]) {
      const got = await read({ outcomes: [outcomeRow({ customerKey: mine.key })], sheets: [row] }, [mine]);
      expect(got.unbilled).toEqual([]);
      expect(got.contract.paidBeforeOn).toBe("2026-12-12");
    }
    const other = company({ key: "b:2222222222", name: "다라상회", aliases: ["b:0000000000"] });
    const got = await read({ outcomes: [outcomeRow()], sheets: [row] }, [company({ aliases: ["b:0000000000", `p:${phone}`] }), other]);
    expect(got.all.contract.get("b:2222222222")).toEqual({ hasBasis: true, paidBeforeOn: null });
    expect(got.contract.paidBeforeOn).toBe("2026-12-12");
  });

  it("고객이 많아도 표마다 한 번만, 지운 줄과 합친 줄은 빼고, 값은 매개변수로만 묻는다", async () => {
    const got = await read({ outcomes: [outcomeRow()] }, [company(), company({ key: "b:2234567890" }), company({ key: "p:01011112222" })]);
    const calls = got.$queryRawUnsafe.mock.calls;
    expect(calls).toHaveLength(3);
    for (const [query] of calls.slice(0, 2)) {
      for (const part of ["_deletedAt", "_mergedInto", "$1::text[]", "$2::text[]"]) expect(query).toContain(part);
    }
    expect(JSON.stringify(calls.map(([query]) => query))).not.toMatch(/1234567890|01011112222/);
    expect(calls[0]!.slice(1)).toEqual([["1234567890", "2234567890"], ["01011112222"]]);
    expect(calls[2]![1]).toEqual([`secstore:${BIZNO}:labor-subsidy:settlement`, "secstore:2234567890:labor-subsidy:settlement"]);
  });

  it("정산 칸을 못 풀면 지금대로 두고, 받은 적은 모른다고 답한다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const other = company({ key: "b:2222222222" });
    const got = await read({ outcomes: [outcomeRow()], sheets: [sheet("{깨진 글"), sheet([tier()], { id: "s2" })] }, [company(), other]);
    expect(got.unbilled).toEqual(["o1"]);
    expect(got.contract).toEqual({ hasBasis: true });
    expect(got.all.contract.get("b:2222222222")).toEqual({ hasBasis: true, paidBeforeOn: null });
    expect(error).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.mock.calls)).not.toContain("깨진 글");
    error.mockRestore();
  });

  it("정산 줄을 못 읽으면 돈 할 일을 지어내지 않고 실패한다. 계약 근거는 남는다", async () => {
    const { db } = fake({ outcomes: [outcomeRow()] });
    vi.mocked(db.$queryRawUnsafe).mockRejectedValue(new Error("끊김"));
    const readers = moneyReaders(db);
    const ctx = context([company()]);
    await expect(readers.outcomes(ctx)).rejects.toThrow("끊김");
    await expect(readers.claims(ctx)).rejects.toThrow("끊김");
    expect((await readers.contract(ctx)).get(KEY)).toEqual({ hasBasis: true });
  });
});
