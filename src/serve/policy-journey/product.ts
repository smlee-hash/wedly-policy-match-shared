/**
 * 정책자금 · 보증 상품(`canon:` 열쇠) 한 건 — 공고 묶음 표에는 없다(NO.1092).
 * 이름 · 기관 · 종류는 상품 표(`PolicyCanon`)에서 읽는다. 고객마다 셈한 판정표에도 있지만 「안 맞음」 줄은 기관과 분류를 덜어 내고 저장한다.
 * 판정표에서는 이 고객이 지금 시작해도 되는지와 안내 주소만 읽는다. 여러 상품을 골라 보여 주는 일은 `policy-fits.ts` 가 맡는다.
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

/** 상품 표의 한 줄. */
export interface ProductRecord {
  bucketKey: string;
  title: string;
  agency: string;
  kind: string | null;
  retired: boolean;
}

/** 판정표의 한 줄. */
export interface JudgedRecord {
  customerKey: string;
  /** 물은 상품이 이 판정표에 없으면 null. */
  bucketKey: string | null;
  url: string | null;
  /** 이 고객이 신청할 수 없게 되는 첫날(업력이 차는 날 등). 고객마다 달라 접수 마감으로 쓰지 않는다. */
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

/** 고객과 상관없이 같은 것. 상품에는 접수 마감이 없어 상시 접수다. */
export interface ProductAbout extends CaseBucket {
  kind: OutcomeKind;
  applyEnd: null;
  /** 지금은 쓰지 않는 상품. 새로 고를 목록에는 내지 않는다. */
  retired: boolean;
}

export interface Product extends ProductAbout {
  startable: boolean;
  url: string;
}

type ProductType = Pick<ProductAbout, "kind" | "category">;
const LOAN: ProductType = { kind: "fund", category: "정책자금" };
const GUARANTEE: ProductType = { kind: "guarantee", category: "정책자금" };
const TYPE_OF: ReadonlyMap<string | null, ProductType> = new Map([
  ["guarantee", GUARANTEE],
  ["card", GUARANTEE],
  ["grant", { kind: "grant", category: "무상지원금" }],
  ["cert", { kind: "cert", category: "인증제도" }],
]);

/** `customerKeys` 는 본 열쇠가 먼저다. 본 열쇠의 판정표가 있으면 거기서 빠진 상품을 옛 열쇠의 것에서 찾지 않는다. */
export async function loadProducts(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[], now: Date): Promise<Map<string, Product>> {
  const [products, records] = await Promise.all([readProducts(db, bucketKeys), readJudged(db, customerKeys, bucketKeys)]);
  const own = customerKeys.find((key) => records.some((record) => record.customerKey === key));
  const judged = records.filter((record) => record.customerKey === own);
  return new Map(
    [...products].map(([key, about]) => {
      const mine = judged.find((record) => record.bucketKey === key);
      return [key, { ...about, url: mine?.url ?? "", startable: mine !== undefined && mayStart(mine, now) }];
    }),
  );
}

/** 상품 표에 없는 열쇠는 빠진다. 지금 안 쓰는 상품은 줄이 남아 있어 나온다. */
export async function readProducts(db: ProductReadDb, bucketKeys: readonly string[]): Promise<Map<string, ProductAbout>> {
  const keys = productKeys(bucketKeys);
  if (keys.length === 0) return new Map();
  const records = await db.$queryRaw<ProductRecord[]>`
    SELECT 'canon:' || c."key" AS "bucketKey", c."name" AS "title", c."agency", c."content"->>'kind' AS "kind", c."status" = 'retired' AS "retired"
    FROM "PolicyCanon" c
    WHERE 'canon:' || c."key" = ANY(${keys}::text[])`;
  return new Map(records.map((record) => [record.bucketKey, { ...record, ...(TYPE_OF.get(record.kind) ?? LOAN), applyEnd: null }]));
}

/** 판정표마다 한 줄 이상 — 물은 상품이 하나도 없는 판정표는 상품 칸이 빈 줄로 나온다. */
async function readJudged(db: ProductReadDb, customerKeys: string[], bucketKeys: readonly string[]): Promise<JudgedRecord[]> {
  const keys = productKeys(bucketKeys);
  if (keys.length === 0 || customerKeys.length === 0) return [];
  return db.$queryRaw<JudgedRecord[]>`
    SELECT m."customerKey", m."asOf", m."computedAt", m."summary"->>'judgedAt' AS "judgedAt",
           r.line->>'key' AS "bucketKey", r.line->>'url' AS "url", r.line->>'closesOn' AS "closesOn", r.line->'outcome'->>'kind' AS "outcome"
    FROM "CustomerPolicyMatrix" m LEFT JOIN LATERAL (
      SELECT line FROM jsonb_array_elements(CASE jsonb_typeof(m."rows") WHEN 'array' THEN m."rows" ELSE '[]'::jsonb END) AS e(line)
      WHERE line->>'key' = ANY(${keys}::text[])
    ) r ON true
    WHERE m."customerKey" = ANY(${customerKeys}::text[])`;
}

const productKeys = (bucketKeys: readonly string[]): string[] => [...new Set(bucketKeys.filter(isProductKey))];

/** 끝나는 날짜를 읽지 못하면 새로 시작하지 않는다. */
function mayStart(record: JudgedRecord, now: Date): boolean {
  if (!STARTS.includes(record.outcome ?? "") || !trusted(record, now)) return false;
  return record.closesOn === null || (isValidDate(record.closesOn) && record.closesOn > kstDateKey(now));
}

function trusted({ asOf, computedAt, judgedAt }: JudgedRecord, now: Date): boolean {
  if (asOf === "" && now.getTime() - computedAt.getTime() > STALE_MS) return false;
  return now.getTime() - Date.parse(judgedAt ?? "") <= TRUST_MS;
}
