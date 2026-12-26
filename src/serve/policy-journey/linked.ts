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

/**
 * 이 신청 기록을 이 건에 이을지 물어도 되나. `linked` 는 이번 도전에 이미 이은 기록이 있는가다.
 * 다시 도전한 건에는 그날부터, 탈락 · 포기로 끝난 건에는 끝난 날보다 뒤에 신청한 것만 묻는다 —
 * 그 전 기록은 이미 끝난 그 신청일 수 있다. 확인 띠와 할 일이 같이 쓴다.
 */
export function mayLink(row: Omit<JourneyState, "reviewed"> & { closedAt: Date | null }, linked: boolean, appliedAt: string | null): boolean {
  const place = placeOf({ ...row, reviewed: false });
  const day = appliedAt ?? "";
  if (place === "won") return false;
  if (place === "lost") return row.closedAt !== null && day > kstDateKey(row.closedAt);
  return !linked && (row.retriedAt === null || day >= kstDateKey(row.retriedAt));
}
