// 캘린더 — 「오늘 할 일」과 같은 할 일 줄을 날짜 칸으로 보인다. 할 일의 기한은 여기서 따로 셈하지 않는다.
// 할 일에 없는 것은 정책 마감과 아직 오지 않은 통화 약속뿐이다.
import { addDays } from "../../serve/policy-deadline/business-days";
import type { DutyLine } from "../../serve/policy-work/duty";
import { caseId } from "../../serve/policy-work/types";
import { dutyText } from "./duty-text";
import { compareToday, dutyShown, isCaseDuty, matchesQuery, ownsCompany, todayGroups, waitingCases, type WorkIndex } from "./work-rows";
import type { CalendarKind, WorkState } from "./work-state";

export interface CalendarRow {
  day: string;
  kind: CalendarKind;
  /** 어느 고객의 통화인지 모르면 빈 글자. */
  customerKey: string;
  companyName: string;
  bucketKey: string | null;
  title: string;
  /** 끝남 — 신청했거나 끝난 건의 마감. 달력 칸과 건수에는 나오지 않는다. */
  done: boolean;
  /** 지남. */
  overdue: boolean;
  /** 할 일에서 온 줄의 열쇠. */
  dutyId: string | null;
}

/** 승인 시안의 캘린더 이름(cal-06). 여기 없는 할 일은 「오늘 할 일」의 이름 그대로다. */
const CALENDAR_NAME: Record<string, string> = {
  first_guide: "안내 기한",
  guide: "안내 기한",
  answer: "다시 연락",
  apply: "서류와 신청",
  review: "결과 확인",
  look_back: "돌아보기 남기기",
  promise: "통화 약속",
};

function calendarName(duty: DutyLine): string {
  const guiding = duty.kind === "guide" || duty.kind === "first_guide";
  if (guiding && (duty.movedFrom || duty.reason === "asked_later")) return "다시 볼 날";
  return CALENDAR_NAME[duty.kind] ?? dutyText(duty).title;
}

const KIND_ORDER: readonly CalendarKind[] = ["deadline", "call", "due"];
/** 같은 날 · 같은 종류 안의 차례(cal-03). 고객 할 일이 0, 정책 건은 다시 연락부터다. */
const AGAIN_RANK = 1;
const caseRank = (duty: DutyLine): number => {
  if (!isCaseDuty(duty)) return 0;
  if (duty.kind === "guide") return duty.reason === "guide_closing" ? 3 : 4;
  return { answer: AGAIN_RANK, apply: 2, review: 5, look_back: 6 }[duty.kind] ?? 7;
};
const CELL_LINES = 3;

/** 할 일을 읽지 못했으면 null. */
export function calendarRows(index: WorkIndex, state: WorkState, today: string): CalendarRow[] | null {
  const result = index.data.duties;
  if (!result) return null;
  const rows: CalendarRow[] = [];
  const ranks = new Map<CalendarRow, number>();
  const add = (row: Omit<CalendarRow, "overdue">, rank = 0) => {
    const full = { ...row, overdue: !row.done && row.day < today };
    ranks.set(full, rank);
    rows.push(full);
  };

  // 할 일이 이미 선 날(뒤로 민 원래 날 포함)에는 약속 날짜를 한 번 더 싣지 않는다.
  const called = new Set<string>();
  const worked = new Set<string>();
  // 소속에 가려진 일도 그날 선 일이라 색인의 전부를 본다.
  for (const duty of [...index.dutiesByCompany.values()].flat()) {
    for (const day of [duty.dueOn, duty.movedFrom]) {
      if (!day) continue;
      if (duty.group === "contact") called.add(`${duty.customerKey}|${day}`);
      if (duty.bucketKey) worked.add(`${caseId(duty.customerKey, duty.bucketKey)}|${day}`);
    }
  }

  for (const duty of [...result.duties].sort(compareToday)) {
    if (!dutyShown(state, duty)) continue;
    const { customerKey, companyName, bucketKey } = duty;
    // 고객 답 받기는 정책 할 일이지만 전화하는 날이라 「통화 약속」 쪽이다(cal-12).
    const kind: CalendarKind = duty.group === "contact" || duty.kind === "answer" ? "call" : "due";
    add({ day: duty.dueOn, kind, customerKey, companyName, bucketKey, title: calendarName(duty), done: false, dutyId: duty.id }, caseRank(duty));
  }

  const addCall = (customerKey: string, day: string, title: string, bucketKey: string | null) => {
    if (day < today || called.has(`${customerKey}|${day}`)) return;
    called.add(`${customerKey}|${day}`);
    const companyName = index.companies.get(customerKey)!.companyName;
    add({ day, kind: "call", customerKey, companyName, bucketKey, title, done: false, dutyId: null }, bucketKey ? AGAIN_RANK : 0);
  };
  // 손대지 않은 「찾음」까지 넣으면 달력이 넘친다 — 단계 줄이 있거나 할 일이 걸린 건만.
  const cases = index.data.cases
    .filter((item) => ownsCompany(index, state, item.customerKey))
    .map((item) => ({ item, company: index.companies.get(item.customerKey)!, policy: index.policies.get(item.bucketKey) }))
    .filter(({ company, policy }) => matchesQuery(state.q, company.companyName, policy?.title))
    .sort((a, b) => a.company.companyName.localeCompare(b.company.companyName, "ko"));
  for (const { item, company, policy } of cases) {
    const { customerKey, bucketKey, followUpOn } = item;
    if (policy?.applyEnd) {
      const done = item.stage >= 5;
      const { companyName } = company;
      add({ day: policy.applyEnd, kind: "deadline", customerKey, companyName, bucketKey, title: "신청 마감", done, dutyId: null });
    }
    if (followUpOn && !item.finished && !worked.has(`${item.id}|${followUpOn}`)) addCall(customerKey, followUpOn, "다시 연락", bucketKey);
  }
  for (const company of index.data.companies) {
    const { customerKey, nextContactOn } = company;
    if (nextContactOn && ownsCompany(index, state, customerKey) && matchesQuery(state.q, company.companyName)) {
      addCall(customerKey, nextContactOn, "통화 약속", null);
    }
  }

  // 차례까지 같으면 위에서 넣은 차례(「오늘」 차례) 그대로다.
  rows.sort(
    (a, b) => a.day.localeCompare(b.day) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || ranks.get(a)! - ranks.get(b)!,
  );
  return state.calendarKind ? rows.filter((row) => row.kind === state.calendarKind) : rows;
}

