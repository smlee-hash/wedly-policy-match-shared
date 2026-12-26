/**
 * 작업판 저장 통로(NO.1092)가 주고받는 모양.
 *
 * 본문을 읽는 일은 `action-body.ts`, 건을 찾는 일은 `load-case.ts`, 차례는 `actions.ts` 가 맡는다.
 * 동작마다 할 일은 `steps/` 에 있고, 단계 줄은 `write.ts` 한 곳만 쓴다.
 */
import type { FailureCategory, FailureChannel } from "../../customer-outcome/failure";
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { OutcomeApp } from "../../customer-outcome/types";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { IsDayOff } from "../policy-deadline/business-days";
import { DeadlineProgressError } from "../policy-deadline/progress";
import type { DismissReason } from "../policy-deadline/types";
import type { Json } from "./fields";
import type { JourneyDecision, JourneyResult, JourneyState, LaterKind } from "./rules";
import type { JourneyActor, JourneyRow, LoggedMove, NewJourney, SavedBasis, StageSave } from "./write";

/** 통화 · 메일 · 카카오톡 읽기 한 건이 어디서 왔나. */
export const READING_KINDS = ["tiro", "channeltalk", "email", "linktalk"] as const;
export type ReadingKind = (typeof READING_KINDS)[number];

export const STUCK_REASONS = ["대표님과 연락이 안 됨", "서류를 기다리는 중", "기관 답을 기다리는 중", "방법을 모르겠음"] as const;
export type StuckReason = (typeof STUCK_REASONS)[number];

export const BLOCKER_KINDS = ["eligibility", "finance", "docs", "customer", "agency", "deadline", "budget", "other"] as const;
export type BlockerKind = (typeof BLOCKER_KINDS)[number];

/** 날짜 칸은 `YYYY-MM-DD`. 비운 칸은 null 이나 빈 글로 온다. */
export type JourneyAction =
  | { action: "guide"; memo: string }
  | { action: "decide"; decision: JourneyDecision; dismissReason: DismissReason | null; followUpAt: Date | null; memo: string }
  | { action: "reopen" }
  | { action: "later"; kind: LaterKind; followUpAt: Date | null; why: StuckReason | null; memo: string }
  | { action: "apply"; uploadId: string | null; receiptNo: string; appliedOn: string | null; kind: OutcomeKind | null }
  | {
      action: "result";
      result: JourneyResult;
      on: string | null;
      amount: string | null;
      uploadIds: string[];
      reason: { category: FailureCategory; said: string; channel: FailureChannel | null } | null;
      note: string;
      /** 서버 안에서만 넘긴다. 결과를 적을 성과 줄이 이미 정해진 때. */
      outcomeId?: string;
    }
  | { action: "link-outcome"; outcomeId: string }
  | { action: "retry"; reason: string }
  | { action: "rewind"; to: "found" | "guided" | "decided" }
  | { action: "undo"; eventId: string }
  | { action: "review"; blockerKinds: BlockerKind[]; blockerNote: string; solvedNote: string; tip: string; reviewVersion: number | null }
  | { action: "link" | "unlink"; sourceKind: ReadingKind; sourceId: string }
  | { action: "dismiss-suggestion"; key: string; off: boolean };

export type JourneyActionName = JourneyAction["action"];
/** 이름이 `Name` 인 동작. `link` 와 `unlink` 는 한 모양을 함께 쓴다. */
export type ActionOf<Name extends JourneyActionName> = Extract<JourneyAction, { action: Name }> | (Name extends "link" | "unlink" ? Extract<JourneyAction, { sourceId: string }> : never);

export interface JourneySaveRequest {
  customerKey: string;
  bucketKey: string;
  /** 화면이 읽은 단계 줄의 판 번호. 줄이 없던 건은 0. */
  version: number;
  action: JourneyAction;
}

/** 통로가 담당 확인을 마친 고객사. */
export interface JourneyCustomer {
  customerKey: string;
  aliases: string[];
  companyName: string;
}

export interface JourneyContext {
  customer: JourneyCustomer;
  actor: JourneyActor;
  /** 성과 줄과 돌아보기에 적는 앱 계정 번호. */
  accountId: string;
  app: OutcomeApp;
  now: Date;
  isDayOff: IsDayOff;
  may: {
    /** 성과를 저장할 수 있나. 신청 · 결과 · 성과 줄을 바꾸는 되돌리기에 필요하다. */
    saveOutcome: boolean;
    /** 컨설턴트 앱의 「인증」은 지정된 계정만 만든다. */
    useKind(kind: OutcomeKind): boolean;
    /** 내가 올렸거나 이미 이 고객 서류인 파일만 붙인다. */
    attach(uploadIds: string[]): Promise<boolean>;
    /** 아직 단계 줄이 없는 정책은 이 고객에게 맞는 정책일 때만 시작한다. */
    startPolicy(bucketKey: string): Promise<boolean>;
    /** 「정책별 고객사」 화면에도 남는 「해당 없음」 · 진행 표시를 바꿀 수 있나. */
    mark(mark: "dismiss" | "progress"): boolean;
  };
}

