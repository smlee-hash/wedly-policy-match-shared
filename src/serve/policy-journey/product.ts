/**
 * 정책자금 · 보증 상품(`canon:` 열쇠) 한 건 — 공고 묶음 표에는 없고 고객마다 셈한 판정표에만 있다(NO.1092).
 * 여러 상품을 골라 보여 주는 일은 `policy-fits.ts` 가 맡고, 여기서는 이미 고른 상품의 이름 · 마감 · 종류를 읽는다.
 */
import { isValidDate, type OutcomeKind } from "../../customer-outcome/judgment";
import { kstDateKey } from "../policy-deadline/kst";
import type { CaseBucket } from "./action-types";
import { isProductKey } from "./codes";

const HOUR = 3_600_000;
/** 이보다 묵은 판정으로는 새로 시작하지 않는다. 목록(`policy-fits.ts`)과 같은 기준이다. */
const TRUST_MS = 48 * HOUR;
/** 셈하기 시작하고 이만큼 지나도록 `asOf` 가 비어 있으면 셈하다 멈춘 것이다. */
const STALE_MS = HOUR;

/** 확인이 끝났고 이 고객에게 맞는(자료만 더 받으면 되는 것까지) 판정. */
const STARTS = ["can-apply", "need-materials"];

export interface ProductRecord {
  customerKey: string;
  /** 물은 상품이 이 판정표에 없으면 null. */
  bucketKey: string | null;
  title: string | null;
  agency: string | null;
  group: string | null;
  url: string | null;
  closesOn: string | null;
  /** 판정표가 옛 판이면 없다. */
  outcome: string | null;
  asOf: string;
  judgedAt: string | null;
  computedAt: Date;
}

export interface ProductReadDb {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
}

export interface Product extends CaseBucket {
  kind: OutcomeKind;
  startable: boolean;
  url: string;
}

/** 이름 · 기관 · 마감 · 종류. 지금 시작해도 되는지는 고객마다 달라 여기 없다. */
export type ProductAbout = Omit<Product, "startable">;

const KIND_OF: ReadonlyMap<string | null, OutcomeKind> = new Map([
  ["guarantee", "guarantee"],
  ["grant", "grant"],
]);

/** `customerKeys` 는 본 열쇠가 먼저다. 본 열쇠의 판정표가 있으면 거기서 빠진 상품을 옛 열쇠의 것에서 찾지 않는다. */
export async function loadProducts(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[], now: Date): Promise<Map<string, Product>> {
  const records = await readRecords(db, customerKeys, bucketKeys);
  const own = customerKeys.find((key) => records.some((record) => record.customerKey === key));
  const found = lastOf(records.filter((record) => record.customerKey === own));
  return new Map([...found].map(([key, record]) => [key, { ...aboutOf(key, record), startable: mayStart(record, now) }]));
}

/** 이름 · 기관 · 마감은 고객과 상관없이 같다. 여러 고객의 줄에 한꺼번에 적을 때는 다 셈한 것 가운데 가장 새것을 쓴다. */
export async function latestProducts(
  db: ProductReadDb,
  customerKeys: string[],
  bucketKeys: readonly string[],
): Promise<Map<string, ProductAbout>> {
  const isDone = ({ asOf }: ProductRecord) => Number(asOf !== "");
  const records = await readRecords(db, customerKeys, bucketKeys);
  const found = lastOf(records.sort((a, b) => isDone(a) - isDone(b) || a.computedAt.getTime() - b.computedAt.getTime()));
  return new Map([...found].map(([key, record]) => [key, aboutOf(key, record)]));
}

/** 같은 상품이 여럿이면 뒤의 것이 남는다. */
const lastOf = (records: readonly ProductRecord[]): Map<string, ProductRecord> =>
  new Map(records.flatMap((record) => (record.bucketKey === null ? [] : [[record.bucketKey, record] as const])));

/** 판정표마다 한 줄 이상 — 물은 상품이 하나도 없는 판정표는 상품 칸이 빈 줄로 나온다. */
async function readRecords(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[]): Promise<ProductRecord[]> {
  const keys = [...new Set(bucketKeys.filter(isProductKey))];
  if (keys.length === 0 || customerKeys.length === 0) return [];
  return db.$queryRaw<ProductRecord[]>`
    SELECT m."customerKey", m."asOf", m."computedAt", m."summary"->>'judgedAt' AS "judgedAt",
           r.line->>'key' AS "bucketKey", r.line->>'name' AS "title", r.line->>'org' AS "agency", r.line->>'group' AS "group",
           r.line->>'url' AS "url", r.line->>'closesOn' AS "closesOn", r.line->'outcome'->>'kind' AS "outcome"
    FROM "CustomerPolicyMatrix" m LEFT JOIN LATERAL (
      SELECT line FROM jsonb_array_elements(CASE jsonb_typeof(m."rows") WHEN 'array' THEN m."rows" ELSE '[]'::jsonb END) AS e(line)
      WHERE line->>'key' = ANY(${keys}::text[])
    ) r ON true
    WHERE m."customerKey" = ANY(${customerKeys}::text[])`;
}

function aboutOf(bucketKey: string, record: ProductRecord): ProductAbout {
  const kind = KIND_OF.get(record.group) ?? "fund";
  return {
    bucketKey,
    title: record.title ?? "",
    agency: record.agency ?? "",
    category: kind === "grant" ? "무상지원금" : "정책자금",
    kind,
    applyEnd: isDay(record.closesOn) ? new Date(`${record.closesOn}T00:00:00+09:00`) : null,
    url: record.url ?? "",
  };
}

/** 마감 날짜를 읽지 못하면 새로 시작하지 않는다. */
function mayStart(record: ProductRecord, now: Date): boolean {
  if (!STARTS.includes(record.outcome ?? "") || !trusted(record, now)) return false;
  return record.closesOn === null || (isDay(record.closesOn) && record.closesOn >= kstDateKey(now));
}

const isDay = (text: string | null): text is string => text !== null && isValidDate(text);

function trusted({ asOf, computedAt, judgedAt }: ProductRecord, now: Date): boolean {
  if (asOf === "" && now.getTime() - computedAt.getTime() > STALE_MS) return false;
  return now.getTime() - Date.parse(judgedAt ?? "") <= TRUST_MS;
}
