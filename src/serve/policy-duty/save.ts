/**
 * 할 일 저장(NO.1092) — 화면 · 에이전트 · 다른 앱이 모두 이 함수로 저장한다. 그래서 화면이 이미 막았을 것이라고 믿지 않는다.
 * 권한을 본 뒤 거래 하나에서 고객사 줄을 잠그고, 할 일 다시 읽기 → 판 번호 → 값 순서로 확인해 쓴다(`save-mark.ts`).
 * 종류를 더하면 `SAVE_RULES` 에 한 줄을 더한다. 줄이 없는 종류는 정책 작업판에서 처리한다.
 */
import { isFailureCategory } from "../../customer-outcome/failure";
import { isValidDate } from "../../customer-outcome/judgment";
import { addBusinessDays, addDays, type IsDayOff } from "../policy-deadline/business-days";
import { GUIDE_AHEAD_DAYS } from "../policy-deadline/daily-plan";
import { GUIDE_BAD_DATE_MESSAGE, GUIDE_CONFLICT_MESSAGE } from "../policy-deadline/guide-save";
import { isTime, kstDateKey } from "../policy-deadline/kst";
import { DISMISS_REASONS } from "../policy-deadline/types";
import { lockCompany, type CompanyDb } from "../policy-journey/company-after";
import { MONEY_KINDS } from "./fee-money";
import { dutyId, isDutyId } from "./id";
import { hasGuaranteeStage, NO_DAY_TO_RECEIVE, noDayLeft, openChanceOn } from "./kinds/define";
import { DUTY_LIMITS } from "./limits";
import { ASKED_NOTE, CALLBACK_NOTE, MISSED_NOTE, type DutyFound } from "./load-context";
import { nextAtOf } from "./next-at";
import { badRequest, conflict, type DutyDoor, GONE_MESSAGE, openDuty } from "./open";
import {
  saveDutyWrite,
  undoDuty,
  type DutyAction,
  type DutyActor,
  type DutyHandler,
  type DutyHandlerName,
  type DutyValues,
  type DutyWrite,
  type DutyWriteDb,
  type HandledKind,
} from "./save-mark";
import { briefOf } from "./steps";
import { hasUnseen } from "./asks-seen";
import { DUTY_OUTCOMES, SEEN_KINDS, type DutyOutcomeId, type DutyTalked } from "./today-types";
import { isBlockReason, type BlockReason, type DutyValueKey } from "./types";
import { talkedOf } from "./words";

export type { DutyActor, DutyHandler, DutyHandlerName, DutyUndoEntry, DutyValues, DutyWriteDb, HandledKind } from "./save-mark";

export type DutySaveInput = (
  | { id: string; version: number; action: "save"; values: DutyValues }
  | { id: string; version: number; action: "delay"; values: { date?: string; time?: string } }
  | { id: string; version: number; action: "missed"; values: Record<string, never> }
  | { id: string; version: number; action: "blocked"; values: { reason: BlockReason; memo?: string } }
  /** 고객이 다시 걸어 달라고 한 날. 우리가 미룬 날과 달리 고객과 정한 약속이다. */
  | { id: string; version: number; action: "callback"; values: { date: string; time?: string } }
  | { id: string; version: number; action: "undo"; values: Record<string, never> }
) & {
  /** 고른 결과의 이름. 「오늘 끝낸 일」에 보일 뿐 저장하는 것을 바꾸지 않는다. */
  label?: string;
  /** 고른 결과의 코드와, 고객에게 보냈다고 누른 카카오톡 글. 기록으로만 남는다. */
  outcome?: DutyOutcomeId;
  sent?: string;
  /** 화면이 보여 준 받을 것의 열쇠(`asks[].factKey`). 그사이 새로 생긴 것을 함께 끝내지 않게 견준다. */
  seen?: string[];
};

