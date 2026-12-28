/**
 * 「오늘 안내할 고객사」 아침 목록 한 장(NO.1061) — 저장된 판정·정책 단계·연락일을 하루 몫 계산(planDay)의 입력으로 바꾸고,
 * 이번 바퀴가 언제 시작됐는지를 정한다. 담당 한 명씩, 순수 함수(저장은 부르는 앱이 한다).
 */
import { supportTypeOf } from "../../engine/support-type";
import { openPlaceOf, type StagePair } from "../policy-journey/rules";
import {
  addBusinessDays,
  DAILY_PLAN_RULES,
  planDay,
  type DailyPlanRules,
  type IsDayOff,
  type PlanCompany,
  type PlanPolicy,
  type PlanReason,
  type PlanTurn,
} from "./daily-plan";
import { kstDateKey } from "./kst";
import type { DeadlineTier } from "./tier";
import type { DeadlineBucket } from "./types";

/** 업체 × 정책의 지금 단계 — 관제실 정책 단계(ConsultingPolicyJourney)의 두 칸. */
export type GuideStage = StagePair;

/** 업체 한 곳의 연락 상태(날짜는 KST YYYY-MM-DD). 줄이 없으면 아직 한 번도 연락하지 않은 업체다. */
export interface GuideState {
  nextContact: string | null;
  lastContact: string | null;
  /** 마지막으로 정책을 안내하고 고객 뜻까지 들은 날 — 이번 바퀴 시작일 뒤면 이번 바퀴를 마친 것이다. */
  guidedOn: string | null;
  /** 목록에 올랐지만 끝내지 못한 채 남은 첫날. */
  openSince: string | null;
  /** 연달아 전화를 안 받은 횟수. */
  missed: number;
}

export const EMPTY_GUIDE_STATE: GuideState = { nextContact: null, lastContact: null, guidedOn: null, openSince: null, missed: 0 };

/** 업체 × 정책 판정 한 줄에서 하루 목록이 쓰는 칸. */
export interface GuideMatch {
  bucket: Pick<DeadlineBucket, "bucketKey" | "category" | "supportType" | "applyEnd">;
  tier: DeadlineTier;
  unstructured: boolean;
  amountMaxWon: number | null;
  /** 이 업체에 맞는지 확인된 조건 수. */
  fitCount?: number;
  /** 고객 소재지를 몰라 이 지역 정책을 받을 수 있는지 못 가렸나. */
  placeUnknown?: boolean;
  /** 접수 중인 공고가 하나도 없나 — 아침 목록을 만들 때만 채운다. */
  noticeClosed?: boolean;
  stage: (GuideStage & { followUpAt?: Date | null }) | null;
  /** 「업무 현황에 추가」를 이미 눌렀나. */
  inProgress: boolean;
  /** 「해당 없음」을 이미 눌렀나. */
  dismissed: boolean;
}

export interface GuideCompany {
  key: string;
  state: GuideState;
  matches: readonly GuideMatch[];
  /** 서류를 아직 다 못 모은 정책과 그 서류 마감일 — 챙길 때가 되면 아침 목록에 오른다. */
  docs?: readonly { bucketKey: string; due: string }[];
}

/** 담당 한 명의 하루 목록 — 아침에 한 번 만들어 저장하고 그날은 바꾸지 않는다. 이름·연락처는 담지 않는다. */
export interface GuideDay {
  dateKey: string;
  roundStartedOn: string;
  rows: { key: string; reason: PlanReason; bucketKeys: string[] }[];
  /** 순서를 기다리는 업체와 예상 날짜. */
  later: PlanTurn[];
  empty: string[];
  endsOn: string;
}

/**
 * 하루 목록에서 본 정책 상태. 모르는 단계는 다시 권하지 않게 끝난 것으로 본다.
 * 신청하기로 해 업무 현황에 올린 정책은 신청이 끝날 때까지 답을 기다리는 것으로 남긴다 — 다시 연락할 날에 무엇을 물을지 보이게.
 */
export function planStateOf({ stage, inProgress, dismissed }: Pick<GuideMatch, "stage" | "inProgress" | "dismissed">): PlanPolicy["state"] {
  const place = dismissed ? null : openPlaceOf(stage);
  if (place === null) return "closed";
  if (place === "found") return inProgress ? "closed" : "new";
  return "follow";
}

