// 「오늘 안내할 고객사」(NO.1061) DB 창구 — 가짜 Prisma 로 읽기 모양·저장 호출 인자·판 번호 충돌.
import { describe, expect, it, vi } from "vitest";
import {
  guideDayStore,
  guideSource,
  PROFILE_NOT_FOUND,
  readActionPlan,
  wantActionPlan,
  writeGuideDocMarks,
  writeGuideState,
  type ActionPlanRecord,
  type GuideReadDb,
  type GuideWriteDb,
  type AppAccount,
} from "./guide-db";
import { EMPTY_GUIDE_STATE, type GuideState } from "./guide-day";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideDayRow, GuideSource, GuideStateKey } from "./guide-types";
import type { ReadSource, StoredDocMark } from "./types";

const TODAY = "2026-03-02";
const ALIAS = "p:01011112222";

function fakeReadDb(
  rows: { companies?: unknown[]; states?: unknown[]; days?: unknown[]; promises?: unknown[] } = {},
  appAccounts: () => Promise<readonly AppAccount[]> = async () => [],
) {
  const db = {
    consultingPromise: { findMany: vi.fn(async () => rows.promises ?? []) },
    policyDeadlineCompany: { findMany: vi.fn(async () => rows.companies ?? []) },
    policyGuideCompany: { findMany: vi.fn(async () => rows.states ?? []) },
    policyGuideDay: { findMany: vi.fn(async () => rows.days ?? []) },
  };
  const source = guideSource(db as unknown as GuideReadDb, {
    read: {} as ReadSource,
    stages: (async () => []) as GuideSource["stages"],
    appAccounts,
    today: () => TODAY,
  });
  return { db, source };
}

function fakeWriteDb(over: { count?: number; saved?: { rows: unknown }[] } = {}) {
  const tx = {
    policyGuideCompany: {
      create: vi.fn(async () => undefined),
      createMany: vi.fn(async () => undefined),
      updateMany: vi.fn(async () => ({ count: over.count ?? 1 })),
      deleteMany: vi.fn(async () => undefined),
    },
    policyGuideDay: {
      createMany: vi.fn(async () => undefined),
      findMany: vi.fn(async () => over.saved ?? []),
    },
  };
  const db = { $transaction: <T>(fn: (t: GuideWriteDb) => Promise<T>): Promise<T> => fn(tx) };
  return { tx, db, transaction: vi.spyOn(db, "$transaction") };
}

const state = (over: Partial<GuideState>): GuideState => ({ ...EMPTY_GUIDE_STATE, ...over });

