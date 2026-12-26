/** 다시 도전 · 이 단계로 되돌리기 · 되돌리기. */
import {
  CustomerOutcomeError,
  deleteOutcome,
  restoreOutcome,
  restoreOutcomeFields,
  undoFailure,
  unlinkOutcome,
  type FailureUndoDb,
  type OutcomeActor,
  type OutcomeDb,
  type OutcomeStoredRow,
} from "../../customer-outcome/store";
import { writeGuideDocMarks, type GuideDocsWriteDb } from "../../policy-deadline/guide-db";
import { journeyOwnerName } from "../../policy-deadline/owner-name";
import { DeadlineProgressError } from "../../policy-deadline/progress";
import type { StoredDocMark } from "../../policy-deadline/types";
import {
  refuse,
  type ActionOf,
  type ActionStep,
  type JourneyCase,
  type JourneyCaseRow,
  type JourneyContext,
  type ProgressChange,
  type SideEffect,
} from "../action-types";
import { linkKeyOf, withDismissed } from "../dismissed-keys";
import { beforeOf, ofJourney, sameSave, savedAlongOf, savedBy, type LoggedEvent, type OfJourney } from "../event-log";
import { fieldsFrom, type JourneyFields } from "../fields";
import { undoFunding, type FundingDb } from "../funding";
import { linkedTo, requireKinds } from "../linked";
import { takeBackQuestion, type QuestionWriteDb } from "../question";
import { placeOf, type JourneyStage } from "../rules";
import { writeSuggestDismissed, type SuggestWriteDb } from "../write";
import { restoreDismissal, setDismissal, type DismissDb } from "./dismissal";
import { changeFor, planned } from "./plan";

type ReviewText = NonNullable<Extract<SideEffect, { on: "review" }>["before"]>;
type DocBefore = Extract<SideEffect, { on: "docs" }>["before"][number];

type NotedEvent = LoggedEvent & { note: string };

interface EventReadDb {
  consultingPolicyJourneyEvent: { findMany(args: { where: OfJourney }): PromiseLike<NotedEvent[]> };
}

interface ReviewUndoDb {
  consultingPolicyReview: {
    updateMany(args: { where: { id: string; version: number }; data: ReviewText & { version: number } }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: { id: string; version: number } }): PromiseLike<{ count: number }>;
  };
}

export type BackDb = EventReadDb &
  ReviewUndoDb &
  OutcomeDb &
  FailureUndoDb &
  FundingDb &
  DismissDb &
  GuideDocsWriteDb &
  QuestionWriteDb &
  SuggestWriteDb;

export async function backStep(tx: BackDb, found: JourneyCase, action: ActionOf<"retry" | "rewind" | "undo">, ctx: JourneyContext): Promise<ActionStep> {
  switch (action.action) {
    case "retry":
      return retry(tx, found, action, ctx);
    case "rewind":
      return rewind(tx, found, action, ctx);
    case "undo":
      return undo(tx, found, action, ctx);
  }
}

async function retry(tx: BackDb, found: JourneyCase, action: ActionOf<"retry">, ctx: JourneyContext): Promise<ActionStep> {
  const moves = planned(found, { action: "retry" }).map((move) => ({ ...move, note: "다시 도전하기로 함", memo: action.reason }));
  return {
    moves,
    change: changeFor(found, moves, ctx, { reason: action.reason }),
    sides: await setDismissal(tx, found, null, ctx),
    outcomeIds: [],
    progress: { to: "start" },
  };
}

const REWIND_NOTE: Record<ActionOf<"rewind">["to"], string> = {
  found: "「안내」 단계로 되돌림",
  guided: "「고객 답」 단계로 되돌림",
  decided: "「신청」 단계로 되돌림",
};

async function rewind(tx: BackDb, found: JourneyCase, action: ActionOf<"rewind">, ctx: JourneyContext): Promise<ActionStep> {
  const moves = planned(found, action).map((move) => ({ ...move, note: REWIND_NOTE[action.to] }));
  const change = changeFor(found, moves, ctx);
  const { row } = found;
  const withdrawn = row && placeOf(found.state) === "applied" ? await withdrawOutcomes(tx, row, found.outcomes, ctx) : { sides: [], outcomeIds: [] };
  const goErased = row?.decision === "go" && change.decision === null;
  return {
    moves,
    change,
    sides: [...withdrawn.sides, ...(await setDismissal(tx, found, null, ctx))],
    outcomeIds: withdrawn.outcomeIds,
    progress: goErased && row.decidedAt ? { to: "cancel", since: row.decidedAt } : undefined,
  };
}

const outcomeActorOf = (ctx: JourneyContext): OutcomeActor => ({ id: ctx.accountId, name: ctx.actor.name, app: ctx.app });

