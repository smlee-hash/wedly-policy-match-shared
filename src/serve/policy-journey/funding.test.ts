// 작업판이 만들고 고치는 신청 줄과 그 되돌리기(NO.1092).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changedFirst, type JourneyContext } from "./action-types";
import { fundingsOf, saveReceipt, undoFunding, type FundingDb, type FundingRow } from "./funding";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const ctx: JourneyContext = {
  customer: { customerKey: "b:1234567890", aliases: [], companyName: "한빛테크" },
  actor: { via: "guide", name: "김담당", erpUserId: "u1" },
  accountId: "u1",
  app: "erp",
  now: NOW,
  isDayOff: () => false,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
};
const entry = (action: string, over: object = {}) => ({ at: NOW.toISOString(), byId: "u1", byName: "김담당", action, requestId: "", ...over });

type Row = FundingRow & Record<string, unknown>;
const rows = new Map<string, Row>();
const db: FundingDb = {
  consultingFunding: {
    findUnique: async ({ where }) => {
      const found = [...rows.values()].find((r) => ("id" in where ? r.id === where.id : r.outcomeId === where.outcomeId));
      return structuredClone(found ?? null);
    },
    // 거른 조건만 그대로 본다. 조건을 빠뜨리면 시험이 잡는다.
    findMany: async ({ where }) => {
      const conditions = Object.entries<{ in: string[] } | null>(where);
      const picked = (r: Row) => conditions.every(([key, want]) => (want === null ? r[key] === null : want.in.includes(String(r[key]))));
      return [...rows.values()].filter(picked).map((r) => structuredClone(r));
    },
    create: async ({ data }) => {
      const row = { version: 1, ...data, id: `f${rows.size + 1}` } as unknown as Row;
      rows.set(row.id, row);
      return structuredClone(row);
    },
    updateMany: async ({ where, data }) => {
      const row = rows.get(where.id);
      if (!row || row.version !== where.version) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    },
  },
};

const linked: Row = { id: "f1", customerKey: "b:1234567890", name: "수출바우처", outcomeId: "o1", receiptNo: "A-1", version: 4, history: [{ action: "applied" }] };
const waiting = (id: string, over: Partial<Row> = {}): Row => ({
  ...{ id, customerKey: "b:1234567890", name: "수출 바우처", outcomeId: null, receiptNo: "", closedAt: null, version: 4, history: [] },
  ...over,
});
const input = { outcomeId: "o1", receiptNo: "B-2", title: "수출바우처", agency: "중소벤처기업부" };

beforeEach(() => rows.clear());

describe("접수 번호 적기", () => {
  it("이어진 신청 줄이 없으면 카드와 같은 꼴로 한 줄을 만든다", async () => {
    expect(await saveReceipt(db, input, ctx)).toStrictEqual({ fundingId: "f1", sides: [{ on: "funding", id: "f1", version: 1, before: null }] });
    expect(rows.get("f1")).toStrictEqual({
      id: "f1",
      version: 1,
      customerKey: "b:1234567890",
      name: "수출바우처",
      agency: "중소벤처기업부",
      source: "manual",
      receiptNo: "B-2",
      outcomeId: "o1",
      docs: [],
      docsDoneAt: NOW,
      pickedById: "u1",
      pickedByName: "김담당",
      pickedAt: NOW,
      createdAt: NOW,
      history: [entry("link")],
    });
  });

  it("이어진 신청 줄이 있으면 번호만 고치고 앞 번호를 남긴다", async () => {
    rows.set("f1", structuredClone(linked));
    expect(await saveReceipt(db, input, ctx)).toStrictEqual({ fundingId: "f1", sides: [{ on: "funding", id: "f1", version: 5, before: { receiptNo: "A-1" } }] });
    expect(rows.get("f1")).toStrictEqual({ ...linked, receiptNo: "B-2", version: 5, history: [{ action: "applied" }, entry("receipt", { prev: { receiptNo: "A-1" } })] });
  });

  it("같은 번호면 쓰지 않는다", async () => {
    rows.set("f1", structuredClone(linked));
    expect(await saveReceipt(db, { ...input, receiptNo: "A-1" }, ctx)).toStrictEqual({ fundingId: "f1", sides: [] });
    expect(rows.get("f1")).toStrictEqual(linked);
  });

  it("카드에서 골라 둔 같은 이름의 줄이 하나면 새로 만들지 않고 그 줄을 잇는다", async () => {
    rows.set("f1", waiting("f1"));
    rows.set("f2", waiting("f2", { name: "다른 정책" }));
    rows.set("f3", waiting("f3", { closedAt: NOW }));
    rows.set("f4", waiting("f4", { customerKey: "b:9999999999" }));
    expect(await saveReceipt(db, input, ctx)).toStrictEqual({ fundingId: "f1", sides: [{ on: "funding", id: "f1", version: 5, before: { receiptNo: "", outcomeId: null } }] });
    expect(rows.get("f1")).toStrictEqual({ ...waiting("f1"), outcomeId: "o1", receiptNo: "B-2", version: 5, history: [entry("applied", { prev: { receiptNo: "" } })] });
    expect(rows.size).toBe(4);
  });

  it("번호 없이 신청해도 기다리던 줄은 잇고, 없으면 만들지 않는다", async () => {
    rows.set("f1", waiting("f1"));
    await saveReceipt(db, { ...input, receiptNo: "" }, ctx);
    expect(rows.get("f1")).toMatchObject({ outcomeId: "o1", receiptNo: "" });
    rows.clear();
    expect(await saveReceipt(db, { ...input, receiptNo: "" }, ctx)).toStrictEqual({ fundingId: null, sides: [] });
    expect(rows.size).toBe(0);
  });

  it("같은 이름으로 기다리는 줄이 둘이면 잇지 않고 새로 만든다", async () => {
    rows.set("f1", waiting("f1"));
    rows.set("f2", waiting("f2"));
    expect(await saveReceipt(db, input, ctx)).toMatchObject({ fundingId: "f3" });
    expect(rows.get("f1")).toStrictEqual(waiting("f1"));
  });

  it("이어진 줄에 번호 없이 다시 신청해도 앞 번호를 지우지 않는다", async () => {
    rows.set("f1", structuredClone(linked));
    expect(await saveReceipt(db, { ...input, receiptNo: "" }, ctx)).toStrictEqual({ fundingId: "f1", sides: [] });
    expect(rows.get("f1")).toStrictEqual(linked);
  });

  it("그사이 다른 저장이 이 성과 줄의 신청 줄을 먼저 만들었으면 409", async () => {
    vi.spyOn(db.consultingFunding, "create").mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));
    await expect(saveReceipt(db, input, ctx)).rejects.toMatchObject({ status: 409, message: changedFirst().message });
  });

  it("만들 때 다른 까닭의 오류는 그대로 넘긴다", async () => {
    vi.spyOn(db.consultingFunding, "create").mockRejectedValueOnce(Object.assign(new Error("끊김"), { code: "P1001" }));
    await expect(saveReceipt(db, input, ctx)).rejects.toMatchObject({ code: "P1001" });
  });

  it("성과 줄 번호로 신청 줄을 모아 읽는다", async () => {
    rows.set("f1", structuredClone(linked));
    rows.set("f2", { ...structuredClone(linked), id: "f2", outcomeId: "o9" });
    expect((await fundingsOf(db, ["o1", "o2"])).map((r) => r.id)).toStrictEqual(["f1"]);
  });
});