/** from 다음 날부터 to 까지의 영업일 수(from 이 to 와 같거나 뒤면 0). */
export function businessDaysBetween(from: string, to: string, isDayOff: IsDayOff): number {
  let count = 0;
  for (let at = addBusinessDays(from, 1, isDayOff); at <= to; at = addBusinessDays(at, 1, isDayOff)) count += 1;
  return count;
}

/** 업체를 합칠 때 두 연락 상태를 하나로 — 약속은 이른 쪽, 연락한 날은 늦은 쪽을 남겨 약속도 기록도 잃지 않는다. */
export function mergeGuideStates(a: GuideState, b: GuideState): GuideState {
  const pick = (x: string | null, y: string | null, later: boolean) => (x === null ? y : y === null ? x : x > y === later ? x : y);
  return {
    nextContact: pick(a.nextContact, b.nextContact, false),
    lastContact: pick(a.lastContact, b.lastContact, true),
    guidedOn: pick(a.guidedOn, b.guidedOn, true),
    openSince: pick(a.openSince, b.openSince, false),
    missed: Math.max(a.missed, b.missed),
  };
}

/** 판정 한 줄 → 하루 몫 계산의 정책 한 건. */
export function planPolicyOf(m: GuideMatch): PlanPolicy {
  const state = planStateOf(m);
  // 끝났거나 신청했거나 업무 현황에 올려 둔 건의 날짜가 고객사 날짜의 출처로 보이지 않게, 더 챙길 건의 것만 옮긴다.
  const followUpAt = state === "closed" ? null : (m.stage?.followUpAt ?? null);
  return {
    bucketKey: m.bucket.bucketKey,
    category: m.bucket.category,
    supportType: supportTypeOf(m.bucket.category, m.bucket.supportType),
    tier: m.tier,
    unstructured: m.unstructured,
    applyEnd: m.bucket.applyEnd === null ? null : kstDateKey(m.bucket.applyEnd),
    amountMaxWon: m.amountMaxWon,
    fitCount: m.fitCount,
    placeUnknown: m.placeUnknown,
    noticeClosed: m.noticeClosed,
    state,
    followUpOn: followUpAt && kstDateKey(followUpAt),
  };
}

function planCompanyOf(company: GuideCompany, roundStartedOn: string): PlanCompany {
  const { nextContact, lastContact, guidedOn, openSince, missed } = company.state;
  return {
    key: company.key,
    done: guidedOn !== null && guidedOn >= roundStartedOn,
    nextContact,
    lastContact,
    openSince,
    missed,
    policies: company.matches.map(planPolicyOf),
    docs: company.docs,
  };
}

/**
 * 담당 한 명의 오늘 목록. `prevRound` 는 이 담당의 가장 최근 목록에 적힌 바퀴 시작일(처음이면 null).
 * 새 바퀴는 순서를 기다리는 업체가 없고 한 바퀴 영업일도 다 지났을 때만 시작한다 —
 * 일찍 끝냈다고 바로 다시 전화하지 않고, 전화를 안 받는 업체 하나가 새 바퀴를 막지도 않는다.
 */
export function buildGuideDay(input: {
  today: string;
  prevRound: string | null;
  companies: readonly GuideCompany[];
  isDayOff: IsDayOff;
  rules?: DailyPlanRules;
}): GuideDay {
  const { today, prevRound, companies, isDayOff } = input;
  const rules = input.rules ?? DAILY_PLAN_RULES;
  const planFrom = (roundStartedOn: string) =>
    planDay({
      today,
      dayIndex: businessDaysBetween(roundStartedOn, today, isDayOff),
      companies: companies.map((c) => planCompanyOf(c, roundStartedOn)),
      isDayOff,
      rules,
    });

  let roundStartedOn = prevRound ?? today;
  let plan = planFrom(roundStartedOn);
  const queued = plan.later.length > 0 || plan.rows.some((r) => r.reason === "turn");
  if (!queued && businessDaysBetween(roundStartedOn, today, isDayOff) >= rules.cycleDays) {
    roundStartedOn = today;
    plan = planFrom(today);
  }
  return {
    dateKey: today,
    roundStartedOn,
    rows: plan.rows.map((r) => ({ key: r.key, reason: r.reason, bucketKeys: r.picks.map((p) => p.bucketKey) })),
    later: plan.later,
    empty: plan.empty,
    endsOn: plan.endsOn,
  };
}
