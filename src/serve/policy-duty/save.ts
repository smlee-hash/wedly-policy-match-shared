/**
 * 할 일 저장(NO.1092) — 화면 · 에이전트 · 다른 앱이 모두 이 함수로 저장한다. 그래서 화면이 이미 막았을 것이라고 믿지 않는다.
 * 권한을 본 뒤 거래 하나에서 고객사 줄을 잠그고, 할 일 다시 읽기 → 판 번호 → 값 순서로 확인해 쓴다(`save-mark.ts`).
 * 종류를 더하면 `SAVE_RULES` 에 한 줄을 더한다. 줄이 없는 종류는 정책 작업판에서 처리한다.
 */
import { isValidDate } from "../../customer-outcome/judgment";
import { addBusinessDays, addDays, type IsDayOff } from "../policy-deadline/business-days";
import { GUIDE_AHEAD_DAYS } from "../policy-deadline/daily-plan";
import { GUIDE_BAD_DATE_MESSAGE, GUIDE_CONFLICT_MESSAGE } from "../policy-deadline/guide-save";
import { isTime, kstDateKey } from "../policy-deadline/kst";
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressCompany } from "../policy-deadline/progress";
import { lockCompany, type CompanyDb } from "../policy-journey/company-after";
import { MONEY_KINDS } from "./fee-money";
import { customerKeyOfDuty } from "./id";
import { NO_DAY_TO_RECEIVE, noDayLeft, openChanceOn } from "./kinds/define";
import { DUTY_LIMITS } from "./limits";
import { MISSED_NOTE, type DutyFound } from "./load-context";
import { nextAtOf } from "./next-at";
import {
  ADMIN_ONLY_MESSAGE,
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
import { isBlockReason, type BlockReason, type DutyValueKey } from "./types";

export type { DutyActor, DutyHandler, DutyHandlerName, DutyUndoEntry, DutyValues, DutyWriteDb, HandledKind } from "./save-mark";

export type DutySaveInput =
  | { id: string; version: number; action: "save"; values: DutyValues }
  | { id: string; version: number; action: "delay"; values: { date?: string; time?: string } }
  | { id: string; version: number; action: "missed"; values: Record<string, never> }
  | { id: string; version: number; action: "blocked"; values: { reason: BlockReason; memo?: string } }
  | { id: string; version: number; action: "undo"; values: Record<string, never> };

export interface DutySaveDeps<Tx extends DutyWriteDb & CompanyDb> {
  isDayOff: IsDayOff;
  now?: () => Date;
  readCompany(customerKey: string): Promise<ProgressCompany | null>;
  /** 관리자도 true 를 돌려주는 앱의 함수. */
  isAssigned(actor: DutyActor, company: ProgressCompany | null): boolean | Promise<boolean>;
  isAdmin(actor: DutyActor): boolean;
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
const ID_MAX = 1000;
/** 고객 · 종류 · 대상 · 몇 번째(`dutyId`). 주인 모르는 통화는 고객 마디가 비어 있다. */
const ID_SHAPE = /^[^|]*\|[a-z_]+\|[^|]*\|[1-9]\d*$/;
const BODY_KEYS = ["id", "version", "action", "values"];
const VALUE_KEYS: Record<DutySaveInput["action"], readonly DutyValueKey[]> = {
  save: ["memo", "date", "time", "owner", "when", "result", "amount"],
  delay: ["date", "time"],
  missed: [],
  blocked: ["reason", "memo"],
  undo: [],
};
const isAction = (value: unknown): value is DutySaveInput["action"] => typeof value === "string" && Object.hasOwn(VALUE_KEYS, value);

const bad = (message = "저장할 내용을 다시 확인해 주세요.") => new DeadlineProgressError(400, "BAD_REQUEST", message);
const forbidden = (message: string) => new DeadlineProgressError(403, "FORBIDDEN", message);
const conflict = (message: string) => new DeadlineProgressError(409, "CONFLICT", message);
const GONE_MESSAGE = "이미 끝난 할 일입니다. 목록을 새로 불러와 주세요.";

const isAmount = (value: string) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function readDutySaveBody(body: unknown): DutySaveInput {
  if (!isRecord(body) || !Object.keys(body).every((key) => BODY_KEYS.includes(key))) throw bad();
  const { id, version, action, values } = body;
  if (typeof id !== "string" || id.length > ID_MAX || !ID_SHAPE.test(id)) throw bad();
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) throw bad();
  if (!isAction(action)) throw bad();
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
  if (read.amount !== undefined && !isAmount(read.amount)) throw bad("금액을 다시 확인해 주세요.");
  if (action === "blocked" && !isBlockReason(read.reason)) throw bad("무엇에 막혔는지 골라 주세요.");
  return { id, version, action, values: read } as DutySaveInput;
}

export type SetDateWhen = "next_week" | "next_month" | "unknown";
const SET_DATE_WHENS: readonly string[] = ["next_week", "next_month", "unknown"] satisfies SetDateWhen[];

const dayOf = (year: number, monthIndex: number, day: number): string => new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);

