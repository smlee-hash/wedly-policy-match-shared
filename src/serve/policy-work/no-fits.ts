/**
 * 「안 맞는 정책 N건」 · 「안 맞는 고객사 N곳」(NO.1092) — 숫자는 한 묶음 읽기에 함께 싣고, 이름과 까닭은 펼칠 때만 읽는다.
 * 숫자와 펼친 목록이 같은 규칙(`noFitBuckets`)을 쓴다.
 */
import type { DeadlineGetResult } from "../policy-deadline/handler";
import { companiesInScope, keysOf, loadGuideCompanies, ownKeysOf, type GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource } from "../policy-deadline/guide-types";
import { BadDeadlineQuery, scopeOf as requestedScopeOf, type RequestedScope } from "../policy-deadline/query";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import type { CaseFit, NoFitCounts, NoFitRow, WorkFit } from "./types";

/** 정책 열쇠(공고 묶음 열쇠나 상품 열쇠) → 판정 결과. */
export type JudgedFits = ReadonlyMap<string, WorkFit | "reading">;
/** 고객 열쇠 → 판정 결과. 고객이 없으면 그 고객은 아직 읽는 중이고, 고객은 있는데 정책이 없으면 안 맞음이다. */
export type LoadFits = (customerKeys: readonly string[]) => Promise<ReadonlyMap<string, JudgedFits>>;

/** 이 고객사의 판정. 아직 없으면 undefined 다. */
export const judgedOf = (company: GuideCompanyRow, fits: ReadonlyMap<string, JudgedFits> | undefined): JudgedFits | undefined =>
  fits &&
  ownKeysOf(company)
    .map((key) => fits.get(key))
    .find((found) => found !== undefined);

/** 판정을 받은 적이 없는 고객의 정책은 안 맞는다고 하지 않고 읽는 중으로 둔다. */
export const caseFitOf = (judged: JudgedFits | undefined, bucketKey: string): CaseFit => (judged ? (judged.get(bucketKey) ?? "not-fit") : "reading");

/** 접수 중인 목록에 있는데 안 맞는다고 정해진 정책. 담당자가 목록에서 뺀 정책은 세지 않는다. */
export const noFitBuckets = (entry: GuideLoaded, judged: JudgedFits | undefined): string[] =>
  entry.company.matches
    .filter((match) => caseFitOf(judged, match.bucket.bucketKey) === "not-fit" && !(match.dismissed && !entry.stages.has(match.bucket.bucketKey)))
    .map((match) => match.bucket.bucketKey);

/** 화면에 나오는 정책(`shown`)만 정책 쪽 숫자를 싣는다. 관리자가 담당자를 고를 수 있어 담당 이름마다 센다. */
export function countNoFits(
  companies: readonly GuideCompanyRow[],
  loaded: readonly GuideLoaded[],
  fits: ReadonlyMap<string, JudgedFits> | undefined,
  shown: ReadonlySet<string>,
): NoFitCounts {
  const byCompany: NoFitCounts["companies"] = {};
  const byPolicy: NoFitCounts["policies"] = {};
  companies.forEach((company, i) => {
    const buckets = noFitBuckets(loaded[i], judgedOf(company, fits));
    if (buckets.length > 0) byCompany[company.customerKey] = buckets.length;
    for (const bucketKey of buckets) {
      if (!shown.has(bucketKey)) continue;
      const owners = (byPolicy[bucketKey] ??= {});
      owners[company.owner] = (owners[company.owner] ?? 0) + 1;
    }
  });
  return { companies: byCompany, policies: byPolicy };
}

export interface NoFitDeps {
  src: { guide: GuideSource };
  fits: LoadFits;
  /** 고객 열쇠 → 안 맞는 정책과 그 까닭 한 줄. 센 정책의 묶음 열쇠만 넘긴다. */
  whys(customerKeys: readonly string[], bucketKeys: readonly string[]): Promise<ReadonlyMap<string, readonly { bucketKey: string; why: string }[]>>;
}

export type NoFitTarget = { customerKey: string } | { bucketKey: string };

