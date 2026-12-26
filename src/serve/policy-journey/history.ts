/**
 * 고객 × 정책 한 건의 지난 기록(NO.1092). 단계 기록을 뼈대로, 정책 열쇠로 정확히 이어지는 것만 함께 싣는다.
 * 통화 · 메일은 사람이 붙인 것만 기록이고, 이름이 이 정책과만 맞는 것은 제안으로 따로 준다.
 */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import { toOutcomeDto, type OutcomeStoredRow } from "../customer-outcome/store";
import type { IsDayOff } from "../policy-deadline/business-days";
import type { DocMarkRow } from "../policy-deadline/docs-status";
import { keysOf, ownKeysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import type { ReadSource } from "../policy-deadline/types";
import { promiseState } from "../policy-duty/read-contact";
import type { JourneyCaseRow, JourneyCustomer, ReviewRow, SideEffect } from "./action-types";
import { isProductKey } from "./codes";
import { beforeOf, bySave, liveEvents, movesOf, savedAlongOf, savedBy, type LoggedEvent } from "./event-log";
import { fieldsFrom } from "./fields";
import { docLines, eventLines, outcomeLines, workLines } from "./history-lines";
import {
  isCall,
  isOwnReading,
  isReadingLink,
  linkedReadings,
  onlyPolicyOf,
  sameCall,
  sourceKey,
  sourceOf,
  stagesNaming,
  type ReadingRow,
} from "./readings";
import { openPlaceOf, placeOf } from "./rules";
import { progressAfterUndo } from "./steps/back";
import type { JourneyActor } from "./write";

export type HistoryEvent = LoggedEvent & { result: string | null; note: string; memo: string };
type OfCustomer = { customerKey: { in: string[] } };
type OfCase = OfCustomer & { bucketKey: string };
type OfBuckets = OfCustomer & { bucketKey: { in: string[] } };

/** 통화 · 메일에서 읽은 약속 줄(`ConsultingPromise`). */
export interface HistoryPromiseRow {
  id: string;
  sourceKind: string;
  sourceId: string;
  customerKey: string;
  quoteHash: string;
  by: string;
  what: string;
  madeOn: string;
  madeAt: Date;
  dueDate: string | null;
  state: string;
  markedState: string | null;
}

/** 업무 현황의 단계 메모 · 변경(`PolicyTrackStepRecord`). */
export interface WorkRecordRow {
  id: string;
  trackId: string;
  stepId: string;
  kind: string;
  noteKind: string | null;
  body: string;
  /** 바뀐 칸만 담은 `{ before, after }`. 메모에는 없다. */
  changes: unknown;
  authorName: string;
  createdAt: Date;
}

export interface JourneyHistoryDb {
  consultingPolicyJourney: { findMany(args: { where: OfCustomer }): PromiseLike<JourneyCaseRow[]> };
  consultingPolicyJourneyEvent: { findMany(args: { where: OfBuckets & { journeyId: { in: string[] } } }): PromiseLike<HistoryEvent[]> };
  consultingPolicyReview: { findMany(args: { where: OfCase }): PromiseLike<ReviewRow[]> };
  customerOutcome: { findMany(args: { where: OfCustomer; orderBy: { createdAt: "asc" } }): PromiseLike<OutcomeStoredRow[]> };
  customerOutcomeFailure: { findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<{ outcomeId: string; version: number; files: unknown }[]> };
  consultingFunding: { findMany(args: { where: { id: { in: string[] } } }): PromiseLike<{ id: string; version: number }[]> };
  upload: {
    findMany(args: { where: { id: { in: string[] } }; select: { id: true; createdAt: true } }): PromiseLike<{ id: string; createdAt: Date }[]>;
  };
  policyGuideDoc: { findMany(args: { where: OfBuckets }): PromiseLike<DocMarkRow[]> };
  policyDeadlineProgress: { findMany(args: { where: OfBuckets }): PromiseLike<{ trackId: string }[]> };
  policyTrackStepRecord: { findMany(args: { where: { trackId: { in: string[] } } }): PromiseLike<WorkRecordRow[]> };
  policyTrack: {
    findMany(args: { where: { id: { in: string[] } }; select: { id: true; stepGroups: true } }): PromiseLike<{ id: string; stepGroups: unknown }[]>;
  };
  consultingCallReading: { findMany(args: { where: OfCustomer }): PromiseLike<ReadingRow[]> };
  consultingPromise: { findMany(args: { where: OfCustomer }): PromiseLike<HistoryPromiseRow[]> };
}

export interface JourneyHistoryRequest {
  customer: JourneyCustomer;
  bucketKey: string;
  /** 보고 있는 사람. 되돌리기는 본인이 저장한 것에만 붙는다. */
  viewer: Pick<JourneyActor, "erpUserId" | "name">;
  /** 저장 통로를 쓸 수 있는가. 볼 수만 있으면 되돌리기도 없다. */
  saves: boolean;
  /** 성과를 저장할 수 없으면 성과 줄을 바꾼 저장은 되돌리지 못한다. */
  savesOutcome: boolean;
  /** 사람이 덧붙인 글을 볼 수 있는가(그 고객사의 담당자 · 관리자). */
  seesMemo: boolean;
  /** 지정된 계정만 다루는 종류의 성과 줄은 볼 수 없는 사람에게 싣지 않는다. */
  mayUseKind(kind: OutcomeKind): boolean;
  /** 「정책별 고객사」에 남는 표시를 바꿀 수 있는가. 바꿀 수 없으면 그 표시를 함께 고친 저장은 되돌리지 못한다. */
  mayMark(mark: "dismiss" | "progress"): boolean;
  /** 필요한 서류를 세는 데 쓴다. 없으면 몇 개 가운데인지 싣지 않는다. */
  docs?: { read: ReadSource; now: Date; isDayOff: IsDayOff };
  /** 읽기 표에 없는 연락(알림톡). 표가 앱마다 달라 앱이 읽어 넘긴다. */
  otherContacts?: readonly { id: string; at: Date; text: string }[];
  /** 그 연락을 다 읽지 못했을 때 화면에 그대로 보일 말. 없는 것과 못 읽은 것을 가른다. */
  contactsNote?: string;
  /** 통화 길이(초). 열쇠는 `sourceKind:sourceId` 다. 없으면 길이를 싣지 않는다. */
  callSeconds?(sources: readonly Source[]): PromiseLike<ReadonlyMap<string, number>>;
}

export interface Source {
  sourceKind: string;
  sourceId: string;
}

/** 읽기 한 줄에 덧붙는 내용. */
export interface ReadingText {
  /** 이 정책 이야기가 나온 대목. 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
  quote?: string;
  seconds?: number;
}

/** 아직 할 것 한 줄. 약속은 이 건에 붙인 연락에서 한 것만 싣는다. `on` 은 한국 날짜(YYYY-MM-DD)다. */
export type AheadLine =
  | { kind: "follow"; id: string; on: string; byName: string }
  | { kind: "promise"; id: string; on: string; what: string; by: string; sourceKind: string; madeOn: string; byName: string };

/** 어느 정책 이야기인지 모르는 연락 한 줄. */
export type UnsortedLine = { id: string; at: Date } & (
  | { kind: "reading"; sourceKind: string; seconds?: number }
  | { kind: "promise"; what: string }
  | { kind: "contact"; text: string }
);

export type Changes = Record<string, { from: unknown; to: unknown }>;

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
      /** 몇 번째 도전인가. */
      attempt: number;
      /** 막힘 줄에만. 고른 까닭이라 누구에게나 보인다. */
      why?: string;
      memo?: string;
      /** 근거로 붙인 파일 이름과 접수 번호. 덧붙인 글을 볼 수 있는 사람에게만 싣는다. */
      files?: string[];
      receiptNo?: string;
      /** 이미 올라와 있던 파일을 확인하고 남긴 결과. */
      confirmed?: true;
      /** 신청 · 잇기 줄에만. 신청한 날(YYYY-MM-DD). */
      appliedOn?: string;
      /** 되돌림 줄에만. 되돌린 저장의 마지막 기록 줄 번호. */
      undid?: string;
      /** 돌아보기 줄에만. 그 도전에 지금 남아 있는 막힌 점. */
      blockerKinds?: string[];
    }
  /** 떼기는 `sourceKind` · `sourceId` 로 한다. 화면에 보일 내용은 `shows` 의 읽기다. */
  | ({ kind: "reading"; calledOn: string; shows: Source } & Source & ReadingText)
  | { kind: "file"; outcomeId: string; name: string }
  | { kind: "outcome"; outcomeId: string; action: string; changes: Changes }
  /** 한 사람이 하루에 표시한 서류. `done` 은 그날까지 준비된 수고, 필요한 서류를 셀 수 없으면 `total` 이 null 이다. */
  | { kind: "docs"; total: number | null; done: number }
  /** `step` 은 업무 현황의 단계 이름, `status` 는 그 저장이 바꾼 상태다. */
  | { kind: "work"; step: string; status?: string; recordKind: string; noteKind: string | null; body?: string }
  /** 기록 줄 없이 글만 남은 돌아보기. 기록 줄이 있으면 그 줄에 싣는다. */
  | { kind: "review"; attempt: number; blockerKinds: string[] }
);

