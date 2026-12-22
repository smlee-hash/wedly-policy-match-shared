/**
 * 「오늘 안내할 고객사」 화면 읽기(NO.1061) — 오늘 목록·이번 바퀴·담당자별.
 * 저장된 목록은 아침 것이고, 담당·연락 상태·정책 단계는 지금 것으로 보여 준다.
 */
import { addBusinessDays, type IsDayOff, type PlanReason } from "./daily-plan";
import { EMPTY_GUIDE_STATE, planStateOf, type GuideMatch, type GuideState } from "./guide-day";
import { byCustomerKey, companiesInScope, keysOf, loadGuideCompanies, stagesOf, type GuideLoaded } from "./guide-load";
import type {
  GuideCompanyRow,
  GuideCompanyStatus,
  GuideDayRow,
  GuideOwnersView,
  GuidePolicyView,
  GuideRoundListView,
  GuideRoundRow,
  GuideRoundView,
  GuideSource,
  GuideStageRow,
  GuideTodayRow,
  GuideTodayView,
} from "./guide-types";
import { kstDateKey } from "./kst";
import { bucketMetaOf } from "./read";
import { DeadlineReadError, type DeadlineScope } from "./scope";
import type { DeadlineBucket } from "./types";

export interface GuideReadDeps {
  src: GuideSource;
  isDayOff: IsDayOff;
}

const STATUS_ORDER: Record<GuideCompanyStatus, number> = { today: 0, waiting: 1, done: 2, empty: 3 };
const PHONE_KEY = /^p:(\d{9,11})$/;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** 날짜 비교 — null 은 뒤. */
const compareDate = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : compareText(a, b);

const ownersOf = (companies: GuideCompanyRow[]): string[] => [...new Set(companies.map((c) => c.owner).filter(Boolean))].sort();

/** 개인 열쇠(p: + 전화번호)에서 대표 전화. */
function phoneOf(company: GuideCompanyRow): string | null {
  for (const key of keysOf(company)) {
    const found = PHONE_KEY.exec(key);
    if (found) return found[1];
  }
  return null;
}

interface Listed {
  company: GuideCompanyRow;
  reason: PlanReason;
  bucketKeys: string[];
}

/** 그날 목록들을 지금 업체 열쇠로 모은 것. */
interface Sheets {
  byOwner: Map<string, GuideDayRow>;
  rows: Map<string, Listed>;
  later: Map<string, string>;
  empty: Set<string>;
}

/** 담당 이름 순 — 한 업체가 여러 장에 있을 때 어느 줄을 쓸지 정한다. */
const inOwnerOrder = (days: readonly GuideDayRow[]): GuideDayRow[] => [...days].sort((a, b) => compareText(a.owner, b.owner));

/** 그날 목록에 이 업체가 올랐으면 함께 오른 정책, 오르지 않았으면 null. */
export function listedBucketKeys(days: readonly GuideDayRow[], company: Pick<GuideCompanyRow, "customerKey" | "aliases">): string[] | null {
  const keys = keysOf(company);
  return inOwnerOrder(days).flatMap((day) => day.rows).find((row) => keys.includes(row.key))?.bucketKeys ?? null;
}

/** 옛 열쇠는 별칭으로 찾고, 범위 밖·사라진 업체와 지금 담당의 목록이 없는 업체는 빼며, 한 업체는 먼저 나온 줄만 쓴다. */
function sheetsOf(days: GuideDayRow[], companies: GuideCompanyRow[]): Sheets {
  const table = new Map(companies.map((c) => [c.customerKey, c]));
  for (const company of companies) {
    for (const alias of company.aliases) if (!table.has(alias)) table.set(alias, company);
  }
  const sorted = inOwnerOrder(days);
  const sheets: Sheets = { byOwner: new Map(sorted.map((d) => [d.owner, d])), rows: new Map(), later: new Map(), empty: new Set() };
  for (const day of sorted) {
    for (const { key, reason, bucketKeys } of day.rows) {
      const company = table.get(key);
      if (company && sheets.byOwner.has(company.owner) && !sheets.rows.has(company.customerKey)) sheets.rows.set(company.customerKey, { company, reason, bucketKeys });
    }
    for (const { key, on } of day.later) {
      const company = table.get(key);
      if (company && !sheets.later.has(company.customerKey)) sheets.later.set(company.customerKey, on);
    }
    for (const key of day.empty) {
      const company = table.get(key);
      if (company) sheets.empty.add(company.customerKey);
    }
  }
  return sheets;
}

