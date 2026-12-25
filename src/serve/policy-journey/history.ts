/**
 * 고객 × 정책 한 건의 지난 기록(NO.1092). 단계 기록을 뼈대로, 정책 열쇠로 정확히 이어지는 것만 함께 싣는다.
 * 통화 · 메일은 사람이 붙인 것만 기록이고, 이름이 이 정책과만 맞는 것은 제안으로 따로 준다.
 */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { OutcomeFile } from "../../customer-outcome/types";
import { toOutcomeDto, type OutcomeStoredRow } from "../customer-outcome/store";
import { mergeDocMarks } from "../policy-deadline/docs-status";
import { keysOf, ownKeysOf } from "../policy-deadline/guide-load";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import type { StoredDocMark } from "../policy-deadline/types";
import type { JourneyCaseRow, JourneyCustomer, ReviewRow, SideEffect } from "./action-types";
import { bySave, liveEvents, savedAlongOf, savedBy, type LoggedEvent } from "./event-log";
import { squash, stuckText } from "./read";
import type { JourneyActor } from "./write";

type HistoryEvent = LoggedEvent & { result: string | null; note: string; memo: string };
type OfCustomer = { customerKey: { in: string[] } };
type OfCase = OfCustomer & { bucketKey: string };
type OfBuckets = OfCustomer & { bucketKey: { in: string[] } };

/** 통화 · 메일 · 카카오톡을 읽은 줄(`ConsultingCallReading`). */
export interface ReadingRow {
  id: string;
  sourceKind: string;
  sourceId: string;
  customerKey: string;
  calledOn: string;
  calledAt: Date;
  status: string;
  names: unknown;
  stages: unknown;
}

/** 업무 현황의 단계 메모 · 변경(`PolicyTrackStepRecord`). */
export interface WorkRecordRow {
  id: string;
  trackId: string;
  stepId: string;
  kind: string;
  noteKind: string | null;
  body: string;
  authorName: string;
  createdAt: Date;
}

export interface JourneyHistoryDb {
  consultingPolicyJourney: { findMany(args: { where: OfCustomer }): PromiseLike<JourneyCaseRow[]> };
  consultingPolicyJourneyEvent: { findMany(args: { where: OfBuckets & { journeyId: { in: string[] } } }): PromiseLike<HistoryEvent[]> };
  consultingPolicyReview: { findMany(args: { where: OfCase }): PromiseLike<ReviewRow[]> };
  customerOutcome: { findMany(args: { where: OfCustomer; orderBy: { createdAt: "asc" } }): PromiseLike<OutcomeStoredRow[]> };
  customerOutcomeFailure: { findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<{ outcomeId: string; version: number }[]> };
  consultingFunding: { findMany(args: { where: { id: { in: string[] } } }): PromiseLike<{ id: string; version: number }[]> };
  upload: {
    findMany(args: { where: { id: { in: string[] } }; select: { id: true; createdAt: true } }): PromiseLike<{ id: string; createdAt: Date }[]>;
  };
  policyGuideDoc: { findMany(args: { where: OfBuckets }): PromiseLike<StoredDocMark[]> };
  policyDeadlineProgress: { findMany(args: { where: OfBuckets }): PromiseLike<{ trackId: string }[]> };
  policyTrackStepRecord: { findMany(args: { where: { trackId: { in: string[] } } }): PromiseLike<WorkRecordRow[]> };
  consultingCallReading: { findMany(args: { where: OfCustomer }): PromiseLike<ReadingRow[]> };
}

export interface JourneyHistoryRequest {
  customer: JourneyCustomer;
  bucketKey: string;
  /** 보고 있는 사람. 되돌리기는 본인이 저장한 것에만 붙는다. */
  viewer: Pick<JourneyActor, "erpUserId" | "name">;
  /** 성과를 저장할 수 없으면 성과 줄을 바꾼 저장은 되돌리지 못한다. */
  savesOutcome: boolean;
  /** 사람이 덧붙인 글을 볼 수 있는가(그 고객사의 담당자 · 관리자). */
  seesMemo: boolean;
  /** 지정된 계정만 다루는 종류의 성과 줄은 볼 수 없는 사람에게 싣지 않는다. */
  mayUseKind(kind: OutcomeKind): boolean;
}