export interface DutySaveDeps<Tx extends DutyWriteDb & CompanyDb> extends DutyDoor {
  isDayOff: IsDayOff;
  now?: () => Date;
  /** 감사 기록이 가리키는 ERP 계정. ERP 계정이 아니면 null. */
  erpUserId(actor: DutyActor): string | null;
  /** 저장하려는 줄을 다시 읽는다. null 이면 이미 끝난 일이다. 잠근 뒤 같은 거래에서 읽어야 먼저 끝난 저장이 보인다. */
  lineOf(id: string, tx: Tx): Promise<DutyFound | null>;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** 다른 저장 함수가 맡는 종류. */
  handlers: { [K in HandledKind]: DutyHandler<Tx> };
  /** 정책이 있는 안내 · 답 · 신청 할 일의 「다시 볼 날」 — 단계 줄에 적는다. */
  followUp: DutyHandler<Tx>;
}

const MEMO_MAX = 1000;
const TEXT_MAX = 100;
const LABEL_MAX = 120;
const SENT_MAX = 4000;
const SEEN_MAX = 1000;
/** 통화에서 읽은 서류는 말한 그대로가 열쇠라 길 수 있다. */
const SEEN_KEY_MAX = 1000;
const BODY_KEYS = ["id", "version", "action", "values", "label", "outcome", "sent", "seen"];
export const NEW_ASKS_MESSAGE = "그사이 받을 것이 더 생겼습니다. 새로 나온 것을 확인한 뒤 다시 저장해 주세요.";
const VALUE_KEYS: Record<DutySaveInput["action"], readonly DutyValueKey[]> = {
  save: ["memo", "date", "time", "owner", "when", "result", "amount", "reason"],
  delay: ["date", "time"],
  missed: [],
  blocked: ["reason", "memo"],
  callback: ["date", "time"],
  undo: [],
};
const isOutcome = (value: unknown): value is DutyOutcomeId => DUTY_OUTCOMES.some((one) => one === value);
const isDismissReason = (value: string | undefined): value is (typeof DISMISS_REASONS)[number] =>
  DISMISS_REASONS.some((one) => one === value);
/** 같은 이름의 방법으로만 저장하는 결과. 이야기한 것으로 치는지와 날짜를 정한 사람이 달라, 섞이면 끊긴 고객을 잘못 센다. */
const isPaired = (name: string): boolean => name === "missed" || name === "callback";
const isAction = (value: unknown): value is DutySaveInput["action"] => typeof value === "string" && Object.hasOwn(VALUE_KEYS, value);

const bad = (message = "저장할 내용을 다시 확인해 주세요.") => badRequest(message);

const isAmount = (value: string) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isSeen = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= SEEN_MAX && v.every((key) => typeof key === "string" && key.length <= SEEN_KEY_MAX);

export function readDutySaveBody(body: unknown): DutySaveInput {
  if (!isRecord(body) || !Object.keys(body).every((key) => BODY_KEYS.includes(key))) throw bad();
  const { id, version, action, values, label = "", outcome, sent = "", seen } = body;
  if (!isDutyId(id) || typeof label !== "string" || typeof sent !== "string") throw bad();
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) throw bad();
  if (!isAction(action)) throw bad();
  if (outcome !== undefined && (!isOutcome(outcome) || action === "undo")) throw bad();
  if (outcome !== undefined && outcome !== action && (isPaired(outcome) || isPaired(action))) throw bad();
  if (sent.length > SENT_MAX) throw bad("보낸 글은 4,000자까지 남길 수 있습니다.");
  if (sent && action === "undo") throw bad();
  if (seen !== undefined && (!isSeen(seen) || action === "undo")) throw bad();
  if (!isRecord(values)) throw bad();
  const read: DutyValues = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const field = VALUE_KEYS[action].find((one) => one === key);
    if (!field || typeof value !== "string") throw bad();
    if (field === "memo" && value.length > MEMO_MAX) throw bad("메모는 1,000자까지 적을 수 있습니다.");
    if (field !== "memo" && value.length > TEXT_MAX) throw bad();
    read[field] = value;
  }
  if (read.time && !isTime(read.time)) throw bad("시각을 다시 골라 주세요.");
  if (read.time && !read.date) throw bad("시각은 날짜와 함께 골라 주세요.");
  if (read.amount !== undefined && !isAmount(read.amount) && !(action === "save" && read.result === "approved" && read.amount === "0")) {
    throw bad("금액을 다시 확인해 주세요.");
  }
  if (action === "blocked" && !isBlockReason(read.reason)) throw bad("무엇에 막혔는지 골라 주세요.");
  if (action === "save" && read.reason !== undefined) {
    if (outcome === "no") {
      if (!isDismissReason(read.reason)) throw bad("안 하는 까닭을 골라 주세요.");
    } else if (read.result !== "rejected" || !isFailureCategory(read.reason) || read.reason === "gaveup") {
      throw bad("탈락한 이유를 하나 골라 주세요.");
    }
  }
  const shown = label.replace(/\s+/g, " ").trim().slice(0, LABEL_MAX);
  return {
    id,
    version,
    action,
    values: read,
    ...(shown && { label: shown }),
    ...(outcome && { outcome }),
    ...(sent.trim() && { sent }),
    ...(seen && { seen }),
  } as DutySaveInput;
}