/** 단계 줄 전체. 이동이 쓰지 않는 이름표 칸까지 있다. */
export interface JourneyCaseRow extends JourneyRow {
  ownerName: string;
  title: string;
  agency: string;
  applyEnd: string | null;
  firstSeenAt: Date;
  goneAt: Date | null;
  suggestDismissed: string;
}

export interface ReviewRow {
  id: string;
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
  outcomeId: string | null;
  blockerKinds: unknown;
  blockerNote: string;
  solvedNote: string;
  tip: string;
  authorId: string;
  authorName: string;
  version: number;
  updatedAt: Date;
}

export interface CaseBucket {
  bucketKey: string;
  title: string;
  agency: string;
  category: string;
  applyEnd: Date | null;
}

/** 고객 × 정책 한 건. 이 고객의 줄만 있다. */
export interface JourneyCase {
  row: JourneyCaseRow | null;
  /** 쓸 줄. 아직 없는 건이면 새로 만들 값이다. */
  journey: JourneyRow | NewJourney;
  /** 규칙(`movesFor`)에 물을 때 쓴다. */
  state: JourneyState | null;
  /** 공고가 정책 목록에서 지워졌으면 null. */
  bucket: CaseBucket | null;
  /** 이 정책에 이어진 성과 줄. 앞 도전의 것과 지운 것도 있다. */
  outcomes: OutcomeStoredRow[];
  /** 이번 도전의 돌아보기. */
  review: ReviewRow | null;
}

type ReviewText = { blockerKinds: Json[]; blockerNote: string; solvedNote: string; tip: string; authorId: string; authorName: string };

/**
 * 단계 줄과 함께 바꾼 다른 표. 되돌릴 때 이것만 보고 앞 값으로 돌린다.
 * `version` 은 저장한 직후의 판 번호다. 지금 판 번호와 다르면 그 뒤에 누가 고친 것이라 되돌리지 않는다.
 * 기록 줄의 Json 칸에 들어가므로 날짜도 금액도 글자다.
 */
export type SideEffect =
  | { on: "outcome"; id: string; version: number; did: "create" | "delete" }
  | { on: "outcome"; id: string; version: number; did: "update"; before: { [field: string]: Json } }
  | { on: "outcome"; id: string; version: number; did: "link"; before: { bucketKey: string | null; bucketAttempt: number | null } }
  | { on: "failure"; outcomeId: string; version: number; before: { [field: string]: Json } | null }
  /** 앞 값에 `outcomeId` 가 있으면 이은 데도 되돌린다. `closedFrom` 은 이 단계로 되돌리며 닫은 줄에만 있다. 되돌리면 그 성과 줄에 다시 잇는다. */
  | { on: "funding"; id: string; version: number; before: { receiptNo: string; outcomeId?: string | null } | null; closedFrom?: string }
  | { on: "review"; id: string; version: number; before: ReviewText | null }
  | { on: "dismiss"; before: { reason: string; byUserId: string | null; byName: string; createdAt: string } | null }
  | { on: "docs"; before: { docKey: string; state: string | null; updatedBy: string; updatedAt: string }[] }
  | { on: "question"; id: string }
  | { on: "suggest"; before: string };

/** cancel 은 `since` 뒤에 이 사람이 만든 표시만 거둔다. 그 전부터 있던 표시는 둔다. */
export type ProgressChange = { to: "start" } | { to: "cancel"; since: Date };

/** 동작 하나가 정한 것. 다른 표는 이미 썼고, 단계 줄은 `actions.ts` 가 쓴다. */
export interface ActionStep {
  /** 비어 있으면 단계 줄을 쓰지 않는다. */
  moves: LoggedMove[];
  change: StageSave["change"];
  sides: SideEffect[];
  basis?: SavedBasis;
  /** 되돌리기가 앞 값으로 돌린 것. 기록에는 남기지 않는다. */
  undone?: SideEffect[];
  /** 만들거나 고친 성과 줄. 커밋 뒤에 정산에 반영한다. */
  outcomeIds: string[];
  /** 업무 현황의 진행 표시. 앱마다 표가 달라 커밋 뒤에 앱이 쓴다. */
  progress?: ProgressChange;
}

export interface JourneySaved extends Pick<ActionStep, "outcomeIds" | "progress"> {
  /** 줄이 없는 건에 아무것도 쓰지 않았으면 null. */
  journeyId: string | null;
  version: number;
  companyVersion: number;
  eventIds: string[];
}

/** 이미 그 상태라 쓸 것이 없다. */
export const NOTHING: ActionStep = { moves: [], change: {}, sides: [], outcomeIds: [] };

export const refuse = (status: 400 | 403 | 404 | 409, code: string, message: string): DeadlineProgressError =>
  new DeadlineProgressError(status, code, message);
export const badInput = (message: string): DeadlineProgressError => refuse(400, "BAD_REQUEST", message);
export const changedFirst = (): DeadlineProgressError =>
  refuse(409, "CONFLICT", "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.");
