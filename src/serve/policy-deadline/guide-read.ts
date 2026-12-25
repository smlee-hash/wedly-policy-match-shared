/**
 * 「오늘 안내할 고객사」 화면 읽기(NO.1061) — 오늘 목록·이번 바퀴·담당자별.
 * 저장된 목록은 아침 것이고, 담당·연락 상태·정책 단계·서류 준비는 지금 것으로 보여 준다.
 */
import { isStaffRetry, openPlaceOf } from "../policy-journey/rules";
import { weekdaysOff } from "./business-days";
import { addBusinessDays, DAILY_PLAN_RULES, GUIDE_AHEAD_DAYS, type IsDayOff, type PlanReason } from "./daily-plan";
import type { DocsSummary } from "./docs-status";
import { businessDaysBetween, EMPTY_GUIDE_STATE, planStateOf, type GuideMatch, type GuideState } from "./guide-day";
import { loadPolicyDocs, tracksDocs, wantsDocs } from "./guide-docs";
import { byCustomerKey, companiesInScope, keysOf, loadGuideCompanies, ownersOf, ownKeysOf, phoneOf, stagesOf, type GuideLoaded } from "./guide-load";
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

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** 날짜 비교 — null 은 뒤. */
const compareDate = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : compareText(a, b);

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

/** 그날 목록에 이 업체가 올랐으면 함께 오른 정책, 오르지 않았으면 null. 목록 줄에는 상호가 없어 전화번호 별칭으로는 찾지 않는다. */
export function listedBucketKeys(days: readonly GuideDayRow[], company: Pick<GuideCompanyRow, "customerKey" | "aliases">): string[] | null {
  const rows = inOwnerOrder(days).flatMap((day) => day.rows);
  for (const key of ownKeysOf(company)) {
    const found = rows.find((row) => row.key === key);
    if (found) return found.bucketKeys;
  }
  return null;
}

/** 줄의 열쇠 → 그 줄을 쓸 업체. 한 업체의 줄이 여러 열쇠로 있으면 `listedBucketKeys` 처럼 본 열쇠가 앞선 줄만 쓴다. */
function lineOwner(lines: readonly { key: string }[], table: ReadonlyMap<string, GuideCompanyRow>): (key: string) => GuideCompanyRow | undefined {
  const present = new Set(lines.map((line) => line.key));
  return (key) => {
    const company = table.get(key);
    const best = company && ownKeysOf(company).find((k) => present.has(k) && table.get(k) === company);
    return best === key ? company : undefined;
  };
}

