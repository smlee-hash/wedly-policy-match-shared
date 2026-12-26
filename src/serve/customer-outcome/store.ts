/**
 * NO.1092 고객사 성과 줄을 쓰고 읽는 한 벌. ERP 와 컨설턴트 앱이 함께 쓴다.
 *
 * 권한 검사는 부르는 쪽(API)이 한다 — 줄을 고칠 때는 요청 몸이 아니라 저장된 줄의 customerKey 로 검사한다.
 * 정산 반영과 종류 제한도 부르는 쪽에 남는다.
 */
import { CustomerOutcomeError } from "../../customer-outcome/failure";
import {
  OUTCOME_KINDS,
  OUTCOME_STAGES,
  isValidDate,
  validateOutcomeInput,
  type OutcomeKind,
  type OutcomeLine,
  type OutcomeStage,
} from "../../customer-outcome/judgment";
import type { OutcomeApp, OutcomeDto, OutcomeFields, OutcomeFile } from "../../customer-outcome/types";

export { CustomerOutcomeError };

export interface OutcomeActor {
  id: string;
  name: string;
  app: OutcomeApp;
}

/** 이 성과 줄이 어느 정책 줄의 것인지. 화면이 보낸 몸이 아니라 통로가 확인해 넘긴다. */
export interface OutcomeLink {
  bucketKey: string;
  bucketAttempt: number;
}

/** 저장된 줄. 앱의 Prisma 줄을 그대로 넘긴다. */
export interface OutcomeStoredRow {
  id: string;
  customerKey: string;
  companyName: string;
  kind: string;
  policyName: string;
  stage: string;
  appliedAt: string | null;
  selectedAt: string | null;
  guaranteedAt: string | null;
  receivedAt: string | null;
  failedAt: string | null;
  amount: bigint | null;
  files: unknown;
  memo: string;
  needsReview: boolean;
  source: string;
  createdAt: Date;
  updatedAt: Date;
  createdByName: string;
  createdApp: string;
  updatedByName: string;
  updatedApp: string;
  version: number;
  deletedAt: Date | null;
  history: unknown;
  bucketKey: string | null;
  bucketAttempt: number | null;
}

export interface OutcomeListDb {
  customerOutcome: {
    findMany(args: {
      where: { customerKey: { in: string[] }; deletedAt: null };
      orderBy: ({ createdAt: "asc" } | { id: "asc" })[];
    }): PromiseLike<Parameters<typeof toOutcomeDto>[0][]>;
  };
}

export interface OutcomeOwnerDb {
  customerOutcome: {
    findUnique(args: {
      where: { id: string };
      select: { customerKey: true; kind: true; stage: true; deletedAt: true };
    }): PromiseLike<{ customerKey: string; kind: string; stage: string; deletedAt: Date | null } | null>;
  };
}

export interface OutcomeDb {
  customerOutcome: {
    findUnique(args: { where: { id: string } }): PromiseLike<OutcomeStoredRow | null>;
    findUniqueOrThrow(args: { where: { id: string } }): PromiseLike<OutcomeStoredRow>;
    create(args: { data: Record<string, unknown> & { customerKey: string; kind: string; stage: string } }): PromiseLike<OutcomeStoredRow>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): PromiseLike<{ count: number }>;
  };
  upload: { count(args: { where: { id: { in: string[] } } }): PromiseLike<number> };
}

function fail(status: number, code: string, message: string): never {
  throw new CustomerOutcomeError(status, code, message);
}

const DATE_FIELDS = ["appliedAt", "selectedAt", "guaranteedAt", "receivedAt", "failedAt"] as const;
const HISTORY_LIMIT = 200;
const FAILURE_HISTORY_LIMIT = 50;
const MAX_FILES = 20;
const MAX_POLICY_NAME = 200;
const MAX_MEMO = 2000;

/** 저장된 JSON 목록을 읽는다. 목록이 아니면 빈 목록. */
function jsonList<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

type HistoryEntry = {
  at: string;
  byId: string;
  byName: string;
  app: OutcomeApp;
  action: "create" | "update" | "delete" | "confirm" | "restore";
  changes?: Record<string, { from: unknown; to: unknown }>;
};

