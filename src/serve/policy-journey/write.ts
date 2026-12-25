/**
 * 단계 줄을 쓰는 한 벌(NO.1092): 단계 줄 · 기록 줄 · 감사 기록을 함께 쓴다.
 *
 * 오늘 안내 · 관제실 · 새벽 맞춤 · 통합 화면이 모두 여기로 단계를 옮긴다. 다른 곳에서 단계 줄을 바로 고치면
 * 그 변경만 「이 건의 기록」에서 빠지고 되돌릴 수도 없다. 부르는 쪽은 한 거래 안에서 부른다.
 */
import { NEW_FIELDS, snapshotOf, type JourneyFields, type JourneySnapshot } from "./fields";
import type { StageMove } from "./rules";

/** 저장한 곳. 화면 이름은 화면이 붙인다. */
export type JourneyVia =
  | "control"
  | "track"
  | "guide"
  | "consultant-app"
  | "outcome-tab"
  | "feedback-card"
  | "proof-suggest"
  | "auto-call"
  | "auto-mail"
  | "auto-mark";

export interface JourneyActor {
  via: JourneyVia;
  /** 저장한 사람. 자동이면 빈 글이다. */
  name: string;
  /** 컨설턴트 앱 계정과 자동은 ERP 계정 번호가 없다. */
  erpUserId: string | null;
  /** 직원의 권한을 받아 대신 실행한 에이전트. 그때 `name` 은 권한을 준 직원이다. */
  agent?: string;
}

export interface JourneyRow extends JourneyFields {
  id: string;
  customerKey: string;
  bucketKey: string;
  version: number;
}

/** 아직 단계 줄이 없는 정책. */
export interface NewJourney {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  title: string;
  agency: string;
  applyEnd: string | null;
  firstSeenAt: Date;
}

export interface LoggedMove extends StageMove {
  /** 근거. 통화 · 메일을 읽은 줄, 올린 파일, 성과 줄, 되돌린 기록 줄, 옛 감사 기록. */
  ref?: { kind: "reading" | "upload" | "outcome" | "event" | "audit"; id: string };
  /** 화면에 보일 한 줄. 고객 사정은 넣지 않는다. */
  note?: string;
  /** 사람이 덧붙인 글. 그 고객사의 담당자와 관리자에게만 보인다. */
  memo?: string;
  /** 자동으로 옮긴 것은 저장한 때가 아니라 근거가 생긴 때를 적는다. */
  at?: Date;
}

export interface StageSave {
  journey: JourneyRow | NewJourney;
  moves: readonly LoggedMove[];
  /** 단계는 마지막 이동이 정하므로 넣지 않아도 된다. */
  change: Partial<JourneyFields>;
}

export interface SavedStage {
  id: string;
  version: number;
  eventIds: string[];
}

export interface JourneyEvent {
  id: string;
  journeyId: string;
  customerKey: string;
  bucketKey: string;
  attempt: number;
  at: Date;
  seq: number;
  action: string;
  fromStage: string;
  toStage: string;
  decision: string | null;
  result: string | null;
  before: JourneySnapshot;
  via: string;
  byUserId: string | null;
  byName: string;
  byAgent: string;
  refKind: string | null;
  refId: string | null;
  note: string;
  memo: string;
}

export interface JourneyAudit {
  userId: string | null;
  action: string;
  entity: string;
  entityId: string;
  metadata: { customerKey: string; bucketKey: string; from: { stage: string }; to: { stage: string }; event: string; by?: string; agent?: string };
}

export interface JourneyWriteDb {
  consultingPolicyJourney: {
    updateMany(args: { where: { id: string; version: number }; data: Partial<JourneyFields> & { version: number } }): PromiseLike<{ count: number }>;
    createManyAndReturn(args: {
      data: Array<NewJourney & Partial<JourneyFields>>;
      skipDuplicates: true;
      select: { id: true };
    }): PromiseLike<Array<{ id: string }>>;
  };
  consultingPolicyJourneyEvent: { createMany(args: { data: JourneyEvent[] }): PromiseLike<unknown> };
  auditLog: { createMany(args: { data: JourneyAudit[] }): PromiseLike<unknown> };
}

const NOTE_LIMIT = 200;

/**
 * 단계 줄마다 이동을 저장한다. 이동이 없는 건은 건너뛴다.
 * 읽은 뒤 줄이 바뀌었거나 먼저 생겼으면 `stale()` 을 던진다 — 거래가 되돌려져 아무것도 남지 않는다.
 */
export async function writeStageMoves(
  db: JourneyWriteDb,
  saves: readonly StageSave[],
  { actor, at, stale }: { actor: JourneyActor; at: Date; stale: () => Error },
): Promise<SavedStage[]> {
  const written: SavedStage[] = [];
  const events: JourneyEvent[] = [];
  for (const { journey, moves, change } of saves) {
    const last = moves.at(-1);
    if (!last) continue;
    const { id, version } = await writeRow(db, journey, { ...change, stage: last.to }, stale);
    const before = "id" in journey ? journey : NEW_FIELDS;
    const made = moves.map(
      (move, seq): JourneyEvent => ({
        id: crypto.randomUUID(),
        journeyId: id,
        customerKey: journey.customerKey,
        bucketKey: journey.bucketKey,
        attempt: change.attempt ?? before.attempt,
        at: move.at ?? at,
        seq,
        action: move.action,
        fromStage: move.from,
        toStage: move.to,
        decision: move.decision ?? null,
        result: move.result ?? null,
        before: snapshotOf(before),
        via: actor.via,
        byUserId: actor.erpUserId,
        byName: actor.name,
        byAgent: actor.agent ?? "",
        refKind: move.ref?.kind ?? null,
        refId: move.ref?.id ?? null,
        note: (move.note ?? "").slice(0, NOTE_LIMIT),
        memo: move.memo ?? "",
      }),
    );
    events.push(...made);
    written.push({ id, version, eventIds: made.map((event) => event.id) });
  }
  if (events.length > 0) {
    await db.consultingPolicyJourneyEvent.createMany({ data: events });
    await db.auditLog.createMany({ data: events.map((event) => auditOf(event, actor)) });
  }
  return written;
}

async function writeRow(
  db: JourneyWriteDb,
  journey: JourneyRow | NewJourney,
  change: Partial<JourneyFields>,
  stale: () => Error,
): Promise<{ id: string; version: number }> {
  if (!("id" in journey)) {
    const [made] = await db.consultingPolicyJourney.createManyAndReturn({ data: [{ ...journey, ...change }], skipDuplicates: true, select: { id: true } });
    if (!made) throw stale();
    return { id: made.id, version: 1 };
  }
  const { id } = journey;
  const version = journey.version + 1;
  const { count } = await db.consultingPolicyJourney.updateMany({ where: { id, version: journey.version }, data: { ...change, version } });
  if (count !== 1) throw stale();
  return { id, version };
}

/** `event` 가 없는 감사 기록만 옛 기록 채우기가 옮긴다. 빠뜨리면 같은 일이 두 줄이 된다. */
function auditOf(event: JourneyEvent, actor: JourneyActor): JourneyAudit {
  return {
    userId: actor.erpUserId,
    action: `consulting-policy-${event.action}`,
    entity: "ConsultingPolicyJourney",
    entityId: event.journeyId,
    metadata: {
      customerKey: event.customerKey,
      bucketKey: event.bucketKey,
      from: { stage: event.fromStage },
      to: { stage: event.toStage },
      event: event.id,
      ...(actor.erpUserId === null && { by: actor.name || "자동" }),
      ...(actor.agent && { agent: actor.agent }),
    },
  };
}
