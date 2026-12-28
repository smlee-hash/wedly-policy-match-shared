// 「오늘 할 일」의 차례 — 할 일을 여섯 종류로 묶고, 위에서부터 하면 되는 한 줄로 세운다. 화면은 이 셈만 그린다.
import type { DutyDone, DutyLine } from "../../../serve/policy-work/duty";
import { compareToday, type TodayGroups } from "../work-rows";
import type { TodayLine } from "./today-line";

/** 위쪽 여섯 칸. 이 차례 그대로 그린다. */
export const TODAY_KINDS = ["call", "docs", "apply", "result", "recv", "fee"] as const;
export type TodayKind = (typeof TODAY_KINDS)[number];
/** `rec` 는 틈날 때 정리할 기록, `owner` 는 관리자에게 한 줄로 묶는 담당 정하기. */
export type TodayBucket = TodayKind | "rec" | "owner";
/** 여섯 칸이나 「늦은 일 먼저」로 거른 것. */
export type TodayFilter = TodayKind | "late" | null;

/** 서버가 만드는 할 일 종류 전부. 빠진 종류가 있으면 시험이 멈춘다. */
export const KIND_BUCKETS: Readonly<Record<string, TodayBucket>> = {
  first_contact: "call",
  promise: "call",
  set_date: "call",
  check_in: "call",
  answer: "call",
  first_guide: "call",
  guide: "call",
  next_chance: "call",
  interview: "call",
  docs: "docs",
  basics: "docs",
  proof: "docs",
  contract: "docs",
  apply: "apply",
  review: "result",
  received: "recv",
  invoice: "fee",
  paid: "fee",
  owner: "owner",
  fill: "rec",
  link: "rec",
  call_note: "rec",
  look_back: "rec",
  deal: "rec",
  plan: "rec",
  // 피드백은 고객에게 전화하지 않는 우리 일이라 전화 칸에 넣지 않는다.
  ai_feedback: "rec",
  coach_feedback: "rec",
  merge_feedback: "rec",
};

/** 화면이 아직 모르는 종류는 숨기지 않고 전화할 곳에 둔다. */
export function bucketOf({ kind, reason }: Pick<DutyLine, "kind" | "reason">): TodayBucket {
  if (kind === "proof" && reason === "proof_amount") return "rec";
  return Object.hasOwn(KIND_BUCKETS, kind) ? KIND_BUCKETS[kind] : "call";
}

/** 목록 한 줄. 같은 고객에게 걸 전화는 구역이 달라도 한 줄에 함께 들어, 두 번 전화하지 않는다. */
export interface TodayEntry {
  kind: TodayKind;
  /** 든 일 가운데 가장 급한 것의 구역. */
  when: "now" | "late" | "today";
  /** 할 날이 지난 일이 하나라도 들었는가. */
  late: boolean;
  /** 급한 차례. 첫 줄이 지금 할 일이고 나머지는 이번 전화로 함께 할 일이다. */
  lines: [DutyLine, ...DutyLine[]];
}
export interface TodaySection {
  kind: TodayKind;
  when: "late" | "today";
  entries: TodayEntry[];
}
/** `late` · `today` 는 고객 수(곳), `left` · `finished` 는 할 일 수(건). */
export interface KindCount {
  late: number;
  today: number;
  left: number;
  finished: number;
}
export interface TodayPlan {
  now: TodayEntry[];
  sections: TodaySection[];
  kinds: Record<TodayKind, KindCount>;
  records: DutyLine[];
  ownerless: DutyLine[];
  soon: DutyLine[];
  done: DutyDone[];
  left: number;
  late: number;
  finished: number;
  total: number;
}

/** 신청은 마감 때문에 전화보다 먼저다. 늦은 일은 고객이 내야 할 것부터 챙긴다. */
const TODAY_ORDER: readonly TodayKind[] = ["apply", "call", "docs", "result", "recv", "fee"];
const LATE_ORDER: readonly TodayKind[] = ["apply", "docs", "call", "result", "recv", "fee"];

