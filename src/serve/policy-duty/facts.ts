/**
 * 할 일 규칙이 보는 사실(NO.1092) — 고객 한 곳에 대해 읽은 것. 읽기는 `load.ts`, 판단은 `kinds.ts` 가 한다.
 * 묶음마다 `null` 은 「읽지 못했다」이고 빈 목록은 「없다」다. 둘을 섞으면 못 읽은 고객이 할 일 없는 고객으로 보인다.
 * 날짜는 모두 KST YYYY-MM-DD 다. 금액은 `money` 에만 있고 할 일 줄로 옮기지 않는다.
 */
import type { IsDayOff } from "../policy-deadline/business-days";
import type { JourneyState } from "../policy-journey/rules";
import type { CaseFit } from "../policy-work/types";
import type { DutyMoney } from "./fee-money";
import type { DutyOutcomeId, FeedbackBrief, HeardAnswer, InterviewBrief, NeedDoc, PolicyPays } from "./today-types";
import type { DutyDone, DutyLine } from "./types";

export interface DutyClock {
  now: Date;
  today: string;
  isDayOff: IsDayOff;
}

/** 컨설팅을 시작하기 전에 거치는 두 가지. */
export interface DutyIntake {
  /** 계약금이 들어왔다. */
  paid: boolean;
  happycall: boolean;
}

export interface DutyCustomer {
  key: string;
  name: string;
  ownerName: string | null;
  /** 담당 이름에 로그인할 계정이 있나. 없으면 할 일이 아무에게도 가지 않는다. */
  ownerHasAccount: boolean;
  /** 사업자번호가 없어 업체 정보를 못 찾았나 — 사업자등록증을 받아야 정책을 판정할 수 있다. */
  needsBizCert: boolean;
  /** 외부 컨설턴트가 맡은 고객이면 안에서 확인할 담당. */
  external: { reviewerName: string | null } | null;
  /** 계약이 끝난 고객인가와 끝난 날(모르면 null). */
  finished: boolean;
  finishedOn: string | null;
  /** 시작한 날. 없으면 계약한 날, 그것도 없으면 처음 잡힌 날. */
  startedOn: string | null;
  /** 계약한 날로 적힌 날. 없으면 null. */
  contractOn: string | null;
  /** 지금 담당에게 배정된 때. 모르면 null. */
  assignedAt: Date | null;
  /** 계약금 입금과 해피콜. 칸이 없으면 이 앱은 따지지 않는다는 뜻이고, null 은 읽지 못했다는 뜻이다. */
  intake?: DutyIntake | null;
  /** 연락 상태(다음 연락일) 줄의 판 번호. 줄이 없으면 0. */
  version: number;
}

export interface ContactFact {
  /** 이 고객과 이어진 통화 · 카톡의 첫날과 마지막 날. 손으로 적은 연락은 넣지 않는다. */
  firstOn: string | null;
  lastOn: string | null;
  /** 고객과 실제로 주고받은 마지막 날 — 받지 않은 전화와 우리만 보낸 글은 빼고, 손으로 적은 연락은 넣는다. 없으면 `lastOn` 과 같다. */
  talkedOn?: string | null;
  /** 통화가 모이지 않는 고객 — 연락이 없었는지 기록으로는 알 수 없다. */
  noRecord?: true;
  /** 우리가 할 일을 미룬 날들. 되돌린 것은 뺀다. */
  delayedOn?: readonly string[];
}

export interface PromiseFact {
  id: string;
  /** contact = 다시 연락하기로 함. 그 밖은 하기로 한 일이다. */
  kind: string;
  what: string;
  madeOn: string;
  dueOn: string | null;
  dueTime: string;
  /** 「다음 주쯤」처럼 범위로 말했으면 그 첫날. */
  fromOn: string | null;
  /** kept = 지킨 것으로 읽힘, closed = 취소하거나 다른 약속으로 바뀜. */
  state: "open" | "no_date" | "kept" | "closed";
  version: number;
  /** 약속 표에 적힌 시각(밀리초). 고객이 직접 정한 다음 연락일에는 없다. */
  createdAt?: number;
  /** 고객과 정한 날이 아니라 전화를 안 받아 다시 걸기로 한 날이다. */
  retry?: true;
}