interface Source {
  sourceKind: string;
  sourceId: string;
}

type Changes = Record<string, { from: unknown; to: unknown }>;

export type HistoryLine = { id: string; at: Date; byName: string; canUndo: boolean } & (
  | { kind: "found" }
  | {
      kind: "event";
      action: string;
      fromStage: string | null;
      toStage: string | null;
      decision: string | null;
      result: string | null;
      via: string;
      note: string;
      /** 막힘 줄에만. 고른 까닭이라 누구에게나 보인다. */
      why?: string;
      memo?: string;
    }
  /** 떼기는 `sourceKind` · `sourceId` 로 한다. 화면에 보일 내용은 `shows` 의 읽기다. */
  | ({ kind: "reading"; calledOn: string; shows: Source } & Source)
  | { kind: "file"; outcomeId: string; name: string }
  | { kind: "outcome"; outcomeId: string; action: string; changes: Changes }
  | { kind: "doc"; docKey: string; state: string }
  | { kind: "work"; stepId: string; recordKind: string; noteKind: string | null; body?: string }
  | { kind: "review"; attempt: number; blockerKinds: unknown; blockerNote?: string; solvedNote?: string; tip?: string }
);

export interface JourneyHistory {
  /** 시간 순. */
  lines: HistoryLine[];
  /** 이 정책 이야기로 보이는 읽기. */
  suggested: (Source & { at: Date; calledOn: string })[];
  truncated: boolean;
}

const LINE_LIMIT = 200;
/** 채널톡 녹음과 티로 받아쓰기를 같은 통화로 보는 간격. */
const SAME_CALL_MS = 10 * 60_000;

