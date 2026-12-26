/** 읽기 한 줄이 어느 고객 · 어느 정책 이야기인지 — 기록과 정책 단계 읽기가 같은 뜻으로 읽는다. */
import { ownKeysOf } from "../policy-deadline/guide-load";
import type { JourneyCaseRow, JourneyCustomer } from "./action-types";
import type { LoggedEvent } from "./event-log";
import { squash } from "./linked";

/** 통화 · 메일 · 카카오톡을 읽은 줄(`ConsultingCallReading`). */
export interface ReadingRow {
  id: string;
  sourceKind: string;
  sourceId: string;
  customerKey: string;
  calledOn: string;
  calledAt: Date;
  status: string;
  names: unknown;
  stages: unknown;
}

/** 이 고객의 읽기인가. 전화번호는 두 업체가 같이 쓸 수 있어 본 열쇠만 믿고, 전화번호로 적힌 메일은 믿지 않는다. */
export function isOwnReading(reading: { sourceKind: string; customerKey: string }, customer: JourneyCustomer): boolean {
  return ownKeysOf(customer).includes(reading.customerKey) && (reading.sourceKind !== "email" || !reading.customerKey.startsWith("p:"));
}

export const isCall = ({ sourceKind }: { sourceKind: string }): boolean => sourceKind === "tiro" || sourceKind === "channeltalk";

export const sourceOf = ({ sourceKind, sourceId }: { sourceKind: string; sourceId: string }) => ({ sourceKind, sourceId });

export const sourceKey = ({ sourceKind, sourceId }: { sourceKind: string; sourceId: string }): string => `${sourceKind}:${sourceId}`;

/** 채널톡 녹음과 티로 받아쓰기를 같은 통화로 보는 간격. */
const SAME_CALL_MS = 10 * 60_000;

export const sameCall = (a: ReadingRow, b: ReadingRow): boolean => Math.abs(a.calledAt.getTime() - b.calledAt.getTime()) <= SAME_CALL_MS;

type LinkEvent = Pick<LoggedEvent, "action" | "refKind" | "refId" | "at" | "byName">;

export const isReadingLink = (event: LinkEvent): boolean => event.refKind === "reading" && (event.action === "link" || event.action === "unlink");

/** 지금 붙어 있는 읽기 — 읽기 줄 번호마다 마지막이 「붙이기」인 것. */
export function linkedReadings<Event extends LinkEvent>(events: readonly Event[]): Map<string, Event> {
  const last = new Map(
    events
      .filter(isReadingLink)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((event) => [event.refId!, event]),
  );
  return new Map([...last].filter(([, event]) => event.action === "link"));
}

const textsOf = (list: unknown, key: string): string[] =>
  Array.isArray(list)
    ? list.flatMap((item: Record<string, unknown> | null) => {
        const value = item?.[key];
        return typeof value === "string" ? [squash(value)] : [];
      })
    : [];

/** 읽기에 나온 정책 이름이 가리키는 이 고객의 정책이 하나뿐이면 그 열쇠. */
export function onlyPolicyOf(reading: Pick<ReadingRow, "names" | "stages">, rows: readonly JourneyCaseRow[]): string | undefined {
  const names = new Set([...textsOf(reading.names, "name"), ...textsOf(reading.stages, "policyName")]);
  const [first, second] = new Set(rows.filter((row) => names.has(squash(row.title))).map((row) => row.bucketKey));
  return second ? undefined : first;
}

/** 읽기에서 이 정책 이름으로 적힌 대목. */
export function stagesNaming({ stages }: Pick<ReadingRow, "stages">, title: string): { quote: string; speaker: string }[] {
  if (!Array.isArray(stages)) return [];
  return stages.flatMap((stage: Record<string, unknown> | null) => {
    const { policyName, quote, speaker } = stage ?? {};
    if (typeof policyName !== "string" || squash(policyName) !== squash(title) || typeof quote !== "string" || !quote) return [];
    return [{ quote, speaker: typeof speaker === "string" ? speaker : "" }];
  });
}
