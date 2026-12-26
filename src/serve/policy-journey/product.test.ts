// 정책자금 · 보증 상품 한 건 읽기 — 이 고객에게 지금 시작해도 되는 상품인가(NO.1092).
import { describe, expect, it } from "vitest";
import { isProductKey } from "./codes";
import { latestProducts, loadProducts, type ProductRecord } from "./product";
import { productDb, productRecord as record } from "./product.fixture";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const HOUR = 3_600_000;
const before = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const KEYS = ["b:111", "b:old"];

async function read(records: ProductRecord[], productKeys = ["canon:kodit-startup"]) {
  const asked: unknown[][] = [];
  return { found: await loadProducts(productDb(records, asked), KEYS, productKeys, NOW), asked };
}
const one = async (over: Partial<ProductRecord>) => (await read([record(over)])).found.get("canon:kodit-startup");

describe("상품 열쇠", () => {
  it.each([
    ["canon:kodit-startup", true],
    ["b1", false],
    ["my-canon:1", false],
  ])("%s", (key, product) => expect(isProductKey(key)).toBe(product));
});

describe("상품 읽기", () => {
  it("이름 · 기관 · 주소를 판정표에 적힌 대로 주고, 마감이 없으면 상시 접수로 둔다", async () => {
    const { found, asked } = await read([record()]);
    expect(found.get("canon:kodit-startup")).toEqual({
      bucketKey: "canon:kodit-startup",
      title: "창업기업 보증",
      agency: "신용보증기금",
      category: "정책자금",
      kind: "guarantee",
      applyEnd: null,
      url: "https://example.org/startup",
      startable: true,
    });
    expect(asked).toEqual([[["canon:kodit-startup"], KEYS]]);
  });

  it("상품이 아닌 열쇠만 있으면 판정표를 읽지 않는다", async () => {
    const { found, asked } = await read([record()], ["b1", "b2"]);
    expect([found.size, asked]).toEqual([0, []]);
  });

  it("상품이 아닌 열쇠는 빼고 묻는다", async () => {
    expect((await read([], ["b1", "canon:a", "canon:a"])).asked).toEqual([[["canon:a"], KEYS]]);
  });

  it.each([
    ["guarantee", "정책자금", "guarantee"],
    ["grant", "무상지원금", "grant"],
    ["policy", "정책자금", "fund"],
    ["", "정책자금", "fund"],
    [null, "정책자금", "fund"],
  ])("묶음 「%s」은 분야 「%s」 · 종류 %s", async (group, category, kind) => {
    expect(await one({ group })).toMatchObject({ category, kind });
  });

  it("고객이 없으면 판정표를 읽지 않는다", async () => {
    const asked: unknown[][] = [];
    expect((await loadProducts(productDb([record()], asked), [], ["canon:kodit-startup"], NOW)).size).toBe(0);
    expect(asked).toEqual([]);
  });

  it.each(["", "상시", "2026-02-30", "2026-03-31T00:00:00Z"])("못 읽는 마감 「%s」이면 마감을 비우고 새로 시작하지 않는다", async (closesOn) => {
    expect(await one({ closesOn })).toMatchObject({ applyEnd: null, startable: false });
  });

  it("접수 마감은 한국 날짜 그대로다", async () => {
    expect((await one({ closesOn: "2026-03-31" }))?.applyEnd).toEqual(new Date("2026-03-31T00:00:00+09:00"));
  });

  it.each([
    ["신청할 수 있음", { outcome: "can-apply" }, true],
    ["자료를 더 받아야 함", { outcome: "need-materials" }, true],
    ["맞지 않음", { outcome: "not-fit" }, false],
    ["확인이 덜 된 상품", { outcome: "admin" }, false],
    ["읽는 중", { outcome: "reading" }, false],
    ["결과를 적기 전의 판정표", { outcome: null }, false],
    ["오늘이 마감", { closesOn: "2026-03-02" }, true],
    ["어제 마감", { closesOn: "2026-03-01" }, false],
    ["48시간 된 판정", { judgedAt: before(48).toISOString() }, true],
    ["48시간 넘은 판정", { judgedAt: before(48.1).toISOString() }, false],
    ["판정한 때를 모름", { judgedAt: null }, false],
    ["판정한 때를 못 읽음", { judgedAt: "어제" }, false],
    ["다시 셈하다 멈춤", { asOf: "", computedAt: before(1.1) }, false],
    ["지금 다시 셈하는 중", { asOf: "", computedAt: before(0.5) }, true],
  ])("%s → 시작해도 되나 %s", async (_name, over, startable) => {
    expect((await one(over))?.startable).toBe(startable);
  });

  it("옛 열쇠의 판정이 함께 나오면 본 열쇠의 것을 쓴다", async () => {
    const records = [record({ customerKey: "b:old", outcome: "not-fit", title: "옛 이름" }), record()];
    for (const order of [records, [...records].reverse()]) {
      expect((await read(order)).found.get("canon:kodit-startup")).toMatchObject({ title: "창업기업 보증", startable: true });
    }
  });

  it("본 열쇠의 판정표에서 빠진 상품은 옛 열쇠의 것으로 되살리지 않는다", async () => {
    const old = record({ customerKey: "b:old" });
    expect((await read([record({ bucketKey: "canon:other" }), old])).found.size).toBe(0);
    expect((await read([old])).found.get("canon:kodit-startup")?.startable).toBe(true);
  });
});

describe("여러 고객의 단계 줄에 적을 상품 정보", () => {
  const closing = (customerKey: string, closesOn: string, computedAt: Date) => record({ customerKey, closesOn, computedAt });

  it("어느 고객의 것이든 가장 최근에 셈한 판정표를 쓴다", async () => {
    const records = [closing("b:111", "2026-03-10", before(2)), closing("b:222", "2026-03-31", before(1)), closing("b:333", "2026-03-20", before(3))];
    const found = await latestProducts(productDb(records), ["b:111", "b:222", "b:333"], ["canon:kodit-startup"]);
    expect(found.get("canon:kodit-startup")?.applyEnd).toEqual(new Date("2026-03-31T00:00:00+09:00"));
    // 지금 시작해도 되는지는 고객마다 다르다. 남의 것을 싣지 않는다.
    expect(found.get("canon:kodit-startup")).not.toHaveProperty("startable");
  });

  it("셈을 끝낸 판정표가 있으면 다시 셈하는 중인 것보다 먼저 쓴다", async () => {
    const records = [closing("b:111", "2026-03-10", before(2)), { ...closing("b:222", "2026-03-31", before(1)), asOf: "" }];
    for (const order of [records, [...records].reverse()]) {
      const found = await latestProducts(productDb(order), ["b:111", "b:222"], ["canon:kodit-startup"]);
      expect(found.get("canon:kodit-startup")?.applyEnd).toEqual(new Date("2026-03-10T00:00:00+09:00"));
    }
  });

  it("상품이 없으면 판정표를 읽지 않는다", async () => {
    const asked: unknown[][] = [];
    expect((await latestProducts(productDb([record()], asked), KEYS, ["b1"])).size).toBe(0);
    expect(asked).toEqual([]);
  });
});