export async function readJourneyHistory(db: JourneyHistoryDb, request: JourneyHistoryRequest): Promise<JourneyHistory> {
  const { customer, bucketKey, seesMemo } = request;
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys } };
  const ofCase = { ...where, bucketKey };
  const byKeyOrder = (a: { customerKey: string }, b: { customerKey: string }) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey);
  const [journeys, reviewRows, outcomeRows, docRows, progress, readingRows] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    db.consultingPolicyReview.findMany({ where: ofCase }),
    db.customerOutcome.findMany({ where, orderBy: { createdAt: "asc" } }),
    db.policyGuideDoc.findMany({ where: { ...where, bucketKey: { in: [bucketKey] } } }),
    db.policyDeadlineProgress.findMany({ where: { customerKey: { in: ownKeysOf(customer) }, bucketKey: { in: [bucketKey] } } }),
    db.consultingCallReading.findMany({ where: { customerKey: { in: ownKeysOf(customer) } } }),
  ]);
  const rows = journeys.filter((row) => isOwnRow(row, customer)).sort(byKeyOrder);
  const row = rows.find((one) => one.bucketKey === bucketKey);
  const reviews = reviewRows.filter((review) => isOwnRow(review, customer)).sort(byKeyOrder);
  // 같은 도전의 돌아보기가 둘이면 앞선 열쇠의 것만 보인다.
  const shownReviews = reviews.filter((review, index) => reviews.findIndex((one) => one.attempt === review.attempt) === index);
  const customerOutcomes = outcomeRows.filter((one) =>
    isOwnRow({ customerKey: one.customerKey, ownerName: journeyOwnerName(one.customerKey, one.companyName) }, customer),
  );
  const hiddenIds = new Set(customerOutcomes.filter((one) => !request.mayUseKind(one.kind as OutcomeKind)).map((one) => one.id));
  const ownOutcomes = customerOutcomes.filter((one) => !hiddenIds.has(one.id));
  const outcomes = ownOutcomes.filter((one) => one.bucketKey === bucketKey);
  const files = outcomes.map((outcome) => ({ outcome, attached: toOutcomeDto(outcome).files }));

  const [events, uploads, work, failures] = await Promise.all([
    db.consultingPolicyJourneyEvent.findMany({
      where: { ...where, bucketKey: { in: rows.map((one) => one.bucketKey) }, journeyId: { in: rows.map((one) => one.id) } },
    }),
    db.upload.findMany({ where: { id: { in: files.flatMap((one) => one.attached.map((file) => file.id)) } }, select: { id: true, createdAt: true } }),
    db.policyTrackStepRecord.findMany({ where: { trackId: { in: progress.map((one) => one.trackId).filter(Boolean) } } }),
    db.customerOutcomeFailure.findMany({ where: { outcomeId: { in: ownOutcomes.map((one) => one.id) } } }),
  ]);
  const caseIds = new Set(rows.filter((one) => one.bucketKey === bucketKey).map((one) => one.id));
  const caseEvents = events.filter((event) => caseIds.has(event.journeyId));
  const uploadedAt = new Map(uploads.map((upload) => [upload.id, upload.createdAt]));
  // 성과 줄에서 떼며 닫은 신청 줄은 성과 줄 번호가 없어 그 저장에 적힌 번호로 읽는다.
  const fundings = await db.consultingFunding.findMany({ where: { id: { in: caseEvents.flatMap(fundingIdsOf) } } });
  // 되돌리기로 잇기가 풀린 성과 줄도 판 번호는 봐야 해서 이 고객의 줄 전부를 넘긴다.
  const versions = {
    rows: new Map([...ownOutcomes, ...reviews, ...fundings].map((one) => [one.id, one.version])),
    failures: new Map(failures.map((one) => [one.outcomeId, one.version])),
  };
  const undoable = row && undoableId(caseEvents.filter((event) => event.journeyId === row.id), row.version, request, versions, hiddenIds);

  const readings = readingRows.filter((reading) => isOwnReading(reading, customer));
  const linkedHere = linkedReadings(caseEvents);
  const linkedAnywhere = linkedReadings(events);
  const transcribedLater = (call: ReadingRow) =>
    call.sourceKind === "channeltalk"
      ? readings.find((other) => other.sourceKind === "tiro" && other.status === "done" && sameCall(other, call))
      : undefined;
  const alreadyLinked = (reading: ReadingRow) =>
    linkedAnywhere.has(reading.id) ||
    readings.some((call) => linkedAnywhere.has(call.id) && transcribedLater(call)?.id === reading.id);

  const lines: HistoryLine[] = [
    ...(row ? [{ kind: "found" as const, id: `found:${row.id}`, at: row.firstSeenAt, byName: "", canUndo: false }] : []),
    ...caseEvents
      .filter((event) => !isReadingLink(event))
      .sort((a, b) => a.seq - b.seq || Number(a.action === "gone") - Number(b.action === "gone"))
      .map((event): HistoryLine => {
        const { id, at, byName, action, fromStage, toStage, decision, result, via, note, memo } = event;
        const line = { id, at, byName, action, fromStage, toStage, decision, result, via, note };
        const written = action === "stuck" ? stuckText(memo, seesMemo) : seesMemo && { memo };
        return { kind: "event", ...line, ...written, canUndo: id === undoable };
      }),
    ...readings.flatMap((reading): HistoryLine[] => {
      const link = linkedHere.get(reading.id);
      if (!link) return [];
      const { id, calledAt: at, calledOn } = reading;
      const shows = sourceOf(transcribedLater(reading) ?? reading);
      return [{ kind: "reading", id, at, byName: link.byName, ...sourceOf(reading), calledOn, shows, canUndo: false }];
    }),
    ...files.flatMap(({ outcome, attached }) => fileLines(outcome, attached, uploadedAt)),
    ...outcomes.flatMap((outcome) => editLines(outcome, seesMemo)),
    ...mergeDocMarks([customer], docRows).map(
      ({ docKey, state, updatedAt, updatedBy }): HistoryLine => ({
        kind: "doc",
        id: `doc:${docKey}`,
        at: updatedAt,
        byName: updatedBy,
        docKey,
        state,
        canUndo: false,
      }),
    ),
    ...work.map(
      ({ id, createdAt, authorName, stepId, kind, noteKind, body }): HistoryLine => ({
        kind: "work",
        id,
        at: createdAt,
        byName: authorName,
        stepId,
        recordKind: kind,
        noteKind,
        ...(seesMemo && { body }),
        canUndo: false,
      }),
    ),
    ...shownReviews.map(
      ({ id, updatedAt, authorName, attempt, blockerKinds, blockerNote, solvedNote, tip }): HistoryLine => ({
        kind: "review",
        id,
        at: updatedAt,
        byName: authorName,
        attempt,
        blockerKinds,
        ...(seesMemo && { blockerNote, solvedNote, tip }),
        canUndo: false,
      }),
    ),
  ];
  lines.sort((a, b) => a.at.getTime() - b.at.getTime());

  return {
    lines: lines.slice(-LINE_LIMIT),
    suggested: readings
      .filter((reading) => reading.status === "done" && !alreadyLinked(reading) && onlyPolicyOf(reading, rows) === bucketKey)
      .sort((a, b) => a.calledAt.getTime() - b.calledAt.getTime())
      .map((reading) => ({ ...sourceOf(reading), at: reading.calledAt, calledOn: reading.calledOn })),
    truncated: lines.length > LINE_LIMIT,
  };
}

