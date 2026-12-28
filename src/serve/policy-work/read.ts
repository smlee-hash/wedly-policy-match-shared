/**
 * 「컨설팅 진행 관리」 한 화면이 받는 한 묶음 읽기(NO.1092) — 고객사 · 판정 · 단계는 「오늘 안내」와 같은 읽기를 쓴다.
 * 고객사나 판정을 못 읽으면 통째로 던진다. 빈 목록은 「맡은 고객이 없다」로 읽힌다.
 */
import { supportTypeOf } from "../../engine/support-type";
import { weekdaysOff, type IsDayOff } from "../policy-deadline/business-days";
import { GUIDE_AHEAD_DAYS } from "../policy-deadline/daily-plan";
import { byCustomerKey, companiesInScope, keysOf, loadGuideCompanies, ownKeysOf, phoneOf, type GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource, GuideStageRow } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import type { DeadlineScope } from "../policy-deadline/scope";
import type { DeadlineBucket } from "../policy-deadline/types";
import { isProductKey } from "../policy-journey/codes";
import type { ProductAbout } from "../policy-journey/product";
import { isStaffRetry, isUntouched } from "../policy-journey/rules";
import type { DutyRead, DutyResult } from "./duty";
import { caseFitOf, countNoFits, judgedOf, type JudgedFits, type LoadFits } from "./no-fits";
import { workPlaceOf, workTrailOf, type TrailRow } from "./stage";
import { caseId, type CaseFit, type WorkCase, type WorkCompany, type WorkData, type WorkPolicy } from "./types";

export interface ReviewKey {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
}

export interface WorkSource {
  guide: GuideSource;
  /** 돌아보기를 적은 건. 아직 이 자리가 없는 앱은 넘기지 않는다. */
  reviews?(customerKeys: string[]): Promise<ReviewKey[]>;
  /** 정책자금 · 보증 상품의 이름과 종류(`readProducts`). 넘기지 않은 앱은 진행하던 상품만 단계 줄의 이름으로 남긴다. */
  products?(bucketKeys: string[]): Promise<ReadonlyMap<string, ProductAbout>>;
}

export interface WorkDeps {
  now: Date;
  isDayOff: IsDayOff;
  src: WorkSource;
  /** 할 일 규칙 한 벌. 넘기지 않으면 `duties: null` 이다. */
  duties?(input: {
    companies: readonly GuideCompanyRow[];
    loaded: readonly GuideLoaded[];
    today: string;
    /** 판정을 넘기지 않은 앱이면 빈 표다 — 할 일도 모든 정책을 읽는 중으로 본다. */
    fits: ReadonlyMap<string, JudgedFits>;
  }): Promise<DutyRead>;
  /**
   * 고객마다 정책의 판정 결과(`LoadFits`). 읽기가 실패하면 던진다 — 화면 전체가 「불러오지 못했습니다」가 된다.
   * 넘기지 않으면 판정을 받은 적이 없는 것이라 모든 정책을 읽는 중으로 둔다 — 등급으로 「신청할 수 있음」을 짐작하지 않는다.
   */
  fits?: LoadFits;
}

/**
 * 건을 만들 때 보는 단계 줄. 앱의 `guide.stages` 가 `GuideStageRow` 의 칸을 모두 골라 줘야 한다 —
 * 끝난 건의 결과, 안내한 때, 도전 번호를 여기서 읽는다.
 */
export type WorkStageRow = GuideStageRow;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 신청 마감이 빠른 것부터, 마감이 없는 것은 뒤, 같으면 묶음 열쇠 순. */
const byApplyEnd = (a: WorkPolicy, b: WorkPolicy): number =>
  Number(a.applyEnd === null) - Number(b.applyEnd === null) ||
  compareText(a.applyEnd ?? "", b.applyEnd ?? "") ||
  compareText(a.bucketKey, b.bucketKey);

/** 접수 중인 공고나 지금 쓰는 상품. */
type Listed = Pick<DeadlineBucket, "title" | "agency" | "category" | "applyEnd"> & Partial<DeadlineBucket>;

/** 접수 중인 목록에 없는 정책은 단계 줄에 적힌 이름만 남긴다. */
function policyOf(bucketKey: string, bucket: Listed | undefined, savedTitle: string): WorkPolicy {
  if (!bucket) {
    return {
      bucketKey,
      title: savedTitle,
      agency: null,
      category: "",
      supportType: null,
      applyEnd: null,
      summary: null,
      amountText: null,
      url: null,
      gone: true,
    };
  }
  return {
    bucketKey,
    title: bucket.title,
    agency: bucket.agency || null,
    category: bucket.category,
    supportType: supportTypeOf(bucket.category, bucket.supportType),
    applyEnd: bucket.applyEnd === null ? null : kstDateKey(bucket.applyEnd),
    summary: bucket.summary || null,
    amountText: bucket.amountText || null,
    url: bucket.url || null,
    gone: false,
  };
}