async function statesOf(src: GuideSource, companies: GuideCompanyRow[]): Promise<Map<string, GuideState>> {
  return new Map((await src.states(companies)).map((s) => [s.customerKey, s.state]));
}

interface Placed {
  company: GuideCompanyRow;
  state: GuideState;
  day: GuideDayRow;
  status: GuideCompanyStatus;
  nextOn: string | null;
  /** 이번 바퀴에 안내를 마쳤나 — 오늘 목록에 다시 오른 곳도 참일 수 있다. */
  done: boolean;
}

/** 지금 담당 이름의 목록 장이 없는 업체(담당자 없음 포함)는 뺀다. */
function place(companies: GuideCompanyRow[], states: Map<string, GuideState>, sheets: Sheets, today: string): Placed[] {
  return companies.flatMap((company) => {
    const day = sheets.byOwner.get(company.owner);
    if (!day) return [];
    const key = company.customerKey;
    const state = states.get(key) ?? EMPTY_GUIDE_STATE;
    const done = state.guidedOn !== null && state.guidedOn >= day.roundStartedOn;
    const later = sheets.later.get(key);
    const [status, nextOn]: [GuideCompanyStatus, string | null] =
      sheets.rows.has(key) && state.lastContact !== today
        ? ["today", today]
        : done
          ? ["done", state.nextContact]
          : state.nextContact !== null
            ? ["waiting", state.nextContact]
            : later !== undefined
              ? ["waiting", later]
              : sheets.empty.has(key)
                ? ["empty", null]
                : ["waiting", null];
    return [{ company, state, day, status, nextOn, done }];
  });
}

function roundOf(placed: Placed[], today: string): GuideRoundView | null {
  if (placed.length === 0) return null;
  const count = (status: GuideCompanyStatus) => placed.filter((p) => p.status === status).length;
  return {
    startedOn: placed.map((p) => p.day.roundStartedOn).sort()[0],
    endsOn: placed.map((p) => p.day.endsOn).sort().reverse()[0],
    total: placed.length - count("empty"),
    done: placed.filter((p) => p.done).length,
    waiting: count("waiting"),
    empty: count("empty"),
    late: placed.filter((p) => p.status === "today" && p.state.openSince !== null && p.state.openSince < today).length,
  };
}

function policyViewOf(match: GuideMatch, bucket: DeadlineBucket, stage: GuideStageRow | undefined, now: Date): GuidePolicyView {
  const meta = bucketMetaOf(bucket, now);
  return {
    bucketKey: meta.bucketKey,
    title: meta.title,
    agency: meta.agency,
    category: meta.category,
    url: meta.url,
    applyEnd: meta.applyEnd,
    dDay: meta.dDay,
    amountText: bucket.amountText ?? "",
    supportType: meta.supportType,
    tier: match.tier,
    state: planStateOf(match),
    stage: stage?.stage ?? null,
    decision: stage?.decision ?? null,
    version: stage?.version ?? 0,
  };
}

function todayRowOf({ company, reason, bucketKeys }: Listed, loaded: GuideLoaded, now: Date, today: string): GuideTodayRow {
  const { state, version } = loaded.stateRow;
  const matches = new Map(loaded.company.matches.map((m) => [m.bucket.bucketKey, m]));
  return {
    customerKey: company.customerKey,
    companyName: company.companyName,
    owner: company.owner,
    region: company.region,
    industry: company.industry,
    phone: phoneOf(company),
    reason,
    state,
    version,
    handledToday: state.lastContact === today,
    policies: bucketKeys.flatMap((bucketKey) => {
      const match = matches.get(bucketKey);
      const bucket = loaded.buckets.get(bucketKey);
      return match && bucket ? [policyViewOf(match, bucket, loaded.stages.get(bucketKey), now)] : [];
    }),
  };
}

