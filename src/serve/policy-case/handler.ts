/**
 * 「정책별 노하우」 통로(NO.1092) — ERP 와 컨설턴트 앱이 같이 쓴다. 앱은 로그인 확인과 고객 확인만 넘긴다.
 *
 * 답은 칸을 하나씩 적어 만든다. 숫자를 못 보는 사람에게는 서버가 숫자를 빼고, 관리자가 아니면 제안 칸 자체를 넣지 않는다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import type { KnowhowForPolicy, KnowhowForWork, KnowhowHead, ShownWarning } from "./answer";
import { readBands } from "./bands";
import { CASE_POPULATION_KEY, CASE_SYNC_KEY, populationRows, readPopulation, readSyncedAt } from "./cache";
import { loadWorkContext, toCaseRow, type KnowhowCaseRecord, type KnowhowDb, type KnowhowTipRecord } from "./db";
import type { FailureLabelOf } from "./fit-check";
import { companyCounter, maskBands } from "./mask";
import { caseForPolicy, caseForWork, type CaseReadInput } from "./read";
import { CUSTOMER_KEY, errorName, fail, fitProposalsOf, noCustomer, ok, runKnowhowAction, type KnowhowReply } from "./save";
import { hasSeedCards } from "./seed";
import { isShowable } from "./similar";
import {
  caseProposalDue,
  hasTipProposal,
  proposalText,
  shownTipRows,
  tipProposal,
  tipView,
  type CaseProposal,
  type TipProposal,
} from "./tips";
import type { CaseForPolicy, CaseRow, FailureGroupOf, WarningView } from "./types";

export type { KnowhowForPolicy, KnowhowForWork, KnowhowHead, ShownBlocker, ShownWarning } from "./answer";
export type { KnowhowAudit, KnowhowReply } from "./save";
export type { KnowhowDb } from "./db";

export interface KnowhowViewer {
  /** "erp:<사용자 번호>" | "illua:<사용자 번호>" */
  key: string;
  name: string;
  app: "erp" | "illua";
  /** 새 제안을 보고 반영·버림·되돌리기를 할 수 있는 사람 */
  isManager: boolean;
  /** 숫자를 볼 수 있는 사람. 컨설턴트 앱은 false */
  showCounts: boolean;
}

export interface KnowhowCustomer {
  customerKey: string;
  ownerName: string;
  companyName: string;
  /** 지금 열쇠 + 별칭 */
  keys: string[];
}

export interface KnowhowDeps {
  db: KnowhowDb;
  now: () => Date;
  failureGroupOf: FailureGroupOf;
  /** 탈락 이유의 자세한 이름. 없는 앱(컨설턴트 앱)에는 판정 점검 제안이 없다 */
  failureLabelOf?: FailureLabelOf;
  /** 이 사람이 열 수 있는 고객이면 고객, 아니면 null(없는 고객도 null) */
  customerOf: (customerKey: string) => Promise<KnowhowCustomer | null>;
  /** 그 고객들의 상호·대표자·담당자 이름. 글 저장 전 가림 검사에만 쓴다 */
  namesOf: (customerKeys: string[]) => Promise<string[]>;
  /** 전화번호 열쇠(p:) 줄이 이 고객 것인가(상호 대조). b: 는 부르지 않는다 */
  ownsRow: (row: { customerKey: string; ownerName: string }, customer: KnowhowCustomer) => boolean;
}

const BUCKET_MAX = 300;
const PAGE_DEFAULT = 20;
const PAGE_MAX = 50;

async function readInput(deps: KnowhowDeps, rows: CaseRow[], seeded: boolean): Promise<CaseReadInput> {
  const [population, synced] = await Promise.all([
    deps.db.jsonCache.findUnique({ where: { key: CASE_POPULATION_KEY } }),
    deps.db.jsonCache.findUnique({ where: { key: CASE_SYNC_KEY } }),
  ]);
  return {
    rows,
    // 적어 둔 것이 없으면 곳 수가 0 이라 범주가 모두 가려진다.
    population: populationRows(readPopulation(population?.value)),
    failureGroupOf: deps.failureGroupOf,
    hasSeedCards: seeded,
    updatedAt: readSyncedAt(synced?.value),
  };
}

/* ───────── 건 기준 ───────── */