/** 성공보수 금액을 볼 수 없는 사람도 「오늘 끝낸 일」을 본다. */
const FEE_LABELS: Record<string, string> = { invoice: "청구서 보냄", paid: "성공보수 받음" };
const labelOf = (kind: string, { action, label, outcome }: DutySaveInput): string | undefined =>
  label && action === "save" ? (FEE_LABELS[kind === "invoice" && outcome === "paid" ? "paid" : kind] ?? label) : label;

export type SetDateWhen = "next_week" | "next_month" | "unknown";
const SET_DATE_WHENS: readonly string[] = ["next_week", "next_month", "unknown"] satisfies SetDateWhen[];

const dayOf = (year: number, monthIndex: number, day: number): string => new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);

const oneDay = (dueDate: string) => ({ dueDate, fromDate: null, precision: "day" as const });

/** 고객이 말한 때를 약속 날짜로 센다. 범위는 쉬는 날을 뺀 첫날부터 마지막 날까지다. */
export function setDateOf(
  when: SetDateWhen,
  today: string,
  isDayOff: IsDayOff,
): { dueDate: string; fromDate: string | null; precision: "day" | "range" } {
  if (when === "unknown") return oneDay(addBusinessDays(today, DUTY_LIMITS.unknownDateWorkdays, isDayOff));
  const [year, month] = today.split("-").map(Number) as [number, number];
  // 다음 월요일까지의 날수. 오늘이 월요일이면 7일 뒤다.
  const monday = addDays(today, (8 - new Date(`${today}T00:00:00Z`).getUTCDay()) % 7 || 7);
  const [first, last] = when === "next_week" ? [monday, addDays(monday, 4)] : [dayOf(year, month, 1), dayOf(year, month + 1, 0)];
  const open: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) if (!isDayOff(day)) open.push(day);
  if (open.length === 0) return oneDay(addBusinessDays(last, 1, isDayOff));
  return { dueDate: open.at(-1)!, fromDate: open[0]!, precision: "range" };
}

interface RuleContext {
  found: DutyFound;
  values: DutyValues;
  today: string;
  isDayOff: IsDayOff;
  /** 고른 결과. */
  outcome?: DutyOutcomeId;
}
type Rule = (context: RuleContext) => DutyWrite;

/** 앞으로의 날짜 — 내일부터 1년 안의 영업일. 비었으면 null. */
function aheadDate(value: string | undefined, today: string, isDayOff: IsDayOff): string | null {
  if (!value) return null;
  if (!isValidDate(value) || value <= today || value > addDays(today, GUIDE_AHEAD_DAYS) || isDayOff(value)) {
    throw bad(GUIDE_BAD_DATE_MESSAGE);
  }
  return value;
}

const memoOf = (values: DutyValues): string => (values.memo ?? "").trim();
function requiredMemo(values: DutyValues, message: string): string {
  const memo = memoOf(values);
  if (!memo) throw bad(message);
  return memo;
}
const saidMemo = (values: DutyValues): string => requiredMemo(values, "고객이 말한 것을 한 줄 적어 주세요.");

const done = (note = "") => ({ state: "done" as const, note, until: null });
const later = (until: string, note = "") => ({ state: "later" as const, note, until });
/** 다시 연락할 날과 시각. 날짜를 안 골랐으면 비운다. */
const nextAt = (date: string | null, { time }: DutyValues) => ({ nextAt: date === null ? "" : nextAtOf(date, time) });

