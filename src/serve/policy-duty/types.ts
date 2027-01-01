/**
 * 할 일 한 줄의 모양(NO.1092) — 화면 글은 담지 않고 값만 담는다. 글은 `ui/policy-work/duty-text.ts` 가 만든다:
 * 「오늘 할 일」 · 캘린더 · 관리자 숫자 · 나중에 일을 이어받을 에이전트가 같은 값을 읽게 하기 위해서다.
 * 종류가 늘어도 이 모양은 바뀌지 않는다. 종류는 `kinds.ts` 의 목록에 한 덩어리를 더하면 생긴다.
 */
import type { CustomerStage, DutyBrief, DutyCard, DutyPill, DutySection, DutyTalked, NextWork, PolicyAt, WordDays } from "./today-types";

/** 「오늘」 안의 다섯 묶음. 이 차례로 보인다. */
export const DUTY_GROUPS = ["start", "policy", "contact", "money", "fill"] as const;
export type DutyGroup = (typeof DUTY_GROUPS)[number];

/** 고객에게 받을 것 하나. */
export interface DutyAsk {
  factKey: string;
  label: string;
  /** 받을 서류 이름. 말로 답하면 되는 것은 빈 글자. */
  doc: string;
  /** 고객에게 그대로 물어볼 말. 없으면 빈 글자. */
  ask: string;
  /** 이것이 없어서 정해지지 않은 정책 수. */
  policyCount: number;
  got: boolean;
  /** 고객이 그 서류를 떼는 곳. 모르면 없다. */
  source?: string;
  /** 받는 방법 차례. */
  how?: readonly string[];
  /** 받은 뒤 확인할 글자. */
  look?: readonly string[];
  /** 이 서류가 필요한 까닭. */
  why?: string | null;
  /** 카톡 안내 한 줄. */
  tell?: string | null;
  /** 말로 묻는 것의 답이 적혀 있을, 이미 받아 둔 서류 이름. */
  held?: string;
  /** 말로 묻는 것이 적혀 있는 서류의 이름 모두. 아직 못 받은 것도 들어 있다. */
  paper?: string;
}

export type DutyField = "memo" | "date" | "owner" | "when" | "result";
export type DutyContact = "phone" | "talk" | "docs";
export type DutyFactValue = string | number | null;

/** 줄이 가리키는 원본 기록. 정책 단계는 `journeyId` 에 있다. */
export interface DutyRef {
  kind: "promise" | "outcome" | "claim" | "proof" | "plan" | "call";
  id: string;
}

/** 막힌 까닭. 할 일은 끝나지 않고 다음 근무일에 다시 뜬다. */
export const BLOCK_REASONS = ["wrong_number", "no_docs", "more_docs", "ask_lead"] as const;
export type BlockReason = (typeof BLOCK_REASONS)[number];
export const isBlockReason = (value: unknown): value is BlockReason => BLOCK_REASONS.some((one) => one === value);

/** 저장 요청에 실리는 칸. 뒤의 둘은 화면이 `fields` 로 그리지 않는다. */
export type DutyValueKey = DutyField | "time" | "reason" | "amount";

export interface DutyPromise {
  id: string;
  what: string;
  /** 말한 날(YYYY-MM-DD). */
  madeOn: string;
}

