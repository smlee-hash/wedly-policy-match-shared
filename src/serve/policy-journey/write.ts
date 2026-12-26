/**
 * 단계 줄을 쓰는 한 벌(NO.1092): 단계 줄 · 기록 줄 · 감사 기록을 함께 쓴다.
 *
 * 오늘 안내 · 관제실 · 새벽 맞춤 · 통합 화면이 모두 여기로 단계를 옮긴다. 다른 곳에서 단계 줄을 바로 고치면
 * 그 변경만 「이 건의 기록」에서 빠지고 되돌릴 수도 없다. 부르는 쪽은 한 거래 안에서 부른다.
 */
import type { GuideState } from "../policy-deadline/guide-day";
import type { SideEffect } from "./action-types";
import { NEW_FIELDS, snapshotOf, type JourneyFields, type JourneySnapshot } from "./fields";
import type { MoveAction, StageMove } from "./rules";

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
  | "auto-mark"
  | "auto-match";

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

/** settle = 성과 줄이 뒤로 가서 단계도 따라감, undo = 방금 저장한 것을 되돌림, link = 단계는 그대로인데 성과 줄만 이어짐. */
export type LoggedAction = MoveAction | "settle" | "undo" | "link";

export interface LoggedMove extends Omit<StageMove, "action"> {
  action: LoggedAction;
  /** 근거. 통화 · 메일을 읽은 줄, 올린 파일, 성과 줄, 되돌린 기록 줄, 옛 감사 기록. */
  ref?: { kind: "reading" | "upload" | "outcome" | "event" | "audit"; id: string };
  /** 화면에 보일 한 줄. 고객 사정은 넣지 않는다. */
  note?: string;
  /** 사람이 덧붙인 글. 그 고객사의 담당자와 관리자에게만 보인다. */
  memo?: string;
  /** 자동으로 옮긴 것은 저장한 때가 아니라 근거가 생긴 때를 적는다. */
  at?: Date;
  /** 한 저장에 까닭이 다른 이동이 섞일 때만 적는다. */
  via?: JourneyVia;
}

/** 새벽 맞춤이 단계와 함께 고치는 칸. */
interface JourneyLabels {
  customerKey: string;
  ownerName: string;
  title: string;
  agency: string;
  applyEnd: string | null;
  goneAt: Date | null;
}

export interface StageSave {
  journey: JourneyRow | NewJourney;
  moves: readonly LoggedMove[];
  /** 단계는 마지막 이동이 정하므로 넣지 않아도 된다. */
  change: Partial<JourneyFields & JourneyLabels>;
  /** 되돌릴 때 함께 돌릴 것. */
  along?: Omit<SavedAlong, "version">;
}

/** 단계 줄과 함께 저장한 것의 앞 값. */
export interface SavedAlong {
  /** 저장한 직후의 단계 줄 판 번호. 한 저장의 기록 줄은 이 값이 같다. */
  version: number;
  /** 저장하기 전 고객사 연락 상태. */
  company?: GuideState;
  /** 이 저장이 적은 고객과 잡은 날. 정책 날짜에서 셈한 날은 적지 않는다. */
  agreed?: string | null;
  sides: SideEffect[];
  basis?: SavedBasis;
}

