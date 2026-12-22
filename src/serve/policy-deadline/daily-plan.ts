/**
 * 「오늘 안내할 고객사」 계산(NO.1061) — 하루 몫만 끝내면 한 바퀴(기본 20영업일) 안에 맡은 업체를 모두 한 번씩 안내하게 나눈다.
 * 담당 한 명씩 계산한다. 순수 함수라 저장·시각·쉬는 날 판정은 부르는 쪽이 넘긴다(날짜는 모두 KST YYYY-MM-DD 글자).
 */
import { SUPPORT_TYPE_CATEGORY, type SupportType } from "../../engine/support-type";
import { TIER_RANK, type DeadlineTier } from "./tier";

export interface DailyPlanRules {
  /** 한 바퀴 영업일 수. */
  cycleDays: number;
  /** 순서와 상관없이 앞당겨 넣는 「곧 마감되는 자부담 없는 현금」의 하루 상한. */
  urgentPerDay: number;
  /** 마감까지 이 날수가 안 남은 정책은 준비할 시간이 없어 뒤로 보낸다. */
  prepareDays: number;
  /** 업체 한 곳에 한 번에 안내할 정책 수. */
  picksPerCompany: number;
  /** 신청하기로 함·생각해 봄 뒤 다시 연락하는 영업일 수. */
  followUpDays: number;
  /** 전화를 안 받은 횟수(1번째부터)에 따라 다시 거는 영업일 수. 마지막 값을 되풀이한다. */
  retryDays: readonly number[];
}

export const DAILY_PLAN_RULES: DailyPlanRules = {
  cycleDays: 20,
  urgentPerDay: 2,
  prepareDays: 3,
  picksPerCompany: 3,
  followUpDays: 3,
  retryDays: [1, 2, 5],
};

/** 업체 한 곳에 맞는 정책 한 건 — `state`: new 아직 안내 안 함, follow 안내했고 답을 기다림, closed 신청 안 함·이미 진행. */
export interface PlanPolicy {
  bucketKey: string;
  category: string;
  supportType: SupportType | null;
  tier: DeadlineTier;
  unstructured: boolean;
  applyEnd: string | null;
  amountMaxWon: number | null;
  state: "new" | "follow" | "closed";
}

export interface PlanCompany {
  key: string;
  policies: readonly PlanPolicy[];
  /** 이번 바퀴에 이미 안내를 마쳤나. */
  done: boolean;
  /** 다시 연락하기로 한 날. */
  nextContact: string | null;
  /** 마지막으로 연락한 날. */
  lastContact: string | null;
  /** 목록에 올랐지만 끝내지 못한 채 남은 첫날. */
  openSince: string | null;
}

/** 오늘 목록에 오른 까닭 — 약속한 날, 곧 마감, 이번 바퀴 순서. */
export type PlanReason = "promise" | "urgent" | "turn";

export interface PlanRow {
  key: string;
  reason: PlanReason;
  picks: PlanPolicy[];
}

export interface PlanTurn {
  key: string;
  on: string;
}

export interface DayPlan {
  rows: PlanRow[];
  /** 이번 바퀴 순서를 아직 기다리는 업체와 지금 속도로 순서가 오는 날(오늘 목록에 오른 곳은 뺀다). */
  later: PlanTurn[];
  /** 안내할 정책이 없는 업체. */
  empty: string[];
  /** 지금 속도로 이번 바퀴가 끝나는 날. */
  endsOn: string;
}

/** 쉬는 날(주말·공휴일)인가 — 앱의 달력을 받는다. */
export type IsDayOff = (dateKey: string) => boolean;

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (dateKey: string, n: number): string =>
  new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** dateKey 다음 날부터 세어 n번째 영업일. n 이 0 이하면 그날 그대로. */
