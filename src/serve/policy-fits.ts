/**
 * 고객 × 정책 판정 결과를 저장된 판정표에서 읽는다(통합 D). 앱마다 자기 DB 를 넘겨 같은 규칙으로 읽는다.
 * AI 를 부르지 않고 저장하지 않는다. 권한 검사는 부르는 쪽 몫이다.
 */
import { isAmendedTitle } from "../engine/types";
import { chunked, mapLimit, READ_CONCURRENCY } from "./policy-deadline/read";
import { isProductKey } from "./policy-journey/codes";
import { sharedText } from "./shared-text";

/** 판정 방식이 바뀌면 올린다. 저장된 표의 판 번호가 다르면 낡은 것이다. */
export const MATRIX_VERSION = 2;

/** 공고 줄의 열쇠는 `ann:` + 묶음 열쇠, 상품 줄은 `canon:` + 상품 열쇠다. */
export const noticeRowKey = (bucketKey: string): string => `ann:${bucketKey}`;
/** 공고 줄이면 묶음 열쇠, 상품 줄이면 null. */
export const bucketKeyOfRow = (rowKey: string): string | null => (rowKey.startsWith("ann:") ? rowKey.slice(4) : null);
/** 화면이 쓰는 정책 열쇠(공고는 묶음 열쇠, 상품은 줄 열쇠 그대로) → 판정표의 줄 열쇠. */
export const rowKeyOf = (policyKey: string): string => (isProductKey(policyKey) ? policyKey : noticeRowKey(policyKey));

/** 묶음 열쇠 — 공용 groupAnnouncements 가 묶는 열쇠(앞뒤 공백 뺀 dedupKey)와 같아야 묶음 대표가 맞는다. */
export function bucketKeyOf(row: { id: string; dedupKey?: string | null }): string {
  const key = (row.dedupKey ?? "").trim();
  return key || `a:${row.id}`;
}

export type LimitCode =
  | "grade"
  | "file"
  | "pending"
  | "empty"
  | "recheck"
  | "incomplete"
  | "no-profile"
  | "canon"
  | "differ"
  | "some-unread"
  | "old-reading"
  | "stuck"
  | "gave-up"
  | "elsewhere"
  | "canon-gap";

export const LIMIT_TEXT: Record<LimitCode, string> = {
  grade: "옛 방식의 판정과 달라 AI가 공고를 다시 읽고 있습니다.",
  file: "못 읽은 첨부가 있어 AI가 다시 읽고 있습니다.",
  pending: "공고를 AI가 읽고 있습니다.",
  empty: "공고에서 조건을 아직 못 읽어 AI가 다시 읽고 있습니다.",
  recheck: "덜 읽은 공고라 AI가 다시 읽고 있습니다.",
  incomplete: "덜 읽은 조건이 있어 AI가 다시 읽고 있습니다.",
  "no-profile": "업체 정보가 없어 조건을 맞춰 보지 못했습니다.",
  canon: "기관 안내문과 조건을 아직 맞춰 보지 못한 상품입니다.",
  differ: "모은 곳마다 조건이 달라 AI가 다시 읽고 있습니다.",
  "some-unread": "조건을 아직 못 읽은 같은 공고가 있어 AI가 다시 읽고 있습니다.",
  "old-reading": "새 방식으로 아직 읽지 않은 공고라 AI가 다시 읽고 있습니다.",
  stuck: "읽은 조건에 정하지 못한 것이 있어 관리자에게 넘겼습니다.",
  "gave-up": "여러 번 읽어도 조건을 다 읽지 못해 관리자에게 넘겼습니다.",
  elsewhere: "조건이 다른 문서에 있어 관리자에게 넘겼습니다.",
  "canon-gap": "상품 조건에 빠진 내용이 있어 아직 정하지 못했습니다.",
};

/** 확인 안 된 정책자금·보증 상품이 남은 까닭. 관리자의 「놓친 것 확인」에만 보인다. */
export type CanonCheck = "unchecked" | "no-source" | "expired";

export const CANON_CHECK_TEXT: Record<CanonCheck, string> = {
  unchecked: "기관 안내문과 조건을 아직 맞춰 보지 못했습니다.",
  "no-source": "기관 안내문을 찾지 못해 조건을 확인하지 못했습니다.",
  expired: "확인한 지 오래돼 조건을 다시 확인해야 합니다.",
};

