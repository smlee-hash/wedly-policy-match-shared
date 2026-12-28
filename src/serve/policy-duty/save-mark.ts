/**
 * 할 일 저장의 DB 쓰기(NO.1092) — 표시 · 다음 연락일 · 약속 · 감사 기록과 그 되돌리기.
 * 모두 거래 하나(`tx`) 안에서 부른다. 겹친 저장은 판 번호 조건부 쓰기로 막고, 던지면 거래가 통째로 되돌아간다.
 * DB 는 `guide-db.ts` 처럼 쓰는 표와 칸만 구조형으로 안다.
 */
import type { GuideState } from "../policy-deadline/guide-day";
import { writeGuideState, type GuideWriteDb } from "../policy-deadline/guide-db";
import { GUIDE_CONFLICT_MESSAGE } from "../policy-deadline/guide-save";
import { kstDateKey } from "../policy-deadline/kst";
import { journeyOwnerName } from "../policy-deadline/owner-name";
import { DeadlineProgressError, type ProgressActor } from "../policy-deadline/progress";
import type { DutyFound } from "./load-context";
import type { DutyOutcomeId, DutyTalked } from "./today-types";
import type { DutyValueKey } from "./types";

export type DutyValues = Partial<Record<DutyValueKey, string>>;
/** 되돌리기를 뺀 저장. */
export type DutyAction = "save" | "delay" | "missed" | "blocked" | "callback";
/** 에이전트가 대신 저장하면 그 이름을 함께 남긴다. */
export type DutyActor = ProgressActor & { agent?: string };
/** 다른 저장 함수가 맡는 종류. */
export type HandledKind = "guide" | "answer" | "review" | "contract" | "received" | "invoice" | "paid" | "fill" | "owner";
/** `followUp` 은 정책 단계 할 일의 「다시 볼 날」이다. */
export type DutyHandlerName = HandledKind | "followUp";

export interface DutyUndoEntry {
  /** 감사 기록 번호. */
  id: string;
  dutyId: string;
  customerKey: string;
  kind: string;
  action: "save" | "delay";
  version: number;
}

export interface DutyHandler<Tx> {
  /** 돌려주는 값은 되돌릴 때 쓸 앞 값이다. JSON 으로 저장된다. */
  save(tx: Tx, ctx: { action: DutyAction; found: DutyFound; values: DutyValues; actor: DutyActor; now: Date }): Promise<unknown>;
  /** 없으면 여기서 되돌릴 수 없다(정책 단계는 기록 되돌리기가 맡는다). */
  undo?(tx: Tx, ctx: { found: null; entry: DutyUndoEntry; before: unknown; actor: DutyActor; now: Date }): Promise<void>;
}

/** 표시에 없을 수 있는 칸의 빈 값. 새로 저장하면 앞 저장의 값이 남지 않는다. */
const BLANK_EXTRAS = { nextAt: "", missed: 0, blocked: "" };
type MarkExtras = typeof BLANK_EXTRAS;

/** 저장 한 번이 쓰는 것. `save.ts` 의 종류별 규칙이 만든다. */
export interface DutyWrite {
  mark?: { state: "done" | "later"; note: string; until: string | null } & Partial<MarkExtras>;
  /** 고객과 연락한 저장 — 마지막 연락이 오늘이 된다. */
  contact?: { said: string; nextContact?: string };
  /** 고객과 이야기했지만 `contact` 를 쓸 수 없는 저장 — 단계 저장이 같은 거래에서 고객 상태 줄을 고쳐 판 번호가 어긋난다. */
  said?: string;
  /** 날짜를 적을 약속. 하나라도 그사이 바뀌었으면 모두 적지 않는다. */
  promises?: { id: string; version: number; dueDate: string; dueTime: string; fromDate: string | null; precision: "day" | "range" }[];
  handled?: { by: DutyHandlerName; values: DutyValues };
}

type MarkKey = { customerKey: string; itemKey: string };
type MarkRow = MarkExtras & {
  state: string;
  note: string;
  until: string | null;
  byUserId: string;
  byName: string;
  byAgent: string;
  updatedAt: Date;
};
type PromiseRow = {
  dueDate: string | null;
  dueTime: string;
  fromDate: string | null;
  precision: string;
  how: string;
  state: string;
  stateWhy: string;
  missedAlertedOn: string | null;
  editedBy: string;
  editedAt: Date | null;
};

