// 「오늘 할 일」 화면의 부품이 받는 값. 부품은 이 값만 그린다. 셈 · 차례 · 저장은 연결하는 쪽이 맡는다.
// 자료에 없는 값은 null 로 온다. 지어낸 값으로 채우지 않는다.
import type { OwnerAct } from "../../../serve/policy-duty/owner-acts";
import type { CustomerStage, DutySection, DutyTone, NeedDoc } from "../../../serve/policy-duty/today-types";
import type { GuideLack, GuideStep, StepNo } from "../guide/guide-types";
import type { CallWords, CheckItem, JobKind, KakaoWay, PickChoice, TalkNote } from "../kit/kit-types";

/** 줄과 카드 머리에 하나만 붙는 꼬리표. */
export interface DayPill {
  text: string;
  tone: DutyTone;
}

/** 목록의 한 줄. 받은 차례 그대로 그린다. */
export interface DayRow {
  id: string;
  kind: JobKind;
  /** 고객 회사 이름. */
  name: string;
  title: string;
  /** 이 고객의 대표 정책 힌트(예: 「소상공인 경영안정자금 외 2건」). 없으면 null. */
  policyHint?: string | null;
  pill: DayPill | null;
  section: DutySection;
}

/** 맡은 고객 수와 고객이 든 네 묶음. 네 묶음을 더하면 `all` 이다. */
export interface DayCover {
  all: number;
  quiet: number;
  today: number;
  dated: number;
  checking: number;
}

/** 오늘 전화를 안 받은 끊긴 고객에게 다시 전화할 날. 날이 여럿이면 가장 빠른 날과 `more`. */
export interface DayAgain {
  day: string;
  more: boolean;
}

/** 「다음에 할 일」 한 줄. */
export interface DayWait {
  key: string;
  name: string;
  what: string;
  /** 다음 날짜. 정하지 못했으면 null. */
  day: string | null;
  /** 날짜를 못 정한 고객이 늦어도 다시 올라오는 날. */
  by: string | null;
}

/** 「끝낸 일」 한 줄. */
export interface DayPast {
  id: string;
  name: string;
  title: string;
  /** 고른 결과. */
  picked: string;
  /** 지금 되돌릴 수 없으면 null. */
  undo: (() => void) | null;
}

/** 카드 머리와 지난번 이야기. */
export interface DayHead {
  id: string;
  kind: JobKind;
  name: string;
  /** 업종. */
  field: string | null;
  /** 직원 수. 아직 묻지 않은 첫 단계 고객도 null 이다. */
  people: number | null;
  phone: string | null;
  title: string;
  /** 이 일을 오늘 해야 하는 까닭. */
  why: string;
  pill: DayPill | null;
  stage: CustomerStage | null;
  /** 최근 것이 앞이다. */
  talks: readonly TalkNote[];
  /** `nobody` 는 어느 고객인지 아직 모르는 일이다. */
  talksState: "loading" | "ready" | "failed" | "nobody";
  /** 고객과 한 약속. */
  promise: string | null;
  /** 이 정책에서 대표님이 직접 하실 일. 정책이 없거나 남은 일이 없으면 null. */
  owner?: { policy: string; acts: readonly OwnerAct[] } | null;
}

/** 결과와 함께 적는 칸. 미리 채운 값이 있으면 그대로 두어도 된다. */
export type DayField = { id: string; label: string; value: string } & (
  | { kind: "day"; min: string; max: string | null }
  /** 시각을 정하지 않아도 되면 `optional`. */
  | { kind: "time"; optional?: boolean }
  /** 원 단위 금액. 돈으로 받지 않는 지원처럼 0을 적을 수 있으면 `zero`, 아직 모르면 비워도 되면 `optional`. */
  | { kind: "won"; zero?: boolean; optional?: boolean; placeholder?: string }
  | { kind: "text"; placeholder?: string }
  | { kind: "choice"; choices: readonly { value: string; label: string }[] }
);

/** 칸 이름 → 적은 값. */
export type DayValues = Readonly<Record<string, string>>;

