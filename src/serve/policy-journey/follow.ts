/**
 * 성과 줄을 보고 단계 줄의 자리를 맞춘다(NO.1092). 결과의 원본은 성과 줄이고 단계 줄의 결과 칸은 그 요약이다.
 */
import { failureSummary, reasonName } from "../../customer-outcome/failure";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { keysOf } from "../policy-deadline/guide-load";
import { isOwnRow, journeyOwnerName } from "../policy-deadline/owner-name";
import { changedFirst, type JourneyCase, type JourneyCustomer } from "./action-types";
import { lockCompany, settleCompany, type CompanyDb } from "./company-after";
import { beforeOf, liveEvents, movesOf, ofJourney, savedAlongOf, type LoggedEvent, type OfJourney } from "./event-log";
import { fieldsFrom, NEW_FIELDS, NO_ANSWER, NO_APPLY, NO_RESULT, type JourneyFields } from "./fields";
import { fundingsOf, type FundingDb } from "./funding";
import { attemptOf, linkedTo } from "./linked";
import { loadCase, type CaseReadDb } from "./load-case";
import { isProofGone, lacksProof, pickProof, type ProofFunding } from "./proof";
import { placeOf, type JourneyPlace, type JourneyResult, type JourneyStage } from "./rules";
import { writeReadingLink, writeStageMoves, type JourneyActor, type JourneyWriteDb, type LoggedMove, type StageSave } from "./write";

/** 탈락 사유 줄(`CustomerOutcomeFailure`)의 칸. */
export interface FollowFailure {
  outcomeId: string;
  category: string;
  said: string;
}

type FollowEvent = LoggedEvent & { note: string };

export interface FollowInput {
  found: Pick<JourneyCase, "row" | "journey">;
  /** 이 정책에 이어진 성과 줄 — 앞 도전의 것과 지운 것도 넣는다. */
  outcomes: readonly OutcomeStoredRow[];
  fundings: readonly ProofFunding[];
  failures: readonly FollowFailure[];
  /** 방금 저장한(잇는) 성과 줄. */
  outcomeId: string;
  /** 이 건의 기록. 성과 줄이 모두 지워졌을 때 돌아갈 자리를 찾는다. */
  events?: readonly FollowEvent[];
  now: Date;
}

export interface FollowPlan {
  moves: LoggedMove[];
  change: StageSave["change"];
  /** 단계 줄은 그대로 두고 기록 한 줄만 남길 때의 글. 그 밖에는 빈 글. */
  note: string;
}

const WINNING = new Set(["selected", "guaranteed", "received"]);
const ENDED = new Set<unknown>([...WINNING, "failed"]);
const AFTER_APPLY: readonly JourneyPlace[] = ["applied", "won", "lost", "unknown"];

/** 성과 줄 이력에서 따라가기가 읽는 칸. */
interface HistoryLine {
  at: string;
  byId: string;
  byName: string;
  app: string;
  changes?: { stage?: { from: unknown }; bucketKey?: { from: unknown } };
}

const historyOf = (outcome: OutcomeStoredRow): HistoryLine[] => (Array.isArray(outcome.history) ? outcome.history : []);
const lastLine = (outcome: OutcomeStoredRow): HistoryLine | undefined => historyOf(outcome).at(-1);
const dayAt = (date: string | null): Date | null => (date ? new Date(`${date}T00:00:00+09:00`) : null);
const placeIn = (fields: JourneyFields) => placeOf({ ...fields, reviewed: false });
export const wonDate = (outcome: Pick<OutcomeStoredRow, "selectedAt" | "guaranteedAt" | "receivedAt">): string | null => outcome.selectedAt ?? outcome.guaranteedAt ?? outcome.receivedAt;

/** 그 저장이 이 성과 줄들 가운데 하나에서 나왔나 — 근거로 적혔거나 함께 바꿨다. */
const restsOn = (event: LoggedEvent, ids: ReadonlySet<string | null>): boolean =>
  (event.refKind === "outcome" && ids.has(event.refId)) || !!savedAlongOf(event)?.sides.some((side) => side.on === "outcome" && ids.has(side.id));

