/** 할 일 종류 한 덩어리의 모양과, 여러 종류가 함께 쓰는 작은 판단. */
import { GUARANTEE_STAGE_KINDS } from "../../../customer-outcome/judgment";
import { addBusinessDays, daysBeforeClose, lastChanceOn, type IsDayOff } from "../../policy-deadline/business-days";
import { kstDateKey } from "../../policy-deadline/kst";
import type { DutyClock, DutyCustomer, DutyInput, FactPart, JourneyFact, OutcomeFact, Ready } from "../facts";
import { joinKey } from "../id";
import type { DutyAsk, DutyContact, DutyFactValue, DutyField, DutyGroup, DutyLine, DutyPromise, DutyRef } from "../types";

export interface DutyDraft {
  /** 이 줄만 다른 묶음에 둘 때. */
  group?: DutyGroup;
  /** 같은 종류 안에서 줄을 가르는 마디. 고객에게 한 줄이면 빈 글자. 같은 마디의 초안은 한 줄로 합쳐진다. */
  target: string;
  /** 표시를 다른 자리에 적을 때의 마디. 줄 번호는 `target` 그대로다. */
  markTarget?: string;
  /** 이 일이 생긴 날. 이날보다 앞서 남긴 표시는 이 일에 걸리지 않는다. */
  since: string;
  reason: string;
  dueOn: string;
  dueAt?: string | null;
  facts?: Record<string, DutyFactValue>;
  policy?: { bucketKey: string; title: string; journeyId: string | null; attempt: number };
  ref?: DutyRef;
  applyEnd?: string | null;
  asks?: DutyAsk[];
  /** 이미 지난 것이 많으면 하루 몫으로 나눠 보인다. */
  spread?: boolean;
  /** 이 일의 원본(약속 · 성과 · 단계 · 청구) 줄의 판 번호. */
  version?: number;
  /** 새 열쇠가 생기기 전에 남긴 표시도 알아보는 옛 열쇠. */
  oldMarks?: string[];
  /** 고객과 정한 시각. 줄의 날이 `on` 일 때만 보인다. */
  time?: { on: string; at: string };
  /** 원본에 적힌 안 받은 날 수와 막힘. 이 줄에 걸린 표시가 있으면 표시의 것을 쓴다. */
  missedCount?: number;
  blocked?: DutyLine["blocked"];
  /** 단계 줄 날짜를 쓰는 할 일에서 마지막 미루기·안받음·막힘 시각(밀리초). 합친 약속에서는 그 약속이 적힌 시각. 이보다 앞선 표시는 걸리지 않는다. */
  stageAt?: number | null;
  /** 고객과 정한 날이 아니라 우리가 정한 차례다. */
  backlog?: true;
  /** 합친 줄에 함께 보일 약속. */
  promise?: DutyPromise;
}

/** 어느 고객의 것인지 모르는 원본. */
export type LooseFacts = Pick<NonNullable<DutyInput["loose"]>, "calls" | "promises">;

export interface DutyKind<P extends FactPart = FactPart> {
  kind: string;
  group: DutyGroup;
  /** 이 묶음을 하나라도 못 읽었으면 이 종류를 만들지 않고 「못 읽음」으로 알린다. */
  needs: readonly P[];
  /** 못 읽어도 줄은 만들고, 못 읽었다고만 알리는 묶음. */
  uses?: readonly FactPart[];
  reasons: readonly string[];
  doneWhen: string;
  contact: DutyContact | null;
  fields: readonly DutyField[];
  /** 관리자가 할 일이면 true. */
  admin?: true;
  /** 표시를 함께 쓰는 이름. 기본은 kind. */
  markAs?: string;
  /** `spread` 초안을 낼 수 있는 종류 — 하루 몫에서 오늘 끝낸 수를 셀 때 쓴다. */
  spreads?: true;
  /** 전화를 안 받아 넘어온 줄의 까닭을 `not_answered` 로 바꾸고 안 받은 날을 싣는 종류. */
  retries?: true;
  /** 다른 할 일이 없을 때 나오는 종류. 다른 종류의 묶음을 못 읽었으면 줄이 없는 까닭도 알 수 없다. */
  last?: true;
  /** `open` 은 앞선 종류가 낸 줄. 못 읽은 묶음이 있어 다 알 수 없으면 null. */
  find(facts: Ready<P>, clock: DutyClock, open: readonly DutyLine[] | null): DutyDraft[];
  /** 어느 고객의 것인지 모르는 원본도 줄로 만드는 종류만. */
  loose?(facts: LooseFacts, clock: DutyClock): DutyDraft[];
}