describe("guideSource — 읽기", () => {
  it("열쇠 목록이 비면 DB 를 부르지 않는다", async () => {
    const { db, source } = fakeReadDb();
    expect(await source.companies({ customerKeys: [] })).toEqual([]);
    expect(await source.states([])).toEqual([]);
    expect(db.policyDeadlineCompany.findMany).not.toHaveBeenCalled();
    expect(db.policyGuideCompany.findMany).not.toHaveBeenCalled();
    expect(db.consultingPromise.findMany).not.toHaveBeenCalled();
  });

  it("상호가 빈 업체는 사업자번호로 알아보는 이름을 준다", async () => {
    const { source } = fakeReadDb({
      companies: [{ aliases: [], companyName: "", customerKey: "b:1234567890", consultantNames: [], readConsultantIds: [], profile: null }],
    });
    expect((await source.companies({}))[0]?.companyName).toBe("상호 없음 (사업자번호 123-45-67890)");
  });

  describe("담당의 계정 — ERP 계정이 없어도 컨설턴트 앱 계정이 있으면 있는 것이다", () => {
    const row = (customerKey: string, consultantNames: string[], readConsultantIds: string[] = []) => ({
      customerKey, aliases: [], companyName: "삼영식품", consultantNames, readConsultantIds, profile: null,
    });
    const approved = (...names: string[]): AppAccount[] => names.map((name) => ({ name, approved: true }));
    const accountsOf = async (companies: unknown[], accounts: AppAccount[]) =>
      (await fakeReadDb({ companies }, async () => accounts).source.companies({})).map((c) => c.ownerHasAccount);

    it("앱 계정 이름과 같은 담당이 한 명이라도 있으면 있음, 없으면 없음", async () => {
      const rows = [row("b:1", [" 이담당 "]), row("b:2", ["최담당", "이담당"]), row("b:3", ["이담당님"]), row("b:4", [])];
      expect(await accountsOf(rows, approved("이담당"))).toEqual([true, true, false, false]);
    });

    it("이름이 빈 앱 계정은 담당 없는 고객사와 이어지지 않는다", async () => {
      expect(await accountsOf([row("b:1", [""]), row("b:2", ["  "])], approved(""))).toEqual([false, false]);
    });

    it("승인 전이거나 중지된 앱 계정은 계정이 아니다", async () => {
      expect(await accountsOf([row("b:1", ["이담당"])], [{ name: "이담당", approved: false }])).toEqual([false]);
    });

    it("같은 이름의 앱 계정이 둘이면 누구인지 정하지 않는다 — ERP 계정을 찾는 규칙과 같다", async () => {
      expect(await accountsOf([row("b:1", ["이담당"])], approved("이담당", " 이담당 "))).toEqual([false]);
      const oneStopped = [...approved("이담당"), { name: "이담당", approved: false }];
      expect(await accountsOf([row("b:1", ["이담당"])], oneStopped)).toEqual([false]);
    });

    it("앱 계정의 이름도 ERP 계정 번호도 고객사 줄에 새로 싣지 않는다", async () => {
      const { source } = fakeReadDb({ companies: [row("b:1", ["이담당"])] }, async () => approved("이담당"));
      const [company] = await source.companies({});
      expect(company?.ownerHasAccount).toBe(true);
      expect(Object.keys(company ?? {}).filter((key) => /account|consultantId/i.test(key))).toEqual(["ownerHasAccount"]);
    });

    it("모두 ERP 계정이 있으면 앱 계정을 읽지 않는다", async () => {
      const appAccounts = vi.fn(async (): Promise<AppAccount[]> => []);
      const { source } = fakeReadDb({ companies: [row("b:1", ["김담당"], ["u1"])] }, appAccounts);
      expect((await source.companies({}))[0]?.ownerHasAccount).toBe(true);
      expect(appAccounts).not.toHaveBeenCalled();
    });

    it("앱 계정을 못 읽으면 「계정 없음」으로 넘기지 않고 멈춘다", async () => {
      const { source } = fakeReadDb({ companies: [row("b:1", ["이담당"])] }, async () => {
        throw new Error("계정 목록을 읽지 못했습니다");
      });
      await expect(source.companies({})).rejects.toThrow("계정 목록을 읽지 못했습니다");
    });
  });

  it.each([
    ["번호 없음 · 못 찾음", "", PROFILE_NOT_FOUND, true],
    ["번호 없음 · 아직 안 찾아봄", "", null, false],
    ["번호 없음 · 다른 오류", "", "조회 시간이 넘었습니다", false],
    ["번호 있음 · 못 찾음", "1234567890", PROFILE_NOT_FOUND, false],
    ["번호 있음 · 찾음", "1234567890", null, false],
  ])("사업자등록증을 받아야 하는 고객 — %s", async (_name, bizno, error, expected) => {
    const company = { aliases: [], companyName: "가나상사", customerKey: "p:01000000000", consultantNames: [], readConsultantIds: [], profile: null };
    const { source } = fakeReadDb({ companies: [{ ...company, bizno, error }] });
    expect((await source.companies({}))[0]?.needsBizCert).toBe(expected);
  });

  it("업체 줄 — 담당 첫 이름·지역·업종을 만들고 거르기 조건을 넣는다", async () => {
    const base = { aliases: [ALIAS], companyName: "삼영식품" };
    const { db, source } = fakeReadDb({
      companies: [
        { ...base, customerKey: "b:1", consultantNames: [" 김담당 ", "박담당"], readConsultantIds: ["u1"], profile: { region: "서울", regionSigungu: "중구", industry: "제조", employeeCount: 12 } },
        { ...base, customerKey: "b:2", consultantNames: [], readConsultantIds: [], profile: { region: 3, industry: null, employeeCount: "12" } },
        { ...base, customerKey: "b:3", consultantNames: ["김담당"], readConsultantIds: [], profile: null },
      ],
    });
    expect(await source.companies({ readerId: "u1", customerKeys: ["b:1"] })).toEqual([
      { ...base, customerKey: "b:1", owner: "김담당", ownerHasAccount: true, needsBizCert: false, region: "서울 중구", industry: "제조", employees: 12 },
      { ...base, customerKey: "b:2", owner: "", ownerHasAccount: false, needsBizCert: false, region: "", industry: "" },
      { ...base, customerKey: "b:3", owner: "김담당", ownerHasAccount: false, needsBizCert: false, region: "", industry: "" },
    ]);
    const select = { customerKey: true, aliases: true, companyName: true, consultantNames: true, readConsultantIds: true, profile: true, bizno: true, error: true };
    expect(db.policyDeadlineCompany.findMany).toHaveBeenCalledWith({
      where: { readConsultantIds: { has: "u1" }, customerKey: { in: ["b:1"] } },
      select,
    });
    await source.companies({});
    expect(db.policyDeadlineCompany.findMany).toHaveBeenLastCalledWith({ where: {}, select });
  });

  it("별칭 줄을 합치고, 본 열쇠의 판 번호와 지울 옛 열쇠를 낸다", async () => {
    const { db, source } = fakeReadDb({
      states: [
        { customerKey: "b:1", ownerName: "", version: 2, ...state({ nextContact: "2026-03-09", lastContact: "2026-02-20", missed: 1 }) },
        { customerKey: ALIAS, ownerName: "삼영식품", version: 7, ...state({ nextContact: "2026-03-05", guidedOn: "2026-02-10" }) },
      ],
    });
    const rows = await source.states([
      { customerKey: "b:1", aliases: ["b:1", ALIAS], companyName: "㈜삼영식품" },
      { customerKey: "b:2", aliases: [], companyName: "가나상사" },
    ]);
    expect(rows).toEqual([
      {
        customerKey: "b:1",
        state: state({ nextContact: "2026-03-05", lastContact: "2026-02-20", guidedOn: "2026-02-10", missed: 1 }), stored: state({ nextContact: "2026-03-05", lastContact: "2026-02-20", guidedOn: "2026-02-10", missed: 1 }),
        version: 2,
        staleKeys: [{ customerKey: ALIAS, ownerName: "삼영식품" }],
      },
      { customerKey: "b:2", state: EMPTY_GUIDE_STATE, stored: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] },
    ]);
    expect(db.policyGuideCompany.findMany).toHaveBeenCalledWith({ where: { customerKey: { in: ["b:1", ALIAS, "b:2"] } } });
  });

  it("전화번호가 같아도 상호가 다른 고객사의 연락 상태는 합치지도 지우지도 않는다", async () => {
    const { source } = fakeReadDb({
      states: [
        { customerKey: ALIAS, ownerName: "다라유통", version: 4, ...state({ nextContact: "2026-03-05", guidedOn: TODAY, lastContact: TODAY }) },
        { customerKey: ALIAS, ownerName: "가나상사", version: 1, ...state({ lastContact: "2026-02-20" }) },
      ],
    });
    const rows = await source.states([
      { customerKey: "b:1", aliases: [ALIAS], companyName: "(주)가나상사" },
      { customerKey: ALIAS, aliases: [], companyName: "다라유통" },
      { customerKey: "b:3", aliases: [ALIAS], companyName: "마바건설" },
    ]);
    expect(rows).toEqual([
      { customerKey: "b:1", state: state({ lastContact: "2026-02-20" }), stored: state({ lastContact: "2026-02-20" }), version: 0, staleKeys: [{ customerKey: ALIAS, ownerName: "가나상사" }] },
      { customerKey: ALIAS, state: state({ nextContact: "2026-03-05", guidedOn: TODAY, lastContact: TODAY }), stored: state({ nextContact: "2026-03-05", guidedOn: TODAY, lastContact: TODAY }), version: 4, staleKeys: [] },
      { customerKey: "b:3", state: EMPTY_GUIDE_STATE, stored: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] },
    ]);
  });

  it("본점과 지점이 전화번호를 같이 써도 서로의 줄을 잇지 않고, 상호가 빈 고객사는 자기 줄을 읽는다", async () => {
    const { source } = fakeReadDb({
      states: [
        { customerKey: ALIAS, ownerName: "가나상사", version: 3, ...state({ lastContact: "2026-02-20" }) },
        { customerKey: "p:01033334444", ownerName: "", version: 2, ...state({ missed: 1 }) },
      ],
    });
    const rows = await source.states([
      { customerKey: "b:1", aliases: [ALIAS], companyName: "가나상사 서울지점" },
      { customerKey: "p:01033334444", aliases: [], companyName: "" },
    ]);
    expect(rows).toEqual([
      { customerKey: "b:1", state: EMPTY_GUIDE_STATE, stored: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] },
      { customerKey: "p:01033334444", state: state({ missed: 1 }), stored: state({ missed: 1 }), version: 2, staleKeys: [] },
    ]);
  });

  it("통화로 한 연락 약속을 다음 연락일에 합친다 — 이른 쪽을 남기고, 약속 뒤에 결과를 적었으면 그 결과를 따른다", async () => {
    const promise = (customerKey: string, madeOn: string, dueDate: string) => ({ customerKey, madeOn, dueDate });
    const { db, source } = fakeReadDb({
      states: [
        { customerKey: "b:2", ownerName: "", version: 1, ...state({ nextContact: "2026-03-04", lastContact: "2026-02-27" }) },
        { customerKey: "b:3", ownerName: "", version: 1, ...state({ nextContact: "2026-03-10", lastContact: "2026-02-27" }) },
        { customerKey: "b:4", ownerName: "", version: 1, ...state({ lastContact: "2026-02-27" }) },
        { customerKey: "b:5", ownerName: "", version: 1, ...state({ nextContact: "2026-03-05", lastContact: TODAY }) },
      ],
      promises: [
        promise("b:1", "2026-02-20", "2026-03-06"),
        promise("b:1", "2026-02-20", "2026-02-26"),
        promise("b:2", "2026-02-27", "2026-03-06"),
        promise("b:3", "2026-02-27", "2026-03-06"),
        promise("b:4", "2026-02-20", "2026-03-06"),
        promise("b:5", TODAY, TODAY),
      ],
    });
    const rows = await source.states(["b:1", "b:2", "b:3", "b:4", "b:5"].map((customerKey) => ({ customerKey, aliases: [], companyName: "가나상사" })));
    expect(rows.map((r) => r.state.nextContact)).toEqual(["2026-02-26", "2026-03-04", "2026-03-06", null, "2026-03-05"]);
    expect(rows.map((r) => r.version)).toEqual([0, 1, 1, 1, 1]);
    // 약속을 합치기 전에 저장돼 있던 값도 그대로 낸다 — 할 일은 사람이 정한 날과 통화 약속을 따로 센다.
    expect(rows.map((r) => r.stored?.nextContact)).toEqual([null, "2026-03-04", "2026-03-10", null, "2026-03-05"]);
    expect(db.consultingPromise.findMany).toHaveBeenCalledWith({
      where: {
        customerKey: { in: ["b:1", "b:2", "b:3", "b:4", "b:5"] },
        kind: "contact",
        state: { in: ["planned", "missed", "unchecked"] },
        markedState: null,
        dueDate: { gte: "2026-01-31" },
      },
      select: { customerKey: true, madeOn: true, dueDate: true },
    });
  });

  it("전화번호 별칭의 약속은 다른 업체 것일 수 있어 읽지 않는다 — 본 열쇠가 전화번호인 업체는 읽는다", async () => {
    const { db, source } = fakeReadDb({ promises: [{ customerKey: "b:9", madeOn: "2026-02-20", dueDate: "2026-03-06" }] });
    const rows = await source.states([
      { customerKey: "b:1", aliases: ["b:1", "b:9", ALIAS], companyName: "가나상사" },
      { customerKey: "p:01033334444", aliases: [], companyName: "다라유통" },
    ]);
    expect(rows.map((r) => r.state.nextContact)).toEqual(["2026-03-06", null]);
    expect(db.consultingPromise.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ customerKey: { in: ["b:1", "b:9", "p:01033334444"] } }) }),
    );
  });

  it("목록의 틀린 JSON 줄은 버린다", async () => {
    const good = { key: "b:1", reason: "turn", bucketKeys: ["A"] };
    const day = { owner: "김담당", dateKey: TODAY, empty: ["b:9"], roundStartedOn: "2026-02-23", endsOn: "2026-03-20" };
    const { source } = fakeReadDb({
      days: [
        {
          ...day,
          rows: [good, { ...good, key: 1 }, { ...good, reason: "x" }, { ...good, bucketKeys: [1] }, { key: "b:2" }, null, "b:3"],
          later: [{ key: "b:4", on: "2026-03-10" }, { key: "b:5" }, 3],
        },
        { ...day, owner: "박담당", rows: "깨짐", later: null },
      ],
    });
    expect(await source.days(TODAY)).toEqual([
      { ...day, rows: [good], later: [{ key: "b:4", on: "2026-03-10" }] },
      { ...day, owner: "박담당", rows: [], later: [] },
    ]);
  });

  it("담당마다 앞선 가장 최근 목록의 바퀴 시작일을 묻는다", async () => {
    const { db, source } = fakeReadDb({ days: [{ owner: "김담당", roundStartedOn: "2026-02-23" }] });
    expect(await source.lastRounds(TODAY)).toEqual([{ owner: "김담당", roundStartedOn: "2026-02-23" }]);
    expect(db.policyGuideDay.findMany).toHaveBeenCalledWith({
      where: { dateKey: { lt: TODAY } },
      orderBy: [{ owner: "asc" }, { dateKey: "desc" }],
      distinct: ["owner"],
    });
  });
});

