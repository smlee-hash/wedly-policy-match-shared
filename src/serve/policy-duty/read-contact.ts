/**
 * 할 일의 연락 쪽 묶음 여덟(NO.1092) — 통화 · 약속 · 통화에서 읽은 서류 · 안내 차례 · 경보 · 표시 · 오늘 끝낸 일.
 * 표는 구조형으로만 알고 읽기만 한다. 고객마다 묻지 않고 열쇠를 한 번에 읽어 나눈다.
 */
import { createHash } from "node:crypto";

import { fileKeys, parseRequiredDocs, type HeldFile } from "../../engine/required-docs";
import { addDays } from "../policy-deadline/business-days";
import { isRealBizno } from "../policy-deadline/company-files";
import { byCustomerKey } from "../policy-deadline/guide-load";
import type { GuideDayRow, GuideSource } from "../policy-deadline/guide-types";
import { kstDateKey } from "../policy-deadline/kst";
import type { ReadSource } from "../policy-deadline/types";
import type { CallDocFact, CallFact, ContactFact, DoneFact, DutyClock, MarkFact, PromiseFact } from "./facts";
import { customerKeyOfDuty, dutyId, joinKey } from "./id";
import { DUTY_KINDS } from "./kinds";
import { callNote } from "./kinds/fill";
import { DUTY_LIMITS } from "./limits";
import { perLoad, type DutyCompany, type FactReaders, type LoadContext, type SignalRow, type StoredMark } from "./load-context";

/**
 * 통화 하나를 가리키는 칸. customerKey 는 저장된 열쇠 그대로다 — 번호 주인이나 회의록 연결이 바뀌면
 * ERP 시계가 저장 줄의 고객을 옮기고, 누구 통화인지 모르게 되면 비운다. 그래서 읽는 쪽은 다시 가리지 않는다.
 */
interface CallRef {
  sourceKind: string;
  sourceId: string;
  customerKey: string;
}

export interface ContactApp {
  companyFiles: NonNullable<ReadSource["companyFiles"]>;
  /** 그날의 안내 목록(`GuideSource.days`) — 줄 모양 확인은 그 읽기가 한다. */
  days: GuideSource["days"];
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
}

interface EscalationRecord {
  customerKey: string;
  episodeStart: string;
  stage: string;
  sentAt: Date | null;
  createdAt: Date;
}

interface EventRecord {
  id: string;
  journeyId: string;
  customerKey: string;
  bucketKey: string;
  attempt: number;
  at: Date;
  action: string;
  byName: string;
  byUserId: string | null;
  refKind: string | null;
  refId: string | null;
}

type In = { in: string[] };
type Select<T> = { [K in keyof T]-?: true };
interface Table<T, W = { customerKey: In }> {
  findMany(args: { where: W; select: Select<T> }): PromiseLike<T[]>;
}

export interface DutyContactDb {
  consultingPromise: Table<PromiseRecord>;
  consultingCallReading: Table<ReadingRecord>;
  consultingFollowupMark: Table<StoredMarkRow>;
  consultingEscalation: Table<EscalationRecord, { customerKey: In; stage: In; state: In }>;
  consultingPolicyJourneyEvent: Table<EventRecord, { customerKey: In; at: { gte: Date }; action: In }>;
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
  const [draft] = callNote.loose!([call], clock);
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
          readConsultantIds: true,
          completed: true,
          contractDate: true,
          startDate: true,
          firstCallDate: true,
          lastContactDate: true,
          collectSince: true,
        },
      }),
    );
}

export const markFactOf = ({ itemKey, state, until, updatedAt, version }: StoredMarkRow): MarkFact => ({
  key: itemKey,
  state,
  until,
  on: kstDateKey(updatedAt),
  version,
  at: updatedAt.getTime(),
});

type MarkReader = (ctx: LoadContext) => Promise<ReadonlyMap<string, readonly StoredMarkRow[]>>;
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

function contactOf({ signal }: DutyCompany, readings: readonly ReadingRecord[]): ContactFact {
  const days = readings.map((row) => row.calledOn).sort();
  const last = [signal?.lastContactDate, days.at(-1)].flatMap((day) => day ?? []).sort().at(-1) ?? null;
  return { firstOn: signal?.firstCallDate ?? signal?.lastContactDate ?? days[0] ?? null, lastOn: last };
}

function promiseState({ state, markedState, dueDate }: PromiseRecord): PromiseFact["state"] {
  // 사람이 닫은 약속.
  if (markedState) return PROMISE_STATES[markedState] === "kept" ? "kept" : "closed";
  // 모르는 상태는 말없이 닫지 않는다.
  const known = PROMISE_STATES[state] ?? "open";
  return known === "open" && !dueDate ? "no_date" : known;
}

