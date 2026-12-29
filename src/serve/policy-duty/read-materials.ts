/**
 * 고객에게 받을 자료(NO.1092) — 정책 조건 판정이 판정표에 함께 저장한 목록을 읽는다.
 * 판정 전이면 「받을 자료 없음」이 아니라 「판정 전」으로 말한다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import { chunked, mapLimit, READ_CONCURRENCY } from "../policy-deadline/read";
import { isValidDate } from "../../customer-outcome/judgment";
import type { MaterialFact, MaterialsFact } from "./facts";
import type { PartReader } from "./load-context";

interface MatrixRecord {
  customerKey: string;
  computedAt: Date;
  /** Prisma Json 칸. null 이면 아직 자료를 가려 보지 않았다. 판정한 때만 물으면 없다. */
  materials?: unknown;
}

export interface MaterialReadDb {
  customerPolicyMatrix: {
    findMany(args: {
      where: { customerKey: { in: string[] } };
      select: { customerKey: true; computedAt: true; materials?: true };
    }): PromiseLike<MatrixRecord[]>;
  };
}

interface StoredPolicy {
  policyKey: string;
  closesOn: string | null;
}
type StoredMaterial = Pick<MaterialFact, "factKey" | "label" | "ask" | "doc" | "reason"> &
  Partial<Pick<MaterialFact, "first" | "noneOk" | "since" | "more" | "why" | "good" | "bad">> & { policies: StoredPolicy[] };

type Raw = Partial<Record<string, unknown>>;
const rawOf = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});

function isPolicy(value: unknown): value is StoredPolicy {
  const { policyKey, closesOn } = rawOf(value);
  return typeof policyKey === "string" && (closesOn === null || (typeof closesOn === "string" && isValidDate(closesOn)));
}

function isMaterial(value: unknown): value is StoredMaterial {
  const { factKey, label, ask, doc, reason, first, noneOk, since, more, why, good, bad, policies } = rawOf(value);
  return (
    [factKey, label, ask, doc].every((text) => typeof text === "string") &&
    [more, why, good, bad].every((text) => text === undefined || text === null || typeof text === "string") &&
    [first, noneOk].every((flag) => flag === undefined || typeof flag === "boolean") &&
    (since === undefined || (typeof since === "string" && isValidDate(since))) &&
    (reason === "missing" || reason === "stale") &&
    Array.isArray(policies) &&
    policies.every(isPolicy)
  );
}

/** 판정표는 공고에 `ann:` 을 붙인다. 상품(`canon:`)의 열쇠는 단계 줄에서도 그대로다. */
const bucketKeyOf = (policyKey: string): string => (policyKey.startsWith("ann:") ? policyKey.slice(4) : policyKey);

/** 같은 물음 · 서류 이름 · 정책 열쇠가 고객마다 되풀이된다. 들고 있는 동안 한 벌만 둔다. */
const TEXTS_MAX = 50_000;
const texts = new Map<string, string>();
function shared(text: string): string {
  const same = texts.get(text);
  if (same !== undefined) return same;
  if (texts.size >= TEXTS_MAX) texts.clear();
  texts.set(text, text);
  return text;
}

/** 판정한 뒤에 접수가 끝난 정책은 뺀다. 남은 정책이 없으면 그 자료는 묻지 않는다. */
function openMaterial(material: StoredMaterial, today: string): MaterialFact[] {
  const { policies, factKey, label, ask, doc, reason, first = true, noneOk = false, since, more, why, good, bad } = material;
  const open = policies.filter(({ closesOn }) => closesOn === null || closesOn >= today);
  if (open.length === 0) return [];
  const [closesOn = null] = open.flatMap((policy) => policy.closesOn ?? []).sort();
  const told = { ...(more && { more }), ...(why && { why }), ...(good && { good }), ...(bad && { bad }) };
  return [
    {
      factKey: shared(factKey),
      label: shared(label),
      doc: shared(doc),
      ask: shared(ask),
      reason,
      first,
      noneOk,
      since,
      ...told,
      bucketKeys: open.map((policy) => shared(bucketKeyOf(policy.policyKey))),
      closesOn,
    },
  ];
}

/** 모양이 깨졌으면 null. */
function factOf({ materials = null, computedAt }: MatrixRecord, today: string): MaterialsFact | null {
  if (materials === null) return { state: "not-judged" };
  if (!Array.isArray(materials) || !materials.every(isMaterial)) return null;
  return { state: "ready", rows: materials.flatMap((material) => openMaterial(material, today)), judgedOn: kstDateKey(computedAt) };
}

/** 고객 한 곳의 자료가 수백 줄이라, 다시 판정하거나 날이 바뀔 때까지 거른 결과를 들고 있는다. 판정표는 저장할 때마다 `computedAt` 이 바뀐다. */
interface Kept {
  computedAt: number;
  today: string;
  fact: MaterialsFact | null;
}
const KEPT_CUSTOMERS = 1_000;
const keptOf = new WeakMap<MaterialReadDb, Map<string, Kept>>();
/** 자료를 한 번에 읽는 고객 수. */
const MATERIAL_CHUNK = 40;

async function readKept(db: MaterialReadDb, keys: readonly string[], today: string): Promise<Map<string, Kept>> {
  const kept = keptOf.get(db) ?? new Map<string, Kept>();
  keptOf.set(db, kept);
  const heads = await db.customerPolicyMatrix.findMany({
    where: { customerKey: { in: [...keys] } },
    select: { customerKey: true, computedAt: true },
  });
  const found = new Map<string, Kept>();
  const changed = heads.flatMap(({ customerKey, computedAt }) => {
    const one = kept.get(customerKey);
    if (one?.computedAt !== computedAt.getTime() || one.today !== today) return [customerKey];
    found.set(customerKey, one);
    return [];
  });
  await mapLimit(chunked(changed, MATERIAL_CHUNK), READ_CONCURRENCY, async (part) => {
    const rows = await db.customerPolicyMatrix.findMany({
      where: { customerKey: { in: part } },
      select: { customerKey: true, computedAt: true, materials: true },
    });
    for (const row of rows) {
      const one = { computedAt: row.computedAt.getTime(), today, fact: factOf(row, today) };
      found.set(row.customerKey, one);
      kept.delete(row.customerKey);
      kept.set(row.customerKey, one);
    }
  });
  for (const key of kept.keys()) {
    if (kept.size <= KEPT_CUSTOMERS) break;
    kept.delete(key);
  }
  return found;
}

export function materialReader(db: MaterialReadDb): PartReader<"materials"> {
  return async (ctx) => {
    const keys = [...new Set(ctx.companies.flatMap((company) => company.keys))];
    const found = keys.length === 0 ? new Map<string, Kept>() : await readKept(db, keys, ctx.today);
    return new Map(
      ctx.companies.flatMap((company): [string, MaterialsFact][] => {
        const [row] = company.keys.flatMap((key) => found.get(key) ?? []);
        if (!row) return [[company.key, { state: "not-judged" }]];
        // 모양이 깨진 고객은 답에서 빼서 그 고객만 「못 읽음」이 되게 한다.
        return row.fact ? [[company.key, row.fact]] : [];
      }),
    );
  };
}

/** 판정표를 읽을 수 없는 앱이 꽂는다. */
export const notJudged: PartReader<"materials"> = async (ctx) =>
  new Map(ctx.companies.map((company) => [company.key, { state: "not-judged" }]));
