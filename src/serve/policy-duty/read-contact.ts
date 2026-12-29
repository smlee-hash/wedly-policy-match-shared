/**
 * 할 일의 연락 쪽 묶음 여덟(NO.1092) — 통화 · 약속 · 통화에서 읽은 서류 · 안내 차례 · 경보 · 표시 · 오늘 끝낸 일.
 * 표는 구조형으로만 알고 읽기만 한다. 고객마다 묻지 않고 열쇠를 한 번에 읽어 나눈다.
 */
import { createHash } from "node:crypto";

import { fileKeys, parseRequiredDocs, type HeldFile } from "../../engine/required-docs";
import { addDays, subBusinessDays } from "../policy-deadline/business-days";
import { announcementIdsOf } from "../policy-deadline/brief";
import { isRealBizno } from "../policy-deadline/company-files";
import { byCustomerKey, keysOf as rowKeysOf, ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideDayRow, GuideSource } from "../policy-deadline/guide-types";
import { isRetryDay } from "../policy-deadline/daily-plan";
import { kstDateKey } from "../policy-deadline/kst";
import { isOwnRow } from "../policy-deadline/owner-name";
import type { CommonMarks, ReadSource } from "../policy-deadline/types";
import { beforeOf, liveEvents, savedAlongOf, savedBy, type LoggedEvent } from "../policy-journey/event-log";
import { openPlaceOf, type LaterKind } from "../policy-journey/rules";
import type { CallDocFact, CallFact, ContactFact, DoneFact, DutyClock, MarkFact, PromiseFact } from "./facts";
import { customerKeyOfDuty, dutyId, joinKey } from "./id";
import { DUTY_KINDS } from "./kinds";
import { callNote } from "./kinds/fill";
import { DUTY_LIMITS } from "./limits";
import { companyVersion, MISSED_NOTE, perLoad, type DutyCompany, type CoreReaders, type LoadContext, type SignalRow, type StoredMark } from "./load-context";
import { stampedTime, timeOn } from "./next-at";
import { shownByPolicy } from "./read-journeys";
import { customerTalks, type TalksDb } from "./read-talks";
import { DUTY_ACTION, DUTY_ENTITY, type DutyAudit } from "./save-mark";
import { isBlockReason, type DutyUndo } from "./types";

/**
 * 통화 하나를 가리키는 칸. customerKey 는 저장된 열쇠 그대로다 — 번호 주인이나 회의록 연결이 바뀌면
 * ERP 시계가 저장 줄의 고객을 옮기고, 누구 통화인지 모르게 되면 비운다. 그래서 읽는 쪽은 다시 가리지 않는다.
 */
interface CallRef {
  sourceKind: string;
  sourceId: string;
  customerKey: string;
}

/** 할 일을 보는 사람 — 「오늘 끝낸 일」에서 되돌릴 수 있는 것을 가린다. */
export interface DutyViewer {
  /** 저장할 때의 `DutyActor.id`. */
  id: string;
  /** ERP 계정이 아니면 null. */
  erpUserId: string | null;
  name: string;
}

/** 담당자가 「받음」으로 표시한 공통 서류. */
export type CommonMarksReader = (ctx: LoadContext) => Promise<CommonMarks>;

export interface ContactApp {
  companyFiles: NonNullable<ReadSource["companyFiles"]>;
  commonMarks?: CommonMarksReader;
  /** 그날의 안내 목록(`GuideSource.days`) — 줄 모양 확인은 그 읽기가 한다. */
  days: GuideSource["days"];
  /** 알림처럼 보는 사람이 없으면 비운다. */
  viewer?: DutyViewer;
}

export type SignalRecord = SignalRow & { companyName: string };
export type StoredMarkRow = StoredMark;

interface ReadingRecord extends CallRef {
  calledOn: string;
  status: string;
  skipWhy: string;
  attempts: number;
  /** Prisma Json 칸 — `{ name, quote }[]`. */
  missingDocs: unknown;
}

interface PromiseRecord extends CallRef {
  id: string;
  kind: string;
  what: string;
  madeOn: string;
  fromDate: string | null;
  dueDate: string | null;
  dueTime: string;
  state: string;
  markedState: string | null;
  version: number;
  createdAt: Date;
}

interface EscalationRecord {
  customerKey: string;
  episodeStart: string;
  stage: string;
  sentAt: Date | null;
  createdAt: Date;
}

type EventRecord = LoggedEvent & { customerKey: string };

export interface SaveRecord {
  id: string;
  action: string;
  entityId: string | null;
  createdAt: Date;
  metadata: unknown;
}

type In = { in: string[] };
type Select<T> = { [K in keyof T]-?: true };
interface Table<T, W = { customerKey: In }> {
  findMany(args: { where: W; select: Select<T> }): PromiseLike<T[]>;
}

export interface DutyContactDb extends TalksDb {
  consultingPromise: Table<PromiseRecord, { customerKey?: In }>;
  policyDeadlineCompany: Table<{ customerKey: string; aliases: string[] }, { customerKey?: In }>;
  consultingCallReading: Table<ReadingRecord>;
  consultingFollowupMark: Table<StoredMarkRow>;
  consultingEscalation: Table<EscalationRecord, { customerKey: In; stage: In; state: In }>;
  consultingPolicyJourneyEvent: Table<EventRecord, { customerKey: In; at: { gte: Date }; action: In }>;
  auditLog: Table<SaveRecord, { entity: string; action: In; createdAt: { gte: Date } | { in: Date[] } }>;
  policyAnnouncement: {
    findMany(args: { where: { applyStart: { gt: Date } }; select: { id: true; applyStart: true } }): PromiseLike<
      Array<{ id: string; applyStart: Date | null }>
    >;
  };
  policyGuideDay: {
    findMany(args: {
      where: { dateKey: { lt: string } };
      orderBy: Array<{ owner: "asc" } | { dateKey: "desc" }>;
      distinct: "owner"[];
      select: { owner: true; dateKey: true };
    }): PromiseLike<Array<{ owner: string; dateKey: string }>>;
  };
}

export interface DutySignalDb {
  consultingCustomerSignal: Table<SignalRecord>;
}

/** 네 번까지 읽고도 못 읽은 통화는 사람이 적는다. */
const READ_ATTEMPTS = 4;

