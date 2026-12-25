/**
 * 「오늘 안내할 고객사」 통화 결과를 정책 단계와 「해당 없음」에 옮긴다(NO.1061).
 *
 * 어떤 이동이 되는지와 무엇을 쓰는지는 `policy-journey` 한 벌이 정한다(NO.1092). 여기는 통화 결과를 그 말로 옮긴다.
 * 이미 끝난 정책(제외 · 신청 · 종료)은 `saveGuide` 가 먼저 막는다.
 */
import { changeAfter, NEW_FIELDS } from "../policy-journey/fields";
import { isStaffRetry, movesFor, openPlaceOf, type JourneyDecision, type StageMove } from "../policy-journey/rules";
import { writeStageMoves, type JourneyRow, type JourneyWriteDb, type StageSave } from "../policy-journey/write";
import type { GuideAnswer } from "./daily-plan";
import { writeGuideState, type GuideWriteDb } from "./guide-db";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideCommit, GuideSource, GuideStageRow } from "./guide-types";
import { kstDateKey } from "./kst";
import { journeyOwnerName } from "./owner-name";
import { DeadlineProgressError } from "./progress";

/** 저장하는 순간의 단계 줄. */
export type StoredJourney = JourneyRow & { goneAt: Date | null };

const GUIDED_BY_CALL = "「오늘 연락할 고객사」에서 전화로 알려 줌";
const DECISION_OF: Record<GuideAnswer, JourneyDecision> = { go: "go", hold: "hold", no: "exclude" };

/** 이 답을 남기려면 어떤 이동이 필요한가. 이미 같은 뜻이면 빈 목록, 신청했거나 끝난 정책이면 null. */
export function guideMovesFor(row: StoredJourney | null, answer: GuideAnswer): StageMove[] | null {
  // 고객이 신청하기로 한 정책은 업무 현황에 이미 올라 있다 — 「생각해 봄」으로 되돌리지 않고, 안 하기로 했을 때만 바꾼다.
  if (answer !== "no" && row !== null && openPlaceOf(row) === "go" && !isStaffRetry(row)) return [];
  // 다시 볼 때를 정해 둔 줄은 같은 답이어도 오늘 답으로 새로 적는다 — 그래야 지난 날짜가 비워진다.
  const newDate = row !== null && row.followUpAt !== null;
  const plan = movesFor(row && { ...row, reviewed: false }, { action: "decide", decision: DECISION_OF[answer], newDate });
  return plan.ok ? plan.moves : null;
}

/** 칸이 하나라도 빠지면 타입 검사가 막는다 — 빠진 칸은 오류 없이 다른 단계로 읽힌다. */
const STAGE_ROW = {
  id: true,
  customerKey: true,
  ownerName: true,
  bucketKey: true,
  title: true,
  stage: true,
  decision: true,
  decisionReason: true,
  decidedAt: true,
  decidedBy: true,
  retriedAt: true,
  followUpAt: true,
  version: true,
  result: true,
  attempt: true,
  applyEnd: true,
  firstSeenAt: true,
  guidedAt: true,
  appliedAt: true,
  closedAt: true,
  dutySince: true,
  dueAt: true,
  urgentSince: true,
  goneAt: true,
} as const satisfies Record<keyof GuideStageRow, true>;

type In = { in: string[] };

export interface GuideStageReadDb {
  consultingPolicyJourney: {
    findMany(args: {
      where: { customerKey: In };
      select: typeof STAGE_ROW;
    }): PromiseLike<GuideStageRow[]>;
  };
}

export interface GuideStageWriteDb extends JourneyWriteDb {
  policyDeadlineBucket: {
    findMany(args: {
      where: { bucketKey: In };
      select: { bucketKey: true; title: true; agency: true; applyEnd: true };
    }): PromiseLike<Array<{ bucketKey: string; title: string; agency: string; applyEnd: Date | null }>>;
  };
  consultingPolicyJourney: JourneyWriteDb["consultingPolicyJourney"] & {
    findMany(args: { where: { id: In } }): PromiseLike<StoredJourney[]>;
  };
  policyDeadlineDismiss: {
    upsert(args: {
      where: { customerKey_bucketKey: { customerKey: string; bucketKey: string } };
      create: { customerKey: string; bucketKey: string; reason: string; byUserId: string; byName: string; createdAt: Date };
      update: { reason: string; byUserId: string; byName: string; createdAt: Date };
    }): PromiseLike<unknown>;
  };
}

