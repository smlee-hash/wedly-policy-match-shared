/**
 * 「처음 맡은 사람에게 도움이 되나」(NO.1092 「아」) — 처음 맡은 사람과 그 밖의 사람을 나란히 센다(순수 함수).
 * 답에는 수만 싣는다. 고객 열쇠 · 상호 · 담당자 이름은 내보내지 않는다.
 */
import { businessDaysBetween } from "../policy-deadline/guide-day";
import type { IsDayOff } from "../policy-deadline/business-days";
import { kstDateKey } from "../policy-deadline/kst";
import { reviewedRows, warningKindsOf } from "./stats";
import type { BlockerKind, CaseRow } from "./types";

export const NEWCOMER_DAYS = 90;
export const NEWCOMER_MIN = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewcomerJourney {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  /** 이 고객의 지금 책임 담당 이름들. 비었으면 셈에서 뺀다 */
  owners: string[];
  firstSeenAt: Date;
  guidedAt: Date | null;
  decidedAt: Date | null;
  appliedAt: Date | null;
  closedAt: Date | null;
  /** 「다시 도전」을 눌러 생긴 결정이면 true — 안내부터 고객 답까지에서 뺀다 */
  retryDecision: boolean;
}

export interface NewcomerInput {
  journeys: NewcomerJourney[];
  cases: CaseRow[];
  /** 업무 목록에서 읽은 담당자별 가장 이른 날 */
  firstDays: { name: string; at: Date }[];
  uses: { kind: string; customerKey: string; bucketKey: string }[];
  isDayOff: IsDayOff;
}

export interface Share {
  count: number;
  of: number;
}

export interface NewcomerReport {
  /** 두 묶음 모두 5건이 넘는 구간만. 하나도 없으면 빈 배열 */
  speed: { from: "guided" | "decided" | "applied"; to: "decided" | "applied" | "closed"; newcomer: number; others: number }[];
  /** 날짜가 비거나 뒤바뀌어 어느 구간에서든 빠진 건 수 */
  speedSkipped: number;
  applied: { newcomer: Share; others: Share } | null;
  stuckAgain: { newcomer: Share; others: Share } | null;
  used: { opened: number; taken: number };
}

type Group = "newcomer" | "others";
type Grouped = { journey: NewcomerJourney; group: Group };

const STEPS = [
  { from: "guided", to: "decided" },
  { from: "decided", to: "applied" },
  { from: "applied", to: "closed" },
] as const;

const journeyKey = (one: { customerKey: string; ownerName: string; bucketKey: string }) =>
  JSON.stringify([one.customerKey, one.ownerName, one.bucketKey]);

