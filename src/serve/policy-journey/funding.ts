/** 작업판이 쓰는 신청 줄(ConsultingFunding). 줄의 모양과 이력은 AI 피드백 카드와 같다. */
import { isUniqueConflict } from "../customer-outcome/failure";
import { ownKeysOf } from "../policy-deadline/guide-load";
import { changedFirst, type JourneyContext, type SideEffect } from "./action-types";
import { squash } from "./linked";

const HISTORY_LIMIT = 50;
/** 카드의 되돌리기와 같은 글자 — 이 까닭으로 닫힌 줄은 도전 횟수에 세지 않는다. */
const UNDONE_CLOSE_REASON = "결과를 되돌려 닫음";

export interface FundingRow {
  id: string;
  customerKey: string;
  name: string;
  outcomeId: string | null;
  receiptNo: string;
  /** 카드의 서류 목록. */
  docs?: unknown;
  version: number;
  history: unknown;
}

type LinkedRows = { outcomeId: { in: string[] } };
type WaitingRows = { customerKey: { in: string[] }; outcomeId: null; closedAt: null };

export interface FundingDb {
  consultingFunding: {
    findUnique(args: { where: { id: string } | { outcomeId: string } }): PromiseLike<FundingRow | null>;
    findMany(args: { where: LinkedRows | WaitingRows }): PromiseLike<FundingRow[]>;
    create(args: { data: Record<string, unknown> & { customerKey: string; name: string } }): PromiseLike<FundingRow>;
    updateMany(args: { where: { id: string; version: number }; data: Record<string, unknown> }): PromiseLike<{ count: number }>;
  };
}

type FundingSide = Extract<SideEffect, { on: "funding" }>;

export function fundingsOf(db: FundingDb, outcomeIds: string[]): PromiseLike<FundingRow[]> {
  return db.consultingFunding.findMany({ where: { outcomeId: { in: outcomeIds } } });
}

/** 카드의 되돌리기와 할 일 맞추기가 `prev` 를 읽는다. 통로에는 요청 번호가 없어 비워 둔다. */
const entry = (ctx: JourneyContext, action: string, extra: { prev?: { receiptNo: string } | { outcomeId: string } } = {}) => ({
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

/** 카드에서 골라 두고 아직 접수를 적지 않은 이 정책의 신청 줄. 이름이 같은 줄이 둘이면 어느 것인지 몰라 고르지 않는다. */
async function waitingRow(tx: FundingDb, title: string, ctx: JourneyContext): Promise<FundingRow | null> {
  const rows = await tx.consultingFunding.findMany({ where: { customerKey: { in: ownKeysOf(ctx.customer) }, outcomeId: null, closedAt: null } });
  const [row = null, second] = rows.filter(({ name }) => squash(name) === squash(title));
  return second ? null : row;
}

/** 이 성과 줄의 신청 줄에 접수를 적는다. 이어진 줄이 없으면 카드에서 기다리던 줄을 잇고, 그것도 없으면 번호가 있을 때만 만든다. */
export async function saveReceipt(
  tx: FundingDb,
  input: { outcomeId: string; receiptNo: string; title: string; agency: string },
  ctx: JourneyContext,
): Promise<{ fundingId: string | null; sides: FundingSide[] }> {
  const { outcomeId, receiptNo, title, agency } = input;
  const linked = await tx.consultingFunding.findUnique({ where: { outcomeId } });
  const row = linked ?? (await waitingRow(tx, title, ctx));
  if (row === null) {
    if (!receiptNo) return { fundingId: null, sides: [] };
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
  const prev = { receiptNo: row.receiptNo };
  const written = receiptNo || row.receiptNo;
  if (linked === null) {
    // 카드의 접수 저장과 같은 이름으로 남겨야 카드에서도 되돌릴 수 있다.
    const version = await save(tx, row, { outcomeId, receiptNo: written }, entry(ctx, "applied", { prev }));
    return { fundingId: row.id, sides: [{ on: "funding", id: row.id, version, before: { ...prev, outcomeId: null } }] };
  }
  if (row.receiptNo === written) return { fundingId: row.id, sides: [] };
  const version = await save(tx, row, { receiptNo: written }, entry(ctx, "receipt", { prev }));
  return { fundingId: row.id, sides: [{ on: "funding", id: row.id, version, before: prev }] };
}

/** 그 저장이 만든 줄은 이은 데를 비우고 닫고, 번호를 고치거나 이은 줄은 앞 값으로 돌리고, 닫은 줄은 다시 열어 잇는다. */
export async function undoFunding(tx: FundingDb, side: FundingSide, ctx: JourneyContext): Promise<void> {
  const row = await tx.consultingFunding.findUnique({ where: { id: side.id } });
  if (row === null || row.version !== side.version) throw changedFirst();
  const data =
    side.closedFrom === undefined
      ? (side.before ?? { outcomeId: null, closedAt: ctx.now, closedReason: UNDONE_CLOSE_REASON })
      : { outcomeId: side.closedFrom, closedAt: null, closedReason: null };
  // 이음이 끊긴 줄은 어느 신청에서 풀렸는지 여기에만 남는다.
  const prev = data.outcomeId === null && row.outcomeId !== null ? { outcomeId: row.outcomeId } : null;
  await save(tx, row, data, entry(ctx, "undo", prev === null ? {} : { prev }));
}
