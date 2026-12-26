/** 정책 건에 이어진 성과 줄 고르기와 종류 권한. */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import { kstDateKey } from "../policy-deadline/kst";
import { refuse, type JourneyContext } from "./action-types";
import { placeOf, type JourneyState } from "./rules";

/** 도전 번호 없이 이은 옛 줄은 첫 도전의 것이다. */
export const attemptOf = ({ bucketAttempt }: { bucketAttempt: number | null }): number => bucketAttempt ?? 1;

/** 그 도전에 이어진 성과 줄. 지운 줄은 뺀다. */
export const linkedTo = <Row extends { deletedAt: Date | null; bucketAttempt: number | null }>(outcomes: readonly Row[], attempt: number): Row[] =>
  outcomes.filter((one) => one.deletedAt === null && attemptOf(one) === attempt);

/** 지정된 계정만 다루는 종류가 섞여 있으면 막는다. */
export function requireKinds({ may }: Pick<JourneyContext, "may">, outcomes: readonly { kind: string }[]): void {
  if (outcomes.every(({ kind }) => may.useKind(kind as OutcomeKind))) return;
  throw refuse(403, "FORBIDDEN", "이 종류는 지정된 계정만 저장할 수 있습니다.");
}

/** 빈칸만 빼고 견주는 정책 이름. */
export const squash = (name: string): string => name.replace(/\s/g, "");

/** 맞는 정책 목록에서 빠졌어도 이미 진행한 정책은 계속 보인다. */
export const isShown = (row: { goneAt: Date | null; appliedAt: Date | null; closedAt: Date | null; decision: string | null }): boolean =>
  row.goneAt === null || row.appliedAt !== null || row.closedAt !== null || row.decision === "go";

/**
 * 이 신청 기록을 이 건에 이을지 물어도 되나. `linked` 는 이번 도전에 이미 이은 기록이 있는가다.
 * 다시 도전한 건에는 그날부터, 탈락 · 포기로 끝난 건에는 끝난 날보다 뒤에 신청한 것만 묻는다 —
 * 그 전 기록은 이미 끝난 그 신청일 수 있다.
 */
function mayLink(row: Omit<JourneyState, "reviewed"> & { closedAt: Date | null }, linked: boolean, appliedAt: string | null): boolean {
  const place = placeOf({ ...row, reviewed: false });
  const day = appliedAt ?? "";
  if (place === "won") return false;
  if (place === "lost") return row.closedAt !== null && day > kstDateKey(row.closedAt);
  return !linked && (row.retriedAt === null || day >= kstDateKey(row.retriedAt));
}

type OfferRow = Parameters<typeof mayLink>[0] & { bucketKey: string; title: string; goneAt: Date | null };
type OfferedOutcome = { id: string; policyName: string; appliedAt: string | null; createdAt: Date };

/**
 * 정책마다 이을지 물어볼 신청 기록을 신청일이 빠른 것부터. 이름이 이 고객의 정책 하나와만 같은 것만 묻고,
 * 목록에서 빠진 정책도 같은 이름으로 센다. 확인 띠와 할 일이 같이 쓴다.
 */
export function linkOffers<Row extends OfferRow, Saved extends OfferedOutcome>(
  rows: readonly Row[],
  unlinked: readonly Saved[],
  hasLinked: (row: Row) => boolean,
): Map<string, Saved[]> {
  const dayOf = (one: Saved) => one.appliedAt ?? "9999";
  const inOrder = (a: Saved, b: Saved) =>
    dayOf(a).localeCompare(dayOf(b)) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
  const offers = new Map<string, Saved[]>();
  for (const one of [...unlinked].sort(inOrder)) {
    const name = squash(one.policyName);
    const [row, second] = name === "" ? [] : rows.filter((candidate) => squash(candidate.title) === name);
    if (!row || second || !isShown(row) || !mayLink(row, hasLinked(row), one.appliedAt)) continue;
    offers.set(row.bucketKey, [...(offers.get(row.bucketKey) ?? []), one]);
  }
  return offers;
}
