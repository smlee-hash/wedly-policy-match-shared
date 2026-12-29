/**
 * 「오늘 안내할 고객사」의 읽기·저장 계약(NO.1061) — 두 앱의 통로와 화면이 함께 본다.
 *
 * 자료의 주인: 판정·묶음·진행·해당 없음은 정책별 고객사(`ReadSource`), 정책 단계는 관제실(`stages`),
 * 하루 목록과 다음 연락일은 이 기능의 두 표(`states`·`days`). 날짜는 모두 KST YYYY-MM-DD 글자다.
 */
import type { ActionPlanView } from "../../engine/action-plan";
import type { SupportType } from "../../engine/support-type";
import type { BriefCompanyDocs, BriefFilesState } from "./brief-types";
import type { GuideAnswer, IsDayOff, PlanPolicy, PlanReason } from "./daily-plan";
import type { DocsSummary, TrackedDoc } from "./docs-status";
import type { GuideDay, GuideStage, GuideState } from "./guide-day";
import type { ProgressActor, ProgressCompany } from "./progress";
import type { DeadlineTier } from "./tier";
import type { DismissReason, DocMark, ReadSource, StoredDocMark } from "./types";

/** 업체 한 곳. */
export interface GuideCompanyRow {
  customerKey: string;
  /** 같은 업체의 옛 열쇠 — 연락 상태와 아침 목록이 옛 열쇠로 남아 있어도 이 업체로 읽는다. */
  aliases: string[];
  companyName: string;
  /** 담당 칸의 첫 이름 — 업체가 두 사람의 하루 목록에 겹쳐 오르지 않게 한 사람만 본다. 빈 글자면 담당자 없음. */
  owner: string;
  /** 담당에게 승인된 ERP 계정이나 컨설턴트 앱 계정이 있는가. 둘 다 없으면 할 일이 관리자에게 간다. */
  ownerHasAccount: boolean;
  /** 사업자번호가 없어 업체 정보를 못 찾았는가. 번호가 들어와 찾으면 거짓이 된다. */
  needsBizCert?: boolean;
  region: string;
  industry: string;
  /** 회사 정보에 적힌 직원 수. 모르면 없다. */
  employees?: number;
}

/** 연락 상태 줄 하나의 열쇠 — 전화번호 열쇠(p:)는 상호까지 같아야 같은 업체의 줄이다(`owner-name`). 그 밖의 열쇠는 ownerName 이 빈칸이다. */
export interface GuideStateKey {
  customerKey: string;
  ownerName: string;
}

/** 업체의 연락 상태 — 줄이 없으면 EMPTY_GUIDE_STATE·version 0. */
export interface GuideStateRow {
  customerKey: string;
  state: GuideState;
  /** 통화에서 읽은 연락 약속을 합치기 전, 저장돼 있던 상태. */
  stored?: GuideState;
  /** 본 열쇠 줄의 판 번호. 저장할 때 그대로면 쓰고, 달라졌으면 409. */
  version: number;
  /** 합쳐 읽은 옛 열쇠 줄 — 다음에 쓸 때 지운다. */
  staleKeys: GuideStateKey[];
}

/** 업체 × 정책의 단계(관제실). customerKey 는 저장된 열쇠 그대로(옛 열쇠일 수 있다), version 은 관제실 줄의 판 번호. */
export interface GuideStageRow extends GuideStage {
  id: string;
  customerKey: string;
  /** 전화번호 열쇠(p:) 줄의 주인 상호 — 다른 업체가 쓰던 번호면 이 업체 줄이 아니다(`owner-name`). */
  ownerName: string;
  bucketKey: string;
  title: string;
  decisionReason: string;
  decidedAt: Date | null;
  decidedBy: string;
  /** 우리가 다시 도전하기로 한 때. 그 뒤로 고객 답을 새로 받았으면 `decidedAt` 이 더 늦다. */
  retriedAt: Date | null;
  /** 담당자가 정한 다시 볼 때. */
  followUpAt: Date | null;
  version: number;
  /** 결과(선정 · 탈락 · 포기 · 신청 안 함). 고르지 않으면 끝난 건의 탈락이 선정으로 읽힌다. */
  result: string | null;
  /** 몇 번째 도전인가. */
  attempt: number;
  applyEnd: string | null;
  firstSeenAt: Date;
  guidedAt: Date | null;
  appliedAt: Date | null;
  closedAt: Date | null;
  /** 안내할 차례가 된 때와 그 기한. `urgentSince` 가 있으면 24시간 기한이다. */
  dutySince: Date | null;
  dueAt: Date | null;
  urgentSince: Date | null;
  /** 맞는 정책 목록에서 빠진 때. */
  goneAt: Date | null;
}