type PromiseBefore = { id: string; row: Omit<PromiseRow, "editedAt"> & { editedAt: string | null } };
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
/** 되돌릴 앞 값. 감사 기록(JSON)에 담는 모양이라 시각은 글자다. */
type Before = {
  /** 칸 셋이 생기기 전의 기록에는 그 셋이 없다. */
  mark?: MarkKey & { row: (Omit<MarkRow, "updatedAt" | keyof MarkExtras> & Partial<MarkExtras> & { updatedAt: string }) | null };
  guide?: { customerKey: string; ownerName: string; state: { [K in keyof GuideState]: GuideState[K] } };
  promises?: PromiseBefore[];
  /** 약속마다 한 줄이던 때의 기록. 그날 저장한 것을 되돌릴 때만 읽는다. */
  promise?: PromiseBefore;
  handled?: { by: DutyHandlerName; value: Json };
};
/** 쓴 뒤의 판 번호 — 그대로일 때만 되돌린다. */
type After = { mark?: number; guide?: number; promises?: number[]; promise?: number };
/** 감사 기록의 `metadata`. 이 파일만 적는다. */
export type DutyAudit = {
  by: string;
  byName: string;
  agent?: string;
  customerKey: string;
  /** 전화번호 열쇠일 때 누구의 연락인지 가르는 상호. */
  ownerName: string;
  kind: string;
  version: number;
  /** 고객과 연락한 저장에만 있다 — 「지난 통화」에 보이는 말. */
  said?: string;
  /** 고른 결과의 이름 — 「오늘 끝낸 일」에 보이는 말. */
  label?: string;
  /** 고른 결과의 코드와 고객에게 보낸 카카오톡 글 — 「나눈 이야기」에 쓴다. */
  outcome?: DutyOutcomeId;
  sent?: string;
  /** 「지금까지 나눈 이야기」에 더한 한 줄과 바뀐 약속. */
  talked?: { [K in keyof DutyTalked]: DutyTalked[K] };
  /** 관리자 일이었으면 되돌리기도 관리자만 한다. */
  admin?: boolean;
  before?: Before;
  after?: After;
  undoes?: string;
};

/** 그때 적힌 그 표시. 지웠다 다시 만든 표시는 판 번호가 같을 수 있어, 고치고 지우는 문장마다 저장한 시각까지 건다. */
export type MarkWhere = MarkKey & { version: number; updatedAt: Date };

export interface DutyWriteDb extends GuideWriteDb {
  consultingFollowupMark: {
    findMany(args: { where: MarkWhere; select: Record<keyof MarkRow, true> }): PromiseLike<MarkRow[]>;
    createMany(args: { data: Array<MarkKey & MarkRow & { version: number }>; skipDuplicates: true }): PromiseLike<{ count: number }>;
    updateMany(args: { where: MarkWhere; data: MarkRow & { version: { increment: number } } }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: MarkWhere }): PromiseLike<{ count: number }>;
  };
  consultingPromise: {
    findMany(args: { where: { id: string; version: number }; select: Record<keyof PromiseRow, true> }): PromiseLike<PromiseRow[]>;
    updateMany(args: { where: { id: string; version: number }; data: PromiseRow & { version: { increment: number } } }): PromiseLike<{ count: number }>;
  };
  auditLog: {
    createMany(args: {
      data: Array<{ userId: string | null; action: string; entity: string; entityId: string; metadata: DutyAudit; createdAt: Date }>;
    }): PromiseLike<unknown>;
    findMany(args: {
      where: { entity: string; entityId: string; action: { in: string[] }; createdAt: { gte: Date } };
      orderBy: { createdAt: "desc" };
      select: { id: true; action: true; metadata: true; createdAt: true };
    }): PromiseLike<Array<{ id: string; action: string; metadata: unknown; createdAt: Date }>>;
  };
}

export interface DutyWriteContext<Tx> {
  request: { id: string; version: number };
  actor: DutyActor;
  /** ERP 계정이 아니면 null. */
  userId: string | null;
  now: Date;
  handlerOf: (by: DutyHandlerName) => DutyHandler<Tx>;
}

export const ADMIN_ONLY_MESSAGE = "관리자만 처리할 수 있습니다.";

export const DUTY_ENTITY = "ConsultingDuty";
export const DUTY_ACTION = {
  save: "consulting-duty-save",
  delay: "consulting-duty-delay",
  missed: "consulting-duty-missed",
  blocked: "consulting-duty-blocked",
  callback: "consulting-duty-callback",
  undo: "consulting-duty-undo",
} as const;
const MARK_SELECT = {
  state: true,
  note: true,
  until: true,
  nextAt: true,
  missed: true,
  blocked: true,
  byUserId: true,
  byName: true,
  byAgent: true,
  updatedAt: true,
} as const;
const PROMISE_SELECT = {
  dueDate: true,
  dueTime: true,
  fromDate: true,
  precision: true,
  how: true,
  state: true,
  stateWhy: true,
  missedAlertedOn: true,
  editedBy: true,
  editedAt: true,
} as const;

const conflict = (message = GUIDE_CONFLICT_MESSAGE) => new DeadlineProgressError(409, "CONFLICT", message);