function caseOf(
  known: Pick<WorkCase, "customerKey" | "bucketKey" | "fit" | "elsewhere" | "stuck">,
  row: WorkStageRow | null,
  reviewed: boolean,
): WorkCase {
  const state: TrailRow | null = row === null || isUntouched(row) ? null : {
    stage: row.stage,
    decision: row.decision,
    result: row.result ?? null,
    guidedAt: row.guidedAt ?? null,
    decidedAt: row.decidedAt,
    retriedAt: row.retriedAt,
    appliedAt: row.appliedAt ?? null,
    firstSeenAt: row.firstSeenAt,
    closedAt: row.closedAt,
    reviewed,
  };
  return {
    ...workPlaceOf(state),
    ...workTrailOf(state),
    ...known,
    id: caseId(known.customerKey, known.bucketKey),
    journeyId: row?.id ?? null,
    attempt: row?.attempt ?? 1,
    retry: row && isStaffRetry(row) ? { why: row.decisionReason, by: row.decidedBy } : null,
    followUpOn: row?.followUpAt ? kstDateKey(row.followUpAt) : null,
    version: row?.version ?? 0,
  };
}

/** 판정표와 단계 줄에 나온 상품 가운데 지금 쓰는 것. */
async function readOffered(
  src: WorkSource,
  loaded: readonly GuideLoaded[],
  judged: readonly (JudgedFits | undefined)[],
): Promise<ReadonlyMap<string, ProductAbout>> {
  const keys = new Set<string>();
  const add = (key: string) => {
    if (isProductKey(key)) keys.add(key);
  };
  for (const fits of judged) for (const key of fits?.keys() ?? []) add(key);
  for (const { stages } of loaded) for (const key of stages.keys()) add(key);
  const found = keys.size > 0 ? await src.products?.([...keys]) : undefined;
  return new Map([...(found ?? [])].filter(([, product]) => !product.retired));
}

/**
 * 화면의 마지막 연락 날. 전화하고 적은 날과 할 일 규칙이 본 날(통화 원문 · 상담 신호) 가운데 늦은 쪽이다.
 * 두 날이 어긋나면 「30일 끊김」과 고객 머리가 할 일과 다른 말을 한다.
 */
function lastContactOf(calledOn: string | null, seenOn: string | undefined): Pick<WorkCompany, "lastContactOn" | "lastContactCalled"> {
  const later = seenOn !== undefined && (calledOn === null || seenOn > calledOn);
  return { lastContactOn: later ? seenOn : calledOn, lastContactCalled: !later && calledOn !== null };
}

