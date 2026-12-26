import type { ProductReadDb, ProductRecord } from "./product";

/** 2026-03-02 오전에 셈한, 신청할 수 있는 상시 보증 상품. */
export const productRecord = (over: Partial<ProductRecord> = {}): ProductRecord => ({
  customerKey: "b:111",
  bucketKey: "canon:kodit-startup",
  title: "창업기업 보증",
  agency: "신용보증기금",
  group: "guarantee",
  url: "https://example.org/startup",
  closesOn: null,
  outcome: "can-apply",
  asOf: "2026-03-02",
  judgedAt: "2026-03-01T23:00:00.000Z",
  computedAt: new Date("2026-03-01T23:00:00.000Z"),
  ...over,
});

/** 판정표 읽기 한 가지에만 답하는 가짜 DB. `asked` 에 물은 열쇠가 쌓인다. */
export function productDb(records: ProductRecord[] = [], asked: unknown[][] = []): ProductReadDb {
  return {
    $queryRaw: async <T,>(_query: TemplateStringsArray, ...values: unknown[]) => {
      asked.push(values);
      const [bucketKeys, customerKeys] = values as [string[], string[]];
      const own = records.filter((one) => customerKeys.includes(one.customerKey));
      const found = own.filter((one) => bucketKeys.includes(one.bucketKey!));
      const empty = own.filter((one) => found.every((other) => other.customerKey !== one.customerKey));
      return [...found, ...empty.map((one) => ({ ...one, bucketKey: null }))] as T;
    },
  };
}