const STAGE_MESSAGE = "「보증 완료」는 정책자금·보증 종류에만 있습니다.";
const RECEIVED_MESSAGE = "「수령 완료」는 수령 날짜와 금액을 넣어야 저장됩니다.";

function text(value: unknown, max: number, label: string): string {
  if (value == null) return "";
  if (typeof value !== "string") fail(400, "VALIDATION", `${label} 값이 올바르지 않습니다.`);
  const v = value.trim();
  if (v.length > max) fail(400, "VALIDATION", `${label}은(는) ${max}자까지 넣을 수 있습니다.`);
  return v;
}

function dateOrNull(value: unknown, label: string): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !isValidDate(value)) fail(400, "VALIDATION", `${label}는 YYYY-MM-DD 날짜여야 합니다.`);
  return value;
}

/** 원 단위 정수. 쉼표가 든 글자도 받는다. 빈 값은 null. */
export function amountOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "string" ? Number(value.replace(/[,\s]/g, "")) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) {
    fail(400, "VALIDATION", "금액은 0 이상의 원 단위 숫자여야 합니다.");
  }
  return n;
}

function filesOf(value: unknown): OutcomeFile[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_FILES) fail(400, "VALIDATION", `증빙 파일은 ${MAX_FILES}개까지 붙일 수 있습니다.`);
  return value.map((f) => {
    const id = (f as { id?: unknown })?.id;
    const name = (f as { name?: unknown })?.name;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(id) || typeof name !== "string" || name.length > 255) {
      fail(400, "VALIDATION", "증빙 파일 정보가 올바르지 않습니다.");
    }
    return { id, name: name.trim() || "파일" };
  });
}

const DATE_LABEL: Record<(typeof DATE_FIELDS)[number], string> = {
  appliedAt: "신청 날짜",
  selectedAt: "선정·승인 날짜",
  guaranteedAt: "보증 완료 날짜",
  receivedAt: "수령 날짜",
  failedAt: "안 됨 날짜",
};

/** 요청 몸(전체 또는 일부)을 앞 값 위에 얹어 검사한다. 통과하면 저장할 칸 전체를 돌려준다. */
export function parseOutcomeFields(body: Record<string, unknown>, base?: OutcomeFields): OutcomeFields {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  const kind = has("kind") ? body.kind : base?.kind;
  const stage = has("stage") ? body.stage : base?.stage;
  if (typeof kind !== "string" || !(OUTCOME_KINDS as readonly string[]).includes(kind)) {
    fail(400, "VALIDATION", "종류를 골라 주세요.");
  }
  if (typeof stage !== "string" || !(OUTCOME_STAGES as readonly string[]).includes(stage)) {
    fail(400, "VALIDATION", "단계를 골라 주세요.");
  }
  const fields: OutcomeFields = {
    kind: kind as OutcomeKind,
    stage: stage as OutcomeStage,
    policyName: has("policyName") ? text(body.policyName, MAX_POLICY_NAME, "정책명") : base?.policyName ?? "",
    appliedAt: base?.appliedAt ?? null,
    selectedAt: base?.selectedAt ?? null,
    guaranteedAt: base?.guaranteedAt ?? null,
    receivedAt: base?.receivedAt ?? null,
    // 안 됨에서 벗어나면 옛 안 됨 날짜가 따라가지 않게 비운다. 몸에 보낸 값이 있으면 아래에서 덮는다.
    failedAt: base?.stage === "failed" && stage !== "failed" ? null : base?.failedAt ?? null,
    amount: has("amount") ? amountOrNull(body.amount) : base?.amount ?? null,
    files: has("files") ? filesOf(body.files) : base?.files ?? [],
    memo: has("memo") ? text(body.memo, MAX_MEMO, "메모") : base?.memo ?? "",
  };
  for (const f of DATE_FIELDS) if (has(f)) fields[f] = dateOrNull(body[f], DATE_LABEL[f]);
  const bad = validateOutcomeInput(fields);
  if (bad.includes("stage")) fail(400, "VALIDATION", STAGE_MESSAGE);
  if (bad.length) fail(400, "VALIDATION", fields.stage === "received" ? RECEIVED_MESSAGE : "날짜·금액 값이 올바르지 않습니다.");
  return fields;
}

