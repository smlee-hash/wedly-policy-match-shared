/**
 * 고객사 한 곳의 정책 줄 읽기(NO.1092). 통로가 담당 확인을 마친 뒤 부른다.
 *
 * 정책이 몇 건이든 질의 수가 같아야 한다 — 줄마다 읽지 않고 한 번에 읽어 나눈다.
 * 확인 띠의 물음은 저장하지 않고 읽을 때마다 셈한다. 저장하는 것은 「아니요」뿐이다.
 */
import { createHash } from "node:crypto";
import type { OutcomeFile } from "../../customer-outcome/types";
import { toOutcomeDto, type OutcomeStoredRow } from "../customer-outcome/store";
import { keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { readContactLines, type ContactLineDb } from "../policy-duty/contact-lines";
import type { JourneyCaseRow, JourneyCustomer, ReviewRow } from "./action-types";
import { isDismissed } from "./dismissed-keys";
import { doneOn, movesOf, type LoggedEvent } from "./event-log";
import { pickProof, proofFile, proofOf, type ProofFunding } from "./proof";
import { isStaffRetry, openPlaceOf, placeOf, type JourneyDecision, type JourneyResult, type JourneyStage } from "./rules";

type ViewEvent = LoggedEvent & { memo: string };
type OfCustomer = { customerKey: { in: string[] } };

export interface JourneyViewDb extends ContactLineDb {
  consultingPolicyJourney: { findMany(args: { where: OfCustomer }): PromiseLike<JourneyCaseRow[]> };
  consultingPolicyJourneyEvent: {
    findMany(args: { where: OfCustomer & { bucketKey: { in: string[] }; journeyId: { in: string[] } } }): PromiseLike<ViewEvent[]>;
  };
  consultingPolicyReview: { findMany(args: { where: OfCustomer }): PromiseLike<ReviewRow[]> };
  customerOutcome: {
    findMany(args: { where: OfCustomer & { deletedAt: null }; orderBy: { createdAt: "asc" } }): PromiseLike<OutcomeStoredRow[]>;
  };
  consultingFunding: {
    findMany(args: { where: { outcomeId: { in: string[] } }; select: { id: true; outcomeId: true; receiptNo: true } }): PromiseLike<ProofFunding[]>;
  };
  upload: {
    findMany(args: { where: { id: { in: string[] } }; select: { id: true; createdAt: true } }): PromiseLike<{ id: string; createdAt: Date }[]>;
  };
  policyDeadlineBucket: {
    findMany(args: { where: { bucketKey: { in: string[] } }; select: { bucketKey: true; url: true } }): PromiseLike<{ bucketKey: string; url: string }[]>;
  };
  policyGuideCompany: { findMany(args: { where: OfCustomer }): PromiseLike<{ customerKey: string; ownerName: string; version: number }[]> };
}

/** 지난 통화 한 줄. `on` 은 한국 날짜(YYYY-MM-DD)다. */
export interface CallLine {
  on: string;
  result: string;
  line: string;
}

export interface JourneyViewRequest {
  customer: JourneyCustomer;
  now: Date;
  /** 덧붙인 글을 볼 수 있는 사람인가(그 고객사의 담당자 · 관리자). */
  seesMemo: boolean;
  /** 성과를 저장할 수 있는 사람에게만 확인 띠를 띄운다 — 답하면 성과 줄이 바뀐다. */
  savesOutcome: boolean;
  /** 마지막 통화(새 것부터). 통화 표는 앱마다 달라 앱이 읽어 넘긴다. 할 일에서 적은 연락은 여기서 더한다. */
  calls: readonly CallLine[];
}

export interface OutcomeView {
  id: string;
  stage: string;
  appliedAt: string | null;
  selectedAt: string | null;
  guaranteedAt: string | null;
  receivedAt: string | null;
  failedAt: string | null;
  fileCount: number;
  needsReview: boolean;
  /** 신청 근거인 파일 이름이나 접수 번호. */
  proof: string | null;
  needsProof: boolean;
}

/** 확인 띠의 물음. `key` 는 「아니요」를 누를 때 그대로 보낸다. */
export type Suggestion =
  | { kind: "link"; key: string; outcomeId: string; appliedAt: string | null; stage: string; byName: string; app: string; source: string }
  | { kind: "evidence"; key: string; fileName: string; uploadedOn: string };

export interface JourneyViewRow {
  bucketKey: string;
  title: string;
  agency: string;
  url: string;
  applyEnd: string | null;
  stage: JourneyStage;
  overdue: boolean;
  urgent: boolean;
  duty: boolean;
  dueAt: Date | null;
  followUpAt: Date | null;
  guidedAt: Date | null;
  guidedKind: string | null;
  guidedQuote: string;
  guidedAtSec: number | null;
  guidedSide: string;
  guidedBy: string;
  decision: JourneyDecision | null;
  decisionReason: string;
  decidedAt: Date | null;
  decidedBy: string;
  retry: boolean;
  appliedAt: Date | null;
  appliedRef: string;
  result: JourneyResult | null;
  closedAt: Date | null;
  closedNote: string;
  version: number;
  outcome: OutcomeView | null;
  review: { has: true; version: number } | null;
  suggestion: Suggestion | null;
  /** 지금 막혀 있으면 막힌 날과 까닭. 덧붙인 글은 볼 수 있는 사람에게만 싣는다. */
  stuck: { on: string; why: string; memo?: string } | null;
  /** 마지막 이동이 「전화를 안 받음」이면 그 날. */
  missedOn: string | null;
  /** 오늘 이 건의 일을 마쳤나. */
  doneToday: boolean;
}

/** 아직 어느 정책에도 잇지 않은 신청 기록. */
export interface UnlinkedOutcome {
  id: string;
  policyName: string;
  appliedAt: string | null;
  stage: string;
  byName: string;
  app: string;
  source: string;
  hasProof: boolean;
}

export interface JourneyView {
  counts: { fit: number; duty: number; overdue: number };
  rows: JourneyViewRow[];
  unlinked: UnlinkedOutcome[];
  companyVersion: number;
  lastCalls: CallLine[];
}

const UNLINKED_LIMIT = 20;
const CALL_LIMIT = 4;

export async function readJourneys(db: JourneyViewDb, request: JourneyViewRequest): Promise<JourneyView> {
  const { customer, now, savesOutcome } = request;
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys } };
  const [journeys, reviews, outcomes, companies] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    db.consultingPolicyReview.findMany({ where }),
    db.customerOutcome.findMany({ where: { ...where, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.policyGuideCompany.findMany({ where }),
  ]);

  // 옛 열쇠로 적힌 줄이 함께 나오면 본 열쇠로 적힌 줄을 쓴다.
  const ownFirst = <Row extends { customerKey: string; ownerName: string }>(rows: readonly Row[]): Row[] =>
    rows.filter((row) => isOwnRow(row, customer)).sort((a, b) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey));
  const saved = [...firstBy(ownFirst(journeys), (row) => row.bucketKey).values()];
  const shown = saved.filter(isShown);
  const reviewOf = firstBy(ownFirst(reviews), (review) => `${review.bucketKey}|${review.attempt}`);
  const own = outcomes.filter((one) =>
    isOwnRow({ customerKey: one.customerKey, ownerName: journeyOwnerName(one.customerKey, one.companyName) }, customer),
  );
  const unlinked = own.filter((one) => !one.bucketKey);

  const fileIds = own.flatMap((one) => (one.bucketKey && one.stage === "applied" ? filesOf(one).map((file) => file.id) : []));
  const [events, buckets, fundings, uploads, contacts] = await Promise.all([
    db.consultingPolicyJourneyEvent.findMany({
      where: { ...where, bucketKey: { in: shown.map((row) => row.bucketKey) }, journeyId: { in: shown.map((row) => row.id) } },
    }),
    db.policyDeadlineBucket.findMany({ where: { bucketKey: { in: shown.map((row) => row.bucketKey) } }, select: { bucketKey: true, url: true } }),
    db.consultingFunding.findMany({
      where: { outcomeId: { in: own.map((one) => one.id) } },
      select: { id: true, outcomeId: true, receiptNo: true },
    }),
    db.upload.findMany({ where: { id: { in: fileIds } }, select: { id: true, createdAt: true } }),
    readContactLines(db, { customer, seesMemo: request.seesMemo }),
  ]);

  const urlOf = new Map(buckets.map((bucket) => [bucket.bucketKey, bucket.url]));
  const uploadedAt = new Map(uploads.map((upload) => [upload.id, upload.createdAt]));
  const fundingOf = (outcomeId: string) => fundings.find((funding) => funding.outcomeId === outcomeId);
  const asked = savesOutcome ? linkQuestions(shown, unlinked) : new Map<string, Suggestion>();
  const today = kstDateKey(now);

  const viewOf = (row: JourneyCaseRow): JourneyViewRow => {
    const review = reviewOf.get(`${row.bucketKey}|${row.attempt}`);
    const linked = own.filter((one) => one.bucketKey === row.bucketKey && one.bucketAttempt === row.attempt);
    const outcome = linked.at(-1);
    const awaiting = savesOutcome && outcome?.stage === "applied" && placeOf({ ...row, reviewed: review !== undefined }) === "applied";
    const moves = movesOf(events.filter((event) => event.journeyId === row.id));
    const last = moves.at(-1);
    const duty = isDuty(row);
    return {
      bucketKey: row.bucketKey,
      title: row.title,
      agency: row.agency,
      url: urlOf.get(row.bucketKey) ?? "",
      applyEnd: row.applyEnd,
      stage: row.stage as JourneyStage,
      overdue: isOverdue(row, now),
      urgent: duty && row.urgentSince !== null,
      duty,
      dueAt: row.dueAt,
      followUpAt: row.followUpAt,
      guidedAt: row.guidedAt,
      guidedKind: row.guidedKind,
      guidedQuote: row.guidedQuote,
      guidedAtSec: row.guidedAtSec,
      guidedSide: row.guidedSide,
      guidedBy: row.guidedBy,
      decision: row.decision as JourneyDecision | null,
      decisionReason: row.decisionReason,
      decidedAt: row.decidedAt,
      decidedBy: row.decidedBy,
      retry: isStaffRetry(row),
      appliedAt: row.appliedAt,
      appliedRef: row.appliedRef,
      result: row.result as JourneyResult | null,
      closedAt: row.closedAt,
      closedNote: row.closedNote,
      version: row.version,
      outcome: outcome ? outcomeView(outcome, proofOf(row.appliedRef, linked, fundings), fundingOf(outcome.id)) : null,
      review: review ? { has: true, version: review.version } : null,
      suggestion: asked.get(row.bucketKey) ?? (awaiting ? evidenceQuestion(row, outcome, uploadedAt) : null),
      stuck: last?.action === "stuck" ? stuckOf(last, request.seesMemo) : null,
      missedOn: last?.action === "missed" ? kstDateKey(last.at) : null,
      doneToday: doneOn(moves, today),
    };
  };

  return {
    counts: {
      fit: saved.filter((row) => row.goneAt === null && row.decision !== "exclude").length,
      duty: saved.filter(isDuty).length,
      overdue: saved.filter((row) => isOverdue(row, now)).length,
    },
    rows: shown.map(viewOf).sort(compareRows),
    unlinked: [...unlinked]
      .reverse()
      .sort((a, b) => (b.appliedAt ?? "").localeCompare(a.appliedAt ?? ""))
      .slice(0, UNLINKED_LIMIT)
      .map((one) => ({
        id: one.id,
        policyName: one.policyName,
        appliedAt: one.appliedAt,
        stage: one.stage,
        byName: one.createdByName,
        app: one.createdApp,
        source: one.source,
        hasProof: pickProof(one, fundingOf(one.id)) !== null,
      })),
    companyVersion: companies.find((row) => row.customerKey === customer.customerKey && isOwnRow(row, customer))?.version ?? 0,
    // 같은 날이면 앞에 넣은 할 일의 연락이 앞에 남는다.
    lastCalls: [...contacts, ...request.calls].sort((a, b) => b.on.localeCompare(a.on)).slice(0, CALL_LIMIT),
  };
}

