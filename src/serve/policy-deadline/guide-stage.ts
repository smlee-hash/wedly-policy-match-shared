/**
 * 「오늘 안내할 고객사」 통화 결과를 정책 단계(관제실 ConsultingPolicyJourney)와 「해당 없음」에 옮긴다(NO.1061).
 *
 * 단계 표와 이동 규칙의 주인은 관제실이다. 여기는 통화 한 번에 일어나는 이동만 한다:
 * 안내함(guide) → 고객 뜻(decide), 다시 물음(reopen), 신청하기로 했다가 그만둠(close).
 * 이미 끝난 정책(제외·신청·종료)은 `saveGuide` 가 먼저 막는다.
 */
import type { GuideAnswer } from "./daily-plan";
import type { GuideStage } from "./guide-day";
import { writeGuideState, type GuideWriteDb } from "./guide-db";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideCommit, GuideSource, GuideStageRow } from "./guide-types";
import { kstDateKey } from "./kst";
import { journeyOwnerName } from "./owner-name";
import { DeadlineProgressError } from "./progress";

export type GuideStageAction = "guide" | "decide" | "reopen" | "close";

/** 단계 이동 한 번 — 이력에 남긴다. from 은 그 이동 바로 앞의 단계. */
export interface GuideStageMove {
  /** 옮긴 단계 줄의 번호. */
  id: string;
  customerKey: string;
  bucketKey: string;
  action: GuideStageAction;
  from: string;
  to: string;
}

const STAGE_AFTER: Record<GuideStageAction, string> = { guide: "guided", decide: "decided", reopen: "guided", close: "closed" };
const GUIDED_BY_CALL = "「오늘 안내할 고객사」에서 전화로 안내";

/** 이 답을 남기려면 어떤 이동이 필요한가. 이미 같은 뜻으로 저장돼 있으면 빈 목록. */
export function guideStageActions(stage: GuideStage | null, answer: GuideAnswer): GuideStageAction[] {
  if (stage === null || stage.stage === "found") return ["guide", "decide"];
  if (stage.stage === "guided") return ["decide"];
  // 신청하기로 한 정책은 업무 현황에 이미 올라 있다 — 「생각해 봄」으로 되돌리지 않고, 안 하기로 했을 때만 끝낸다.
  if (stage.decision === "go") return answer === "no" ? ["close"] : [];
  return answer === stage.decision ? [] : ["reopen", "decide"];
}

interface StageChange {
  stage: string;
  guidedAt?: Date;
  guidedKind?: string;
  guidedRef?: string;
  guidedQuote?: string;
  guidedBy?: string;
  decision?: string;
  decisionReason?: string;
  decidedAt?: Date;
  decidedBy?: string;
  decidedAuto?: boolean;
  dutySince?: null;
  dueAt?: null;
  urgentSince?: null;
  result?: string;
  closedAt?: Date;
  closedNote?: string;
}

type In = { in: string[] };

export interface GuideStageReadDb {
  consultingPolicyJourney: {
    findMany(args: {
      where: { customerKey: In };
      select: { id: true; customerKey: true; ownerName: true; bucketKey: true; title: true; stage: true; decision: true; version: true };
    }): PromiseLike<GuideStageRow[]>;
  };
}

export interface GuideStageWriteDb {
  policyDeadlineBucket: {
    findMany(args: {
      where: { bucketKey: In };
      select: { bucketKey: true; title: true; agency: true; applyEnd: true };
    }): PromiseLike<Array<{ bucketKey: string; title: string; agency: string; applyEnd: Date | null }>>;
  };
  consultingPolicyJourney: {
    createManyAndReturn(args: {
      data: Array<
        StageChange & {
          customerKey: string;
          ownerName: string;
          bucketKey: string;
          title: string;
          agency: string;
          applyEnd: string | null;
          firstSeenAt: Date;
        }
      >;
      skipDuplicates: true;
      select: { id: true };
    }): PromiseLike<Array<{ id: string }>>;
    updateMany(args: {
      where: { id: string; version: number };
      data: StageChange & { version: { increment: number } };
    }): PromiseLike<{ count: number }>;
  };
  policyDeadlineDismiss: {
    upsert(args: {
      where: { customerKey_bucketKey: { customerKey: string; bucketKey: string } };
      create: { customerKey: string; bucketKey: string; reason: string; byUserId: string; byName: string; createdAt: Date };
      update: { reason: string; byUserId: string; byName: string; createdAt: Date };
    }): PromiseLike<unknown>;
  };
}

export interface GuideAuditDb {
  auditLog: {
    createMany(args: {
      data: Array<{
        userId: string | null;
        action: string;
        entity: string;
        entityId: string;
        metadata: { customerKey: string; bucketKey: string; from: { stage: string }; to: { stage: string }; by?: string };
      }>;
    }): PromiseLike<unknown>;
  };
}

/** `GuideSource.stages` — 운영 DB 의 정책 단계 줄. */
export function guideStageSource(db: GuideStageReadDb): GuideSource["stages"] {
  return async (customerKeys) =>
    customerKeys.length === 0
      ? []
      : db.consultingPolicyJourney.findMany({
          where: { customerKey: { in: customerKeys } },
          select: { id: true, customerKey: true, ownerName: true, bucketKey: true, title: true, stage: true, decision: true, version: true },
        });
}

type Answered = GuideCommit["answers"][number];

