/**
 * 성과와 이어지지 않은 정산 차수와 고용지원금 정산(NO.1092) — 이미 받은 돈을 몰라 또 청구하라고 하지 않으려고 읽는다.
 * 확실한 짝만 낸다. 잘못 닫으면 받을 돈을 놓친다.
 */
import { parseLaborSettlements, parseLegacySettlements } from "../../customer-outcome/dashboard-view";
import { MATCH_DAYS } from "../../customer-outcome/fee-invoices";
import { daysBetween, isValidDate } from "../../customer-outcome/judgment";
import { toDateKey, toTierArray } from "../../customer-outcome/value-parse";
import { kstDateKey } from "../policy-deadline/kst";
import type { TierFee } from "./fee-money";

/** 정산 차수가 든 칸 하나. */
export interface SheetRow {
  id: string;
  tiers: unknown;
  updatedAt: Date;
}

export interface LooseTier {
  from: "policy" | "labor";
  rowId: string;
  tierId: string;
  amount: number | null;
  receivedOn: string | null;
  paidOn: string | null;
  dueOn: string | null;
  fee: TierFee;
}

export interface Sheet {
  tiers: LooseTier[];
  /** 성공보수를 받았다고 적힌 날들 — 금액 · 수령일이 빈 차수의 것도 있다. */
  paidDays: string[];
}

/** 줄을 마지막으로 고친 날보다 뒤의 날짜는 미리 적은 것이다. 그날이 지나도 사람이 확인하기 전에는 받은 돈이 아니다. */
export function feeDayOf(value: unknown, updatedAt: Date): { paidOn: string | null; dueOn: string | null } {
  const on = toDateKey(value);
  return on !== null && on <= kstDateKey(updatedAt) ? { paidOn: on, dueOn: null } : { paidOn: null, dueOn: on };
}

/** 비어 있지 않은데 못 푸는 값은 던진다 — 빈 정산으로 읽으면 받은 적이 없다고 답한다. */
function tierList(raw: unknown): unknown[] {
  const saved: unknown = typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : []) : (raw ?? []);
  if (typeof saved !== "object" || saved === null) throw new Error("정산 차수 모양이 맞지 않습니다");
  return toTierArray(saved);
}

const paidDaysOf = (days: (string | null)[]): string[] => days.filter((day): day is string => day !== null);

export function readSheets(policy: readonly SheetRow[], labor: readonly SheetRow[]): Sheet {
  const tiers: LooseTier[] = [];
  const paidDays: string[] = [];
  for (const row of policy) {
    const list = tierList(row.tiers);
    const written = list.map((tier) => (tier as Record<string, unknown> | null)?.["정산일"]);
    paidDays.push(...paidDaysOf(written.map((day) => feeDayOf(day, row.updatedAt).paidOn)));
    for (const { tierId, amount, receivedAt, rate, feePaidAt, feeAmount } of parseLegacySettlements(row.id, list)) {
      const fee = { rate: rate || null, fee: feeAmount ?? null };
      tiers.push({ from: "policy", rowId: row.id, tierId, amount, receivedOn: receivedAt, ...feeDayOf(feePaidAt, row.updatedAt), fee });
    }
  }
  for (const row of labor) {
    for (const { tierId, amount, receivedAt, successFee, feePaidAt } of parseLaborSettlements(tierList(row.tiers), row.id)) {
      const day = feeDayOf(feePaidAt, row.updatedAt);
      paidDays.push(...paidDaysOf([day.paidOn]));
      tiers.push({ from: "labor", rowId: row.id, tierId, amount, receivedOn: receivedAt, ...day, fee: { rate: null, fee: successFee ?? null } });
    }
  }
  return { tiers, paidDays };
}

/** 정산 줄과 성과의 이음이 가리키는 차수 하나. */
export const tierKey = (rowId: string, tierId: string): string => `${rowId}\n${tierId}`;

interface Received {
  id: string;
  kind: string;
  amount: number | null;
  receivedAt: string | null;
}

/** 고용 정산은 무상지원금만 닫는다. 수령일과 금액이 함께 맞아야 같은 돈이다. */
function fits({ kind, amount, receivedAt }: Received, tier: LooseTier, within: number): boolean {
  if (tier.from === "labor" && kind !== "grant") return false;
  if (amount === null || amount <= 0 || tier.amount !== amount) return false;
  return isValidDate(receivedAt) && isValidDate(tier.receivedOn) && Math.abs(daysBetween(receivedAt, tier.receivedOn)) <= within;
}

/**
 * 이어진 정산이 없는 받은 성과와 아무 성과에도 이어지지 않은 차수를 1:1 로 짝짓는다. 답은 성과 번호 → 차수.
 * 날이 똑같은 것을 먼저, 그다음 `MATCH_DAYS` 안. 어느 쪽이든 후보가 둘이면 짝짓지 않는다.
 */
export function matchTiers(outcomes: readonly Received[], tiers: readonly LooseTier[], linked: ReadonlySet<string>): Map<string, LooseTier> {
  const moneyOf = ({ amount, receivedOn }: LooseTier) => `${amount}|${receivedOn}`;
  const isLinked = (tier: LooseTier) => tier.from === "policy" && linked.has(tierKey(tier.rowId, tier.tierId));
  // 이어진 차수와 금액 · 날이 같은 줄은 그 차수의 사본일 수 있다.
  const taken = new Set(tiers.filter(isLinked).map(moneyOf));
  const free = tiers.filter((tier) => !isLinked(tier) && !taken.has(moneyOf(tier)));
  const paired = new Map<string, LooseTier>();
  const used = new Set<LooseTier>();
  for (const within of [0, MATCH_DAYS]) {
    const open = outcomes.filter((outcome) => !paired.has(outcome.id));
    const left = free.filter((tier) => !used.has(tier));
    const found = open.flatMap((outcome) => {
      const [tier, ...others] = left.filter((one) => fits(outcome, one, within));
      const mine = tier && others.length === 0 && open.filter((one) => fits(one, tier, within)).length === 1;
      return mine ? [[outcome.id, tier] as const] : [];
    });
    for (const [id, tier] of found) {
      paired.set(id, tier);
      used.add(tier);
    }
  }
  return paired;
}