/** 이 고객의 읽기인가. 전화번호는 두 업체가 같이 쓸 수 있어 본 열쇠만 믿고, 전화번호로 적힌 메일은 믿지 않는다. */
export function isOwnReading(reading: { sourceKind: string; customerKey: string }, customer: JourneyCustomer): boolean {
  return ownKeysOf(customer).includes(reading.customerKey) && (reading.sourceKind !== "email" || !reading.customerKey.startsWith("p:"));
}

type LinkEvent = Pick<LoggedEvent, "action" | "refKind" | "refId" | "at" | "byName">;

const isReadingLink = (event: LinkEvent): boolean => event.refKind === "reading" && (event.action === "link" || event.action === "unlink");

/** 지금 붙어 있는 읽기 — 읽기 줄 번호마다 마지막이 「붙이기」인 것. */
export function linkedReadings<Event extends LinkEvent>(events: readonly Event[]): Map<string, Event> {
  const last = new Map(
    events
      .filter(isReadingLink)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((event) => [event.refId!, event]),
  );
  return new Map([...last].filter(([, event]) => event.action === "link"));
}

const fundingIdsOf = (event: LoggedEvent): string[] => savedAlongOf(event)?.sides.flatMap((side) => (side.on === "funding" ? [side.id] : [])) ?? [];

/** 함께 고친 줄들의 지금 판 번호. 탈락 이유는 성과 줄 번호로 찾는다. */
interface Versions {
  rows: ReadonlyMap<string, number>;
  failures: ReadonlyMap<string, number>;
}

const isUntouched = (side: SideEffect, { rows, failures }: Versions): boolean =>
  !("version" in side) || (side.on === "failure" ? failures.get(side.outcomeId) : rows.get(side.id)) === side.version;

/**
 * 「되돌리기」를 누를 수 있는 기록 줄. `steps/back.ts` 가 받아 주는 때와 같아야 한다 — 이 건의 마지막 저장이
 * 작업판에서 본인이 한 것이고, 그 뒤 단계 줄과 함께 고친 줄이 그대로다. 볼 수 없는 성과 줄이 걸린 저장에는 붙이지 않는다.
 */