/** 전화번호 열쇠는 여러 고객사에 걸릴 수 있다. 본 열쇠가 똑같은 곳을 먼저 고르고, 옛 링크의 다른 열쇠는 한 곳만 가리킬 때만 쓴다. */
function pickCompany<T extends Parameters<typeof keysOf>[0]>(companies: readonly T[], key: string): T[] {
  const same = companies.filter((company) => company.customerKey === key);
  if (same.length > 0) return same;
  const others = companies.filter((company) => keysOf(company).includes(key));
  return others.length === 1 ? others : [];
}

export async function readNoFits(scope: DeadlineScope, target: NoFitTarget, deps: NoFitDeps): Promise<NoFitRow[]> {
  const inScope = await companiesInScope(scope, deps.src.guide);
  const oneCompany = "customerKey" in target;
  const companies = oneCompany ? pickCompany(inScope, target.customerKey) : inScope;
  // 맡지 않은 고객사와 없는 고객사를 가르지 않는다.
  if (oneCompany && companies.length === 0) throw new DeadlineReadError(404, "NOT_FOUND", "맡은 고객사에서 찾지 못했습니다. 화면을 다시 불러와 주세요.");

  const [loaded, fits] = await Promise.all([
    loadGuideCompanies(companies, deps.src.guide, oneCompany ? undefined : [target.bucketKey]),
    deps.fits([...new Set(companies.flatMap(ownKeysOf))]),
  ]);
  const found = companies.flatMap((company, i) => {
    const buckets = noFitBuckets(loaded[i], judgedOf(company, fits)).filter((bucketKey) => oneCompany || bucketKey === target.bucketKey);
    return buckets.length > 0 ? [{ company, buckets, titles: loaded[i].buckets }] : [];
  });
  if (found.length === 0) return [];

  const whys = await deps.whys([...new Set(found.flatMap((f) => ownKeysOf(f.company)))], [...new Set(found.flatMap((f) => f.buckets))]);
  const rows = found.flatMap(({ company, buckets, titles }) => {
    // 뒤에 넣은 것이 이긴다 — 본 열쇠를 맨 뒤에 넣고, 빈 까닭은 넣지 않는다.
    const said = [...ownKeysOf(company)].reverse().flatMap((key) => (whys.get(key) ?? []).filter((row) => row.why));
    const known = new Map(said.map((row) => [row.bucketKey, row.why] as const));
    return buckets.map((bucketKey) => ({
      customerKey: company.customerKey,
      companyName: company.companyName,
      owner: company.owner,
      bucketKey,
      title: titles.get(bucketKey)?.title ?? "",
      why: known.get(bucketKey) ?? null,
    }));
  });
  return rows.sort((a, b) => (oneCompany ? a.title.localeCompare(b.title, "ko") : a.companyName.localeCompare(b.companyName, "ko")));
}

function fail(status: number, code: string, message: string): DeadlineGetResult {
  return { status, body: { success: false, error: { code, message } } };
}

/** `GET …?customer=고객 열쇠` 또는 `?bucket=정책 묶음 열쇠`, 그리고 `scope`. 앱은 `scopeOf` 로 보는 범위만 정해 넘긴다. */
export async function handleNoFitsGet(
  params: URLSearchParams,
  scopeOf: (requested: RequestedScope) => DeadlineScope | Promise<DeadlineScope>,
  deps: NoFitDeps,
): Promise<DeadlineGetResult> {
  try {
    const customerKey = params.get("customer");
    const bucketKey = params.get("bucket");
    if (!customerKey === !bucketKey) throw new BadDeadlineQuery("고객사나 정책 가운데 하나만 골라 주세요.");
    const scope = await scopeOf(requestedScopeOf(params.get("scope")));
    const target = customerKey ? { customerKey } : { bucketKey: bucketKey! };
    return { status: 200, body: { success: true, data: await readNoFits(scope, target, deps) } };
  } catch (error) {
    if (error instanceof BadDeadlineQuery) return fail(400, "BAD_REQUEST", error.message);
    if (error instanceof DeadlineReadError) return fail(error.status, error.code, error.message);
    console.error("[policy-work] 안 맞는 까닭 읽기 실패", error instanceof Error ? error.name : "unknown");
    return fail(500, "INTERNAL", "안 맞는 까닭을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
