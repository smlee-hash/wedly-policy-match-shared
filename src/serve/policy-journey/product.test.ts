// 정책자금 · 보증 상품 한 건 읽기 — 이 고객에게 지금 시작해도 되는 상품인가(NO.1092).
import { describe, expect, it } from "vitest";
import { isProductKey } from "./codes";
import { loadProducts, readProducts } from "./product";
import { productDb, productRecord as record, type ProductSeed } from "./product.fixture";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const HOUR = 3_600_000;
const before = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const KEYS = ["b:111", "b:old"];

async function read(records: ProductSeed[], productKeys = ["canon:kodit-startup"]) {
  const asked: unknown[][] = [];
  return { found: await loadProducts(productDb(records, asked), KEYS, productKeys, NOW), asked };
}
const one = async (over: Partial<ProductSeed>) => (await read([record(over)])).found.get("canon:kodit-startup");

describe("상품 열쇠", () => {
  it.each([
    ["canon:kodit-startup", true],
    ["b1", false],
    ["my-canon:1", false],
  ])("%s", (key, product) => expect(isProductKey(key)).toBe(product));
});

describe("상품 읽기", () => {
  it("이름 · 기관 · 종류는 상품 표에서, 주소와 시작해도 되는지는 판정표에서 읽는다", async () => {
    const { found, asked } = await read([record()]);
    expect(found.get("canon:kodit-startup")).toEqual({
      bucketKey: "canon:kodit-startup",
      title: "창업기업 보증",
      agency: "신용보증기금",
      category: "정책자금",
      kind: "guarantee",
      retired: false,
      applyEnd: null,
      url: "https://example.org/startup",
      startable: true,
    });
    expect(asked).toEqual([[["canon:kodit-startup"]], [["canon:kodit-startup"], KEYS]]);
  });

  it("상품이 아닌 열쇠만 있으면 아무 표도 읽지 않는다", async () => {
    const { found, asked } = await read([record()], ["b1", "b2"]);
    expect([found.size, asked]).toEqual([0, []]);
  });

  it("상품이 아닌 열쇠는 빼고 묻는다", async () => {
    expect((await read([], ["b1", "canon:a", "canon:a"])).asked).toEqual([[["canon:a"]], [["canon:a"], KEYS]]);
  });

  it("고객이 없으면 판정표를 읽지 않고 시작도 하지 않는다", async () => {
    const asked: unknown[][] = [];
    const found = await loadProducts(productDb([record()], asked), [], ["canon:kodit-startup"], NOW);
    expect(found.get("canon:kodit-startup")).toMatchObject({ title: "창업기업 보증", url: "", startable: false });
    expect(asked).toEqual([[["canon:kodit-startup"]]]);
  });

  it.each([
    ["guarantee", "정책자금", "guarantee"],
    ["card", "정책자금", "guarantee"],
    ["grant", "무상지원금", "grant"],
    ["cert", "인증제도", "cert"],
    ["loan", "정책자금", "fund"],
    ["", "정책자금", "fund"],
    [null, "정책자금", "fund"],
  ])("상품 종류 「%s」은 분야 「%s」 · 성과 종류 %s", async (kind, category, outcome) => {
    expect(await one({ kind })).toMatchObject({ category, kind: outcome });
  });

  it("「안 맞음」 줄에서 기관 · 분류 · 주소가 빠져도 이름 · 기관 · 종류는 그대로다", async () => {
    expect(await one({ kind: "grant", outcome: "not-fit", url: null })).toMatchObject({
      title: "창업기업 보증",
      agency: "신용보증기금",
      category: "무상지원금",
      kind: "grant",
      url: "",
      startable: false,
    });
  });

  it.each([
    ["신청할 수 있음", { outcome: "can-apply" }, true],
    ["자료를 더 받아야 함", { outcome: "need-materials" }, true],
    ["맞지 않음", { outcome: "not-fit" }, false],
    ["확인이 덜 된 상품", { outcome: "admin" }, false],
    ["읽는 중", { outcome: "reading" }, false],
    ["결과를 적기 전의 판정표", { outcome: null }, false],
    ["내일부터 신청할 수 없음", { closesOn: "2026-03-03" }, true],
    ["오늘부터 신청할 수 없음", { closesOn: "2026-03-02" }, false],
    ["신청할 수 없게 되는 날이 빈칸", { closesOn: "" }, false],
    ["신청할 수 없게 되는 날을 못 읽음", { closesOn: "상시" }, false],
    ["없는 날짜", { closesOn: "2026-13-40" }, false],
    ["48시간 된 판정", { judgedAt: before(48).toISOString() }, true],
    ["48시간 넘은 판정", { judgedAt: before(48.1).toISOString() }, false],
    ["판정한 때를 모름", { judgedAt: null }, false],
    ["판정한 때를 못 읽음", { judgedAt: "어제" }, false],
    ["다시 셈하다 멈춤", { asOf: "", computedAt: before(1.1) }, false],
    ["지금 다시 셈하는 중", { asOf: "", computedAt: before(0.5) }, true],
  ])("%s → 시작해도 되나 %s", async (_name, over, startable) => {
    // 신청할 수 없게 되는 날은 이 고객만의 것이라 접수 마감으로 적지 않는다.
    expect(await one(over)).toMatchObject({ startable, applyEnd: null });
  });

  it("옛 열쇠의 판정이 함께 나오면 본 열쇠의 것을 쓴다", async () => {
    const records = [record({ customerKey: "b:old", outcome: "not-fit", url: null }), record()];
    for (const order of [records, [...records].reverse()]) {
      expect((await read(order)).found.get("canon:kodit-startup")).toMatchObject({ url: "https://example.org/startup", startable: true });
    }
  });

  it("본 열쇠의 판정표에서 빠진 상품은 옛 열쇠의 것으로 되살리지 않는다", async () => {
    const old = record({ customerKey: "b:old" });
    const { found } = await read([record({ bucketKey: "canon:other" }), old]);
    expect(found.get("canon:kodit-startup")).toMatchObject({ title: "창업기업 보증", url: "", startable: false });
    expect((await read([old])).found.get("canon:kodit-startup")?.startable).toBe(true);
  });

  it("상품 표에 없는 열쇠는 빠진다", async () => {
    expect([...(await read([record()], ["canon:kodit-startup", "canon:gone"])).found.keys()]).toEqual(["canon:kodit-startup"]);
  });
});

describe("고객과 상관없는 상품 정보", () => {
  it("판정표를 읽지 않고, 지금 시작해도 되는지도 싣지 않는다", async () => {
    const asked: unknown[][] = [];
    const found = await readProducts(productDb([record()], asked), ["b1", "canon:kodit-startup"]);
    expect([...found]).toEqual([
      ["canon:kodit-startup", { bucketKey: "canon:kodit-startup", title: "창업기업 보증", agency: "신용보증기금", category: "정책자금", kind: "guarantee", retired: false, applyEnd: null }],
    ]);
    expect(asked).toEqual([[["canon:kodit-startup"]]]);
  });

  it("상품이 없으면 상품 표를 읽지 않는다", async () => {
    const asked: unknown[][] = [];
    expect((await readProducts(productDb([record()], asked), ["b1"])).size).toBe(0);
    expect(asked).toEqual([]);
  });
});