const SEOUL_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** 서울 시각 「HH:MM」. */
export const seoulTime = (at: Date): string => SEOUL_TIME.format(at);

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 오늘 할 일에 정해진 시각(HH:MM). 없으면 null. */
export function timeOf(line: Pick<DutyLine, "dueAt" | "facts"> & Pick<TodayLine, "time">): string | null {
  if (line.time && CLOCK.test(line.time)) return line.time;
  if (line.dueAt) {
    const at = new Date(line.dueAt);
    return Number.isNaN(at.getTime()) ? null : seoulTime(at);
  }
  const time = line.facts.dueTime;
  return typeof time === "string" && CLOCK.test(time) ? time : null;
}

/** 고객과 정한 날 · 마감 · 돈의 기한이 지난 일. 우리가 정한 차례(`backlog`)는 기한이 지났어도 오늘 일이다. */
export const isLate = (line: Pick<DutyLine, "dueOn" | "backlog">, today: string): boolean => line.dueOn < today && !line.backlog;

/** 우리가 정한 차례는 같은 묶음에서 고객과 정한 오늘 일 뒤에, 오래 밀린 것부터 선다. */
const compareOurs = (a: DutyLine, b: DutyLine, today: string): number => {
  const placed = (line: DutyLine) => (line.backlog ? { ...line, dueOn: `${today} ${line.dueOn}` } : line);
  return compareToday(placed(a), placed(b));
};

/** 오늘 접수가 끝나는 신청. */
export const closesToday = (line: Pick<DutyLine, "kind" | "applyEnd">, today: string): boolean => line.kind === "apply" && line.applyEnd === today;

function isNow(line: DutyLine, today: string, now: string): boolean {
  if (closesToday(line, today)) return true;
  const time = line.dueOn === today ? timeOf(line) : null;
  return time !== null && time <= now;
}

/** 띠로 알릴 일 하나. 마감은 온종일 그대로라, 시각이 된 약속이 있으면 그것부터다. 목록의 차례는 바꾸지 않는다. */
export const hotOf = (now: readonly TodayEntry[], today: string): TodayEntry | undefined => now.find(({ lines }) => !closesToday(lines[0], today)) ?? now[0];

const WHENS = ["now", "late", "today"] as const;
type LinesBy = Record<TodayEntry["when"], Map<TodayKind, DutyLine[]>>;

/** 급한 구역부터 훑는다. 전화는 같은 고객의 첫 줄에 모으고, 나머지는 한 줄에 할 일 하나다. */
function entriesOf(by: LinesBy, kind: TodayKind, today: string): TodayEntry[] {
  const entries: TodayEntry[] = [];
  const byCustomer = new Map<string, TodayEntry>();
  for (const when of WHENS) {
    for (const line of by[when].get(kind) ?? []) {
      const late = isLate(line, today);
      const same = kind === "call" && line.customerKey ? byCustomer.get(line.customerKey) : undefined;
      if (same) {
        same.lines.push(line);
        same.late ||= late;
        continue;
      }
      const entry: TodayEntry = { kind, when, late, lines: [line] };
      entries.push(entry);
      byCustomer.set(line.customerKey, entry);
    }
  }
  return entries;
}

const isKind = (bucket: TodayBucket): bucket is TodayKind => bucket !== "rec" && bucket !== "owner";

