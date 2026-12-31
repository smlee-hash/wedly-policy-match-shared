/** 할 일 종류 한 덩어리의 모양과, 여러 종류가 함께 쓰는 작은 판단. */
import { GUARANTEE_STAGE_KINDS } from "../../../customer-outcome/judgment";
import { addBusinessDays, daysBeforeClose, lastChanceOn, subBusinessDays, type IsDayOff } from "../../policy-deadline/business-days";
import { kstDateKey } from "../../policy-deadline/kst";
import { placeOf } from "../../policy-journey/rules";
import type { CustomerFacts, DutyClock, DutyCustomer, DutyInput, FactPart, JourneyFact, MarkFact, OutcomeFact, PromiseFact, Ready } from "../facts";
import { joinKey } from "../id";
import { DUTY_LIMITS } from "../limits";
import type { DutyCard, DutyPill } from "../today-types";
import type { DutyAsk, DutyContact, DutyFactValue, DutyField, DutyGroup, DutyLine, DutyPromise, DutyRef } from "../types";

/** 앞날을 누가 정했나 — customer = 고객과 정함, delayed = 우리가 미룸. 전화를 안 받았거나 막혀서 넘긴 날에는 없다. */
export type Agreed = "customer" | "delayed";

/** 고객 한 곳에 만든 줄과, 연락이 끊긴 고객인지 볼 때만 쓰는 값. */
export interface OpenLine {
  line: DutyLine;
  agreed?: Agreed;
  /** 끊긴 고객에게 먼저 할 일로 오늘 당겨도 되나. tomorrow = 오늘 이미 해 봐서 정한 날에 다시 한다. */
  pull: "now" | "tomorrow" | "no";
  /** 다른 일이 없어 저절로 생긴 줄. */
  auto: boolean;
}

export interface DutyDraft {
  /** 이 줄만 다른 묶음에 둘 때. */
  group?: DutyGroup;
  /** 시각 · 늦음 · 마감이 없을 때 달 꼬리표. */
  pill?: DutyPill;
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
  /** `dueOn` 이 누가 정한 앞날인가. 우리가 센 기한이면 비운다. */
  agreed?: Agreed;
  /** 원본에서 이 일을 마지막으로 해 본 날 — 안 받음 · 막힘. 미루기만 한 날은 아니다. */
  actedOn?: string | null;
}

/** 어느 고객의 것인지 모르는 원본. */
export type LooseFacts = Pick<NonNullable<DutyInput["loose"]>, "calls" | "promises">;

export interface DutyKind<P extends FactPart = FactPart> {
  kind: string;
  /** 이 일을 여는 카드. */
  card: DutyCard;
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
  /** 다른 할 일이 없을 때 나오는 종류. */
  last?: true;
  /** 연락이 끊긴 고객에게 앞날의 줄을 오늘 할 일로 당겨도 되는 종류. always = 「안 함」으로 정했어도 당긴다. */
  raises?: true | "always";
  /** 줄에서 날짜를 저장하면 고객과 정한 날이 되는 종류. */
  agrees?: true;
  /** 다시 걸 날을 줄과 고객의 다음 연락일 두 곳에 적는 전화. 통화가 연결되기 전까지는 같은 전화가 두 줄로 선다. */
  recalls?: true;
  /** 붙은 정책(`brief.policy`)의 결정을 한 거래로 함께 저장하며 줄 판 번호에 정책과 단계 판 번호를 고정하는 종류. */
  decidesPolicy?: true;
  /** `open` 은 앞선 종류가 낸 줄. */
  find(facts: Ready<P>, clock: DutyClock, open: readonly OpenLine[]): DutyDraft[];
  /** 어느 고객의 것인지 모르는 원본도 줄로 만드는 종류만. */
  loose?(facts: LooseFacts, clock: DutyClock): DutyDraft[];
}

export const defineKind = <P extends FactPart = never>(kind: DutyKind<P>): DutyKind<P> => kind;