function changeOf({ answer, reason }: Answered, actions: readonly GuideStageAction[], by: string, now: Date): StageChange {
  if (actions.includes("close")) {
    return { stage: "closed", result: "dropped", closedAt: now, closedNote: `신청하지 않기로 함 — ${reason}` };
  }
  const guided = actions.includes("guide")
    ? { guidedAt: now, guidedKind: "manual", guidedRef: "전화", guidedQuote: GUIDED_BY_CALL, guidedBy: by }
    : {};
  const decision =
    answer === "no"
      ? { decision: "exclude", decisionReason: `${reason}: 전화로 확인` }
      : { decision: answer, decisionReason: answer === "go" ? "전화로 신청하기로 함" : "전화로 안내했고 고객이 생각해 보기로 함" };
  // 관제실이 다시 물을 때와 같다 — 안내 기한은 다음 맞추기가 다시 정하므로 옛 기한을 남기지 않는다.
  const reopened = actions.includes("reopen") ? { dutySince: null, dueAt: null, urgentSince: null } : {};
  return { stage: "decided", ...guided, ...reopened, ...decision, decidedAt: now, decidedBy: by, decidedAuto: false };
}

/**
 * 답마다 단계를 옮기고, 신청하지 않는 정책은 「해당 없음」으로 내린다.
 * 읽은 뒤 단계가 바뀌었으면 409 — 트랜잭션이 되돌려져 아무것도 남지 않는다. 돌려주는 이동은 이력에 남긴다.
 */
export async function writeGuideStages(tx: GuideStageWriteDb, commit: GuideCommit): Promise<GuideStageMove[]> {
  const { customerKey, companyName, answers, actor, now } = commit;
  const conflict = () => new DeadlineProgressError(409, "CONFLICT", GUIDE_CONFLICT_MESSAGE);
  const unseen = answers.filter((a) => a.stage === null).map((a) => a.bucketKey);
  const buckets =
    unseen.length === 0
      ? []
      : await tx.policyDeadlineBucket.findMany({
          where: { bucketKey: { in: unseen } },
          select: { bucketKey: true, title: true, agency: true, applyEnd: true },
        });
  const bucketOf = new Map(buckets.map((b) => [b.bucketKey, b]));

  const moves: GuideStageMove[] = [];
  for (const answered of answers) {
    const { bucketKey, answer, reason, stage } = answered;
    const actions = guideStageActions(stage, answer);
    if (actions.length > 0) {
      const change = changeOf(answered, actions, actor.name, now);
      let id: string;
      if (stage === null) {
        const bucket = bucketOf.get(bucketKey);
        if (!bucket) throw conflict();
        const { title, agency, applyEnd } = bucket;
        const ownerName = journeyOwnerName(customerKey, companyName);
        const row = { ...change, customerKey, ownerName, bucketKey, title, agency, applyEnd: applyEnd && kstDateKey(applyEnd), firstSeenAt: now };
        const [made] = await tx.consultingPolicyJourney.createManyAndReturn({ data: [row], skipDuplicates: true, select: { id: true } });
        if (!made) throw conflict();
        id = made.id;
      } else {
        id = stage.id;
        const { count } = await tx.consultingPolicyJourney.updateMany({
          where: { id, version: stage.version },
          data: { ...change, version: { increment: 1 } },
        });
        if (count !== 1) throw conflict();
      }
      // 단계 줄은 옛 열쇠로 남아 있을 수 있다 — 이력에는 저장된 열쇠를 적는다.
      const key = stage?.customerKey ?? customerKey;
      let from = stage?.stage ?? "found";
      for (const action of actions) {
        const to = STAGE_AFTER[action];
        moves.push({ id, customerKey: key, bucketKey, action, from, to });
        from = to;
      }
    }
    if (answer === "no" && reason !== null) {
      const by = { reason, byUserId: actor.id, byName: actor.name, createdAt: now };
      await tx.policyDeadlineDismiss.upsert({
        where: { customerKey_bucketKey: { customerKey, bucketKey } },
        create: { customerKey, bucketKey, ...by },
        update: by,
      });
    }
  }
  return moves;
}

/** 옮긴 단계마다 이력 한 줄 — 관제실이 단계를 옮길 때 남기는 것과 같은 모양이다. */
async function writeGuideAudit(tx: GuideAuditDb, moves: GuideStageMove[], userId: string | null, by: string): Promise<void> {
  if (moves.length === 0) return;
  await tx.auditLog.createMany({
    data: moves.map(({ id, customerKey, bucketKey, action, from, to }) => ({
      userId,
      action: `consulting-policy-${action}`,
      entity: "ConsultingPolicyJourney",
      entityId: id,
      metadata: { customerKey, bucketKey, from: { stage: from }, to: { stage: to }, ...(userId === null && { by }) },
    })),
  });
}

/**
 * 통화 결과를 쓴다: 연락 상태 → 정책 단계 → 이력. 앱은 한 트랜잭션 안에서 부른다 — 하나라도 실패하면 아무것도 남지 않는다.
 * `erpUserId` 는 이력이 가리키는 ERP 계정. 컨설턴트 앱 계정은 그 번호가 없어 null 로 두고 이름을 남긴다.
 */
export async function writeGuideCommit(
  tx: GuideWriteDb & GuideStageWriteDb & GuideAuditDb,
  commit: GuideCommit,
  erpUserId: string | null,
): Promise<void> {
  const { customerKey, companyName, staleKeys, version, state, actor } = commit;
  const ownerName = journeyOwnerName(customerKey, companyName);
  await writeGuideState(tx, { customerKey, ownerName, staleKeys, version, state, updatedBy: actor.name });
  await writeGuideAudit(tx, await writeGuideStages(tx, commit), erpUserId, actor.name);
}