/** 옛 열쇠는 별칭으로 찾고(전화번호 별칭은 다른 업체의 줄일 수 있어 뺀다), 범위 밖·사라진 업체와 지금 담당의 목록이 없는 업체는 뺀다. */
function sheetsOf(days: GuideDayRow[], companies: GuideCompanyRow[]): Sheets {
  const table = new Map(companies.map((c) => [c.customerKey, c]));
  for (const company of companies) {
    for (const key of ownKeysOf(company)) if (!table.has(key)) table.set(key, company);
  }
  const sorted = inOwnerOrder(days);
  const sheets: Sheets = { byOwner: new Map(sorted.map((d) => [d.owner, d])), rows: new Map(), later: new Map(), empty: new Set() };
  const rowOwner = lineOwner(sorted.flatMap((d) => d.rows), table);
  const laterOwner = lineOwner(sorted.flatMap((d) => d.later), table);
  for (const day of sorted) {
    for (const { key, reason, bucketKeys } of day.rows) {
      const company = rowOwner(key);
      if (company && sheets.byOwner.has(company.owner) && !sheets.rows.has(company.customerKey)) sheets.rows.set(company.customerKey, { company, reason, bucketKeys });
    }
    for (const { key, on } of day.later) {
      const company = laterOwner(key);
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

/** 그 줄에 보여 주는 정책 — 지금도 판정과 공고가 있는 것만. */
function shownOf(loaded: GuideLoaded, bucketKeys: readonly string[]): { match: GuideMatch; bucket: DeadlineBucket }[] {
  const matches = new Map(loaded.company.matches.map((m) => [m.bucket.bucketKey, m]));
  return bucketKeys.flatMap((bucketKey) => {
    const match = matches.get(bucketKey);
    const bucket = loaded.buckets.get(bucketKey);
    return match && bucket ? [{ match, bucket }] : [];
  });
}

/** 업체×정책마다의 서류 요약. 열쇠는 docsKeyOf. */
type DocsByPolicy = ReadonlyMap<string, DocsSummary>;
const docsKeyOf = (customerKey: string, bucketKey: string): string => JSON.stringify([customerKey, bucketKey]);

/** 보여 줄 정책의 서류 요약 — 공고·첨부·표시를 한 번에 읽는다. `loaded` 는 `listed` 와 같은 순서. */
async function docsOfShown(listed: readonly Listed[], loaded: readonly GuideLoaded[], now: Date, deps: GuideReadDeps): Promise<DocsByPolicy> {
  const targets = listed.flatMap(({ company, bucketKeys }, i) =>
    shownOf(loaded[i], bucketKeys)
      .filter(({ match }) => tracksDocs(match))
      .map(({ bucket }) => ({ company, bucket })),
  );
  const docs = await loadPolicyDocs(targets, deps.src.read, now, deps.isDayOff);
  return new Map(targets.map(({ company, bucket }, i) => [docsKeyOf(company.customerKey, bucket.bucketKey), docs[i].ready]));
}

/** 서류 줄 가운데 아직 챙겨야 하는 업체 — 챙길 때가 된 정책의 서류가 남았다. */
function collectingOf(listed: readonly Listed[], loaded: readonly GuideLoaded[], docs: DocsByPolicy, today: string): Set<string> {
  return new Set(
    listed.flatMap(({ company, reason, bucketKeys }, i) => {
      const left =
        reason === "docs" &&
        shownOf(loaded[i], bucketKeys).some(({ match, bucket }) => {
          const pace = docs.get(docsKeyOf(company.customerKey, bucket.bucketKey))?.pace;
          return wantsDocs(match, today) && (pace === "late" || pace === "soon");
        });
      return left ? [company.customerKey] : [];
    }),
  );
}

/** 바퀴·담당자 보기는 서류 줄 업체만 따로 읽는다 — 서류 줄이 없으면 더 읽는 것이 없다. */
async function readCollecting(
  listed: readonly Listed[],
  states: ReadonlyMap<string, GuideState>,
  now: Date,
  deps: GuideReadDeps,
): Promise<Set<string>> {
  const today = kstDateKey(now);
  const rows = listed.filter((r) => r.reason === "docs" && states.get(r.company.customerKey)?.lastContact !== today);
  const loaded = await loadGuideCompanies(
    rows.map((r) => r.company),
    deps.src,
    [...new Set(rows.flatMap((r) => r.bucketKeys))],
  );
  return collectingOf(rows, loaded, await docsOfShown(rows, loaded, now, deps), today);
}

/** 「오늘 처리함」 — 서류 줄은 통화 결과를 저장하지 않아도 챙길 서류가 다 모이면 처리한 것이다. */
function isHandled({ company, reason }: Listed, state: GuideState | undefined, collecting: ReadonlySet<string>, today: string): boolean {
  return state?.lastContact === today || (reason === "docs" && !collecting.has(company.customerKey));
}

interface Placed {
  company: GuideCompanyRow;
  state: GuideState;
  day: GuideDayRow;
  status: GuideCompanyStatus;
  nextOn: string | null;
  /** 이번 바퀴에 안내를 마쳤나 — 오늘 목록에 다시 오른 곳도 참일 수 있다. */
  done: boolean;
  /** 오늘 통화로 안내할 차례인가 — 서류만 챙기러 오른 곳은 거짓이다. */
  calling: boolean;
}

/** 지금 담당 이름의 목록 장이 없는 업체(담당자 없음 포함)는 뺀다. */
function place(
  companies: GuideCompanyRow[],
  states: Map<string, GuideState>,
  sheets: Sheets,
  today: string,
  collecting: ReadonlySet<string>,
): Placed[] {
  return companies.flatMap((company) => {
    const day = sheets.byOwner.get(company.owner);
    if (!day) return [];
    const key = company.customerKey;
    const state = states.get(key) ?? EMPTY_GUIDE_STATE;
    const done = state.guidedOn !== null && state.guidedOn >= day.roundStartedOn;
    const later = sheets.later.get(key);
    const listed = sheets.rows.get(key);
    const onToday = listed !== undefined && !isHandled(listed, state, collecting, today);
    // 서류만 챙기러 오른 업체도 표에서는 「오늘」이다(오늘 목록과 수가 같게). 안내할 차례는 따로 오므로 앞으로 안내할 곳에는 남긴다.
    const calling = onToday && (listed.reason !== "docs" || done);
    const [status, nextOn]: [GuideCompanyStatus, string | null] = onToday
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
    return [{ company, state, day, status, nextOn, done, calling }];
  });
}

/** 원래 끝나는 날(시작일부터 한 바퀴 영업일)보다 밀린 영업일 수. 담당마다 시작일이 달라 담당별로 세고 가장 많이 밀린 담당의 값을 쓴다. */
function lateDaysOf(placed: readonly Placed[], isDayOff: IsDayOff): number {
  const days = new Map(placed.map(({ day }) => [day.owner, day]));
  return Math.max(
    0,
    ...[...days.values()].map(({ roundStartedOn, endsOn }) =>
      roundStartedOn && endsOn
        ? businessDaysBetween(addBusinessDays(roundStartedOn, DAILY_PLAN_RULES.cycleDays - 1, isDayOff), endsOn, isDayOff)
        : 0,
    ),
  );
}

function roundOf(placed: Placed[], today: string, isDayOff: IsDayOff): GuideRoundView | null {
  if (placed.length === 0) return null;
  const count = (status: GuideCompanyStatus) => placed.filter((p) => p.status === status).length;
  return {
    startedOn: placed.map((p) => p.day.roundStartedOn).sort()[0],
    endsOn: placed.map((p) => p.day.endsOn).sort().reverse()[0],
    total: placed.length - count("empty"),
    done: placed.filter((p) => p.done).length,
    waiting: placed.filter((p) => p.status === "waiting" || (p.status === "today" && !p.calling)).length,
    empty: count("empty"),
    late: placed.filter((p) => p.calling && p.state.openSince !== null && p.state.openSince < today).length,
    lateDays: lateDaysOf(placed, isDayOff),
  };
}

function policyViewOf(
  match: GuideMatch,
  bucket: DeadlineBucket,
  stage: GuideStageRow | undefined,
  docs: DocsSummary | null,
  now: Date,
): GuidePolicyView {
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
    retry: stage && isStaffRetry(stage) ? { reason: stage.decisionReason, by: stage.decidedBy } : null,
    version: stage?.version ?? 0,
    docs,
    applying: wantsDocs(match, kstDateKey(now)),
  };
}

function todayRowOf(
  listed: Listed,
  loaded: GuideLoaded,
  docs: DocsByPolicy,
  collecting: ReadonlySet<string>,
  now: Date,
): GuideTodayRow {
  const { company, reason, bucketKeys } = listed;
  const { state, version } = loaded.stateRow;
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
    handledToday: isHandled(listed, state, collecting, kstDateKey(now)),
    policies: shownOf(loaded, bucketKeys).map(({ match, bucket }) =>
      policyViewOf(match, bucket, loaded.stages.get(bucket.bucketKey), docs.get(docsKeyOf(company.customerKey, bucket.bucketKey)) ?? null, now),
    ),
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
  const offDays = weekdaysOff(dateKey, GUIDE_AHEAD_DAYS, isDayOff);
  const none = { dateKey, owners, offDays, rows: [], round: null };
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
  const docs = await docsOfShown(listed, loaded, now, deps);
  const collecting = collectingOf(listed, loaded, docs, dateKey);
  return {
    dateKey,
    owners,
    offDays,
    dayOff: false,
    ready: true,
    nextListOn: addBusinessDays(dateKey, 1, isDayOff),
    rows: listed.map((entry, i) => todayRowOf(entry, loaded[i], docs, collecting, now)),
    round: roundOf(place(scoped, await statesOf(src, scoped), sheets, dateKey, collecting), dateKey, isDayOff),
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
  const listed = [...sheets.rows.values()].filter((r) => owner === null || r.company.owner === owner);
  const placed = place(scoped, states, sheets, dateKey, await readCollecting(listed, states, now, deps));

  const stageRowsOf = byCustomerKey(stageRows);
  const readOrder = new Map(stageRows.map((row, i) => [row, i]));
  const guidedOf = (company: GuideCompanyRow): string[] =>
    [...stagesOf(company, stageRowsOf).values()]
      .filter((row) => openPlaceOf(row) !== "found")
      .sort((a, b) => readOrder.get(a)! - readOrder.get(b)!)
      .map((row) => row.title);

  const rows: GuideRoundRow[] = placed
    .map(({ company, state, status, nextOn }) => ({
      customerKey: company.customerKey,
      companyName: company.companyName,
      owner: company.owner,
      status,
      nextOn,
      guidedOn: state.guidedOn,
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
  return { dateKey, owners, round: roundOf(placed, dateKey, isDayOff), rows };
}

export async function readGuideOwners(scope: DeadlineScope, now: Date, deps: GuideReadDeps): Promise<GuideOwnersView> {
  if (scope.kind !== "all") throw new DeadlineReadError(403, "FORBIDDEN", "담당자별 현황은 관리자만 볼 수 있습니다.");
  const { src, isDayOff } = deps;
  const dateKey = kstDateKey(now);
  const companies = await companiesInScope(scope, src);
  const sheets = sheetsOf(await src.days(dateKey), companies);
  const states = await statesOf(src, companies.filter((c) => sheets.byOwner.has(c.owner)));
  const collecting = await readCollecting([...sheets.rows.values()], states, now, deps);

  const rows = [...sheets.byOwner.values()].map((day) => {
    const mine = companies.filter((c) => c.owner === day.owner);
    const listed = [...sheets.rows.values()].filter((r) => r.company.owner === day.owner);
    return {
      owner: day.owner,
      companies: mine.length,
      today: listed.length,
      handledToday: listed.filter((r) => isHandled(r, states.get(r.company.customerKey), collecting, dateKey)).length,
      // 아침 뒤에 맡은 업체가 모두 옮겨 간 담당은 0 으로.
      round: roundOf(place(mine, states, sheets, dateKey, collecting), dateKey, isDayOff) ?? {
        startedOn: day.roundStartedOn,
        endsOn: day.endsOn,
        total: 0,
        done: 0,
        waiting: 0,
        empty: 0,
        late: 0,
        lateDays: 0,
      },
    };
  });
  const unassigned = companies
    .filter((c) => !c.owner)
    .sort((a, b) => compareText(a.companyName, b.companyName) || compareText(a.customerKey, b.customerKey))
    .map(({ customerKey, companyName }) => ({ customerKey, companyName }));
  return { dateKey, rows, unassigned };
}
