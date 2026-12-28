/**
 * 고객에게 받을 자료(NO.1092) — 정책 조건 판정이 판정표에 함께 저장한 목록을 읽는다.
 * 판정 전이면 「받을 자료 없음」이 아니라 「판정 전」으로 말한다.
 */
import { byCustomerKey } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isValidDate } from "../../customer-outcome/judgment";
import type { MaterialFact, MaterialsFact } from "./facts";
import type { PartReader } from "./load-context";

interface MatrixRecord {
  customerKey: string;
  computedAt: Date;
  /** Prisma Json 칸. null 이면 아직 자료를 가려 보지 않았다. */
  materials: unknown;
}

export interface MaterialReadDb {
  customerPolicyMatrix: {
    findMany(args: {
      where: { customerKey: { in: string[] } };
      select: { customerKey: true; computedAt: true; materials: true };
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

/** 판정한 뒤에 접수가 끝난 정책은 뺀다. 남은 정책이 없으면 그 자료는 묻지 않는다. */
function openMaterial(material: StoredMaterial, today: string): MaterialFact[] {
  const { policies, factKey, label, ask, doc, reason, first = true, noneOk = false, since, more, why, good, bad } = material;
  const open = policies.filter(({ closesOn }) => closesOn === null || closesOn >= today);
  if (open.length === 0) return [];
  const [closesOn = null] = open.flatMap((policy) => policy.closesOn ?? []).sort();
  const told = { ...(more && { more }), ...(why && { why }), ...(good && { good }), ...(bad && { bad }) };
  return [{ factKey, label, doc, ask, reason, first, noneOk, since, ...told, bucketKeys: open.map((policy) => bucketKeyOf(policy.policyKey)), closesOn }];
}

export function materialReader(db: MaterialReadDb): PartReader<"materials"> {
  return async (ctx) => {
    const keys = [...new Set(ctx.companies.flatMap((company) => company.keys))];
    const rows =
      keys.length === 0
        ? []
        : await db.customerPolicyMatrix.findMany({
            where: { customerKey: { in: keys } },
            select: { customerKey: true, computedAt: true, materials: true },
          });
    const grouped = byCustomerKey(rows);
    const facts = new Map<string, MaterialsFact>();
    for (const company of ctx.companies) {
      const row = company.keys.flatMap((key) => grouped.get(key) ?? [])[0];
      const materials = row?.materials ?? null;
      if (!row || materials === null) facts.set(company.key, { state: "not-judged" });
      // 모양이 깨진 고객은 답에서 빼서 그 고객만 「못 읽음」이 되게 한다.
      else if (Array.isArray(materials) && materials.every(isMaterial)) {
        facts.set(company.key, {
          state: "ready",
          rows: materials.flatMap((material) => openMaterial(material, ctx.today)),
          judgedOn: kstDateKey(row.computedAt),
        });
      }
    }
    return facts;
  };
}

/** 판정표를 읽을 수 없는 앱이 꽂는다. */
export const notJudged: PartReader<"materials"> = async (ctx) =>
  new Map(ctx.companies.map((company) => [company.key, { state: "not-judged" }]));
