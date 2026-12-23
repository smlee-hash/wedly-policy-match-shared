// 「오늘 안내할 고객사」(NO.1061) DB 창구 — 가짜 Prisma 로 읽기 모양·저장 호출 인자·판 번호 충돌.
import { describe, expect, it, vi } from "vitest";
import { guideDayStore, guideSource, writeGuideDocMarks, writeGuideState, type GuideReadDb, type GuideWriteDb } from "./guide-db";
import { EMPTY_GUIDE_STATE, type GuideState } from "./guide-day";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideDayRow, GuideSource } from "./guide-types";
import type { ReadSource, StoredDocMark } from "./types";

const TODAY = "2026-03-02";
const ALIAS = "p:01011112222";

function fakeReadDb(rows: { companies?: unknown[]; states?: unknown[]; days?: unknown[] } = {}) {
  const db = {
    policyDeadlineCompany: { findMany: vi.fn(async () => rows.companies ?? []) },
    policyGuideCompany: { findMany: vi.fn(async () => rows.states ?? []) },
    policyGuideDay: { findMany: vi.fn(async () => rows.days ?? []) },
  };
  const source = guideSource(db as unknown as GuideReadDb, { read: {} as ReadSource, stages: (async () => []) as GuideSource["stages"] });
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
  });

  it("업체 줄 — 담당 첫 이름·지역·업종을 만들고 거르기 조건을 넣는다", async () => {
    const base = { aliases: [ALIAS], companyName: "삼영식품" };
    const { db, source } = fakeReadDb({
      companies: [
        { ...base, customerKey: "b:1", consultantNames: [" 김담당 ", "박담당"], profile: { region: "서울", regionSigungu: "중구", industry: "제조" } },
        { ...base, customerKey: "b:2", consultantNames: [], profile: { region: 3, industry: null } },
        { ...base, customerKey: "b:3", consultantNames: ["김담당"], profile: null },
      ],
    });
    expect(await source.companies({ readerId: "u1", customerKeys: ["b:1"] })).toEqual([
      { ...base, customerKey: "b:1", owner: "김담당", region: "서울 중구", industry: "제조" },
      { ...base, customerKey: "b:2", owner: "", region: "", industry: "" },
      { ...base, customerKey: "b:3", owner: "김담당", region: "", industry: "" },
    ]);
    const select = { customerKey: true, aliases: true, companyName: true, consultantNames: true, profile: true };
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
        { customerKey: "b:1", version: 2, ...state({ nextContact: "2026-03-09", lastContact: "2026-02-20", missed: 1 }) },
        { customerKey: ALIAS, version: 7, ...state({ nextContact: "2026-03-05", guidedOn: "2026-02-10" }) },
      ],
    });
    const rows = await source.states([
      { customerKey: "b:1", aliases: ["b:1", ALIAS] },
      { customerKey: "b:2", aliases: [] },
    ]);
    expect(rows).toEqual([
      {
        customerKey: "b:1",
        state: state({ nextContact: "2026-03-05", lastContact: "2026-02-20", guidedOn: "2026-02-10", missed: 1 }),
        version: 2,
        staleKeys: [ALIAS],
      },
      { customerKey: "b:2", state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] },
    ]);
    expect(db.policyGuideCompany.findMany).toHaveBeenCalledWith({ where: { customerKey: { in: ["b:1", ALIAS, "b:2"] } } });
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
    await guideDayStore(db).saveDays(TODAY, []);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("목록을 넣고, 저장돼 있는 목록의 업체에 연락 줄을 만들어 openSince 를 적는다", async () => {
    const saved = [
      { rows: [{ key: "b:7", reason: "promise", bucketKeys: [] }] },
      { rows: [{ key: "b:1", reason: "turn", bucketKeys: ["A"] }] },
      { rows: [{ key: "b:7", reason: "turn", bucketKeys: [] }] },
    ];
    const { db, tx, transaction } = fakeWriteDb({ saved });
    await guideDayStore(db).saveDays(TODAY, [day]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.policyGuideDay.createMany).toHaveBeenCalledWith({ data: [day], skipDuplicates: true });
    expect(tx.policyGuideDay.findMany).toHaveBeenCalledWith({ where: { dateKey: TODAY } });
    expect(tx.policyGuideCompany.createMany).toHaveBeenCalledWith({
      data: [
        { customerKey: "b:7", updatedBy: "" },
        { customerKey: "b:1", updatedBy: "" },
      ],
      skipDuplicates: true,
    });
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith({
      where: { customerKey: { in: ["b:7", "b:1"] }, openSince: null, OR: [{ lastContact: null }, { lastContact: { lt: TODAY } }] },
      data: { openSince: TODAY },
    });
  });

  it("저장된 목록에 업체가 없으면 연락 줄을 건드리지 않는다", async () => {
    const { db, tx } = fakeWriteDb({ saved: [{ rows: [] }] });
    await guideDayStore(db).saveDays(TODAY, [{ ...day, rows: [] }]);
    expect(tx.policyGuideCompany.createMany).not.toHaveBeenCalled();
    expect(tx.policyGuideCompany.updateMany).not.toHaveBeenCalled();
  });

  it("서류 챙기기 줄은 밀린 안내가 아니라 openSince 를 적지 않는다 — 저장한 줄은 그대로 읽는다", async () => {
    const saved = [
      { rows: [{ key: "b:7", reason: "docs", bucketKeys: ["A"] }] },
      { rows: [{ key: "b:1", reason: "turn", bucketKeys: ["A"] }] },
    ];
    const { db, tx } = fakeWriteDb({ saved });
    await guideDayStore(db).saveDays(TODAY, [day]);
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ customerKey: { in: ["b:1"] } }) }),
    );

    const onlyDocs = fakeWriteDb({ saved: saved.slice(0, 1) });
    await guideDayStore(onlyDocs.db).saveDays(TODAY, [day]);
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

