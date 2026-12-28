import type { JudgedRecord, ProductReadDb, ProductRecord } from "./product";

/** 한 고객의 판정표에 든 상품 한 줄과 그 상품의 이름 · 기관 · 종류. */
export type ProductSeed = JudgedRecord & ProductRecord;

/** 2026-03-02 오전에 셈한, 신청할 수 있는 상시 보증 상품. */
export const productRecord = (over: Partial<ProductSeed> = {}): ProductSeed => ({
  customerKey: "b:111",
  bucketKey: "canon:kodit-startup",
  title: "창업기업 보증",
  agency: "신용보증기금",
  kind: "guarantee",
  retired: false,
  url: "https://example.org/startup",
  closesOn: null,
  outcome: "can-apply",
  asOf: "2026-03-02",
  judgedAt: "2026-03-01T23:00:00.000Z",
  computedAt: new Date("2026-03-01T23:00:00.000Z"),
  ...over,
});

/** 상품 표와 판정표 읽기 두 가지에만 답하는 가짜 DB. `asked` 에 물은 열쇠가 쌓인다. */
export function productDb(seeds: ProductSeed[] = [], asked: unknown[][] = []): ProductReadDb {
  const products = new Map<string, ProductRecord>();
  return {
    $queryRaw: async <T,>(query: TemplateStringsArray, ...values: unknown[]) => {
      asked.push(values);
      const [bucketKeys, customerKeys] = values as [string[], string[]];
      // 상품 표의 줄은 판정표에서 빠져도 남는다.
      for (const { bucketKey, title, agency, kind, retired } of seeds) products.set(bucketKey, { bucketKey, title, agency, kind, retired });
      if (query.join("").includes("PolicyCanon")) return [...products.values()].filter((one) => bucketKeys.includes(one.bucketKey)) as T;
      const own = seeds.filter((one) => customerKeys.includes(one.customerKey));
      const found = own.filter((one) => bucketKeys.includes(one.bucketKey));
      const empty = own.filter((one) => found.every((other) => other.customerKey !== one.customerKey));
      const lines: JudgedRecord[] = [...found, ...empty.map((one) => ({ ...one, bucketKey: null }))];
      return lines as T;
    },
  };
}