const byHandler =
  (by: HandledKind): Rule =>
  ({ values }) => ({ handled: { by, values } });

/** 지난 일의 날짜(약정 · 수령 · 청구 · 입금 · 빠진 날짜) — 오늘이나 지난 날이 꼭 있어야 한다. */
const pastDated =
  (by: HandledKind): Rule =>
  (context) => {
    const { date } = context.values;
    if (!isValidDate(date) || date > context.today) throw bad("오늘이나 지난 날짜를 골라 주세요.");
    return byHandler(by)(context);
  };

/** 고객과 연락한 일 — 처리함을 남기고, 날짜를 적었으면 다음 연락일도 바꾼다. */
const contacted =
  (noteOf: (values: DutyValues) => string): Rule =>
  ({ values, today, isDayOff }) => {
    const said = noteOf(values);
    const date = aheadDate(values.date, today, isDayOff);
    return { mark: { ...done(said), ...nextAt(date, values) }, contact: { said, nextContact: date ?? undefined } };
  };

const gotAll = (name: string | null): string => `${name ? `「${name}」에 ` : ""}필요한 것을 모두 확인했습니다.`;

/** 받기로 한 날이 있으면 그날 다시 본다. */
const toReceive: Rule = ({ found, values, today, isDayOff, outcome }) => {
  const date = aheadDate(values.date, today, isDayOff);
  if (date && noDayLeft(found.line.applyEnd, today, isDayOff)) throw bad(NO_DAY_TO_RECEIVE);
  return {
    mark: { ...(date ? later(date) : done()), ...nextAt(date, values) },
    ...(outcome === "got_all" && { said: gotAll(found.line.policyTitle) }),
  };
};

/** 신청 전에 모자란 것을 다 받았다. 표시를 남겨 앞선 미루기 · 부재 · 막힘을 비우고 중복 저장을 막는다. */
const readyToApply: Rule = ({ found, outcome }) => {
  if (outcome !== "got_all" || found.line.asks.some((ask) => !ask.got)) throw bad("이 일은 정책 작업판에서 처리해 주세요.");
  const said = gotAll(found.line.policyTitle);
  return { mark: done(said), said };
};

/** 선정된 것을 알리기만 했으면 날짜가 없고, 약정까지 했으면 그날을 적는다. */
const selected: Rule = (context) => {
  const { line, facts } = context.found;
  if (!context.values.date) return { mark: done(), said: "선정된 것을 알렸습니다." };
  // 약정이 없는 종류에는 적을 날이 없다.
  if (facts?.outcomes?.some((one) => one.id === line.ref?.id && !hasGuaranteeStage(one))) throw bad();
  return pastDated("contract")(context);
};

/** 약속 줄에서 새로 정한 날을 고객의 다음 연락일에도 적을까. 따로 잡아 둔 앞날은 다른 전화의 것이라 지우지 않는다. */
function ownsNext({ line, company }: DutyFound, today: string): boolean {
  if (line.kind !== "promise" || line.ref?.id.startsWith("next:")) return true;
  const { stored, state } = company!.loaded.stateRow;
  const { nextContact } = stored ?? state;
  return nextContact === null || nextContact <= today || nextContact === line.dueOn;
}

/** 날짜가 있으면 그날 다시 하는 약속, 없으면 끝낸 일. */
const promised =
  (noteOf: (values: DutyValues) => string): Rule =>
  ({ found, values, today, isDayOff }) => {
    const said = noteOf(values);
    const date = aheadDate(values.date, today, isDayOff);
    const mark = { ...(date ? later(date, said) : done(said)), ...nextAt(date, values) };
    // 고객사를 모르는 약속은 적을 연락 상태가 없어 표시만 남긴다.
    if (found.company === null) return { mark };
    return { mark, contact: { said, nextContact: date !== null && ownsNext(found, today) ? date : undefined } };
  };