describe("writeGuideState — 연락 상태 쓰기", () => {
  const next = state({ lastContact: TODAY, guidedOn: TODAY });
  const input = { customerKey: "b:1", staleKeys: [] as string[], version: 3, state: next, updatedBy: "u1" };
  const conflict = { status: 409, code: "CONFLICT", message: GUIDE_CONFLICT_MESSAGE };

  it("판 번호가 그대로면 갱신하고 판을 올린 뒤 옛 열쇠 줄을 지운다", async () => {
    const { tx } = fakeWriteDb();
    await writeGuideState(tx, { ...input, staleKeys: [ALIAS] });
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalledWith({
      where: { customerKey: "b:1", version: 3 },
      data: { ...next, version: { increment: 1 }, updatedBy: "u1" },
    });
    expect(tx.policyGuideCompany.create).not.toHaveBeenCalled();
    expect(tx.policyGuideCompany.deleteMany).toHaveBeenCalledWith({ where: { customerKey: { in: [ALIAS] } } });
  });

  it("판 0 이고 줄이 없으면 판 1 로 만든다 — 빈 줄이 있으면 갱신만 한다", async () => {
    const empty = fakeWriteDb({ count: 0 });
    await writeGuideState(empty.tx, { ...input, version: 0 });
    expect(empty.tx.policyGuideCompany.create).toHaveBeenCalledWith({ data: { ...next, customerKey: "b:1", version: 1, updatedBy: "u1" } });
    expect(empty.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const made = fakeWriteDb();
    await writeGuideState(made.tx, { ...input, version: 0 });
    expect(made.tx.policyGuideCompany.create).not.toHaveBeenCalled();
  });

  it("판이 달라졌거나 그사이 줄이 생겼으면 409 — 옛 줄도 지우지 않는다", async () => {
    const moved = fakeWriteDb({ count: 0 });
    await expect(writeGuideState(moved.tx, { ...input, staleKeys: [ALIAS] })).rejects.toMatchObject(conflict);
    expect(moved.tx.policyGuideCompany.create).not.toHaveBeenCalled();
    expect(moved.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const raced = fakeWriteDb({ count: 0 });
    raced.tx.policyGuideCompany.create.mockRejectedValueOnce(Object.assign(new Error("겹침"), { code: "P2002" }));
    await expect(writeGuideState(raced.tx, { ...input, version: 0, staleKeys: [ALIAS] })).rejects.toMatchObject(conflict);
    expect(raced.tx.policyGuideCompany.deleteMany).not.toHaveBeenCalled();

    const broken = fakeWriteDb({ count: 0 });
    broken.tx.policyGuideCompany.create.mockRejectedValueOnce(new Error("연결 끊김"));
    await expect(writeGuideState(broken.tx, { ...input, version: 0 })).rejects.toThrow("연결 끊김");
  });
});