/** 「첫 연락 하기」에 고객이 말한 것을 처음 적은 표시. */
export const FIRST_CONTACT_MARK = joinKey("first_contact", "", 1);
export const INTERVIEW_MARK = joinKey("interview", "", 1);

/** 고객에게 한 줄인 종류를 끝냈다고 적은 표시. */
export const doneMark = (marks: readonly MarkFact[] | null, kind: string): MarkFact | null =>
  marks?.find((mark) => mark.key === joinKey(kind, "", 1) && mark.state === "done") ?? null;

export const kstOn = (at: Date | null): string | null => (at === null ? null : kstDateKey(at));

/** 고객과 처음 이야기한 날. 연결된 통화가 없으면 「첫 연락 하기」나 인터뷰에 고객이 말한 것을 적은 날이다. */
export const firstContactOn = ({ contacts, marks }: Ready<"contacts">): string | null =>
  contacts.firstOn ?? doneMark(marks, "first_contact")?.on ?? doneMark(marks, "interview")?.on ?? null;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 배정받은 날과 첫 일을 할 날 — 늦은 시각이거나 쉬는 날에 배정됐으면 다음 근무일이다. `old` = 시작한 지 오래된 고객. */
export function assignedDue({ assignedAt, startedOn }: DutyCustomer, { today, isDayOff }: DutyClock): { since: string; dueOn: string; old: boolean } {
  const since = assignedAt === null ? (startedOn ?? today) : kstDateKey(assignedAt);
  const isLate = assignedAt !== null && new Date(assignedAt.getTime() + KST_OFFSET_MS).getUTCHours() >= DUTY_LIMITS.lateAssignHour;
  return {
    since,
    dueOn: isLate || (assignedAt !== null && isDayOff(since)) ? addBusinessDays(since, 1, isDayOff) : since,
    old: startedOn !== null && addBusinessDays(startedOn, DUTY_LIMITS.neverLinkedWorkdays, isDayOff) < today,
  };
}

/** 취소됐거나, 다시 연락하기로 한 약속이 지킨 것으로 읽힌 약속은 끝났다. */
export const settled = (p: PromiseFact): boolean => p.state === "closed" || (p.state === "kept" && p.kind === "contact");

export const keptSameDay = (p: PromiseFact): boolean => p.state === "kept" && p.dueOn === p.madeOn;

/** 아직 지켜지지 않은, 날짜가 있는 약속인가. */
export function awaited(p: PromiseFact, lastOn: string | null, isDayOff: IsDayOff): boolean {
  if (settled(p) || p.state === "no_date" || p.dueOn === null) return false;
  // 하기로 한 일은 저장된 「지킴」을 그대로 믿지 않고 약속한 날 뒤의 연락을 본다.
  // 같은 날 하기로 한 일은 뒤의 연락이 있을 수 없어 저장된 판단을 받는다.
  if (keptSameDay(p)) return false;
  return lastOn === null || lastOn <= p.madeOn || lastOn < (p.fromOn ?? subBusinessDays(p.dueOn, 1, isDayOff));
}

/** 가장 늦게 적은 표시. */
export const newest = (marks: readonly MarkFact[]): MarkFact | null =>
  marks.reduce<MarkFact | null>((best, mark) => (best === null || mark.at > best.at ? mark : best), null);

export const oldPromiseMark = (p: Pick<PromiseFact, "id">): string => `promise:${p.id}`;

/**
 * 약속 줄에서 고객이 새로 정한 날. 앞 약속은 그 통화로 지킨 것이 되지만 새 날은 아직 남았다.
 * 우리가 미루기만 한 날과 사람이 닫은 약속은 그대로다.
 */