export async function readWork(scope: DeadlineScope, deps: WorkDeps): Promise<WorkData> {
  const { now, src } = deps;
  const today = kstDateKey(now);
  const companies = await companiesInScope(scope, src.guide);
  const customerKeys = [...new Set(companies.flatMap(keysOf))];
  const [loaded, reviews, fits] = await Promise.all([
    loadGuideCompanies(companies, src.guide),
    src.reviews?.(customerKeys) ?? [],
    deps.fits?.([...new Set(companies.flatMap(ownKeysOf))]),
  ]);

  const judgedFits = companies.map((company) => judgedOf(company, fits));
  const offered = await readOffered(src, loaded, judgedFits);

  let duties: DutyResult | null = null;
  let lastContacts: DutyRead["lastContacts"] = {};
  try {
    const read = await deps.duties?.({ companies, loaded, today, fits: fits ?? new Map() });
    if (read) ({ lastContacts, ...duties } = read);
  } catch (error) {
    console.error("[policy-work] 할 일 읽기 실패", error instanceof Error ? error.name : "unknown");
  }
  // 어느 고객의 통화인지 모르는 줄(`customerKey` 빈 글자)은 어느 고객사에도 걸리지 않는다.
  const dutiesOf = byCustomerKey(duties?.duties ?? []);

  const reviewsOf = byCustomerKey(reviews);
  const policies = new Map<string, WorkPolicy>();
  const reading = new Map<string, WorkPolicy>();
  const cases: WorkCase[] = [];
  const untouched: { customerKey: string; ready: string[]; materials: string[] }[] = [];
  const checking = new Set(duties?.checking.map((row) => row.customerKey));

  loaded.forEach((entry, i) => {
    const company = companies[i];
    const { customerKey } = company;
    if (!judgedFits[i]) checking.add(customerKey);
    const reviewed = new Set(
      keysOf(company)
        .flatMap((key) => reviewsOf.get(key) ?? [])
        .filter((r) => isOwnRow(r, company))
        .map((r) => `${r.attempt} ${r.bucketKey}`),
    );
    const usePolicy = (bucketKey: string, savedTitle = "") => {
      if (!policies.has(bucketKey)) policies.set(bucketKey, policyOf(bucketKey, entry.buckets.get(bucketKey) ?? offered.get(bucketKey), savedTitle));
    };
    const addCase = (bucketKey: string, row: WorkStageRow | null, elsewhere: boolean, title = row?.title) => {
      usePolicy(bucketKey, title);
      const done = row !== null && reviewed.has(`${row.attempt ?? 1} ${bucketKey}`);
      const stuck = owed.some((duty) => duty.bucketKey === bucketKey && (duty.reason === "stuck" || duty.blocked !== undefined));
      const fit = fitOf(bucketKey);
      const made = caseOf({ customerKey, bucketKey, fit, elsewhere, stuck }, row, done);
      const { gone, applyEnd } = policies.get(bucketKey)!;
      // 이미 안내했거나 접수가 끝났거나 이 고객의 목록에서 빠진 정책은 확인이 끝나도 새로 안내할 것이 되지 않는다.
      const listed = !row?.goneAt || matches.some((match) => match.bucketKey === bucketKey);
      if (fit === "reading" && made.stage <= 2 && listed && !gone && (applyEnd === null || applyEnd >= today)) checking.add(customerKey);
      cases.push(made);
    };
    const waiting = { customerKey, ready: [] as string[], materials: [] as string[] };
    const owed = dutiesOf.get(customerKey) ?? [];
    const dutyBuckets = new Set(owed.map((duty) => duty.bucketKey));
    const judged = new Set<string>();
    const fitOf = (bucketKey: string): CaseFit => caseFitOf(judgedFits[i], bucketKey);
    // 상품은 접수 중인 공고 목록에 없다. 확인이 끝나 이 고객에게 맞는 것만 더하고, 확인하는 중인 상품은 건수에도 넣지 않는다.
    const products = [...(judgedFits[i] ?? [])]
      .filter(([bucketKey, fit]) => fit !== "reading" && offered.has(bucketKey))
      .map(([bucketKey]) => ({ bucketKey, dismissed: false, inProgress: false }));
    const matches = entry.company.matches.map(({ bucket, dismissed, inProgress }) => ({ bucketKey: bucket.bucketKey, dismissed, inProgress }));

    for (const match of [...matches, ...products]) {
      const { bucketKey } = match;
      const row: WorkStageRow | null = entry.stages.get(bucketKey) ?? null;
      judged.add(bucketKey);
      const touched = row !== null && !isUntouched(row);
      if (!touched && match.dismissed) continue;
      const fit = fitOf(bucketKey);
      const going = touched || match.inProgress || dutyBuckets.has(bucketKey);
      // 읽는 중이거나 안 맞는 정책은 진행하던 건만 남긴다. 다른 화면에서 진행하던 건과 할 일이 걸린 건도 진행하던 건이다.
      if (!going && (fit === "not-fit" || fit === "reading")) {
        if (fit === "reading") {
          reading.set(bucketKey, policyOf(bucketKey, entry.buckets.get(bucketKey), ""));
          checking.add(customerKey);
        }
        continue;
      }
      // 손대지 않은 줄도 맞는 정책이면 건으로 낸다. 저장할 때 그 줄의 판 번호가 있어야 한다.
      if (going || row) {
        addCase(bucketKey, row, !touched && match.inProgress);
      } else {
        usePolicy(bucketKey);
        (fit === "can-apply" ? waiting.ready : waiting.materials).push(bucketKey);
      }
    }
    // 지금 판정 목록에 없어도 진행하던 건은 화면에 남긴다.
    for (const [bucketKey, row] of entry.stages) {
      if (judged.has(bucketKey)) continue;
      if (!isUntouched(row) || dutyBuckets.has(bucketKey)) addCase(bucketKey, row, false);
    }
    for (const { bucketKey, policyTitle } of owed) {
      if (bucketKey === null || judged.has(bucketKey) || entry.stages.has(bucketKey)) continue;
      judged.add(bucketKey);
      addCase(bucketKey, null, false, policyTitle ?? "");
    }
    if (waiting.ready.length > 0 || waiting.materials.length > 0) untouched.push(waiting);
  });

  const sorted = [...policies.values()].sort(byApplyEnd);
  const indexOf = new Map(sorted.map((p, at) => [p.bucketKey, at]));
  const indexes = (bucketKeys: string[]) => bucketKeys.map((key) => indexOf.get(key)!).sort((a, b) => a - b);

  return {
    readAt: now.toISOString(),
    today,
    daysOff: weekdaysOff(today, GUIDE_AHEAD_DAYS, deps.isDayOff),
    policies: sorted,
    companies: companies.map((company, i) => {
      const { state, version } = loaded[i].stateRow;
      return {
        customerKey: company.customerKey,
        aliases: company.aliases.filter((key) => key !== company.customerKey),
        companyName: company.companyName,
        owner: company.owner,
        region: company.region || null,
        industry: company.industry || null,
        employees: company.employees ?? null,
        phone: phoneOf(company),
        ...lastContactOf(state.lastContact, lastContacts?.[company.customerKey]),
        nextContactOn: state.nextContact,
        checking: checking.has(company.customerKey),
        version,
      };
    }),
    cases,
    waiting: Object.fromEntries(
      untouched.map(({ customerKey, ready, materials }) => [customerKey, { ready: indexes(ready), materials: indexes(materials) }]),
    ),
    duties,
    reading: [...reading.values()].sort(byApplyEnd).map(({ bucketKey, title }) => ({ bucketKey, title })),
    noFits: countNoFits(companies, loaded, fits, new Set(policies.keys())),
    failed: duties?.failed ?? [],
  };
}
