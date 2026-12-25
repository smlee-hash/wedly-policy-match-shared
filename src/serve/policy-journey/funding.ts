/** 작업판이 쓰는 신청 줄(ConsultingFunding). 줄의 모양과 이력은 AI 피드백 카드와 같다. */
import { isUniqueConflict } from "../customer-outcome/failure";
import { changedFirst, type JourneyContext, type SideEffect } from "./action-types";

const HISTORY_LIMIT = 50;
/** 카드의 되돌리기와 같은 글자 — 이 까닭으로 닫힌 줄은 도전 횟수에 세지 않는다. */
const UNDONE_CLOSE_REASON = "결과를 되돌려 닫음";

export interface FundingRow {
  id: string;
  customerKey: string;
  outcomeId: string | null;
  receiptNo: string;
  /** 카드의 서류 목록. */
  docs?: unknown;
  version: number;
  history: unknown;
}

export interface FundingDb {
  consultingFunding: {
    findUnique(args: { where: { id: string } | { outcomeId: string } }): PromiseLike<FundingRow | null>;
    findMany(args: { where: { outcomeId: { in: string[] } } }): PromiseLike<FundingRow[]>;
    create(args: { data: Record<string, unknown> & { customerKey: string; name: string } }): PromiseLike<FundingRow>;
    updateMany(args: { where: { id: string; version: number }; data: Record<string, unknown> }): PromiseLike<{ count: number }>;
  };
}

type FundingSide = Extract<SideEffect, { on: "funding" }>;

export function fundingsOf(db: FundingDb, outcomeIds: string[]): PromiseLike<FundingRow[]> {
  return db.consultingFunding.findMany({ where: { outcomeId: { in: outcomeIds } } });
}

/** 카드의 되돌리기가 `prev` 를 읽는다. 통로에는 요청 번호가 없어 비워 둔다. */
const entry = (ctx: JourneyContext, action: string, extra: { prev?: { receiptNo: string } } = {}) => ({
  at: ctx.now.toISOString(),
  byId: ctx.accountId,
  byName: ctx.actor.name,
  action,
  requestId: "",
  ...extra,
});

async function save(tx: FundingDb, row: FundingRow, data: Record<string, unknown>, added: ReturnType<typeof entry>): Promise<number> {
  const history = [...(Array.isArray(row.history) ? row.history : []), added].slice(-HISTORY_LIMIT);
  const saved = await tx.consultingFunding.updateMany({
    where: { id: row.id, version: row.version },
    data: { ...data, version: row.version + 1, history },
  });
  if (saved.count !== 1) throw changedFirst();
  return row.version + 1;
}

/** 이 성과 줄의 접수 번호를 적는다. 이어진 신청 줄이 없으면 만든다. */
export async function saveReceipt(
  tx: FundingDb,
  input: { outcomeId: string; receiptNo: string; title: string; agency: string },
  ctx: JourneyContext,
): Promise<{ fundingId: string; sides: FundingSide[] }> {
  const { outcomeId, receiptNo, title, agency } = input;
  const row = await tx.consultingFunding.findUnique({ where: { outcomeId } });
  if (row === null) {
    const made = await tx.consultingFunding
      .create({
        data: {
          customerKey: ctx.customer.customerKey,
          name: title,
          agency,
          source: "manual",
          receiptNo,
          outcomeId,
          docs: [],
          docsDoneAt: ctx.now,
          pickedById: ctx.accountId,
          pickedByName: ctx.actor.name,
          pickedAt: ctx.now,
          createdAt: ctx.now,
          history: [entry(ctx, "link")],
        },
      })
      .then(null, (error: unknown) => {
        throw isUniqueConflict(error) ? changedFirst() : error;
      });
    return { fundingId: made.id, sides: [{ on: "funding", id: made.id, version: made.version, before: null }] };
  }
  if (row.receiptNo === receiptNo) return { fundingId: row.id, sides: [] };
  const before = { receiptNo: row.receiptNo };
  const version = await save(tx, row, { receiptNo }, entry(ctx, "receipt", { prev: before }));
  return { fundingId: row.id, sides: [{ on: "funding", id: row.id, version, before }] };
}

/** 그 저장이 만든 줄은 이은 데를 비우고 닫고, 번호만 고친 줄은 앞 번호로 돌리고, 닫은 줄은 다시 열어 잇는다. */
export async function undoFunding(tx: FundingDb, side: FundingSide, ctx: JourneyContext): Promise<void> {
  const row = await tx.consultingFunding.findUnique({ where: { id: side.id } });
  if (row === null || row.version !== side.version) throw changedFirst();
  const data =
    side.closedFrom === undefined
      ? (side.before ?? { outcomeId: null, closedAt: ctx.now, closedReason: UNDONE_CLOSE_REASON })
      : { outcomeId: side.closedFrom, closedAt: null, closedReason: null };
  await save(tx, row, data, entry(ctx, "undo"));
}
