// 길잡이 한 장과 정책 줄이 함께 쓰는 판정. 둘이 같은 값을 보이도록 고르는 규칙은 여기에만 둔다.
import { daysBetween } from "../../../customer-outcome/judgment";
import { josa } from "../kit";
import type { Day, GuidePolicy, StepNo } from "./guide-types";

export const UNREAD = "공고에 아직 읽지 못한 조건이 있습니다.";
export const NO_CONDITIONS = "조건이 아직 자료에 없습니다";
export const SEE_DETAIL = "조건과 서류는 「자세히 보기」에서 확인하세요.";

export const keyOf = (p: GuidePolicy) => `${p.customerKey}:${p.bucketKey}`;
export const applied = (p: GuidePolicy) => p.step >= 5;
/** 고리와 막대에 쓰는 수. 전체 수를 모르면 0으로 바꾸지 않고 null 이다. */
export const readiness = (p: GuidePolicy) => (p.total === null ? null : { done: Math.max(0, p.total - p.lacks.length), total: p.total });
/** 아직 손대지 않아 목록이 조건 수를 모르는 건. 길잡이를 열면 읽는다. */
export const unopened = (p: Pick<GuidePolicy, "total" | "lacks" | "step">) => p.total === null && !p.lacks.length && p.step < 5;
/** 공고를 다 읽었고 맞춰 본 것이 하나라도 있다. 조건이 0개면 맞춰 본 것이 없는 것이다. */
export const readAll = (p: GuidePolicy) => p.allRead && !!p.total;
/** 모자란 것이 없어 보여도 공고를 다 못 읽었으면 조건이 맞다고 하지 않는다. */
const unread = (p: GuidePolicy) => !readAll(p) && !p.lacks.length && !applied(p);

export function verdictOf(p: GuidePolicy): { title: string; text: string } {
  if (p.blocked) return { title: "이 정책은 신청할 수 없습니다", text: p.blocked };
  // 신청한 뒤에는 표시하지 않은 답이나 서류가 남아 있어도 신청할 수 없다고 하지 않는다.
  if (applied(p)) return { title: "신청을 마쳤습니다", text: `지금은 「${p.stepName}」 단계입니다.` };
  if (p.lacks.length) return { title: "아직 신청할 수 없습니다", text: `더 필요한 것은 ${p.lacks.map((x) => x.short).join(", ")}입니다.` };
  if (unread(p)) return { title: "조건을 더 확인해야 합니다", text: `${UNREAD} AI가 다시 읽기를 마친 뒤 신청하세요.` };
  return { title: "모든 조건이 맞습니다", text: "이제 신청서를 쓰면 됩니다." };
}

export const firstStep = (p: GuidePolicy): StepNo => (!applied(p) && (p.lacks.length || unread(p)) ? 1 : p.step);

export function mainButton(p: GuidePolicy): "open" | "lacks" | "apply" | null {
  if (p.blocked || (applied(p) && !p.jobId)) return null;
  if (p.jobId) return "open";
  return p.lacks.length ? "lacks" : "apply";
}

export function rowAction(p: GuidePolicy, today: Day, currentJobId?: string | null): "open" | "current" | "later" | "make" | null {
  if (p.blocked) return null;
  if (p.jobId) return p.jobId === currentJobId ? "current" : "open";
  if (applied(p)) return null;
  return p.start && daysBetween(today, p.start) > 0 ? "later" : "make";
}

export function rowNote(p: GuidePolicy): "blocked" | "lacks" | "unopened" | "unread" | "ready" | null {
  if (p.blocked) return "blocked";
  if (applied(p)) return null;
  if (p.lacks.length) return "lacks";
  if (unopened(p)) return "unopened";
  return unread(p) ? "unread" : "ready";
}

/** 신청 전 고객이 앞이고 신청할 수 없는 고객은 맨 뒤다. 그 안에서는 준비가 얼마나 됐는지 아는 고객이 먼저, 모자란 것이 적은 차례다. */
export function readyFirst<T extends Pick<GuidePolicy, "blocked" | "step" | "lacks" | "total">>(rows: readonly T[]): T[] {
  const rank = (p: T) => (p.blocked ? 2 : p.step >= 5 ? 1 : 0);
  return [...rows].sort((a, b) => rank(a) - rank(b) || Number(a.total === null) - Number(b.total === null) || a.lacks.length - b.lacks.length);
}

/** 강조할 줄. `rows` 는 마감 차례이고, 「할 일로 만들기」가 있는 첫 줄이다. */
export function topKey(rows: readonly GuidePolicy[], today: Day): string | null {
  const top = rows.find((p) => rowAction(p, today) === "make");
  return top ? keyOf(top) : null;
}

export const blockedByAnswer = (answer: string) => `「${answer}」${josa(answer, "이라서", "라서")} 조건이 맞지 않습니다. 다음 정책을 준비하세요.`;