/** 종류 고르기의 건수. 종류를 거르기 전의 줄을 넘긴다. */
export function kindCounts(rows: readonly CalendarRow[]): Record<CalendarKind | "all", number> {
  const counts = { all: 0, deadline: 0, call: 0, due: 0 };
  for (const row of rows) {
    if (row.done) continue;
    counts.all += 1;
    counts[row.kind] += 1;
  }
  return counts;
}

/** 고른 날의 일. */
export const dayRows = (rows: readonly CalendarRow[], day: string): CalendarRow[] => rows.filter((row) => row.day === day && !row.done);

export interface CalendarLine {
  /** 그날 이 고객의 첫 일 — 줄의 종류 표시를 정한다. */
  first: CalendarRow;
  /** 「외 N건」의 N. */
  more: number;
}

/** 달력 한 칸 — 고객마다 한 줄, 세 줄까지. `rest` 는 「+N건」의 N. */
export function cellLines(rows: readonly CalendarRow[], day: string): { lines: CalendarLine[]; rest: number } {
  const byCustomer = new Map<string, CalendarLine>();
  for (const row of dayRows(rows, day)) {
    // 고객을 모르는 통화는 서로 다른 일이라 묶지 않는다.
    const key = row.customerKey || `?${row.dutyId}`;
    const line = byCustomer.get(key);
    if (line) line.more += 1;
    else byCustomer.set(key, { first: row, more: 0 });
  }
  const lines = [...byCustomer.values()];
  return { lines: lines.slice(0, CELL_LINES), rest: Math.max(0, lines.length - CELL_LINES) };
}

const weekdayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();

/** 달 표의 칸(일요일 시작) — 앞뒤 달의 날로 주를 채운다. `month` 는 YYYY-MM. */
export function monthCells(month: string): { day: string; inMonth: boolean }[] {
  const first = `${month}-01`;
  const cells: { day: string; inMonth: boolean }[] = [];
  for (let day = addDays(first, -weekdayOf(first)); day.slice(0, 7) <= month || weekdayOf(day) !== 0; day = addDays(day, 1)) {
    cells.push({ day, inMonth: day.slice(0, 7) === month });
  }
  return cells;
}

/** 휴대폰의 주 띠 — 그 날이 든 주의 일요일부터 토요일까지. */
export function weekStrip(day: string): string[] {
  const sunday = addDays(day, -weekdayOf(day));
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

export interface CalendarSideCounts {
  /** 「밀린 일 N건 보기」 — 「오늘 할 일」의 밀림과 같은 수. */
  late: number;
  /** 「날짜 없음 N건 보기」 — 「아직 차례 아님」의 건 가운데 달력에 실린 날짜가 하나도 없는 것. */
  undated: number;
  /** 신청 마감이 없어 「정책 마감」에 나오지 않는 정책 수. */
  alwaysOpen: number;
}

export function calendarSideCounts(index: WorkIndex, state: WorkState, today: string): CalendarSideCounts | null {
  const rows = calendarRows(index, { ...state, calendarKind: null }, today);
  const groups = todayGroups(index, state, today);
  if (!rows || !groups) return null;
  const dated = new Set(rows.flatMap((row) => (row.bucketKey && !row.done ? [caseId(row.customerKey, row.bucketKey)] : [])));
  const undated = waitingCases(index, state, today).filter((item) => !dated.has(item.id));
  const alwaysOpen = index.data.policies.filter(
    (policy) => policy.applyEnd === null && (index.casesByPolicy.get(policy.bucketKey) ?? []).some((item) => ownsCompany(index, state, item.customerKey)),
  );
  return { late: groups.late.length, undated: undated.length, alwaysOpen: alwaysOpen.length };
}
