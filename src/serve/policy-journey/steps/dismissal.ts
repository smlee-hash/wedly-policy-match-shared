/** 「해당 없음」 표시. 단계와 함께 남기거나 거둔다 — 어긋나면 오늘 안내와 새벽 맞춤이 단계를 다시 뒤집는다. */
import { ownKeysOf } from "../../policy-deadline/guide-load";
import type { DismissReason } from "../../policy-deadline/types";
import type { JourneyContext, SideEffect } from "../action-types";

interface DismissFields {
  reason: string;
  byUserId: string | null;
  byName: string;
  createdAt: Date;
}
type DismissRow = DismissFields & { customerKey: string; bucketKey: string };

export interface DismissDb {
  policyDeadlineDismiss: {
    findMany(args: { where: { customerKey: { in: string[] }; bucketKey: string } }): PromiseLike<DismissRow[]>;
    deleteMany(args: { where: { customerKey: { in: string[] }; bucketKey: string } }): PromiseLike<unknown>;
    create(args: { data: DismissRow }): PromiseLike<unknown>;
  };
}

type Place = { customer: JourneyContext["customer"]; bucketKey: string };
type SavedDismissal = Extract<SideEffect, { on: "dismiss" }>;

/** 사유가 null 이면 표시를 거둔다. 바뀐 것이 없으면 빈 목록. */
export async function setDismissal(
  tx: DismissDb,
  found: { row: { goneAt: Date | null } | null; journey: { bucketKey: string } },
  reason: DismissReason | null,
  ctx: Pick<JourneyContext, "customer" | "actor" | "now">,
): Promise<SavedDismissal[]> {
  const { customer, actor, now } = ctx;
  // 전화번호 열쇠는 다른 업체와 같이 쓸 수 있고 이 표에는 상호 칸이 없다. 누구의 표시인지 알 수 없어 남기지도 거두지도 않는다.
  if (customer.customerKey.startsWith("p:")) return [];
  // 맞는 정책 목록에서 이미 빠진 정책에는 표시할 줄이 없다.
  if (reason !== null && (found.row?.goneAt ?? null) !== null) return [];
  const next = reason === null ? null : { reason, byUserId: actor.erpUserId, byName: actor.name, createdAt: now };
  const before = await replaceDismissal(tx, { customer, bucketKey: found.journey.bucketKey }, next);
  if (before === null && next === null) return [];
  return [{ on: "dismiss", before: before && { ...before, createdAt: before.createdAt.toISOString() } }];
}

/** 되돌릴 때 저장하기 전 표시로 돌린다. */
export async function restoreDismissal(tx: DismissDb, place: Place, { before }: SavedDismissal): Promise<void> {
  await replaceDismissal(tx, place, before && { ...before, createdAt: new Date(before.createdAt) });
}

async function replaceDismissal(tx: DismissDb, { customer, bucketKey }: Place, next: DismissFields | null): Promise<DismissFields | null> {
  const keys = ownKeysOf(customer);
  const where = { customerKey: { in: keys }, bucketKey };
  const rows = await tx.policyDeadlineDismiss.findMany({ where });
  const old = rows.sort((a, b) => keys.indexOf(a.customerKey) - keys.indexOf(b.customerKey))[0];
  if (old) await tx.policyDeadlineDismiss.deleteMany({ where });
  if (next) await tx.policyDeadlineDismiss.create({ data: { customerKey: customer.customerKey, bucketKey, ...next } });
  return old ? { reason: old.reason, byUserId: old.byUserId, byName: old.byName, createdAt: old.createdAt } : null;
}