/** 통화에서 「못 받았다」고 읽힌 서류. */
export interface CallDocFact {
  /** 옛 할 일 표시의 열쇠(`docs:…`). */
  key: string;
  name: string;
  calledOn: string;
  /** 통화한 날이나 그 뒤에 그 서류로 판정된 파일이 올라왔는가. */
  got: boolean;
}

/** 조건 판정이 「이것을 받으면 정해진다」고 낸 자료. */
export interface MaterialFact {
  factKey: string;
  label: string;
  doc: string;
  /** 고객에게 그대로 물어볼 말. */
  ask: string;
  reason: "missing" | "stale";
  /** 먼저 받을 것. 아니면 그 정책을 신청하기로 한 뒤에 받는다. */
  first: boolean;
  /** 「아니오」면 걸린 조건이 모두 끝나는 물음. */
  noneOk: boolean;
  /** 질문에 덧붙일 말 · 묻는 까닭 · 단추에 적는 맞는 답과 안 되는 답. 자료에 없으면 비운다. */
  more?: string | null;
  why?: string | null;
  good?: string | null;
  bad?: string | null;
  /** 판정이 이 자료를 처음 물은 날. 판정표는 날마다 다시 만들어져 만든 날(judgedOn)로는 알 수 없다. 적히지 않은 저장값은 비어 있다. */
  since?: string;
  bucketKeys: readonly string[];
  /** 걸린 정책 가운데 가장 이른 접수 마감. 모두 상시면 null. */
  closesOn: string | null;
}
export type MaterialsFact = { state: "ready"; rows: readonly MaterialFact[]; judgedOn: string } | { state: "not-judged" };

export interface JourneyFact extends JourneyState {
  id: string;
  bucketKey: string;
  title: string;
  attempt: number;
  version: number;
  applyEnd: string | null;
  /** 이 고객에게 맞는 정책인가. AI 가 아직 판정하지 않은 고객의 정책은 모두 「reading」이다. */
  fit: CaseFit;
  /** 맞는 정책 목록에서 빠졌나(마감 · 조건이 바뀜). */
  gone: boolean;
  /** 안내할 차례가 되어 정해진 기한. 차례가 아니면 null. `at` 은 24시간 기한일 때만. */
  guideDue: { on: string; at: string | null } | null;
  /** 담당자가 정한 「다시 볼 날」. 답을 기다리는 줄에 따로 없으면 고객과 잡은 날. */
  followUpOn: string | null;
  /** 「다시 볼 날」이 고객과 정한 날이 아닐 때 — 우리가 미룸 · 전화를 안 받아 다시 걸기로 함. */
  followUpBy?: "delayed" | "retry";
  /** 전화를 안 받아 다시 걸기로 했으면 그 전화를 건 날. */
  calledOn?: string;
  firstSeenOn: string;
  /** 결과가 나온 날. */
  closedOn: string | null;
  /** 이 정책으로 보이는데 아직 잇지 않은 신청 기록 번호. */
  linkHint: string | null;
  /** 심사를 기다리는 동안 접수증보다 나중에 올린 파일의 날 — 결과 통보서일 수 있다. */
  newFileOn: string | null;
  /** 다시 볼 날을 정한 까닭이 「전화를 안 받음」이나 「막힘」이면 그 날과 까닭. */
  wait: { kind: "missed" | "stuck"; on: string; why: string } | null;
  /** 단계 줄에 마지막으로 미루기·안받음·막힘을 적은 시각(밀리초). 단계 줄 날짜를 쓰는 할 일에서 더 앞선 표시를 막는다. */
  laterAt?: number | null;
  /** 「다시 볼 날」에 고객과 정한 시각. */
  followUpTime?: string;
  /** 연락이 된 뒤로 전화를 안 받은 날 수. */
  missedCount?: number;
  blocked?: DutyLine["blocked"];
  /** 공고에 적힌 지원 금액 글과 돈의 종류. */
  amount?: string | null;
  pays?: PolicyPays;
  /** 신청서를 다 썼다고 적은 날. */
  wroteOn?: string | null;
  /** 정책 길잡이에서 「할 일로 만들기」를 누른 날. 없으면 null. */
  addedOn?: string | null;
  /** 답과 서류를 다시 부탁하고 받기로 한 날. */
  askedBy?: string | null;
}