/** checkedOn(YYYY-MM-DD)이 null 이면 「확인한 적 없음」이다. */
export interface UncheckedCanon { key: string; name: string; checkedOn: string | null; why: CanonCheck }

/** 관리자가 채울 몫도 컨설턴트에게는 「다시 읽는 중」이다. */
export type PolicyFit = "can-apply" | "need-materials" | "reading";

/** 저장된 갈래 → 화면의 결과. 넷 가운데 하나라도 없으면 옛 판정표다. */
export const FIT_OF = {
  "can-apply": "can-apply", "need-materials": "need-materials", reading: "reading", admin: "reading",
} as const satisfies Record<string, PolicyFit>;

/** 날마다 다시 계산한다. 이보다 오래된 판정은 계산이 멈춘 것이라 믿지 않는다. */
export const TRUST_MS = 48 * 3_600_000;
/** 낡음 표시가 붙으면 시계가 곧 다시 계산한다. 이만큼 지나도 그대로면 자료가 바뀐 줄 알면서 앞 결과를 보이는 것이다. */
const STALE_MS = 3_600_000;
/** 판정하는 시계는 공고 목록을 5분, 그 목록을 주는 공용 loadOpenAnnouncements 는 1분 묵힌다 — 그 사이 들어온 공고는 판정에 없을 수 있다. */
const LIST_AGE_MS = 7 * 60_000;
/** 못 읽은 까닭은 고객이 아니라 공고의 것이라, 큰 판정표를 고객마다 열지 않고 최근 몇 곳만 본다. */
const LOOK_AT = 5;

/** 앱의 PrismaClient 를 그대로 넘긴다. */
export interface PolicyFitsDb {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
  policyAnnouncement: {
    findMany(args: {
      where: { createdAt: { gt: Date } };
      select: { id: true; dedupKey: true; title: true; createdAt: true };
    }): PromiseLike<{ id: string; dedupKey: string; title: string; createdAt: Date }[]>;
  };
}

/** 안 맞는 정책 하나와 까닭 한 줄. */
export type NoFit = { bucketKey: string; name: string; why: string };
/** at 이 null 이면 아직 맞춰 보지 못한 것이다. */
export type ReadingWhy = { why: string; at: Date | null };
/** 고객에게 받은 것 m / 받아야 할 것 n. */
type Received = { m: number; n: number };

type SavedTimes = { judgedAt: string | null; computedAt: Date; asOf: string };

/** 맞춰 본 때(밀리초). 믿을 수 없는 판정이면 null. */
function trustedTime({ judgedAt, computedAt, asOf }: SavedTimes, now: Date): number | null {
  const judged = Date.parse(judgedAt ?? "");
  const stuck = asOf === "" && now.getTime() - computedAt.getTime() > STALE_MS;
  return !stuck && now.getTime() - judged <= TRUST_MS ? judged : null;
}

/** 그때(밀리초) 뒤에 들어온 공고. amended = 이미 나온 공고를 고쳐 다시 올린 것. */
async function noticesSince(db: PolicyFitsDb, times: readonly number[]) {
  if (times.length === 0) return [];
  // 고객 × 정책만큼 들어온다. 펼쳐 넘기면(Math.min(...times)) 많을 때 멈춘다.
  const oldest = times.reduce((least, at) => Math.min(least, at));
  const rows = await db.policyAnnouncement.findMany({
    where: { createdAt: { gt: new Date(oldest) } },
    select: { id: true, dedupKey: true, title: true, createdAt: true },
  });
  return rows.map((row) => ({ key: bucketKeyOf(row), at: row.createdAt.getTime(), amended: isAmendedTitle(row.title ?? "") }));
}

const isKeys = (value: unknown): value is string[] => Array.isArray(value) && value.every((key) => typeof key === "string");

/** 결과마다 정책 열쇠. 뒤에 적힌 결과가 이긴다. */
type FitLists = readonly (readonly [PolicyFit, readonly string[]])[];

/** 저장된 줄 열쇠를 화면이 쓰는 정책 열쇠로 바꾼다. 모양이 틀리면 null. */
function readLists(value: unknown): FitLists | null {
  if (!value || typeof value !== "object") return null;
  const saved = new Map(Object.entries(value));
  const lists: [PolicyFit, string[]][] = [];
  for (const [kind, fit] of Object.entries(FIT_OF)) {
    const keys = saved.get(kind);
    if (!isKeys(keys)) return null;
    lists.push([fit, keys.flatMap((key) => {
      const policyKey = isProductKey(key) ? key : bucketKeyOfRow(key);
      return policyKey === null ? [] : [sharedText(policyKey)];
    })]);
  }
  return lists;
}