const PROMISE_STATES: Record<string, PromiseFact["state"]> = {
  planned: "open",
  missed: "open",
  unchecked: "open",
  no_date: "no_date",
  kept: "kept",
  kept_late: "kept",
  replaced: "closed",
  cancelled: "closed",
};
const ALARM_DAYS: Record<string, number> = { d7: 7, d14: 14, d21: 21 };
const ALARM_STATES = ["claimed", "sent", "unsure"];
/** 단계 기록의 동작 → 끝낸 할 일 종류. */
const DONE_ACTIONS: Record<string, string> = { guide: "guide", decide: "answer", apply: "apply", result: "review" };
/** 단계 기록의 미루기 — 그때 자리의 할 일을 미룬 것이다. */
const LATER_ACTIONS: readonly string[] = ["delay", "stuck", "missed"] satisfies LaterKind[];
/** 단계 기록만 보고 말할 수 있는 결과. 안내와 미루기는 무엇을 골랐는지 기록에 없다. */
const STAGE_RESULTS: Record<string, string> = {
  "decide:go": "하겠다고 함",
  "decide:hold": "생각해 보겠다고 함",
  // 고객이 거절한 것인지, 자격이 안 되거나 마감이 지난 것인지는 가리지 못한다.
  "decide:exclude": "신청 안 함",
  missed: "전화를 안 받음",
  apply: "신청 끝냄",
};
const OPEN_KINDS = { found: "guide", guided: "answer", hold: "answer", go: "apply" } as const;
const PAST_KINDS: Record<string, string> = { applied: "review", closed: "look_back" };
/** 고객에게 연락하는 할 일 — 이것을 미뤄야 연락을 미룬 것이다. */
const CONTACT_KINDS: ReadonlySet<string> = new Set(DUTY_KINDS.flatMap(({ kind, contact }) => (contact === null ? [] : [kind])));
/** 카카오톡 하루치의 통로 이름. */
const TALK = "linktalk";
const MARK_KINDS = new Set(DUTY_KINDS.flatMap((kind) => [kind.kind, kind.markAs ?? kind.kind]));
/** 새 열쇠가 생기기 전의 표시 — `종류:…` 모양. */
const OLD_MARK_KINDS = new Set(["promise", "review", "contract", "docs", "proof"]);

const unique = (values: Iterable<string>): string[] => [...new Set(values)];
const keysOf = (ctx: LoadContext): string[] => unique(ctx.companies.flatMap((company) => company.keys));
const rowsFor = <T>(keys: string[], read: () => PromiseLike<T[]>): PromiseLike<T[]> | T[] => (keys.length === 0 ? [] : read());

/** 고객마다 자기 열쇠의 줄을 본 열쇠부터 모아 답을 만든다. 줄이 없는 고객도 넣는다. */
function perCompany<R extends { customerKey: string }, T>(
  ctx: LoadContext,
  rows: readonly R[],
  make: (own: R[], company: DutyCompany) => T,
): Map<string, T> {
  const grouped = byCustomerKey(rows);
  return new Map(
    ctx.companies.map((company) => [company.key, make(company.keys.flatMap((key) => grouped.get(key) ?? []), company)]),
  );
}

export const startedOnOf = (signal: SignalRow | null): string | null =>
  signal?.startDate ?? signal?.contractDate ?? signal?.collectSince ?? null;

/** 이 통화의 「통화 내용 적기」 줄이 표시를 남기는 열쇠. */
function noteMarkKey(call: CallFact, clock: DutyClock): string {
  const [draft] = callNote.loose!({ calls: [call], promises: [] }, clock);
  return joinKey(callNote.markAs ?? callNote.kind, draft!.target, draft!.policy?.attempt ?? 1);
}

export function signalReader(db: DutySignalDb): (keys: string[]) => Promise<SignalRecord[]> {
  return async (keys) =>
    rowsFor(keys, () =>
      db.consultingCustomerSignal.findMany({
        where: { customerKey: { in: keys } },
        select: {
          customerKey: true,
          companyName: true,
          consultants: true,
          managers: true,
          completed: true,
          contractDate: true,
          startDate: true,
          firstCallDate: true,
          lastContactDate: true,
          collectSince: true,
          collectable: true,
          lastContactChannel: true,
        },
      }),
    );
}

export function markFactOf({ itemKey, state, note, until, updatedAt, version, nextAt, missed, blocked }: StoredMarkRow): MarkFact {
  const unanswered = state === "later" && note === MISSED_NOTE;
  const time = until === null ? "" : timeOn(nextAt, until);
  // 횟수 칸이 생기기 전의 표시는 한 번으로 센다.
  const missedCount = missed || Number(unanswered);
  return {
    key: itemKey,
    state,
    until,
    on: kstDateKey(updatedAt),
    missed: unanswered,
    version,
    at: updatedAt.getTime(),
    ...(time && { time }),
    ...(missedCount > 0 && { missedCount }),
    ...(isBlockReason(blocked) && { blocked: { reason: blocked, memo: note } }),
  };
}

export type MarkReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, readonly StoredMarkRow[]>>;
const markReaders = new WeakMap<object, MarkReader>();

type MarkDb = Pick<DutyContactDb, "consultingFollowupMark">;

const markRows = (db: MarkDb, keys: string[]) =>
  db.consultingFollowupMark.findMany({
    where: { customerKey: { in: keys } },
    select: {
      customerKey: true,
      itemKey: true,
      state: true,
      note: true,
      until: true,
      byUserId: true,
      byName: true,
      byAgent: true,
      version: true,
      updatedAt: true,
      nextAt: true,
      missed: true,
      blocked: true,
    },
  });
/** 규칙은 같은 날이면 앞엣것을 쓴다. */
const newestFirst = (rows: Iterable<StoredMarkRow>): StoredMarkRow[] =>
  [...rows].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

async function readMarks(db: MarkDb, ctx: LoadContext) {
  const keys = keysOf(ctx);
  const rows = await rowsFor(keys, () => markRows(db, keys));
  return perCompany(ctx, rows, (own) => {
    // 줄은 본 열쇠부터라, 같은 열쇠의 표시는 본 열쇠 것만 남는다.
    const first = new Map<string, StoredMarkRow>();
    for (const row of own) if (!first.has(row.itemKey)) first.set(row.itemKey, row);
    return newestFirst(first.values());
  });
}

