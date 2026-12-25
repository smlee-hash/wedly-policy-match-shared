/**
 * 「컨설팅 진행 관리」 한 화면이 받는 한 묶음 읽기(NO.1092) — 고객사 · 판정 · 단계는 「오늘 안내」와 같은 읽기를 쓴다.
 * 고객사나 판정을 못 읽으면 통째로 던진다. 빈 목록은 「맡은 고객이 없다」로 읽힌다.
 */
import { supportTypeOf } from "../../engine/support-type";
import { weekdaysOff, type IsDayOff } from "../policy-deadline/business-days";
import { GUIDE_AHEAD_DAYS } from "../policy-deadline/daily-plan";
import type { GuideMatch } from "../policy-deadline/guide-day";
import { byCustomerKey, companiesInScope, keysOf, loadGuideCompanies, phoneOf, type GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideCompanyRow, GuideSource, GuideStageRow } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import type { DeadlineScope } from "../policy-deadline/scope";
import type { DeadlineBucket } from "../policy-deadline/types";
import type { DutyResult } from "./duty";
import { workPlaceOf, workTrailOf, type TrailRow } from "./stage";
import { caseId, type WorkCase, type WorkData, type WorkFit, type WorkPolicy } from "./types";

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
}

export interface WorkDeps {
  now: Date;
  isDayOff: IsDayOff;
  src: WorkSource;
  /** 할 일 규칙 한 벌. 넘기지 않으면 `duties: null` 이다. */
  duties?(input: { companies: readonly GuideCompanyRow[]; loaded: readonly GuideLoaded[]; today: string }): Promise<DutyResult>;
  /**
   * 고객 열쇠 → 정책 묶음 열쇠 → 판정 결과. 답에 고객이 없으면 그 고객의 정책은 모두 읽는 중이고, 고객은 있는데 정책이 없으면 안 맞음이다.
   * 읽기가 실패하면 던진다 — 화면 전체가 「불러오지 못했습니다」가 된다. 넘기지 않으면 지금 등급으로 정한다.
   */
  fits?(customerKeys: readonly string[]): Promise<ReadonlyMap<string, ReadonlyMap<string, WorkFit | "reading">>>;
}

/**
 * 건을 만들 때 보는 단계 줄. 앱의 `guide.stages` 가 `GuideStageRow` 의 칸을 모두 골라 줘야 한다 —
 * 끝난 건의 결과, 안내한 때, 도전 번호를 여기서 읽는다.
 */
export type WorkStageRow = GuideStageRow;

const fitByTier = (match: GuideMatch): WorkFit | "reading" =>
  match.unstructured ? "reading" : match.tier === "high" ? "can-apply" : "need-materials";

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 신청 마감이 빠른 것부터, 마감이 없는 것은 뒤, 같으면 묶음 열쇠 순. */
const byApplyEnd = (a: WorkPolicy, b: WorkPolicy): number =>
  Number(a.applyEnd === null) - Number(b.applyEnd === null) ||
  compareText(a.applyEnd ?? "", b.applyEnd ?? "") ||
  compareText(a.bucketKey, b.bucketKey);

/** 접수 중인 목록에 없는 정책은 단계 줄에 적힌 이름만 남긴다. */
function policyOf(bucketKey: string, bucket: DeadlineBucket | undefined, savedTitle: string): WorkPolicy {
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
  { customerKey, bucketKey, fit, elsewhere }: Pick<WorkCase, "customerKey" | "bucketKey" | "fit" | "elsewhere">,
  row: WorkStageRow | null,
  reviewed: boolean,
): WorkCase {
  const state: TrailRow | null = row && {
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
    id: caseId(customerKey, bucketKey),
    customerKey,
    bucketKey,
    journeyId: row?.id ?? null,
    attempt: row?.attempt ?? 1,
    fit,
    elsewhere,
    followUpOn: row?.followUpAt ? kstDateKey(row.followUpAt) : null,
    version: row?.version ?? 0,
  };
}

