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
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true },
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
    findMany: async ({ where }) => [...rows.values()].filter((r) => r.outcomeId !== null && where.outcomeId.in.includes(r.outcomeId)).map((r) => structuredClone(r)),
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

const linked: Row = { id: "f1", customerKey: "b:1234567890", outcomeId: "o1", receiptNo: "A-1", version: 4, history: [{ action: "applied" }] };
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
      history: [{ action: "applied" }, entry("undo")],
    });
  });

  it("번호만 고친 줄은 앞 번호로 돌린다", async () => {
    rows.set("f1", structuredClone(linked));
    await undoFunding(db, { on: "funding", id: "f1", version: 4, before: { receiptNo: "" } }, ctx);
    expect(rows.get("f1")).toStrictEqual({ ...linked, receiptNo: "", version: 5, history: [{ action: "applied" }, entry("undo")] });
  });

  it("그 뒤에 고친 줄은 409 이고 그대로 둔다", async () => {
    rows.set("f1", structuredClone(linked));
    await expect(undoFunding(db, { on: "funding", id: "f1", version: 3, before: null }, ctx)).rejects.toMatchObject({ status: 409 });
    expect(rows.get("f1")).toStrictEqual(linked);
  });
});
