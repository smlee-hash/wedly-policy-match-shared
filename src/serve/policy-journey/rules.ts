/**
 * 고객 × 정책 한 건의 단계 규칙 한 벌(NO.1092) — 순수 함수만 둔다.
 *
 * 오늘 안내 · 관제실 · 통합 화면이 모두 여기에 묻는다. 단계 이름을 직접 견주는 줄을 다른 파일에 두지 않는다:
 * 자리가 하나 늘거나 이름이 바뀔 때 빠뜨린 곳이 조용히 다른 답을 내기 때문이다.
 */
import { kstDateKey } from "../policy-deadline/kst";

export type JourneyStage = "found" | "guided" | "decided" | "applied" | "closed";
export type JourneyDecision = "go" | "hold" | "exclude";
export type JourneyResult = "approved" | "rejected" | "dropped";

/** 단계 줄의 두 칸 — 신청하기 전 자리는 이것만으로 안다. */
export interface StagePair {
  stage: string;
  decision: string | null;
}

/** 규칙이 보는 단계 줄. DB 의 단계 · 답 · 결과는 글자라 모르는 값도 올 수 있다. */
export interface JourneyState extends StagePair {
  result: string | null;
  guidedAt: Date | null;
  decidedAt: Date | null;
  retriedAt: Date | null;
  appliedAt: Date | null;
  /** 이번 도전의 돌아보기를 적었나. */
  reviewed: boolean;
}

/** 신청하기 전에 아직 할 일이 남은 자리. hold = 생각해 봄, go = 신청하기로 함. */
export type OpenPlace = "found" | "guided" | "hold" | "go";
/** declined = 신청 안 함(옛 「신청 전 포기」 포함), lost = 신청한 뒤 탈락 · 포기, won = 선정. */
export type JourneyPlace = OpenPlace | "declined" | "applied" | "lost" | "won" | "unknown";

/** 신청하기 전 자리. 신청했거나 끝났으면 null. 줄이 없으면 아직 안내하지 않은 정책이다. */
export function openPlaceOf(row: StagePair | null): OpenPlace | null {
  if (row === null) return "found";
  if (row.stage === "found" || row.stage === "guided") return row.stage;
  if (row.stage !== "decided" || row.decision === "exclude") return null;
  return row.decision === "go" ? "go" : "hold";
}

export function placeOf(row: JourneyState | null): JourneyPlace {
  const open = openPlaceOf(row);
  if (open !== null || row === null) return open ?? "found";
  switch (row.stage) {
    case "decided":
      return "declined";
    case "applied":
      return "applied";
    case "closed":
      if (row.result === "dropped") return row.appliedAt === null ? "declined" : "lost";
      if (row.result === "rejected") return "lost";
      return row.result === "approved" ? "won" : "unknown";
    default:
      return "unknown";
  }
}

export type LaterKind = "delay" | "stuck" | "missed";

/** 사람이 고른 것. `newDate` 는 「생각해 봄」인 건에 다시 연락할 날만 새로 고른 때다. */
export type JourneyRequest =
  | { action: "guide" | "reopen" | "apply" | "retry" | "review" }
  | { action: "decide"; decision: JourneyDecision; newDate?: boolean }
  | { action: "result"; result: JourneyResult }
  | { action: "later"; kind: LaterKind }
  | { action: "rewind"; to: "found" | "guided" | "decided" };

/** 사람이 옮긴 것으로 기록에 남는 동작. */
export type MoveAction = "guide" | "decide" | "apply" | "result" | "review" | "retry" | "reopen" | "rewind" | LaterKind;

/** 이동 한 번 = 기록 한 줄. 답과 결과는 이 이동이 적는 것만 싣는다. */
export interface StageMove {
  action: MoveAction;
  from: JourneyStage;
  to: JourneyStage;
  decision?: JourneyDecision;
  result?: JourneyResult;
}

export type MovePlan = { ok: true; moves: StageMove[] } | { ok: false; message: string };

const APPLY_FIRST = "신청한 기록을 먼저 남겨 주세요";
const REOPEN_FIRST = "신청하지 않기로 한 정책입니다. 「다시 열기」를 먼저 눌러 주세요";
const RETRY_FIRST = "이미 끝난 정책입니다. 「다시 도전」으로 열어 주세요";
const ALREADY_APPLIED = "이미 신청한 정책입니다";
const ALREADY_WON = "이미 선정된 정책입니다";
const UNKNOWN = "단계를 알 수 없는 정책입니다. 화면을 새로 고쳐 주세요";

/** 신청하기 전에만 되는 동작을 그 뒤에 누른 까닭. */
const PAST_OPEN: Record<Exclude<JourneyPlace, OpenPlace>, string> = {
  declined: REOPEN_FIRST,
  applied: ALREADY_APPLIED,
  lost: RETRY_FIRST,
  won: ALREADY_WON,
  unknown: UNKNOWN,
};

const no = (message: string): MovePlan => ({ ok: false, message });
const go = (...moves: StageMove[]): MovePlan => ({ ok: true, moves });

/**
 * 지금 자리에서 고른 동작을 하려면 어떤 이동을 차례로 남기는가. 되지 않는 짝이면 까닭을 돌려준다.
 * 이미 같은 답이면 빈 목록이다. 건너뛴 단계는 채우지 않는다 — 일어나지 않은 일을 기록하지 않는다.
 */