/** 한 번 물어 정한 날이라, 줄에 합친 약속 모두에 적는다. */
function datedPromises({ line, facts }: DutyFound, day: Omit<NonNullable<DutyWrite["promises"]>[number], "id" | "version">): NonNullable<DutyWrite["promises"]> {
  const promises = (line.promises ?? []).map(({ id }) => {
    // 줄의 판 번호는 약속의 것이 아니라 줄 전체를 보는 값이라, 약속의 것을 따로 쓴다.
    const promise = facts?.promises?.find((one) => one.id === id);
    if (!promise) throw conflict(GONE_MESSAGE);
    return { id, version: promise.version, ...day };
  });
  if (promises.length === 0) throw conflict(GONE_MESSAGE);
  return promises;
}

const dated: Rule = ({ found, values, today, isDayOff }) => {
  const { when, date, time = "" } = values;
  if (Boolean(when) === Boolean(date) || (when && !SET_DATE_WHENS.includes(when))) {
    throw bad("고객이 말한 때를 고르거나 날짜를 적어 주세요.");
  }
  return {
    promises: datedPromises(found, {
      dueTime: time,
      ...(when ? setDateOf(when as SetDateWhen, today, isDayOff) : oneDay(aheadDate(date, today, isDayOff)!)),
    }),
  };
};

/** 정책 없이 차례만 온 안내는 적을 단계 줄이 없어 처리함만 남긴다. */
const guided: Rule = (context) =>
  context.found.line.bucketKey === null ? { mark: done(memoOf(context.values)) } : byHandler("guide")(context);

/** 종류마다 저장하는 것. */
const SAVE_RULES: Record<string, Rule> = {
  owner: byHandler("owner"),
  first_contact: contacted(saidMemo),
  interview: (context) => (context.values.date ? promised(memoOf) : contacted(memoOf))(context),
  ai_feedback: () => ({ mark: done() }),
  coach_feedback: () => ({ mark: done() }),
  merge_feedback: () => ({ mark: done() }),
  basics: toReceive,
  first_guide: guided,
  answer: byHandler("answer"),
  guide: guided,
  promise: promised(saidMemo),
  set_date: dated,
  review: byHandler("review"),
  apply: readyToApply,
  contract: selected,
  received: pastDated("received"),
  // 청구할 줄에서 이미 들어왔다고 적으면 청구가 아니라 입금이다.
  invoice: (context) => pastDated(context.outcome === "paid" ? "paid" : "invoice")(context),
  paid: pastDated("paid"),
  docs: toReceive,
  fill: pastDated("fill"),
  call_note: ({ values }) => ({ mark: done(requiredMemo(values, "통화 내용을 한 줄 적어 주세요.")) }),
  next_chance: contacted(memoOf),
  check_in: contacted(memoOf),
};

/** 날짜 칸이 지난 일의 날짜인 종류 — 시각을 받지 않는다. */
const PAST_KINDS: readonly string[] = ["contract", "received", "invoice", "paid", "fill"];
/** 정책이 붙어 있을 때 한 통화 저장 안에서 정책 결정까지 함께 적는 종류. */
const POLICY_DECIDE_KINDS: readonly string[] = ["promise", "check_in", "next_chance"];
const POLICY_DECIDE_OUTCOMES: ReadonlySet<string> = new Set(["go", "think", "no"]);

function resolvePolicyKey({ found, today, isDayOff }: Pick<RuleContext, "found" | "today" | "isDayOff">): string | null {
  if (found.line.bucketKey) return found.line.bucketKey;
  if (found.line.brief?.policy?.bucketKey) return found.line.brief.policy.bucketKey;
  if (found.facts) return briefOf(found.line, found.facts, { today, isDayOff }).policy?.bucketKey ?? null;
  return null;
}