function warningsWithoutCounts(views: WarningView[]): ShownWarning[] {
  return views.map(({ kind, label, solution, caseId }) => ({ kind, label, solution, caseId }));
}

async function workView(
  deps: KnowhowDeps,
  viewer: KnowhowViewer,
  customer: KnowhowCustomer,
  bucketKey: string,
): Promise<KnowhowForWork> {
  const cases = deps.db.consultingPolicyCase;
  const own = await cases.findMany({ where: { bucketKey } });
  const ctx = await loadWorkContext(deps, customer, bucketKey, own.map(toCaseRow));
  const near =
    ctx.category && ctx.agency ? await cases.findMany({ where: { category: ctx.category, agency: ctx.agency } }) : [];
  const rows = [...own, ...near.filter((row) => row.bucketKey !== bucketKey)].map(toCaseRow);
  const view = caseForWork(await readInput(deps, rows, await hasSeedCards(deps.db, ctx.category)), ctx);
  if (viewer.showCounts) return view;
  return {
    ...view,
    counts: null,
    warnings: warningsWithoutCounts(view.warnings),
    warningsByStage: {
      found: warningsWithoutCounts(view.warningsByStage.found),
      guided: warningsWithoutCounts(view.warningsByStage.guided),
      decided: warningsWithoutCounts(view.warningsByStage.decided),
      applied: warningsWithoutCounts(view.warningsByStage.applied),
      closed: warningsWithoutCounts(view.warningsByStage.closed),
    },
  };
}

/* ───────── 정책 기준 ───────── */

function withoutCounts(view: CaseForPolicy): Omit<KnowhowForPolicy, "tips" | "head" | "proposals"> {
  return {
    ...view,
    counts: null,
    blockers: view.blockers?.map(({ kind, label, stages, solutions }) => ({ kind, label, stages, solutions })) ?? null,
    rejectKinds: [],
    rejectUnknown: 0,
    retryWins: 0,
  };
}

/** 머리 — 마지막으로 확인한 사람과 날짜는 보이는 요령 · 사례 가운데 늦은 것. */
function headOf(view: CaseForPolicy, tips: KnowhowTipRecord[], rows: CaseRow[], showCounts: boolean): KnowhowHead {
  let last: { name: string; at: Date } | null = null;
  for (const { confirmedAt, confirmedByName } of [...tips, ...rows.filter(isShowable)]) {
    if (confirmedAt && (!last || confirmedAt > last.at)) last = { name: confirmedByName, at: confirmedAt };
  }
  return {
    cases: showCounts ? (view.counts?.closed ?? null) : null,
    updatedAt: view.updatedAt,
    checkedAt: last ? kstDateKey(last.at) : null,
    checkedByName: last?.name ?? null,
  };
}

