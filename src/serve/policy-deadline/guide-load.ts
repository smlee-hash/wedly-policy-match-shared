/**
 * 「오늘 안내할 고객사」가 업체마다 읽는 자료(NO.1061) — 아침 목록·화면·저장이 같은 읽기를 쓴다.
 * 진행·해당 없음·단계 줄은 업체 열쇠가 바뀌어도 옛 열쇠로 남아 있어서 별칭까지 읽어 본 업체로 모은다.
 */
import { EMPTY_GUIDE_STATE, type GuideCompany, type GuideMatch } from "./guide-day";
import type { GuideCompanyRow, GuideSource, GuideStageRow, GuideStateRow } from "./guide-types";
import { journeyOwnerName, ownsJourney } from "./owner-name";
import { isPreStructureMatch, lineTierOf, readTierConfig } from "./read";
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

/** 화면에서 고를 담당 이름. */
export const ownersOf = (companies: readonly GuideCompanyRow[]): string[] => [...new Set(companies.map((c) => c.owner).filter(Boolean))].sort();

const PHONE_KEY = /^p:(\d{9,11})$/;

/** 개인 열쇠(p: + 전화번호)에서 대표 전화. */
export function phoneOf(company: GuideKeys): string | null {
  for (const key of keysOf(company)) {
    const found = PHONE_KEY.exec(key);
    if (found) return found[1];
  }
  return null;
}

export function byCustomerKey<T extends { customerKey: string }>(rows: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(row.customerKey);
    if (list) list.push(row);
    else grouped.set(row.customerKey, [row]);
  }
  return grouped;
}

/** 업체의 단계 줄을 정책마다 하나로 — 본 열쇠 줄이 먼저고 그다음 별칭 순, 같은 열쇠 안에서는 지금 상호로 적힌 줄이 먼저. */
export function stagesOf(company: GuideOwner, rows: ReadonlyMap<string, GuideStageRow[]>): Map<string, GuideStageRow> {
  const stages = new Map<string, GuideStageRow>();
  for (const key of keysOf(company)) {
    const own = (rows.get(key) ?? []).filter((row) => ownsJourney(row, company.companyName));
    const named = own.filter((row) => row.ownerName === journeyOwnerName(key, company.companyName));
    for (const row of [...named, ...own]) if (!stages.has(row.bucketKey)) stages.set(row.bucketKey, row);
  }
  return stages;
}

export async function companiesInScope(scope: DeadlineScope, src: GuideSource): Promise<GuideCompanyRow[]> {
  if (scope.kind === "all") return src.companies({});
  if (scope.kind === "reader") return src.companies({ readerId: scope.readerId });
  return scope.customerKeys.length === 0 ? [] : src.companies({ customerKeys: scope.customerKeys });
}

/** 들어온 순서대로. `bucketKeys` 를 주면 그 정책의 판정만 읽는다. */
export async function loadGuideCompanies(
  companies: readonly GuideOwner[],
  src: GuideSource,
  bucketKeys?: string[],
): Promise<GuideLoaded[]> {
  if (companies.length === 0) return [];
  const filter = { customerKeys: [...new Set(companies.flatMap(keysOf))] };
  const [states, stageRows, progress, dismissals, buckets, config] = await Promise.all([
    src.states(companies),
    src.stages(filter.customerKeys),
    src.read.progress(filter),
    src.read.dismissals?.(filter) ?? [],
    src.read.buckets(bucketKeys),
    readTierConfig(src.read),
  ]);
  const stateOf = new Map(states.map((s) => [s.customerKey, s]));
  const stageRowsOf = byCustomerKey(stageRows);
  const progressOf = byCustomerKey(progress);
  const dismissalsOf = byCustomerKey(dismissals);
  const bucketOf = new Map(buckets.map((b) => [b.bucketKey, b]));

  const loaded: GuideLoaded[] = [];
  for (let at = 0; at < companies.length; at += MATCH_CHUNK) {
    const chunk = new Map(
      companies.slice(at, at + MATCH_CHUNK).map((company) => {
        const { customerKey } = company;
        const stateRow = stateOf.get(customerKey) ?? { customerKey, state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] };
        const stages = stagesOf(company, stageRowsOf);
        const keys = keysOf(company);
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
    const lines = await src.read.matches({ customerKeys: [...chunk.keys()], ...(bucketKeys !== undefined ? { bucketKeys } : {}) });
    for (const m of lines) {
      const target = chunk.get(m.customerKey);
      const bucket = bucketOf.get(m.bucketKey);
      if (!target || !bucket) continue;
      target.matches.push({
        bucket,
        tier: lineTierOf(m, config),
        unstructured: isPreStructureMatch(m),
        amountMaxWon: m.amountMaxWon ?? null,
        stage: target.entry.stages.get(m.bucketKey) ?? null,
        inProgress: target.inProgress.has(m.bucketKey),
        dismissed: target.dismissed.has(m.bucketKey),
      });
    }
    for (const { entry } of chunk.values()) loaded.push(entry);
  }
  return loaded;
}