/** 막힘에 적힌 글은 첫 줄이 고른 까닭, 나머지가 덧붙인 글이다(`steps/contact.ts`). */
export function stuckText(memo: string, seesMemo: boolean): { why: string; memo?: string } {
  const [why, ...rest] = memo.split("\n");
  return { why, ...(seesMemo && { memo: rest.join("\n") }) };
}

const stuckOf = ({ at, memo }: ViewEvent, seesMemo: boolean): NonNullable<JourneyViewRow["stuck"]> => ({ on: kstDateKey(at), ...stuckText(memo, seesMemo) });

/** 열쇠마다 앞선 줄 하나. */
function firstBy<Row>(rows: readonly Row[], keyOf: (row: Row) => string): Map<string, Row> {
  return new Map([...rows].reverse().map((row) => [keyOf(row), row]));
}

/** 맞는 정책 목록에서 빠졌어도 이미 진행한 정책은 계속 보인다. */
const isShown = (row: JourneyCaseRow): boolean =>
  row.goneAt === null || row.appliedAt !== null || row.closedAt !== null || row.decision === "go";

const isDuty = (row: JourneyCaseRow): boolean => row.dutySince !== null && row.goneAt === null && openPlaceOf(row) === "found";

const isOverdue = (row: JourneyCaseRow, now: Date): boolean => isDuty(row) && row.dueAt !== null && row.dueAt < now;