/** 저장된 하루 목록 한 장 — (owner, dateKey)에 한 장. */
export interface GuideDayRow extends GuideDay {
  owner: string;
}

/** 읽는 자리. 열쇠 목록이 빈 배열이면 DB 를 부르지 않고 빈 결과를 낸다. */
export interface GuideSource {
  read: ReadSource;
  /** 업체 줄 — readerId 를 주면 그 사람이 볼 수 있는 업체만, customerKeys 를 주면 그 업체만. */
  companies(filter: { readerId?: string; customerKeys?: string[] }): Promise<GuideCompanyRow[]>;
  /** 준 업체마다 한 줄(없으면 빈 상태) — 본 열쇠와 별칭 줄, 통화로 한 연락 약속을 합친다. */
  states(companies: readonly Pick<GuideCompanyRow, "customerKey" | "aliases" | "companyName">[]): Promise<GuideStateRow[]>;
  stages(customerKeys: string[]): Promise<GuideStageRow[]>;
  /** 그날의 목록 전부(담당마다 한 장). */
  days(dateKey: string): Promise<GuideDayRow[]>;
  /** 담당마다 before 보다 앞선 가장 최근 목록의 바퀴 시작일. */
  lastRounds(before: string): Promise<{ owner: string; roundStartedOn: string }[]>;
}

/** 아침 목록을 저장하는 자리 — 모두 한 트랜잭션. 몇 번 불러도 결과가 같다. */
export interface GuideDayStore {
  /**
   * 그날 목록을 넣는다. 같은 (owner, dateKey)가 이미 있으면 처음 것을 그대로 둔다(서버 둘이 겹쳐도 목록이 바뀌지 않게).
   * 넣은 뒤 그날 저장돼 있는 목록에 오른 업체 가운데 오늘 아직 연락하지 않았고 openSince 가 빈 곳에 openSince = dateKey 를 적는다.
   * companies 는 전화번호 열쇠의 주인 상호를 찾는 자리다 — 여기 없는 전화번호 열쇠에는 적지 않는다.
   */
  saveDays(
    dateKey: string,
    days: readonly GuideDayRow[],
    companies: readonly Pick<GuideCompanyRow, "customerKey" | "companyName">[],
  ): Promise<void>;
}

// ── 화면이 읽는 모양 ─────────────────────────────────────────────

/** 오늘 줄의 정책 한 건 — 핵심 내용·필요한 자료는 펼칠 때 공고 요약(view=brief)으로 읽는다. */
export interface GuidePolicyView {
  bucketKey: string;
  title: string;
  agency: string;
  category: string;
  url: string;
  applyEnd: string | null;
  dDay: number | null;
  amountText: string;
  supportType: SupportType | null;
  tier: DeadlineTier;
  state: PlanPolicy["state"];
  stage: string | null;
  decision: string | null;
  /** 담당자의 「다시 도전」이면 그 까닭과 담당자, 아니면 null — `decision` 의 go 만으로는 고객 답과 가를 수 없다. */
  retry: { reason: string; by: string } | null;
  /** 관제실 단계의 판 번호 — 저장할 때 돌려보낸다. 줄이 없으면 0. */
  version: number;
  /** 서류 준비 요약 — 이미 신청했거나 하지 않기로 한 정책은 null. 서류 하나하나는 공고 요약에서 읽는다. */
  docs: DocsSummary | null;
  /** 신청하기로 했거나 업무 현황에 올린, 마감 전 정책인가 — 이 정책의 서류만 매일 챙긴다. */
  applying: boolean;
}

export interface GuideTodayRow {
  customerKey: string;
  companyName: string;
  owner: string;
  region: string;
  industry: string;
  phone: string | null;
  reason: PlanReason;
  state: GuideState;
  version: number;
  /** 오늘 처리했나 — 통화 결과를 저장했거나(전화를 안 받은 것도), 서류 챙기기로만 오른 줄에 챙길 서류가 없어졌을 때. */
  handledToday: boolean;
  policies: GuidePolicyView[];
}

