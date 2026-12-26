/** 단계 기록을 읽는 규칙(NO.1092). 되돌리기 · 히스토리 · 고객사 연락 상태가 「되돌린 저장」과 「오늘 끝」을 같은 뜻으로 읽는다. */
import { keysOf } from "../policy-deadline/guide-load";
import { kstDateKey } from "../policy-deadline/kst";
import type { JourneyCustomer } from "./action-types";
import type { JourneySnapshot } from "./fields";
import type { JourneyActor, SavedAlong, SavedBasis } from "./write";

export interface LoggedEvent {
  id: string;
  journeyId: string;
  bucketKey: string;
  attempt: number;
  at: Date;
  seq: number;
  action: string;
  fromStage: string | null;
  toStage: string | null;
  decision: string | null;
  before: unknown;
  via: string;
  byUserId: string | null;
  byName: string;
  refKind: string | null;
  refId: string | null;
}

export interface OfJourney {
  customerKey: { in: string[] };
  bucketKey: string;
  journeyId: string;
}

/** 한 건의 기록. 기록 표의 색인은 고객 · 정책 열쇠라 줄 번호만으로 찾으면 표 전체를 훑는다. */
export const ofJourney = (customer: JourneyCustomer, row: { id: string; bucketKey: string }): OfJourney => ({
  customerKey: { in: keysOf(customer) },
  bucketKey: row.bucketKey,
  journeyId: row.id,
});

const isRecord = (value: unknown): value is JourneySnapshot => typeof value === "object" && value !== null && !Array.isArray(value);

const isBasis = (value: unknown): value is SavedBasis => {
  if (!isRecord(value)) return false;
  const { files, receiptNo, confirmed } = value;
  return (
    (files === undefined || (Array.isArray(files) && files.every((id) => typeof id === "string"))) &&
    (receiptNo === undefined || typeof receiptNo === "string") &&
    (confirmed === undefined || confirmed === true)
  );
};

/** 저장하기 전 단계 칸. 옛 기록을 옮긴 줄처럼 앞 값이 없으면 null. */
export const beforeOf = (event: Pick<LoggedEvent, "before">): JourneySnapshot | null => (isRecord(event.before) ? event.before : null);

/** 그 저장이 함께 바꾼 것. 옛 기록과 단계를 옮기지 않은 기록에는 없다. */
export function savedAlongOf(event: Pick<LoggedEvent, "before">): SavedAlong | null {
  const saved = beforeOf(event)?.saved;
  if (!isRecord(saved) || typeof saved.version !== "number" || !Array.isArray(saved.sides)) return null;
  const { basis, ...along } = saved;
  // 이 값은 `writeStageMoves` 만 적는다.
  return Object.assign({ version: 0, sides: [] }, along, isBasis(basis) ? { basis } : {});
}

/** 이 사람이 저장한 기록인가. 컨설턴트 앱에는 ERP 계정 번호가 없어 이름으로 가린다. */
export const savedBy = (event: Pick<LoggedEvent, "byUserId" | "byName">, viewer: Pick<JourneyActor, "erpUserId" | "name">): boolean =>
  viewer.erpUserId === null ? event.byUserId === null && event.byName === viewer.name : event.byUserId === viewer.erpUserId;

/**
 * 한 번에 저장한 기록 줄. 안내와 고객 답처럼 두 줄이 함께 남을 수 있다.
 * 자동 기록은 `at` 이 저장한 때가 아니라 근거가 생긴 때라, 시각이 아니라 판 번호로 묶는다.
 */
export function sameSave<Event extends LoggedEvent>(events: readonly Event[], event: LoggedEvent): Event[] {
  const version = savedAlongOf(event)?.version;
  return events.filter((other) =>
    version === undefined ? other.id === event.id : other.journeyId === event.journeyId && savedAlongOf(other)?.version === version,
  );
}

/** 되돌린 저장과 「되돌림」 줄을 뺀 기록. 차례는 그대로다. */
export function liveEvents<Event extends LoggedEvent>(events: readonly Event[]): Event[] {
  const gone = new Set<string>();
  for (const event of events) {
    if (event.action !== "undo") continue;
    gone.add(event.id);
    const undone = events.find((other) => other.id === event.refId);
    if (undone) for (const { id } of sameSave(events, undone)) gone.add(id);
  }
  return events.filter((event) => !gone.has(event.id));
}

/** 저장한 차례. 자동 기록은 `at` 이 저장한 때가 아니라 근거가 생긴 때라 판 번호로 먼저 가른다. */
export function bySave(a: LoggedEvent, b: LoggedEvent): number {
  const version = (event: LoggedEvent) => savedAlongOf(event)?.version ?? 0;
  return version(a) - version(b) || a.at.getTime() - b.at.getTime() || a.seq - b.seq;
}

/** 단계는 그대로인 줄 — 통화 · 성과 줄을 잇고 푼 것, 맞는 정책 목록의 변화. */
const NOT_MOVES: ReadonlySet<string> = new Set(["link", "unlink", "gone"]);

/** 되돌리지 않은 이동을 저장한 차례로. */
export const movesOf = <Event extends LoggedEvent>(events: readonly Event[]): Event[] =>
  liveEvents(events)
    .filter((event) => !NOT_MOVES.has(event.action))
    .sort(bySave);

/**
 * 오늘 한 건의 일을 마쳤나. `moves` 는 그 건의 `movesOf` 다.
 * 미루기 · 막혔어요만 한 것은 끝이 아니고, 마지막 이동이 앞 단계로 되돌린 것이면 다시 할 일이다.
 */
export const doneOn = (moves: readonly LoggedEvent[], today: string): boolean =>
  moves.at(-1)?.action !== "rewind" &&
  moves.some((event) => event.action !== "delay" && event.action !== "stuck" && kstDateKey(event.at) === today);