describe("guideDayStore — 아침 목록 저장", () => {
  const day: GuideDayRow = {
    owner: "김담당",
    dateKey: TODAY,
    roundStartedOn: "2026-02-23",
    rows: [{ key: "b:1", reason: "turn", bucketKeys: ["A"] }],
    later: [{ key: "b:4", on: "2026-03-10" }],
    empty: [],
    endsOn: "2026-03-20",
  };

  it("빈 목록이면 DB 를 부르지 않는다", async () => {
    const { db, transaction } = fakeWriteDb();
    await guideDayStore(db).saveDays(TODAY, [], []);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("목록을 넣고, 저장돼 있는 목록의 업체에 연락 줄을 만들어 openSince 를 적는다", async () => {
    const saved = [
      { rows: [{ key: "b:7", reason: "promise", bucketKeys: [] }] },
      { rows: [{ key: "b:1", reason: "turn", bucketKeys: ["A"] }] },
      { rows: [{ key: "b:7", reason: "turn", bucketKeys: [] }] },
    ];
    const { db, tx, transaction } = fakeWriteDb({ saved });
    await guideDayStore(db).saveDays(TODAY, [day], []);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.policyGuideDay.createMany).toHaveBeenCalledWith({ data: [day], skipDuplicates: true });
    expect(tx.policyGuideDay.findMany).toHaveBeenCalledWith({ where: { dateKey: TODAY } });
    expect(tx.policyGuideCompany.createMany).toHaveBeenCalledWith({
      data: [
        { customerKey: "b:7", ownerName: "", updatedBy: "" },
        { customerKey: "b:1", ownerName: "", updatedBy: "" },
      ],
      skipDuplicates: true,
    });
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith({
      where: {
        openSince: null,
        AND: [
          { OR: [{ customerKey: "b:7", ownerName: "" }, { customerKey: "b:1", ownerName: "" }] },
          { OR: [{ lastContact: null }, { lastContact: { lt: TODAY } }] },
        ],
      },
      data: { openSince: TODAY },
    });
  });

  it("전화번호 열쇠는 상호까지 적고, 상호를 모르는 전화번호 열쇠는 건드리지 않는다", async () => {
    const row = (key: string) => ({ key, reason: "turn", bucketKeys: ["A"] });
    const { db, tx } = fakeWriteDb({ saved: [{ rows: [row(ALIAS), row("p:01099998888")] }] });
    await guideDayStore(db).saveDays(TODAY, [day], [{ customerKey: ALIAS, companyName: "㈜다라유통" }]);
    const owned = { customerKey: ALIAS, ownerName: "다라유통" };
    expect(tx.policyGuideCompany.createMany).toHaveBeenCalledWith({ data: [{ ...owned, updatedBy: "" }], skipDuplicates: true });
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ AND: expect.arrayContaining([{ OR: [owned] }]) }) }),
    );
  });

  it("저장된 목록에 업체가 없으면 연락 줄을 건드리지 않는다", async () => {
    const { db, tx } = fakeWriteDb({ saved: [{ rows: [] }] });
    await guideDayStore(db).saveDays(TODAY, [{ ...day, rows: [] }], []);
    expect(tx.policyGuideCompany.createMany).not.toHaveBeenCalled();
    expect(tx.policyGuideCompany.updateMany).not.toHaveBeenCalled();
  });

  it("서류 챙기기 줄은 밀린 안내가 아니라 openSince 를 적지 않는다 — 저장한 줄은 그대로 읽는다", async () => {
    const saved = [
      { rows: [{ key: "b:7", reason: "docs", bucketKeys: ["A"] }] },
      { rows: [{ key: "b:1", reason: "turn", bucketKeys: ["A"] }] },
    ];
    const { db, tx } = fakeWriteDb({ saved });
    await guideDayStore(db).saveDays(TODAY, [day], []);
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ AND: expect.arrayContaining([{ OR: [{ customerKey: "b:1", ownerName: "" }] }]) }) }),
    );

    const onlyDocs = fakeWriteDb({ saved: saved.slice(0, 1) });
    await guideDayStore(onlyDocs.db).saveDays(TODAY, [day], []);
    expect(onlyDocs.tx.policyGuideCompany.createMany).not.toHaveBeenCalled();
    expect(onlyDocs.tx.policyGuideCompany.updateMany).not.toHaveBeenCalled();

    const row = { owner: "김담당", dateKey: TODAY, later: [], empty: [], roundStartedOn: "2026-02-23", endsOn: "2026-03-20" };
    const { source } = fakeReadDb({ days: [{ ...row, rows: saved[0].rows }] });
    expect(await source.days(TODAY)).toEqual([{ ...row, rows: saved[0].rows }]);
  });
});

