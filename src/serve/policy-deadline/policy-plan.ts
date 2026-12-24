/**
 * 업체 × 정책의 실행 계획 읽기(NO.1061) — 할 일은 `actionPlan`, 끝냄 표시는 서류와 같은 `docMarks` 에서 온다.
 */
import { actionPlanView, type ActionPlanView } from "../../engine/action-plan";
import type { ReadSource } from "./types";

export async function readPolicyPlan(
  src: ReadSource,
  company: { customerKey: string; companyName: string },
  bucketKey: string,
): Promise<ActionPlanView | null> {
  if (!src.actionPlan) return null;
  const [stored, marks] = await Promise.all([src.actionPlan(company, bucketKey), src.docMarks?.([company], [bucketKey]) ?? []]);
  const done = new Set(marks.filter((m) => m.state === "ready" || m.state === "skip").map((m) => m.docKey));
  return actionPlanView(stored, (docKey) => done.has(docKey));
}
