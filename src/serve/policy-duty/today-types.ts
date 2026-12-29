/**
 * 「오늘 할 일」 새 화면(NO.1092, 2026-12-28 승인)이 받는 값의 모양 — 카드 · 목록 묶음 · 꼬리표 · 단계 · 준비 시작일 · 말과 글.
 * 값은 서버가 정하고 화면은 다시 세지 않는다. 모르는 값은 null 이다. 지어내지 않고 「자료에 없음」으로 보인다.
 */

/**
 * 새 화면과 함께 생긴 할 일 종류 — interview 기업상태표 인터뷰 · ai_feedback AI 피드백 받기 · coach_feedback 강사 피드백 받기 · merge_feedback 의견 정리하기.
 * 나머지는 있던 이름을 쓴다: docs · basics 서류 받기 · apply 신청 · review · received · paid 심사 · 입금 확인 · check_in 안부 전화.
 */
export const NEW_DUTY_KINDS = ["interview", "ai_feedback", "coach_feedback", "merge_feedback"] as const;
export type NewDutyKind = (typeof NEW_DUTY_KINDS)[number];

/** 위쪽 카드 여섯 종류. 이 차례로 보인다. */
export const DUTY_CARDS = ["quiet", "meet", "talk", "docs", "apply", "money"] as const;
/** quiet 연락 끊긴 고객 · meet 인터뷰 · 피드백 · talk 고객 연락 · docs 서류 받기 · apply 정책 신청 · money 심사 · 입금. */
export type DutyCard = (typeof DUTY_CARDS)[number];

/** 목록의 세 묶음. 이 차례로 보인다. */
export const DUTY_SECTIONS = ["first", "quiet", "today"] as const;
/** first 가장 먼저(약속 시각 · 늦음 · 마감 가까움) · quiet 연락 끊긴 고객 · today 오늘 안에. */
export type DutySection = (typeof DUTY_SECTIONS)[number];

export type DutyTone = "now" | "late" | "soon" | "plain" | "new";

/** 줄마다 하나만 붙는 꼬리표. 위에서부터 먼저 맞는 것이다. */
export type DutyPill = { tone: DutyTone } & (
  /** 고객과 약속한 시각(HH:MM). */
  | { kind: "time"; at: string }
  | { kind: "late"; days: number }
  /** 접수 마감까지 남은 날. */
  | { kind: "left"; days: number }
  | { kind: "today" }
  /** 오늘 심사 결과가 나온다. */
  | { kind: "result" }
  /** 오늘 끝낸 일에서 이어졌다. */
  | { kind: "next" }
  /** 강사 의견이 왔다. */
  | { kind: "opinion" }
  /** 담당자가 의견에서 골라 만든 일이다. */
  | { kind: "made" }
  /** 정책 길잡이에서 시작해 생긴 일이다. */
  | { kind: "added" }
  | { kind: "new" }
  /** 이야기한 지 며칠째인가. */
  | { kind: "days"; days: number }
);

/** 고객 한 곳의 일곱 단계. 이 차례다. */
export const CUSTOMER_STAGES = ["assigned", "interview", "feedback", "guide", "docs", "review", "paid"] as const;
/** assigned 담당 배정 · interview 기업상태표 인터뷰 · feedback AI · 강사 피드백 · guide 정책 안내 · docs 서류 · 신청 · review 심사 · paid 입금 · 성공보수. */
export type CustomerStage = (typeof CUSTOMER_STAGES)[number];

/** 정책 한 건의 여덟 단계. 이 차례다. */
export const POLICY_STEPS = ["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"] as const;
/** rules 조건 확인 · lacks 모자란 것 받기 · form 신청서 쓰기 · send 신청서 내기 · wait 심사 기다리기 · promise 약속 지키기 · cash 돈 받기 · fee 성공보수 받기. */
export type PolicyStep = (typeof POLICY_STEPS)[number];

/** 받는 돈의 종류 — 여섯째 단계의 이름과 말이 다르다. loan 융자(약정) · hire 채용(6개월) · grant 그 밖(협약). */
export type PolicyPays = "loan" | "hire" | "grant";