describe("writeGuideDocMarks — 서류 표시 쓰기", () => {
  const at = new Date("2026-03-02T01:00:00Z");
  const mark = (docKey: string): StoredDocMark => ({
    customerKey: "b:1",
    ownerName: "",
    bucketKey: "A",
    docKey,
    state: "ready",
    updatedBy: "김컨설",
    updatedAt: at,
  });
  const fakeDocsDb = () => ({ policyGuideDoc: { createMany: vi.fn(async () => undefined), updateMany: vi.fn(async () => undefined) } });

  it("없는 줄은 만들고, 있는 줄은 같은 묶음을 한 번에 덮는다", async () => {
    const tx = fakeDocsDb();
    await writeGuideDocMarks(tx, [mark("bizReg"), mark("labor")]);
    expect(tx.policyGuideDoc.createMany).toHaveBeenCalledWith({ data: [mark("bizReg"), mark("labor")], skipDuplicates: true });
    expect(tx.policyGuideDoc.updateMany).toHaveBeenCalledWith({
      where: { customerKey: "b:1", ownerName: "", bucketKey: "A", docKey: { in: ["bizReg", "labor"] } },
      data: { state: "ready", updatedBy: "김컨설", updatedAt: at },
    });
  });

  it("쓸 줄이 없으면 DB 를 부르지 않는다", async () => {
    const tx = fakeDocsDb();
    await writeGuideDocMarks(tx, []);
    expect(tx.policyGuideDoc.createMany).not.toHaveBeenCalled();
    expect(tx.policyGuideDoc.updateMany).not.toHaveBeenCalled();
  });
});