/** 약속·안부 통화에서 붙은 정책의 결정을 고르면 같은 거래에서 단계 저장과 할 일 표시를 함께 쓴다. */
function withPolicyDecision(context: RuleContext, write: DutyWrite, delayDate?: string): DutyWrite {
  const { found, values, outcome } = context;
  if (!POLICY_DECIDE_KINDS.includes(found.line.kind) || !outcome || !POLICY_DECIDE_OUTCOMES.has(outcome) || found.company === null) {
    return write;
  }
  // 단계 줄을 못 읽은 상태에서는 대상 정책 결정이 조용히 빠지지 않게 충돌로 막는다.
  if (found.facts && found.facts.journeys === null) throw conflict(GONE_MESSAGE);
  const bucketKey = resolvePolicyKey(context);
  if (!bucketKey) return write;
  if (outcome === "no" && !isDismissReason(values.reason)) {
    throw bad("안 하는 까닭을 골라 주세요.");
  }
  const decision = outcome === "go" ? "go" : outcome === "think" ? "hold" : "exclude";
  const date = decision === "hold" ? (delayDate ?? values.date) : undefined;
  const { contact, ...rest } = write;
  // 단계 저장이 같은 거래에서 고객사 상태 줄(policyGuideCompany)을 갱신하므로 contact 대신 said 만 남긴다.
  return {
    ...rest,
    ...(contact && { said: contact.said }),
    handled: {
      by: "answer",
      values: {
        result: decision,
        ...(date ? { date, ...(values.time && { time: values.time }) } : {}),
        ...(decision === "exclude" && values.reason ? { reason: values.reason } : {}),
      },
    },
  };
}

function planSave(context: RuleContext): DutyWrite {
  const { kind, fields } = context.found.line;
  const rule = SAVE_RULES[kind];
  if (!rule) throw bad("이 일은 정책 작업판에서 처리해 주세요.");
  // 날짜 정하기는 고른 말 대신 날짜를 직접 적을 수 있다.
  const dates = kind === "set_date" || fields.includes("date");
  const allowed: readonly string[] = [
    ...fields,
    ...(dates ? ["date"] : []),
    ...(dates && !PAST_KINDS.includes(kind) ? ["time"] : []),
    ...(MONEY_KINDS.includes(kind) ? ["amount"] : []),
    ...(kind === "review" ? ["amount", "reason", "memo"] : []),
    ...(POLICY_DECIDE_KINDS.includes(kind) && context.outcome === "no" ? ["reason"] : []),
  ];
  if (!Object.keys(context.values).every((key) => allowed.includes(key))) throw bad();
  return withPolicyDecision(context, rule(context));
}

/** 정책이 있으면 「다시 볼 날」을 단계 줄에 적는 종류. */
const STAGE_KINDS: readonly string[] = ["first_guide", "apply", "answer", "guide"];

/** 「다시 볼 날」을 단계 줄에 적는 할 일인가. 마감이 지난 신청 줄의 날짜는 단계 줄로 바뀌지 않는다. */
const onStage = ({ kind, bucketKey, applyEnd }: DutyFound["line"], today: string): boolean =>
  STAGE_KINDS.includes(kind) && bucketKey !== null && !(kind === "apply" && applyEnd !== null && applyEnd < today);

/** 다시 볼 날로 고른 날과, 마감 안에서 고를 수 있는 마지막 날. 이미 지난 마감은 막지 않는다. */
function pickedDay({ found, values, today, isDayOff }: RuleContext): { picked: string | null; last: string | null } {
  const { applyEnd } = found.line;
  const last = openChanceOn(applyEnd, today, isDayOff);
  if (noDayLeft(applyEnd, today, isDayOff)) throw bad("접수 마감까지 남은 근무일이 없어 미룰 수 없습니다.");
  const picked = aheadDate(values.date, today, isDayOff);
  if (last !== null && picked !== null && picked > last) throw bad("접수 마감 전 날짜로 골라 주세요.");
  return { picked, last };
}

