// 「신청할 수 있는 정책」을 지원금 종류로 묶는 규칙. 종류 이름과 보이는 차례는 여기서만 정한다.
import { SUPPORT_TYPE_CATEGORY, type SupportType } from "../../../engine/support-type";
import type { PolicyPays } from "../../../serve/policy-duty/today-types";
import type { WorkPolicy } from "../../../serve/policy-work/types";

export const POLICY_GROUPS = [
  "정책자금",
  "무상지원금 (자부담금 없음)",
  "무상지원금 (자부담금 있음)",
  "고용지원금",
  "무상지원금 (자부담금 확인 필요)",
  "입주·교육 등 (돈이 아닌 지원)",
  "R&D·기술",
  "수출",
  "인증제도",
  "채무조정",
  "그 밖의 지원",
] as const;
export type PolicyGroup = (typeof POLICY_GROUPS)[number];

const BY_SUPPORT: Record<SupportType, PolicyGroup> = {
  cashFree: "무상지원금 (자부담금 없음)",
  cashShared: "무상지원금 (자부담금 있음)",
  unknown: "무상지원금 (자부담금 확인 필요)",
  nonCash: "입주·교육 등 (돈이 아닌 지원)",
};
const BY_PAYS: Record<PolicyPays, PolicyGroup> = { loan: "정책자금", hire: "고용지원금", grant: "그 밖의 지원" };

/** 접수 목록에서 빠진 정책은 분야가 빈 글자다. 그때는 건에 적힌 돈의 종류(`pays`)로 정한다. */
export function policyGroup(policy: Pick<WorkPolicy, "category" | "supportType"> | undefined, pays: PolicyPays): PolicyGroup {
  if (!policy?.category) return BY_PAYS[pays];
  if (policy.category === SUPPORT_TYPE_CATEGORY) return BY_SUPPORT[policy.supportType ?? "unknown"];
  if (policy.category === "고용·인력") return "고용지원금";
  return POLICY_GROUPS.find((group) => group === policy.category) ?? "그 밖의 지원";
}

/** 정한 차례로 묶는다. 묶음 안의 차례는 받은 그대로이고, 빈 묶음은 없다. */
export function groupPolicies<T extends { group: PolicyGroup }>(rows: readonly T[]): { group: PolicyGroup; rows: T[] }[] {
  return POLICY_GROUPS.map((group) => ({ group, rows: rows.filter((row) => row.group === group) })).filter((one) => one.rows.length > 0);
}
