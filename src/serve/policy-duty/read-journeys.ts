/** 할 일의 정책 사실(NO.1092) — 읽어 둔 단계 줄에 돌아보기와 잇지 않은 신청 기록을 붙인다. */
import type { IsDayOff } from "../policy-deadline/business-days";
import { isRetryDay, promisedDayOf } from "../policy-deadline/daily-plan";
import { planPolicyOf } from "../policy-deadline/guide-day";
import { byCustomerKey, keysOf, type GuideLoaded } from "../policy-deadline/guide-load";
import type { GuideStageRow } from "../policy-deadline/guide-types";
import type { DeadlineBucket } from "../policy-deadline/types";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import { BLOCK_WHYS } from "../policy-journey/codes";
import { isDismissed, linkKeyOf } from "../policy-journey/dismissed-keys";
import { movesOf, type LoggedEvent } from "../policy-journey/event-log";
import { attemptOf, linkOffers } from "../policy-journey/linked";
import { filesOf, newFileOf } from "../policy-journey/proof";
import { stuckText } from "../policy-journey/read";
import { openPlaceOf } from "../policy-journey/rules";
import { caseFitOf, judgedOf, type LoadFits } from "../policy-work/no-fits";
import type { JourneyFact } from "./facts";
import { ASKED_NOTE, CALLBACK_NOTE, type AddedOnReader, type DutyCompany, type PartReader } from "./load-context";
import { pickedTimeOf, stampedTime } from "./next-at";
import type { MarkReader, StoredMarkRow } from "./read-contact";
import type { SavedOutcome, outcomeRows } from "./read-money";
import { isBlockReason, type BlockReason } from "./types";

interface ReviewRecord {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
}

type LaterEvent = LoggedEvent & { memo: string };

type Ids = { where: { id: { in: string[] } } };

export interface JourneyReadDb {
  consultingPolicyJourney: {
    findMany(
      args: Ids & { select: { id: true; appliedRef: true; suggestDismissed: true } },
    ): PromiseLike<{ id: string; appliedRef: string; suggestDismissed: string }[]>;
  };
  upload: { findMany(args: Ids & { select: { id: true; createdAt: true } }): PromiseLike<{ id: string; createdAt: Date }[]> };
  consultingPolicyJourneyEvent: {
    findMany(args: {
      where: { customerKey: { in: string[] }; bucketKey: { in: string[] }; journeyId: { in: string[] } };
      select: { [K in keyof LaterEvent]: true };
    }): PromiseLike<LaterEvent[]>;
  };
  consultingPolicyReview: {
    findMany(args: {
      where: { customerKey: { in: string[] } };
      select: { customerKey: true; ownerName: true; bucketKey: true; attempt: true };
    }): PromiseLike<ReviewRecord[]>;
  };
}

/** 「고용 · 인력」에는 훈련과 근로환경 사업도 있다. 사람을 뽑아 일정 기간 고용하면 받는 돈만 고른다. */
const HIRING = /채용|일자리|고용\s*(?:촉진|창출|증대)/;
const paysOf = ({ category, title }: DeadlineBucket): JourneyFact["pays"] =>
  category === "정책자금" ? "loan" : category === "고용·인력" && HIRING.test(title) ? "hire" : "grant";

const titleOf = (row: GuideStageRow, { buckets }: GuideLoaded): string => buckets.get(row.bucketKey)?.title ?? row.title;

/** 따로 정한 날이 없는 답 대기 줄은 고객과 잡은 날에 답을 받는다. 그 뒤에 안내했거나 답을 들었으면 지난 약속이다. */
function followUpOnOf(row: GuideStageRow, promised: string | null): string | null {
  if (row.followUpAt) return kstDateKey(row.followUpAt);
  const place = openPlaceOf(row);
  if (promised === null || (place !== "guided" && place !== "hold")) return null;
  const spokenAt = row.decidedAt ?? row.guidedAt;
  return spokenAt && kstDateKey(spokenAt) > promised ? null : promised;
}