export async function readGuideToday(
  scope: DeadlineScope,
  { owner }: { owner: string | null },
  now: Date,
  deps: GuideReadDeps,
): Promise<GuideTodayView> {
  const { src, isDayOff } = deps;
  const dateKey = kstDateKey(now);
  const companies = await companiesInScope(scope, src);
  const owners = ownersOf(companies);
  const none = { dateKey, owners, rows: [], round: null };
  if (isDayOff(dateKey)) return { ...none, dayOff: true, ready: false, nextListOn: addBusinessDays(dateKey, 1, isDayOff) };

  const sheets = sheetsOf(await src.days(dateKey), companies);
  const chosen = owners.filter((name) => owner === null || name === owner);
  if (!chosen.some((name) => sheets.byOwner.has(name))) return { ...none, dayOff: false, ready: false, nextListOn: dateKey };

  const mine = (c: GuideCompanyRow) => owner === null || c.owner === owner;
  // 정렬은 안정적이라 같은 담당 안에서는 목록에 적힌 순서가 남는다.
  const listed = [...sheets.rows.values()].filter((r) => mine(r.company)).sort((a, b) => compareText(a.company.owner, b.company.owner));
  const scoped = companies.filter(mine);
  const loaded = await loadGuideCompanies(
    listed.map((r) => r.company),
    src,
    [...new Set(listed.flatMap((r) => r.bucketKeys))],
  );
  return {
    dateKey,
    owners,
    dayOff: false,
    ready: true,
    nextListOn: addBusinessDays(dateKey, 1, isDayOff),
    rows: listed.map((entry, i) => todayRowOf(entry, loaded[i], now, dateKey)),
    round: roundOf(place(scoped, await statesOf(src, scoped), sheets, dateKey), dateKey),
  };
}

export async function readGuideRound(
  scope: DeadlineScope,
  { owner }: { owner: string | null },
  now: Date,
  deps: GuideReadDeps,
): Promise<GuideRoundListView> {
  const { src, isDayOff } = deps;
  const dateKey = kstDateKey(now);
  const companies = await companiesInScope(scope, src);
  const owners = ownersOf(companies);
  if (isDayOff(dateKey)) return { dateKey, owners, round: null, rows: [] };

  const sheets = sheetsOf(await src.days(dateKey), companies);
  const scoped = companies.filter((c) => (owner === null || c.owner === owner) && sheets.byOwner.has(c.owner));
  const [states, stageRows] = await Promise.all([statesOf(src, scoped), src.stages([...new Set(scoped.flatMap(keysOf))])]);
  const placed = place(scoped, states, sheets, dateKey);

  const stageRowsOf = byCustomerKey(stageRows);
  const readOrder = new Map(stageRows.map((row, i) => [row, i]));
  const guidedOf = (company: GuideCompanyRow): string[] =>
    [...stagesOf(company, stageRowsOf).values()]
      .filter((row) => row.stage !== "found")
      .sort((a, b) => readOrder.get(a)! - readOrder.get(b)!)
      .map((row) => row.title);

  const rows: GuideRoundRow[] = placed
    .map(({ company, state, status, nextOn }) => ({
      customerKey: company.customerKey,
      companyName: company.companyName,
      owner: company.owner,
      status,
      nextOn,
      lastContact: state.lastContact,
      guided: guidedOf(company),
    }))
    .sort(
      (a, b) =>
        compareText(a.owner, b.owner) ||
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        compareDate(a.nextOn, b.nextOn) ||
        compareText(a.companyName, b.companyName) ||
        compareText(a.customerKey, b.customerKey),
    );
  return { dateKey, owners, round: roundOf(placed, dateKey), rows };
}

export async function readGuideOwners(scope: DeadlineScope, now: Date, deps: GuideReadDeps): Promise<GuideOwnersView> {
  if (scope.kind !== "all") throw new DeadlineReadError(403, "FORBIDDEN", "담당자별 현황은 관리자만 볼 수 있습니다.");
  const { src } = deps;
  const dateKey = kstDateKey(now);
  const companies = await companiesInScope(scope, src);
  const sheets = sheetsOf(await src.days(dateKey), companies);
  const states = await statesOf(src, companies.filter((c) => sheets.byOwner.has(c.owner)));

  const rows = [...sheets.byOwner.values()].map((day) => {
    const mine = companies.filter((c) => c.owner === day.owner);
    const listed = [...sheets.rows.values()].filter((r) => r.company.owner === day.owner);
    return {
      owner: day.owner,
      companies: mine.length,
      today: listed.length,
      handledToday: listed.filter((r) => states.get(r.company.customerKey)?.lastContact === dateKey).length,
      // 아침 뒤에 맡은 업체가 모두 옮겨 간 담당은 0 으로.
      round: roundOf(place(mine, states, sheets, dateKey), dateKey) ?? {
        startedOn: day.roundStartedOn,
        endsOn: day.endsOn,
        total: 0,
        done: 0,
        waiting: 0,
        empty: 0,
        late: 0,
      },
    };
  });
  const unassigned = companies
    .filter((c) => !c.owner)
    .sort((a, b) => compareText(a.companyName, b.companyName) || compareText(a.customerKey, b.customerKey))
    .map(({ customerKey, companyName }) => ({ customerKey, companyName }));
  return { dateKey, rows, unassigned };
}