/** 어느 고객의 것인지 모르는 통화에 남긴 표시. */
export const looseMarkReader = (db: MarkDb) => async (): Promise<readonly StoredMarkRow[]> => newestFirst(await markRows(db, [""]));

/** 고객마다의 저장 표시(새것부터). 같은 DB 로 만든 읽기는 한 적재에서 표를 한 번만 읽는다. */
export function markReader(db: MarkDb): MarkReader {
  const made = markReaders.get(db) ?? perLoad((ctx) => readMarks(db, ctx));
  markReaders.set(db, made);
  return made;
}

type SaveReader = (ctx: LoadContext) => Promise<SaveRecord[]>;

/** 오늘 할 일 저장의 감사 기록 — 고객의 저장과 주인 모르는 통화의 저장이 함께 있다. */
export const saveReader = (db: Pick<DutyContactDb, "auditLog">): SaveReader =>
  perLoad(async (ctx) =>
    db.auditLog.findMany({
      where: { entity: DUTY_ENTITY, action: { in: Object.values(DUTY_ACTION) }, createdAt: { gte: startOf(ctx.today) } },
      select: SAVE_COLUMNS,
    }),
  );

type Versioned = { id: string; version: number };
type TermsVersion = { customerKey: string; version: number };

/** 되돌릴 수 있는지 견줄 자료 — 다른 묶음과 한 번 읽은 것을 나눠 쓴다. */
export interface UndoSources {
  saves: SaveReader;
  outcomes(ctx: LoadContext): Promise<ReadonlyMap<string, readonly Versioned[]>>;
  terms(ctx: LoadContext): Promise<ReadonlyMap<string, TermsVersion | undefined>>;
}

const latestOf = (days: readonly (string | null | undefined)[]): string | null => days.flatMap((day) => day ?? []).sort().at(-1) ?? null;

/** 우리만 말한 날도 넣은 연락의 첫날과 마지막 날. */
function spanOf({ signal }: DutyCompany, readings: readonly ReadingRecord[]): Pick<ContactFact, "firstOn" | "lastOn"> {
  const days = readings.map((row) => row.calledOn).sort();
  return { firstOn: signal?.firstCallDate ?? signal?.lastContactDate ?? days[0] ?? null, lastOn: latestOf([signal?.lastContactDate, days.at(-1)]) };
}

/** 고객과 실제로 주고받은 마지막 날. `wrote` 는 고객이 글을 쓴 카카오톡 하루치, `said` 는 담당이 고객과 이야기했다고 저장한 날이다. */
function talkedOnOf(
  { signal, loaded }: DutyCompany,
  readings: readonly ReadingRecord[],
  wrote: ReadonlySet<string>,
  said: readonly string[],
  today: string,
): string | null {
  const { missed, lastContact, guidedOn } = loaded.stateRow.stored ?? loaded.stateRow.state;
  const days = [
    signal?.firstCallDate,
    signal?.lastContactChannel === TALK ? null : signal?.lastContactDate,
    ...readings.map((row) => (row.sourceKind === TALK && !wrote.has(row.sourceId) ? null : row.calledOn)),
    // 전화를 안 받은 저장도 마지막 연락일을 옮긴다. 안내를 마친 날은 고객의 뜻까지 들은 날이다.
    missed === 0 ? lastContact : guidedOn,
    ...said,
  ];
  return latestOf(days.filter((day) => day && day <= today));
}

export function promiseState({ state, markedState, dueDate }: Pick<PromiseRecord, "state" | "markedState" | "dueDate">): PromiseFact["state"] {
  // 사람이 닫은 약속.
  if (markedState) return PROMISE_STATES[markedState] === "kept" ? "kept" : "closed";
  // 모르는 상태는 말없이 닫지 않는다.
  const known = PROMISE_STATES[state] ?? "open";
  return known === "open" && !dueDate ? "no_date" : known;
}

const PROMISE_COLUMNS: Select<PromiseRecord> = {
  id: true,
  customerKey: true,
  sourceKind: true,
  sourceId: true,
  kind: true,
  what: true,
  madeOn: true,
  fromDate: true,
  dueDate: true,
  dueTime: true,
  state: true,
  markedState: true,
  version: true,
  createdAt: true,
};

/** 시계는 메일의 고객을 옮기지 않아, 주인이 바뀔 수 있는 전화번호로 적힌 메일은 그 고객 것으로 믿지 않는다. */
const isMovableMail = (row: CallRef): boolean => row.sourceKind === "email" && row.customerKey.startsWith("p:");

const promiseOf = (row: PromiseRecord): PromiseFact => ({
  id: row.id,
  kind: row.kind,
  what: row.what,
  madeOn: row.madeOn,
  dueOn: row.dueDate,
  dueTime: row.dueTime,
  fromOn: row.fromDate,
  state: promiseState(row),
  version: row.version,
  createdAt: row.createdAt.getTime(),
});

/** 고객 몫으로 읽히지 않는 약속(`owned` 와 같은 기준) — 여기서 안 읽으면 아무에게도 안 보인다. */
export const loosePromiseReader = (db: Pick<DutyContactDb, "consultingPromise" | "policyDeadlineCompany">) => async (): Promise<PromiseFact[]> => {
  const companies = await db.policyDeadlineCompany.findMany({ where: {}, select: { customerKey: true, aliases: true } });
  // 고객사 줄이 하나도 안 읽히면 모든 약속이 주인 없는 것처럼 보인다.
  if (companies.length === 0) return [];
  const known = new Set(companies.flatMap(ownKeysOf));
  const rows = await db.consultingPromise.findMany({ where: {}, select: PROMISE_COLUMNS });
  return rows.filter((row) => !known.has(row.customerKey) || isMovableMail(row)).map(promiseOf);
};