/** 이번 바퀴 진행 — 담당이 여럿이면 합친 값. */
export interface GuideRoundView {
  startedOn: string;
  endsOn: string;
  /** 안내할 정책이 있는 업체 수. */
  total: number;
  /** 이번 바퀴에 안내를 마친 업체 수. */
  done: number;
  /** 순서를 기다리는 업체 수(다시 걸기로 한 곳 포함). */
  waiting: number;
  /** 안내할 정책이 없는 업체 수. */
  empty: number;
  /** 오늘 목록 가운데 어제까지 끝내지 못해 넘어온 업체 수. */
  late: number;
  /** 원래 끝나는 날(시작한 날부터 한 바퀴)보다 몇 영업일 늦게 끝나나. 늦지 않으면 0. */
  lateDays: number;
}

export interface GuideTodayView {
  dateKey: string;
  dayOff: boolean;
  /** 오늘 목록이 만들어졌나 — 거짓이면 rows 가 비고 round 는 null 이다. */
  ready: boolean;
  /** 다음 목록이 나오는 날(오늘 목록이 아직 없는 영업일이면 오늘). */
  nextListOn: string;
  /** 내일부터 1년 안의 평일 공휴일 — 화면이 다음 연락일을 서버와 같은 달력으로 미리 보인다. */
  offDays: string[];
  /** 고를 수 있는 담당 이름(보는 범위 안). */
  owners: string[];
  rows: GuideTodayRow[];
  round: GuideRoundView | null;
}

/** today 오늘 목록에 있고 아직 안 끝남, done 이번 바퀴 끝, waiting 순서나 약속한 날을 기다림, empty 안내할 정책 없음. */
export type GuideCompanyStatus = "today" | "done" | "waiting" | "empty";

export interface GuideRoundRow {
  customerKey: string;
  companyName: string;
  owner: string;
  status: GuideCompanyStatus;
  /** 다음에 안내할 날 — 약속한 날이 있으면 그날, 순서를 기다리면 예상 날. 모르면 null. */
  nextOn: string | null;
  /** 마지막으로 안내한 날 — 전화를 안 받은 날은 넣지 않는다. */
  guidedOn: string | null;
  /** 지금까지 안내한 정책 이름. */
  guided: string[];
}

export interface GuideRoundListView {
  dateKey: string;
  owners: string[];
  round: GuideRoundView | null;
  rows: GuideRoundRow[];
}

export interface GuideOwnerRow {
  owner: string;
  /** 맡은 업체 수. */
  companies: number;
  today: number;
  handledToday: number;
  round: GuideRoundView;
}

/** 담당자별 — 업체를 모두 볼 수 있는 사람만. */
export interface GuideOwnersView {
  dateKey: string;
  rows: GuideOwnerRow[];
  /** 담당자가 없어 누구의 목록에도 오르지 않는 업체. */
  unassigned: { customerKey: string; companyName: string }[];
}

/** 서류를 챙길 업체 × 정책 한 줄 — 신청하기로 했거나 업무 현황에 올린, 아직 마감 전인 정책만. */
export interface GuideDocsRow {
  customerKey: string;
  companyName: string;
  owner: string;
  phone: string | null;
  bucketKey: string;
  title: string;
  agency: string;
  category: string;
  url: string;
  applyEnd: string | null;
  /** 서류 준비 마감·남은 수·상태. */
  ready: DocsSummary;
  /** 아직 준비 안 된 서류. */
  items: TrackedDoc[];
  files: BriefFilesState;
}

/** 서류 준비 — 서류 마감이 지난 것, 곧 닥치는 것, 여유 있는 것, 마감 없는 것, 다 모인 것 순. */
export interface GuideDocsView {
  dateKey: string;
  owners: string[];
  rows: GuideDocsRow[];
}

// ── 저장 ─────────────────────────────────────────────────────────

export interface GuideAnswerInput {
  bucketKey: string;
  answer: GuideAnswer;
  /** 신청 안 함(no)일 때만, 그때는 꼭 있어야 한다. */
  reason: DismissReason | null;
  /** 화면이 읽은 정책 단계의 판 번호(줄이 없었으면 0). */
  version: number;
}

