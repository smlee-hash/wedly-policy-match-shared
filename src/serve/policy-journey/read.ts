/**
 * 고객사 한 곳의 정책 줄 읽기(NO.1092). 통로가 담당 확인을 마친 뒤 부른다.
 *
 * 정책이 몇 건이든 질의 수가 같아야 한다 — 줄마다 읽지 않고 한 번에 읽어 나눈다.
 * 확인 띠의 물음은 저장하지 않고 읽을 때마다 셈한다. 저장하는 것은 「아니요」뿐이다.
 */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { readStrings } from "../policy-case/bands";
import { keysOf, ownKeysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { readContactLines, type ContactLineDb } from "../policy-duty/contact-lines";
import type { JourneyCaseRow, JourneyCustomer, ReviewRow } from "./action-types";
import { isDismissed, linkKeyOf } from "./dismissed-keys";
import { doneOn, movesOf, type LoggedEvent } from "./event-log";
import { wonDate } from "./follow";
import { linkedTo, mayLink, squash } from "./linked";
import { ownPromise } from "./own-words";
import { loadProducts, type ProductReadDb } from "./product";
import { filesOf, newFileOf, pickProof, proofOf, type ProofFunding } from "./proof";
import { isCall, isOwnReading, onlyPolicyOf, sourceKey, stagesNaming, type ReadingRow } from "./readings";
import { isStaffRetry, openPlaceOf, placeOf, type JourneyDecision, type JourneyResult, type JourneyStage } from "./rules";

type ViewEvent = LoggedEvent & { memo: string };
type OfCustomer = { customerKey: { in: string[] } };
type SaidReading = ReadingRow & { riskSpeaker: string; createdAt: Date };
/** 통화에서 한 약속(`ConsultingPromise`). `speaker` 는 받아쓴 글에서 말한 사람의 이름표다. */
interface SaidPromise {
  customerKey: string;
  sourceKind: string;
  sourceId: string;
  by: string;
  quote: string;
  speaker: string;
}
type FailureLine = { outcomeId: string; category: string; said: string };

export interface JourneyViewDb extends ContactLineDb, ProductReadDb {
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
  customerOutcomeFailure: { findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<FailureLine[]> };
  consultingCallReading: { findMany(args: { where: OfCustomer }): PromiseLike<SaidReading[]> };
  consultingPromise: { findMany(args: { where: OfCustomer }): PromiseLike<SaidPromise[]> };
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
  /** 저장 통로를 쓸 수 있는가. 볼 수만 있으면 성과도 저장할 수 없다. */
  saves: boolean;
  /** 성과를 저장할 수 있는 사람에게만 확인 띠를 띄운다 — 답하면 성과 줄이 바뀐다. */
  savesOutcome: boolean;
  /** 볼 수 있는 지원 종류인가. 볼 수 없는 종류의 신청 기록은 읽지 않은 것으로 한다. */
  mayUseKind: (kind: OutcomeKind) => boolean;
  /** 마지막 통화(새 것부터). 통화 표는 앱마다 달라 앱이 읽어 넘긴다. 할 일에서 적은 연락은 여기서 더한다. */
  calls: readonly CallLine[];
}

export interface OutcomeView {
  id: string;
  /** 지원 종류(`OutcomeKind`). 이은 신청의 종류는 다시 묻지 않는다. */
  kind: string;
  policyName: string;
  stage: string;
  appliedAt: string | null;
  selectedAt: string | null;
  guaranteedAt: string | null;
  receivedAt: string | null;
  failedAt: string | null;
  fileCount: number;
  /** 파일 이름에는 고객 사정이 드러난다. 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
  files?: { id: string; name: string }[];
  /** 접수 번호. 접수증 파일이 함께 있어도 싣는다. */
  receiptNo?: string;
  /** 탈락 · 포기의 이유. 기관이 한 말은 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
  failure: { category: string; said?: string } | null;
  needsReview: boolean;
  /** 신청 근거인 파일 이름이나 접수 번호. */
  proof: string | null;
  needsProof: boolean;
}

/** 확인 띠의 물음. `key` 는 「아니요」를 누를 때 그대로 보낸다. */
export type Suggestion =
  | { kind: "link"; key: string; outcome: UnlinkedOutcome }
  | { kind: "evidence"; key: string; fileId: string; fileName: string; uploadedOn: string };

/** 이번 도전의 돌아보기. 적은 글은 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
export interface ReviewView {
  version: number;
  blockerKinds: string[];
  blockerNote?: string;
  solvedNote?: string;
  tip?: string;
}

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
  /** 이 줄과 아래 두 줄에는 고객 사정이 적힌다. 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
  guidedQuote?: string;
  guidedAtSec: number | null;
  guidedSide: string;
  guidedBy: string;
  decision: JourneyDecision | null;
  decisionReason?: string;
  decidedAt: Date | null;
  decidedBy: string;
  retry: boolean;
  appliedAt: Date | null;
  appliedRef: string;
  result: JourneyResult | null;
  closedAt: Date | null;
  closedNote?: string;
  version: number;
  outcome: OutcomeView | null;
  review: ReviewView | null;
  suggestion: Suggestion | null;
  /** 지금 막혀 있으면 막힌 날과 까닭. 덧붙인 글은 볼 수 있는 사람에게만 싣는다. */
  stuck: { on: string; why: string; memo?: string } | null;
  /** 안내한 뒤 통화에서 고객이 한 말. 누가 한 말인지, 어느 정책 이야기인지 하나라도 모르면 null 이다. */
  said: { on: string; quote: string } | null;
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
  byName: string;
  app: string;
  source: string;
  /** 「AI 피드백」 카드에서 적은 신청인가. 아니면 「성과」 탭에 적었거나 다른 자료에서 옮겨 온 것이다. */
  card: boolean;
  /** 신청 근거 — 붙은 파일이나 접수 번호. 없으면 이어도 단계가 그대로다. */
  proof: "file" | "number" | null;
  /** 이미 적힌 결과. 심사 중이면 null. 이으면 이 결과로 끝난다. */
  ended: { result: JourneyResult; on: string | null } | null;
}

