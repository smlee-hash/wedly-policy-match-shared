// 「해당 없음」 표시를 단계와 함께 남기고, 되돌리면 저장 전으로 돌린다(NO.1092).
import { describe, expect, it } from "vitest";
import { readJourneyBody } from "../action-body";
import { restoreDismissal, setDismissal, type DismissDb } from "./dismissal";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const BEFORE = new Date("2026-02-10T04:30:00.000Z");
const PHONE = "p:01000000000";
const customer = { customerKey: "b:1234567890", aliases: ["b:0000000000", PHONE], companyName: "한빛테크" };
const ctx = { customer, actor: { via: "track" as const, name: "김담당", erpUserId: "u1" }, now: NOW };
const found = { row: { goneAt: null }, journey: { bucketKey: "B1" } };
const place = { customer, bucketKey: "B1" };

type Row = Parameters<DismissDb["policyDeadlineDismiss"]["create"]>[0]["data"];
const theirs: Row = { customerKey: customer.customerKey, bucketKey: "B1", reason: "자격이 안 됨", byUserId: "u9", byName: "이상담", createdAt: BEFORE };
const mine: Row = { customerKey: customer.customerKey, bucketKey: "B1", reason: "기타", byUserId: "u1", byName: "김담당", createdAt: NOW };

function fake(seed: Row[] = []) {
  let rows = [...seed];
  let writes = 0;
  const hit = (where: { customerKey: { in: string[] }; bucketKey: string }) => (row: Row) =>
    where.customerKey.in.includes(row.customerKey) && row.bucketKey === where.bucketKey;
  const tx: DismissDb = {
    policyDeadlineDismiss: {
      findMany: async ({ where }) => rows.filter(hit(where)),
      deleteMany: async ({ where }) => {
        writes += 1;
        rows = rows.filter((row) => !hit(where)(row));
      },
      create: async ({ data }) => {
        writes += 1;
        rows.push(data);
      },
    },
  };
  return { tx, rows: () => rows, writes: () => writes };
}

describe("setDismissal · restoreDismissal", () => {
  it("없던 것을 만들고, 되돌리면 지워진다", async () => {
    const { tx, rows } = fake();
    const sides = await setDismissal(tx, found, "기타", ctx);
    expect(rows()).toEqual([mine]);
    expect(sides).toEqual([{ on: "dismiss", before: null }]);

    await restoreDismissal(tx, place, sides[0]!);
    expect(rows()).toEqual([]);
  });

  it("있던 것을 바꾸고 되돌리면 앞 사유 · 사람 · 날짜까지 돌아온다", async () => {
    const { tx, rows } = fake([theirs]);
    const sides = await setDismissal(tx, found, "기타", ctx);
    expect(rows()).toEqual([mine]);
    expect(sides).toEqual([{ on: "dismiss", before: { reason: "자격이 안 됨", byUserId: "u9", byName: "이상담", createdAt: BEFORE.toISOString() } }]);

    // 기록 줄의 Json 칸을 거쳐 온다.
    await restoreDismissal(tx, place, JSON.parse(JSON.stringify(sides[0])));
    expect(rows()).toEqual([theirs]);
  });

  it("사유가 null 이면 거두고, 되돌리면 다시 남는다", async () => {
    const { tx, rows } = fake([theirs]);
    const sides = await setDismissal(tx, found, null, ctx);
    expect(rows()).toEqual([]);

    await restoreDismissal(tx, place, sides[0]!);
    expect(rows()).toEqual([theirs]);
  });

  it("거둘 것이 없으면 쓰지 않고 빈 목록", async () => {
    const { tx, writes } = fake();
    expect(await setDismissal(tx, found, null, ctx)).toEqual([]);
    expect(writes()).toBe(0);
  });

  it("다른 정책의 표시는 그대로다", async () => {
    const other = { ...theirs, bucketKey: "B2" };
    const { tx, rows } = fake([other]);
    await setDismissal(tx, found, "기타", ctx);
    await setDismissal(tx, found, null, ctx);
    expect(rows()).toEqual([other]);
  });

  it("줄이 없는 건도 표시한다", async () => {
    const { tx, rows } = fake();
    await setDismissal(tx, { row: null, journey: { bucketKey: "B1" } }, "기타", ctx);
    expect(rows()).toEqual([mine]);
  });

  it("고객 열쇠가 전화번호면 남기지 않는다", async () => {
    const { tx, writes } = fake();
    const phoneOnly = { ...ctx, customer: { customerKey: PHONE, aliases: [], companyName: "한빛테크" } };
    expect(await setDismissal(tx, found, "기타", phoneOnly)).toEqual([]);
    expect(writes()).toBe(0);
  });

  it("고객 열쇠가 전화번호여도 있던 표시는 거두고, 되돌리면 다시 남는다", async () => {
    const marked = { ...theirs, customerKey: PHONE };
    const { tx, rows } = fake([marked]);
    const phoneOnly = { ...ctx, customer: { customerKey: PHONE, aliases: [], companyName: "한빛테크" } };
    const sides = await setDismissal(tx, found, null, phoneOnly);
    expect(rows()).toEqual([]);

    await restoreDismissal(tx, { ...place, customer: phoneOnly.customer }, sides[0]!);
    expect(rows()).toEqual([marked]);
  });

  it("정책 목록에서 빠진 건은 새로 남기지 않지만 있던 표시는 거둔다", async () => {
    const gone = { row: { goneAt: BEFORE }, journey: { bucketKey: "B1" } };
    const empty = fake();
    expect(await setDismissal(empty.tx, gone, "기타", ctx)).toEqual([]);
    expect(empty.writes()).toBe(0);

    const marked = fake([theirs]);
    await setDismissal(marked.tx, gone, null, ctx);
    expect(marked.rows()).toEqual([]);
  });

  it("사업자 별칭 줄은 본 열쇠로 바꿔 적는다", async () => {
    const { tx, rows } = fake([{ ...theirs, customerKey: "b:0000000000" }]);
    const sides = await setDismissal(tx, found, "기타", ctx);
    expect(rows()).toEqual([mine]);

    await restoreDismissal(tx, place, sides[0]!);
    expect(rows()).toEqual([theirs]);
  });

  it("전화번호 별칭 줄은 같은 번호를 쓰는 다른 업체 것일 수 있어 건드리지 않는다", async () => {
    const shared = { ...theirs, customerKey: PHONE };
    const { tx, rows } = fake([shared]);
    expect(await setDismissal(tx, found, null, ctx)).toEqual([]);
    expect(await setDismissal(tx, found, "기타", ctx)).toEqual([{ on: "dismiss", before: null }]);
    expect(rows()).toEqual([shared, mine]);
  });

  it("「고객이 따로 신청함」은 그 이름으로 저장된다", async () => {
    const { action } = readJourneyBody({
      customerKey: customer.customerKey,
      bucketKey: "B1",
      version: 1,
      action: "decide",
      decision: "exclude",
      dismissReason: "고객이 따로 신청함",
    });
    const { tx, rows } = fake();
    if (action.action === "decide") await setDismissal(tx, found, action.dismissReason, ctx);
    expect(rows().map((row) => row.reason)).toEqual(["고객이 따로 신청함"]);
  });
});