/** 부를 때마다 새로 만든다 — 새 공고를 넣거나 부른 쪽이 고쳐도 들고 있는 것은 그대로다. */
function fitsOf(lists: FitLists): Map<string, PolicyFit> {
  const fits = new Map<string, PolicyFit>();
  for (const [fit, keys] of lists) for (const key of keys) fits.set(key, fit);
  return fits;
}

/** 꼴이 틀린 숫자는 고쳐 쓰지 않고 뺀다. */
function readCount(value: unknown): Received | null {
  if (!value || typeof value !== "object" || !("m" in value) || !("n" in value)) return null;
  const { m, n } = value;
  if (typeof m !== "number" || typeof n !== "number" || !Number.isInteger(m) || !Number.isInteger(n)) return null;
  return m >= 0 && n >= 1 && m <= n ? { m, n } : null;
}

/** 맞는 정책(신청할 수 있음·자료 필요)의 숫자만 낸다. 다시 읽는 중이면 앞 판정의 숫자도 믿지 않는다. */
function readReceived(value: unknown, fits: ReadonlyMap<string, PolicyFit>): Map<string, Received> {
  const saved = new Map(value && typeof value === "object" ? Object.entries(value) : []);
  const found = new Map<string, Received>();
  for (const [policyKey, fit] of fits) {
    if (fit === "reading") continue;
    const count = readCount(saved.get(rowKeyOf(policyKey)));
    if (count) found.set(policyKey, count);
  }
  return found;
}

type SavedLists = SavedTimes & { customerKey: string; lists: FitLists | null };

/**
 * 한 고객의 결과에 정책이 2,000개가 넘어, 다시 판정할 때까지 들고 있는다.
 * 판정표는 저장할 때도, 낡음 표시를 할 때도 `computedAt` 이 바뀐다. 둘이 같은 때에 겹쳐도 `asOf` 는 낡음 표시에서만 빈다.
 * 믿을 수 있는 때인지는 들고 있지 않고 부를 때마다 가린다.
 */
interface Kept {
  computedAt: number;
  asOf: string;
  judgedAt: string | null;
  lists: FitLists | null;
}
const KEPT_CUSTOMERS = 1_000;
const keptOf = new WeakMap<PolicyFitsDb, Map<string, Kept>>();
/** 결과 칸을 한 번에 여는 고객 수. */
const FITS_CHUNK = 40;

async function readKept(db: PolicyFitsDb, customerKeys: readonly string[]): Promise<SavedLists[]> {
  const kept = keptOf.get(db) ?? new Map<string, Kept>();
  keptOf.set(db, kept);
  const heads = await db.$queryRaw<(Omit<SavedTimes, "judgedAt"> & { customerKey: string })[]>`
    SELECT "customerKey", "computedAt", "asOf"
    FROM "CustomerPolicyMatrix"
    WHERE "customerKey" = ANY(${[...customerKeys]}::text[]) AND "engine" = ${MATRIX_VERSION}`;
  const found = new Map<string, SavedLists>();
  const changed = heads.flatMap(({ customerKey, computedAt, asOf }) => {
    const one = kept.get(customerKey);
    if (one?.computedAt !== computedAt.getTime() || one.asOf !== asOf) return [customerKey];
    found.set(customerKey, { customerKey, computedAt, asOf, judgedAt: one.judgedAt, lists: one.lists });
    return [];
  });
  await mapLimit(chunked(changed, FITS_CHUNK), READ_CONCURRENCY, async (part) => {
    const rows = await db.$queryRaw<(SavedTimes & { customerKey: string; fits: unknown })[]>`
    SELECT "customerKey", "computedAt", "asOf", "summary"->>'judgedAt' AS "judgedAt", "summary"->'fits' AS "fits"
    FROM "CustomerPolicyMatrix"
    WHERE "customerKey" = ANY(${part}::text[]) AND "engine" = ${MATRIX_VERSION}`;
    for (const { customerKey, computedAt, asOf, judgedAt, fits } of rows) {
      const lists = readLists(fits);
      found.set(customerKey, { customerKey, computedAt, asOf, judgedAt, lists });
      kept.delete(customerKey);
      kept.set(customerKey, { computedAt: computedAt.getTime(), asOf, judgedAt, lists });
      // 다른 묶음이 실패해도 넘치지 않게 넣을 때마다 가장 먼저 넣은 고객을 뺀다.
      for (const oldest of kept.keys()) {
        if (kept.size <= KEPT_CUSTOMERS) break;
        kept.delete(oldest);
      }
    }
  });
  return heads.flatMap(({ customerKey }) => found.get(customerKey) ?? []);
}