/** 고객이 직접 정한 다음 연락일도 약속이다. */
function withNextContact(promises: PromiseFact[], { loaded, signal }: DutyCompany): PromiseFact[] {
  const { version } = loaded.stateRow;
  // 통화에서 읽은 약속까지 합친 값이면 같은 약속이 두 번 나오거나 직접 정한 날이 가려진다.
  const state = loaded.stateRow.stored ?? loaded.stateRow.state;
  const on = state.nextContact;
  if (!on || promises.some((p) => p.kind === "contact" && p.state === "open" && p.dueOn === on)) return promises;
  const madeOn = state.lastContact ?? startedOnOf(signal) ?? on;
  return [...promises, { id: `next:${on}`, kind: "contact", what: "", madeOn, dueOn: on, dueTime: "", fromOn: null, state: "open", version }];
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

function calledDocs(readings: readonly ReadingRecord[]): CallDocFact[] {
  const docs = readings
    .filter((row) => row.status === "done")
    .flatMap((row) => missingNames(row.missingDocs).map((name) => ({ key: docItemKey(row, name), name, calledOn: row.calledOn })));
  return [...new Map(docs.map((doc) => [doc.key, doc])).values()];
}

/** 말한 서류를 모두 종류로 알아보고, 그 종류의 파일이 통화한 날이나 그 뒤에 올라왔는가. */
function received({ name, calledOn }: CallDocFact, files: readonly HeldFile[], companyName: string): boolean {
  const wanted = parseRequiredDocs(name);
  if (wanted.length === 0 || !wanted.every((doc) => doc.by === "customer" && doc.keys.length > 0)) return false;
  const since = calledOn.replaceAll("-", "");
  const fresh = files
    .filter((file) => !file.system && !file.otherCompany && (file.uploadedYmd || file.docYmd || "") >= since)
    .map((file) => fileKeys(file, companyName));
  return wanted.every((doc) => fresh.some((keys) => doc.keys.some((key) => keys.includes(key))));
}

const biznosOf = (company: DutyCompany): string[] =>
  company.keys.flatMap((key) => (key.startsWith("b:") && isRealBizno(key.slice(2)) ? [key.slice(2)] : []));

function troubleOf({ status, skipWhy, attempts }: ReadingRecord): CallFact["trouble"] | null {
  if (status === "failed" && attempts >= READ_ATTEMPTS) return "read_failed";
  return status === "skipped" && skipWhy === "no_text" ? "no_text" : null;
}

function turnOn({ keys }: DutyCompany, sheet: GuideDayRow | undefined): string | null {
  if (!sheet) return null;
  if (sheet.rows.some((row) => keys.includes(row.key))) return sheet.dateKey;
  return keys.flatMap((key) => sheet.later.find((turn) => turn.key === key)?.on ?? [])[0] ?? null;
}

function alarmOf(rows: readonly EscalationRecord[], lastOn: string | null): { days: number | null; on: string | null } {
  const at = (row: EscalationRecord) => (row.sentAt ?? row.createdAt).getTime();
  const newest = [...rows].sort((a, b) => at(b) - at(a) || ALARM_DAYS[b.stage]! - ALARM_DAYS[a.stage]!)[0];
  // 조용해진 뒤에 연락이 있었으면 그 경보는 끝났다.
  if (!newest || (lastOn !== null && lastOn > newest.episodeStart)) return { days: null, on: null };
  return { days: ALARM_DAYS[newest.stage]!, on: kstDateKey(newest.sentAt ?? newest.createdAt) };
}

function doneOfMark(company: DutyCompany, { itemKey, updatedAt }: StoredMarkRow): DoneFact | null {
  const [head, target] = itemKey.split("|");
  const current = target !== undefined;
  const kind = current ? head! : itemKey.slice(0, itemKey.indexOf(":"));
  if (!(current ? MARK_KINDS : OLD_MARK_KINDS).has(kind)) return null;
  const bucketKey = current ? customerKeyOfDuty(target) : "";
  return {
    id: current ? `${joinKey(company.key)}|${itemKey}` : joinKey(company.key, itemKey),
    kind,
    customerKey: company.key,
    companyName: company.name,
    bucketKey: company.loaded.stages.has(bucketKey) ? bucketKey : null,
    at: updatedAt.toISOString(),
  };
}

export function contactReaders(
  db: DutyContactDb,
  app: ContactApp,
): Pick<FactReaders, "contacts" | "promises" | "callDocs" | "calls" | "turn" | "alarm" | "marks" | "doneToday"> {
  const marks = markReader(db);

  /** 그 고객의 통화 · 메일에서 나온 줄. 시계는 메일의 고객을 옮기지 않아, 주인이 바뀔 수 있는 전화번호로 적힌 메일은 믿지 않는다. */
  async function owned<R extends CallRef>(ctx: LoadContext, read: (keys: string[]) => PromiseLike<R[]>) {
    const keys = keysOf(ctx);
    const rows = await rowsFor(keys, () => read(keys));
    return perCompany(ctx, rows.filter((row) => row.sourceKind !== "email" || !row.customerKey.startsWith("p:")), (own) => own);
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
  const contacts = perLoad(async (ctx) => {
    const read = await readings(ctx);
    return new Map(ctx.companies.map((company) => [company.key, contactOf(company, read.get(company.key)!)]));
  });

  return {
    contacts,

    async promises(ctx) {
      const rows = await owned(ctx, (keys) =>
        db.consultingPromise.findMany({
          where: { customerKey: { in: keys } },
          select: {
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
          },
        }),
      );
      return new Map(
        ctx.companies.map((company) => {
          const promises = rows.get(company.key)!.map((row): PromiseFact => ({
            id: row.id,
            kind: row.kind,
            what: row.what,
            madeOn: row.madeOn,
            dueOn: row.dueDate,
            dueTime: row.dueTime,
            fromOn: row.fromDate,
            state: promiseState(row),
            version: row.version,
          }));
          return [company.key, withNextContact(promises, company)];
        }),
      );
    },

    async callDocs(ctx) {
      const read = await readings(ctx);
      const asked = ctx.companies.map((company) => ({ company, docs: calledDocs(read.get(company.key)!) }));
      const biznos = unique(asked.flatMap(({ company, docs }) => (docs.length > 0 ? biznosOf(company) : [])));
      const files = biznos.length > 0 ? await app.companyFiles(biznos) : new Map<string, HeldFile[]>();
      return new Map(
        asked.map(({ company, docs }) => {
          const held = biznosOf(company).flatMap((bizno) => files.get(bizno) ?? []);
          return [company.key, docs.filter((doc) => !received(doc, held, company.name))];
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
      // 판정 묶음에는 접수 시작일이 없어 다음 접수일은 모른다.
      return new Map(
        ctx.companies.map((company) => [company.key, { on: turnOn(company, sheets.get(company.row.owner)), nextOpenOn: null }]),
      );
    },

    async alarm(ctx) {
      const keys = keysOf(ctx);
      const [rows, last] = await Promise.all([
        rowsFor(keys, () =>
          db.consultingEscalation.findMany({
            where: { customerKey: { in: keys }, stage: { in: Object.keys(ALARM_DAYS) }, state: { in: ALARM_STATES } },
            select: { customerKey: true, episodeStart: true, stage: true, sentAt: true, createdAt: true },
          }),
        ),
        contacts(ctx),
      ]);
      return perCompany(ctx, rows, (own, company) => alarmOf(own, last.get(company.key)!.lastOn));
    },

    async marks(ctx) {
      const marked = await marks(ctx);
      return new Map(ctx.companies.map((company) => [company.key, marked.get(company.key)!.map(markFactOf)]));
    },

    async doneToday(ctx) {
      // 단계 줄이 옛 전화번호 별칭에 남아 있을 수 있어 그 열쇠도 읽고, 줄 번호로 내 것을 가린다.
      const keys = unique(
        ctx.companies.flatMap((company) => [
          ...company.keys,
          ...[...company.loaded.stages.values()].map((stage) => stage.customerKey),
        ]),
      );
      const [marked, events] = await Promise.all([
        marks(ctx),
        rowsFor(keys, () =>
          db.consultingPolicyJourneyEvent.findMany({
            where: {
              customerKey: { in: keys },
              at: { gte: new Date(`${ctx.today}T00:00:00+09:00`) },
              action: { in: [...Object.keys(DONE_ACTIONS), "undo"] },
            },
            select: {
              id: true,
              journeyId: true,
              customerKey: true,
              bucketKey: true,
              attempt: true,
              at: true,
              action: true,
              byName: true,
              byUserId: true,
              refKind: true,
              refId: true,
            },
          }),
        ),
      ]);
      const undone = new Set(events.flatMap((e) => (e.action === "undo" && e.refKind === "event" && e.refId ? [e.refId] : [])));
      const byPerson = events.filter((e) => e.action in DONE_ACTIONS && (e.byUserId || e.byName) && !undone.has(e.id));

      return new Map(
        ctx.companies.map((company) => {
          const stages = new Set([...company.loaded.stages.values()].map((stage) => stage.id));
          const recorded = byPerson
            .filter((e) => stages.has(e.journeyId))
            .map((e): DoneFact => {
              const kind = DONE_ACTIONS[e.action]!;
              return {
                id: dutyId({ customerKey: company.key, kind, target: e.bucketKey, attempt: e.attempt }),
                kind,
                customerKey: company.key,
                companyName: company.name,
                bucketKey: e.bucketKey,
                at: e.at.toISOString(),
              };
            });
          const handled = marked
            .get(company.key)!
            .filter((mark) => mark.state === "done" && kstDateKey(mark.updatedAt) === ctx.today)
            .flatMap((mark) => doneOfMark(company, mark) ?? []);
          // 표시와 기록이 같은 일을 가리키면 한 번만 센다 — 늦은 것이 남는다.
          const done = [...recorded, ...handled].sort((a, b) => a.at.localeCompare(b.at));
          return [company.key, [...new Map(done.map((item) => [item.id, item])).values()]];
        }),
      );
    },
  };
}