export interface DutyLine {
  /** 바뀌지 않는 열쇠(`dutyId`). 화면은 뜻을 풀지 않고 그대로 되돌려 보낸다. */
  id: string;
  kind: string;
  group: DutyGroup;
  /** 어느 고객의 통화인지 모르는 「통화 내용 적기」만 빈 글자. */
  customerKey: string;
  companyName: string;
  /** 할 사람. 외부 컨설턴트 고객이면 안에서 확인할 담당이다. 정해지지 않았으면 null. */
  ownerName: string | null;
  ownerRole: "consultant" | "admin";
  /** 고객 단위 할 일이면 null. */
  bucketKey: string | null;
  policyTitle: string | null;
  journeyId: string | null;
  attempt: number;
  ref: DutyRef | null;
  /** 「처리함」 · 「다시 볼 날」을 남기는 열쇠. */
  markKey: string;
  /** 까닭 코드. 화면 글은 `facts` 의 값을 넣어 만든다. */
  reason: string;
  /** 까닭 글에 들어갈 날짜 · 횟수 · 이름. 금액은 넣지 않는다 — 컨설턴트 화면에도 나가는 값이다. */
  facts: Record<string, DutyFactValue>;
  /** YYYY-MM-DD(KST). */
  dueOn: string;
  /** 24시간 기한처럼 시각까지 정해진 것만(ISO). */
  dueAt: string | null;
  /** 미루기 · 「처리함」 · 하루 몫 나누기로 뒤로 간 줄의 원래 기한. 그대로면 null. */
  movedFrom: string | null;
  applyEnd: string | null;
  asks: DutyAsk[];
  /** 무엇이 있으면 끝나는지 — 코드. */
  doneWhen: string;
  /** 줄에서 바로 여는 연락 방법. */
  contact: DutyContact | null;
  /** 이 자리에서 적는 칸. 비면 한 건 작업판에서 처리한다. */
  fields: readonly DutyField[];
  /** 저장할 때 함께 보내는 판 번호 — 그사이 누가 바꿨으면 저장을 막는다. */
  version: number;
  /** 고객과 정한 시각(HH:MM, KST). 날짜만 정했으면 없다. */
  time?: string;
  /** 연락이 된 뒤로 전화를 안 받은 날 수. 없으면 0 이다. */
  missedCount?: number;
  /** 막혀서 다음으로 넘긴 까닭과 적어 둔 말. */
  blocked?: { reason: BlockReason; memo: string };
  /** 하루 몫 · 순번처럼 우리가 정한 차례다. `dueOn` 이 지났어도 늦은 일이 아니라 오늘 할 일로 센다. */
  backlog?: true;
  /** 연락이 끊긴 고객에게 가장 먼저 할 일. 고객마다 하나이고 목록 맨 앞에 온다. */
  silent?: true;
  /** 날짜를 한 번에 정할, 고객에게 한 약속 모두. 말한 날 차례다. */
  promises?: DutyPromise[];
  /** 위쪽 카드 여섯 가운데 하나. */
  card?: DutyCard;
  /** 오늘 목록의 묶음과 꼬리표. 앞날의 줄과 딸린 줄(`under`)에는 없다. 목록은 받은 차례 그대로 그린다. */
  section?: DutySection;
  pill?: DutyPill;
  /** 같은 고객의 더 급한 일 줄 번호. 고객 한 곳에 일 하나만 보이므로 이 줄은 목록에 그리지 않는다. 앞 일이 끝나면 이 줄이 보인다. */
  under?: string;
  /** 담당마다 하나 — 그 사람 목록의 첫 일이다. */
  first?: true;
  /** 오늘 끝낸 앞 일의 줄 번호. 앞 일을 되돌리면 이 줄도 사라진다. */
  follows?: string;
  /** 말과 글을 만들 재료. 오늘까지의 줄에 있다(딸린 줄에도). */
  brief?: DutyBrief;
}

/**
 * 되돌릴 때 보내는 값. `duty` 는 할 일 통로에 그 줄 번호와 함께, `journey` 는 정책 단계 통로에 보낸다.
 */
export type DutyUndo = { by: "duty"; version: number } | { by: "journey"; eventId: string; version: number };

export interface DutyDone {
  id: string;
  kind: string;
  customerKey: string;
  companyName: string;
  /** 지금 그 고객을 맡은 사람. 관리자 일이면 null. */
  ownerName: string | null;
  bucketKey: string | null;
  /** 미룬 일이 다시 나올 날. 끝낸 일이거나 정해진 날이 없으면 null. */
  againOn: string | null;
  /** 저장한 때(ISO). */
  at: string;
  /** 무엇을 했는가 — 「전화를 안 받음」. 고른 결과를 모르면 없다. */
  result?: string;
  /** 보는 사람이 지금 되돌릴 수 없으면 null. */
  undo: DutyUndo | null;
  card?: DutyCard;
  /** 고객과 이야기한 일이면 나눈 이야기에 더할 글. */
  talked?: DutyTalked;
}