type DtoRow = Omit<OutcomeStoredRow, "deletedAt" | "history" | "bucketKey" | "bucketAttempt">;

function fieldsOf(row: DtoRow): OutcomeFields {
  return {
    kind: row.kind as OutcomeKind,
    policyName: row.policyName,
    stage: row.stage as OutcomeStage,
    appliedAt: row.appliedAt,
    selectedAt: row.selectedAt,
    guaranteedAt: row.guaranteedAt,
    receivedAt: row.receivedAt,
    failedAt: row.failedAt,
    amount: row.amount == null ? null : Number(row.amount),
    files: jsonList<OutcomeFile>(row.files),
    memo: row.memo,
  };
}

export function toOutcomeDto(row: DtoRow): OutcomeDto {
  return {
    ...fieldsOf(row),
    id: row.id,
    customerKey: row.customerKey,
    companyName: row.companyName,
    needsReview: row.needsReview,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdByName: row.createdByName,
    createdApp: row.createdApp,
    updatedByName: row.updatedByName,
    updatedApp: row.updatedApp,
    version: row.version,
  };
}

/** 판단 계산에 넘기는 모양. */
export function toOutcomeLine(dto: OutcomeDto): OutcomeLine {
  return { ...dto, deletedAt: null };
}

type Changes = Record<string, { from: unknown; to: unknown }>;

function diff(before: object, after: object): Changes {
  const changes: Changes = {};
  for (const [k, to] of Object.entries(after)) {
    const from = (before as Record<string, unknown>)[k];
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[k] = { from, to };
  }
  return changes;
}

function appendHistory(raw: unknown, entry: HistoryEntry): HistoryEntry[] {
  return [...jsonList<HistoryEntry>(raw), entry].slice(-HISTORY_LIMIT);
}

function entry(actor: OutcomeActor, action: HistoryEntry["action"], changes?: Changes): HistoryEntry {
  return { at: new Date().toISOString(), byId: actor.id, byName: actor.name, app: actor.app, action, ...(changes ? { changes } : {}) };
}

/** 새로 붙인 증빙만 실제 올린 파일인지 본다. 이미 붙어 있던 파일은 그대로 둔다. */
async function assertFilesExist(files: OutcomeFile[], keep: OutcomeFile[], db: OutcomeDb) {
  const kept = new Set(keep.map((f) => f.id));
  const added = [...new Set(files.map((f) => f.id).filter((id) => !kept.has(id)))];
  if (!added.length) return;
  const found = await db.upload.count({ where: { id: { in: added } } });
  if (found !== added.length) fail(400, "VALIDATION", "올리지 않은 증빙 파일이 섞여 있습니다. 파일을 다시 올려 주세요.");
}

function dbData(fields: OutcomeFields) {
  return { ...fields, amount: fields.amount == null ? null : BigInt(fields.amount) };
}

/** 본문이 아니라 따로 받은 값만 두 칸에 쓴다. */
const linkData = (link: OutcomeLink | null | undefined) => (link ? { bucketKey: link.bucketKey, bucketAttempt: link.bucketAttempt } : {});

const updatedBy = (actor: OutcomeActor) => ({ updatedById: actor.id, updatedByName: actor.name, updatedApp: actor.app });