/** 단계 줄마다의 접수 마감과 「다시 볼 날」. */
function datedStages({ stateRow, company, stages, buckets }: GuideLoaded) {
  const on = (stateRow.stored ?? stateRow.state).nextContact;
  const rows = [...stages.values()];
  // 판정 목록에서 빠진 줄의 날도 정책의 날이다.
  const staged = rows.some((row) => openPlaceOf(row) !== null && row.followUpAt && kstDateKey(row.followUpAt) === on);
  const promised = staged ? null : promisedDayOf(on, company.matches.map(planPolicyOf));
  const dismissed = new Set(company.matches.filter((match) => match.dismissed).map((match) => match.bucket.bucketKey));
  return rows.map((row) => {
    const bucket = buckets.get(row.bucketKey);
    return {
      row,
      applyEnd: bucket ? bucket.applyEnd && kstDateKey(bucket.applyEnd) : row.applyEnd,
      followUpOn: followUpOnOf(row, dismissed.has(row.bucketKey) ? null : promised),
    };
  });
}

/** 고객과 잡은 날에 뜨는 정책 줄이 있는가 — 있으면 같은 날의 약속 줄을 더하지 않는다. */
export function shownByPolicy(loaded: GuideLoaded, on: string, today: string): boolean {
  return datedStages(loaded).some(({ row, applyEnd, followUpOn }) => {
    const place = openPlaceOf(row);
    if (followUpOn !== on || place === null || (applyEnd !== null && applyEnd < today)) return false;
    // 신청 줄은 판정 목록에서 빠진 정책도 낸다.
    return place === "go" || row.goneAt === null;
  });
}

/** 다시 볼 날을 정한 줄의 기록만, 줄마다 모아 읽는다. */
async function laterEvents(db: JourneyReadDb, companies: readonly DutyCompany[]): Promise<Map<string, LaterEvent[]>> {
  const waiting = companies.flatMap((company) =>
    [...company.loaded.stages.values()].filter((row) => row.followUpAt !== null).map((row) => ({ row, keys: keysOf(company.row) })),
  );
  if (waiting.length === 0) return new Map();
  const inOnly = (values: string[]) => ({ in: [...new Set(values)] });
  const events = await db.consultingPolicyJourneyEvent.findMany({
    // 줄 번호에는 색인이 없어 고객과 정책으로 먼저 좁힌다.
    where: {
      customerKey: inOnly(waiting.flatMap(({ keys }) => keys)),
      bucketKey: inOnly(waiting.map(({ row }) => row.bucketKey)),
      journeyId: inOnly(waiting.map(({ row }) => row.id)),
    },
    select: {
      id: true,
      journeyId: true,
      bucketKey: true,
      attempt: true,
      at: true,
      seq: true,
      action: true,
      fromStage: true,
      toStage: true,
      decision: true,
      before: true,
      via: true,
      byUserId: true,
      byName: true,
      refKind: true,
      refId: true,
      memo: true,
    },
  });
  const grouped = new Map<string, LaterEvent[]>();
  for (const event of events) {
    const own = grouped.get(event.journeyId);
    if (own) own.push(event);
    else grouped.set(event.journeyId, [event]);
  }
  return grouped;
}

/** 심사를 기다리는 줄의 성과 기록. 파일이 없으면 새 파일도 없다. */
function awaitingOf(row: GuideStageRow, saved: readonly SavedOutcome[]): SavedOutcome | null {
  if (row.stage !== "applied") return null;
  const [outcome] = saved
    .filter((o) => o.bucketKey === row.bucketKey && attemptOf(o) === row.attempt)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return outcome?.stage === "applied" && filesOf(outcome).length > 0 ? outcome : null;
}

