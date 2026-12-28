/** 고객에게 연락한 뒤의 저장 — 안내 · 고객 답 · 다시 열기 · 다른 날 다시 보기(NO.1092). */
import { addBusinessDays, addDays } from "../../policy-deadline/business-days";
import { afterCall, GUIDE_AHEAD_DAYS } from "../../policy-deadline/daily-plan";
import { EMPTY_GUIDE_STATE, mergeGuideStates, type GuideState } from "../../policy-deadline/guide-day";
import type { GuideReadDb } from "../../policy-deadline/guide-db";
import { keysOf } from "../../policy-deadline/guide-load";
import { kstDateKey, kstParts } from "../../policy-deadline/kst";
import { isOwnRow } from "../../policy-deadline/owner-name";
import { beforeClose, lastChanceOn } from "../../policy-duty/kinds/define";
import { pickedTimeOf } from "../../policy-duty/next-at";
import { badInput, NOTHING, type ActionOf, type ActionStep, type JourneyCase, type JourneyContext, type SideEffect } from "../action-types";
import { BLOCK_WHYS } from "../codes";
import { writeQuestion, type QuestionWriteDb } from "../question";
import { openPlaceOf, type LaterKind } from "../rules";
import { setDismissal, type DismissDb } from "./dismissal";
import { changeFor, planned } from "./plan";

export type ContactDb = DismissDb & QuestionWriteDb & Pick<GuideReadDb, "policyGuideCompany">;

const GUIDE_NOTE = "안내함";
const ANSWERED_GUIDE_NOTE = `${GUIDE_NOTE} · 고객 답과 함께 남겼습니다`;
const REOPEN_NOTE = "다시 열기";
const NO_DAY_LEFT = "접수 마감까지 남은 근무일이 없어 미룰 수 없습니다.";
const BAD_DAY = "다시 볼 날은 내일부터 1년 안의 근무일로 골라 주세요.";
const PAST_CLOSE = "접수 마감 전 마지막 근무일까지만 고를 수 있습니다.";

export async function contactStep(tx: ContactDb, found: JourneyCase, action: ActionOf<"guide" | "decide" | "reopen" | "later">, ctx: JourneyContext): Promise<ActionStep> {
  switch (action.action) {
    case "guide":
      return guideStep(found, action, ctx);
    case "decide":
      return decideStep(tx, found, action, ctx);
    case "reopen":
      return reopenStep(tx, found, ctx);
    case "later":
      return laterStep(tx, found, action, ctx);
  }
}

function guideStep(found: JourneyCase, { memo }: ActionOf<"guide">, ctx: JourneyContext): ActionStep {
  const moves = planned(found, { action: "guide" });
  return { moves: moves.map((move) => ({ ...move, note: GUIDE_NOTE, memo })), change: changeFor(found, moves, ctx), sides: [], outcomeIds: [] };
}

async function decideStep(tx: ContactDb, found: JourneyCase, action: ActionOf<"decide">, ctx: JourneyContext): Promise<ActionStep> {
  const { decision, dismissReason, memo } = action;
  const followUpAt = decision === "hold" ? holdDay(found, action.followUpAt, ctx) : null;
  const newDate = followUpAt !== null && followUpAt.getTime() !== found.row?.followUpAt?.getTime();
  const moves = planned(found, { action: "decide", decision, newDate });
  if (moves.length === 0) return NOTHING;

  const again = followUpAt ?? found.row?.followUpAt;
  const waiting = again ? `생각해 봄 · 다시 연락할 날 ${dayText(again)}` : "생각해 봄";
  const answered = decision === "go" ? "신청하기로 함" : decision === "hold" ? waiting : `신청 안 함 · ${dismissReason}`;
  const reason = decision === "exclude" ? [dismissReason, memo].filter(Boolean).join(": ") : memo;
  const goingSince = openPlaceOf(found.state) === "go" ? found.row?.decidedAt : null;
  return {
    moves: moves.map((move) =>
      move.action === "decide" ? { ...move, note: answered, memo } : { ...move, note: move.action === "guide" ? ANSWERED_GUIDE_NOTE : REOPEN_NOTE },
    ),
    change: changeFor(found, moves, ctx, { reason, followUpAt: followUpAt ?? undefined }),
    sides: await setDismissal(tx, found, dismissReason, ctx),
    outcomeIds: [],
    progress: decision === "go" ? { to: "start" } : goingSince ? { to: "cancel", since: goingSince } : undefined,
  };
}

async function reopenStep(tx: ContactDb, found: JourneyCase, ctx: JourneyContext): Promise<ActionStep> {
  const moves = planned(found, { action: "reopen" });
  return {
    moves: moves.map((move) => ({ ...move, note: REOPEN_NOTE })),
    change: changeFor(found, moves, ctx),
    sides: await setDismissal(tx, found, null, ctx),
    outcomeIds: [],
  };
}

