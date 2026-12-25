/**
 * ERP 시계가 적어 둔 할 일 사실(NO.1092) — 금액이 안 맞는 승인서와 주인을 모르는 통화.
 * 정산 표와 통화 번호 책이 있어야 알 수 있어, 요청마다 세지 않고 두 앱이 같은 기록을 읽는다.
 * 기록이 없거나 오래됐으면 던진다 — 빈 목록이면 「할 일 없음」으로 보인다.
 */
import { isValidDate } from "../../customer-outcome/judgment";
import type { CallFact } from "./facts";
import { perLoad, type LoadContext, type PartReader } from "./load-context";
import type { outcomeRows } from "./read-money";

export const PUBLISHED_FACTS_KEY = "consulting-control:duty-facts";
/** 밤에는 시계가 쉰다. 하루가 지나도 새 기록이 없으면 시계가 멈춘 것이다. */
const FRESH_MS = 24 * 3_600_000;

/** 고객 이름 · 금액 · 사업자번호는 싣지 않는다. 이름과 판 번호는 읽는 쪽이 성과 기록에서 붙인다. */
export interface PublishedProof {
  outcomeId: string;
  /** 옛 할 일 표시가 이어지는 열쇠(`proof:성과:파일`). */
  key: string;
  readOn: string;
  redo: boolean;
}

/** 둘 가운데 하나라도 만들지 못하면 적지 않는다 — 앞 기록이 하루까지 쓰이고, 그 뒤로는 「못 읽음」이 된다. */
export interface PublishedFacts {
  at: string;
  proofs: readonly PublishedProof[];
  calls: readonly CallFact[];
}

export interface PublishedFactsDb {
  jsonCache: {
    findUnique(args: { where: { key: string }; select: { value: true } }): PromiseLike<{ value: unknown } | null>;
  };
}

const CALL_TROUBLES: ReadonlySet<unknown> = new Set<CallFact["trouble"]>(["no_text", "read_failed", "no_customer"]);
type Raw = Partial<Record<string, unknown>>;
const rawOf = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isDate = (value: unknown): value is string => typeof value === "string" && isValidDate(value);

const isProof = (value: unknown): value is PublishedProof => {
  const { outcomeId, key, readOn, redo } = rawOf(value);
  return isText(outcomeId) && isText(key) && isDate(readOn) && typeof redo === "boolean";
};
const isCall = (value: unknown): value is CallFact => {
  const { key, on, trouble } = rawOf(value);
  return isText(key) && isDate(on) && CALL_TROUBLES.has(trouble);
};

function listOf<T>(value: unknown, isRow: (row: unknown) => row is T): readonly T[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new Error("시계가 적어 둔 할 일 사실을 읽을 수 없습니다.");
  return value;
}

export function publishedFacts(db: PublishedFactsDb) {
  return perLoad(async (ctx): Promise<Raw> => {
    const row = await db.jsonCache.findUnique({ where: { key: PUBLISHED_FACTS_KEY }, select: { value: true } });
    const facts = rawOf(row?.value);
    const at = isText(facts.at) ? Date.parse(facts.at) : Number.NaN;
    if (!(ctx.now.getTime() - at <= FRESH_MS)) throw new Error("시계가 적어 둔 할 일 사실이 없거나 오래됐습니다.");
    return facts;
  });
}

type FactsReader = ReturnType<typeof publishedFacts>;

export function proofReader(facts: FactsReader, outcomes: ReturnType<typeof outcomeRows>): PartReader<"proofs"> {
  return async (ctx) => {
    const [published, saved] = await Promise.all([facts(ctx), outcomes(ctx)]);
    const proofs = listOf(published.proofs, isProof);
    return new Map(
      ctx.companies.map((company) => {
        const own = new Map(saved.get(company.key)!.map((row) => [row.id, row]));
        const rows = proofs.flatMap(({ outcomeId, key, readOn, redo }) => {
          const outcome = own.get(outcomeId);
          return outcome ? [{ key, name: outcome.policyName, readOn, redo, version: outcome.version }] : [];
        });
        return [company.key, rows];
      }),
    );
  };
}

export const looseReader =
  (facts: FactsReader) =>
  async (ctx: LoadContext): Promise<readonly CallFact[]> =>
    listOf((await facts(ctx)).calls, isCall);