/** 이 성과 줄이 앞서 이어져 있던 정책들. */
const leftKeys = (outcome: OutcomeStoredRow): string[] => [
  ...new Set(
    historyOf(outcome).flatMap(({ changes }) => {
      const from = changes?.bucketKey?.from;
      return typeof from === "string" && from !== "" && from !== outcome.bucketKey ? [from] : [];
    }),
  ),
];

/** 앞 도전의 줄이 결과를 뒤집었나 — 선정이 됐거나, 끝났던 줄이 다시 심사로 갔다. */
const isRevived = (outcome: OutcomeStoredRow) =>
  WINNING.has(outcome.stage) || (outcome.stage === "applied" && ENDED.has(lastLine(outcome)?.changes?.stage?.from));

function olderNote(saved: OutcomeStoredRow, events: readonly FollowEvent[]): FollowPlan | null {
  const note = `${attemptOf(saved)}번째 도전의 기록이 「${WINNING.has(saved.stage) ? "선정" : "신청"}」으로 바뀜`;
  const last = events
    .filter((event) => event.action === "link" && event.refId === saved.id)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .at(-1);
  return last?.note === note ? null : { moves: [], change: {}, note };
}

/** 단계 줄에 쓸 이동과 칸. 자리가 이미 맞으면 null. */
export function followPlan({ found, outcomes, fundings, failures, outcomeId, events = [], now }: FollowInput): FollowPlan | null {
  const current: JourneyFields = found.row ?? NEW_FIELDS;
  const saved = outcomes.find((one) => one.id === outcomeId && one.deletedAt === null);
  let attempt = current.attempt;
  if (saved && attemptOf(saved) !== current.attempt) {
    if (attemptOf(saved) < current.attempt) {
      if (!isRevived(saved)) return null;
      if (linkedTo(outcomes, current.attempt).length > 0) return olderNote(saved, events);
    }
    attempt = attemptOf(saved);
  }

  const linked = outcomes.filter((one) => attemptOf(one) === attempt);
  const live = linkedTo(outcomes, attempt);
  // 도전 번호가 바뀌면 지금 칸은 다른 도전의 것이라 신청 전으로 보고 새로 적는다.
  const turned = attempt !== current.attempt;
  const place = placeIn(current);
  const beforeApply = turned || !AFTER_APPLY.includes(place);
  const from = current.stage as JourneyStage;
  const ref = { kind: "outcome", id: outcomeId } as const;
  const move = (action: LoggedMove["action"], start: JourneyStage, to: JourneyStage, result?: JourneyResult): LoggedMove => ({
    action,
    from: start,
    to,
    ref,
    ...(result && { result }),
  });
  const plan = (moves: LoggedMove[], change: StageSave["change"]): FollowPlan => ({ moves, change: { ...change, ...(turned && { attempt }) }, note: "" });
  const fundingOf = (outcome: OutcomeStoredRow) => fundings.find((one) => one.outcomeId === outcome.id);

  const finish = (outcome: OutcomeStoredRow, result: JourneyResult, closedAt: Date, closedNote: string): FollowPlan => {
    const closing = { result, closedAt, closedNote, followUpAt: null };
    const appliedAt = dayAt(outcome.appliedAt);
    if (!beforeApply || appliedAt === null) return plan([move("result", from, "closed", result)], { ...(turned && NO_APPLY), ...closing });
    // 처음 본 끝난 줄의 파일은 승인서일 수 있어 근거로 쓰지 않는다. 접수 번호만 쓴다.
    const appliedRef = pickProof({ files: [] }, fundingOf(outcome)) ?? "";
    return plan([move("apply", from, "applied"), move("result", "applied", "closed", result)], {
      appliedAt,
      appliedRef,
      appliedBy: outcome.createdByName,
      ...closing,
    });
  };

  const [winner] = live.filter((one) => WINNING.has(one.stage)).sort((a, b) => (wonDate(a) ?? "9999").localeCompare(wonDate(b) ?? "9999"));
  if (winner) return !turned && place === "won" ? null : finish(winner, "approved", dayAt(wonDate(winner)) ?? now, "");

  const pending = live.filter((one) => one.stage === "applied");
  const [first] = pending;
  if (first) {
    const [proven] = pending.flatMap((outcome) => {
      const appliedRef = pickProof(outcome, fundingOf(outcome));
      return appliedRef === null ? [] : [{ outcome, appliedRef }];
    });
    if (beforeApply) {
      if (!proven) return null;
      return plan([move("apply", from, "applied")], {
        ...(current.result !== null && NO_RESULT),
        appliedAt: dayAt(proven.outcome.appliedAt) ?? now,
        appliedRef: proven.appliedRef,
        appliedBy: proven.outcome.createdByName,
        followUpAt: null,
      });
    }
    if (place !== "applied") {
      // 뒤로 가는 것이라 근거가 없어도 따른다.
      return plan([move("settle", from, "applied")], {
        ...NO_RESULT,
        followUpAt: null,
        ...(current.appliedAt === null && { appliedAt: dayAt(first.appliedAt) ?? now, appliedBy: first.createdByName }),
        ...(lacksProof(current.appliedRef) && proven && { appliedRef: proven.appliedRef }),
      });
    }
    if (!proven || !isProofGone(current.appliedRef, outcomes, fundings)) return null;
    return plan([move("link", "applied", "applied")], { appliedRef: proven.appliedRef });
  }

  const [latest] = live.sort((a, b) => (b.failedAt ?? "").localeCompare(a.failedAt ?? "") || b.updatedAt.getTime() - a.updatedAt.getTime());
  if (latest) {
    const reason = failures.find((one) => one.outcomeId === latest.id);
    const result = reason?.category === "gaveup" ? "dropped" : "rejected";
    if (!turned && current.result === result) return null;
    return finish(latest, result, dayAt(latest.failedAt) ?? now, reason ? failureSummary(reason.category, reason.said, reasonName) : "");
  }

  if (linked.length === 0 || !["applied", "won", "lost"].includes(place)) return null;
  const ids = new Set<string | null>(linked.map((one) => one.id));
  const [origin] = liveEvents(events)
    .flatMap((event) => {
      const before = beforeOf(event);
      const along = savedAlongOf(event);
      if (!restsOn(event, ids) || !before || !along) return [];
      const fields = fieldsFrom(before);
      const moved = !AFTER_APPLY.includes(placeIn(fields)) || fields.attempt < current.attempt;
      return moved ? [{ fields, version: along.version }] : [];
    })
    .sort((a, b) => b.version - a.version);
  if (origin) {
    const { stage, attempt: earlier, ...fields } = origin.fields;
    return plan([move("settle", from, stage as JourneyStage)], { ...fields, ...(earlier !== current.attempt && { attempt: earlier }) });
  }
  // 앞 모습이 없으면 고객 답을 지어내지 않는다. 「신청하기로 함」만 남긴다.
  const going = current.decision === "go";
  const back = going ? "decided" : current.guidedAt ? "guided" : "found";
  return plan([move("settle", from, back)], { ...NO_APPLY, ...NO_RESULT, ...(!going && NO_ANSWER), followUpAt: null });
}