/** 날짜만 뒤로 간다 — 그동안 안 받은 횟수와 막힌 까닭은 그대로다. */
function planDelay(context: RuleContext): DutyWrite {
  const { found, values, today, isDayOff, outcome } = context;
  const { missedCount = 0, blocked } = found.line;
  const { picked, last } = pickedDay(context);
  const fallback = addBusinessDays(today, DUTY_LIMITS.setDateWorkdays, isDayOff);
  const until = picked ?? (last !== null && fallback > last ? last : fallback);
  if (onStage(found.line, today)) {
    return { handled: { by: "followUp", values: { date: until, time: values.time, ...(outcome === "asked_again" && { memo: ASKED_NOTE }) } } };
  }
  const note = found.mark?.note === MISSED_NOTE ? "" : found.mark?.note;
  if (outcome === "asked_again" && found.line.kind === "interview") {
    // 인터뷰에서 못 들은 답을 부탁한 것은 고객과 통화한 저장이다.
    const mark = { ...later(until, note), ...nextAt(until, values) };
    return found.company === null ? { mark } : { mark, contact: { said: "" } };
  }
  if (outcome === "unpaid") {
    // 아직 안 들어왔다고 확인한 저장이라 앞선 부재 · 막힘을 끝낸다.
    return { mark: { ...later(until, note), ...nextAt(until, values), missed: 0, blocked: "" } };
  }
  const base: DutyWrite = { mark: { ...later(until, note), ...nextAt(until, values), missed: missedCount, blocked: blocked?.reason ?? "" } };
  if (outcome === "think") {
    // 생각해 보겠다고 한 통화이므로 미룬 표시의 부재 · 막힘을 지우고 같은 거래에서 정책 보류도 함께 적는다.
    return withPolicyDecision(context, { mark: { ...later(until, note), ...nextAt(until, values) }, said: "생각해 보겠다고 함" }, until);
  }
  return base;
}

/** 고객에게 전화할 일이 있는 종류. 빠진 것은 관리자 일과 적는 일이다. */
const CALL_KINDS: readonly string[] = [
  "first_contact",
  "interview",
  "promise",
  "set_date",
  "check_in",
  "answer",
  "first_guide",
  "guide",
  "next_chance",
  "docs",
  "basics",
  "proof",
  "contract",
  "received",
  "invoice",
  "paid",
  "apply",
];

/** 이번까지 안 받은 날 수. 같은 날 다시 눌러도 한 번이다. */
function missedNow({ line, mark }: DutyFound, today: string): number {
  const before = line.missedCount ?? 0;
  return mark?.note === MISSED_NOTE && kstDateKey(mark.updatedAt) === today ? Math.max(before, 1) : before + 1;
}

/** 「전화를 안 받음」 — 일은 끝나지 않고 다음 근무일에 다시 나온다. */
function planMissed({ found, today, isDayOff }: RuleContext): DutyWrite {
  if (!CALL_KINDS.includes(found.line.kind)) throw bad();
  const next = addBusinessDays(today, 1, isDayOff);
  if (onStage(found.line, today)) return { handled: { by: "followUp", values: { date: next } } };
  return { mark: { ...later(next, MISSED_NOTE), missed: missedNow(found, today) } };
}

/** 「막혔어요」 — 일은 끝나지 않고 까닭을 단 채 다음 근무일에 다시 나온다. */
function planBlocked({ found, values, today, isDayOff }: RuleContext): DutyWrite {
  if (!CALL_KINDS.includes(found.line.kind)) throw bad();
  const next = addBusinessDays(today, 1, isDayOff);
  const { reason } = values;
  const memo = memoOf(values);
  if (onStage(found.line, today)) return { handled: { by: "followUp", values: { date: next, reason, memo } } };
  return { mark: { ...later(next, memo), missed: found.line.missedCount ?? 0, blocked: reason } };
}

/** 고객사 전체에 거는 전화. 통화가 연결되면 줄이 사라져, 다시 걸 날을 고객의 다음 연락일에도 적는다. */
const COMPANY_CALLS: readonly string[] = ["first_contact", "interview", "check_in", "promise"];

/** 「다시 걸어 달라고 함」 — 고객과 이야기해 정한 날이라, 안 받은 횟수와 막힘은 끝난다. */
function planCallback(context: RuleContext): DutyWrite {
  const { found, values, today } = context;
  const { kind } = found.line;
  if (!CALL_KINDS.includes(kind)) throw bad();
  const { picked: date } = pickedDay(context);
  if (date === null) throw bad("다시 걸 날짜를 골라 주세요.");
  const said = CALLBACK_NOTE;
  if (onStage(found.line, today)) return { handled: { by: "followUp", values: { date, time: values.time, memo: said } }, said };
  // 날짜가 없던 약속은 그날이 곧 약속한 날이다.
  const write = kind === "set_date" ? { promises: datedPromises(found, { dueTime: values.time ?? "", ...oneDay(date) }) } : { mark: { ...later(date, said), ...nextAt(date, values) } };
  if (found.company === null) return write;
  return { ...write, contact: { said, nextContact: COMPANY_CALLS.includes(kind) && ownsNext(found, today) ? date : undefined } };
}

