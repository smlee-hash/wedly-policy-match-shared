/**
 * 「오늘 안내할 고객사」 아침 목록 만들기(NO.1061) — 담당마다 한 장. 몇 번 불러도 이미 있는 장은 다시 만들지 않는다.
 */
import type { DailyPlanRules, IsDayOff } from "./daily-plan";
import { buildGuideDay } from "./guide-day";
import { loadGuideCompanies } from "./guide-load";
import type { GuideCompanyRow, GuideDayRow, GuideDayStore, GuideSource } from "./guide-types";
import { kstDateKey } from "./kst";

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

  const [rounds, loaded] = await Promise.all([src.lastRounds(dateKey), loadGuideCompanies([...byOwner.values()].flat(), src)]);
  const prevRound = new Map(rounds.map((r) => [r.owner, r.roundStartedOn]));
  const companyOf = new Map(loaded.map((l) => [l.company.key, l.company]));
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
  await store.saveDays(dateKey, days);
  return { dateKey, owners };
}