/** 고객이 직접 정한 다음 연락일도 약속이다. 같은 날 정책의 할 일이 이미 뜨면 두 번 만들지 않는다. */
function withNextContact(
  promises: PromiseFact[],
  { loaded, signal }: DutyCompany,
  { today, isDayOff }: LoadContext,
  marks: readonly StoredMarkRow[],
): PromiseFact[] {
  const version = companyVersion(loaded.stateRow);
  // 통화에서 읽은 약속까지 합친 값이면 같은 약속이 두 번 나오거나 직접 정한 날이 가려진다.
  const state = loaded.stateRow.stored ?? loaded.stateRow.state;
  const on = state.nextContact;
  if (!on || promises.some((p) => p.kind === "contact" && p.state === "open" && p.dueOn === on)) return promises;
  if (shownByPolicy(loaded, on, today)) return promises;
  const { lastContact } = state;
  // 마지막 연락이 약속을 잡은 날이 아닐 수 있다 — 약속한 날의 통화가 그 약속을 닫아야 한다.
  const madeOn =
    lastContact !== null && lastContact >= on ? subBusinessDays(on, 1, isDayOff) : (lastContact ?? startedOnOf(signal) ?? on);
  const retry = isRetryDay(on, state, isDayOff) && { retry: true as const };
  return [...promises, { id: `next:${on}`, kind: "contact", what: "", madeOn, dueOn: on, dueTime: stampedTime(marks, on), fromOn: null, state: "open", version, ...retry }];
}

function missingNames(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const name = typeof item === "object" && item !== null ? (item as { name?: unknown }).name : null;
    return typeof name === "string" && name.trim() ? [name.trim()] : [];
  });
}

/** 옛 할 일 표시의 열쇠 — ERP `consulting-control/followup` 의 `docItemKey` 와 같은 답이어야 표시가 이어진다. */
const docItemKey = ({ sourceKind, sourceId }: CallRef, name: string): string =>
  `docs:${sourceKind}:${sourceId}:${createHash("sha256").update(name).digest("hex").slice(0, 16)}`;

function calledDocs(readings: readonly ReadingRecord[]): Omit<CallDocFact, "got">[] {
  const docs = readings
    .filter((row) => row.status === "done")
    .flatMap((row) => missingNames(row.missingDocs).map((name) => ({ key: docItemKey(row, name), name, calledOn: row.calledOn })));
  return [...new Map(docs.map((doc) => [doc.key, doc])).values()];
}

/** 말한 서류를 모두 종류로 알아보고, 그 종류를 통화한 날이나 그 뒤에 파일이나 「받음」 표시로 받았는가. */
function received({ name, calledOn }: Omit<CallDocFact, "got">, files: readonly HeldFile[], companyName: string, marked?: ReadonlyMap<string, string>): boolean {
  const wanted = parseRequiredDocs(name);
  if (wanted.length === 0 || !wanted.every((doc) => doc.by === "customer" && doc.keys.length > 0)) return false;
  const since = calledOn.replaceAll("-", "");
  const fresh = files
    .filter((file) => !file.system && !file.otherCompany && (file.uploadedYmd || file.docYmd || "") >= since)
    .map((file) => fileKeys(file, companyName));
  return wanted.every((doc) => doc.keys.some((key) => (marked?.get(key) ?? "") >= calledOn || fresh.some((keys) => keys.includes(key))));
}

/** 이 고객의 진짜 사업자번호. */
export const biznosOf = (company: Pick<DutyCompany, "keys">): string[] =>
  company.keys.flatMap((key) => (key.startsWith("b:") && isRealBizno(key.slice(2)) ? [key.slice(2)] : []));

function troubleOf({ status, skipWhy, attempts }: ReadingRecord): CallFact["trouble"] | null {
  if (status === "failed" && attempts >= READ_ATTEMPTS) return "read_failed";
  return status === "skipped" && skipWhy === "no_text" ? "no_text" : null;
}

function turnOf({ keys }: DutyCompany, sheet: GuideDayRow | undefined): { on: string | null; ours?: true } {
  if (!sheet) return { on: null };
  const rows = sheet.rows.filter((row) => keys.includes(row.key));
  // 고객과 정한 날 · 서류 마감 · 곧 마감되는 돈으로 오른 줄이 섞였으면 우리 순번이 아니다.
  if (rows.length > 0) return { on: sheet.dateKey, ...(rows.every((row) => row.reason === "turn") && { ours: true }) };
  const on = keys.flatMap((key) => sheet.later.find((turn) => turn.key === key)?.on ?? [])[0];
  return on === undefined ? { on: null } : { on, ours: true };
}

function alarmOf(rows: readonly EscalationRecord[], lastOn: string | null): { days: number | null; on: string | null } {
  const at = (row: EscalationRecord) => (row.sentAt ?? row.createdAt).getTime();
  const newest = [...rows].sort((a, b) => at(b) - at(a) || ALARM_DAYS[b.stage]! - ALARM_DAYS[a.stage]!)[0];
  // 조용해진 뒤에 연락이 있었으면 그 경보는 끝났다.
  if (!newest || (lastOn !== null && lastOn > newest.episodeStart)) return { days: null, on: null };
  return { days: ALARM_DAYS[newest.stage]!, on: kstDateKey(newest.sentAt ?? newest.createdAt) };
}

/** 고객 답이 무엇이었는지는 미루기 기록의 칸이 아니라 저장 전 값에 있다. */
function postponedKind(event: EventRecord): string | undefined {
  const stage = event.fromStage ?? "found";
  const decision = beforeOf(event)?.decision;
  const place = openPlaceOf({ stage, decision: typeof decision === "string" ? decision : null });
  return place === null ? PAST_KINDS[stage] : OPEN_KINDS[place];
}

/** 표시 열쇠의 할 일 줄 번호. 새 열쇠(`종류|…`)는 할 일 번호와 모양이 같다. */
const markRowId = (customerKey: string, itemKey: string): string =>
  itemKey.includes("|") ? `${joinKey(customerKey)}|${itemKey}` : joinKey(customerKey, itemKey);

function doneOfMark(company: DutyCompany, { itemKey, state, until, updatedAt }: StoredMarkRow): DoneFact | null {
  const [head, target] = itemKey.split("|");
  const current = target !== undefined;
  const kind = current ? head! : itemKey.slice(0, itemKey.indexOf(":"));
  if (!(current ? MARK_KINDS : OLD_MARK_KINDS).has(kind)) return null;
  const bucketKey = current ? customerKeyOfDuty(target) : "";
  return {
    id: markRowId(company.key, itemKey),
    kind,
    customerKey: company.key,
    companyName: company.name,
    bucketKey: company.loaded.stages.has(bucketKey) ? bucketKey : null,
    againOn: state === "later" ? until : null,
    at: updatedAt.toISOString(),
    undo: null,
  };
}

