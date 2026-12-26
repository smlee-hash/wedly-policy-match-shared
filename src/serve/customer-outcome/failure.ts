/**
 * NO.1092 탈락 사유 줄 쓰기. 성과 줄 단계를 바꾸는 저장과 같은 거래에서 부른다.
 *
 * 증빙 파일의 주인 확인, 할 일, 신청 줄, 다음 자금은 부르는 쪽에 남는다.
 */
import {
  CustomerOutcomeError,
  isFailureCategory,
  type FailureCategory,
  type FailureChannel,
  type FailureDto,
  type FailureFile,
} from "../../customer-outcome/failure";
import type { OutcomeActor } from "./store";

const HISTORY_LIMIT = 50;

/** 저장된 줄. 앱의 Prisma 줄을 그대로 넘긴다. */
export interface FailureStoredRow {
  id: string;
  outcomeId: string;
  category: string;
  said: string;
  channel: string | null;
  files: unknown;
  notifiedAt: string;
  recordedByName: string;
  whySentAt: string | null;
  replyText: string;
  replyFiles: unknown;
  replyAt: string | null;
  againSentAt: string | null;
  version: number;
  history: unknown;
}

export interface FailureDb {
  customerOutcomeFailure: {
    findUnique(args: { where: { outcomeId: string } }): PromiseLike<FailureStoredRow | null>;
    create(args: { data: Record<string, unknown> & { outcomeId: string; category: string } }): PromiseLike<{ version: number }>;
    updateMany(args: { where: { id: string; version: number }; data: Record<string, unknown> }): PromiseLike<{ count: number }>;
  };
}

type HistoryEntry = {
  at: string;
  byId: string;
  byName: string;
  action: string;
  requestId: string;
  /** 되돌릴 때 다시 넣을 앞 값 */
  prev?: Record<string, string | null>;
  /** 그 저장에서 함께 만든 다음 자금 줄 */
  nextFundingId?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
export const isUniqueConflict = (error: unknown): boolean => isRecord(error) && error.code === "P2002";
const changedElsewhere = () => new CustomerOutcomeError(409, "CONFLICT", "다른 화면에서 먼저 저장했습니다. 새로 고친 뒤 다시 저장해 주세요.");

function historyOf(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((row) => ({
    at: str(row.at),
    byId: str(row.byId),
    byName: str(row.byName),
    action: str(row.action),
    requestId: str(row.requestId),
    ...(isRecord(row.prev)
      ? { prev: Object.fromEntries(Object.entries(row.prev).map(([key, item]) => [key, strOrNull(item)])) }
      : {}),
    ...(typeof row.nextFundingId === "string" ? { nextFundingId: row.nextFundingId } : {}),
  }));
}

const appendHistory = (raw: unknown, entry: HistoryEntry): HistoryEntry[] => [...historyOf(raw), entry].slice(-HISTORY_LIMIT);

export function failureFilesOf(value: unknown): FailureFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((row) => ({ uploadId: str(row.uploadId), fileName: str(row.fileName) }));
}

const channelOf = (value: string | null): FailureChannel | null =>
  value === "phone" || value === "text" || value === "paper" ? value : null;

export function toFailureDto(row: Omit<FailureStoredRow, "id" | "history">): FailureDto {
  return {
    outcomeId: row.outcomeId,
    category: isFailureCategory(row.category) ? row.category : "other",
    said: row.said,
    channel: channelOf(row.channel),
    files: failureFilesOf(row.files),
    notifiedAt: row.notifiedAt,
    recordedByName: row.recordedByName,
    whySentAt: row.whySentAt,
    replyText: row.replyText,
    replyFiles: failureFilesOf(row.replyFiles),
    replyAt: row.replyAt,
    againSentAt: row.againSentAt,
    version: row.version,
  };
}

/** 사유 줄이 없으면 만들고 있으면 고친다. 다시 요청한 기록(보낸 날·기관 답)은 남긴다. */
export async function writeFailure(
  db: FailureDb,
  input: {
    outcomeId: string;
    reason: { category: FailureCategory; said: string; channel: FailureChannel | null };
    /** renew — 새로 통보받은 결과면 적힌 날도 바꾼다. 이유만 고칠 때는 처음 날짜를 둔다 */
    notified: { date: string; renew: boolean };
    /** 주인 확인을 마친 목록 */
    files: FailureFile[];
    actor: OutcomeActor;
    at: Date;
    /** 되돌리기가 이 저장의 이력을 찾는 열쇠 */
    requestId: string;
    /** 부르는 쪽이 읽은 판 번호(줄이 없었으면 0). 그 뒤 바뀌었으면 저장하지 않는다 */
    expected?: number;
  },
): Promise<{ created: boolean; version: number }> {
  const { outcomeId, reason, notified, files, actor, at, requestId, expected } = input;
  const existing = await db.customerOutcomeFailure.findUnique({ where: { outcomeId } });
  if (expected !== undefined && expected !== (existing?.version ?? 0)) throw changedElsewhere();
  const data = {
    category: reason.category,
    said: reason.said,
    channel: reason.channel,
    files,
    recordedById: actor.id,
    recordedByName: actor.name,
  };
  const entry = (action: string, prev?: HistoryEntry["prev"]): HistoryEntry => ({
    at: at.toISOString(),
    byId: actor.id,
    byName: actor.name,
    action,
    requestId,
    ...(prev ? { prev } : {}),
  });
  if (!existing) {
    try {
      const made = await db.customerOutcomeFailure.create({
        data: { ...data, outcomeId, notifiedAt: notified.date, replyText: "", replyFiles: [], history: [entry("create")] },
      });
      return { created: true, version: made.version };
    } catch (error) {
      throw isUniqueConflict(error) ? changedElsewhere() : error;
    }
  }
  const prev = { category: existing.category, said: existing.said, notifiedAt: existing.notifiedAt };
  const saved = await db.customerOutcomeFailure.updateMany({
    where: { id: existing.id, version: existing.version },
    data: {
      ...data,
      ...(notified.renew ? { notifiedAt: notified.date } : {}),
      version: existing.version + 1,
      history: appendHistory(existing.history, entry("update", prev)),
    },
  });
  if (saved.count !== 1) throw changedElsewhere();
  return { created: false, version: existing.version + 1 };
}