const PLANS: Record<DutyAction, Rule> = { save: planSave, delay: planDelay, missed: planMissed, blocked: planBlocked, callback: planCallback };

/** 「지금까지 나눈 이야기」에 더할 한 줄. 결과를 고르지 않은 미루기와 막힘은 이야기한 것이 아니다. */
function talkOf({ found, values, today, isDayOff, outcome }: RuleContext, action: DutyAction): DutyTalked | undefined {
  const picked = outcome ?? (action === "callback" || action === "missed" ? action : undefined);
  if (action !== "save" && !picked) return undefined;
  const { line, facts } = found;
  const brief = line.brief ?? (facts ? briefOf(line, facts, { today, isDayOff }) : undefined);
  return talkedOf({ ...line, brief }, { outcome: picked, date: values.date, time: values.time }) ?? undefined;
}

/** 신청 줄에서 모자란 것을 다 받으면 「서류 받기」를 끝낸 것으로 적는다. 신청하기는 이어지는 일로 남는다. */
function receivedOf(found: DutyFound): DutyFound {
  const { customerKey, bucketKey, attempt } = found.line;
  const kind = "docs";
  return { ...found, line: { ...found.line, kind, id: dutyId({ customerKey, kind, target: bucketKey!, attempt }) } };
}

export async function saveDuty<Tx extends DutyWriteDb & CompanyDb>(
  input: DutySaveInput,
  actor: DutyActor,
  deps: DutySaveDeps<Tx>,
): Promise<{ text?: string }> {
  const request = readDutySaveBody(input);
  const { company, check } = await openDuty(request.id, actor, deps);

  const now = deps.now?.() ?? new Date();
  const context = {
    request,
    actor,
    userId: deps.erpUserId(actor),
    now,
    handlerOf: (by: DutyHandlerName): DutyHandler<Tx> => (by === "followUp" ? deps.followUp : deps.handlers[by]),
  };
  const lock = async (tx: Tx): Promise<void> => {
    if (company) await lockCompany(tx, { customer: company, actor: { via: "guide", name: actor.name, erpUserId: context.userId }, now });
  };
  if (request.action === "undo") {
    // 되돌릴 때는 줄이 이미 사라졌을 수 있어 감사 기록으로 찾는다.
    await deps.transaction(async (tx) => {
      await lock(tx);
      await undoDuty(tx, { ...context, isAdmin: deps.isAdmin(actor) });
    });
    return {};
  }

  const { id, version, action, values, outcome, sent, seen } = request;
  await deps.transaction(async (tx) => {
    await lock(tx);
    const read = check(await deps.lineOf(id, tx));
    if (read.line.version !== version) throw conflict(GUIDE_CONFLICT_MESSAGE);
    if (seen && SEEN_KINDS.includes(read.line.kind) && hasUnseen(read.line.asks, seen)) throw conflict(NEW_ASKS_MESSAGE);
    const today = kstDateKey(now);
    const plan = { found: read, values, today, isDayOff: deps.isDayOff, outcome };
    const write = PLANS[action](plan);
    let found = action === "save" && read.line.kind === "apply" ? receivedOf(read) : read;
    // 정책 번호가 없는 통화 줄에서 붙은 정책의 결정을 함께 저장할 때 핸들러가 정책 열쇠를 읽을 수 있게 brief 를 채운다.
    if (write.handled?.by === "answer" && found.line.bucketKey === null && !found.line.brief?.policy?.bucketKey && found.facts) {
      found = { ...found, line: { ...found.line, brief: briefOf(found.line, found.facts, { today, isDayOff: deps.isDayOff }) } };
    }
    await saveDutyWrite(tx, {
      ...context,
      request: { ...request, id: found.line.id },
      action,
      found,
      write,
      label: labelOf(found.line.kind, request),
      outcome,
      sent,
      talked: talkOf(plan, action),
    });
  });
  return {};
}
