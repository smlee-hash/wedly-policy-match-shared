/**
 * 연락이 끊긴 고객(2026-12-28 대표 결정) — 다음 일정 없이 고객과 주고받은 지 7일이 지난 고객.
 * 관리가 빠져 방치되는 고객이 없도록, 끝난 고객을 뺀 모든 고객을 한 묶음에만 넣는다(`placeOf`).
 */
import { daysBetween } from "../../customer-outcome/judgment";
import { addDays } from "../policy-deadline/business-days";
import type { Ready } from "./facts";
import { kstOn, type OpenLine } from "./kinds/define";
import { DUTY_LIMITS } from "./limits";
import type { DutyPlace } from "./types";

/** 「끝냄」이 고객과 이야기했다는 뜻인 표시 이름. 서류 부탁은 우리만 말한 것이라 넣지 않는다. */
export const TALK_MARK_KINDS: ReadonlySet<string> = new Set(["first_contact", "interview", "next_chance", "check_in", "promise", "guide"]);

const latestOf = (days: readonly (string | null | undefined)[]): string | null => days.flatMap((day) => day ?? []).sort().at(-1) ?? null;

/** 고객과 실제로 주고받은 마지막 날. */
function talkedOn({ contacts, marks }: Ready<"contacts">): string | null {
  const said = (marks ?? []).filter((mark) => mark.state === "done" && !mark.missed && TALK_MARK_KINDS.has(mark.key.split(/[|:]/, 1)[0]!));
  return latestOf([contacts.talkedOn === undefined ? contacts.lastOn : contacts.talkedOn, ...said.map((mark) => mark.on)]);
}

export interface Quiet {
  /** 고객과 실제로 주고받은 마지막 날. 없으면 null. */
  talked: string | null;
  /** 세기 시작하는 날 — 주고받은 적이 없으면 맡은 날. 그것도 모르면 아래 셋이 모두 null. */
  since: string | null;
  /** 다음 일정이 없으면 이날부터 끊긴 고객이다. */
  silentOn: string | null;
  /** 우리가 미룬 날은 이날 전까지만 일정으로 본다. */
  delayEndsOn: string | null;
  /** 주고받은 것 없이 우리가 미룬 날 수. */
  delays: number;
}

export function quietOf(facts: Ready<"contacts">): Quiet {
  const talked = talkedOn(facts);
  const since = talked ?? kstOn(facts.customer.assignedAt) ?? facts.customer.startedOn;
  // 주고받은 것 없이 두 번째로 미루면 일정으로 보지 않는다. 같은 날 고쳐 저장한 것은 한 번이다.
  const delays = new Set((facts.contacts.delayedOn ?? []).filter((day) => talked === null || day > talked)).size;
  if (since === null) return { talked, since, silentOn: null, delayEndsOn: null, delays };
  const silentOn = addDays(since, DUTY_LIMITS.silentDays);
  return { talked, since, silentOn, delayEndsOn: delays > 1 ? silentOn : addDays(since, DUTY_LIMITS.delayMaxDays), delays };
}

/** 고객에게 연락할 다음 일정. 고객과 정한 날은 멀어도 그대로 믿고, 우리가 미룬 날은 얼마 동안만 믿는다. */
const plansOf = (open: readonly OpenLine[], delayEndsOn: string | null, today: string): OpenLine[] =>
  open.filter(
    ({ line, agreed }) =>
      line.contact !== null &&
      line.dueOn >= today &&
      (agreed === "customer" || (agreed === "delayed" && (delayEndsOn === null || today < delayEndsOn))),
  );

export const isSilent = (finished: boolean, quiet: Quiet, open: readonly OpenLine[], today: string): boolean =>
  !finished && quiet.silentOn !== null && quiet.silentOn <= today && plansOf(open, quiet.delayEndsOn, today).length === 0;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `spread` = 하루 몫으로 옮겨도 되는 줄. */
type SpreadLine = OpenLine & { spread?: boolean };

/** 정책이 구체적으로 연결된 할 일인가 — 단순 공통 서류(`basics`)보다 정책 중심 할 일을 앞세운다. */
const isPolicyFirst = (kind: string): boolean =>
  kind === "apply" ||
  kind === "review" ||
  kind === "contract" ||
  kind === "received" ||
  kind === "invoice" ||
  kind === "paid" ||
  kind === "answer" ||
  kind === "first_guide" ||
  kind === "guide";

/** 끊긴 고객의 할 일 가운데 가장 급한 줄의 차례 — 전순서(total order) 튜플 비교.
 * 오늘 시각 약속(시각 우선) → 단순 공통 서류(basics)보다 정책/일반 할 일 우선 → 연체·가까운 마감 → 정책 할 일 우선 → 날짜/마감 임박순. */