/** `GuideSource.stages` — 운영 DB 의 정책 단계 줄. */
export function guideStageSource(db: GuideStageReadDb): GuideSource["stages"] {
  return async (customerKeys) =>
    customerKeys.length === 0 ? [] : db.consultingPolicyJourney.findMany({ where: { customerKey: { in: customerKeys } }, select: STAGE_ROW });
}

function reasonOf(answer: GuideAnswer, reason: string | null): string {
  if (answer === "no") return `${reason}: 전화로 확인`;
  return answer === "go" ? "전화로 신청하기로 함" : "전화로 알려 주었고 고객이 생각해 보기로 함";
}

/**
 * 답마다 단계를 옮기고, 신청하지 않는 정책은 「해당 없음」으로 내린다.
 * 읽은 뒤 단계가 바뀌었으면 409 — 트랜잭션이 되돌려져 아무것도 남지 않는다.
 */
async function writeGuideStages(tx: GuideStageWriteDb, commit: GuideCommit, erpUserId: string | null): Promise<void> {
  const { customerKey, companyName, answers, actor, now } = commit;
  const conflict = () => new DeadlineProgressError(409, "CONFLICT", GUIDE_CONFLICT_MESSAGE);
  const seen = answers.flatMap(({ stage }) => (stage ? [stage.id] : []));
  const unseen = answers.filter(({ stage }) => stage === null).map(({ bucketKey }) => bucketKey);
  // 되돌릴 때 쓸 「저장하기 전 값」을 남기려면 화면이 읽지 않은 칸까지 있어야 한다.
  const rows = seen.length === 0 ? [] : await tx.consultingPolicyJourney.findMany({ where: { id: { in: seen } } });
  const buckets =
    unseen.length === 0
      ? []
      : await tx.policyDeadlineBucket.findMany({
          where: { bucketKey: { in: unseen } },
          select: { bucketKey: true, title: true, agency: true, applyEnd: true },
        });
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const bucketOf = new Map(buckets.map((bucket) => [bucket.bucketKey, bucket]));

  const newJourney = (bucketKey: string) => {
    const bucket = bucketOf.get(bucketKey);
    if (!bucket) throw conflict();
    const { title, agency, applyEnd } = bucket;
    const ownerName = journeyOwnerName(customerKey, companyName);
    return { customerKey, ownerName, bucketKey, title, agency, applyEnd: applyEnd && kstDateKey(applyEnd), firstSeenAt: now };
  };

  const saves = answers.map(({ bucketKey, answer, reason, stage }): StageSave => {
    const row = stage && rowOf.get(stage.id);
    if (stage && row?.version !== stage.version) throw conflict();
    const moves = guideMovesFor(row ?? null, answer);
    if (moves === null) throw conflict();
    const told = reasonOf(answer, reason);
    return {
      journey: row ?? newJourney(bucketKey),
      moves: moves.map((move) => ({ ...move, note: move.action === "guide" ? "전화로 안내" : move.action === "decide" ? told : "" })),
      change: changeAfter(row ?? { ...NEW_FIELDS, goneAt: null }, moves, {
        at: now,
        by: actor.name,
        guide: { at: now, ref: "전화", quote: GUIDED_BY_CALL },
        reason: told,
      }),
    };
  });
  await writeStageMoves(tx, saves, {
    actor: { via: erpUserId === null ? "consultant-app" : "guide", name: actor.name, erpUserId },
    at: now,
    stale: conflict,
  });

  for (const { bucketKey, answer, reason } of answers) {
    if (answer !== "no" || reason === null) continue;
    const by = { reason, byUserId: actor.id, byName: actor.name, createdAt: now };
    await tx.policyDeadlineDismiss.upsert({
      where: { customerKey_bucketKey: { customerKey, bucketKey } },
      create: { customerKey, bucketKey, ...by },
      update: by,
    });
  }
}

/**
 * 통화 결과를 쓴다: 연락 상태 → 정책 단계와 그 기록. 앱은 한 트랜잭션 안에서 부른다 — 하나라도 실패하면 아무것도 남지 않는다.
 * `erpUserId` 는 기록이 가리키는 ERP 계정. 컨설턴트 앱 계정은 그 번호가 없어 null 로 두고 이름을 남긴다.
 */
export async function writeGuideCommit(tx: GuideWriteDb & GuideStageWriteDb, commit: GuideCommit, erpUserId: string | null): Promise<void> {
  const { customerKey, companyName, staleKeys, version, state, actor } = commit;
  const ownerName = journeyOwnerName(customerKey, companyName);
  await writeGuideState(tx, { customerKey, ownerName, staleKeys, version, state, updatedBy: actor.name });
  await writeGuideStages(tx, commit, erpUserId);
}