export function addBusinessDays(dateKey: string, n: number, isDayOff: IsDayOff): string {
  let at = dateKey;
  for (let left = n; left > 0; ) {
    at = addDays(at, 1);
    if (!isDayOff(at)) left -= 1;
  }
  return at;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** 날짜 비교 — null 은 뒤. */
const compareDate = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : compareText(a, b);

/** 먼저 말할 종류 — 자부담 없는 현금, 마감 있는 지원금, 정책자금, 그 밖, 현금이 아닌 지원 순. */
function kindRank(p: PlanPolicy): number {
  if (p.category === "정책자금") return 2;
  if (p.category !== SUPPORT_TYPE_CATEGORY) return 3;
  if (p.supportType === "cashFree") return 0;
  if (p.supportType === "nonCash") return 4;
  return p.applyEnd === null ? 3 : 1;
}

/**
 * 업체 한 곳에 오늘 말할 정책 — 지난번에 안내한 정책(follow)이 먼저고, 새 정책은 종류 → 맞을 확률 → 마감 → 금액 순.
 * 마감이 지난 것·조건 정리 전은 고르지 않고, 「낮음」은 다른 새 정책이 하나도 없을 때만 고른다.
 */
export function pickPolicies(policies: readonly PlanPolicy[], today: string, rules: DailyPlanRules = DAILY_PLAN_RULES): PlanPolicy[] {
  const alive = policies.filter((p) => p.applyEnd === null || p.applyEnd >= today);
  const follow = alive.filter((p) => p.state === "follow").sort((a, b) => compareDate(a.applyEnd, b.applyEnd) || compareText(a.bucketKey, b.bucketKey));
  const fresh = alive.filter((p) => p.state === "new" && !p.unstructured);
  const likely = fresh.filter((p) => p.tier !== "low");
  const ready = addDays(today, rules.prepareDays);
  const late = (p: PlanPolicy) => Number(p.applyEnd !== null && p.applyEnd < ready);
  const next = (likely.length > 0 ? likely : fresh).sort(
    (a, b) =>
      late(a) - late(b) ||
      kindRank(a) - kindRank(b) ||
      TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
      compareDate(a.applyEnd, b.applyEnd) ||
      (b.amountMaxWon ?? 0) - (a.amountMaxWon ?? 0) ||
      compareText(a.bucketKey, b.bucketKey),
  );
  return [...follow, ...next].slice(0, rules.picksPerCompany);
}

/** 바퀴의 앞 days 영업일 동안 끝내기로 한 업체 수. */
const dueBy = (total: number, days: number, cycleDays: number): number => Math.ceil((total * Math.min(days, cycleDays)) / cycleDays);

/** 바퀴의 dayIndex(0부터)번째 영업일에 맡을 업체 수 — 앞날부터 고르게 나눠 다 더하면 total 이 된다. */
export function quotaOf(total: number, dayIndex: number, cycleDays: number): number {
  return dayIndex < cycleDays ? dueBy(total, dayIndex + 1, cycleDays) - dueBy(total, dayIndex, cycleDays) : Math.ceil(total / cycleDays);
}

/** 앞으로 n곳을 하루 몫씩 끝내는 데 걸리는 영업일 수. */
function daysFor(n: number, total: number, dayIndex: number, cycleDays: number): number {
  let days = 0;
  for (let left = n; left > 0; days++) left -= quotaOf(total, dayIndex + days, cycleDays);
  return days;
}

/**
 * 담당 한 명의 오늘 목록. 약속한 날이 된 곳과 곧 마감되는 곳은 하루 몫과 별개로 더하고,
 * 하루 몫은 어제까지 못 끝낸 곳부터 채운다 — 밀려도 하루 양은 늘지 않고 끝나는 날이 늦어진다.
 */
export function planDay(input: {
  today: string;
  /** 이번 바퀴가 시작된 뒤 지난 영업일 수(첫날 0). */
  dayIndex: number;
  companies: readonly PlanCompany[];
  isDayOff: IsDayOff;
  rules?: DailyPlanRules;
}): DayPlan {
  const { today, dayIndex, companies, isDayOff } = input;
  const rules = input.rules ?? DAILY_PLAN_RULES;
  const ready = addDays(today, rules.prepareDays);
  /** until 전에 마감돼 지금 말하지 않으면 놓치는 새 「자부담 없는 현금」 가운데 마감이 가장 가까운 것. */
  const closingCash = (company: PlanCompany, until: string): PlanPolicy | undefined =>
    company.policies
      .filter((p) => p.state === "new" && !p.unstructured && p.tier !== "low" && p.supportType === "cashFree")
      .filter((p) => p.applyEnd !== null && p.applyEnd >= ready && p.applyEnd < until)
      .sort((a, b) => compareDate(a.applyEnd, b.applyEnd) || compareText(a.bucketKey, b.bucketKey))[0];

  // 답을 기다리는 정책이 자리를 다 채워도 다음 바퀴 전에 마감되는 「자부담 없는 현금」은 한 자리를 받는다.
  const nextRound = addBusinessDays(today, rules.cycleDays, isDayOff);
  const seats = companies.map((company) => {
    const picks = pickPolicies(company.policies, today, rules);
    const closing = closingCash(company, nextRound);
    return { company, picks: !closing || picks.includes(closing) ? picks : [closing, ...picks].slice(0, rules.picksPerCompany) };
  });
  const withPicks = seats.filter((s) => s.picks.length > 0);
  // 이번 바퀴에 끝낸 곳은 더 안내할 정책이 없어도 센다 — 빼면 끝낼수록 하루 몫이 줄어 한 바퀴가 늘어진다.
  const total = seats.filter((s) => s.picks.length > 0 || s.company.done).length;

  // 약속은 안내할 정책이 모두 마감돼도 지킨다 — 빈 목록으로 올려 담당이 상황을 알리게 한다.
  const promised = seats
    .filter(({ company }) => company.nextContact !== null && company.nextContact <= today)
    .sort((a, b) => compareDate(a.company.nextContact, b.company.nextContact) || compareText(a.company.key, b.company.key));

  const queue = withPicks
    .filter(({ company }) => !company.done && company.nextContact === null)
    .sort(
      (a, b) =>
        compareDate(a.company.openSince, b.company.openSince) ||
        compareDate(a.picks[0].applyEnd, b.picks[0].applyEnd) ||
        compareText(a.company.lastContact ?? "", b.company.lastContact ?? "") ||
        compareText(a.company.key, b.company.key),
    );
  // 업체가 적어 오늘 몫이 0이어도 밀린 곳이 있으면 한 곳은 올린다 — 어제 못 한 곳이 목록에서 사라지지 않게.
  const behind = queue.length > total - dueBy(total, dayIndex, rules.cycleDays);
  const quota = Math.max(quotaOf(total, dayIndex, rules.cycleDays), behind ? 1 : 0);
  const turns = queue.slice(0, quota);
  const rest = queue.slice(quota);

  // 다음 순서를 기다리면 놓치는 「자부담 없는 현금」 — 기다리는 곳은 예상 순서 날, 이미 끝낸 곳은 다음 바퀴의 같은 자리까지.
  const turnOn = (at: number): string => addBusinessDays(today, daysFor(at + 1, total, dayIndex + 1, rules.cycleDays), isDayOff);
  const nextTurn = new Map(rest.map(({ company }, at) => [company.key, turnOn(at)]));
  const taken = new Set([...promised, ...turns].map((s) => s.company.key));
  const urgent = withPicks
    .filter(({ company }) => !taken.has(company.key))
    .flatMap((seat) => {
      const { company } = seat;
      const until =
        company.nextContact ?? nextTurn.get(company.key) ?? addBusinessDays(company.lastContact ?? today, rules.cycleDays, isDayOff);
      const closing = closingCash(company, until);
      if (!closing) return [];
      const others = seat.picks.filter((p) => p.bucketKey !== closing.bucketKey);
      return [{ company, picks: [closing, ...others].slice(0, rules.picksPerCompany), end: closing.applyEnd }];
    })
    .sort((a, b) => compareDate(a.end, b.end) || compareText(a.company.key, b.company.key))
    .slice(0, rules.urgentPerDay);

  const row = (reason: PlanReason) => (s: { company: PlanCompany; picks: PlanPolicy[] }): PlanRow => ({ key: s.company.key, reason, picks: s.picks });
  const pulled = new Set(urgent.map((s) => s.company.key));
  // 앞당긴 곳이 빠진 만큼 뒤 순서도 당긴다.
  const later = rest
    .filter(({ company }) => !pulled.has(company.key))
    .map(({ company }, at) => ({ key: company.key, on: turnOn(at) }));
  return {
    rows: [...promised.map(row("promise")), ...urgent.map(row("urgent")), ...turns.map(row("turn"))],
    later,
    empty: seats.filter((s) => s.picks.length === 0 && !taken.has(s.company.key)).map((s) => s.company.key),
    endsOn: addBusinessDays(today, daysFor(later.length, total, dayIndex + 1, rules.cycleDays), isDayOff),
  };
}

/** 정책마다 남긴 통화 결과 — go 신청하기로 함, hold 생각해 봄, no 신청 안 함. */
export type GuideAnswer = "go" | "hold" | "no";

/**
 * 결과를 저장할 때 다음 연락일과 이번 바퀴를 마쳤는지.
 * 오늘 묻지 못한 답 대기 정책이 남아 있으면 부르는 쪽이 answers 에 hold 로 넣는다 — 남은 약속이 사라지지 않게.
 * 전화를 안 받았으면(reached 거짓) 마친 것으로 치지 않고 missed(이번까지 연달아 안 받은 횟수)에 따라 다시 잡는다.
 */
export function afterCall(input: {
  today: string;
  reached: boolean;
  answers: readonly GuideAnswer[];
  missed: number;
  isDayOff: IsDayOff;
  rules?: DailyPlanRules;
}): { nextContact: string | null; done: boolean } {
  const { today, reached, answers, missed, isDayOff } = input;
  const rules = input.rules ?? DAILY_PLAN_RULES;
  if (!reached) {
    const gap = rules.retryDays[Math.min(Math.max(missed, 1), rules.retryDays.length) - 1];
    return { nextContact: addBusinessDays(today, gap, isDayOff), done: false };
  }
  const waiting = answers.some((a) => a !== "no");
  return { nextContact: waiting ? addBusinessDays(today, rules.followUpDays, isDayOff) : null, done: true };
}