/** `handlers.ts` 가 적은 되돌릴 값. 정책과 이어지지 않은 처리기의 값에는 이 칸들이 없다. */
interface Handled {
  on?: string;
  id?: string;
  customerKey?: string;
  bucketKey?: string | null;
  eventId?: string | null;
  version?: number;
  rest?: { id: string; version: number };
}
const handledOf = ({ before }: DutyAudit): Handled => (before?.handled?.value ?? {}) as Handled;

/** 할 일 줄에서 한 저장. */
interface DutySave {
  customerKey: string;
  id: string;
  action: string;
  at: string;
  meta: DutyAudit;
  bucketKey: string | null;
  /** 같은 할 일에 이 저장 뒤로 살아 있는 저장이 없다. 있으면 되돌리기가 거절된다. */
  last: boolean;
}

/** 되돌리지 않은 할 일 저장을 저장한 차례로. 정책 작업판에서 단계를 되돌린 것도 되돌린 것이다. */
function liveSaves(rows: readonly SaveRecord[], undoneEvents: ReadonlySet<string>): DutySave[] {
  const records = rows.map((row) => ({ ...row, meta: row.metadata as DutyAudit }));
  const undone = new Set(records.flatMap(({ meta }) => meta.undoes ?? []));
  const live = records
    .filter((row) => row.action !== DUTY_ACTION.undo && !undone.has(row.id))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const lastOf = new Map(live.map((row) => [row.entityId, row.id]));
  return live.flatMap(({ id, action, entityId, createdAt, meta }): DutySave[] => {
    const { on, eventId, bucketKey } = handledOf(meta);
    if (on === "journey" && eventId && undoneEvents.has(eventId)) return [];
    const at = createdAt.toISOString();
    return [{ customerKey: meta.customerKey, id: entityId!, action, at, meta, bucketKey: bucketKey ?? null, last: lastOf.get(entityId) === id }];
  });
}

const holds = (rows: readonly Versioned[], id: string, version: number): boolean =>
  rows.some((row) => row.id === id && row.version === version);

/** 단계 저장을 되돌릴 수 있는가 — 작업판 통로가 남겼고, 단계 줄과 함께 바꾼 성과 줄이 저장 직후 그대로여야 한다. */
function stageKept(event: EventRecord, version: number | undefined, outcomes: readonly Versioned[]): boolean {
  const saved = savedAlongOf(event);
  return (
    saved?.company !== undefined &&
    saved.version === version &&
    saved.sides.every((side) => side.on !== "outcome" || side.did === "delete" || holds(outcomes, side.id, side.version))
  );
}

/** 저장한 것과 견줄 지금 값. */
interface Current {
  company: DutyCompany;
  marks: readonly StoredMarkRow[];
  promises: readonly Versioned[];
  outcomes: readonly Versioned[];
  terms: TermsVersion | undefined;
  events: readonly EventRecord[];
}

function handledKept(value: Handled, { company, outcomes, terms, events }: Current): boolean {
  if (value.on === "outcome") {
    return holds(outcomes, value.id!, value.version!) && (!value.rest || holds(outcomes, value.rest.id, value.rest.version));
  }
  if (value.on === "claims") return terms?.customerKey === value.customerKey && terms?.version === value.version;
  // 바꾼 것이 없는 단계 저장은 되돌리기가 단계를 보지 않는다. 앱마다 다른 처리기의 값은 여기서 알 수 없다.
  if (value.on !== "journey" || value.eventId === null) return true;
  const event = events.find((one) => one.id === value.eventId);
  const version = company.loaded.stages.get(value.bucketKey!)?.version;
  return value.version === version && event !== undefined && stageKept(event, version, outcomes);
}

/** 저장이 적은 줄이 모두 저장 직후 그대로인가 — 하나라도 바뀌었으면 되돌리기가 거절된다. */
function keptSince(meta: DutyAudit, current: Current): boolean {
  const { mark, guide, promise, promises = [] } = meta.before ?? {};
  return (
    (!mark || current.marks.some((row) => row.customerKey === mark.customerKey && row.itemKey === mark.itemKey && row.version === meta.after!.mark)) &&
    (!guide || current.company.loaded.stateRow.version === meta.after!.guide) &&
    (!promise || holds(current.promises, promise.id, meta.after!.promise!)) &&
    promises.every(({ id }, index) => holds(current.promises, id, meta.after!.promises![index]!)) &&
    handledKept(handledOf(meta), current)
  );
}

/** 주인 모르는 통화를 오늘 저장한 것을 되돌릴 값. 그런 저장은 표시만 남긴다. */
export function looseUndo(records: readonly SaveRecord[], id: string, mark: StoredMarkRow, viewer?: DutyViewer): DutyUndo | null {
  const save = liveSaves(records, new Set()).filter((one) => one.id === id).at(-1);
  if (!save || viewer?.id !== save.meta.by || save.meta.after?.mark !== mark.version) return null;
  return { by: "duty", version: save.meta.version };
}

const EVENT_COLUMNS: Select<EventRecord> = {
  id: true,
  journeyId: true,
  customerKey: true,
  bucketKey: true,
  attempt: true,
  at: true,
  seq: true,
  action: true,
  fromStage: true,
  toStage: true,
  decision: true,
  before: true,
  via: true,
  byUserId: true,
  byName: true,
  refKind: true,
  refId: true,
};
const SAVE_COLUMNS: Select<SaveRecord> = { id: true, action: true, entityId: true, createdAt: true, metadata: true };

const startOf = (dateKey: string): Date => new Date(`${dateKey}T00:00:00+09:00`);
/** 되돌린 기록과 「되돌림」 줄. */
function undoneOf(events: readonly EventRecord[]): Set<string> {
  const kept = new Set(liveEvents(events));
  return new Set(events.flatMap((event) => (kept.has(event) ? [] : [event.id])));
}

type LogDb = Pick<DutyContactDb, "auditLog" | "consultingPolicyJourneyEvent">;

const recentSince = (today: string): Date => startOf(addDays(today, -DUTY_LIMITS.delayMaxDays));

