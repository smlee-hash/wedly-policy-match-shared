// 정책 길잡이와 네 탭(고객사 · 정책 · 달력 · 성과)이 받는 값. 화면은 이 값만 그리고 스스로 셈하거나 채우지 않는다.
// 자료에 없는 값은 null 로 넘긴다. 화면이 「자료에 없음」으로 적는다.

import type { JobKind } from "../kit/kit-types";
import type { PolicyGroup } from "./policy-groups";

/** 날짜는 모두 한국 날짜 `YYYY-MM-DD`. */
export type Day = string;

// ---------------------------------------------------------------- 근거 문서와 조건

export type SourceKind = "공고" | "지침" | "법";

/** AI가 읽은 문서 하나. */
export interface GuideSource {
  key: string;
  kind: SourceKind;
  /** 문서에 적힌 이름 그대로. 줄이지 않는다. */
  name: string;
  /** 접힌 조건 줄에 쓰는 짧은 이름. 없으면 `name` 을 쓴다. */
  short: string | null;
  /** 낸 곳. */
  by: string | null;
  /** 공고 · 법령 번호. */
  no: string | null;
  /** 공고는 발표일, 지침 · 법은 시행일. */
  day: Day | null;
  /** 읽은 곳. 「1~24쪽」 「제31조」처럼 실제로 읽은 만큼만 적는다. */
  read: string | null;
  /** 읽지 못한 쪽 수. 세지 못했으면 null — 0 으로 바꾸지 않는다. */
  unread: number | null;
  /** 읽지 못한 첨부 파일 수. 쪽은 못 세도 파일은 셀 수 있다. 세지 못했으면 null. */
  unreadFiles: number | null;
  /** 기관이 올린 원문 주소. */
  url: string | null;
  /** 이 원문을 마지막으로 확인한 날. */
  checkedOn: Day | null;
}

/** 아직 모르는 조건을 대표님께 묻는 말과 두 가지 답. */
export interface GuideAsk {
  q: string;
  more: string | null;
  /** 조건에 맞는 답(「없다고 함」). */
  good: string;
  /** 이 정책을 신청할 수 없게 되는 답(「받았다고 함」). 금액 · 나라처럼 안 되는 답이 따로 없으면 null — 단추는 `good` 하나다. */
  bad: string | null;
}

/** 조건이 적힌 자리. */
export interface GuideCite {
  /** `GuideSource.key`. */
  source: string;
  /** 「제4조 2항」 「7쪽」. */
  at: string | null;
  /** 저장된 원문과 글자까지 같은 문장. 같은지 확인하지 못했으면 null. */
  quote: string | null;
}

/** 조건 자체. 고객과 상관없이 정책마다 같다. */
export interface PolicyRule {
  id: string;
  /** 조건을 묻는 말(「밀린 세금이 없나요?」). */
  q: string;
  /** 처음 보는 사람도 아는 말로 푼 뜻. */
  plain: string | null;
  /** `plain` 을 AI가 쉽게 풀어 썼다. 화면이 그렇게 적는다. */
  plainByAi: boolean;
  cite: GuideCite | null;
}

/** 이 고객에게 맞춰 본 조건. `ask` 는 아직 모름, `no` 는 맞지 않음. */
export interface GuideRule extends PolicyRule {
  state: "ok" | "ask" | "no";
  /** 이 고객의 값(「직원 12명」). */
  value: string | null;
  /** 그 값을 확인한 곳 — 기업상태표 / 받은 서류 / 통화. 모르면 null. */
  valueFrom: "sheet" | "paper" | "call" | null;
}

// ---------------------------------------------------------------- 모자란 것

export interface GuidePaper {
  /** 누가 가지고 있나(「홈택스」 「대표님」). */
  from: string | null;
  /** 받는 차례. 두세 가지. */
  how: string[];
  /** 맞는 서류인지 볼 글자. */
  look: string[];
}

interface LackBase {
  id: string;
  /** 정책 줄의 꼬리표와 대표님께 하는 말에 쓰는 짧은 이름(「수출할 나라」). */
  short: string;
  /** 조건 이름이나 서류 이름. */
  name: string;
  /** 왜 필요한지, 누구에게 받는지. */
  why: string | null;
}

/** 신청하려면 더 있어야 하는 것. 물어볼 것이 앞, 받을 서류가 뒤다. */
export type GuideLack = (LackBase & { kind: "ask"; ask: GuideAsk }) | (LackBase & { kind: "paper"; paper: GuidePaper | null });