async function writeMark(tx: DutyWriteDb, found: DutyFound, mark: NonNullable<DutyWrite["mark"]>, actor: DutyActor, now: Date) {
  // 표시가 옛 열쇠에 있으면 그 줄을 고친다.
  const key = { customerKey: found.mark?.customerKey ?? found.line.customerKey, itemKey: found.line.markKey };
  const data = { ...BLANK_EXTRAS, ...mark, byUserId: actor.id, byName: actor.name, byAgent: actor.agent ?? "", updatedAt: now };
  if (!found.mark) {
    const { count } = await tx.consultingFollowupMark.createMany({ data: [{ ...key, ...data, version: 1 }], skipDuplicates: true });
    if (count !== 1) throw conflict();
    return { before: { ...key, row: null }, after: 1 };
  }
  const where: MarkWhere = { ...key, version: found.mark.version, updatedAt: found.mark.updatedAt };
  const [row] = await tx.consultingFollowupMark.findMany({ where, select: MARK_SELECT });
  if (!row) throw conflict();
  const { count } = await tx.consultingFollowupMark.updateMany({ where, data: { ...data, version: { increment: 1 } } });
  if (count !== 1) throw conflict();
  return { before: { ...key, row: { ...row, updatedAt: row.updatedAt.toISOString() } }, after: where.version + 1 };
}

/** 아침 목록이 그 연락을 알도록 마지막 연락과 안 받은 횟수를 적는다. 날짜를 안 정했으면 앞날의 다음 연락일만 남긴다. */
async function writeContact(tx: DutyWriteDb, found: DutyFound, nextContact: string | undefined, actor: DutyActor, now: Date) {
  const { row, loaded } = found.company!;
  const { customerKey, version, staleKeys } = loaded.stateRow;
  // 통화에서 읽은 약속은 읽을 때 합쳐진 것이라 저장된 값으로 되살리지 않는다.
  const state = loaded.stateRow.stored ?? loaded.stateRow.state;
  const today = kstDateKey(now);
  // 때가 된 날짜를 남기면 방금 끝낸 연락이 또 할 일로 나온다.
  const ahead = state.nextContact !== null && state.nextContact > today ? state.nextContact : null;
  const next = { ...state, nextContact: nextContact ?? ahead, lastContact: today, missed: 0 };
  const ownerName = journeyOwnerName(customerKey, row.companyName);
  await writeGuideState(tx, { customerKey, ownerName, staleKeys, version, state: next, updatedBy: actor.name });
  return { before: { customerKey, ownerName, state: { ...state } }, after: version + 1 };
}

async function writePromise(tx: DutyWriteDb, change: NonNullable<DutyWrite["promises"]>[number], actor: DutyActor, now: Date) {
  const { id, version, dueDate, dueTime, fromDate, precision } = change;
  const where = { id, version };
  const [row] = await tx.consultingPromise.findMany({ where, select: PROMISE_SELECT });
  if (!row) throw conflict();
  const { count } = await tx.consultingPromise.updateMany({
    where,
    data: {
      dueDate,
      dueTime,
      fromDate,
      precision,
      how: "",
      state: "planned",
      stateWhy: "",
      missedAlertedOn: null,
      editedBy: actor.id,
      editedAt: now,
      version: { increment: 1 },
    },
  });
  if (count !== 1) throw conflict();
  return { before: { id, row: { ...row, editedAt: row.editedAt?.toISOString() ?? null } }, after: version + 1 };
}

async function writeAudit<Tx extends DutyWriteDb>(
  tx: Tx,
  { request, actor, userId, now }: DutyWriteContext<Tx>,
  action: keyof typeof DUTY_ACTION,
  meta: Omit<DutyAudit, "by" | "byName" | "agent" | "version">,
): Promise<void> {
  const metadata = { by: actor.id, byName: actor.name, agent: actor.agent, version: request.version, ...meta };
  await tx.auditLog.createMany({ data: [{ userId, action: DUTY_ACTION[action], entity: DUTY_ENTITY, entityId: request.id, metadata, createdAt: now }] });
}

export async function saveDutyWrite<Tx extends DutyWriteDb>(
  tx: Tx,
  input: DutyWriteContext<Tx> & { action: DutyAction; found: DutyFound; write: DutyWrite } & Pick<DutyAudit, "label" | "outcome" | "sent" | "talked">,
): Promise<void> {
  const { action, found, write, label, outcome, sent, talked, actor, now } = input;
  const before: Before = {};
  const after: After = {};
  if (write.handled) {
    const { by, values } = write.handled;
    const value = await input.handlerOf(by).save(tx, { action, found, values, actor, now });
    before.handled = { by, value: value as Json };
  }
  if (write.mark) ({ before: before.mark, after: after.mark } = await writeMark(tx, found, write.mark, actor, now));
  if (write.contact) ({ before: before.guide, after: after.guide } = await writeContact(tx, found, write.contact.nextContact, actor, now));
  if (write.promises) {
    before.promises = [];
    after.promises = [];
    for (const change of write.promises) {
      const wrote = await writePromise(tx, change, actor, now);
      before.promises.push(wrote.before);
      after.promises.push(wrote.after);
    }
  }
  const { customerKey, companyName, kind, ownerRole } = found.line;
  const ownerName = journeyOwnerName(customerKey, companyName);
  const said = write.contact?.said ?? write.said;
  await writeAudit(tx, input, action, { customerKey, ownerName, kind, said, label, outcome, sent, talked, admin: ownerRole === "admin", before, after });
}