export async function readWork(scope: DeadlineScope, deps: WorkDeps): Promise<WorkData> {
  const { now, src } = deps;
  const today = kstDateKey(now);
  const companies = await companiesInScope(scope, src.guide);
  const customerKeys = [...new Set(companies.flatMap(keysOf))];
  const [loaded, reviews, fits] = await Promise.all([
    loadGuideCompanies(companies, src.guide),
    src.reviews?.(customerKeys) ?? [],
    deps.fits?.(customerKeys),
  ]);

  let duties: DutyResult | null = null;
  try {
    duties = (await deps.duties?.({ companies, loaded, today })) ?? null;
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

  loaded.forEach((entry, i) => {
    const company = companies[i];
    const { customerKey } = company;
    const reviewed = new Set(
      keysOf(company)
        .flatMap((key) => reviewsOf.get(key) ?? [])
        .filter((r) => isOwnRow(r, company))
        .map((r) => `${r.attempt} ${r.bucketKey}`),
    );
    const usePolicy = (bucketKey: string, savedTitle = "") => {
      if (!policies.has(bucketKey)) policies.set(bucketKey, policyOf(bucketKey, entry.buckets.get(bucketKey), savedTitle));
    };
    const addCase = (bucketKey: string, row: WorkStageRow | null, fit: WorkFit, elsewhere: boolean, title = row?.title) => {
      usePolicy(bucketKey, title);
      const done = row !== null && reviewed.has(`${row.attempt ?? 1} ${bucketKey}`);
      cases.push(caseOf({ customerKey, bucketKey, fit, elsewhere }, row, done));
    };
    const waiting = { customerKey, ready: [] as string[], materials: [] as string[] };
    const owed = dutiesOf.get(customerKey) ?? [];
    const dutyBuckets = new Set(owed.map((duty) => duty.bucketKey));
    const judged = new Set<string>();
    const judgedFits = fits && keysOf(company).map((key) => fits.get(key)).find((found) => found !== undefined);
    const fitOf = (match: GuideMatch): WorkFit | "reading" | null => {
      if (!fits) return fitByTier(match);
      return judgedFits ? (judgedFits.get(match.bucket.bucketKey) ?? null) : "reading";
    };

    for (const match of entry.company.matches) {
      const { bucketKey } = match.bucket;
      const row: WorkStageRow | null = entry.stages.get(bucketKey) ?? null;
      judged.add(bucketKey);
      if (!row && match.dismissed) continue;
      const fit = fitOf(match);
      // 읽는 중이거나 안 맞는 정책은 진행하던 건만 남긴다.
      if (!row && (fit === null || fit === "reading")) {
        if (fit === "reading") reading.set(bucketKey, policyOf(bucketKey, entry.buckets.get(bucketKey), ""));
        continue;
      }
      const caseFit: WorkFit = fit === "can-apply" ? "can-apply" : "need-materials";
      if (row || match.inProgress || dutyBuckets.has(bucketKey)) {
        addCase(bucketKey, row, caseFit, !row && match.inProgress);
      } else {
        usePolicy(bucketKey);
        (caseFit === "can-apply" ? waiting.ready : waiting.materials).push(bucketKey);
      }
    }
    // 지금 판정 목록에 없어도 진행하던 건은 화면에 남긴다.
    for (const [bucketKey, row] of entry.stages) {
      if (!judged.has(bucketKey)) addCase(bucketKey, row, "need-materials", false);
    }
    for (const { bucketKey, policyTitle } of owed) {
      if (bucketKey === null || judged.has(bucketKey) || entry.stages.has(bucketKey)) continue;
      judged.add(bucketKey);
      addCase(bucketKey, null, "need-materials", false, policyTitle ?? "");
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
        companyName: company.companyName,
        owner: company.owner,
        region: company.region || null,
        industry: company.industry || null,
        phone: phoneOf(company),
        lastContactOn: state.lastContact,
        nextContactOn: state.nextContact,
        version,
      };
    }),
    cases,
    waiting: Object.fromEntries(
      untouched.map(({ customerKey, ready, materials }) => [customerKey, { ready: indexes(ready), materials: indexes(materials) }]),
    ),
    duties,
    reading: [...reading.values()].sort(byApplyEnd).map(({ bucketKey, title }) => ({ bucketKey, title })),
    failed: duties?.failed ?? [],
  };
}