/** 결과 후보. `fields` 가 있으면 고른 뒤 그 칸이 바로 아래에 나온다. */
export interface DayChoice extends PickChoice {
  fields?: readonly DayField[];
  /** 이 결과에는 보낼 카톡 글이 없는 까닭. */
  none?: string;
  /** 말이 먼저인 일에서도 카톡을 보내지 않고 저장할 수 있는 결과. */
  noTalk?: boolean;
  /** 이 결과를 저장할 때 통화 메모를 함께 서버에 남길 수 있는가. */
  acceptsMemo?: boolean;
}

/** 카톡으로 보냈다고 표시한 글. 결과와 함께 기록한다. */
export interface DaySent {
  way: KakaoWay;
  text: string;
}

/** 일을 끝내는 방법. 무엇을 저장할지는 연결하는 쪽이 정한다. */
export type DayFinish = { sent: DaySent | null } & (
  /** 결과 하나를 골랐다. */
  | { how: "result"; id: string; values: DayValues }
  /** 전화를 안 받아 글을 남겼다. 다음 근무일에 다시 전화한다. */
  | { how: "missed" }
  /** 남은 것을 부탁하고 기다린다. */
  | { how: "wait" }
  /** 할 것을 모두 했다. */
  | { how: "done" }
  /** 여러 개를 골랐다. 강사 질문이나 넣을 할 일이다. */
  | { how: "chosen"; ids: readonly string[] }
  /** 들은 답이 조건에 맞지 않아 이 정책을 끝낸다. */
  | { how: "stop"; answer: string }
);

/** 카드 본문이 저장을 맡기는 곳. */
export interface DayDesk {
  /** 저장하는 중. 끝내는 단추를 모두 잠근다. */
  busy: boolean;
  /** 저장할 수 없는 까닭. 볼 수만 있는 사람에게는 끝내는 단추를 잠그고 이 글을 적는다. */
  locked: string | null;
  finish: (end: DayFinish) => void;
  /** 다음 근무일을 부르는 말 — 「내일」이나 「1월 4일(월)에」. 「보냈어요, … 다시 전화하기」에 들어간다. */
  again: string;
  /** 부탁한 것을 확인할 날. 「남은 답은 … 확인하기」에 들어간다. */
  askBy: string;
  today: string;
}

/** 연락 끊긴 고객을 다시 챙기는 차례. 지금은 첫 칸만 한다. */
export interface DayPlanStep {
  name: string;
  text: string;
}

/** 전화하는 일. */
export interface DayCallWork {
  type: "call";
  plan: readonly DayPlanStep[];
  /** 이 통화에서 함께 부탁할 공통 서류. */
  papers?: readonly NeedDoc[];
  choices: readonly DayChoice[];
  /** 전화를 안 받은 결과의 번호. 카톡 글 고르기와 함께 움직인다. */
  missedId: string;
  /** 고른 결과와 적은 값에 맞는 말과 글. 고르기 전에는 `id` 가 null 이다. */
  words: (id: string | null, values: DayValues) => CallWords;
  /** 칸은 다 채웠지만 그 값으로는 저장할 수 없는 까닭. 쉬는 날을 고른 때가 그렇다. */
  miss?: (id: string, values: DayValues) => string | null;
  label: string;
}

/** 기업상태표 인터뷰. 전화로 묻고 답은 고객 상세창의 기업상태표에 적는다. 질문은 여기에 싣지 않는다. */
export interface DayInterviewWork {
  type: "interview";
  filled: number;
  total: number;
  /** 이 통화에서 함께 부탁할 공통 서류. */
  papers?: readonly NeedDoc[];
  /** 전화로 할 말과 마친 뒤 보낼 글. */
  words: CallWords;
  label: string;
}

/** AI 피드백 받기. */
export interface DayAiWork {
  type: "ai";
  state: "none" | "running" | "ready" | "failed";
  items: readonly string[];
  /** 못 만들었거나 시작하지 못한 까닭. */
  failure: string | null;
  /** 시작할 수 없으면 null. */
  run: (() => void) | null;
  label: string;
}