function undoableId(
  events: readonly LoggedEvent[],
  version: number,
  { viewer, savesOutcome }: Pick<JourneyHistoryRequest, "viewer" | "savesOutcome">,
  versions: Versions,
  hiddenIds: ReadonlySet<string>,
): string | undefined {
  const last = liveEvents(events)
    .filter((event) => event.action !== "gone" && !isReadingLink(event))
    .sort(bySave)
    .at(-1);
  if (!last) return undefined;
  const saved = savedAlongOf(last);
  // 고객사 연락 상태를 함께 적지 않은 저장은 다른 화면의 것이다.
  if (!saved?.company || saved.version !== version) return undefined;
  // 신청 줄만 바꾼 저장은 함께 고친 줄에 성과 줄이 없어 기록의 근거로 가린다.
  if (last.refKind === "outcome" && hiddenIds.has(last.refId!)) return undefined;
  const allowed = saved.sides.every(
    (side) => (savesOutcome || (side.on !== "outcome" && side.on !== "failure" && side.on !== "funding")) && isUntouched(side, versions),
  );
  return savedBy(last, viewer) && allowed ? last.id : undefined;
}

const sourceOf = ({ sourceKind, sourceId }: ReadingRow): Source => ({ sourceKind, sourceId });

const sameCall = (a: ReadingRow, b: ReadingRow): boolean => Math.abs(a.calledAt.getTime() - b.calledAt.getTime()) <= SAME_CALL_MS;

const textsOf = (list: unknown, key: string): string[] =>
  Array.isArray(list)
    ? list.flatMap((item: Record<string, unknown> | null) => {
        const value = item?.[key];
        return typeof value === "string" ? [squash(value)] : [];
      })
    : [];

/** 읽기에 나온 정책 이름이 가리키는 이 고객의 정책이 하나뿐이면 그 열쇠. */
function onlyPolicyOf(reading: ReadingRow, rows: readonly JourneyCaseRow[]): string | undefined {
  const names = new Set([...textsOf(reading.names, "name"), ...textsOf(reading.stages, "policyName")]);
  const [first, second] = new Set(rows.filter((row) => names.has(squash(row.title))).map((row) => row.bucketKey));
  return second ? undefined : first;
}

interface Edit {
  at: string;
  byName: string;
  action: string;
  changes?: Changes;
}

const editsOf = (outcome: OutcomeStoredRow): Edit[] => (Array.isArray(outcome.history) ? (outcome.history as Edit[]) : []);

/** 파일을 붙인 사람은 고친 이력에서 찾고, 처음부터 있던 파일은 줄을 만든 사람이다. */
function fileLines(outcome: OutcomeStoredRow, files: readonly OutcomeFile[], uploadedAt: ReadonlyMap<string, Date>): HistoryLine[] {
  const added = (id: string) => editsOf(outcome).find((edit) => (edit.changes?.files?.to as OutcomeFile[] | undefined)?.some((file) => file.id === id));
  return files.map(({ id, name }) => ({
    kind: "file",
    id: `${outcome.id}:${id}`,
    at: uploadedAt.get(id) ?? outcome.createdAt,
    byName: added(id)?.byName ?? outcome.createdByName,
    outcomeId: outcome.id,
    name,
    canUndo: false,
  }));
}

/** 성과 줄을 정책에 잇는 안쪽 칸. */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(["bucketKey", "bucketAttempt"]);

function editLines(outcome: OutcomeStoredRow, seesMemo: boolean): HistoryLine[] {
  return editsOf(outcome).map(({ at, byName, action, changes }, index) => {
    const shown = Object.entries(changes ?? {}).filter(([field]) => !HIDDEN_FIELDS.has(field) && (seesMemo || field !== "memo"));
    return {
      kind: "outcome",
      id: `${outcome.id}#${index}`,
      at: new Date(at),
      byName,
      outcomeId: outcome.id,
      action,
      changes: Object.fromEntries(shown),
      canUndo: false,
    };
  });
}