export const defineKind = <P extends FactPart = never>(kind: DutyKind<P>): DutyKind<P> => kind;

/** 「첫 연락 하기」에 고객이 말한 것을 처음 적은 표시. */
export const FIRST_CONTACT_MARK = joinKey("first_contact", "", 1);

export const kstOn = (at: Date | null): string | null => (at === null ? null : kstDateKey(at));

/** 고객과 처음 이야기한 날. 연결된 통화가 없으면 「첫 연락 하기」에 고객이 말한 것을 적은 날이다. */
export const firstContactOn = ({ contacts, marks }: Ready<"contacts">): string | null =>
  contacts.firstOn ?? marks?.find((mark) => mark.key === FIRST_CONTACT_MARK && mark.state === "done")?.on ?? null;

/** 아직 신청할 수 있는 줄인가. */
export const isLive = (row: JourneyFact, today: string): boolean => !row.gone && (row.applyEnd === null || row.applyEnd >= today);

export { daysBeforeClose, lastChanceOn };

/** 아직 남은 접수 마감의 마지막 날. 마감이 없거나 이미 지났으면 null — 날짜를 막지 않는다. */
export const openChanceOn = (applyEnd: string | null, today: string, isDayOff: IsDayOff): string | null =>
  applyEnd !== null && applyEnd >= today ? lastChanceOn(applyEnd, isDayOff) : null;

/** 접수 마감 전에 다시 볼 날이 오늘 뒤로 없는가. 이때 뒤 날짜를 적으면 할 일이 오늘에 그대로 남는다. */
export function noDayLeft(applyEnd: string | null, today: string, isDayOff: IsDayOff): boolean {
  const last = openChanceOn(applyEnd, today, isDayOff);
  return last !== null && last <= today;
}

export const NO_DAY_TO_RECEIVE = "접수 마감까지 남은 근무일이 없어 뒤 날짜로 적을 수 없습니다. 오늘 받을 수 있는지 고객에게 물어보세요.";

/** 그날이 쉬는 날이면 그 뒤 첫 근무일. */
export const workdayFrom = (day: string, isDayOff: IsDayOff): string => (isDayOff(day) ? addBusinessDays(day, 1, isDayOff) : day);

/** 다시 볼 날을 접수 마감 뒤로 넘기지 않는다. */
export function beforeClose(day: string, applyEnd: string | null, isDayOff: IsDayOff): string {
  const last = applyEnd === null ? null : lastChanceOn(applyEnd, isDayOff);
  return last !== null && day > last ? last : day;
}

/** 선정과 수령 사이에 약정 · 보증 단계가 있는 종류인가. */
export const hasGuaranteeStage = (o: OutcomeFact): boolean => GUARANTEE_STAGE_KINDS.some((kind) => kind === o.kind);

/** 정책 단위 초안의 공통 칸. */
export const ofPolicy = (row: JourneyFact): Pick<DutyDraft, "target" | "policy" | "version" | "time" | "missedCount" | "blocked"> => ({
  target: row.bucketKey,
  policy: { bucketKey: row.bucketKey, title: row.title, journeyId: row.id, attempt: row.attempt },
  version: row.version,
  ...(row.followUpOn !== null && row.followUpTime && { time: { on: row.followUpOn, at: row.followUpTime } }),
  missedCount: row.missedCount,
  blocked: row.blocked,
});

/** 「다시 볼 날」을 정한 줄이 낼 수 있는 까닭. */
export const WAIT_REASONS = ["asked_later", "not_answered", "stuck"] as const;

/** 담당자가 정한 「다시 볼 날」의 까닭 — 전화를 안 받았거나 막혔으면 그 까닭이다. */
export function waitOf({ wait }: JourneyFact): { reason: (typeof WAIT_REASONS)[number]; facts: Record<string, DutyFactValue> } {
  if (wait?.kind === "missed") return { reason: "not_answered", facts: { missedOn: wait.on } };
  if (wait?.kind === "stuck") return { reason: "stuck", facts: { stuckWhy: wait.why, stuckOn: wait.on } };
  return { reason: "asked_later", facts: {} };
}

/** 맡은 사람이 정해지지 않은 까닭. 정해졌으면 null — 외부 컨설턴트 고객은 안의 확인 담당만 본다. */
export function ownerGap(customer: DutyCustomer): "no_owner" | "no_account" | "no_reviewer" | null {
  if (customer.external !== null) return customer.external.reviewerName ? null : "no_reviewer";
  if (!customer.ownerName) return "no_owner";
  return customer.ownerHasAccount ? null : "no_account";
}
