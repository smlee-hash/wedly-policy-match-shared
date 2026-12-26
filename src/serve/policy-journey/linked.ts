/** 정책 건에 이어진 성과 줄 고르기와 종류 권한. */
import type { OutcomeKind } from "../../customer-outcome/judgment";
import { refuse, type JourneyContext } from "./action-types";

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

/** 빈칸만 빼고 견주는 정책 이름. 할 일의 잇기 힌트(`policy-duty/read-journeys.ts`)와 같게 본다. */
export const squash = (name: string): string => name.replace(/\s/g, "");