/** 담당이 있는 건만 두 묶음으로 가른다. 첫날을 1일째로 센다. */
function groupsOf({ journeys, firstDays }: NewcomerInput): Grouped[] {
  const first = new Map<string, string>();
  const note = (name: string, at: Date) => {
    const day = kstDateKey(at);
    if (day < (first.get(name) ?? "9999")) first.set(name, day);
  };
  for (const { name, at } of firstDays) note(name, at);
  for (const journey of journeys) for (const name of journey.owners) note(name, journey.firstSeenAt);

  return journeys.flatMap((journey): Grouped[] => {
    if (journey.owners.length === 0) return [];
    const start = Date.parse(kstDateKey(journey.firstSeenAt));
    const isNew = journey.owners.every((name) => (start - Date.parse(first.get(name) as string)) / DAY_MS < NEWCOMER_DAYS);
    return [{ journey, group: isNew ? "newcomer" : "others" }];
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

function speedOf(grouped: Grouped[], isDayOff: IsDayOff): Pick<NewcomerReport, "speed" | "speedSkipped"> {
  const skipped = new Set<NewcomerJourney>();
  const speed: NewcomerReport["speed"] = [];
  for (const { from, to } of STEPS) {
    const days: Record<Group, number[]> = { newcomer: [], others: [] };
    for (const { journey, group } of grouped) {
      const end = journey[`${to}At`];
      const start = journey[`${from}At`];
      if (!end) continue; // 아직
      if (from === "applied" && !start) continue; // 신청하지 않고 끝난 건
      const startDay = start && kstDateKey(start);
      const endDay = kstDateKey(end);
      if (!startDay || endDay < startDay || (from === "guided" && journey.retryDecision)) skipped.add(journey);
      else days[group].push(businessDaysBetween(startDay, endDay, isDayOff));
    }
    if (days.newcomer.length >= NEWCOMER_MIN && days.others.length >= NEWCOMER_MIN) {
      speed.push({ from, to, newcomer: median(days.newcomer), others: median(days.others) });
    }
  }
  return { speed, speedSkipped: skipped.size };
}

const emptyShares = (): Record<Group, Share> => ({ newcomer: { count: 0, of: 0 }, others: { count: 0, of: 0 } });
const enough = (shares: Record<Group, Share>) =>
  shares.newcomer.of >= NEWCOMER_MIN && shares.others.of >= NEWCOMER_MIN ? shares : null;

function appliedOf(grouped: Grouped[]): NewcomerReport["applied"] {
  const shares = emptyShares();
  for (const { journey, group } of grouped) {
    if (!journey.guidedAt) continue;
    shares[group].of += 1;
    if (journey.appliedAt) shares[group].count += 1;
  }
  return enough(shares);
}

/**
 * 그 건이 끝나던 때 떠 있었을 경고로 또 막혔나.
 * 한 정책에 사례가 몰려도 한 번만 훑는다 — 끝난 차례로 보면서, 그보다 먼저 돌아보기를 마친 사례를 분류별 수에 더해 간다.
 */
function stuckAgainOf(grouped: Grouped[], cases: CaseRow[]): NewcomerReport["stuckAgain"] {
  const groupByKey = new Map(grouped.map(({ journey, group }) => [journeyKey(journey), group]));
  const policies = new Map<string, ReturnType<typeof reviewedRows>>();
  for (const row of reviewedRows(cases)) {
    const rows = policies.get(row.bucketKey);
    if (rows) rows.push(row);
    else policies.set(row.bucketKey, [row]);
  }

  const shares = emptyShares();
  for (const rows of policies.values()) {
    const ended = rows
      .flatMap((row) => {
        const group = groupByKey.get(journeyKey(row));
        return row.closedAt && group ? [{ row, group, closedAt: row.closedAt }] : [];
      })
      .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime());
    rows.sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime());

    const counts = new Map<string, number>();
    const add = (row: CaseRow, by: number) => {
      for (const kind of new Set(row.blockerKinds)) counts.set(kind, (counts.get(kind) ?? 0) + by);
    };
    let seen = 0;
    for (const { row, group, closedAt } of ended) {
      for (; seen < rows.length && rows[seen].reviewedAt < closedAt; seen += 1) add(rows[seen], 1);
      // 자기 자신은 경고 재료가 아니다. 이미 더했으면 잠깐 뺐다가 되돌린다.
      const self = row.reviewedAt < closedAt;
      if (self) add(row, -1);
      const kinds = warningKindsOf(seen - Number(self), counts);
      if (self) add(row, 1);
      if (kinds.size === 0) continue;
      shares[group].of += 1;
      if (row.blockerKinds.some((kind) => kinds.has(kind as BlockerKind))) shares[group].count += 1;
    }
  }
  return enough(shares);
}

function usedOf(uses: NewcomerInput["uses"]): NewcomerReport["used"] {
  const opened = new Set<string>();
  let taken = 0;
  for (const { kind, customerKey, bucketKey } of uses) {
    if (kind === "taken") taken += 1;
    else if (kind === "opened" && customerKey) opened.add(JSON.stringify([customerKey, bucketKey]));
  }
  return { opened: opened.size, taken };
}

export function newcomerReport(input: NewcomerInput): NewcomerReport {
  const grouped = groupsOf(input);
  return {
    ...speedOf(grouped, input.isDayOff),
    applied: appliedOf(grouped),
    stuckAgain: stuckAgainOf(grouped, input.cases),
    used: usedOf(input.uses),
  };
}