/** 신청하기로 한 정책의 서류. `docs` 는 고객에게 받는 것만이다. */
export interface PolicyDocsFact {
  bucketKey: string;
  /** 아직 준비 못 한 서류 수(고객이 낼 것과 우리가 쓸 것 모두). */
  left: number;
  /** 받는 곳 · 받는 법 · 까닭 · 걸리는 날은 자료에 있을 때만 싣는다. */
  docs: readonly (Pick<NeedDoc, "name" | "got"> & Partial<Omit<NeedDoc, "name" | "got">>)[];
  /** 담당자가 이 정책에는 「필요 없음」으로 정한 서류 종류. 이 정책에서는 끝났지만 손에 있는 것은 아니다. */
  unneeded?: readonly string[];
  /** 우리가 쓰는 서류 가운데 대표님이 서명해야 하는데 아직 끝나지 않은 것의 이름. */
  signs?: readonly string[];
}

/**
 * 기업상태표의 채운 칸과 빈칸. 빈칸의 이름과 질문은 서버 안에서만 쓴다 — 질문지는 고객 상세창에 있고 인터뷰는 전화로 하므로, 화면과 글로
 * 나가는 `InterviewBrief` 에는 수만 싣는다.
 */
export interface InterviewFact extends Pick<InterviewBrief, "filled" | "total"> {
  /** 빈칸에서 만든 질문. */
  asks: { key: string; name: string; ask: string; why: string }[];
  /** 전화하면서 「답을 들었다」고 표시했지만 기업상태표에는 아직 값이 없는 칸의 key(`asks[].key`). */
  heard?: readonly string[];
  /** 인터뷰를 마쳤다고 적은 날. 아직이면 null. */
  doneOn: string | null;
  version: number;
}

/**
 * 두 의견의 자료. 강사에게 보낸 질문은 「물어봤어요」보다 먼저 저장된다. 앱이 그 끝내기를 저장하려고 이 자료를 읽을 때는 오늘 보낸 질문을
 * 묻기 전(`state: "none"`, `askedOn: null`)으로 돌려줘야 한다 — 그러지 않으면 화면이 든 판과 달라져 저장이 409 로 막힌다.
 */
export interface FeedbackFact extends FeedbackBrief {
  /** 의견을 보고 할 일을 정한 날. 아직이면 null. */
  settledOn: string | null;
  /** 마지막 의견(AI 나 강사)이 온 시각(밀리초). 그 전에 남긴 「의견 정리하기」 표시로는 이 의견까지 정리한 것이 아니다. 모르면 비운다. */
  cameAt?: number | null;
  version: number;
}

/** 공고 원문에 적힌 값. 원문에 없으면 null — 화면은 「공고에 적혀 있지 않음」으로 보인다. */
export interface PolicyTermsFact {
  bucketKey: string;
  /** 심사 결과가 나오는 날. */
  resultOn: string | null;
  /** 심사에 걸리는 기간을 적은 글. */
  reviewText: string | null;
  /** 돈이 들어오는 때를 적은 글. */
  payText: string | null;
  /** 선정된 뒤 지켜야 하는 것을 적은 글. */
  promiseText?: string | null;
  /** 마감 날짜가 없는 까닭. */
  closeNote?: string | null;
  /** 조건 수 · 고객이 낼 서류 수. */
  conds?: number | null;
  papers?: number | null;
  /** 공고의 조건을 다 읽었나. 모르면 비운다. */
  allRead?: boolean;
  /** 고객의 답 때문에 신청할 수 없게 됐으면 그 답의 글. */
  notFit?: string | null;
  /** 고객에게 이미 들은 답. */
  heard?: readonly HeardAnswer[];
  /** 신청 화면 주소. 공고 주소와 같거나 모르면 null. */
  applyUrl?: string | null;
  /** 신청서를 다 썼다고 적은 날. */
  wroteOn?: string | null;
  /** 돈이 들어오기로 한 날. 담당자가 적는다. */
  cashOn?: string | null;
}