/** 고객이 말한 때를 약속 날짜로 센다. 범위는 쉬는 날을 뺀 첫날부터 마지막 날까지다. */
export function setDateOf(
  when: SetDateWhen,
  today: string,
  isDayOff: IsDayOff,
): { dueDate: string; fromDate: string | null; precision: "day" | "range" } {
  const oneDay = (dueDate: string) => ({ dueDate, fromDate: null, precision: "day" as const });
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

/** 받기로 한 날이 있으면 그날 다시 본다. */
const toReceive: Rule = ({ found, values, today, isDayOff }) => {
  const date = aheadDate(values.date, today, isDayOff);
  if (date && noDayLeft(found.line.applyEnd, today, isDayOff)) throw bad(NO_DAY_TO_RECEIVE);
  return { mark: { ...(date ? later(date) : done()), ...nextAt(date, values) } };
};

const promised: Rule = ({ found, values, today, isDayOff }) => {
  const said = saidMemo(values);
  const date = aheadDate(values.date, today, isDayOff);
  const mark = { ...(date ? later(date, said) : done(said)), ...nextAt(date, values) };
  // 고객사를 모르는 약속은 적을 연락 상태가 없어 표시만 남긴다.
  if (found.company === null) return { mark };
  // 다음 연락일에서 온 줄은 약속 표가 아니라 연락 상태의 날짜를 바꾼다.
  return { mark, contact: { said, nextContact: date && found.line.ref?.id.startsWith("next:") ? date : undefined } };
};

const dated: Rule = ({ found, values, today, isDayOff }) => {
  const { when, date, time = "" } = values;
  if (Boolean(when) === Boolean(date) || (when && !SET_DATE_WHENS.includes(when))) {
    throw bad("고객이 말한 때를 고르거나 날짜를 적어 주세요.");
  }
  const picked = when
    ? setDateOf(when as SetDateWhen, today, isDayOff)
    : { dueDate: aheadDate(date, today, isDayOff)!, fromDate: null, precision: "day" as const };
  // 줄의 판 번호는 약속의 것이 아니라 줄 전체를 보는 값이라, 약속의 것을 따로 쓴다.
  const promise = found.facts?.promises?.find((one) => one.id === found.line.ref?.id);
  if (!promise) throw conflict(GONE_MESSAGE);
  return { promise: { id: promise.id, version: promise.version, dueTime: time, ...picked } };
};

/** 정책 없이 차례만 온 안내는 적을 단계 줄이 없어 처리함만 남긴다. */
const guided: Rule = (context) =>
  context.found.line.bucketKey === null ? { mark: done(memoOf(context.values)) } : byHandler("guide")(context);

/** 종류마다 저장하는 것. */
const SAVE_RULES: Record<string, Rule> = {
  owner: byHandler("owner"),
  first_contact: contacted(saidMemo),
  basics: toReceive,
  first_guide: guided,
  answer: byHandler("answer"),
  guide: guided,
  promise: promised,
  set_date: dated,
  review: byHandler("review"),
  contract: pastDated("contract"),
  received: pastDated("received"),
  invoice: pastDated("invoice"),
  paid: pastDated("paid"),
  docs: toReceive,
  fill: pastDated("fill"),
  call_note: ({ values }) => ({ mark: done(requiredMemo(values, "통화 내용을 한 줄 적어 주세요.")) }),
  next_chance: contacted(memoOf),
  check_in: contacted(memoOf),
};

/** 날짜 칸이 지난 일의 날짜인 종류 — 시각을 받지 않는다. */
const PAST_KINDS: readonly string[] = ["contract", "received", "invoice", "paid", "fill"];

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
  ];
  if (!Object.keys(context.values).every((key) => allowed.includes(key))) throw bad();
  return rule(context);
}