export function redated(p: PromiseFact, marks: readonly MarkFact[] | null): PromiseFact {
  if (p.state === "closed") return p;
  const keys = [joinKey("promise", `m:${p.id}`, 1), oldPromiseMark(p)];
  const mark = newest((marks ?? []).filter(({ key }) => keys.includes(key)));
  if (mark?.state !== "later" || mark.until === null || mark.missed || mark.on < p.madeOn) return p;
  if (mark.wrote !== "save" && mark.wrote !== "callback") return p;
  return { ...p, state: "open", madeOn: mark.on, fromOn: null, dueOn: mark.until, dueTime: mark.time ?? "" };
}

/** 아직 신청할 수 있는 줄인가. */
export const isLive = (row: JourneyFact, today: string): boolean => !row.gone && (row.applyEnd === null || row.applyEnd >= today);

/** 신청 줄(`apply`)을 세울 단계 줄인가 — 신청하기로 했거나, 정책 길잡이에서 「할 일로 만들기」로 올린 진행 전 정책. */
export function isApplying(row: JourneyFact, outcomes: readonly Pick<OutcomeFact, "bucketKey" | "attempt">[], today: string): boolean {
  if (outcomes.some((o) => o.bucketKey === row.bucketKey && (o.attempt ?? 1) === row.attempt)) return false;
  const place = placeOf(row);
  if (place === "go") return true;
  return (
    Boolean(row.addedOn) &&
    ["found", "guided", "hold"].includes(place) &&
    row.fit !== "not-fit" &&
    !row.gone &&
    (row.applyEnd === null || row.applyEnd >= today)
  );
}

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

/** 생긴 날부터 오늘 할 일이고, 기한이 지나면 늦은 일이다. */
export function sinceUntil(since: string, limit: string, today: string): Pick<DutyDraft, "dueOn" | "backlog"> {
  if (today > limit) return { dueOn: limit < since ? since : limit };
  return { dueOn: since, backlog: true };
}

/** 다시 볼 날을 접수 마감 뒤로 넘기지 않는다. */
export function beforeClose(day: string, applyEnd: string | null, isDayOff: IsDayOff): string {
  const last = applyEnd === null ? null : lastChanceOn(applyEnd, isDayOff);
  return last !== null && day > last ? last : day;
}

/** 선정과 수령 사이에 약정 · 보증 단계가 있는 종류인가. */
export const hasGuaranteeStage = (o: OutcomeFact): boolean => GUARANTEE_STAGE_KINDS.some((kind) => kind === o.kind);

/** 정책 줄의 「다시 볼 날」을 누가 정했나. 안 받음 · 막힘으로 정한 날이면 그 일을 해 본 날이다. 「다시 볼 날」을 기한으로 쓰는 초안에 싣는다. */
export function followUpOf(row: JourneyFact): Pick<DutyDraft, "agreed" | "actedOn"> {
  if (row.followUpOn === null) return {};
  if (row.wait !== null) return { actedOn: row.wait.on };
  if (row.followUpBy === "retry") return { actedOn: row.calledOn ?? null };
  return { agreed: row.followUpBy ?? "customer" };
}

/** 하루 몫으로 미뤄도 되는 고객인가. 무연락 경보가 켜졌으면 그 전화가 경보를 겸해 안부 줄이 따로 나오지 않는다. */
export const mayWait = ({ customer, alarm }: Pick<CustomerFacts, "customer" | "alarm">): boolean => customer.finished || !alarm?.on;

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

/** 계약금이 들어왔다고 적힌 곳이 없다. 앱이 기록을 주지 않거나 읽지 못했으면 아니라고 본다. */
const isUnpaid = ({ intake }: DutyCustomer): boolean => intake?.paid === false;

/** 담당을 정해 줘야 하는 고객 — 계약금이 들어온 뒤부터다. */
export const awaitsOwner = (customer: DutyCustomer): boolean => !customer.finished && ownerGap(customer) !== null && !isUnpaid(customer);

/** 아직 맡은 일이 아닌 고객 — 계약금도 담당도 없다. 할 일을 만들지도, 고객 수에 넣지도 않는다. */
export const beforeStart = (customer: DutyCustomer): boolean => !customer.finished && ownerGap(customer) === "no_owner" && isUnpaid(customer);
