/**
 * 「오늘 안내할 고객사」가 업체마다 읽는 자료(NO.1061) — 아침 목록·화면·저장이 같은 읽기를 쓴다.
 * 진행·해당 없음·단계 줄은 업체 열쇠가 바뀌어도 옛 열쇠로 남아 있어서 별칭까지 읽어 본 업체로 모은다.
 * 전화번호 별칭은 다른 업체와 같을 수 있다 — 단계 줄은 상호로 가리고, 상호가 없는 진행·해당 없음은 읽지 않는다.
 */
import { EMPTY_GUIDE_STATE, type GuideCompany, type GuideMatch } from "./guide-day";
import type { GuideCompanyRow, GuideSaveDeps, GuideSource, GuideStageRow, GuideStateRow } from "./guide-types";
import { closedBucketKeys } from "./open-notices";
import { isOwnRow } from "./owner-name";
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressActor, type ProgressCompany } from "./progress";
import { matchLineOf } from "./match-lines";
import { chunked, mapLimit, READ_CONCURRENCY, readTierConfig } from "./read";
import type { DeadlineScope } from "./scope";
import type { DeadlineBucket } from "./types";

/** 판정 줄을 한 번에 읽는 업체 수 — 수만 줄이 한꺼번에 올라오지 않게. */
const MATCH_CHUNK = 40;

type GuideKeys = Pick<GuideCompanyRow, "customerKey" | "aliases">;
type GuideOwner = GuideKeys & Pick<GuideCompanyRow, "companyName">;

export interface GuideLoaded {
  company: GuideCompany;
  stateRow: GuideStateRow;
  stages: Map<string, GuideStageRow>;
  buckets: Map<string, DeadlineBucket>;
}

/** 본 열쇠 다음 별칭, 겹친 것 빼고. */
export const keysOf = (company: GuideKeys): string[] => [...new Set([company.customerKey, ...company.aliases])];

/** 상호가 적히지 않은 줄을 읽을 열쇠 — 전화번호는 두 업체가 같이 쓸 수 있어 본 열쇠일 때만 쓴다. */
export const ownKeysOf = (company: GuideKeys): string[] =>
  keysOf(company).filter((key) => key === company.customerKey || !key.startsWith("p:"));

/** 화면에서 고를 담당 이름. */
export const ownersOf = (companies: readonly GuideCompanyRow[]): string[] => [...new Set(companies.map((c) => c.owner).filter(Boolean))].sort();

export { phoneOf } from "./owner-name";

export function byCustomerKey<T extends { customerKey: string }>(rows: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(row.customerKey);
    if (list) list.push(row);
    else grouped.set(row.customerKey, [row]);
  }
  return grouped;
}

/** 업체의 단계 줄을 정책마다 하나로 — 본 열쇠 줄이 먼저고 그다음 별칭 순. */
export function stagesOf(company: GuideOwner, rows: ReadonlyMap<string, GuideStageRow[]>): Map<string, GuideStageRow> {
  const stages = new Map<string, GuideStageRow>();
  for (const key of keysOf(company)) {
    for (const row of rows.get(key) ?? []) {
      if (isOwnRow(row, company) && !stages.has(row.bucketKey)) stages.set(row.bucketKey, row);
    }
  }
  return stages;
}

export async function companiesInScope(scope: DeadlineScope, src: GuideSource): Promise<GuideCompanyRow[]> {
  if (scope.kind === "all") return src.companies({});
  if (scope.kind === "reader") return src.companies({ readerId: scope.readerId });
  return scope.customerKeys.length === 0 ? [] : src.companies({ customerKeys: scope.customerKeys });
}