/** 관리자가 볼 새 제안 — 요령 먼저, 오래 기다린 것부터. */
async function proposalsOf(
  deps: KnowhowDeps,
  viewer: KnowhowViewer,
  bucketKey: string,
  records: KnowhowCaseRecord[],
  tips: KnowhowTipRecord[],
  population: CaseReadInput["population"],
): Promise<(TipProposal | CaseProposal)[]> {
  const since = (tip: KnowhowTipRecord) => (tip.proposedAt ?? tip.createdAt).getTime();
  const tipProposals = tips
    .filter(hasTipProposal)
    .sort((a, b) => since(a) - since(b) || a.id.localeCompare(b.id))
    .map((tip) => tipProposal(tip, viewer.showCounts));

  const now = deps.now();
  const due = records
    .filter((record) => caseProposalDue(record, now))
    .sort((a, b) => (a.closedAt?.getTime() ?? 0) - (b.closedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
  if (due.length === 0) return tipProposals;

  const reviews = await deps.db.consultingPolicyReview.findMany({
    where: { bucketKey, customerKey: { in: [...new Set(due.map((record) => record.customerKey))] } },
  });
  const countOf = companyCounter(population);
  const caseProposals = due.flatMap((record): CaseProposal[] => {
    const { result } = toCaseRow(record);
    if (!result) return [];
    const review = reviews.find(
      (one) =>
        one.customerKey === record.customerKey &&
        one.attempt === record.attempt &&
        (!record.customerKey.startsWith("p:") || one.ownerName === record.ownerName),
    );
    const { blocker, solution } = proposalText(record);
    return [
      {
        id: record.id,
        kind: "case",
        result,
        bands: maskBands(readBands(record.bands), countOf),
        raw: { blocker: review?.blockerNote ?? "", solution: review?.solvedNote ?? "" },
        blocker,
        solution,
        isShared: record.shareStatus === "shared",
        version: record.version,
      },
    ];
  });
  return [...tipProposals, ...caseProposals];
}

/** 같은 분야·기관의 다른 정책 줄. 분야나 기관을 모르면 찾지 않는다. */
async function nearRows(deps: KnowhowDeps, bucketKey: string, own: CaseRow[]): Promise<CaseRow[]> {
  const bucket = (await deps.db.policyDeadlineBucket.findUnique({ where: { bucketKey } })) ?? own[0];
  if (!bucket?.category || !bucket.agency) return [];
  const { category, agency } = bucket;
  const records = await deps.db.consultingPolicyCase.findMany({ where: { category, agency } });
  return records.filter((record) => record.bucketKey !== bucketKey).map(toCaseRow);
}

async function policyView(
  deps: KnowhowDeps,
  viewer: KnowhowViewer,
  bucketKey: string,
  page: { offset: number; limit: number },
): Promise<KnowhowForPolicy> {
  const [records, tips] = await Promise.all([
    deps.db.consultingPolicyCase.findMany({ where: { bucketKey } }),
    deps.db.consultingPolicyTip.findMany({ where: { bucketKey, retiredAt: null } }),
  ]);
  const rows = records.map(toCaseRow);
  const near = rows.some(isShowable) ? [] : await nearRows(deps, bucketKey, rows);
  const input = await readInput(deps, [...rows, ...near], false);
  const view = caseForPolicy(input, bucketKey, page);
  const shown = shownTipRows(tips);
  const data = {
    ...(viewer.showCounts ? view : withoutCounts(view)),
    tips: shown.map((tip) => tipView(tip, viewer.key)),
    head: headOf(view, shown, rows, viewer.showCounts),
  };
  if (!viewer.isManager) return data;
  const proposals = await proposalsOf(deps, viewer, bucketKey, records, tips, input.population);
  return { ...data, proposals: [...proposals, ...(await fitProposalsOf(deps, viewer, bucketKey, rows))] };
}

/* ───────── 통로 ───────── */

function wholeNumber(value: string | null, fallback: number): number | null {
  if (value === null) return fallback;
  return /^\d{1,6}$/.test(value) ? Number(value) : null;
}

export async function handleKnowhowGet(
  params: URLSearchParams,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  const customerKey = params.get("customer");
  const bucketKey = params.get("bucket") ?? "";
  const offset = wholeNumber(params.get("offset"), 0);
  const limit = wholeNumber(params.get("limit"), PAGE_DEFAULT);
  if (
    !bucketKey ||
    bucketKey.length > BUCKET_MAX ||
    (customerKey !== null && !CUSTOMER_KEY.test(customerKey)) ||
    offset === null ||
    limit === null ||
    limit < 1 ||
    limit > PAGE_MAX
  ) {
    return fail(400, "VALIDATION", "요청 값이 올바르지 않습니다. 새로 고친 뒤 다시 열어 주세요.");
  }
  try {
    if (customerKey === null) return ok(await policyView(deps, viewer, bucketKey, { offset, limit }));
    // 고객 확인이 가장 먼저다. 그 전에는 어떤 표도 읽지 않는다.
    const customer = await deps.customerOf(customerKey);
    if (!customer) return noCustomer();
    return ok(await workView(deps, viewer, customer, bucketKey));
  } catch (error) {
    console.error("[정책 노하우] 읽기 실패", errorName(error));
    return fail(500, "INTERNAL", "노하우를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.");
  }
}

export async function handleKnowhowPost(
  body: unknown,
  viewer: KnowhowViewer,
  deps: KnowhowDeps,
): Promise<KnowhowReply> {
  try {
    return await runKnowhowAction(body, viewer, deps);
  } catch (error) {
    console.error("[정책 노하우] 저장 실패", errorName(error));
    return fail(500, "INTERNAL", "저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.");
  }
}