/** 지연 → 급함 → 안내할 정책 → 나머지. 같은 묶음은 기한, 신청 마감이 빠른 순. */
function compareRows(a: JourneyViewRow, b: JourneyViewRow): number {
  const rank = (row: JourneyViewRow) => (row.overdue ? 0 : row.urgent ? 1 : row.duty ? 2 : 3);
  const due = (row: JourneyViewRow) => (row.duty && row.dueAt ? row.dueAt.getTime() : Number.MAX_SAFE_INTEGER);
  return rank(a) - rank(b) || due(a) - due(b) || (a.applyEnd ?? "9999").localeCompare(b.applyEnd ?? "9999") || a.bucketKey.localeCompare(b.bucketKey);
}

const filesOf = (outcome: OutcomeStoredRow): OutcomeFile[] => toOutcomeDto(outcome).files;

function outcomeView(outcome: OutcomeStoredRow, proof: string | null, funding: ProofFunding | undefined): OutcomeView {
  const { id, stage, appliedAt, selectedAt, guaranteedAt, receivedAt, failedAt, needsReview } = outcome;
  return {
    id,
    stage,
    appliedAt,
    selectedAt,
    guaranteedAt,
    receivedAt,
    failedAt,
    fileCount: filesOf(outcome).length,
    needsReview,
    proof,
    needsProof: stage === "applied" && pickProof(outcome, funding) === null,
  };
}