/** 그 저장의 근거 — 붙인 파일(업로드 번호) · 접수 번호 · 이미 올라와 있던 파일을 확인했는지. */
export interface SavedBasis {
  files?: string[];
  receiptNo?: string;
  confirmed?: true;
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
    updateMany(args: { where: { id: string; version: number }; data: StageSave["change"] & { version: number } }): PromiseLike<{ count: number }>;
    createManyAndReturn(args: {
      data: Array<NewJourney & StageSave["change"]>;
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
  for (const { journey, moves, change, along } of saves) {
    const last = moves.at(-1);
    if (!last) continue;
    const { id, version } = await writeRow(db, journey, { ...change, stage: last.to }, stale);
    const before = "id" in journey ? journey : NEW_FIELDS;
    const row: EventRow = {
      id,
      customerKey: change.customerKey ?? journey.customerKey,
      bucketKey: journey.bucketKey,
      attempt: change.attempt ?? before.attempt,
      before: { ...snapshotOf(before), saved: alongJson({ version, sides: [], ...along }) },
    };
    const made = moves.map((move, seq) => eventOf(row, move, seq, actor, at));
    events.push(...made);
    written.push({ id, version, eventIds: made.map((event) => event.id) });
  }
  await saveEvents(db, events, actor);
  return written;
}

const GONE_ACTOR: JourneyActor = { via: "auto-match", name: "", erpUserId: null };

/**
 * 맞는 정책 목록에서 빠지거나(`gone`) 다시 들어온 것을 남긴다.
 * 단계는 그대로라 판 번호를 올리지 않는다 — 올리면 사람이 열어 둔 화면의 저장이 까닭 없이 막힌다.
 */
export async function writeGoneEvents(
  db: Pick<JourneyWriteDb, "consultingPolicyJourneyEvent" | "auditLog">,
  rows: readonly { journey: JourneyRow; gone: boolean }[],
  at: Date,
): Promise<void> {
  const events = rows.map(({ journey, gone }) => {
    const note = gone ? "맞는 정책 목록에서 빠짐" : "맞는 정책 목록에 다시 들어옴";
    return eventOf({ ...journey, before: snapshotOf(journey) }, { action: "gone", from: journey.stage, to: journey.stage, note }, 0, GONE_ACTOR, at);
  });
  await saveEvents(db, events, GONE_ACTOR);
}

/** 통화 · 메일 한 건을 이 건의 기록에 붙이거나 뗀다. 단계도 판 번호도 그대로다. */
export async function writeReadingLink(
  db: Pick<JourneyWriteDb, "consultingPolicyJourneyEvent" | "auditLog">,
  journey: JourneyRow,
  link: { action: "link" | "unlink"; ref: { kind: string; id: string }; note?: string },
  { actor, at }: { actor: JourneyActor; at: Date },
): Promise<void> {
  const { stage } = journey;
  await saveEvents(db, [eventOf({ ...journey, before: snapshotOf(journey) }, { ...link, from: stage, to: stage }, 0, actor, at)], actor);
}

/** 닫은 물음을 적는다. 단계와 상관없는 칸이라 판 번호를 올리지 않는다. */
export async function writeSuggestDismissed(db: SuggestWriteDb, journeyId: string, suggestDismissed: string): Promise<void> {
  await db.consultingPolicyJourney.updateMany({ where: { id: journeyId }, data: { suggestDismissed } });
}

export interface SuggestWriteDb {
  consultingPolicyJourney: { updateMany(args: { where: { id: string }; data: { suggestDismissed: string } }): PromiseLike<{ count: number }> };
}

interface EventRow {
  id: string;
  customerKey: string;
  bucketKey: string;
  attempt: number;
  before: JourneySnapshot;
}

/** 빈 목록과 빈 글은 적지 않는다. */
const basisJson = ({ files, receiptNo, confirmed }: SavedBasis): JourneySnapshot => ({
  ...(files?.length ? { files } : {}),
  ...(receiptNo ? { receiptNo } : {}),
  ...(confirmed && { confirmed }),
});

function alongJson({ version, company, agreed, sides, basis }: SavedAlong): JourneySnapshot {
  const kept = basis ? basisJson(basis) : {};
  return {
    version,
    sides,
    ...(company && { company: { ...company } }),
    ...(agreed !== undefined && { agreed }),
    ...(Object.keys(kept).length > 0 && { basis: kept }),
  };
}

type EventMove = Omit<LoggedMove, "action" | "from" | "to" | "ref"> & { action: string; from: string; to: string; ref?: { kind: string; id: string } };

function eventOf(row: EventRow, move: EventMove, seq: number, actor: JourneyActor, at: Date): JourneyEvent {
  return {
    id: crypto.randomUUID(),
    journeyId: row.id,
    customerKey: row.customerKey,
    bucketKey: row.bucketKey,
    attempt: row.attempt,
    at: move.at ?? at,
    seq,
    action: move.action,
    fromStage: move.from,
    toStage: move.to,
    decision: move.decision ?? null,
    result: move.result ?? null,
    before: row.before,
    via: move.via ?? actor.via,
    byUserId: actor.erpUserId,
    byName: actor.name,
    byAgent: actor.agent ?? "",
    refKind: move.ref?.kind ?? null,
    refId: move.ref?.id ?? null,
    note: (move.note ?? "").slice(0, NOTE_LIMIT),
    memo: move.memo ?? "",
  };
}

async function saveEvents(db: Pick<JourneyWriteDb, "consultingPolicyJourneyEvent" | "auditLog">, events: JourneyEvent[], actor: JourneyActor): Promise<void> {
  if (events.length === 0) return;
  await db.consultingPolicyJourneyEvent.createMany({ data: events });
  await db.auditLog.createMany({ data: events.map((event) => auditOf(event, actor)) });
}

async function writeRow(
  db: JourneyWriteDb,
  journey: JourneyRow | NewJourney,
  change: StageSave["change"],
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