describe("readActionPlan·wantActionPlan — 실행 계획 줄", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 2, day));
  const plan = { client: [], consultant: [{ id: "consultant-1", text: "전년도 매출 확인", why: "", source: "company", quote: "매출 확인 필요" }] };
  const row = (over: Partial<ActionPlanRecord> = {}): ActionPlanRecord => ({
    customerKey: "b:1",
    ownerName: "",
    bucketKey: "A",
    status: "ready",
    plan,
    writtenAt: at(1),
    updatedAt: at(1),
    ...over,
  });
  const fakePlanDb = (rows: ActionPlanRecord[]) => ({
    policyDeadlineCompany: { findMany: vi.fn(async () => [{ customerKey: "b:1", aliases: [ALIAS], companyName: "가나" }]) },
    policyActionPlan: { findMany: vi.fn(async () => rows) },
  });
  const read = (rows: ActionPlanRecord[]) => readActionPlan(fakePlanDb(rows), { customerKey: "b:1", companyName: "가나" }, "A");

  it("옛 열쇠까지 읽고, 상호가 다른 전화 줄은 뺀다", async () => {
    const db = fakePlanDb([row({ customerKey: ALIAS, ownerName: "다라" })]);
    expect(await readActionPlan(db, { customerKey: "b:1", companyName: "가나" }, "A")).toBeNull();
    expect(db.policyActionPlan.findMany).toHaveBeenCalledWith({ where: { customerKey: { in: ["b:1", ALIAS] }, bucketKey: "A" } });
    expect(await read([row({ customerKey: ALIAS, ownerName: "가나" })])).toMatchObject({ customerKey: "b:1", status: "ready", plan });
    // 전화번호를 같이 쓰는 지점의 글은 상호가 이 업체를 품어도 남의 것이다.
    expect(await read([row({ customerKey: ALIAS, ownerName: "가나부산지점" })])).toBeNull();
  });

  it("글이 있는 줄을 먼저, 둘 다 있으면 나중 것을 고른다", async () => {
    const wanted = row({ status: "wanted", plan: null, writtenAt: null, updatedAt: at(5) });
    const old = row({ customerKey: ALIAS, ownerName: "가나" });
    expect(await read([wanted, old])).toMatchObject({ status: "ready", writtenAt: at(1) });
    expect(await read([old, row({ writtenAt: at(3), updatedAt: at(3) })])).toMatchObject({ writtenAt: at(3) });
    expect(await read([wanted])).toEqual({ customerKey: "b:1", bucketKey: "A", status: "wanted", plan: null, writtenAt: null });
  });

  it("모르는 상태는 실패로, 모양이 깨진 글은 없는 것으로 읽는다", async () => {
    expect(await read([row({ status: "이상함", plan: { client: "?" } })])).toMatchObject({ status: "failed", plan: null });
  });

  it("없으면 만들고, 만드는 중이 아닌 줄만 다시 올린다", async () => {
    const db = { policyActionPlan: { createMany: vi.fn(async () => undefined), updateMany: vi.fn(async () => undefined) } };
    const asked = { customerKey: "b:1", ownerName: "", bucketKey: "A", requestedBy: "김컨설", requestedAt: at(2) };
    await wantActionPlan(db, asked);
    expect(db.policyActionPlan.createMany).toHaveBeenCalledWith({ data: [{ ...asked, status: "wanted", updatedAt: at(2) }], skipDuplicates: true });
    expect(db.policyActionPlan.updateMany).toHaveBeenCalledWith({
      where: { customerKey: "b:1", ownerName: "", bucketKey: "A", status: { in: ["failed", "ready"] } },
      data: { status: "wanted", requestedBy: "김컨설", requestedAt: at(2), updatedAt: at(2) },
    });
  });
});

