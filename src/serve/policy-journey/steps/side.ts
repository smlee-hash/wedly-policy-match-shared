/** 단계를 옮기지 않는 저장 — 돌아보기, 통화 · 메일 붙이기와 떼기, 확인 띠 물음 닫기(NO.1092). */
import {
  badInput,
  changedFirst,
  NOTHING,
  refuse,
  type ActionOf,
  type ActionStep,
  type JourneyCase,
  type JourneyCaseRow,
  type JourneyContext,
} from "../action-types";
import type { BlockerKind, ReadingKind } from "../codes";
import { withDismissed, withoutDismissed } from "../dismissed-keys";
import { ofJourney, type LoggedEvent, type OfJourney } from "../event-log";
import type { Json } from "../fields";
import { linkedTo } from "../linked";
import { isOwnReading, linkedReadings, type ReadingRow } from "../readings";
import { writeReadingLink, writeSuggestDismissed, type JourneyWriteDb, type SuggestWriteDb } from "../write";
import { changeFor, planned } from "./plan";

interface ReviewText {
  blockerKinds: BlockerKind[];
  blockerNote: string;
  solvedNote: string;
  tip: string;
  authorId: string;
  authorName: string;
}

interface NewReview extends ReviewText {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
  outcomeId: string | null;
}

interface SideReadDb {
  consultingCallReading: { findMany(args: { where: { sourceKind: string; sourceId: string } }): PromiseLike<ReadingRow[]> };
  consultingPolicyJourneyEvent: { findMany(args: { where: OfJourney }): PromiseLike<LoggedEvent[]> };
  consultingPolicyReview: {
    updateMany(args: { where: { id: string; version: number }; data: ReviewText & { version: number } }): PromiseLike<{ count: number }>;
    createManyAndReturn(args: { data: NewReview[]; skipDuplicates: true; select: { id: true } }): PromiseLike<Array<{ id: string }>>;
  };
}

export type SideDb = SideReadDb & SuggestWriteDb & Pick<JourneyWriteDb, "consultingPolicyJourneyEvent" | "auditLog">;

export async function sideStep(
  tx: SideDb,
  found: JourneyCase,
  action: ActionOf<"review" | "link" | "unlink" | "dismiss-suggestion">,
  ctx: JourneyContext,
): Promise<ActionStep> {
  if (action.action === "review") return writeReview(tx, found, action, ctx);

  const { row } = found;
  if (!row) throw badInput("아직 기록이 없는 정책입니다. 안내나 신청을 먼저 저장해 주세요.");
  if (action.action === "dismiss-suggestion") {
    const change = action.off ? withoutDismissed : withDismissed;
    await writeSuggestDismissed(tx, row.id, change(row.suggestDismissed, action.key));
  } else {
    await setReadingLink(tx, row, action, ctx);
  }
  return NOTHING;
}

const SOURCE_NAMES: Record<ReadingKind, string> = { tiro: "통화", channeltalk: "통화", email: "메일", linktalk: "카카오톡" };

/** 이미 붙어 있는 것을 또 붙이거나 안 붙은 것을 떼면 아무 줄도 남기지 않는다. */
async function setReadingLink(
  tx: SideDb,
  row: JourneyCaseRow,
  { action, sourceKind, sourceId }: ActionOf<"link" | "unlink">,
  { customer, actor, now }: JourneyContext,
): Promise<void> {
  const [reading] = await tx.consultingCallReading.findMany({ where: { sourceKind, sourceId } });
  if (!reading || !isOwnReading(reading, customer)) throw refuse(404, "NOT_FOUND", "통화 · 메일 기록을 찾을 수 없습니다.");

  const events = await tx.consultingPolicyJourneyEvent.findMany({ where: ofJourney(customer, row) });
  if (linkedReadings(events).has(reading.id) === (action === "link")) return;

  const [, month, day] = reading.calledOn.split("-").map(Number);
  const note = `${SOURCE_NAMES[sourceKind]} ${month}월 ${day}일`;
  await writeReadingLink(tx, row, { action, ref: { kind: "reading", id: reading.id }, note }, { actor, at: now });
}

/** 화면이 읽은 돌아보기의 판 번호가 다르면(없던 것이 생긴 것도) 덮어쓰지 않는다. */
async function writeReview(tx: SideDb, found: JourneyCase, action: ActionOf<"review">, ctx: JourneyContext): Promise<ActionStep> {
  const moves = planned(found, { action: "review" });
  const { review } = found;
  if ((review?.version ?? null) !== action.reviewVersion) throw changedFirst();

  const { blockerKinds, blockerNote, solvedNote, tip } = action;
  const text = { blockerKinds, blockerNote, solvedNote, tip, authorId: ctx.accountId, authorName: ctx.actor.name };
  const saved = review ? await updateReview(tx, review, text) : await createReview(tx, found, text);
  return {
    moves: moves.map((move) => ({ ...move, note: review ? "돌아보기 고침" : "돌아보기 남김" })),
    change: changeFor(found, moves, ctx),
    sides: [{ on: "review", ...saved }],
    outcomeIds: [],
  };
}

async function updateReview(tx: SideDb, review: NonNullable<JourneyCase["review"]>, text: ReviewText) {
  const { id } = review;
  const version = review.version + 1;
  const { count } = await tx.consultingPolicyReview.updateMany({ where: { id, version: review.version }, data: { ...text, version } });
  if (count !== 1) throw changedFirst();
  const { blockerNote, solvedNote, tip, authorId, authorName } = review;
  return { id, version, before: { blockerKinds: review.blockerKinds as Json[], blockerNote, solvedNote, tip, authorId, authorName } };
}

/** 돌아보기는 끝난 건에만 적으므로 단계 줄이 있다. */
async function createReview(tx: SideDb, found: JourneyCase, text: ReviewText) {
  const { customerKey, ownerName, bucketKey, attempt } = found.row!;
  const outcome = linkedTo(found.outcomes, attempt).at(-1);
  const [made] = await tx.consultingPolicyReview.createManyAndReturn({
    data: [{ customerKey, ownerName, bucketKey, attempt, outcomeId: outcome?.id ?? null, ...text }],
    skipDuplicates: true,
    select: { id: true },
  });
  if (!made) throw changedFirst();
  return { id: made.id, version: 1, before: null };
}