export type FollowDb = CaseReadDb &
  CompanyDb &
  JourneyWriteDb &
  FundingDb & {
    consultingPolicyJourneyEvent: { findMany(args: { where: OfJourney }): PromiseLike<FollowEvent[]> };
    customerOutcome: { findUnique(args: { where: { id: string } }): PromiseLike<OutcomeStoredRow | null> };
    policyDeadlineCompany: {
      findMany(args: {
        where: { OR: Array<{ customerKey: string } | { aliases: { has: string } }> };
        select: { customerKey: true; aliases: true; companyName: true };
      }): PromiseLike<JourneyCustomer[]>;
    };
    customerOutcomeFailure: { findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<FollowFailure[]> };
  };

/** 성과 줄의 고객사. 전화번호 열쇠를 함께 쓰는 업체는 상호로 가른다. */
async function companyOf(db: FollowDb, { customerKey, companyName }: OutcomeStoredRow): Promise<JourneyCustomer> {
  const companies = await db.policyDeadlineCompany.findMany({
    where: { OR: [{ customerKey }, { aliases: { has: customerKey } }] },
    select: { customerKey: true, aliases: true, companyName: true },
  });
  const row = { customerKey, ownerName: journeyOwnerName(customerKey, companyName) };
  const own = companies.filter((company) => isOwnRow(row, company));
  return own.find((company) => company.customerKey === customerKey) ?? own[0] ?? { customerKey, aliases: [], companyName };
}