// ---------------------------------------------------------------- 신청부터 받을 때까지

export type StepId = "rules" | "lacks" | "form" | "send" | "wait" | "promise" | "cash" | "fee";
export type StepNo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type StepWho = "us" | "owner" | "agency";

/** 어디를 누르는지 알려 주는 그림. */
export interface GuideScreen {
  title: string;
  rows: {
    kind: "field" | "file" | "button" | "news" | "money";
    name: string;
    value: string | null;
    /** 옆에 적힌 할 일의 번호. */
    mark: number | null;
  }[];
  /** 기관 화면인데 그 기관의 실제 화면 자료가 없어 공통 순서로 그렸다. */
  common: boolean;
}

export interface GuideStep {
  id: StepId;
  name: string;
  /** 걸리는 시간. 자료가 없으면 null 이고, 그때는 줄을 보이지 않는다. */
  days: string | null;
  goal: string;
  todo: { who: StepWho; text: string }[];
  screen: GuideScreen | null;
  careful: string | null;
}

/** 여덟 단계의 글과 그림에 들어가는 실제 값. 글과 그림은 `build-steps.ts` 가 만든다. */
export interface StepFacts {
  customerName: string;
  /** 은행과 약정하고 빌리는 돈 / 뽑은 직원이 계속 일해야 나오는 돈 / 협약한 뒤에 쓰는 돈. */
  group: "loan" | "hire" | "spend";
  /** 협약한 뒤에 하는 일. `spend` 가 아니거나 모르면 null. */
  spend: "buy" | "work" | "export" | null;
  papers: string[];
  /** 공고의 조건을 모두 읽었나. */
  allRead: boolean;
  /** 남은 서류를 받는 데 걸리는 영업일. 서류 목록에 없으면 null. */
  docsWorkdays: number | null;
  /** 신청서에 적을 금액(「720만 원」). */
  money: string | null;
  /** 정책마다 다른 신청서 칸. */
  field: { name: string; value: string | null } | null;
  close: Day | null;
  /** 담당자가 적은 접수 번호. 아직 없으면 null. */
  receiptNo?: string | null;
  resultDay: Day | null;
  /** 약정 기한(「발표 뒤 5일 안」). 공고에 없으면 null. */
  promiseWithin: string | null;
  /** 약정하러 갈 마지막 날. 담당자가 적기 전이면 null 이고, 있으면 `promiseWithin` 보다 먼저다. */
  promiseDay: Day | null;
  /** 뽑은 직원이 일해야 하는 달 수. */
  workMonths: number | null;
  /** 협약한 뒤 쓰는 기간과 돈이 들어오는 데 걸리는 기간(「2개월」 「2주쯤」). 공고에 없으면 null. */
  spendTime: string | null;
  cashTime: string | null;
  /** 돈이 들어올 날. 기관이 알려 주기 전이면 null. */
  cashDay: Day | null;
  /** 실제로 들어온 금액. */
  paid: string | null;
  /** 계약서의 성공보수 비율(「10%」)과 정해진 금액. */
  feeRate: string | null;
  fee: string | null;
  /** 그 기관의 실제 화면 자료. 없는 단계는 공통 그림을 쓴다. */
  screens: Partial<Record<StepId, Omit<GuideScreen, "common">>>;
}

// ---------------------------------------------------------------- 고객 한 곳의 정책 하나

/** 정책 줄 하나에 필요한 값. 고객사 탭과 「오늘 할 일」 카드가 같은 값을 본다. */
export interface GuidePolicy {
  customerKey: string;
  customerName: string;
  bucketKey: string;
  name: string;
  /** 받을 수 있는 금액(「최대 720만 원」). */
  amount: string | null;
  close: Day | null;
  /** 마감 날짜가 없을 때 그 까닭(「예산이 떨어지면 끝남」). 까닭도 모르면 null. */
  closeNote: string | null;
  /** 준비를 시작할 날. 이날부터 「오늘 할 일」에 올라온다. */
  start: Day | null;
  /** 조건 수와 서류 수를 더한 것. 둘 가운데 하나라도 읽지 못했으면 null. */
  total: number | null;
  lacks: GuideLack[];
  /** 공고의 조건을 다 읽고 맞춰 봤다. 아니면 모자란 것이 없어도 「모든 조건이 맞습니다」라고 하지 않는다. */
  allRead: boolean;
  /** 여덟 단계 가운데 지금 자리. 5부터는 신청한 뒤다. */
  step: StepNo;
  stepName: string;
  /** 신청할 수 없는 까닭. */
  blocked: string | null;
  /** 이 정책을 준비하거나 신청하는 할 일. 안내 전화는 세지 않는다. */
  jobId: string | null;
}