/** 결과와 받은 자료 숫자가 어긋나지 않게 한 번에 읽는다. */
async function readWithReceived(db: PolicyFitsDb, customerKeys: readonly string[]) {
  const saved = await db.$queryRaw<(SavedTimes & { customerKey: string; fits: unknown; received: unknown })[]>`
    SELECT "customerKey", "computedAt", "asOf", "summary"->>'judgedAt' AS "judgedAt", "summary"->'fits' AS "fits", "summary"->'received' AS "received"
    FROM "CustomerPolicyMatrix"
    WHERE "customerKey" = ANY(${[...customerKeys]}::text[]) AND "engine" = ${MATRIX_VERSION}`;
  return saved.map(({ fits, ...row }) => ({ ...row, lists: readLists(fits) }));
}

/** 믿을 수 있는 때와 새 공고를 여기 한 곳에서 가린다. */
async function trusted<Row extends SavedLists>(db: PolicyFitsDb, saved: readonly Row[], now: Date) {
  const judged = saved.flatMap((row) => {
    const at = trustedTime(row, now);
    return at !== null && row.lists ? [{ row, listedAt: at - LIST_AGE_MS, fits: fitsOf(row.lists) }] : [];
  });
  const late = await noticesSince(db, judged.map((one) => one.listedAt));
  for (const { listedAt, fits } of judged) {
    for (const { key, at, amended } of late) if (at > listedAt && (amended || !fits.has(key))) fits.set(key, "reading");
  }
  return judged;
}

const whyOf = (because: string | null) => Object.entries(LIMIT_TEXT).find(([code]) => code === because)?.[1];