/** 줄마다 아직 「아니요」로 닫지 않은 물음 — 이을 신청 기록과, 접수증보다 나중에 올린 파일의 때. */
async function openAsks(
  db: JourneyReadDb,
  companies: readonly DutyCompany[],
  saved: ReadonlyMap<string, readonly SavedOutcome[]>,
): Promise<Map<string, { linkHint: string | null; fileAt: Date | undefined }>> {
  const asked = companies.flatMap((company) => {
    const rows = [...company.loaded.stages.values()];
    const own = saved.get(company.key)!;
    const linkedOf = (row: GuideStageRow) => own.filter((one) => one.bucketKey === row.bucketKey && attemptOf(one) === row.attempt);
    const unlinked = own.filter((one) => !one.bucketKey);
    const offers = linkOffers(rows, unlinked, (row) => linkedOf(row).length > 0);
    return rows.flatMap((row) => {
      const linkable = offers.get(row.bucketKey) ?? [];
      const outcome = awaitingOf(row, own);
      return outcome || linkable.length > 0 ? [{ id: row.id, linkable, outcome }] : [];
    });
  });
  if (asked.length === 0) return new Map();
  const fileIds = [...new Set(asked.flatMap(({ outcome }) => (outcome ? filesOf(outcome).map((file) => file.id) : [])))];
  const [rows, uploads] = await Promise.all([
    db.consultingPolicyJourney.findMany({
      where: { id: { in: asked.map(({ id }) => id) } },
      select: { id: true, appliedRef: true, suggestDismissed: true },
    }),
    fileIds.length === 0 ? [] : db.upload.findMany({ where: { id: { in: fileIds } }, select: { id: true, createdAt: true } }),
  ]);
  const stored = new Map(rows.map((row) => [row.id, row]));
  const uploadedAt = new Map(uploads.map((upload) => [upload.id, upload.createdAt]));
  return new Map(
    asked.flatMap(({ id, linkable, outcome }) => {
      const row = stored.get(id);
      if (!row) return [];
      const link = linkable.find((one) => !isDismissed(row.suggestDismissed, linkKeyOf(one.id)));
      return [[id, { linkHint: link?.id ?? null, fileAt: outcome ? newFileOf(row, outcome, uploadedAt)?.at : undefined }] as const];
    }),
  );
}

/** 새 파일을 본 뒤에 다시 볼 날을 정했으면 그 날을 따른다. */
function newFileOn(at: Date | undefined, later: readonly LaterEvent[]): string | null {
  const last = movesOf(later).at(-1);
  return !at || (last && last.at > at) ? null : kstDateKey(at);
}

/** 다시 볼 날이 왜 생겼나 — 마지막 이동이 「전화를 안 받음」이나 「막힘」일 때만 안다. 덧붙인 메모는 싣지 않는다. */
function waitOf(events: readonly LaterEvent[]): JourneyFact["wait"] {
  const last = movesOf(events).at(-1);
  if (last?.action !== "missed" && last?.action !== "stuck") return null;
  return { kind: last.action, on: kstDateKey(last.at), why: last.action === "stuck" ? stuckText(last.memo, false).why : "" };
}

/** 고객이 다시 걸어 달라고 해서 남긴 이동인가. 단계 기록에는 미루기로 적히고 글만 다르다. */
const isCallback = ({ action, memo }: LaterEvent): boolean => action === "delay" && memo === CALLBACK_NOTE;

/** 답과 서류를 다시 부탁하고 받기로 한 날을 적은 이동인가. */
const isAsked = ({ action, memo }: LaterEvent): boolean => action === "delay" && memo === ASKED_NOTE;

/** 「다시 볼 날」이 고객과 정한 날이 아니면 누가 정했나. 따로 정한 날이 없으면 고객사의 다음 연락일이다. */
function followUpByOf({ followUpAt }: GuideStageRow, on: string | null, last: LaterEvent | undefined, { stateRow }: GuideLoaded, isDayOff: IsDayOff): JourneyFact["followUpBy"] {
  if (on === null) return undefined;
  if (followUpAt) return last?.action === "delay" && !isCallback(last) ? "delayed" : undefined;
  return isRetryDay(on, stateRow.stored ?? stateRow.state, isDayOff) ? "retry" : undefined;
}

/** 「다시 볼 날」에 고객과 정한 시각 — 정책에 정한 날이면 그 줄에, 고객과 잡은 날이면 표시에 적혀 있다. */
function followUpTimeOf({ followUpAt }: GuideStageRow, on: string | null, marks: readonly StoredMarkRow[]): string {
  if (followUpAt) return pickedTimeOf(followUpAt);
  return on === null ? "" : stampedTime(marks, on);
}

const BLOCKED_BY = new Map<string, BlockReason>(Object.entries(BLOCK_WHYS).flatMap(([reason, why]) => (isBlockReason(reason) ? [[why, reason]] : [])));

/** 고객의 말을 적은 저장 뒤로 이어진 미루기에서 — 전화를 안 받은 날 수와, 아직 풀리지 않은 막힘. */
function setbacksOf(events: readonly LaterEvent[]): Pick<JourneyFact, "missedCount" | "blocked"> {
  const moves = movesOf(events);
  const run = moves.slice(moves.findLastIndex((move) => isCallback(move) || !["missed", "stuck", "delay"].includes(move.action)) + 1);
  const missedCount = new Set(run.flatMap(({ action, at }) => (action === "missed" ? [kstDateKey(at)] : []))).size;
  const last = run.findLast(({ action }) => action !== "delay");
  const { why, memo = "" } = last?.action === "stuck" ? stuckText(last.memo, true) : { why: "" };
  const reason = BLOCKED_BY.get(why);
  return { ...(missedCount > 0 && { missedCount }), ...(reason && { blocked: { reason, memo } }) };
}