/** 고객 한 곳의 정책 목록에 서는 줄. 목록은 지원금 종류마다 나누어 보인다. */
export interface ListedPolicy extends GuidePolicy {
  group: PolicyGroup;
}

/** 길잡이 한 장. */
export interface GuidePath {
  policy: GuidePolicy;
  sources: GuideSource[];
  rules: GuideRule[];
  facts: StepFacts;
}

// ---------------------------------------------------------------- 네 탭

export interface CustomerLine {
  key: string;
  name: string;
  /** 하는 일(업종). */
  field: string | null;
  /** 고객 진행 7단계 가운데 지금 자리(1~7). 읽지 못했거나 진행 중인 단계가 없으면 둘 다 null 이고, 어느 쪽인지는 `unread` 가 말한다. */
  stage: number | null;
  stageName: string | null;
  /** 오늘 할 일이 있으면 그 일. */
  today: { jobId: string; title: string } | null;
  /** 오늘 말고 다음에 할 일. 날짜를 정하지 않았으면 `day` 가 null. */
  next: { day: Day | null; text: string } | null;
  /** 할 일을 읽지 못했다. 「정해진 일이 없습니다」라고 하지 않는다. */
  unread: boolean;
}

export interface CustomerPage {
  line: CustomerLine;
  people: number | null;
  /** 아직 인터뷰 전이라 직원 수를 물을 차례다. */
  beforeInterview: boolean;
  /** 마감이 가까운 차례. 읽지 못했으면 null. */
  policies: ListedPolicy[] | null;
  /** AI가 맞는 정책을 확인하는 중. */
  checking: boolean;
  /** 맞지 않는 정책. 읽지 못했으면 null, 읽는 중이면 undefined. */
  noFits: { bucketKey: string; name: string; why: string | null }[] | null | undefined;
}

export interface PolicyLine {
  bucketKey: string;
  name: string;
  close: Day | null;
  closeNote: string | null;
  /** 맞는 고객 수. 읽지 못했으면 null. */
  customers: number | null;
}

export interface PolicyPage {
  line: PolicyLine;
  amount: string | null;
  papers: string[];
  rules: PolicyRule[];
  sources: GuideSource[];
  /** 신청 전 고객이 앞. 못 읽었으면 null 이고, 빈 목록과 다르다. */
  customers: (GuidePolicy & { field: string | null })[] | null;
}

export interface CalendarItem {
  id: string;
  day: Day;
  kind: JobKind;
  /** 고객 이름. 신청 마감 줄이면 정책 이름. */
  name: string;
  text: string;
  /** 누르면 열 곳. */
  open: { to: "today"; jobId: string } | { to: "customer"; customerKey: string } | { to: "policy"; bucketKey: string };
}

/** 따로 읽어 오는 값. 아직이면 `loading`, 못 읽었으면 `error`. */
export type Load<T> = { state: "ready"; value: T } | { state: "loading" } | { state: "error"; retry: () => void };

/** 화면에서 누른 것을 밖에 알린다. 오늘 카드와 네 탭이 같은 것을 쓴다. */
export interface GuideActions {
  /** 오늘 할 일 탭에서 그 일을 연다. */
  openJob: (jobId: string) => void;
  /** 그 고객의 정책 길잡이를 연다. */
  openPath: (customerKey: string, bucketKey: string) => void;
  /** 준비하거나 신청하는 일을 만든다. 만든 일의 id, 만들지 못했으면 null. 없으면 만드는 단추를 그리지 않는다. */
  makeJob?: (policy: GuidePolicy) => Promise<string | null>;
}

/** 한 달 성과. 기록이 없는 칸은 null — 0 과 다르다. 돈은 원. */
export interface ScoreMonth {
  /** `YYYY-MM`. */
  month: string;
  sent: number | null;
  won: number | null;
  /** 고객이 받은 지원금. */
  grant: number | null;
  /** 입금된 성공보수. */
  fee: number | null;
}