/** 성과 줄을 고친 사람과 때. 컨설턴트 앱 계정은 ERP 계정 번호가 없다. */
function writerOf(outcome: OutcomeStoredRow, actor: JourneyActor, now: Date): { actor: JourneyActor; at: Date } {
  const last = lastLine(outcome);
  if (!last) return { actor, at: now };
  return { actor: { ...actor, name: last.byName, erpUserId: last.app === "erp" ? last.byId : null }, at: new Date(last.at) };
}

/** 한 정책의 단계 줄을 성과 줄에 맞춘다. 단계 줄을 바꿨으면 바꾸기 전 줄을 담아 돌려준다. */
async function followCase(
  db: FollowDb,
  target: OutcomeStoredRow,
  bucketKey: string,
  by: { actor: JourneyActor; at: Date },
  { customer, now }: { customer: JourneyCustomer; now: Date },
): Promise<{ was: JourneyCase["row"] } | null> {
  const left = bucketKey !== target.bucketKey;
  if (left) {
    // 단계 줄이 없는 옛 정책은 돌릴 것이 없다. 정책마저 없어졌으면 건을 읽다가 던진다.
    const rows = await db.consultingPolicyJourney.findMany({ where: { customerKey: { in: keysOf(customer) }, bucketKey } });
    if (!rows.some((row) => isOwnRow(row, customer))) return null;
  }
  const found = await loadCase(db, customer, bucketKey, now);
  const { row } = found;
  const events = row ? await db.consultingPolicyJourneyEvent.findMany({ where: ofJourney(customer, row) }) : [];
  let { outcomes } = found;
  if (left) {
    // 이 줄 때문에 신청 뒤로 간 건만 돌린다. 신청 전이면 사람이 이미 되돌린 것이다.
    const own = new Set([target.id]);
    if (!row || !AFTER_APPLY.includes(placeIn(row))) return null;
    if (!movesOf(events).some((event) => event.attempt === row.attempt && restsOn(event, own))) return null;
    // 옮겨 간 줄은 이 정책에서는 지운 줄과 같다.
    outcomes = [...outcomes, { ...target, bucketAttempt: row.attempt, deletedAt: now }];
  } else if (!outcomes.some((one) => one.id === target.id)) return null;

  const ids = found.outcomes.map((one) => one.id);
  const [fundings, failures] = await Promise.all([fundingsOf(db, ids), db.customerOutcomeFailure.findMany({ where: { outcomeId: { in: ids } } })]);
  const plan = followPlan({ found, outcomes, fundings, failures, events, outcomeId: target.id, now: by.at });
  if (plan === null) return null;
  if (plan.moves.length === 0) {
    if (row) await writeReadingLink(db, row, { action: "link", ref: { kind: "outcome", id: target.id }, note: plan.note }, by);
    return null;
  }
  await writeStageMoves(db, [{ journey: found.journey, moves: plan.moves, change: plan.change }], { ...by, stale: changedFirst });
  return { was: row };
}

/** 성과 줄을 저장하거나 지운 뒤에 부른다. 옮겨 가기 전 정책도 함께 맞춘다. 거래는 부르는 쪽이 연다. 여러 번 불러도 같다. */
export async function followOutcome(db: FollowDb, outcomeId: string, { actor, now }: { actor: JourneyActor; now: Date }): Promise<void> {
  const target = await db.customerOutcome.findUnique({ where: { id: outcomeId } });
  if (!target) return;
  const keys = [...leftKeys(target), ...(target.bucketKey ? [target.bucketKey] : [])];
  if (keys.length === 0) return;
  const customer = await companyOf(db, target);
  const ctx = { customer, actor, now };
  let company = await lockCompany(db, ctx);
  const by = writerOf(target, actor, now);
  for (const bucketKey of keys) {
    const changed = await followCase(db, target, bucketKey, by, ctx);
    // 신청이나 결과로 넘어간 정책의 「다시 볼 날」이 고객사의 다음 연락일로 남지 않게 한다.
    if (changed) company = await settleCompany(db, company, changed.was, ctx);
  }
}
