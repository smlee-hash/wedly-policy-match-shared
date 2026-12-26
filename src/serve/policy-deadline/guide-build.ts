/**
 * 「오늘 안내할 고객사」 아침 목록 만들기(NO.1061) — 담당마다 한 장. 몇 번 불러도 이미 있는 장은 다시 만들지 않는다.
 */
import type { DailyPlanRules, IsDayOff } from "./daily-plan";
import { buildGuideDay, type GuideCompany } from "./guide-day";
import { loadPolicyDocs, wantsDocs } from "./guide-docs";
import { loadGuideCompanies, type GuideLoaded } from "./guide-load";
import type { GuideCompanyRow, GuideDayRow, GuideDayStore, GuideSource } from "./guide-types";
import { kstDateKey } from "./kst";
import type { ReadSource } from "./types";

/** 남은 서류가 있는 업체와 그 정책의 서류 마감일 — 마감 없는 공고는 챙길 날이 없어 뺀다. */
async function pendingDocsOf(
  rows: readonly GuideCompanyRow[],
  loaded: readonly GuideLoaded[],
  src: ReadSource,
  now: Date,
  isDayOff: IsDayOff,
): Promise<Map<string, NonNullable<GuideCompany["docs"]>>> {
  const today = kstDateKey(now);
  const targets = loaded.flatMap(({ company, buckets }, i) =>
    company.matches
      .filter((m) => m.bucket.applyEnd !== null && wantsDocs(m, today))
      .map((m) => ({ company: rows[i], bucket: buckets.get(m.bucket.bucketKey)! })),
  );
  const docs = await loadPolicyDocs(targets, src, now, isDayOff);
  const pending = new Map<string, NonNullable<GuideCompany["docs"]>>();
  targets.forEach(({ company, bucket }, i) => {
    const { due, left } = docs[i].ready;
    if (due === null || left === 0) return;
    pending.set(company.customerKey, [...(pending.get(company.customerKey) ?? []), { bucketKey: bucket.bucketKey, due }]);
  });
  return pending;
}

/** 돌려주는 owners 는 이번에 새로 만든 담당 이름. */
export async function buildGuideDays(
  now: Date,
  deps: { src: GuideSource; store: GuideDayStore; isDayOff: IsDayOff; rules?: DailyPlanRules },
): Promise<{ dateKey: string; owners: string[] }> {
  const { src, store, isDayOff, rules } = deps;
  const dateKey = kstDateKey(now);
  if (isDayOff(dateKey)) return { dateKey, owners: [] };

  const made = new Set((await src.days(dateKey)).map((d) => d.owner));
  const byOwner = new Map<string, GuideCompanyRow[]>();
  for (const company of await src.companies({})) {
    if (!company.owner || made.has(company.owner)) continue;
    const list = byOwner.get(company.owner);
    if (list) list.push(company);
    else byOwner.set(company.owner, [company]);
  }
  const owners = [...byOwner.keys()].sort();
  if (owners.length === 0) return { dateKey, owners };

  const all = [...byOwner.values()].flat();
  const [rounds, loaded] = await Promise.all([src.lastRounds(dateKey), loadGuideCompanies(all, src, undefined, now)]);
  const pending = await pendingDocsOf(all, loaded, src.read, now, isDayOff);
  const prevRound = new Map(rounds.map((r) => [r.owner, r.roundStartedOn]));
  const companyOf = new Map(loaded.map(({ company }) => [company.key, { ...company, docs: pending.get(company.key) }]));
  const days: GuideDayRow[] = owners.map((owner) => ({
    owner,
    ...buildGuideDay({
      today: dateKey,
      prevRound: prevRound.get(owner) ?? null,
      companies: byOwner.get(owner)!.map((c) => companyOf.get(c.customerKey)!),
      isDayOff,
      rules,
    }),
  }));
  await store.saveDays(dateKey, days, all);
  return { dateKey, owners };
}
