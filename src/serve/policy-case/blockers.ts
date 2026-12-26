/**
 * 막힌 점 분류 여덟(설계 3.3) — 돌아보기(통합 B)와 같은 값 · 같은 화면 이름이다.
 */
import type { BlockerKind, WorkStage } from "./types";

/**
 * 차례가 곧 같은 건수일 때 보이는 차례다. `other` 는 맨 뒤에 둔다.
 *
 * `stages` 의 WorkStage 는 화면의 「지금 할 차례」로 읽는다: found=찾음 · guided=안내 · decided=고객 답 · applied=신청 · closed=결과.
 * (저장 단계 값은 「거기까지 마쳤다」는 뜻이라 한 칸 어긋난다.)
 */
export const BLOCKERS: readonly { kind: BlockerKind; label: string; stages: WorkStage[] }[] = [
  { kind: "eligibility", label: "자격·조건에 걸림", stages: ["found", "guided"] },
  { kind: "finance", label: "체납·연체·신용·대출에 걸림", stages: ["found", "applied"] },
  { kind: "docs", label: "서류가 늦거나 모자람", stages: ["applied"] },
  { kind: "customer", label: "고객 연락·결정이 늦음", stages: ["guided", "decided"] },
  { kind: "agency", label: "기관 답·심사가 늦음", stages: ["applied", "closed"] },
  { kind: "deadline", label: "마감이 촉박함", stages: ["applied"] },
  { kind: "budget", label: "예산이 먼저 끝남", stages: ["applied", "closed"] },
  { kind: "other", label: "기타", stages: [] },
];

export function isBlockerKind(value: unknown): value is BlockerKind {
  return BLOCKERS.some((blocker) => blocker.kind === value);
}

export function blockerLabel(kind: BlockerKind): string {
  return BLOCKERS.find((blocker) => blocker.kind === kind)?.label ?? "기타";
}