async function laterStep(tx: ContactDb, found: JourneyCase, action: ActionOf<"later">, ctx: JourneyContext): Promise<ActionStep> {
  const { kind, why, memo } = action;
  const moves = planned(found, { action: "later", kind });
  const missed = kind === "missed" ? await missedCount(tx, ctx) : 0;
  // 스스로 고른 미룸이 아니면 마감 직전이어도 적는다 — 거절하면 무슨 일이 있었는지가 남지 않는다.
  const isForced = kind === "missed" || Object.values(BLOCK_WHYS).some((one) => one === why);
  const followUpAt = followUpOf(found, ctx, action.followUpAt, {
    cramped: isForced ? "next" : "refuse",
    usual: (end) =>
      kind === "missed"
        ? callDay(ctx, { reached: false, missed, end })
        : beforeClose(addBusinessDays(kstDateKey(ctx.now), 3, ctx.isDayOff), end, ctx.isDayOff),
  });
  const note = laterNote(kind, why, followUpAt);
  const sides: SideEffect[] = why === "방법을 모르겠음" ? [{ on: "question", id: await askInstructor(tx, found, memo, ctx) }] : [];
  return {
    moves: moves.map((move) => ({ ...move, note, memo: [why, memo].filter(Boolean).join("\n") })),
    change: changeFor(found, moves, ctx, { followUpAt }),
    sides,
    outcomeIds: [],
  };
}

const dayText = (at: Date): string => {
  const { m, day } = kstParts(at);
  return `${m}/${day}`;
};

/** 동작 이름은 화면이 붙인다. 아침 아홉 시는 고르지 않았을 때의 시각이기도 해서, 막힘에는 오후를 골랐을 때만 때를 적는다. */
function laterNote(kind: LaterKind, why: string | null, at: Date): string {
  if (kind === "missed") return `전화를 안 받음 · 다시 걸 날 ${dayText(at)}`;
  const isMorning = at.getTime() === atNine(kstDateKey(at)).getTime();
  if (kind === "delay") return `${dayText(at)} ${pickedTimeOf(at) || (isMorning ? "오전" : "오후")}에 다시 봅니다`;
  const again = `${dayText(at)}${isMorning ? "" : " 오후"}에 다시 봅니다`;
  return why ? `${why} · ${again}` : again;
}

async function askInstructor(tx: ContactDb, { journey, bucket, row }: JourneyCase, text: string, ctx: JourneyContext): Promise<string> {
  const { customerKey, companyName } = ctx.customer;
  const { id } = await writeQuestion(tx, {
    customerKey,
    companyName,
    bucketKey: journey.bucketKey,
    title: bucket?.title ?? row?.title ?? "",
    category: bucket?.category ?? "",
    text,
    authorId: ctx.accountId,
    now: ctx.now,
  });
  return id;
}

/** 「생각해 봄」의 다시 볼 날. 날짜 없이 다시 눌렀고 잡아 둔 날이 앞에 있으면 그대로 둔다(null). */
function holdDay(found: JourneyCase, picked: Date | null, ctx: JourneyContext): Date | null {
  const kept = openPlaceOf(found.state) === "hold" ? found.row?.followUpAt : null;
  if (picked === null && kept && kstDateKey(kept) > kstDateKey(ctx.now)) return null;
  return followUpOf(found, ctx, picked, { cramped: "next", usual: (end) => callDay(ctx, { reached: true, missed: 0, end }) });
}

interface DayRule {
  /** 접수 마감까지 고를 날이 없을 때 — 다음 근무일로 적거나 거절한다. */
  cramped: "next" | "refuse";
  /** 날짜를 고르지 않았을 때의 날. */
  usual: (applyEnd: string | null) => string;
}

/** 다시 볼 날은 내일부터 1년 안의 근무일이고, 신청 전 건은 접수 마감을 넘지 않는다. */
function followUpOf(found: JourneyCase, ctx: JourneyContext, picked: Date | null, { cramped, usual }: DayRule): Date {
  const { isDayOff } = ctx;
  const today = kstDateKey(ctx.now);
  const applyEnd = openPlaceOf(found.state) === null ? null : applyEndOf(found);
  const last = applyEnd === null ? null : lastChanceOn(applyEnd, isDayOff);
  const next = addBusinessDays(today, 1, isDayOff);
  if (last !== null && last < next) {
    if (cramped === "refuse") throw badInput(NO_DAY_LEFT);
    return picked !== null && kstDateKey(picked) === next ? picked : atNine(next);
  }
  if (picked === null) return atNine(usual(applyEnd));
  const day = kstDateKey(picked);
  if (day <= today || day > addDays(today, GUIDE_AHEAD_DAYS) || isDayOff(day)) throw badInput(BAD_DAY);
  if (last !== null && day > last) throw badInput(PAST_CLOSE);
  return picked;
}

const atNine = (day: string): Date => new Date(`${day}T09:00:00+09:00`);

const applyEndOf = ({ bucket, row }: JourneyCase): string | null =>
  bucket === null ? (row?.applyEnd ?? null) : bucket.applyEnd && kstDateKey(bucket.applyEnd);

/** 「오늘 연락할 고객사」 통화 저장과 같은 셈. 안 받았거나 답을 기다리면 날짜가 늘 나온다. */
function callDay({ now, isDayOff }: JourneyContext, call: { reached: boolean; missed: number; end: string | null }): string {
  const { reached, missed, end } = call;
  return afterCall({ today: kstDateKey(now), reached, answers: ["hold"], missed, closing: [end], isDayOff }).nextContact!;
}

/** 이번까지 합쳐 몇 번째 못 받았나. 하루에 여러 번 눌러도 한 번이다. */
async function missedCount(tx: ContactDb, { customer, now }: JourneyContext): Promise<number> {
  const rows = await tx.policyGuideCompany.findMany({ where: { customerKey: { in: keysOf(customer) } } });
  const { lastContact, missed } = rows.filter((row) => isOwnRow(row, customer)).reduce<GuideState>(mergeGuideStates, EMPTY_GUIDE_STATE);
  return lastContact === kstDateKey(now) ? Math.max(missed, 1) : missed + 1;
}