export function journeyReader(
  db: JourneyReadDb,
  outcomes: ReturnType<typeof outcomeRows>,
  marks: MarkReader,
  loadFits: LoadFits,
  addedOn?: AddedOnReader,
): PartReader<"journeys"> {
  return async (ctx) => {
    const keys = [...new Set(ctx.companies.flatMap((company) => keysOf(company.row)))];
    const reading = outcomes(ctx);
    const [reviews, later, asks, marked, fits, addedBy] = await Promise.all([
      keys.length === 0
        ? []
        : db.consultingPolicyReview.findMany({
            where: { customerKey: { in: keys } },
            select: { customerKey: true, ownerName: true, bucketKey: true, attempt: true },
          }),
      laterEvents(db, ctx.companies),
      reading.then((rows) => openAsks(db, ctx.companies, rows)),
      // 표시에는 정한 시각만 더 있다. 못 읽어도 날짜는 안다.
      marks(ctx).catch(() => null),
      // 못 읽으면 던진다. 판정을 모르는 채로 안내할 정책을 내지 않는다.
      ctx.fits ?? loadFits([...new Set(ctx.companies.flatMap((company) => company.keys))]),
      // 못 읽으면 던진다. 「할 일로 만들기」로 올린 일을 빈 결과로 삼키지 않는다.
      addedOn ? addedOn(ctx) : null,
    ]);
    const reviewsBy = byCustomerKey(reviews);
    return new Map(
      ctx.companies.map((company) => {
        const reviewed = keysOf(company.row)
          .flatMap((key) => reviewsBy.get(key) ?? [])
          .filter((review) => isOwnRow(review, company.row));
        const judged = judgedOf(company.row, fits);
        const { lastContact } = company.loaded.stateRow.stored ?? company.loaded.stateRow.state;
        const facts = datedStages(company.loaded).map(({ row, applyEnd, followUpOn }) => {
          const ask = asks.get(row.id);
          const moves = later.get(row.id) ?? [];
          const lastMove = movesOf(moves).at(-1);
          const followUpBy = followUpByOf(row, followUpOn, lastMove, company.loaded, ctx.isDayOff);
          const followUpTime = followUpTimeOf(row, followUpOn, marked?.get(company.key) ?? []);
          const bucket = company.loaded.buckets.get(row.bucketKey);
          const added = addedBy?.get(company.key)?.get(row.bucketKey);
          return {
            id: row.id,
            bucketKey: row.bucketKey,
            title: titleOf(row, company.loaded),
            attempt: row.attempt,
            version: row.version,
            stage: row.stage,
            decision: row.decision,
            result: row.result,
            guidedAt: row.guidedAt,
            decidedAt: row.decidedAt,
            retriedAt: row.retriedAt,
            appliedAt: row.appliedAt,
            reviewed: reviewed.some((r) => r.bucketKey === row.bucketKey && r.attempt === row.attempt),
            applyEnd,
            fit: caseFitOf(judged, row.bucketKey),
            gone: row.goneAt !== null,
            guideDue:
              row.dutySince && row.dueAt
                ? { on: kstDateKey(row.dueAt), at: row.urgentSince ? row.dueAt.toISOString() : null }
                : null,
            followUpOn,
            firstSeenOn: kstDateKey(row.firstSeenAt),
            closedOn: row.closedAt && kstDateKey(row.closedAt),
            linkHint: ask?.linkHint ?? null,
            newFileOn: newFileOn(ask?.fileAt, moves),
            wait: waitOf(moves),
            ...(lastMove && { laterAt: lastMove.at.getTime() }),
            ...(followUpBy && { followUpBy }),
            ...(followUpBy === "retry" && lastContact && { calledOn: lastContact }),
            ...(followUpTime && { followUpTime }),
            ...(bucket && { pays: paysOf(bucket), amount: bucket.amountText || null }),
            ...(added && { addedOn: added }),
            ...(lastMove && isAsked(lastMove) && followUpOn && { askedBy: followUpOn }),
            ...setbacksOf(moves),
          };
        });
        return [company.key, facts];
      }),
    );
  };
}
