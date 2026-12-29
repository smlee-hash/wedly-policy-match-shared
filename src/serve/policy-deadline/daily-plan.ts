/**
 * 「오늘 안내할 고객사」 계산(NO.1061) — 하루 몫만 끝내면 한 바퀴(기본 20영업일) 안에 맡은 업체를 모두 한 번씩 안내하게 나눈다.
 * 담당 한 명씩 계산한다. 순수 함수라 저장·시각·쉬는 날 판정은 부르는 쪽이 넘긴다(날짜는 모두 KST YYYY-MM-DD 글자).
 */
import { SUPPORT_TYPE_CATEGORY, type SupportType } from "../../engine/support-type";
import { addBusinessDays, addDays, daysBeforeClose, type IsDayOff } from "./business-days";
import { DOCS_DUE_RULES, docsWatchFrom } from "./docs-due";
import { TIER_RANK, type DeadlineTier } from "./tier";

export { addBusinessDays, type IsDayOff } from "./business-days";

export interface DailyPlanRules {
  /** 한 바퀴 영업일 수. */
  cycleDays: number;
  /** 순서와 상관없이 앞당겨 넣는 「곧 마감되는 자부담 없는 현금」의 하루 상한. */
  urgentPerDay: number;
  /** 안내한 날부터 서류를 모으기 시작할 때까지 있어야 하는 날수. */
  prepareDays: number;
  /** 서둘러 모으면 되는 날수. 이보다 촉박한 정책만 뒤로 보낸다 — 서류 마감(14일 전)이 지났다고 뒤로 미루면 아직 되는 정책을 놓친다. */
  rushDays: number;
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
  rushDays: 7,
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
  /** 이 업체에 맞는지 확인된 조건 수 — 세지 않은 판정이면 비운다. */
  fitCount?: number;
  /** 고객 소재지를 몰라 이 지역 정책을 받을 수 있는지 못 가렸나. */
  placeUnknown?: boolean;
  /** 접수 중인 공고가 하나도 없나 — 「다시 볼 날」을 잡아 둔 것이 아니면 새로 고르지 않는다. */
  noticeClosed?: boolean;
  /** 담당자가 정한 「다시 볼 날」 — 열린 건만 싣는다. */
  followUpOn?: string | null;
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
  /** 연달아 전화를 안 받은 횟수. */
  missed?: number;
  /** 신청하기로 했는데 서류가 덜 모인 정책과 서류 마감일. */
  docs?: readonly { bucketKey: string; due: string }[];
}

/** 오늘 목록에 오른 까닭 — 약속한 날, 서류 챙기기, 곧 마감, 이번 바퀴 순서. */
export type PlanReason = "promise" | "docs" | "urgent" | "turn";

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

/** 덜 확인된 정도 — 0 확인된 조건이 있음(세지 않은 판정도), 1 확인된 조건이 없음, 2 지역이 맞는지도 모름. */
const doubtRank = (p: PlanPolicy): number => (p.placeUnknown ? 2 : Number(p.fitCount === 0));
/** 먼저 말할 자부담 없는 현금인가 — 조건 확인과 상관없지만, 다른 지역 것일 수 있으면 아니다. */
const isFreeCash = (p: PlanPolicy): boolean => kindRank(p) === 0 && !p.placeUnknown;

/** 이날 안내해도 서류 마감까지 준비할 수 있는 가장 이른 공고 마감일. */
const reachableFrom = (dateKey: string, rules: DailyPlanRules): string => addDays(dateKey, rules.prepareDays + DOCS_DUE_RULES.leadDays);
/** 지금 안내하면 서둘러도 늦는가(뒤로 보내는 정렬 값). */
const tooLate = (applyEnd: string | null, today: string, rules: DailyPlanRules): number =>
  Number(applyEnd !== null && applyEnd < addDays(today, rules.prepareDays + rules.rushDays));
/** 공고 마감이 아직 안 지났나. */
export const isOpenOn = (p: PlanPolicy, today: string): boolean => p.applyEnd === null || p.applyEnd >= today;
/** 「다시 볼 날」이 아직 안 왔나 — 담당자가 미룬 건은 그 날까지 어느 까닭으로도 고르지 않는다. */
export const isPostponed = (p: PlanPolicy, today: string): p is PlanPolicy & { followUpOn: string } =>
  p.followUpOn != null && p.followUpOn > today;

/** 고객과 잡은 날 — 다음 연락일이 어느 정책의 「다시 볼 날」과도 다를 때만 그 날이다. */
export const promisedDayOf = (nextContact: string | null, policies: readonly PlanPolicy[]): string | null =>
  policies.some((p) => p.followUpOn === nextContact) ? null : nextContact;