export async function listOutcomes(db: OutcomeListDb, customerKeys: string[]): Promise<OutcomeDto[]> {
  if (!customerKeys.length) return [];
  const rows = await db.customerOutcome.findMany({
    where: { customerKey: { in: customerKeys }, deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(toOutcomeDto);
}

/** 권한 검사용 — 지운 줄은 없는 줄과 같다. */
export async function findOutcomeOwner(db: OutcomeOwnerDb, id: string): Promise<{ customerKey: string; kind: string; stage: string } | null> {
  const row = await db.customerOutcome.findUnique({ where: { id }, select: { customerKey: true, kind: true, stage: true, deletedAt: true } });
  return row && !row.deletedAt ? { customerKey: row.customerKey, kind: row.kind, stage: row.stage } : null;
}

export async function createOutcome(
  db: OutcomeDb,
  input: { customerKey: string; companyName: string; body: Record<string, unknown>; actor: OutcomeActor; link?: OutcomeLink | null },
): Promise<OutcomeDto> {
  const fields = parseOutcomeFields(input.body);
  await assertFilesExist(fields.files, [], db);
  const row = await db.customerOutcome.create({
    data: {
      ...dbData(fields),
      ...linkData(input.link),
      customerKey: input.customerKey,
      companyName: input.companyName.trim().slice(0, 200),
      createdById: input.actor.id,
      createdByName: input.actor.name,
      createdApp: input.actor.app,
      ...updatedBy(input.actor),
      history: [entry(input.actor, "create")],
    },
  });
  return toOutcomeDto(row);
}

function expectVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) fail(400, "VALIDATION", "version 값이 필요합니다.");
  return value;
}

const CONFLICT_MESSAGE = "다른 사람이 먼저 고쳤습니다. 새로 고친 뒤 다시 저장해 주세요.";

async function loadRow(db: OutcomeDb, id: string): Promise<OutcomeStoredRow> {
  const row = await db.customerOutcome.findUnique({ where: { id } });
  if (!row) fail(404, "NOT_FOUND", "성과 줄을 찾을 수 없습니다.");
  return row;
}

async function loadLive(db: OutcomeDb, id: string): Promise<OutcomeStoredRow> {
  const row = await loadRow(db, id);
  if (row.deletedAt) fail(404, "NOT_FOUND", "성과 줄을 찾을 수 없습니다.");
  return row;
}

async function writeIfVersion(
  db: OutcomeDb,
  row: OutcomeStoredRow,
  version: number,
  data: Record<string, unknown>,
  deletedAt: null | { not: null } = null,
): Promise<OutcomeDto> {
  const done = await db.customerOutcome.updateMany({
    where: { id: row.id, customerKey: row.customerKey, version, deletedAt },
    data: { ...data, version: { increment: 1 } },
  });
  if (done.count !== 1) fail(409, "CONFLICT", CONFLICT_MESSAGE);
  return toOutcomeDto(await db.customerOutcome.findUniqueOrThrow({ where: { id: row.id } }));
}

/** customerKey·출처·확인 여부는 이 길로 바꾸지 못한다(확인은 confirmOutcome). */
export async function updateOutcome(
  db: OutcomeDb,
  id: string,
  body: Record<string, unknown>,
  actor: OutcomeActor,
  link?: OutcomeLink | null,
): Promise<OutcomeDto> {
  const version = expectVersion(body.version);
  const row = await loadLive(db, id);
  if (row.version !== version) fail(409, "CONFLICT", CONFLICT_MESSAGE);
  if ("customerKey" in body && body.customerKey !== row.customerKey) fail(400, "VALIDATION", "다른 업체로 옮길 수 없습니다.");
  const before = fieldsOf(row);
  const after = parseOutcomeFields(body, before);
  const changes = diff({ ...before, bucketKey: row.bucketKey, bucketAttempt: row.bucketAttempt }, { ...after, ...linkData(link) });
  if (!Object.keys(changes).length) return toOutcomeDto(row);
  await assertFilesExist(after.files, before.files, db);
  return writeIfVersion(db, row, version, {
    ...dbData(after),
    ...linkData(link),
    ...updatedBy(actor),
    history: appendHistory(row.history, entry(actor, "update", changes)),
  });
}

/** 「확인 필요」 후보를 성과로 센다. 수령 완료면 날짜·금액이 채워져 있어야 한다. */
export async function confirmOutcome(db: OutcomeDb, id: string, body: Record<string, unknown>, actor: OutcomeActor): Promise<OutcomeDto> {
  const version = expectVersion(body.version);
  const row = await loadLive(db, id);
  if (!row.needsReview) return toOutcomeDto(row);
  parseOutcomeFields({}, fieldsOf(row));
  return writeIfVersion(db, row, version, {
    needsReview: false,
    ...updatedBy(actor),
    history: appendHistory(row.history, entry(actor, "confirm")),
  });
}

/** 지우기 = 숨김. 줄과 기록은 남는다. */
export async function deleteOutcome(db: OutcomeDb, id: string, body: Record<string, unknown>, actor: OutcomeActor): Promise<void> {
  const version = expectVersion(body.version);
  const row = await loadLive(db, id);
  await writeIfVersion(db, row, version, {
    deletedAt: new Date(),
    ...updatedBy(actor),
    history: appendHistory(row.history, entry(actor, "delete")),
  });
}

/** 지운 줄을 되살린다. */
export async function restoreOutcome(db: OutcomeDb, id: string, version: number, actor: OutcomeActor): Promise<OutcomeDto> {
  expectVersion(version);
  const row = await loadRow(db, id);
  // 지우지 않은 줄과 어긋난 판 번호는 저장 조건에 안 맞아 409 가 된다.
  return writeIfVersion(
    db,
    row,
    version,
    { deletedAt: null, ...updatedBy(actor), history: appendHistory(row.history, entry(actor, "restore")) },
    { not: null },
  );
}

/** 저장 직후의 판 번호 그대로일 때만 앞 값을 다시 적는다. 앞 값의 금액은 글자다. */
export async function restoreOutcomeFields(
  db: OutcomeDb,
  id: string,
  version: number,
  before: Readonly<Record<string, unknown>>,
  actor: OutcomeActor,
): Promise<OutcomeDto> {
  const row = await loadRow(db, id);
  const amount = before.amount == null ? null : Number(before.amount);
  const restored = "amount" in before ? { ...before, amount } : before;
  const changes = diff({ ...fieldsOf(row), bucketKey: row.bucketKey, bucketAttempt: row.bucketAttempt }, restored);
  return writeIfVersion(db, row, version, {
    ...restored,
    ...(amount === null ? {} : { amount: BigInt(amount) }),
    ...updatedBy(actor),
    history: appendHistory(row.history, entry(actor, "update", changes)),
  });
}

/** 정책 건과 잇는 두 칸만 쓴다. 덜 채워진 옛 줄도 이어지게 다른 칸은 검사하지 않는다. */
export async function linkOutcome(db: OutcomeDb, id: string, version: number, link: OutcomeLink, actor: OutcomeActor): Promise<OutcomeDto> {
  return restoreOutcomeFields(db, id, version, { ...link }, actor);
}

/** 정책 건과 이은 두 칸만 비운다. */
export async function unlinkOutcome(db: OutcomeDb, id: string, version: number, actor: OutcomeActor): Promise<OutcomeDto> {
  return restoreOutcomeFields(db, id, version, { bucketKey: null, bucketAttempt: null }, actor);
}

export interface FailureUndoDb {
  customerOutcomeFailure: {
    findUnique(args: { where: { outcomeId: string } }): PromiseLike<{ id: string; history: unknown } | null>;
    updateMany(args: { where: { id: string; version: number }; data: Record<string, unknown> }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: { outcomeId: string; version: number } }): PromiseLike<{ count: number }>;
  };
}

/** 탈락 사유 되돌리기. `before` 가 null 이면 그 저장이 처음 만든 줄이라 거둔다. */
export async function undoFailure(
  db: FailureUndoDb,
  side: { outcomeId: string; version: number; before: Readonly<Record<string, unknown>> | null },
  actor: OutcomeActor,
): Promise<void> {
  const { outcomeId, version, before } = side;
  let done = { count: 0 };
  if (before === null) {
    done = await db.customerOutcomeFailure.deleteMany({ where: { outcomeId, version } });
  } else {
    const row = await db.customerOutcomeFailure.findUnique({ where: { outcomeId } });
    if (row) {
      const undone = { at: new Date().toISOString(), byId: actor.id, byName: actor.name, action: "undo", requestId: "" };
      done = await db.customerOutcomeFailure.updateMany({
        where: { id: row.id, version },
        data: { ...before, version: version + 1, history: [...jsonList(row.history), undone].slice(-FAILURE_HISTORY_LIMIT) },
      });
    }
  }
  if (done.count !== 1) fail(409, "CONFLICT", CONFLICT_MESSAGE);
}