/** 이번 도전에 이어진 성과 줄을 뺀다. 신청이 만든 그대로면 지우고, 아니면 잇기만 푼다. */
async function withdrawOutcomes(
  tx: BackDb,
  row: JourneyCaseRow,
  outcomes: OutcomeStoredRow[],
  ctx: JourneyContext,
): Promise<{ sides: SideEffect[]; outcomeIds: string[] }> {
  if (!ctx.may.saveOutcome) throw refuse(403, "FORBIDDEN", "성과를 저장할 권한이 없어 신청을 되돌릴 수 없습니다.");
  const live = linkedTo(outcomes, row.attempt);
  requireKinds(ctx, live);
  const events = await tx.consultingPolicyJourneyEvent.findMany({ where: ofJourney(ctx.customer, row) });
  const applies = events.filter((event) => event.action === "apply").map((event) => savedAlongOf(event)?.sides ?? []);
  const actor = outcomeActorOf(ctx);
  const sides: SideEffect[] = [];
  const unlinked: string[] = [];
  for (const { id, version, bucketKey, bucketAttempt } of live) {
    const made = applies.find((save) => save.some((side) => side.on === "outcome" && side.did === "create" && side.id === id && side.version === version));
    const funding = await tx.consultingFunding.findUnique({ where: { outcomeId: id } });
    const wrote = funding && made?.find((side) => side.on === "funding" && side.id === funding.id && side.version === funding.version);
    // 그 신청이 만들거나 잇지 않았거나 그 뒤에 고친 신청 줄이 있으면 성과 줄을 지우지 않는다. 지우면 그 줄이 갈 곳을 잃는다.
    const undoable = wrote?.on === "funding" && (wrote.before === null || wrote.before.outcomeId === null) ? wrote : null;
    const kept = funding && !undoable;
    if (!made || kept) {
      const saved = await unlinkOutcome(tx, id, version, actor);
      sides.push({ on: "outcome", id, version: saved.version, did: "link", before: { bucketKey, bucketAttempt } });
      unlinked.push(id);
      continue;
    }
    await deleteOutcome(tx, id, { version }, actor);
    sides.push({ on: "outcome", id, version: version + 1, did: "delete" });
    if (funding && undoable) {
      await undoFunding(tx, undoable, ctx);
      const back = undoable.before === null ? { before: null, closedFrom: id } : { before: { receiptNo: funding.receiptNo, outcomeId: id } };
      sides.push({ on: "funding", id: funding.id, version: funding.version + 1, ...back });
    }
  }
  if (unlinked.length > 0) {
    // 푼 줄을 확인 띠가 곧바로 다시 잇자고 묻지 않게 한다.
    const dismissed = unlinked.reduce((value, id) => withDismissed(value, linkKeyOf(id)), row.suggestDismissed);
    await writeSuggestDismissed(tx, row.id, dismissed);
    sides.push({ on: "suggest", before: row.suggestDismissed });
  }
  return { sides, outcomeIds: live.map((one) => one.id) };
}

/** 함께 바꾼 것이 가리키는 성과 줄. */
const outcomeOf = (side: SideEffect): string[] => {
  if (side.on === "outcome") return [side.id];
  return side.on === "failure" ? [side.outcomeId] : [];
};

const changedSince = (): DeadlineProgressError => refuse(409, "CONFLICT", "그 뒤에 바뀐 내용이 있어 되돌릴 수 없습니다.");

/** 함께 바꾼 것을 남기지 않는 화면 가운데 되돌리는 자리가 따로 있는 곳. */
const ELSEWHERE: Partial<Record<string, string>> = {
  "feedback-card": "AI 피드백에서 되돌려 주세요.",
  "outcome-tab": "성과 탭에서 바꾼 기록은 성과 탭에서 고쳐 주세요.",
};