export interface OutcomeFact {
  id: string;
  name: string;
  kind: string;
  stage: string;
  appliedOn: string | null;
  selectedOn: string | null;
  guaranteedOn: string | null;
  receivedOn: string | null;
  failedOn: string | null;
  /** 이어진 단계 줄. 잇지 않은 옛 기록이면 null. */
  bucketKey: string | null;
  attempt: number | null;
  /** 성공보수를 청구해야 하는데 청구 기록이 없나(금액 판단은 읽는 쪽이 끝낸다). */
  needsClaim: boolean;
  /** 수령 뒤 아직 성공보수가 끝나지 않았나(미검토 · 누락 · 미청구 · 미입금 계산서 포함). */
  feeOpen?: boolean;
  /** 청구 줄이 든 계약 조건의 판. */
  claimsVersion: number;
  /** 돈이 나오지 않아 선정에서 끝나는 성과인가(판단은 읽는 쪽이 끝낸다). 없으면 돈이 나오는 것으로 본다. */
  noMoney?: boolean;
  /** 마지막으로 고친 날. */
  changedOn: string;
  version: number;
  money?: DutyMoney;
}

export interface ClaimFact {
  id: string;
  name: string;
  /** 안 적었으면 null. */
  claimedOn: string | null;
  /** 입금을 기다리기 시작한 날 — 청구일. 안 적었으면 그 돈을 받은 날, 이어진 성과가 없으면 계산서 날짜, 그것도 없으면 청구 기록을 고친 날. */
  since: string;
  /** 청구일도 돈을 받은 날도 계산서 날짜도 몰라 `since` 가 청구 기록을 고친 날이다. */
  undated?: true;
  dueOn: string | null;
  paidOn: string | null;
  version: number;
  /** 짝지은 성과. 짝을 정하지 못했으면 비운다. */
  outcomeId?: string;
  /** 날짜로 어림해 짝지은 성과(사람이 고른 짝은 `outcomeId`). */
  pairedOutcomeId?: string;
  /** 정산 줄에 이어졌는데 성공보수 수금일이 빈 성과. 청구 줄이 없어 성과로 입금을 적는다. */
  unsettled?: { outcomeId: string; receivedOn: string };
  /** 계산서 줄(`clobe:<id>`)이 대신한 기존 손 입력 청구 id — 입금 저장 시 이 줄을 계산서에 이어 고친다. */
  mergedClaimId?: string;
  /** 이 청구 줄과 짝지어진 클로브 계산서 id — 금액 미상 청구를 완납 저장할 때 계산서 총액을 채우는 데 쓴다. */
  invoiceId?: string;
  money?: DutyMoney;
}

/** 승인서가 성과 기록과 어긋난 것. `redo` = 서류를 다시 받아야 함, 아니면 금액만 확인. */
export interface ProofFact {
  key: string;
  name: string;
  readOn: string;
  redo: boolean;
  version: number;
}

export interface PlanFact {
  id: string;
  name: string;
  madeOn: string;
  version: number;
}

/** 내용을 알 수 없는 통화. 글을 적으면 읽는 쪽이 뺀다. */
export interface CallFact {
  /** 옛 할 일과 겹치지 않는 열쇠(`원천:통화 번호`). */
  key: string;
  on: string;
  trouble: "no_text" | "read_failed" | "no_customer";
}

/** 사람이 할 일에 남긴 표시. done = 처리함, later = 그날 다시 보기, dropped = 안 함. */
export interface MarkFact {
  key: string;
  state: string;
  until: string | null;
  /** 표시한 날. */
  on: string;
  version: number;
  /** 전화를 안 받아 넘긴 표시인가. */
  missed: boolean;
  /** 저장으로 남겼나, 「나중에 하기」로 남겼나, 고객이 다시 걸어 달라고 해서 남겼나. 안 받음 · 막힘으로 남겼거나 기록을 찾지 못했으면 비운다. */
  wrote?: "save" | "delay" | "callback";
  /** 저장할 때 고른 결과. */
  outcome?: DutyOutcomeId;
  /** `until` 에 고객과 정한 시각. */
  time?: string;
  /** 연락이 된 뒤로 전화를 안 받은 날 수. */
  missedCount?: number;
  blocked?: DutyLine["blocked"];
  /** 저장한 시각(밀리초). 지웠다 다시 만든 표시는 판 번호가 같아도 이것이 다르다. */
  at: number;
}

