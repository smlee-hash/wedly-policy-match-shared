/**
 * 정책자금 · 보증 상품(`canon:` 열쇠) 한 건 — 공고 묶음 표에는 없고 고객마다 셈한 판정표에만 있다(NO.1092).
 * 여러 상품을 골라 보여 주는 일은 `policy-fits.ts` 가 맡고, 여기서는 이미 고른 상품의 이름 · 마감 · 종류를 읽는다.
 */
import type { OutcomeKind } from "../../customer-outcome/judgment";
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
  bucketKey: string;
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

const KIND_OF: Partial<Record<string, OutcomeKind>> = { guarantee: "guarantee", grant: "grant" };

/** `customerKeys` 는 본 열쇠가 먼저다. 같은 상품이 둘이면 앞 열쇠의 판정을 쓴다. */
export async function loadProducts(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[], now: Date): Promise<Map<string, Product>> {
  const rank = (record: ProductRecord) => customerKeys.indexOf(record.customerKey);
  return lastOf((await readRecords(db, customerKeys, bucketKeys)).sort((a, b) => rank(b) - rank(a)), now);
}

/** 이름 · 기관 · 마감은 고객과 상관없이 같다. 여러 고객의 줄에 한꺼번에 적을 때는 가장 최근에 셈한 것을 쓴다. */
export async function latestProducts(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[], now: Date): Promise<Map<string, Product>> {
  return lastOf((await readRecords(db, customerKeys, bucketKeys)).sort((a, b) => a.computedAt.getTime() - b.computedAt.getTime()), now);
}

/** 같은 상품이 여럿이면 뒤의 것이 남는다. */
const lastOf = (records: readonly ProductRecord[], now: Date) => new Map(records.map((record) => [record.bucketKey, productOf(record, now)]));

async function readRecords(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[]): Promise<ProductRecord[]> {
  const keys = [...new Set(bucketKeys.filter(isProductKey))];
  if (keys.length === 0) return [];
  return db.$queryRaw<ProductRecord[]>`
    SELECT m."customerKey", m."asOf", m."computedAt", m."summary"->>'judgedAt' AS "judgedAt",
           r.line->>'key' AS "bucketKey", r.line->>'name' AS "title", r.line->>'org' AS "agency", r.line->>'group' AS "group",
           r.line->>'url' AS "url", r.line->>'closesOn' AS "closesOn", r.line->'outcome'->>'kind' AS "outcome"
    FROM "CustomerPolicyMatrix" m CROSS JOIN LATERAL jsonb_array_elements(m."rows") AS r(line)
    WHERE m."customerKey" = ANY(${customerKeys}::text[]) AND r.line->>'key' = ANY(${keys}::text[])`;
}

function productOf(record: ProductRecord, now: Date): Product {
  const kind = KIND_OF[record.group ?? ""] ?? "fund";
  const { closesOn } = record;
  return {
    bucketKey: record.bucketKey,
    title: record.title ?? "",
    agency: record.agency ?? "",
    category: kind === "grant" ? "무상지원금" : "정책자금",
    kind,
    applyEnd: closesOn === null ? null : new Date(`${closesOn}T00:00:00+09:00`),
    url: record.url ?? "",
    startable: STARTS.includes(record.outcome ?? "") && trusted(record, now) && (closesOn === null || closesOn >= kstDateKey(now)),
  };
}

function trusted({ asOf, computedAt, judgedAt }: ProductRecord, now: Date): boolean {
  if (asOf === "" && now.getTime() - computedAt.getTime() > STALE_MS) return false;
  return now.getTime() - Date.parse(judgedAt ?? "") <= TRUST_MS;
}