async function undo(tx: BackDb, found: JourneyCase, action: ActionOf<"undo">, ctx: JourneyContext): Promise<ActionStep> {
  const { row } = found;
  const events = row ? await tx.consultingPolicyJourneyEvent.findMany({ where: ofJourney(ctx.customer, row) }) : [];
  const event = events.find((one) => one.id === action.eventId);
  if (!row || !event) throw refuse(404, "NOT_FOUND", "되돌릴 기록을 찾을 수 없습니다.");
  const before = beforeOf(event);
  const saved = savedAlongOf(event);
  // 한 저장의 줄은 앞 값과 판 번호가 같아, 판 번호가 지금과 같으면 마지막 저장이다.
  if (!before || !saved || event.action === "undo" || saved.version !== row.version) throw changedSince();
  // 고객사 연락 상태는 작업판 통로만 남긴다. 없으면 다른 화면의 저장이라 무엇을 함께 바꿨는지 모른다.
  const elsewhere = saved.company ? undefined : ELSEWHERE[event.via];
  if (elsewhere) throw refuse(409, "CONFLICT", elsewhere);
  if (!savedBy(event, ctx.actor)) throw changedSince();
  if (!saved.company) throw refuse(409, "CONFLICT", "저장한 화면에서 고쳐 주세요.");
  if (!ctx.may.saveOutcome && saved.sides.some((side) => side.on === "outcome" || side.on === "failure" || side.on === "funding")) {
    throw refuse(403, "FORBIDDEN", "성과를 저장할 권한이 없어 되돌릴 수 없습니다.");
  }
  // 신청 줄만 고친 저장은 성과 줄을 기록의 근거로만 가리킨다. 정책에서 이미 푼 줄은 읽은 건에 없어 번호로 읽는다.
  const basis = event.refKind === "outcome" && event.refId ? [event.refId] : [];
  const ids = new Set([...saved.sides.flatMap(outcomeOf), ...basis]);
  const touched = await Promise.all([...ids].map((id) => tx.customerOutcome.findUnique({ where: { id } })));
  requireKinds(ctx, touched.flatMap((one) => (one ? [one] : [])));

  try {
    for (const side of [...saved.sides].reverse()) await revert(tx, found, row, side, ctx);
  } catch (error) {
    // 함께 바꾼 줄을 그 뒤에 고치거나 지웠으면 표마다 다른 409 · 404 가 난다.
    const stale = (error instanceof CustomerOutcomeError || error instanceof DeadlineProgressError) && (error.status === 409 || error.status === 404);
    throw stale ? changedSince() : error;
  }

  const fields = fieldsFrom(before);
  return {
    moves: [
      {
        action: "undo",
        from: row.stage as JourneyStage,
        to: fields.stage as JourneyStage,
        ref: { kind: "event", id: action.eventId },
        note: undoNote(events, event),
      },
    ],
    change: fields,
    sides: [],
    undone: saved.sides,
    // 신청 줄만 고친 저장도 앱이 그 성과 줄의 카드 할 일을 다시 맞춰야 한다.
    outcomeIds: [...new Set([...saved.sides.flatMap((side) => (side.on === "outcome" ? [side.id] : [])), ...basis])],
    progress: progressAfterUndo(fields, row, event.at),
  };
}

/** 글에 동작 이름이 없는 이동 — 되돌림 글에는 이름을 적는다. */
const LATER_NAMES: Record<string, string> = { delay: "미룸", stuck: "막힘" };

/** 되돌린 저장의 마지막 이동에 적은 글. 「 · 」 뒤의 설명은 뺀다. */
function undoNote(events: NotedEvent[], event: NotedEvent): string {
  const [last] = sameSave(events, event).sort((a, b) => b.seq - a.seq);
  const undone = LATER_NAMES[last.action] ?? last.note.split(" · ")[0];
  return undone ? `${undone} 되돌림` : "저장한 것을 되돌림";
}

/** 저장이 만든 진행 표시는 거두고, 지운 표시는 다시 남긴다. */
export function progressAfterUndo(fields: JourneyFields, row: JourneyCaseRow, savedAt: Date): ProgressChange | undefined {
  const madeGo = row.decision === "go" && (fields.decision !== "go" || fields.decidedAt?.getTime() !== row.decidedAt?.getTime());
  if (madeGo) return { to: "cancel", since: savedAt };
  return fields.decision === "go" && row.decision !== "go" ? { to: "start" } : undefined;
}

async function revert(tx: BackDb, found: JourneyCase, row: JourneyCaseRow, side: SideEffect, ctx: JourneyContext): Promise<unknown> {
  switch (side.on) {
    case "outcome":
      if ("before" in side) return restoreOutcomeFields(tx, side.id, side.version, side.before, outcomeActorOf(ctx));
      if (side.did === "create") return deleteOutcome(tx, side.id, { version: side.version }, outcomeActorOf(ctx));
      return restoreOutcome(tx, side.id, side.version, outcomeActorOf(ctx));
    case "failure":
      return undoFailure(tx, side, outcomeActorOf(ctx));
    case "funding":
      return undoFunding(tx, side, ctx);
    case "review": {
      const where = { id: side.id, version: side.version };
      const { count } =
        side.before === null
          ? await tx.consultingPolicyReview.deleteMany({ where })
          : await tx.consultingPolicyReview.updateMany({ where, data: { ...side.before, version: side.version + 1 } });
      if (count !== 1) throw changedSince();
      return;
    }
    case "dismiss":
      return restoreDismissal(tx, { customer: ctx.customer, bucketKey: found.journey.bucketKey }, side);
    case "docs":
      // 서류마다 앞 표시가 달라 하나씩 쓴다.
      for (const mark of side.before) await writeGuideDocMarks(tx, [docMarkOf(mark, found.journey.bucketKey, ctx)]);
      return;
    case "question":
      return takeBackQuestion(tx, side.id, ctx.now);
    case "suggest":
      return writeSuggestDismissed(tx, row.id, side.before);
  }
}

/** 표시한 적이 없던 서류는 줄을 지우지 않고 「없음」으로 둔다. */
function docMarkOf({ docKey, state, updatedBy, updatedAt }: DocBefore, bucketKey: string, ctx: JourneyContext): StoredDocMark {
  const { customerKey, companyName } = ctx.customer;
  const place = { customerKey, ownerName: journeyOwnerName(customerKey, companyName), bucketKey, docKey };
  if (state === null) return { ...place, state: "none", updatedBy: ctx.actor.name, updatedAt: ctx.now };
  return { ...place, state: state as StoredDocMark["state"], updatedBy, updatedAt: new Date(updatedAt) };
}