/** 요 며칠 할 일과 정책 단계에 남긴 기록. 이야기한 날 · 미룬 날 · 표시를 남긴 동작을 이 한 번으로 안다. */
async function readRecent(db: LogDb, ctx: LoadContext): Promise<{ events: EventRecord[]; records: SaveRecord[] }> {
  const keys = unique(ctx.companies.flatMap((company) => rowKeysOf(company.row)));
  const since = recentSince(ctx.today);
  const [events, records] = await Promise.all([
    rowsFor(keys, () =>
      db.consultingPolicyJourneyEvent.findMany({
        where: { customerKey: { in: keys }, at: { gte: since }, action: { in: ["guide", "decide", "delay", "undo"] } },
        select: EVENT_COLUMNS,
      }),
    ),
    rowsFor(keys, () =>
      db.auditLog.findMany({
        where: { entity: DUTY_ENTITY, action: { in: [...WROTE.keys(), DUTY_ACTION.undo] }, createdAt: { gte: since } },
        select: SAVE_COLUMNS,
      }),
    ),
  ]);
  return { events, records };
}

/** 고객마다 담당이 고객과 이야기했다고 저장한 날과, 연락을 미룬 날. 전화를 안 받음 · 막힘은 어느 쪽도 아니다. */
function savedDays(ctx: LoadContext, { events, records }: { events: readonly EventRecord[]; records: readonly SaveRecord[] }) {
  const undone = undoneOf(events);
  const saves = byCustomerKey(liveSaves(records, undone));
  const moves = byCustomerKey(events.filter((event) => !undone.has(event.id)));
  const days = (times: readonly (string | Date)[]) => unique(times.map((at) => kstDateKey(new Date(at)))).sort();
  return new Map(
    ctx.companies.map((company) => {
      const rowKeys = rowKeysOf(company.row);
      const stages = new Set([...company.loaded.stages.values()].map((stage) => stage.id));
      const saved = rowKeys.flatMap((key) => saves.get(key) ?? []).filter(({ meta }) => isOwnRow(meta, company.row));
      const moved = rowKeys.flatMap((key) => moves.get(key) ?? []).filter((event) => stages.has(event.journeyId));
      // 고객의 말을 적는 칸이 있는 저장만 이야기한 것이다. 저절로 적힌 안내는 통화 기록으로 이미 센다.
      const said = [
        // 남은 답을 부탁한 인터뷰는 날짜를 미루는 저장이지만 통화한 것이다.
        ...saved.filter(({ action, meta }) => (action !== DUTY_ACTION.delay && meta.said !== undefined) || meta.talked?.how === "phone"),
        ...moved.filter(({ action, via }) => action !== "delay" && !via.startsWith("auto-")),
      ];
      // 고객이 다시 걸어 달라고 한 날도 단계 기록에는 미루기로 적힌다.
      const asked = new Set(saved.flatMap(({ action, meta }) => (action === DUTY_ACTION.callback ? [handledOf(meta).eventId] : [])));
      const delayed = [
        ...saved.filter(({ action, meta }) => action === DUTY_ACTION.delay && CONTACT_KINDS.has(meta.kind)),
        ...moved.filter((event) => event.action === "delay" && !asked.has(event.id) && CONTACT_KINDS.has(postponedKind(event) ?? "")),
      ];
      return [company.key, { said: days(said.map(({ at }) => at)), delayed: days(delayed.map(({ at }) => at)) }] as const;
    }),
  );
}

const WROTE: ReadonlyMap<string, MarkFact["wrote"]> = new Map([
  [DUTY_ACTION.save, "save"],
  [DUTY_ACTION.delay, "delay"],
  [DUTY_ACTION.callback, "callback"],
]);
type Written = Pick<MarkFact, "wrote" | "outcome">;
/** 정한 날이 지난 뒤에도 누가 정했고 무엇이라 답했는지로 다음 일이 갈리는 표시. */
const LASTING: ReadonlySet<string> = new Set(["promise", "interview", "first_contact", "contract"]);
/** 끝낸 뒤에도 고객의 답으로 다음 일이 갈리는 표시. */
const ANSWERED: ReadonlySet<string> = new Set(["interview", "first_contact"]);

/** 최근 기록보다 오래됐어도 어떻게 남겼는지 알아야 하는 표시인가. */
function needsWrote({ itemKey, state, until }: StoredMarkRow, today: string): boolean {
  const name = itemKey.split(/[|:]/, 1)[0]!;
  if (state === "done") return ANSWERED.has(name);
  return state === "later" && until !== null && (until >= today || LASTING.has(name));
}

const writtenKey = (customerKey: string, itemKey: string, at: Date): string => joinKey(customerKey, itemKey, at.getTime());

/** 표시마다 어느 동작으로 남겼고 어떤 결과를 골랐는지 — 표시와 같은 때에 적힌 저장 기록에서 안다. */
async function wroteBy(
  db: LogDb,
  ctx: LoadContext,
  marked: Iterable<StoredMarkRow>,
  recent: () => Promise<{ records: SaveRecord[] }>,
): Promise<Map<string, Written>> {
  const since = recentSince(ctx.today);
  const old = [...marked].filter((mark) => mark.updatedAt < since && needsWrote(mark, ctx.today));
  const [{ records }, older] = await Promise.all([
    recent(),
    // 오래전에 잡은 날도 고객과 정한 것인지, 고객이 무엇이라 답했는지 알아야 한다.
    old.length === 0
      ? []
      : db.auditLog.findMany({
          where: { entity: DUTY_ENTITY, action: { in: [...WROTE.keys()] }, createdAt: { in: old.map((mark) => mark.updatedAt) } },
          select: SAVE_COLUMNS,
        }),
  ]);
  return new Map(
    [...records, ...older].flatMap(({ action, createdAt, metadata }) => {
      const { before, outcome } = metadata as DutyAudit;
      const mark = before?.mark;
      const wrote = WROTE.get(action);
      return mark && wrote ? [[writtenKey(mark.customerKey, mark.itemKey, createdAt), { wrote, ...(outcome && { outcome }) }] as const] : [];
    }),
  );
}

