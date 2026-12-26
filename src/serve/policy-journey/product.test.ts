// 정책자금 · 보증 상품 한 건 읽기 — 이 고객에게 지금 시작해도 되는 상품인가(NO.1092).
import { describe, expect, it } from "vitest";
import { isProductKey } from "./codes";
import { loadProducts, type ProductRecord } from "./product";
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
    expect(asked).toEqual([[KEYS, ["canon:kodit-startup"]]]);
  });

  it("상품이 아닌 열쇠만 있으면 판정표를 읽지 않는다", async () => {
    const { found, asked } = await read([record()], ["b1", "b2"]);
    expect([found.size, asked]).toEqual([0, []]);
  });

  it("상품이 아닌 열쇠는 빼고 묻는다", async () => {
    expect((await read([], ["b1", "canon:a", "canon:a"])).asked).toEqual([[KEYS, ["canon:a"]]]);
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
    const { found } = await read([record({ customerKey: "b:old", outcome: "not-fit", title: "옛 이름" }), record()]);
    expect(found.get("canon:kodit-startup")).toMatchObject({ title: "창업기업 보증", startable: true });
  });
});