/** `now` 는 서울 시각 「HH:MM」. 늦은 칸 말고는 묶음 안의 차례가 `todayGroups` 가 세운 그대로다. */
export function todayPlan(groups: TodayGroups, today: string, now: string): TodayPlan {
  const records: DutyLine[] = [];
  const ownerless: DutyLine[] = [];
  const by: LinesBy = { now: new Map(), late: new Map(), today: new Map() };
  const sort = (lines: readonly DutyLine[], when: "late" | "today") => {
    for (const line of lines) {
      const bucket = bucketOf(line);
      if (bucket === "rec") records.push(line);
      else if (bucket === "owner") ownerless.push(line);
      else {
        const into = by[isNow(line, today, now) ? "now" : when];
        into.set(bucket, [...(into.get(bucket) ?? []), line]);
      }
    }
  };
  const ours = groups.late.filter((line) => !isLate(line, today));
  const own = groups.today.flatMap((group) => group.lines);
  sort(
    groups.late.filter((line) => isLate(line, today)),
    "late",
  );
  sort(ours.length > 0 ? [...own, ...ours].sort((a, b) => compareOurs(a, b, today)) : own, "today");
  // 한 칸에 여러 종류가 모이므로, 늦은 칸은 오래 늦은 일부터 다시 세운다.
  for (const [kind, lines] of by.late) by.late.set(kind, [...lines].sort((a, b) => a.dueOn.localeCompare(b.dueOn)));

  const entries = TODAY_ORDER.flatMap((kind) => entriesOf(by, kind, today));
  const sectionsOf = (when: "late" | "today", order: readonly TodayKind[]): TodaySection[] =>
    order.flatMap((kind) => {
      const own = entries.filter((entry) => entry.when === when && entry.kind === kind);
      return own.length > 0 ? [{ kind, when, entries: own }] : [];
    });
  const finishedKinds = groups.finished.map((entry) => bucketOf({ kind: entry.kind, reason: "" })).filter(isKind);

  const count = (kind: TodayKind): KindCount => {
    const own = entries.filter((entry) => entry.kind === kind);
    const late = own.filter((entry) => entry.late).length;
    return {
      late,
      today: own.length - late,
      left: own.reduce((sum, entry) => sum + entry.lines.length, 0),
      finished: finishedKinds.filter((done) => done === kind).length,
    };
  };
  const kinds: Record<TodayKind, KindCount> = {
    call: count("call"),
    docs: count("docs"),
    apply: count("apply"),
    result: count("result"),
    recv: count("recv"),
    fee: count("fee"),
  };
  const all = entries.flatMap((entry) => entry.lines);
  return {
    now: entries.filter((entry) => entry.when === "now"),
    sections: [...sectionsOf("late", LATE_ORDER), ...sectionsOf("today", TODAY_ORDER)],
    kinds,
    records,
    ownerless,
    soon: groups.soon,
    // 정리한 기록은 고객 일이 아니라 「오늘 끝낸 일」에 넣지 않는다.
    done: groups.done.filter(({ kind }) => bucketOf({ kind, reason: "" }) !== "rec").sort((a, b) => b.at.localeCompare(a.at)),
    left: all.length,
    late: all.filter((line) => isLate(line, today)).length,
    finished: finishedKinds.length,
    total: all.length + finishedKinds.length,
  };
}

/** 거른 목록과 위에서부터의 차례. 화면의 번호와 앞 · 뒤 단추가 이 차례를 쓴다. */
export function viewPlan(plan: Pick<TodayPlan, "now" | "sections">, filter: TodayFilter): { now: TodayEntry[]; sections: TodaySection[]; queue: TodayEntry[] } {
  const shows = (entry: TodayEntry): boolean => !filter || (filter === "late" ? entry.late : entry.kind === filter);
  const now = plan.now.filter(shows);
  const sections = plan.sections.flatMap((section) => {
    const entries = section.entries.filter(shows);
    return entries.length > 0 ? [{ ...section, entries }] : [];
  });
  return { now, sections, queue: [...now, ...sections.flatMap((section) => section.entries)] };
}

/** 그 할 일이 든 줄의 자리. 없으면 -1. */
export const placeOf = (queue: readonly TodayEntry[], id: string | null): number =>
  id === null ? -1 : queue.findIndex((entry) => entry.lines.some((line) => line.id === id));