async function restoreMark(tx: DutyWriteDb, { row, ...key }: NonNullable<Before["mark"]>, version: number, savedAt: Date): Promise<void> {
  const where: MarkWhere = { ...key, version, updatedAt: savedAt };
  const { count } =
    row === null
      ? await tx.consultingFollowupMark.deleteMany({ where })
      : await tx.consultingFollowupMark.updateMany({
          where,
          // 앞 시각을 되살리지 않으면 옛 표시가 오늘 것으로 읽혀 줄이 뒤로 밀린다.
          data: { ...BLANK_EXTRAS, ...row, updatedAt: new Date(row.updatedAt), version: { increment: 1 } },
        });
  if (count !== 1) throw conflict();
}

async function restorePromise(tx: DutyWriteDb, { id, row }: PromiseBefore, version: number): Promise<void> {
  const editedAt = row.editedAt === null ? null : new Date(row.editedAt);
  const { count } = await tx.consultingPromise.updateMany({ where: { id, version }, data: { ...row, editedAt, version: { increment: 1 } } });
  if (count !== 1) throw conflict();
}

/** 오늘 본인이 그 판 번호로 저장해 아직 살아 있는 가장 새 기록을 되돌린다. 그 뒤에 누가 바꿨으면 막는다. */
export async function undoDuty<Tx extends DutyWriteDb>(tx: Tx, input: DutyWriteContext<Tx> & { isAdmin: boolean }): Promise<void> {
  const { request, actor, now } = input;
  const records = await tx.auditLog.findMany({
    // `entityId` 에는 색인이 없어 동작과 오늘로 먼저 좁힌다.
    where: {
      entity: DUTY_ENTITY,
      entityId: request.id,
      action: { in: Object.values(DUTY_ACTION) },
      createdAt: { gte: new Date(`${kstDateKey(now)}T00:00:00+09:00`) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, action: true, metadata: true, createdAt: true },
  });
  const rows = records.map((record) => ({ ...record, meta: record.metadata as DutyAudit }));
  const mine = rows.filter((row) => row.action !== DUTY_ACTION.undo && row.meta.by === actor.id && row.meta.version === request.version);
  if (mine.length === 0) throw conflict("되돌릴 기록이 없습니다.");
  const undone = new Set(rows.flatMap((row) => (row.action === DUTY_ACTION.undo ? [row.meta.undoes] : [])));
  const saved = mine.find((row) => !undone.has(row.id));
  if (!saved) throw conflict("이미 되돌린 저장입니다.");
  // 내 뒤에 다른 사람이 저장한 것이 남아 있으면 그 값을 지우게 된다.
  if (rows.find((row) => row.action !== DUTY_ACTION.undo && !undone.has(row.id)) !== saved) throw conflict();
  const { admin, customerKey, ownerName, kind, version, before = {}, after = {} } = saved.meta;
  if (admin && !input.isAdmin) throw new DeadlineProgressError(403, "FORBIDDEN", ADMIN_ONLY_MESSAGE);

  if (before.handled) {
    const handler = input.handlerOf(before.handled.by);
    if (!handler.undo) throw conflict("정책 작업판에서 되돌려 주세요.");
    const action = saved.action === DUTY_ACTION.delay ? "delay" : "save";
    const entry: DutyUndoEntry = { id: saved.id, dutyId: request.id, customerKey, kind, action, version };
    await handler.undo(tx, { found: null, entry, before: before.handled.value, actor, now });
  }
  if (before.mark) await restoreMark(tx, before.mark, after.mark!, saved.createdAt);
  // 옛 열쇠 줄은 저장 때 합쳐졌으므로 합쳐 읽은 앞 상태를 본 열쇠에 되돌린다.
  if (before.guide) await writeGuideState(tx, { ...before.guide, staleKeys: [], version: after.guide!, updatedBy: actor.name });
  if (before.promise) await restorePromise(tx, before.promise, after.promise!);
  for (const [index, promise] of (before.promises ?? []).entries()) await restorePromise(tx, promise, after.promises![index]!);
  await writeAudit(tx, input, "undo", { customerKey, ownerName, kind, undoes: saved.id });
}