describe("신청 줄 되돌리기", () => {
  it("그 저장이 만든 줄은 이은 데를 비우고 카드의 되돌리기와 같은 까닭으로 닫는다", async () => {
    rows.set("f1", structuredClone(linked));
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: null }, ctx);
    expect(rows.get("f1")).toStrictEqual({
      ...linked,
      outcomeId: null,
      closedAt: NOW,
      closedReason: "결과를 되돌려 닫음",
      version: 5,
      history: [{ action: "applied" }, entry("undo", { prev: { outcomeId: "o1" } })],
    });
  });

  it("번호만 고친 줄은 앞 번호로 돌린다", async () => {
    rows.set("f1", structuredClone(linked));
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: { receiptNo: "" } }, ctx);
    expect(rows.get("f1")).toStrictEqual({ ...linked, receiptNo: "", version: 5, history: [{ action: "applied" }, entry("undo")] });
  });

  it("이은 줄은 이은 데를 풀고 닫지 않는다", async () => {
    rows.set("f1", { ...structuredClone(linked), closedAt: null });
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: { receiptNo: "", outcomeId: null } }, ctx);
    expect(rows.get("f1")).toMatchObject({ outcomeId: null, receiptNo: "", closedAt: null, version: 5 });
    expect((rows.get("f1")!.history as unknown[]).at(-1)).toStrictEqual(entry("undo", { prev: { outcomeId: "o1" } }));
  });

  it("그 뒤에 고친 줄은 409 이고 그대로 둔다", async () => {
    rows.set("f1", structuredClone(linked));
    await expect(undoFunding(db, { on: "funding", id: "f1", version: 3, before: null }, ctx)).rejects.toMatchObject({ status: 409 });
    expect(rows.get("f1")).toStrictEqual(linked);
  });

  it("되돌리며 닫은 줄은 다시 열어 그 성과 줄에 잇는다", async () => {
    rows.set("f1", { ...structuredClone(linked), outcomeId: null, closedAt: NOW, closedReason: "결과를 되돌려 닫음" });
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: null, closedFrom: "o1" }, ctx);
    expect(rows.get("f1")).toStrictEqual({ ...linked, closedAt: null, closedReason: null, version: 5, history: [{ action: "applied" }, entry("undo")] });
  });

  it("앞 값에 이은 성과 줄이 있으면 번호와 함께 다시 잇는다", async () => {
    rows.set("f1", { ...structuredClone(linked), outcomeId: null, receiptNo: "" });
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: { receiptNo: "A-1", outcomeId: "o1" } }, ctx);
    expect(rows.get("f1")).toMatchObject({ receiptNo: "A-1", outcomeId: "o1", version: 5 });
  });

  it("기다리던 줄은 이었다가 되돌린 뒤 다른 성과 줄에 이었다가 되돌려도 처음 모습이다", async () => {
    rows.set("f1", waiting("f1"));
    for (const outcomeId of ["o1", "o2"]) {
      const { sides } = await saveReceipt(db, { ...input, outcomeId }, ctx);
      await undoFunding(db, sides[0], ctx);
    }
    expect(rows.get("f1")).toMatchObject({ outcomeId: null, receiptNo: "", closedAt: null, version: 8 });
    expect(rows.get("f1")!.history).toStrictEqual([
      entry("applied", { prev: { receiptNo: "" } }),
      entry("undo", { prev: { outcomeId: "o1" } }),
      entry("applied", { prev: { receiptNo: "" } }),
      entry("undo", { prev: { outcomeId: "o2" } }),
    ]);
  });
});