export interface GuideSaveInput {
  customerKey: string;
  /** 화면이 읽은 연락 상태의 판 번호(줄이 없었으면 0). */
  version: number;
  /** 통화했나. 거짓이면 answers 는 비어 있다. */
  reached: boolean;
  answers: GuideAnswerInput[];
  /** 담당이 직접 고른 다음 연락일. null 이면 규칙대로 정한다. */
  nextContact: string | null;
}

/** 앱이 한 트랜잭션으로 쓰는 것 — 업체 연락 상태와 정책 단계 이동. 하나라도 실패하면 아무것도 쓰지 않는다. */
export interface GuideCommit {
  customerKey: string;
  companyName: string;
  staleKeys: GuideStateKey[];
  /** 읽은 판 번호 — 저장된 값과 다르면 DeadlineProgressError(409). */
  version: number;
  state: GuideState;
  /** 저장하기 전 연락 상태(통화에서 읽은 약속은 합치지 않은 값) — 되돌릴 때 쓰려고 단계 기록에 남긴다. */
  before: GuideState;
  aliases: string[];
  /** stage 는 지금 저장된 단계 줄(없으면 null) — 이미 같은 결정이면 앱이 이동을 건너뛴다. */
  answers: (GuideAnswerInput & { stage: GuideStageRow | null })[];
  actor: ProgressActor;
  now: Date;
}

export interface GuideSaveDeps {
  src: GuideSource;
  isDayOff: IsDayOff;
  readCompany(customerKey: string): Promise<ProgressCompany | null>;
  /** 이 사람이 이 업체의 결과를 남겨도 되나 — 「업무 현황에 추가」와 같은 앱 주입. 거짓이면 403(없는 업체도 같은 403). */
  isAssigned(actor: ProgressActor, company: ProgressCompany | null): boolean | Promise<boolean>;
  /**
   * 신청하기로 한 정책을 업무 현황에 올린다 — 이미 있으면 그대로 두는 앱의 `startDeadlineProgress`.
   * 결과를 저장(`commit`)한 뒤에 부른다. 실패해도 저장은 남고 `progressFailed` 로 알린다.
   */
  startProgress(input: { customerKey: string; bucketKey: string; actor: ProgressActor }): Promise<void>;
  commit(input: GuideCommit): Promise<void>;
}

export interface GuideSaveResult {
  customerKey: string;
  state: GuideState;
  version: number;
  /** 신청하기로 했지만 업무 현황에 올리지 못한 정책 — 같은 결과를 다시 저장하면 다시 올린다. */
  progressFailed: string[];
}

/** 서류 표시 저장 — mark 가 null 이면 표시를 지운다. */
export interface GuideDocsInput {
  customerKey: string;
  bucketKey: string;
  docKeys: string[];
  mark: DocMark | null;
  /** 「모두 요청함」으로 한꺼번에 적는다. 화면을 열어 둔 사이에 받은 서류는 그대로 둔다. */
  bulk?: boolean;
}

export interface GuideDocsSaveDeps extends Pick<GuideSaveDeps, "src" | "isDayOff" | "readCompany" | "isAssigned"> {
  /** 표시를 한 번에 쓴다 — 서류마다 마지막에 저장한 값이 남는다. */
  writeDocMarks(rows: readonly StoredDocMark[]): Promise<void>;
}

/** 저장 뒤 그 업체 × 정책의 서류와 할 일 상태 — 화면이 다시 읽지 않고 갈아 끼운다. */
export interface GuideDocsSaveResult {
  bucketKey: string;
  docs: BriefCompanyDocs;
  plan: ActionPlanView | null;
}

/** 이 업체 × 정책의 실행 계획을 만들어 달라는 요청. */
export interface GuidePlanInput {
  customerKey: string;
  bucketKey: string;
}

export interface GuidePlanDeps extends Pick<GuideSaveDeps, "src" | "readCompany" | "isAssigned"> {
  /** 만들 차례로 올린다 — 글은 ERP 의 구독 작업기가 나중에 쓴다. */
  wantPlan(row: WantedActionPlan): Promise<void>;
}

/** 실행 계획을 처음 청하는 줄. */
export interface WantedActionPlan {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  requestedBy: string;
  requestedAt: Date;
}

export interface GuidePlanResult {
  bucketKey: string;
  plan: ActionPlanView;
}