export interface JourneyHistory {
  /** 시간 순. */
  lines: HistoryLine[];
  /** 이 정책 이야기로 보이는 읽기. 붙일 수 없는 사람에게는 비운다. */
  suggested: (Source & ReadingText & { at: Date; calledOn: string })[];
  /** 늦은 것부터. */
  ahead: AheadLine[];
  /** 새것부터 50건. 모두 몇 건인지는 `unsortedCount` 다. */
  unsorted: UnsortedLine[];
  unsortedCount: number;
  /** 앱이 읽어 넘긴 연락에 빠진 것이 있을 때만 있다. */
  contactsNote?: string;
  truncated: boolean;
}

const LINE_LIMIT = 200;
const UNSORTED_LIMIT = 50;

export async function readJourneyHistory(db: JourneyHistoryDb, request: JourneyHistoryRequest): Promise<JourneyHistory> {
  const { customer, bucketKey, seesMemo } = request;
  const keys = keysOf(customer);
  const where = { customerKey: { in: keys } };
  const ofCase = { ...where, bucketKey };
  const byKeyOrder = (a: { customerKey: string }, b: { customerKey: string }) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey);
  const [journeys, reviewRows, outcomeRows, docRows, progress, readingRows, promiseRows] = await Promise.all([
    db.consultingPolicyJourney.findMany({ where }),
    db.consultingPolicyReview.findMany({ where: ofCase }),
    db.customerOutcome.findMany({ where, orderBy: { createdAt: "asc" } }),
    db.policyGuideDoc.findMany({ where: { ...where, bucketKey: { in: [bucketKey] } } }),
    db.policyDeadlineProgress.findMany({ where: { customerKey: { in: ownKeysOf(customer) }, bucketKey: { in: [bucketKey] } } }),
    db.consultingCallReading.findMany({ where: { customerKey: { in: ownKeysOf(customer) } } }),
    db.consultingPromise.findMany({ where: { customerKey: { in: ownKeysOf(customer) } } }),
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

  const trackIds = progress.map((one) => one.trackId).filter(Boolean);
  const [events, uploads, work, tracks, failures, marked] = await Promise.all([
    db.consultingPolicyJourneyEvent.findMany({
      where: { ...where, bucketKey: { in: rows.map((one) => one.bucketKey) }, journeyId: { in: rows.map((one) => one.id) } },
    }),
    db.upload.findMany({ where: { id: { in: files.flatMap((one) => one.attached.map((file) => file.id)) } }, select: { id: true, createdAt: true } }),
    db.policyTrackStepRecord.findMany({ where: { trackId: { in: trackIds } } }),
    db.policyTrack.findMany({ where: { id: { in: trackIds } }, select: { id: true, stepGroups: true } }),
    db.customerOutcomeFailure.findMany({ where: { outcomeId: { in: ownOutcomes.map((one) => one.id) } } }),
    docLines(customer, bucketKey, docRows, request.docs),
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
  const rowEvents = caseEvents.filter((event) => event.journeyId === row?.id);
  const undoable = row && request.saves && undoableId(rowEvents, row, request, versions, hiddenIds);

  const readings = readingRows.filter((reading) => isOwnReading(reading, customer));
  const linkedHere = linkedReadings(caseEvents);
  // 한 정책에서 떼었어도 다른 정책에 붙어 있을 수 있어 정책마다 따로 본다.
  const linkedAnywhere = new Set(
    [...new Set(rows.map((one) => one.bucketKey))].flatMap((key) => {
      const ids = new Set(rows.filter((one) => one.bucketKey === key).map((one) => one.id));
      return [...linkedReadings(events.filter((event) => ids.has(event.journeyId))).keys()];
    }),
  );
  const transcribedLater = (call: ReadingRow) =>
    call.sourceKind === "channeltalk"
      ? readings.find((other) => other.sourceKind === "tiro" && other.status === "done" && sameCall(other, call))
      : undefined;
  const alreadyLinked = (reading: ReadingRow) =>
    linkedAnywhere.has(reading.id) ||
    readings.some((call) => linkedAnywhere.has(call.id) && transcribedLater(call)?.id === reading.id);
  /** 같은 통화를 읽은 줄. 보일 줄이 앞선다. */
  const sameCallAs = (shows: ReadingRow) => [shows, ...readings.filter((call) => transcribedLater(call)?.id === shows.id)];
  /** 그 통화의 약속. 같은 말은 한 번만 싣고, 사람이 닫은 줄이 있으면 그 줄이다. */
  const promisesOf = (shows: ReadingRow) => {
    const found = sameCallAs(shows)
      .flatMap((call) => promiseRows.filter((one) => one.sourceKind === call.sourceKind && one.sourceId === call.sourceId))
      .sort((a, b) => Number(Boolean(b.markedState)) - Number(Boolean(a.markedState)));
    return found.filter((one, index) => found.findIndex((other) => other.quoteHash === one.quoteHash) === index);
  };

  const linked = readings.flatMap((reading) => {
    const link = linkedHere.get(reading.id);
    if (!link) return [];
    const shows = transcribedLater(reading) ?? reading;
    return [{ reading, link, shows, calls: [shows, reading, ...sameCallAs(shows)] }];
  });
  const suggested = readings
    .filter(
      (reading) => request.saves && reading.status === "done" && !alreadyLinked(reading) && !transcribedLater(reading) && onlyPolicyOf(reading, rows) === bucketKey,
    )
    .sort((a, b) => a.calledAt.getTime() - b.calledAt.getTime());
  const unplaced = readings.filter(
    (reading) => reading.status === "done" && !alreadyLinked(reading) && !transcribedLater(reading) && !onlyPolicyOf(reading, rows),
  );
  const heard = [...linked.flatMap(({ calls }) => calls), ...[...suggested, ...unplaced].flatMap(sameCallAs)];
  const sources = new Map(heard.filter(isCall).map((reading) => [sourceKey(reading), sourceOf(reading)]));
  const lengths = (await request.callSeconds?.([...sources.values()])) ?? new Map<string, number>();
  /** 앞선 줄에 길이가 없으면 다음 줄의 것이다. */
  const secondsOf = (calls: ReadingRow[]) => {
    const seconds = calls.map((call) => lengths.get(sourceKey(call))).find((one) => one !== undefined);
    return seconds !== undefined && { seconds };
  };
  const quoteOf = (reading: ReadingRow) => {
    const quote = seesMemo && row ? stagesNaming(reading, row.title)[0]?.quote : undefined;
    return quote !== undefined && { quote };
  };

  const lines: HistoryLine[] = [
    ...(row ? [{ kind: "found" as const, id: `found:${row.id}`, at: row.firstSeenAt, byName: "", canUndo: false }] : []),
    ...eventLines({ events: caseEvents, reviews: shownReviews, outcomes: ownOutcomes, failures, hiddenIds, seesMemo, undoable }),
    ...linked.map(({ reading, link, shows, calls }): HistoryLine => {
      const { id, calledAt: at, calledOn } = reading;
      return {
        kind: "reading",
        id,
        at,
        byName: link.byName,
        ...sourceOf(reading),
        calledOn,
        shows: sourceOf(shows),
        ...quoteOf(shows),
        ...secondsOf(calls),
        canUndo: false,
      };
    }),
    ...outcomeLines({ files, events: caseEvents, uploadedAt, seesMemo }),
    ...marked,
    ...workLines(work, tracks, seesMemo),
  ];
  lines.sort((a, b) => a.at.getTime() - b.at.getTime());

  // 신청하고 결과를 기다리는 건도 다시 연락할 날이 남는다.
  const open = row && (openPlaceOf(row) !== null || placeOf({ ...row, reviewed: false }) === "applied");
  const followAt = open ? row.followUpAt : null;
  const ahead: AheadLine[] = [];
  if (followAt) {
    const wrote = movesOf(rowEvents)
      .filter((event) => beforeOf(event)?.followUpAt !== followAt.toISOString())
      .at(-1);
    ahead.push({ kind: "follow", id: "follow", on: kstDateKey(followAt), byName: wrote?.byName ?? "" });
  }
  // 약속의 말은 덧붙인 글처럼 볼 수 있는 사람에게만 싣는다.
  if (seesMemo) {
    for (const one of [...new Set(linked.map(({ shows }) => shows))].flatMap(promisesOf)) {
      const { id, dueDate, what, by, sourceKind, madeOn } = one;
      if (dueDate && promiseState(one) === "open") ahead.push({ kind: "promise", id, on: dueDate, what, by, sourceKind, madeOn, byName: "" });
    }
  }
  ahead.sort((a, b) => a.on.localeCompare(b.on));

  const unsorted: UnsortedLine[] = [
    ...unplaced.flatMap((reading): UnsortedLine[] => [
      { kind: "reading", id: reading.id, at: reading.calledAt, sourceKind: reading.sourceKind, ...secondsOf(sameCallAs(reading)) },
      ...(seesMemo ? promisesOf(reading).map(({ id, madeAt: at, what }) => ({ kind: "promise" as const, id, at, what })) : []),
    ]),
    ...(request.otherContacts ?? []).map(({ id, at, text }) => ({ kind: "contact" as const, id, at, text })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    lines: lines.slice(-LINE_LIMIT),
    suggested: suggested.map((reading) => ({
      ...sourceOf(reading),
      at: reading.calledAt,
      calledOn: reading.calledOn,
      ...quoteOf(reading),
      ...secondsOf(sameCallAs(reading)),
    })),
    ahead,
    unsorted: unsorted.slice(0, UNSORTED_LIMIT),
    unsortedCount: unsorted.length,
    ...(request.contactsNote && { contactsNote: request.contactsNote }),
    truncated: lines.length > LINE_LIMIT,
  };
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
 * 작업판에서 본인이 한 것이고, 그 뒤 단계 줄과 함께 고친 줄이 그대로다. 볼 수 없는 성과 줄이 걸린 저장이나
 * 바꿀 수 없는 「정책별 고객사」 표시를 함께 되돌릴 저장에는 붙이지 않는다.
 */
function undoableId(
  events: readonly LoggedEvent[],
  row: JourneyCaseRow,
  request: Pick<JourneyHistoryRequest, "viewer" | "savesOutcome" | "mayMark">,
  versions: Versions,
  hiddenIds: ReadonlySet<string>,
): string | undefined {
  const last = liveEvents(events)
    .filter((event) => event.action !== "gone" && !isReadingLink(event))
    .sort(bySave)
    .at(-1);
  if (!last) return undefined;
  const before = beforeOf(last);
  const saved = savedAlongOf(last);
  // 고객사 연락 상태를 함께 적지 않은 저장은 다른 화면의 것이다.
  if (!before || !saved?.company || saved.version !== row.version) return undefined;
  // 신청 줄만 바꾼 저장은 함께 고친 줄에 성과 줄이 없어 기록의 근거로 가린다.
  if (last.refKind === "outcome" && hiddenIds.has(last.refId!)) return undefined;
  const allowed = saved.sides.every(
    (side) => (request.savesOutcome || (side.on !== "outcome" && side.on !== "failure" && side.on !== "funding")) && isUntouched(side, versions),
  );
  const marked =
    (saved.sides.every((side) => side.on !== "dismiss") || request.mayMark("dismiss")) &&
    (isProductKey(row.bucketKey) || !progressAfterUndo(fieldsFrom(before), row, last.at) || request.mayMark("progress"));
  return savedBy(last, request.viewer) && allowed && marked ? last.id : undefined;
}
