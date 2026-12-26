// 막힌 점의 이름 — 돌아보기와 「이 건의 기록」이 같은 말을 쓴다.
import type { BlockerKind } from "../../../serve/policy-journey/codes";

export const BLOCKER_NAMES: Record<BlockerKind, string> = {
  eligibility: "자격·조건에 걸림",
  finance: "체납·연체·신용·대출에 걸림",
  docs: "서류가 늦거나 모자람",
  customer: "고객 연락·결정이 늦음",
  agency: "기관 답·심사가 늦음",
  deadline: "마감이 촉박함",
  budget: "예산이 먼저 끝남",
  other: "기타",
};
