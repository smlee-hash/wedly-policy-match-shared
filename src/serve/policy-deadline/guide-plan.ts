/**
 * 업체 × 정책의 실행 계획 요청(NO.1061) — 아직 없거나 만들지 못한 계획만 만들 차례로 올린다.
 * 이미 있는 계획은 업체 자료나 공고가 바뀌면 ERP 가 알아서 다시 쓴다.
 */
import { assignedPolicy } from "./guide-load";
import type { GuidePlanDeps, GuidePlanInput, GuidePlanResult } from "./guide-types";
import { journeyOwnerName } from "./owner-name";
import { readPolicyPlan } from "./policy-plan";
import { DeadlineProgressError, type ProgressActor } from "./progress";
import { isCustomerKey } from "./query";

export const GUIDE_PLAN_BAD_BODY_MESSAGE = "고객사와 정책을 다시 골라 주세요.";
export const GUIDE_PLAN_HIDDEN_MESSAGE = "이 고객사의 상담 자료를 볼 권한이 없습니다.";

/** 통화 결과와 같은 통로로 들어온 본문이 실행 계획 요청인지. */
export const isGuidePlanBody = (body: unknown): boolean => typeof body === "object" && body !== null && "makePlan" in body;

export function readGuidePlanBody(body: unknown): GuidePlanInput {
  const { customerKey, bucketKey: rawBucketKey, makePlan } = (body ?? {}) as Record<string, unknown>;
  const bucketKey = typeof rawBucketKey === "string" ? rawBucketKey.trim() : "";
  if (makePlan !== true || typeof customerKey !== "string" || !isCustomerKey(customerKey) || !bucketKey || bucketKey.length > 300) {
    throw new DeadlineProgressError(400, "BAD_REQUEST", GUIDE_PLAN_BAD_BODY_MESSAGE);
  }
  return { customerKey, bucketKey };
}

export async function requestGuidePlan(
  input: GuidePlanInput,
  actor: ProgressActor,
  now: Date,
  deps: GuidePlanDeps,
): Promise<GuidePlanResult> {
  const { company } = await assignedPolicy(input, actor, deps);
  const { customerKey, companyName } = company;
  const { bucketKey } = input;
  const read = async (): Promise<GuidePlanResult> => {
    const plan = await readPolicyPlan(deps.src.read, company, bucketKey);
    if (plan === null || plan.state === "hidden") throw new DeadlineProgressError(403, "FORBIDDEN", GUIDE_PLAN_HIDDEN_MESSAGE);
    return { bucketKey, plan };
  };
  const current = await read();
  if (current.plan.state === "ready" || current.plan.state === "making") return current;
  await deps.wantPlan({
    customerKey,
    ownerName: journeyOwnerName(customerKey, companyName),
    bucketKey,
    requestedBy: actor.name,
    requestedAt: now,
  });
  return read();
}