/** 아직 말하지 않은 정책인가 — 조건 정리 전이거나 접수가 끝난 것은 뺀다. 담당자가 「다시 볼 날」을 잡아 둔 것은 접수가 끝났어도 그날 보인다. */
const isFresh = (p: PlanPolicy): boolean => p.state === "new" && !p.unstructured && !(p.noticeClosed && p.followUpOn == null);

/**
 * 업체 한 곳에 오늘 말할 정책 — 지난번에 안내한 정책(follow)이 먼저고, 새 정책은 자부담 없는 현금 → 맞는 조건이 확인된 것 → 종류 → 맞을 확률 → 마감 → 금액 순.
 * 마감이 지난 것·접수가 끝난 것·조건 정리 전은 고르지 않고, 「낮음」은 다른 새 정책이 하나도 없을 때만 고른다.
 * 맞는 조건이 하나도 확인되지 않은 정책은 지금 말해도 늦지 않은 다른 정책이 없을 때만 고른다 — 없으면 거의 모든 업체에 같은 정책이 나온다.
 * 고객 소재지를 몰라 지역을 못 가린 정책도 그렇다. 자부담 없는 현금이어도 먼저 말하지 않는다 — 다른 지역 지원금을 급하다고 알리게 된다.
 */
export function pickPolicies(policies: readonly PlanPolicy[], today: string, rules: DailyPlanRules = DAILY_PLAN_RULES): PlanPolicy[] {
  const alive = policies.filter((p) => isOpenOn(p, today) && !isPostponed(p, today));
  const follow = alive.filter((p) => p.state === "follow").sort((a, b) => compareDate(a.applyEnd, b.applyEnd) || compareText(a.bucketKey, b.bucketKey));
  const fresh = alive.filter(isFresh);
  const likely = fresh.filter((p) => p.tier !== "low");
  const usable = likely.length > 0 ? likely : fresh;
  // 업체 × 정책 판정을 따로 저장하게 되면 그 판정을 확인된 조건 수보다 먼저 본다.
  const proven = usable.filter((p) => isFreeCash(p) || doubtRank(p) === 0);
  const next = (proven.some((p) => !tooLate(p.applyEnd, today, rules)) ? proven : usable).sort(
    (a, b) =>
      tooLate(a.applyEnd, today, rules) - tooLate(b.applyEnd, today, rules) ||
      Number(isFreeCash(b)) - Number(isFreeCash(a)) ||
      doubtRank(a) - doubtRank(b) ||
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

/** 오늘까지 온 약속 가운데 이른 날 — 다음 연락일과, 마지막 연락 뒤에 온 정책의 「다시 볼 날」. 연락하고 나면 다시 오르지 않는다. */
function promiseDue({ nextContact, lastContact, policies }: PlanCompany, today: string): string | null {
  const followUps = policies.flatMap((p) => (p.state !== "closed" && p.followUpOn && p.followUpOn > (lastContact ?? "") ? [p.followUpOn] : []));
  return [nextContact, ...followUps].filter((on): on is string => !!on && on <= today).sort()[0] ?? null;
}

/**
 * 담당 한 명의 오늘 목록. 약속한 날이 된 곳, 서류를 챙길 곳, 곧 마감되는 곳은 하루 몫과 별개로 더하고,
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
  const compareClosing = (a: string | null, b: string | null): number => tooLate(a, today, rules) - tooLate(b, today, rules) || compareDate(a, b);
  /**
   * until 까지 기다렸다 말하면 서류 마감을 못 지키는 새 「자부담 없는 현금」 — 지금 말하면 지킬 수 있는 것부터, 마감이 가까운 것부터.
   * 이미 서류 마감을 지키기 어려운 것도 신청은 할 수 있으므로 버리지 않고 뒤에 둔다.
   */
  const closingCash = (company: PlanCompany, until: string): PlanPolicy | undefined =>
    company.policies
      .filter((p) => isFresh(p) && p.tier !== "low" && p.supportType === "cashFree" && !p.placeUnknown && !isPostponed(p, today))
      .filter((p) => p.applyEnd !== null && p.applyEnd >= ready && p.applyEnd < reachableFrom(until, rules))
      .sort((a, b) => compareClosing(a.applyEnd, b.applyEnd) || compareText(a.bucketKey, b.bucketKey))[0];
  /** 곧 마감되는 정책에 맨 앞 한 자리를 준다. */
  const withClosing = (picks: readonly PlanPolicy[], closing: PlanPolicy): PlanPolicy[] =>
    [closing, ...picks.filter((p) => p.bucketKey !== closing.bucketKey)].slice(0, rules.picksPerCompany);

  /** 서류 마감이 다가와 오늘부터 매일 챙길 정책 — 서류 마감이 이른 것부터. */
  const chasing = (company: PlanCompany) =>
    (company.docs ?? [])
      .filter(({ due }) => docsWatchFrom(due, isDayOff) <= today)
      .sort((a, b) => compareText(a.due, b.due) || compareText(a.bucketKey, b.bucketKey))
      .flatMap(({ bucketKey, due }) =>
        company.policies.filter((p) => p.bucketKey === bucketKey && !isPostponed(p, today)).map((policy) => ({ policy, due })),
      );

  // 답을 기다리는 정책이 자리를 다 채워도 다음 바퀴 전에 마감되는 「자부담 없는 현금」은 한 자리를 받는다.
  const nextRound = addBusinessDays(today, rules.cycleDays, isDayOff);
  const seats = companies.map((company) => {
    const picks = pickPolicies(company.policies, today, rules);
    const closing = closingCash(company, nextRound);
    const chase = chasing(company);
    const listed = !closing || picks.includes(closing) ? picks : withClosing(picks, closing);
    // 미룬 건뿐인 곳은 안내할 정책이 없는 곳이 아니다. 이미 진행하거나 마감이 지난 건의 날짜는 미룬 것으로 치지 않는다.
    const held = listed.length === 0 && company.policies.some((p) => p.state !== "closed" && isOpenOn(p, today) && isPostponed(p, today));
    return { company, own: picks, picks: listed, chase, held };
  });
  const withPicks = seats.filter((s) => s.picks.length > 0);
  // 이번 바퀴에 끝낸 곳은 더 안내할 정책이 없어도 센다 — 빼면 끝낼수록 하루 몫이 줄어 한 바퀴가 늘어진다. 미룬 곳도 같다.
  const total = seats.filter((s) => s.picks.length > 0 || s.company.done || s.held).length;

  // 약속은 안내할 정책이 모두 마감돼도 지킨다 — 빈 목록으로 올려 담당이 상황을 알리게 한다.
  const promised = seats
    .map((seat) => ({ ...seat, on: promiseDue(seat.company, today) }))
    .filter(({ on }) => on !== null)
    .sort((a, b) => compareDate(a.on, b.on) || compareText(a.company.key, b.company.key));

  // 서류는 다 모일 때까지 매일 챙긴다 — 이미 이번 바퀴를 마쳤거나 다시 연락할 날이 남았어도 올린다.
  const promisedKeys = new Set(promised.map((s) => s.company.key));
  const chased = seats
    .filter(({ company, chase }) => chase.length > 0 && !promisedKeys.has(company.key))
    .sort((a, b) => compareText(a.chase[0].due, b.chase[0].due) || compareText(a.company.key, b.company.key));
  const chasedKeys = new Set(chased.map((s) => s.company.key));

  // 고객사 날짜가 미룬 건 하나의 「다시 볼 날」일 뿐이면 남은 새 정책의 차례를 막지 않는다. 고객과 잡은 약속과 다시 걸 날은 지킨다.
  const awaitsTurn = ({ nextContact, missed, policies }: PlanCompany): boolean =>
    nextContact === null ||
    (nextContact > today &&
      !missed &&
      promisedDayOf(nextContact, policies) === null &&
      pickPolicies(policies.filter((p) => p.state === "new"), today, rules).length > 0);

  const queue = withPicks
    .filter(({ company }) => !company.done && awaitsTurn(company) && !chasedKeys.has(company.key))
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
  // 바퀴가 정한 날보다 길어지면 다음 바퀴도 그만큼 늦게 시작한다.
  const cycleLength = Math.max(rules.cycleDays, dayIndex + 1 + daysFor(rest.length, total, dayIndex + 1, rules.cycleDays));
  const turnOn = (at: number): string => addBusinessDays(today, daysFor(at + 1, total, dayIndex + 1, rules.cycleDays), isDayOff);
  const nextTurn = new Map(rest.map(({ company }, at) => [company.key, turnOn(at)]));
  const taken = new Set([...promised, ...chased, ...turns].map((s) => s.company.key));
  const urgent = withPicks
    .filter(({ company }) => !taken.has(company.key))
    .flatMap((seat) => {
      const { company } = seat;
      // 차례를 기다리는 곳의 고객사 날짜는 미룬 건의 것이라, 예상 차례 날을 먼저 본다.
      const until =
        nextTurn.get(company.key) ?? company.nextContact ?? addBusinessDays(company.lastContact ?? today, cycleLength, isDayOff);
      const closing = closingCash(company, until);
      if (!closing) return [];
      // 자리는 한 번만 준다 — 위에서 다른 현금 지원에 준 자리 위에 또 주면 진행하던 건이 두 개 밀린다.
      return [{ company, picks: withClosing(seat.own, closing), chase: seat.chase, end: closing.applyEnd }];
    })
    .sort((a, b) => compareClosing(a.end, b.end) || compareText(a.company.key, b.company.key))
    .slice(0, rules.urgentPerDay);

  // 챙길 서류가 있는 정책은 맨 앞에 놓고, 업체당 안내 수를 넘어도 빼지 않는다.
  const row =
    (reason: PlanReason) =>
    ({ company, picks, chase }: { company: PlanCompany; picks: PlanPolicy[]; chase: { policy: PlanPolicy }[] }): PlanRow => {
      const first = chase.map((c) => c.policy);
      const others = picks.filter((p) => !first.includes(p)).slice(0, Math.max(rules.picksPerCompany - first.length, 0));
      return { key: company.key, reason, picks: [...first, ...others] };
    };
  const pulled = new Set(urgent.map((s) => s.company.key));
  // 앞당긴 곳이 빠진 만큼 뒤 순서도 당긴다.
  const later = rest
    .filter(({ company }) => !pulled.has(company.key))
    .map(({ company }, at) => ({ key: company.key, on: turnOn(at) }));
  return {
    rows: [...promised.map(row("promise")), ...chased.map(row("docs")), ...urgent.map(row("urgent")), ...turns.map(row("turn"))],
    later,
    empty: seats.filter((s) => s.picks.length === 0 && !s.held && !taken.has(s.company.key)).map((s) => s.company.key),
    endsOn: addBusinessDays(today, daysFor(later.length, total, dayIndex + 1, rules.cycleDays), isDayOff),
  };
}

/** planned 가 가장 이른 마감의 하루 앞 근무일보다 늦으면 그날로 당긴다. 그날이 내일보다 이르면 다음 영업일이다. */
function beforeClosing(today: string, planned: string, closing: readonly (string | null)[], isDayOff: IsDayOff): string {
  const limit = closing
    .filter((end): end is string => end !== null && end >= today)
    .map((end) => daysBeforeClose(end, 1, isDayOff))
    .sort(compareText)[0];
  if (limit === undefined || limit >= planned) return planned;
  return limit > today ? limit : addBusinessDays(today, 1, isDayOff);
}

/** 다음 연락일로 고를 수 있는 앞날(일). */
export const GUIDE_AHEAD_DAYS = 366;

/** 정책마다 남긴 통화 결과 — go 신청하기로 함, hold 생각해 봄, no 신청 안 함. */
export type GuideAnswer = "go" | "hold" | "no";

const retryGap = (missed: number, { retryDays }: DailyPlanRules): number => retryDays[Math.min(Math.max(missed, 1), retryDays.length) - 1];

/** 고객과 정한 날이 아니라, 전화를 안 받아 `afterCall` 이 다시 걸기로 잡은 날인가. */
export const isRetryDay = (
  on: string,
  { missed, lastContact }: { missed: number; lastContact: string | null },
  isDayOff: IsDayOff,
  rules: DailyPlanRules = DAILY_PLAN_RULES,
): boolean => missed > 0 && lastContact !== null && on <= addBusinessDays(lastContact, retryGap(missed, rules), isDayOff);

/**
 * 결과를 저장할 때 다음 연락일과 이번 바퀴를 마쳤는지.
 * 오늘 묻지 못한 답 대기 정책이 남아 있으면 부르는 쪽이 answers 에 hold 로 넣는다 — 남은 약속이 사라지지 않게.
 * 답을 기다리는 정책의 신청 마감이 그 전에 오면 마감 하루 앞 근무일로 당긴다(`closing` — 그 정책들의 마감).
 * 전화를 안 받았으면(reached 거짓) 마친 것으로 치지 않고 missed(이번까지 연달아 안 받은 횟수)에 따라 다시 잡는다.
 */
export function afterCall(input: {
  today: string;
  reached: boolean;
  answers: readonly GuideAnswer[];
  missed: number;
  closing: readonly (string | null)[];
  isDayOff: IsDayOff;
  rules?: DailyPlanRules;
}): { nextContact: string | null; done: boolean } {
  const { today, reached, answers, missed, closing, isDayOff } = input;
  const rules = input.rules ?? DAILY_PLAN_RULES;
  const after = (days: number): string => beforeClosing(today, addBusinessDays(today, days, isDayOff), closing, isDayOff);
  if (!reached) return { nextContact: after(retryGap(missed, rules)), done: false };
  const waiting = answers.some((a) => a !== "no");
  return { nextContact: waiting ? after(rules.followUpDays) : null, done: true };
}