/** 정책 한 건이 지금 선 자리. 고객 한 곳에 정책이 여럿이면 건마다 하나다. 단계마다의 말과 글도 이 값으로 만든다. */
export interface PolicyAt extends PolicyBrief {
  customerKey: string;
  attempt: number;
  step: PolicyStep;
  /** 더 나아가지 않는 까닭 — 안 하기로 함 · 탈락 · 접수 마감 지남 · 조건이 안 맞음 · 성공보수까지 끝남. 진행 중이면 null. */
  ended: "declined" | "lost" | "closed" | "not_fit" | "done" | null;
  /** `ended` 가 not_fit 일 때 그 정책을 막은 답 — 「받았다고 함」. 답 때문이 아니거나 모르면 null. */
  notFit: string | null;
  /** 조건 수와 고객이 낼 서류 수. 읽지 못했으면 null. */
  conds: number | null;
  papers: number | null;
  /** 공고의 조건을 다 읽었나. 아니면 모자란 것이 없어도 「모든 조건이 맞습니다」라고 하지 않는다. */
  allRead: boolean;
  /** 이 정책을 준비 · 신청하거나 심사 결과 · 약정 · 협약 · 입금 · 성공보수를 보는 오늘 할 일의 번호. 안내 전화와 끊긴 고객 전화는 넣지 않는다. */
  dutyId: string | null;
  /** 접수 마감이 없거나 이미 신청했으면 null. */
  prep: PolicyPrep | null;
}

/** 서류 준비 시작일 = 서류를 다 받을 날(접수 마감 14일 전) − 서류 받는 날. 다 받았으면 접수 마감 − 검토하는 날. 쉬는 날은 빼고 센다. */
export interface PolicyPrep {
  /** 할 일로 올라오는 날. 이미 지났으면 오늘이다. */
  startOn: string;
  docsWorkdays: number;
  reviewWorkdays: number;
  /** 걸리는 날을 자료에서 찾지 못해 기본 날수로 셌나. */
  guessed: boolean;
  /** 셈한 시작일이 이미 지났나. */
  late: boolean;
}

/** 고객에게 물어볼 답 하나. */
export interface NeedAnswer {
  key: string;
  /** 짧게 부르는 이름 — 「지난해 수출 금액」. */
  name: string;
  /** 고객에게 그대로 물어볼 말. */
  ask: string;
  /** 질문에 덧붙일 말. */
  more: string | null;
  /** 왜 필요한가. */
  why: string | null;
  /** 단추에 적는 맞는 답 — 「없다고 함」. 모르면 null 이고 화면은 「답 들음」 단추 하나를 보인다. */
  good: string | null;
  /** 이 답이면 그 정책은 신청할 수 없다 — 「받았다고 함」. 금액이나 나라처럼 안 되는 답이 따로 없으면 null. */
  bad: string | null;
}

/** 고객에게 이미 들은 답 하나. */
export interface HeardAnswer extends NeedAnswer {
  /** 고른 답의 글. */
  value: string;
}

/** 공통 서류를 부탁하는 줄의 열쇠 머리 — 정책의 서류가 아니라 고객의 서류로 저장한다. */
const COMMON = "common:";
export const commonAskKey = (docKey: string): string => `${COMMON}${docKey}`;
/** 공통 서류를 부탁하는 열쇠면 그 서류 종류, 아니면 null. */
export const commonDocOf = (factKey: string): string | null => (factKey.startsWith(COMMON) ? factKey.slice(COMMON.length) : null);

/** 판 번호에 받을 것의 이름이 담기지 않는 종류. 저장할 때 화면이 본 것의 열쇠(`seen`)를 함께 보낸다. */
export const SEEN_KINDS: readonly string[] = ["docs", "basics"];

/** 고객에게 받을 서류 하나. */
export interface NeedDoc {
  key: string;
  name: string;
  got: boolean;
  /** 받는 곳. 모르면 null — 담당자에게만 「받는 곳 확인 필요」로 보이고 고객 글에는 넣지 않는다. */
  source: string | null;
  /** 받는 차례. 모르면 빈 목록. */
  how: string[];
  /** 맞는 서류인지 볼 글자. */
  look: string[];
  /** 고객 글에 넣을 받는 법 한 줄(해요체). 모르면 null. */
  tell: string | null;
  /** 쓰는 까닭. */
  why: string | null;
  /** 받는 데 걸리는 근무일. 자료에 없으면 null. */
  workdays: number | null;
}