export function fitReader(db: PolicyFitsDb, clock: () => Date = () => new Date()): {
  /**
   * 고객 열쇠 → 정책 열쇠(공고 묶음 열쇠나 `canon:` 상품 열쇠) → 결과.
   * - 고객이 없으면 아직 판정 전이다 — 부르는 쪽은 그 고객의 정책을 모두 「다시 읽는 중」으로 본다.
   * - 고객은 있는데 정책이 없으면 「안 맞음」이다. 판정 뒤에 들어온 공고는 「다시 읽는 중」으로 넣어 준다.
   * - 이미 판정한 정책이라도 고쳐 다시 올린 공고가 뒤에 들어왔으면 옛 조건의 결과다. 그것도 「다시 읽는 중」이다.
   */
  fits(customerKeys: readonly string[]): Promise<Map<string, Map<string, PolicyFit>>>;
  /**
   * 고객 열쇠 → 안 맞는 정책과 까닭. 접어 둔 줄을 펼 때 부른다. bucketKeys 가 null 이면 모두.
   * - 「안 맞는 정책 N건」은 접수 중인 공고만 세므로 상품(canon) 줄은 넣지 않는다.
   * - 고객이 없으면 판정 전이고, 빈 목록이면 안 맞는 정책이 없는 것이다.
   * - 판정 뒤에 공고가 들어온 정책은 뺀다. fits 가 「다시 읽는 중」이라 한다.
   */
  whys(customerKeys: readonly string[], bucketKeys: readonly string[] | null): Promise<Map<string, NoFit[]>>;
  /** 정책 묶음 열쇠 → 다시 읽는 까닭. 달라고 한 정책은 까닭을 못 찾아도 모두 담는다. */
  readingWhys(customerKeys: readonly string[], bucketKeys: readonly string[]): Promise<Map<string, ReadingWhy>>;
  /** 고객 열쇠 → 정책 열쇠 → 고객에게 받은 것 m / 받아야 할 것 n. 저장된 숫자가 없는 정책은 넣지 않는다. */
  received(customerKeys: readonly string[]): Promise<Map<string, Map<string, Received>>>;
} {
  return {
    async fits(customerKeys) {
      if (customerKeys.length === 0) return new Map();
      const now = clock();
      const judged = await trusted(db, await readKept(db, customerKeys), now);
      return new Map(judged.map(({ row, fits }) => [row.customerKey, fits]));
    },

    async whys(customerKeys, bucketKeys) {
      const now = clock();
      if (customerKeys.length === 0 || bucketKeys?.length === 0) return new Map();
      const only = bucketKeys && bucketKeys.map(noticeRowKey);
      const saved = await db.$queryRaw<(SavedTimes & { customerKey: string; key: string | null; name: string | null; why: string | null })[]>`
    SELECT m."customerKey", m."computedAt", m."asOf", m."summary"->>'judgedAt' AS "judgedAt", r.line->>'key' AS "key", r.line->>'name' AS "name", r.line->'outcome'->>'why' AS "why"
    FROM "CustomerPolicyMatrix" m
    LEFT JOIN LATERAL jsonb_array_elements(m."rows") WITH ORDINALITY AS r(line, no)
      ON r.line->'outcome'->>'kind' = 'not-fit' AND r.line->>'key' LIKE 'ann:%'
      AND (${only}::text[] IS NULL OR r.line->>'key' = ANY(${only}::text[]))
    WHERE m."customerKey" = ANY(${[...customerKeys]}::text[]) AND m."engine" = ${MATRIX_VERSION}
    ORDER BY m."customerKey", r.no`;
      const lines = saved.flatMap(({ customerKey, key, name, why, ...times }) => {
        const at = trustedTime(times, now);
        return at === null ? [] : [{ customerKey, listedAt: at - LIST_AGE_MS, bucketKey: key === null ? null : bucketKeyOfRow(key), name, why }];
      });
      const latest = new Map<string, number>();
      for (const { key, at } of await noticesSince(db, lines.flatMap((line) => (line.bucketKey === null ? [] : [line.listedAt])))) {
        latest.set(key, Math.max(at, latest.get(key) ?? 0));
      }
      const found = new Map<string, NoFit[]>();
      for (const { customerKey, listedAt, bucketKey, name, why } of lines) {
        const list = found.get(customerKey) ?? [];
        found.set(customerKey, list);
        if (bucketKey === null || (latest.get(bucketKey) ?? 0) > listedAt) continue;
        list.push({ bucketKey, name: name ?? "", why: why || "조건에 맞지 않습니다." });
      }
      return found;
    },

    async readingWhys(customerKeys, bucketKeys) {
      const now = clock();
      const whys = new Map<string, ReadingWhy>(bucketKeys.map((key) => [key, { why: LIMIT_TEXT.pending, at: null }]));
      if (customerKeys.length === 0 || whys.size === 0) return whys;
      const saved = await db.$queryRaw<{ key: string; because: string | null; judgedAt: string }[]>`
    SELECT DISTINCT ON (r.line->>'key') r.line->>'key' AS "key", r.line->'outcome'->>'because' AS "because", m."judgedAt"
    FROM (
      SELECT "summary"->>'judgedAt' AS "judgedAt", "rows" FROM "CustomerPolicyMatrix"
      WHERE "customerKey" = ANY(${[...customerKeys]}::text[]) AND "engine" = ${MATRIX_VERSION}
        AND "summary"->>'judgedAt' >= ${new Date(now.getTime() - TRUST_MS).toISOString()}
      ORDER BY "judgedAt" DESC LIMIT ${LOOK_AT}
    ) m
    CROSS JOIN LATERAL jsonb_array_elements(m."rows") AS r(line)
    WHERE r.line->'outcome'->>'kind' IN ('reading', 'admin') AND r.line->>'key' = ANY(${[...whys.keys()].map(noticeRowKey)}::text[])
    ORDER BY r.line->>'key', (r.line->'outcome'->>'because' = 'no-profile'), m."judgedAt" DESC`;
      for (const { key, because, judgedAt } of saved) {
        const bucketKey = bucketKeyOfRow(key);
        const why = whyOf(because);
        if (bucketKey !== null && why) whys.set(bucketKey, { why, at: new Date(judgedAt) });
      }
      return whys;
    },

    async received(customerKeys) {
      if (customerKeys.length === 0) return new Map();
      const now = clock();
      const judged = await trusted(db, await readWithReceived(db, customerKeys), now);
      return new Map(judged.map(({ row, fits }) => [row.customerKey, readReceived(row.received, fits)]));
    },
  };
}