/** 오늘 끝낸 일. 맡은 사람은 규칙이 붙인다. */
export type DoneFact = Omit<DutyDone, "ownerName"> & { /** 관리자 일이었나. */ admin?: true };

export interface CustomerFacts {
  customer: DutyCustomer;
  contacts: ContactFact | null;
  promises: readonly PromiseFact[] | null;
  callDocs: readonly CallDocFact[] | null;
  materials: MaterialsFact | null;
  journeys: readonly JourneyFact[] | null;
  /** 신청하기로 한 정책마다 남은 서류. */
  policyDocs: readonly PolicyDocsFact[] | null;
  outcomes: readonly OutcomeFact[] | null;
  claims: readonly ClaimFact[] | null;
  proofs: readonly ProofFact[] | null;
  /** 계약했다는 근거(계약일 · 계약서)가 있나. */
  /** `paidBeforeOn` 은 이 고객에게 돈을 받은 적이 있는 가장 늦은 날 — 받은 적이 없으면 null, 돈 기록을 못 읽었으면 칸이 없다. */
  contract: { hasBasis: boolean; paidBeforeOn?: string | null } | null;
  /** 아직 확정하지 않은 컨설팅 계획. */
  plans: readonly PlanFact[] | null;
  calls: readonly CallFact[] | null;
  /** 이번 바퀴에서 안내할 차례가 오는 날과, 알려진 다음 접수일. `ours` 는 고객과 정한 날 · 마감이 아니라 우리 순번으로 온 차례다. */
  turn: { on: string | null; nextOpenOn: string | null; ours?: true } | null;
  /** 켜져 있는 무연락 경보(7 · 14 · 21일). */
  alarm: { days: number | null; on: string | null } | null;
  marks: readonly MarkFact[] | null;
  doneToday: readonly DoneFact[] | null;
  /** 아래 넷은 앱이 꽂을 때만 읽는다. 꽂지 않았으면 undefined — 그 할 일을 만들지 않고 「못 읽음」으로도 세지 않는다. */
  interview?: InterviewFact | null;
  feedback?: FeedbackFact | null;
  terms?: readonly PolicyTermsFact[] | null;
  /** 어느 정책이든 함께 내는 공통 서류. 받은 것도 함께 있다. */
  commonDocs?: readonly NeedDoc[] | null;
}

export type FactPart = Exclude<keyof CustomerFacts, "customer">;
export const EXTRA_PARTS = ["interview", "feedback", "terms", "commonDocs"] as const satisfies readonly FactPart[];
export type ExtraPart = (typeof EXTRA_PARTS)[number];
export type CorePart = Exclude<FactPart, ExtraPart>;
export const FACT_PARTS: readonly CorePart[] = [
  "contacts",
  "promises",
  "callDocs",
  "materials",
  "journeys",
  "policyDocs",
  "outcomes",
  "claims",
  "proofs",
  "contract",
  "plans",
  "calls",
  "turn",
  "alarm",
  "marks",
  "doneToday",
];

/** 읽은 묶음만 남긴 모양 — 종류마다 자기가 볼 묶음(`needs`)이 모두 있을 때만 부른다. */
export type Ready<P extends FactPart> = CustomerFacts & { [K in P]: NonNullable<CustomerFacts[K]> };

export interface DutyInput {
  customers: readonly CustomerFacts[];
  /** 어느 고객의 것인지 모르는 통화 · 약속과 그 표시, 그 가운데 오늘 끝낸 것. 못 읽었으면 null. */
  loose: {
    calls: readonly CallFact[];
    promises: readonly PromiseFact[];
    doneToday: readonly DoneFact[];
    marks: readonly MarkFact[];
  } | null;
}