/** 여러 개를 고르고 끝내는 일. coach = 강사에게 물어볼 것, merge = 이 고객에게 할 일. */
export interface DayChecksWork {
  type: "coach" | "merge";
  items: readonly CheckItem[];
  /** 고를 것이 없을 때 그 까닭과 다음에 할 일. */
  none: string;
  /** 고객 상세창에서 읽고 와야 끝낼 수 있을 때 그것을 여는 단추 이름. */
  read?: string;
  /** 고를 것이 없어도 끝낼 수 있을 때 그 단추 이름. 없으면 null. */
  pass: string | null;
  label: string;
}

/** 카드 맨 위의 여덟 단계 길. 읽지 못했어도 아래의 말과 목록은 그대로 쓴다. */
export interface DayRoad {
  steps: readonly GuideStep[] | null;
  /** none = 길을 읽어 오는 주소가 없다. */
  state: "loading" | "ready" | "failed" | "none";
  retry: (() => void) | null;
  /** 누른 단계의 길잡이를 연다. */
  onOpen: (step: StepNo) => void;
}

/** 모자란 답과 서류 받기. */
export interface DayDocsWork {
  type: "docs";
  /** 정책 없이 받는 기본 자료면 null 이고 길을 그리지 않는다. */
  now: StepNo | null;
  /** 오늘 통화하고 글까지 보낸 일에서 이어졌나. 말과 글을 접어 두고 카톡 때문에 잠그지 않는다. */
  told: boolean;
  items: readonly GuideLack[];
  /** 들은 답과 받은 서류. */
  marks: Readonly<Record<string, string>>;
  /** 누를 때마다 저장한다. 저장할 수 없으면 null 이고 보기만 한다. */
  onMark: ((id: string, value: string | null) => void) | null;
  /** 아직 못 들은 답과 못 받은 서류로 만든 말과 글. 만들 수 없으면 null 이고 카톡 때문에 잠그지 않는다. */
  words: CallWords | null;
  label: string;
}

/** 신청서를 쓰고 내기. */
export interface DayApplyWork {
  type: "apply";
  /** 신청서 쓰기(3)와 신청서 내기(4) 가운데 처음에 보일 단계. */
  start: 3 | 4;
  /** 「다 적었어요」를 저장하는 곳. 없으면 이 화면에서만 넘어간다. */
  onWrote: (() => void) | null;
  words: CallWords | null;
  /** 접수 번호처럼 신청을 저장할 때 적을 것. */
  fields: readonly DayField[];
  /** 신청 화면 주소. 자료에 없으면 null. */
  url: string | null;
  label: string;
}

/** 그림을 보며 차례대로 하고 고객에게 알리는 일. */
export interface DayStepWork {
  type: "step";
  now: StepNo | null;
  words: CallWords | null;
  label: string;
}

/** 확인한 결과를 하나 고르는 일. */
export interface DayPickWork {
  type: "pick";
  now: StepNo | null;
  /** 결과 고르기의 제목. */
  ask: string;
  choices: readonly DayChoice[];
  /** 고르기 전에는 `id` 가 null 이다. 그때도 말이 있으면 말과 글이 결과보다 먼저다. 알릴 말이 없으면 null. */
  words: (id: string | null, values: DayValues) => CallWords | null;
  miss?: (id: string, values: DayValues) => string | null;
  label: string;
}

/** 빠진 기록 적기. */
export interface DayFillWork {
  type: "fill";
  fields: readonly DayField[];
  label: string;
}

/** 카드 본문 하나. bench = 새 카드로 저장할 수 없어 지금 쓰는 작업판을 그대로 연다. */
export type DayWork =
  | DayCallWork
  | DayInterviewWork
  | DayAiWork
  | DayChecksWork
  | DayDocsWork
  | DayApplyWork
  | DayStepWork
  | DayPickWork
  | DayFillWork
  | { type: "bench" };