/** 정책이 있으면 「다시 볼 날」을 단계 줄에 적는 종류. */
const STAGE_KINDS: readonly string[] = ["first_guide", "apply", "answer", "guide"];

/** 「다시 볼 날」을 단계 줄에 적는 할 일인가. 마감이 지난 신청 줄의 날짜는 단계 줄로 바뀌지 않는다. */
const onStage = ({ kind, bucketKey, applyEnd }: DutyFound["line"], today: string): boolean =>
  STAGE_KINDS.includes(kind) && bucketKey !== null && !(kind === "apply" && applyEnd !== null && applyEnd < today);

/** 날짜만 뒤로 간다 — 그동안 안 받은 횟수와 막힌 까닭은 그대로다. */
function planDelay({ found, values, today, isDayOff }: RuleContext): DutyWrite {
  const { applyEnd, missedCount = 0, blocked } = found.line;
  // 이미 지난 마감은 미루기를 막지 않는다.
  const last = openChanceOn(applyEnd, today, isDayOff);
  if (noDayLeft(applyEnd, today, isDayOff)) throw bad("접수 마감까지 남은 근무일이 없어 미룰 수 없습니다.");
  const picked = aheadDate(values.date, today, isDayOff);
  if (last !== null && picked !== null && picked > last) throw bad("접수 마감 전 날짜로 골라 주세요.");
  const fallback = addBusinessDays(today, DUTY_LIMITS.setDateWorkdays, isDayOff);
  const until = picked ?? (last !== null && fallback > last ? last : fallback);
  if (onStage(found.line, today)) return { handled: { by: "followUp", values: { date: until, time: values.time } } };
  const note = found.mark?.note === MISSED_NOTE ? "" : found.mark?.note;
  return { mark: { ...later(until, note), ...nextAt(until, values), missed: missedCount, blocked: blocked?.reason ?? "" } };
}

/** 고객에게 전화할 일이 있는 종류. 빠진 것은 관리자 일과 적는 일이다. */
const CALL_KINDS: readonly string[] = [
  "first_contact",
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
];
const BLOCK_KINDS: readonly string[] = [...CALL_KINDS, "apply"];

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
  if (!BLOCK_KINDS.includes(found.line.kind)) throw bad();
  const next = addBusinessDays(today, 1, isDayOff);
  const { reason } = values;
  const memo = memoOf(values);
  if (onStage(found.line, today)) return { handled: { by: "followUp", values: { date: next, reason, memo } } };
  return { mark: { ...later(next, memo), missed: found.line.missedCount ?? 0, blocked: reason } };
}

const PLANS: Record<DutyAction, Rule> = { save: planSave, delay: planDelay, missed: planMissed, blocked: planBlocked };

export async function saveDuty<Tx extends DutyWriteDb & CompanyDb>(
  input: DutySaveInput,
  actor: DutyActor,
  deps: DutySaveDeps<Tx>,
): Promise<{ text?: string }> {
  const request = readDutySaveBody(input);
  const customerKey = customerKeyOfDuty(request.id);
  const company = customerKey === "" ? null : await deps.readCompany(customerKey);
  // 할 일이 있는지 알려지기 전에 권한부터 본다. 주인 모르는 통화는 관리자만.
  const allowed = deps.isAdmin(actor) || (customerKey !== "" && (await deps.isAssigned(actor, company)));
  if (!allowed) throw forbidden(NOT_ASSIGNED_MESSAGE);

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

  const { id, version, action, values } = request;
  await deps.transaction(async (tx) => {
    await lock(tx);
    const found = await deps.lineOf(id, tx);
    if (!found || found.line.id !== id || found.line.customerKey !== customerKey) throw conflict(GONE_MESSAGE);
    if (found.line.ownerRole === "admin" && !deps.isAdmin(actor)) throw forbidden(ADMIN_ONLY_MESSAGE);
    if (found.line.version !== version) throw conflict(GUIDE_CONFLICT_MESSAGE);
    const write = PLANS[action]({ found, values, today: kstDateKey(now), isDayOff: deps.isDayOff });
    await saveDutyWrite(tx, { ...context, action, found, write });
  });
  return {};
}