export function contactReaders(
  db: DutyContactDb,
  app: ContactApp,
  sources: UndoSources,
): Pick<CoreReaders, "contacts" | "promises" | "callDocs" | "calls" | "turn" | "alarm" | "marks" | "doneToday"> {
  const marks = markReader(db);
  const recent = perLoad((ctx) => readRecent(db, ctx));

  /** 정책 작업판에서 한 저장은 내가 했고 그 뒤로 그대로일 때만 되돌릴 수 있다. */
  function stageUndo(event: EventRecord, version: number, outcomes: readonly Versioned[]): DutyUndo | null {
    if (!app.viewer || !savedBy(event, app.viewer) || !stageKept(event, version, outcomes)) return null;
    return { by: "journey", eventId: event.id, version };
  }

  /** 그 고객의 통화 · 메일에서 나온 줄. */
  async function owned<R extends CallRef>(ctx: LoadContext, read: (keys: string[]) => PromiseLike<R[]>) {
    const keys = keysOf(ctx);
    const rows = await rowsFor(keys, () => read(keys));
    return perCompany(ctx, rows.filter((row) => !isMovableMail(row)), (own) => own);
  }

  const readings = perLoad((ctx) =>
    owned(ctx, (keys) =>
      db.consultingCallReading.findMany({
        where: { customerKey: { in: keys } },
        select: {
          sourceKind: true,
          sourceId: true,
          customerKey: true,
          calledOn: true,
          status: true,
          skipWhy: true,
          attempts: true,
          missingDocs: true,
        },
      }),
    ),
  );
  const promiseRows = perLoad((ctx) =>
    owned(ctx, (keys) =>
      db.consultingPromise.findMany({ where: { customerKey: { in: keys } }, select: PROMISE_COLUMNS }),
    ),
  );

  /** 고객마다 맞는 정책 가운데 가장 먼저 접수를 여는 날. 공고에 앞으로 열 날이 적힌 것만 안다. */
  async function openings(ctx: LoadContext): Promise<Map<string, string>> {
    const wanted = ctx.companies.flatMap(({ key, loaded }) =>
      loaded.company.matches.flatMap((match) => (match.dismissed ? [] : announcementIdsOf(loaded.buckets.get(match.bucket.bucketKey)!).map((id) => ({ key, id })))),
    );
    if (wanted.length === 0) return new Map();
    const rows = await db.policyAnnouncement.findMany({ where: { applyStart: { gt: ctx.now } }, select: { id: true, applyStart: true } });
    const starts = new Map(rows.flatMap(({ id, applyStart }) => (applyStart ? [[id, kstDateKey(applyStart)] as const] : [])));
    const first = new Map<string, string>();
    for (const { key, id } of wanted) {
      const on = starts.get(id);
      const known = first.get(key);
      if (on !== undefined && (known === undefined || on < known)) first.set(key, on);
    }
    return first;
  }

  return {
    async contacts(ctx) {
      const read = await readings(ctx);
      const rooms = [...read.values()].flatMap((rows) => rows.flatMap((row) => (row.sourceKind === TALK ? [row.sourceId] : [])));
      const [wrote, logged] = await Promise.all([customerTalks(db, rooms), recent(ctx)]);
      const days = savedDays(ctx, logged);
      return new Map(
        ctx.companies.map((company) => {
          const own = read.get(company.key)!;
          const { said, delayed } = days.get(company.key)!;
          return [
            company.key,
            {
              ...spanOf(company, own),
              talkedOn: talkedOnOf(company, own, wrote, said, ctx.today),
              delayedOn: delayed,
              ...(company.signal?.collectable === false && { noRecord: true as const }),
            },
          ];
        }),
      );
    },

    async promises(ctx) {
      // 표시에는 정한 시각만 더 있다. 못 읽어도 날짜로 약속 줄을 낸다.
      const [rows, marked] = await Promise.all([promiseRows(ctx), marks(ctx).catch(() => null)]);
      return new Map(
        ctx.companies.map((company) => {
          const own = marked?.get(company.key) ?? [];
          return [company.key, withNextContact(rows.get(company.key)!.map(promiseOf), company, ctx, own)];
        }),
      );
    },

    async callDocs(ctx) {
      const read = await readings(ctx);
      const asked = ctx.companies.map((company) => ({ company, docs: calledDocs(read.get(company.key)!) }));
      const biznos = unique(asked.flatMap(({ company, docs }) => (docs.length > 0 ? biznosOf(company) : [])));
      const [files, marked] = await Promise.all([
        biznos.length > 0 ? app.companyFiles(biznos) : new Map<string, HeldFile[]>(),
        asked.some(({ docs }) => docs.length > 0) ? app.commonMarks?.(ctx) : undefined,
      ]);
      return new Map(
        asked.map(({ company, docs }) => {
          const held = biznosOf(company).flatMap((bizno) => files.get(bizno) ?? []);
          return [company.key, docs.map((doc) => ({ ...doc, got: received(doc, held, company.name, marked?.get(company.key)) }))];
        }),
      );
    },

    async calls(ctx) {
      const [read, marked] = await Promise.all([readings(ctx), marks(ctx)]);
      const since = addDays(ctx.today, -DUTY_LIMITS.callDays);
      return new Map(
        ctx.companies.map((company) => {
          const written = new Set(marked.get(company.key)!.flatMap((mark) => (mark.state === "done" ? [mark.itemKey] : [])));
          const calls = read.get(company.key)!.flatMap((row): CallFact[] => {
            const trouble = troubleOf(row);
            if (!trouble || row.calledOn < since || row.calledOn > ctx.today) return [];
            const call = { key: `${row.sourceKind}:${row.sourceId}`, on: row.calledOn, trouble };
            return written.has(noteMarkKey(call, ctx)) ? [] : [call];
          });
          return [company.key, calls];
        }),
      );
    },

    async turn(ctx) {
      const owners = new Set(ctx.companies.map((company) => company.row.owner).filter(Boolean));
      const latest =
        owners.size === 0
          ? []
          : await db.policyGuideDay.findMany({
              where: { dateKey: { lt: addDays(ctx.today, 1) } },
              orderBy: [{ owner: "asc" }, { dateKey: "desc" }],
              distinct: ["owner"],
              select: { owner: true, dateKey: true },
            });
      // 쉬는 날에는 오늘 장이 없어 담당마다 가장 새 장을 본다.
      const dated = new Map(latest.filter((row) => owners.has(row.owner)).map((row) => [row.owner, row.dateKey]));
      const pages = await Promise.all(unique(dated.values()).map((dateKey) => app.days(dateKey)));
      const sheets = new Map(pages.flat().filter((s) => dated.get(s.owner) === s.dateKey).map((s) => [s.owner, s]));
      const opening = await openings(ctx);
      return new Map(
        ctx.companies.map((company) => [
          company.key,
          { ...turnOf(company, sheets.get(company.row.owner)), nextOpenOn: opening.get(company.key) ?? null },
        ]),
      );
    },

    async alarm(ctx) {
      const keys = keysOf(ctx);
      const [rows, read] = await Promise.all([
        rowsFor(keys, () =>
          db.consultingEscalation.findMany({
            where: { customerKey: { in: keys }, stage: { in: Object.keys(ALARM_DAYS) }, state: { in: ALARM_STATES } },
            select: { customerKey: true, episodeStart: true, stage: true, sentAt: true, createdAt: true },
          }),
        ),
        readings(ctx),
      ]);
      return perCompany(ctx, rows, (own, company) => alarmOf(own, spanOf(company, read.get(company.key)!).lastOn));
    },

    async marks(ctx) {
      const marked = await marks(ctx);
      // 못 읽어도 표시는 낸다. 미룬 것으로 보고 며칠까지만 믿는다.
      const written = await wroteBy(db, ctx, [...marked.values()].flat(), () => recent(ctx)).catch((error: unknown) => {
        console.error("[policy-duty] 표시를 남긴 저장 기록 읽기 실패", error instanceof Error ? error.name : "unknown");
        return new Map<string, Written>();
      });
      const factOf = (row: StoredMarkRow): MarkFact => {
        return { ...markFactOf(row), ...written.get(writtenKey(row.customerKey, row.itemKey, row.updatedAt)) };
      };
      return new Map(ctx.companies.map((company) => [company.key, marked.get(company.key)!.map(factOf)]));
    },

    async doneToday(ctx) {
      // 저장과 단계 기록은 옛 전화번호 별칭에도 남는다. 다른 업체의 것은 줄 번호와 상호로 가린다.
      const keys = unique(ctx.companies.flatMap((company) => rowKeysOf(company.row)));
      const [marked, promised, outcomes, terms, events, records] = await Promise.all([
        marks(ctx),
        promiseRows(ctx),
        sources.outcomes(ctx),
        sources.terms(ctx),
        rowsFor(keys, () =>
          db.consultingPolicyJourneyEvent.findMany({
            where: {
              customerKey: { in: keys },
              at: { gte: startOf(ctx.today) },
              action: { in: [...Object.keys(DONE_ACTIONS), ...LATER_ACTIONS, "undo"] },
            },
            select: EVENT_COLUMNS,
          }),
        ),
        rowsFor(keys, () => sources.saves(ctx)),
      ]);
      const undone = undoneOf(events);
      const byPerson = events.filter((e) => !undone.has(e.id) && (e.byUserId || e.byName));
      const saves = byCustomerKey(liveSaves(records, undone));

      return new Map(
        ctx.companies.map((company) => {
          const stages = new Map([...company.loaded.stages.values()].map((stage) => [stage.id, stage]));
          const current: Current = {
            company,
            marks: marked.get(company.key)!,
            promises: promised.get(company.key)!,
            outcomes: outcomes.get(company.key)!,
            terms: terms.get(company.key),
            events,
          };
          const recorded = byPerson.flatMap((e): DoneFact[] => {
            const stage = stages.get(e.journeyId);
            const later = LATER_ACTIONS.includes(e.action);
            const kind = later ? postponedKind(e) : DONE_ACTIONS[e.action];
            if (!stage || kind === undefined) return [];
            const followUpOn = later && stage.followUpAt ? kstDateKey(stage.followUpAt) : null;
            const result = STAGE_RESULTS[e.action === "decide" ? `decide:${e.decision}` : e.action];
            return [
              {
                id: dutyId({ customerKey: company.key, kind, target: e.bucketKey, attempt: e.attempt }),
                kind,
                customerKey: company.key,
                companyName: company.name,
                bucketKey: e.bucketKey,
                againOn: followUpOn !== null && followUpOn > ctx.today ? followUpOn : null,
                at: e.at.toISOString(),
                ...(result && { result }),
                undo: stageUndo(e, stage.version, current.outcomes),
              },
            ];
          });
          const handled = current.marks
            .filter((mark) => (mark.state === "done" || mark.state === "later") && kstDateKey(mark.updatedAt) === ctx.today)
            .flatMap((mark) => doneOfMark(company, mark) ?? []);
          const own = rowKeysOf(company.row).flatMap((key) => saves.get(key) ?? []).filter(({ meta }) => isOwnRow(meta, company.row));

          // 할 일 저장 하나가 표시와 단계 기록도 같은 때로 남긴다 — 한 저장은 한 줄이다.
          const traces = [...recorded, ...handled];
          const savedAt = new Set(own.map((save) => save.at));
          const saved = own.map(({ id, at, meta, bucketKey, last }): DoneFact => ({
            id,
            kind: meta.kind,
            customerKey: company.key,
            companyName: company.name,
            bucketKey: bucketKey ?? traces.find((trace) => trace.at === at)?.bucketKey ?? null,
            againOn: traces.find((trace) => trace.at === at)?.againOn ?? null,
            at,
            ...(meta.label && { result: meta.label }),
            ...(meta.talked && { talked: meta.talked }),
            undo: app.viewer?.id === meta.by && last && keptSince(meta, current) ? { by: "duty", version: meta.version } : null,
            ...(meta.admin && { admin: true }),
          }));
          // 같은 할 일을 두 번 저장했으면 늦은 것이 남는다.
          const done = [...traces.filter((trace) => !savedAt.has(trace.at)), ...saved].sort((x, y) => x.at.localeCompare(y.at));
          // 업종·매출 입력과 서류처럼 표시 하나를 함께 쓰는 일은 한 줄이다.
          const shared = new Map(own.flatMap(({ id, meta }) => (meta.before?.mark ? [[id, markRowId(company.key, meta.before.mark.itemKey)] as const] : [])));
          return [company.key, [...new Map(done.map((item) => [shared.get(item.id) ?? item.id, item])).values()]];
        }),
      );
    },
  };
}