/** 할 일의 잇기 힌트(`policy-duty/read-journeys.ts`)와 같게 빈칸만 빼고 견준다. */
export const squash = (name: string): string => name.replace(/\s/g, "");

/** 이름이 이 고객의 정책 하나와만 같은 신청을, 정책마다 신청일이 빠른 것부터 하나 묻는다. */
function linkQuestions(rows: readonly JourneyCaseRow[], unlinked: readonly OutcomeStoredRow[]): Map<string, Suggestion> {
  const asked = new Map<string, Suggestion>();
  for (const one of [...unlinked].sort((a, b) => (a.appliedAt ?? "9999").localeCompare(b.appliedAt ?? "9999"))) {
    const [row, second] = rows.filter((candidate) => squash(candidate.title) === squash(one.policyName));
    const key = `outcome:${one.id}`;
    if (!row || second || asked.has(row.bucketKey) || isDismissed(row.suggestDismissed, key)) continue;
    const { id: outcomeId, appliedAt, stage, createdByName: byName, createdApp: app, source } = one;
    asked.set(row.bucketKey, { kind: "link", key, outcomeId, appliedAt, stage, byName, app, source });
  }
  return asked;
}

/**
 * 접수증보다 나중에 올린 파일이 있으면 선정 통보서인지 묻는다. 접수증 파일이 없으면 성과 줄을 만든 때보다 나중이다.
 * 물음의 열쇠는 파일 묶음이라, 파일이 새로 붙으면 닫았던 물음도 다시 묻는다.
 */
function evidenceQuestion(row: JourneyCaseRow, outcome: OutcomeStoredRow, uploadedAt: ReadonlyMap<string, Date>): Suggestion | null {
  const files = filesOf(outcome);
  const receipt = proofFile(row.appliedRef, files);
  const since = (receipt && uploadedAt.get(receipt.id)) ?? outcome.createdAt;
  const [latest] = files
    .flatMap(({ id, name }) => {
      const at = uploadedAt.get(id);
      return at && at > since ? [{ name, at }] : [];
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  if (!latest) return null;
  // 정산 관문(`outcomeFilesHash`)과 같은 셈이다.
  const key = `files:${createHash("sha1").update([...new Set(files.map((file) => file.id))].sort().join("|")).digest("hex")}`;
  return isDismissed(row.suggestDismissed, key) ? null : { kind: "evidence", key, fileName: latest.name, uploadedOn: kstDateKey(latest.at) };
}