describe("writeGuideState — 연락 상태 쓰기", () => {
  const next = state({ lastContact: TODAY, guidedOn: TODAY });
  const STALE = { customerKey: ALIAS, ownerName: "가나상사" };
  const input = { customerKey: "b:1", ownerName: "", staleKeys: [] as GuideStateKey[], version: 3, state: next, updatedBy: "u1" };
  const conflict = { status: 409, code: "CONFLICT", message: GUIDE_CONFLICT_MESSAGE };

  it("판 번호가 그대로면 갱신하고 판을 올린 뒤 옛 열쇠 줄을 지운다", async () => {
    const { tx } = fakeWriteDb();
    await writeGuideState(tx, { ...input, staleKeys: [STALE] });
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith({
      where: { customerKey: "b:1", ownerName: "", version: 3 },
      data: { ...next, version: { increment: 1 }, updatedBy: "u1" },
    });
    expect(tx.policyGuideCompany.create).not.toHaveBeenCalled();
    expect(tx.policyGuideCompany.deleteMany).toHaveBeenCalledWith({ where: { OR: [STALE] } });
  });

  it("판 0 이고 줄이 없으면 판 1 로 만든다 — 빈 줄이 있으면 갱신만 한다", async () => {
    const empty = fakeWriteDb({ count: 0 });
    await writeGuideState(empty.tx, { ...input, version: 0 });
    expect(empty.tx.policyGuideCompany.create).toHaveBeenCalledWith({ data: { ...next, customerKey: "b:1", ownerName: "", version: 1, updatedBy: "u1" } });
    expect(empty.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const made = fakeWriteDb();
    await writeGuideState(made.tx, { ...input, version: 0 });
    expect(made.tx.policyGuideCompany.create).not.toHaveBeenCalled();
  });

  it("판이 달라졌거나 그사이 줄이 생겼으면 409 — 옛 줄도 지우지 않는다", async () => {
    const moved = fakeWriteDb({ count: 0 });
    await expect(writeGuideState(moved.tx, { ...input, staleKeys: [STALE] })).rejects.toMatchObject(conflict);
    expect(moved.tx.policyGuideCompany.create).not.toHaveBeenCalled();
    expect(moved.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const raced = fakeWriteDb({ count: 0 });
    raced.tx.policyGuideCompany.create.mockRejectedValueOnce(Object.assign(new Error("겹침"), { code: "P2002" }));
    await expect(writeGuideState(raced.tx, { ...input, version: 0, staleKeys: [STALE] })).rejects.toMatchObject(conflict);
    expect(raced.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const broken = fakeWriteDb({ count: 0 });
    broken.tx.policyGuideCompany.create.mockRejectedValueOnce(new Error("연결 끊김"));
    await expect(writeGuideState(broken.tx, { ...input, version: 0 })).rejects.toThrow("연결 끊김");
  });
});