export interface JourneyView {
  /** 이 화면에서 저장할 수 있는가. 볼 수만 있으면 적는 칸을 그리지 않는다. */
  saves: boolean;
  /** 성과를 저장할 수 있는가. 신청 · 결과 칸을 보일지 정한다. */
  savesOutcome: boolean;
  counts: { fit: number; duty: number; overdue: number };
  rows: JourneyViewRow[];
  unlinked: UnlinkedOutcome[];
  companyVersion: number;
  lastCalls: CallLine[];
}

const UNLINKED_LIMIT = 20;
const CALL_LIMIT = 4;
/** 이보다 먼저 만든 읽기는 `riskSpeaker` 의 말한 쪽을 믿을 수 없다. */
const RISK_SPEAKER_SINCE = new Date("2026-12-24T02:00:00+09:00");

export async function readJourneys(db: JourneyViewDb, request: JourneyViewRequest): Promise<JourneyView> {
  const { customer, now, saves } = request;
  const savesOutcome = saves && request.savesOutcome;
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys } };
  const [journeys, reviews, outcomes, companies, readings, promises] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    db.consultingPolicyReview.findMany({ where }),
    db.customerOutcome.findMany({ where: { ...where, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    db.policyGuideCompany.findMany({ where }),
    request.seesMemo ? db.consultingCallReading.findMany({ where }) : [],
    request.seesMemo ? db.consultingPromise.findMany({ where }) : [],
  ]);

  // 옛 열쇠로 적힌 줄이 함께 나오면 본 열쇠로 적힌 줄을 쓴다.
  const ownFirst = <Row extends { customerKey: string; ownerName: string }>(rows: readonly Row[]): Row[] =>
    rows.filter((row) => isOwnRow(row, customer)).sort((a, b) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey));
  const ownRows = ownFirst(journeys);
  const saved = [...firstBy(ownRows, (row) => row.bucketKey).values()];
  const shown = saved.filter(isShown);
  const reviewOf = firstBy(ownFirst(reviews), (review) => `${review.bucketKey}|${review.attempt}`);
  const own = outcomes.filter(
    (one) =>
      request.mayUseKind(one.kind as OutcomeKind) &&
      isOwnRow({ customerKey: one.customerKey, ownerName: journeyOwnerName(one.customerKey, one.companyName) }, customer),
  );
  const unlinked = own.filter((one) => !one.bucketKey);
  // 전화번호 열쇠로만 적힌 통화는 공용 전화일 수 있어 고객의 말로 치지 않는다.
  const calls = readings
    .filter((reading) => isOwnReading(reading, customer) && !reading.customerKey.startsWith("p:") && reading.status === "done" && isCall(reading))
    .sort((a, b) => b.calledAt.getTime() - a.calledAt.getTime());

  const fileIds = own.flatMap((one) => (one.bucketKey && one.stage === "applied" ? filesOf(one).map((file) => file.id) : []));
  const [events, buckets, products, fundings, uploads, contacts, failures] = await Promise.all([
    db.consultingPolicyJourneyEvent.findMany({
      where: { ...where, bucketKey: { in: shown.map((row) => row.bucketKey) }, journeyId: { in: shown.map((row) => row.id) } },
    }),
    db.policyDeadlineBucket.findMany({ where: { bucketKey: { in: shown.map((row) => row.bucketKey) } }, select: { bucketKey: true, url: true } }),
    loadProducts(db, ownKeysOf(customer), shown.map((row) => row.bucketKey), now),
    db.consultingFunding.findMany({
      where: { outcomeId: { in: own.map((one) => one.id) } },
      select: { id: true, outcomeId: true, receiptNo: true },
    }),
    db.upload.findMany({ where: { id: { in: fileIds } }, select: { id: true, createdAt: true } }),
    readContactLines(db, { customer, seesMemo: request.seesMemo }),
    db.customerOutcomeFailure.findMany({ where: { outcomeId: { in: own.map((one) => one.id) } } }),
  ]);

  const urlOf = new Map([...buckets, ...products.values()].map((policy) => [policy.bucketKey, policy.url]));
  const uploadedAt = new Map(uploads.map((upload) => [upload.id, upload.createdAt]));
  const fundingOf = (outcomeId: string) => fundings.find((funding) => funding.outcomeId === outcomeId);
  const unlinkedView = (one: OutcomeStoredRow): UnlinkedOutcome => ({
    id: one.id,
    policyName: one.policyName,
    appliedAt: one.appliedAt,
    byName: one.createdByName,
    app: one.createdApp,
    source: one.source,
    card: fundingOf(one.id) !== undefined,
    proof: pickProof(one, fundingOf(one.id)) === null ? null : filesOf(one).length > 0 ? "file" : "number",
    ended: endedOf(one, failures.find((failure) => failure.outcomeId === one.id)?.category),
  });
  const linkedOf = (row: JourneyCaseRow) => linkedTo(own.filter((one) => one.bucketKey === row.bucketKey), row.attempt);
  const asked = savesOutcome ? linkQuestions(saved, unlinked, linkedOf) : new Map<string, { key: string; one: OutcomeStoredRow }>();
  const today = kstDateKey(now);

  const viewOf = (row: JourneyCaseRow): JourneyViewRow => {
    const review = reviewOf.get(`${row.bucketKey}|${row.attempt}`);
    const linked = linkedOf(row);
    const outcome = linked.at(-1);
    // 이 물음에는 파일 이름이 실린다.
    const awaiting = savesOutcome && request.seesMemo && outcome?.stage === "applied" && placeOf({ ...row, reviewed: review !== undefined }) === "applied";
    const moves = movesOf(events.filter((event) => event.journeyId === row.id));
    const last = moves.at(-1);
    const duty = isDuty(row);
    const link = asked.get(row.bucketKey);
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
      guidedAtSec: row.guidedAtSec,
      guidedSide: row.guidedSide,
      guidedBy: row.guidedBy,
      decision: row.decision as JourneyDecision | null,
      decidedAt: row.decidedAt,
      decidedBy: row.decidedBy,
      retry: isStaffRetry(row),
      appliedAt: row.appliedAt,
      appliedRef: row.appliedRef,
      result: row.result as JourneyResult | null,
      closedAt: row.closedAt,
      ...(request.seesMemo && { guidedQuote: row.guidedQuote, decisionReason: row.decisionReason, closedNote: row.closedNote }),
      version: row.version,
      outcome: outcome
        ? outcomeView(outcome, {
            proof: request.seesMemo ? proofOf(row.appliedRef, linked, fundings) : null,
            funding: fundingOf(outcome.id),
            failure: failures.find((one) => one.outcomeId === outcome.id),
            seesMemo: request.seesMemo,
          })
        : null,
      review: review ? reviewView(review, request.seesMemo) : null,
      suggestion: link ? { kind: "link", key: link.key, outcome: unlinkedView(link.one) } : awaiting ? evidenceQuestion(row, outcome, uploadedAt) : null,
      stuck: last?.action === "stuck" ? stuckOf(last, request.seesMemo) : null,
      said: saidOf(row, ownRows, calls, promises),
      missedOn: last?.action === "missed" ? kstDateKey(last.at) : null,
      doneToday: doneOn(moves, today),
    };
  };

  return {
    saves,
    savesOutcome,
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
      .map(unlinkedView),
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


function outcomeView(
  outcome: OutcomeStoredRow,
  extra: { proof: string | null; funding: ProofFunding | undefined; failure: FailureLine | undefined; seesMemo: boolean },
): OutcomeView {
  const { id, kind, policyName, stage, appliedAt, selectedAt, guaranteedAt, receivedAt, failedAt, needsReview } = outcome;
  const { proof, funding, failure, seesMemo } = extra;
  const files = filesOf(outcome);
  return {
    id,
    kind,
    policyName,
    stage,
    appliedAt,
    selectedAt,
    guaranteedAt,
    receivedAt,
    failedAt,
    fileCount: files.length,
    ...(seesMemo && { files: files.map((file) => ({ id: file.id, name: file.name })), receiptNo: funding?.receiptNo.trim() ?? "" }),
    failure: failure ? { category: failure.category, ...(seesMemo && { said: failure.said }) } : null,
    needsReview,
    proof,
    needsProof: stage === "applied" && pickProof(outcome, funding) === null,
  };
}

function reviewView({ version, blockerKinds, blockerNote, solvedNote, tip }: ReviewRow, seesMemo: boolean): ReviewView {
  return { version, blockerKinds: readStrings(blockerKinds), ...(seesMemo && { blockerNote, solvedNote, tip }) };
}

/** 안내한 뒤의 통화 가운데 이 정책 하나만 다룬 것에서, 고객이 한 말로 확인되는 가장 새것. `calls` 는 새것부터다. */
function saidOf(
  row: JourneyCaseRow,
  rows: readonly JourneyCaseRow[],
  calls: readonly SaidReading[],
  promises: readonly SaidPromise[],
): JourneyViewRow["said"] {
  if (!row.guidedAt) return null;
  for (const reading of calls) {
    if (reading.calledAt <= row.guidedAt || onlyPolicyOf(reading, rows) !== row.bucketKey) continue;
    const quote = customerQuote(reading, row.title, promises);
    if (quote) return { on: reading.calledOn, quote };
  }
  return null;
}

/** 이름표가 누구 것인지는 그 통화에서 고객 · 담당자가 스스로 약속한 말로 안다. 양쪽에 다 걸리면 모르는 것이다. */
function customerQuote(reading: SaidReading, title: string, promises: readonly SaidPromise[]): string | undefined {
  const own = promises.filter((one) => sourceKey(one) === sourceKey(reading));
  const labelsOf = (by: "customer" | "staff") => own.filter((one) => one.by === by && ownPromise(one.quote, by)).map((one) => one.speaker);
  const customer = new Set([...labelsOf("customer"), ...(reading.createdAt > RISK_SPEAKER_SINCE ? [reading.riskSpeaker] : [])]);
  const staff = new Set(labelsOf("staff"));
  return stagesNaming(reading, title).find(({ speaker }) => speaker !== "" && customer.has(speaker) && !staff.has(speaker))?.quote;
}

/** 이름이 이 고객의 정책 하나와만 같은 신청을, 정책마다 신청일이 빠른 것부터 하나 묻는다. 목록에서 빠진 정책도 같은 이름으로 센다. */
function linkQuestions(
  rows: readonly JourneyCaseRow[],
  unlinked: readonly OutcomeStoredRow[],
  linkedOf: (row: JourneyCaseRow) => readonly OutcomeStoredRow[],
): Map<string, { key: string; one: OutcomeStoredRow }> {
  const asked = new Map<string, { key: string; one: OutcomeStoredRow }>();
  for (const one of [...unlinked].sort((a, b) => (a.appliedAt ?? "9999").localeCompare(b.appliedAt ?? "9999"))) {
    const [row, second] = rows.filter((candidate) => squash(candidate.title) === squash(one.policyName));
    const key = linkKeyOf(one.id);
    if (!row || second || asked.has(row.bucketKey) || isDismissed(row.suggestDismissed, key)) continue;
    if (!mayLink(row, linkedOf(row).length > 0, one.appliedAt)) continue;
    asked.set(row.bucketKey, { key, one });
  }
  return asked;
}

const endedOf = (outcome: OutcomeStoredRow, category: string | undefined): UnlinkedOutcome["ended"] => {
  if (outcome.stage === "applied") return null;
  if (outcome.stage === "failed") return { result: category === "gaveup" ? "dropped" : "rejected", on: outcome.failedAt };
  return { result: "approved", on: wonDate(outcome) };
};

/** 심사 중에 올라온 파일이 선정 통보서인지 묻는다. */
function evidenceQuestion(row: JourneyCaseRow, outcome: OutcomeStoredRow, uploadedAt: ReadonlyMap<string, Date>): Suggestion | null {
  const file = newFileOf(row, outcome, uploadedAt);
  return file && { kind: "evidence", key: file.key, fileId: file.id, fileName: file.name, uploadedOn: kstDateKey(file.at) };
}