/** 읽지 못한 고객과 그 부분 — 빈 목록으로 보이지 않게 화면이 따로 알린다. */
export interface ReadFailure {
  customerKey: string;
  companyName: string;
  /** `facts.ts` 의 `FactPart`. */
  part: string;
}

/**
 * 맡은 고객 한 곳이 지금 든 묶음. 끝난 고객을 뺀 모든 고객이 한 묶음에만 들어간다 —
 * silent = 연락이 끊김, today = 오늘 할 일이 있음, dated = 다음 날짜가 있음, checking = AI 가 정책을 확인하는 중.
 */
export interface DutyPlace {
  customerKey: string;
  companyName: string;
  /** 할 사람. 정해지지 않았으면 null. */
  ownerName: string | null;
  place: "silent" | "today" | "dated" | "checking";
  /** 연락이 끊긴 까닭 — silent = 주고받은 지 오래됨, never = 주고받은 적 없음, no_record = 확인할 기록이 없음, unread = 연락 기록을 못 읽음. */
  why: "silent" | "never" | "no_record" | "unread" | null;
  /** 끊긴 고객은 아니지만 관리되고 있다고 할 수 없는 까닭 — none = 아직 주고받은 적 없음, no_record = 확인할 기록이 없음, unread = 연락 기록을 못 읽음. 끊긴 고객은 `why` 를 본다. 옛 답에는 없다. */
  unsure?: "none" | "no_record" | "unread";
  /** 마지막으로 주고받은 날. 주고받은 적이 없으면 맡은 날이고, 모르면 null. */
  since: string | null;
  /** `since` 에서 오늘까지의 달력 날수. */
  days: number | null;
  /** 다음에 이 고객을 보는 날. 끊긴 고객과 오늘 할 일이 있는 고객은 null. */
  nextOn: string | null;
  /** 가장 먼저 할 일의 줄 번호. */
  dutyId: string | null;
  /** 오늘 할 일이 하루 몫으로 미뤄질 수 있을 때만 온다. 그 일이 없으면 늦어도 이날 안부 전화를 건다. */
  quietOn?: string;
  /** 다음에 할 일. `nextOn` 이 null 이면 null 이다. */
  next?: NextWork | null;
}

export interface DutyResult {
  duties: DutyLine[];
  doneToday: DutyDone[];
  failed: ReadFailure[];
  /** 열린 할 일이 하나도 없는 고객. 늘 비어 있어야 한다. 못 읽은 고객은 `failed` 에만 넣는다. */
  noDuty: string[];
  noOwner: string[];
  /** AI 가 아직 조건을 판정하지 않은 고객. 「받을 자료 없음」으로 읽지 않는다. */
  notJudged: string[];
  /** 계약이 끝난 고객. 「맡은 고객」 수에서만 빼고 남은 할 일은 그대로 보인다. 옛 답에는 없다. */
  finished?: string[];
  /** AI 가 맞는 정책을 확인하고 있어 안내할 일을 아직 내지 않은 고객. 「안내할 정책 없음」으로 읽지 않는다. */
  checking: { customerKey: string; ownerName: string | null }[];
  /** 끝나지 않은 고객마다 한 줄 — 담당마다 맡은 고객 수와 네 묶음의 합이 같다. */
  places?: DutyPlace[];
  /** 고객 열쇠 → 지금 단계. 읽지 못해 알 수 없는 고객은 없다. */
  stages?: Readonly<Record<string, CustomerStage>>;
  /** 정책 건마다 지금 단계와 준비 시작일. 답과 서류는 이름과 받았는지만 싣는다. */
  steps?: PolicyAt[];
  /** 정책 단계의 말과 글(`policyStepWords`)에 넣을 날짜. */
  days?: WordDays;
}

/** 읽기가 할 일과 함께 넘기는 것. 화면 자료에는 고객사 줄에 녹여 넣고 이 모양 그대로 내보내지 않는다. */
export interface DutyRead extends DutyResult {
  /** 고객 열쇠 → 규칙이 본 마지막 연락 날. 못 읽었거나 연락한 적이 없으면 없다. */
  lastContacts?: Readonly<Record<string, string>>;
}