/** 말과 글에 들어갈 정책 한 건. */
export interface PolicyBrief {
  bucketKey: string;
  name: string;
  pays: PolicyPays;
  /** 공고에 적힌 지원 금액 글. */
  amount: string | null;
  closeOn: string | null;
  /** 마감 날짜가 없는 까닭 — 「예산이 떨어지면 끝남」. 까닭도 모르면 null. */
  closeNote: string | null;
  /** 아직 못 들은 답. 모자란 것은 이 답이 앞, 못 받은 서류가 뒤다. */
  answers: NeedAnswer[];
  /** 이미 들은 답. 고객에게 부탁하는 말에는 넣지 않고, 화면이 `answers` 와 한 목록으로 그린다. */
  heard?: readonly HeardAnswer[];
  /** 고객이 낼 서류 모두. 받은 것은 `got` 이 true 다. */
  docs: NeedDoc[];
  /** 대표님이 서명해야 하는 서류 이름 — 「개인정보 수집 동의서」. 없거나 모르면 없다. */
  signs?: readonly string[];
  /** 받기로 한 날. 지났으면 다시 부탁하는 말이 된다. */
  owedOn: string | null;
  /** 심사 결과가 나오는 날. 공고에 없으면 null. */
  resultOn: string | null;
  /** 심사에 걸리는 기간과 돈이 들어오는 때를 적은 공고 글. 없으면 null — 「공고에 적혀 있지 않음」. */
  reviewText: string | null;
  payText: string | null;
  /** 선정된 뒤 지켜야 하는 것을 적은 공고 글 — 약정하는 기한 · 고용을 지키는 달수. 없으면 null 이고 기간을 말하지 않는다. */
  promiseText: string | null;
  /** 신청 화면 주소. 공고 주소와 같거나 모르면 null. */
  applyUrl?: string | null;
  /** 성공보수. 금액을 볼 수 없는 사람에게는 금액이 null 이다. 계약 비율을 모르면 rate 가 null 이다. */
  fee: { rate: number | null; amount: number | null; received: number | null } | null;
}

/** 기업상태표 인터뷰 재료. */
export interface InterviewBrief {
  filled: number;
  total: number;
  /** 빈칸에서 만든 질문. */
  asks: { key: string; name: string; ask: string; why: string }[];
  /** 인터뷰 카드에서 「답을 들었다」고 표시했지만 기업상태표에는 아직 값이 없는 칸의 key(`asks[].key`). */
  heard?: readonly string[];
  /** 처음 연락하는 고객인가 — 글이 담당자 소개로 시작한다. */
  greet: boolean;
}

/** 피드백 의견 하나. both = AI 와 강사가 같은 의견이다. */
export interface FeedbackPoint {
  id: string;
  from: "ai" | "coach" | "both";
  title: string;
  why: string;
  /** 할 일로 만들면 생기는 다음 일의 이름. 만들 일이 없으면 null. */
  todo: string | null;
  bucketKey: string | null;
}

/** AI · 강사 피드백 재료. 둘 다 이미 있는 피드백 자료에서 읽는다. */
export interface FeedbackBrief {
  ai: { state: "none" | "running" | "ready"; readyOn: string | null };
  coach: { state: "none" | "asked" | "answered"; askedOn: string | null; answeredOn: string | null; coachName: string | null; question: string | null };
  points: FeedbackPoint[];
}

/** 말과 글에 넣을 날짜. 쉬는 날을 빼고 서버가 센다. */
export interface WordDays {
  today: string;
  /** 부탁한 것을 받을 날 — 근무일로 이틀 뒤. */
  askBy: string;
  /** 「내일」 — 다음 근무일. */
  tomorrow: string;
  /** 다시 연락할 날. 접수 마감보다 앞이고, 마감이 없으면 7일 안이다. */
  againOn: string;
  /** 안부 전화할 날 — 한 달 뒤. */
  careOn: string;
  /** 성공보수를 청구하면 입금을 확인할 날. */
  paidCheckOn?: string;
}

/** 오늘 목록의 줄이 말과 글을 만들 재료. 해당 없는 칸은 null 이다. */
export interface DutyBrief extends WordDays {
  /** 이 일의 정책. 정책이 여럿이면 마감이 가장 가까운 것이다. */
  policy: PolicyBrief | null;
  /** 글 끝에 이름과 마감만 적을 나머지 정책. 마감이 가까운 것부터. */
  others: Pick<PolicyBrief, "bucketKey" | "name" | "amount" | "closeOn">[];
  interview: InterviewBrief | null;
  feedback: FeedbackBrief | null;
  /** 어느 정책이든 함께 내는 서류 가운데 아직 못 받은 것 — 일을 시작할 때 미리 부탁한다. 부탁할 줄이 아니면 없다. */
  papers?: NeedDoc[];
  /** 고객과 한 약속 한 줄 — 「12월 30일(수)까지 답과 서류 보내기」. 열린 약속이 없으면 null. */
  promise: string | null;
}

