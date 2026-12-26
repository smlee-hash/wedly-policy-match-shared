/** 이동이 단계 줄의 어느 칸을 적고 비우는가(NO.1092) — 순수 함수만. 어떤 이동이 되는지는 `rules.ts`, 쓰는 일은 `write.ts`. */
import { leftDutyInTime, type StageMove } from "./rules";

/** 단계 이동이 바꿀 수 있는 칸. 되돌리면 이 칸들이 저장하기 전 값으로 돌아간다. */
export interface JourneyFields {
  stage: string;
  guidedAt: Date | null;
  guidedKind: string | null;
  guidedRef: string;
  guidedQuote: string;
  guidedBy: string;
  guidedAtSec: number | null;
  guidedSide: string;
  guidedTraceTries: number;
  decision: string | null;
  decisionReason: string;
  decidedAt: Date | null;
  decidedBy: string;
  decidedAuto: boolean;
  appliedAt: Date | null;
  appliedRef: string;
  appliedBy: string;
  result: string | null;
  closedAt: Date | null;
  closedNote: string;
  dutySince: Date | null;
  dueAt: Date | null;
  urgentSince: Date | null;
  attempt: number;
  retriedAt: Date | null;
  followUpAt: Date | null;
}

const NO_GUIDE = { guidedAt: null, guidedKind: null, guidedRef: "", guidedQuote: "", guidedBy: "", guidedAtSec: null, guidedSide: "", guidedTraceTries: 0 };
export const NO_ANSWER = { decision: null, decisionReason: "", decidedAt: null, decidedBy: "", decidedAuto: false };
export const NO_APPLY = { appliedAt: null, appliedRef: "", appliedBy: "" };
export const NO_RESULT = { result: null, closedAt: null, closedNote: "" };
const NO_DUTY = { dutySince: null, dueAt: null, urgentSince: null };

/** 막 찾은 정책 줄. */
export const NEW_FIELDS: Readonly<JourneyFields> = {
  stage: "found",
  ...NO_GUIDE,
  ...NO_ANSWER,
  ...NO_APPLY,
  ...NO_RESULT,
  ...NO_DUTY,
  attempt: 1,
  retriedAt: null,
  followUpAt: null,
};

/** 저장하면서 사람이 적은 것. 이동에 필요한 칸만 넣는다. */
export interface StageFill {
  /** 저장한 때 — 고객 답을 받은 때이자 다시 도전하기로 한 때. */
  at: Date;
  by: string;
  guide?: { at: Date; ref: string; quote: string };
  /** 고객 답이나 다시 도전의 까닭. */
  reason?: string;
  /** `ref` 는 접수증 파일 번호. */
  applied?: { at: Date; ref: string };
  closed?: { at: Date; note: string };
  /** 다시 볼 때. 넣지 않으면 비운다. */
  followUpAt?: Date;
}

function changeOf(move: StageMove, fill: StageFill, attempt: number): Partial<JourneyFields> {
  const { at, by, reason = "" } = fill;
  const answer = { decision: move.decision, decisionReason: reason, decidedAt: at, decidedBy: by, decidedAuto: false };
  switch (move.action) {
    case "guide": {
      const { at: guidedAt, ref, quote } = fill.guide ?? { at, ref: "", quote: "" };
      return { ...NO_GUIDE, guidedAt, guidedKind: "manual", guidedRef: ref, guidedQuote: quote, guidedBy: by };
    }
    case "decide":
      return answer;
    case "retry":
      return { ...NO_APPLY, ...NO_RESULT, ...answer, attempt: attempt + 1, retriedAt: at };
    case "apply":
      return { appliedAt: fill.applied?.at ?? at, appliedRef: fill.applied?.ref ?? "", appliedBy: by };
    case "result":
      return { result: move.result, closedAt: fill.closed?.at ?? at, closedNote: fill.closed?.note ?? "" };
    case "reopen":
      return { ...NO_ANSWER, ...(move.from === "closed" && NO_RESULT) };
    case "rewind":
      return { ...NO_APPLY, ...(move.to !== "decided" && NO_ANSWER), ...(move.to === "found" && NO_GUIDE) };
    case "review":
    case "delay":
    case "stuck":
    case "missed":
      return {};
  }
}

type DutyRow = JourneyFields & { goneAt: Date | null };
const END_DATES = ["decidedAt", "appliedAt", "closedAt"] as const;

/** 사람이 저장한 이동 뒤에 단계 줄에 쓸 칸. */
export function changeAfter(row: DutyRow, moves: readonly StageMove[], fill: StageFill): Partial<JourneyFields> {
  const change: Partial<JourneyFields> = {};
  for (const move of moves) Object.assign(change, changeOf(move, fill, row.attempt), { stage: move.to });
  // 안내 없이 기한 안에 끝나 의무에서 빠진 줄은, 끝난 날이 바뀌면 의무가 되살아난다. 기한도 함께 비운다.
  const endErased = END_DATES.some((key) => row[key] !== null && key in change);
  if (endErased && leftDutyInTime(row)) Object.assign(change, NO_DUTY);
  if (moves.some((move) => move.action !== "review")) change.followUpAt = fill.followUpAt ?? null;
  return change;
}

/** 기록 줄의 Json 칸에 들어가는 값. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JourneySnapshot = { [key: string]: Json };

const FIELD_NAMES = Object.keys(NEW_FIELDS) as (keyof JourneyFields)[];

/** 되돌릴 때 쓸 저장 전 값. 기록 줄의 Json 칸에 들어가므로 날짜는 글자로 적는다. */
export function snapshotOf(row: JourneyFields): JourneySnapshot {
  return Object.fromEntries(
    FIELD_NAMES.map((key) => {
      const value = row[key];
      return [key, value instanceof Date ? value.toISOString() : value];
    }),
  );
}

type DateField = { [K in keyof JourneyFields]: Date extends JourneyFields[K] ? K : never }[keyof JourneyFields];
/** 날짜 칸이 하나라도 빠지면 타입 검사가 막는다 — 빠진 칸은 되돌릴 때 글자로 저장된다. */
const DATE_FIELDS: Record<DateField, true> = {
  guidedAt: true,
  decidedAt: true,
  appliedAt: true,
  closedAt: true,
  dutySince: true,
  dueAt: true,
  urgentSince: true,
  retriedAt: true,
  followUpAt: true,
};

/** `snapshotOf` 의 반대. 그 기록 뒤에 생긴 칸은 처음 값이다. */
export function fieldsFrom(before: JourneySnapshot): JourneyFields {
  const saved = FIELD_NAMES.filter((key) => key in before).map((key) => {
    const value = before[key];
    return [key, key in DATE_FIELDS && typeof value === "string" ? new Date(value) : value];
  });
  return Object.assign({ ...NEW_FIELDS }, Object.fromEntries(saved));
}