export function movesFor(state: JourneyState | null, request: JourneyRequest): MovePlan {
  const open = openPlaceOf(state);
  const place = placeOf(state);
  const from = (state?.stage ?? "found") as JourneyStage;
  const past = open === null ? PAST_OPEN[place as Exclude<JourneyPlace, OpenPlace>] : null;
  /** 고객 답을 비우고 돌아갈 자리. 안내한 적이 없으면 안내한 것으로 적지 않는다. */
  const beforeAnswer: JourneyStage = state?.guidedAt ? "guided" : "found";

  switch (request.action) {
    case "guide":
      return open === "found" ? go({ action: "guide", from, to: "guided" }) : no(past ?? "이미 안내한 정책입니다");

    case "decide": {
      const { decision } = request;
      const decide: StageMove = { action: "decide", from: "guided", to: "decided", decision };
      const guide: StageMove = { action: "guide", from: "found", to: "guided" };
      switch (open) {
        case "found":
          return go(guide, decide);
        case "guided":
          return go(decide);
        case "hold":
          if (decision === state?.decision) return request.newDate ? go({ ...decide, from }) : go();
          return go({ action: "reopen", from, to: beforeAnswer }, ...(beforeAnswer === "found" ? [guide] : []), decide);
        case "go":
          // 담당자가 다시 도전하기로 한 건은 이번 도전의 고객 답이 아직 없다 — 무엇이든 고객 답으로 받는다.
          if (decision === "exclude" || (state !== null && isStaffRetry(state))) return go({ ...decide, from });
          return no("신청하기로 한 정책은 「신청 안 함」으로만 바꿀 수 있습니다");
        default:
          return no(past ?? UNKNOWN);
      }
    }

    case "reopen":
      if (open === "hold" || place === "declined") return go({ action: "reopen", from, to: beforeAnswer });
      if (open === "go") return no("신청하기로 한 정책은 「이 단계로 되돌리기」로 되돌려 주세요");
      return no(past ?? "아직 고객 답을 받지 않은 정책입니다");

    case "apply":
      return past === null ? go({ action: "apply", from, to: "applied" }) : no(past);

    case "result":
      if (place === "applied") return go({ action: "result", from, to: "closed", result: request.result });
      return no(past === null ? APPLY_FIRST : past);

    case "retry":
      if (place === "lost") return go({ action: "retry", from, to: "decided", decision: "go" });
      if (place === "applied") return no("아직 결과가 나오지 않은 정책입니다");
      return no(past ?? APPLY_FIRST);

    case "review":
      if (place === "declined" || place === "lost" || place === "won") return go({ action: "review", from, to: from });
      return no(place === "unknown" ? UNKNOWN : "끝난 정책에만 돌아보기를 적을 수 있습니다");

    case "later": {
      const { kind } = request;
      const ended = place === "lost" || place === "won";
      const able = open !== null || (kind !== "missed" && place === "applied") || (kind === "delay" && ended && state?.reviewed === false);
      return able ? go({ action: kind, from, to: from }) : no(ended ? "이미 끝난 정책입니다" : (past ?? UNKNOWN));
    }

    case "rewind": {
      if (open === "found") return no("아직 안내하지 않은 정책입니다");
      if (open === null && place !== "applied") return no(past ?? UNKNOWN);
      // 앞 단계로만 돌아간다. 고객 답 없이 신청했던 건은 답이 있던 것처럼 되돌리지 않는다.
      const { to } = request;
      if (to === "found") return go({ action: "rewind", from, to });
      if (to === from) return no("이미 그 단계입니다");
      if (to === "guided") return go({ action: "rewind", from, to: beforeAnswer });
      if (place !== "applied") return no("신청한 정책만 「신청」 단계로 되돌릴 수 있습니다");
      return go({ action: "rewind", from, to: state?.decision ? "decided" : beforeAnswer });
    }
  }
}

/**
 * 「신청하기로 함」이 담당자의 「다시 도전」인가. 고객이 그 뒤에 답하면 답한 때가 바뀌어 저절로 고객 답이 된다.
 * 도전 번호로는 가를 수 없다 — 둘째 도전에서 고객이 답한 건도 번호가 2다.
 */
export function isStaffRetry(row: { decision: string | null; decidedAt: Date | null; retriedAt: Date | null }): boolean {
  return row.decision === "go" && row.retriedAt !== null && row.retriedAt.getTime() === row.decidedAt?.getTime();
}

export interface FoundTimes {
  stage: string;
  version: number;
  attempt: number;
  guidedAt: Date | null;
  decidedAt: Date | null;
  retriedAt: Date | null;
  followUpAt: Date | null;
  dutySince: Date | null;
}

/**
 * 새벽 맞춤이 만든 뒤 아무도 손대지 않은 「찾음」 줄. 진행하던 건이 아니다.
 * 자동 맞춤은 판 번호를 올리지 않고 사람이 저장하면 오르므로, 되돌려서 찾음이 된 줄은 여기 들지 않는다.
 */
export function isUntouched(row: FoundTimes): boolean {
  if (row.stage !== "found" || row.version !== 1 || row.attempt !== 1) return false;
  return [row.guidedAt, row.decidedAt, row.retriedAt, row.followUpAt, row.dutySince].every((at) => at === null);
}

export interface DutyTimes {
  dueAt: Date | null;
  guidedAt: Date | null;
  decidedAt: Date | null;
  appliedAt: Date | null;
  closedAt: Date | null;
  goneAt: Date | null;
}

/** 안내하지 않았지만 기한 안에 일이 끝나, 안내할 의무에서 빠진 줄인가. */
export function leftDutyInTime(row: DutyTimes): boolean {
  if (row.guidedAt !== null || row.dueAt === null) return false;
  const due = kstDateKey(row.dueAt);
  return [row.decidedAt, row.appliedAt, row.closedAt, row.goneAt].some((at) => at !== null && kstDateKey(at) <= due);
}