/** 고객과 나눈 이야기 하나. 카드를 열 때 그 고객 것만 최근 것부터 읽는다. */
export interface TalkLine {
  on: string;
  how: "phone" | "talk";
  text: string;
  /** 걸었지만 받지 않은 전화. */
  missed: boolean;
}

/** 카카오톡 글 두 종류 — after 통화한 뒤 정리하는 글 · missed 전화를 안 받을 때 통화할 시각을 묻는 글. */
export const TALK_KINDS = ["after", "missed"] as const;
export type TalkKind = (typeof TALK_KINDS)[number];

/** 고객에게 할 말과 보낼 글 한 벌. 전화 말은 「~습니다」, 글은 해요체다. */
export interface DutyWords {
  /** 그대로 읽을 문장. 한 칸이 한 문단이다. */
  say: string[];
  /** 부탁할 것. 비면 번호 목록을 그리지 않는다. */
  needs: { name: string; say: string }[];
  /** 끊기 전에 할 말. */
  end: string | null;
  /** 카카오톡 글. `after` 가 null 이면 보낼 글이 없는 경우다. */
  talk: { after: string | null; missed: string };
}

/** 통화 결과 코드. 화면은 이 코드로 고르고 저장한다. */
export const DUTY_OUTCOMES = [
  /** 신청하기로 함 · 더 생각해 보겠다고 함 · 이번에는 안 하기로 함. */
  "go",
  "think",
  "no",
  /** 다시 걸어 달라고 함 — 고객이 정한 약속이다. */
  "callback",
  "missed",
  /** 지금 인터뷰하기로 함 · 인터뷰 날짜를 잡음 · 지금은 안 하기로 함. */
  "interview_now",
  "interview_later",
  "interview_no",
  /** 선정 · 탈락 · 아직 안 나옴. */
  "won",
  "lost",
  "waiting",
  /** 돈이 들어옴 · 아직 안 들어옴. */
  "paid",
  "unpaid",
  /** 성공보수 청구서를 보냄. */
  "invoiced",
  /** 부탁한 것을 모두 받음 · 다시 부탁함. */
  "got_all",
  "asked_again",
  /** 약속한 일이나 안부 통화를 마침. */
  "done",
] as const;
export type DutyOutcomeId = (typeof DUTY_OUTCOMES)[number];

/** 고를 수 있는 결과 하나 — 제목과, 고르면 이어지는 일을 적은 설명. */
export interface OutcomeCard {
  id: DutyOutcomeId;
  title: string;
  note: string;
}

/** 말과 글을 다시 만들 때 화면이 넘기는 값. 고르지 않은 것은 비운다. */
export interface WordsPick {
  outcome?: DutyOutcomeId;
  /** 고른 다음 날짜. 없으면 `brief` 의 날짜를 쓴다. */
  date?: string;
  /** 고른 시각(HH:MM). */
  time?: string;
  /** 통화에서 들은 답의 `NeedAnswer.key` · 받은 서류의 `NeedDoc.key`. 부탁에서 뺀다. */
  heard?: readonly string[];
  /** 고객과 마지막으로 통화한 날과 그 기록. */
  said?: { on: string; text: string } | null;
}

/** 오늘 일이 없는 고객에게 다음에 할 일. */
export interface NextWork {
  kind: string;
  policyTitle: string | null;
  on: string;
  /** 그날로 정해졌나. 아니면 「늦어도」 그날이다. */
  exact: boolean;
}

/** 오늘 저장한 이야기 — 고객의 나눈 이야기 맨 위에 더한다. 안 받은 전화는 넣지 않는다. */
export type DutyTalked = {
  customerKey: string;
  how: "phone" | "talk";
  /** 「「정책」을 안내했습니다. 결과는 「…」입니다.」 */
  text: string;
  /** 바뀐 약속 글. null 이면 약속을 지우고, 없으면 그대로 둔다. */
  promise?: string | null;
};