function urgencyOf(one: SpreadLine, today: string): readonly [number, number, number, string, number, string] {
  const { line } = one;
  const close = line.applyEnd !== null && line.applyEnd >= today ? line.applyEnd : "9999";
  const policyRank = isPolicyFirst(line.kind) ? 0 : line.kind === "basics" ? 2 : 1;
  if (line.time && line.dueOn === today) return [0, 0, 0, line.time, policyRank, close];
  const basicsBucket = line.kind === "basics" ? 1 : 0;
  const isSpread = one.spread === true && line.movedFrom === null;
  if (line.dueOn < today && !line.backlog && !isSpread) return [1, basicsBucket, 1, line.dueOn, policyRank, close];
  if (line.applyEnd !== null && line.applyEnd >= today && daysBetween(today, line.applyEnd) <= DUTY_LIMITS.nearCloseDays) {
    return [1, basicsBucket, 2, line.applyEnd, policyRank, line.dueOn];
  }
  return [1, basicsBucket, 3, close, policyRank, ""];
}

function bestOf<T extends OpenLine & { spread?: boolean }>(list: readonly T[], today: string): T | null {
  if (list.length === 0) return null;
  return list.reduce((best, next) => {
    const a = urgencyOf(best, today);
    const b = urgencyOf(next, today);
    const diff = a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || compare(a[3], b[3]) || a[4] - b[4] || compare(a[5], b[5]);
    return diff > 0 ? next : best;
  });
}

/**
 * 끊긴 고객에게 가장 먼저 할 일. 적기만 하는 일은 연락이 아니라서 고르지 않는다.
 * 담당 정하기 → 오늘까지 연락할 일(가장 급한 것) → 오늘 이미 해 본 일(정한 날에 다시 한다) → 오늘로 당길 수 있는 일.
 */
export const firstWork = <T extends OpenLine & { spread?: boolean }>(open: readonly T[], today: string): T | null =>
  open.find(({ line }) => line.fields.includes("owner")) ??
  bestOf(
    open.filter(({ line }) => line.contact !== null && line.dueOn <= today),
    today,
  ) ??
  bestOf(
    open.filter(({ pull }) => pull === "tomorrow"),
    today,
  ) ??
  bestOf(
    open.filter(({ pull }) => pull === "now"),
    today,
  );

/** 끊긴 고객의 첫 할 일로 올린다. 앞날의 줄은 오늘로 당긴다. */
export function raise({ line, pull }: OpenLine, today: string): void {
  line.silent = true;
  if (line.dueOn <= today || pull !== "now") return;
  line.dueOn = today;
  line.dueAt = null;
  delete line.time;
  if (line.movedFrom !== null && line.movedFrom >= today) line.movedFrom = null;
}

export interface Held {
  customer: Pick<DutyPlace, "customerKey" | "companyName" | "ownerName">;
  open: readonly SpreadLine[];
  /** 연락 기록을 못 읽었으면 null. */
  quiet: Quiet | null;
  noRecord: boolean;
  silent: boolean;
  first: OpenLine | null;
  checking: boolean;
}

/** 고객 한 곳이 든 묶음. 어느 묶음에도 안 들면 숨기지 않고 끊긴 고객에 넣는다. */
export function placeOf({ customer, open, quiet, noRecord, silent, first, checking }: Held, today: string): DutyPlace {
  const since = quiet?.since ?? null;
  const base = { ...customer, since, days: since === null ? null : daysBetween(since, today), nextOn: null, next: null, dutyId: null, why: null };
  const talked = quiet?.talked ? "silent" : "never";
  const lost: DutyPlace = { ...base, place: "silent", why: quiet === null ? "unread" : noRecord ? "no_record" : talked };
  if (silent) return { ...lost, dutyId: first?.line.id ?? null };

  const plans = plansOf(open, quiet?.delayEndsOn ?? null, today);
  const agreed = plans.some((plan) => plan.agreed === "customer");
  // 끊긴 고객이 아니어도, 주고받은 적이 확인되지 않고 연락할 일정도 없으면 관리되고 있다고 하지 않는다.
  const sure = agreed || (quiet !== null && (quiet.talked !== null || plans.length > 0));
  const doubt: Pick<DutyPlace, "unsure"> = sure ? {} : { unsure: quiet === null ? "unread" : noRecord ? "no_record" : "none" };

  // 앞날의 줄이 멀어도, 고객과 정한 날이 아니면 끊긴 고객이 되는 날에 먼저 나온다.
  const limit = agreed || quiet === null ? null : plans.length > 0 ? quiet.delayEndsOn : quiet.silentOn;
  const due = open.find(({ line }) => line.dueOn <= today);
  if (due) return { ...base, place: "today", dutyId: due.line.id, ...(due.spread && limit !== null && { quietOn: limit }), ...doubt };

  if (open.length === 0 || (quiet === null && !agreed)) return lost;
  const nextOn = [...open.map(({ line }) => line.dueOn), ...(limit === null ? [] : [limit])].sort()[0]!;
  const place = checking && open.every(({ auto }) => auto) ? "checking" : "dated";
  // 그날의 줄이 없으면 끊긴 고객이 되는 날이다 — 늦어도 그날 안부 전화를 건다.
  const line = open.find((one) => one.line.dueOn === nextOn)?.line;
  const next = { kind: line?.kind ?? "check_in", policyTitle: line?.policyTitle ?? null, on: nextOn, exact: line !== undefined && place === "dated" };
  return { ...base, place, nextOn, next, ...doubt };
}