/** 들어온 순서대로. 판정 줄은 화면이 쓰는 값만, 업체 묶음끼리 겹쳐 읽는다. `bucketKeys` 를 주면 그 정책의 판정만 읽고, `now` 를 주면 접수가 끝난 공고뿐인 정책에 표시를 단다. */
export async function loadGuideCompanies(
  companies: readonly GuideOwner[],
  src: GuideSource,
  bucketKeys?: string[],
  now?: Date,
): Promise<GuideLoaded[]> {
  if (companies.length === 0) return [];
  const filter = { customerKeys: [...new Set(companies.flatMap(ownKeysOf))] };
  const [states, stageRows, progress, dismissals, buckets, config] = await Promise.all([
    src.states(companies),
    src.stages([...new Set(companies.flatMap(keysOf))]),
    src.read.progress(filter),
    src.read.dismissals?.(filter) ?? [],
    src.read.buckets(bucketKeys),
    readTierConfig(src.read),
  ]);
  const closed = now && (await closedBucketKeys(buckets, src.read, now));
  const stateOf = new Map(states.map((s) => [s.customerKey, s]));
  const stageRowsOf = byCustomerKey(stageRows);
  const progressOf = byCustomerKey(progress);
  const dismissalsOf = byCustomerKey(dismissals);
  const bucketOf = new Map(buckets.map((b) => [b.bucketKey, b]));

  const parts = await mapLimit(chunked(companies, MATCH_CHUNK), READ_CONCURRENCY, async (part) => {
    const chunk = new Map(
      part.map((company) => {
        const { customerKey } = company;
        const stateRow = stateOf.get(customerKey) ?? { customerKey, state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] };
        const stages = stagesOf(company, stageRowsOf);
        const keys = ownKeysOf(company);
        const matches: GuideMatch[] = [];
        return [
          customerKey,
          {
            entry: { company: { key: customerKey, state: stateRow.state, matches }, stateRow, stages, buckets: bucketOf },
            matches,
            inProgress: new Set(keys.flatMap((key) => progressOf.get(key) ?? []).map((r) => r.bucketKey)),
            dismissed: new Set(keys.flatMap((key) => dismissalsOf.get(key) ?? []).map((r) => r.bucketKey)),
          },
        ];
      }),
    );
    const wanted = { customerKeys: [...chunk.keys()], ...(bucketKeys !== undefined ? { bucketKeys } : {}) };
    const lines = src.read.matchLines
      ? await src.read.matchLines(wanted, config)
      : (await src.read.matchKeys(wanted)).map((m) => matchLineOf(m, config));
    for (const m of lines) {
      const target = chunk.get(m.customerKey);
      const bucket = bucketOf.get(m.bucketKey);
      if (!target || !bucket) continue;
      target.matches.push({
        bucket,
        tier: m.tier,
        unstructured: m.unstructured,
        amountMaxWon: m.amountMaxWon,
        fitCount: m.fitCount,
        placeUnknown: m.placeUnknown,
        noticeClosed: closed?.has(m.bucketKey),
        stage: target.entry.stages.get(m.bucketKey) ?? null,
        inProgress: target.inProgress.has(m.bucketKey),
        dismissed: target.dismissed.has(m.bucketKey),
      });
    }
    return [...chunk.values()].map(({ entry }) => entry);
  });
  return parts.flat();
}

/** 업체 × 정책 하나에 쓰기 전 확인 — 담당 업체이고 그 업체에 맞는 공고여야 한다. */
export async function assignedPolicy(
  input: { customerKey: string; bucketKey: string },
  actor: ProgressActor,
  deps: Pick<GuideSaveDeps, "src" | "readCompany" | "isAssigned">,
): Promise<{ company: ProgressCompany; bucket: DeadlineBucket }> {
  const { customerKey, bucketKey } = input;
  const company = await deps.readCompany(customerKey);
  // 담당이 아니면 업체가 있는지도 알리지 않는다.
  if (!(await deps.isAssigned(actor, company))) throw new DeadlineProgressError(403, "FORBIDDEN", NOT_ASSIGNED_MESSAGE);
  if (!company) throw new DeadlineProgressError(404, "NOT_FOUND", "고객사를 찾지 못했습니다.");
  const [{ company: guide, buckets }] = await loadGuideCompanies([company], deps.src, [bucketKey]);
  const bucket = buckets.get(bucketKey);
  if (!bucket || !guide.matches.some((m) => m.bucket.bucketKey === bucketKey)) {
    throw new DeadlineProgressError(404, "NOT_FOUND", "이 고객사에 맞는 정책이 아닙니다.");
  }
  return { company, bucket };
}
