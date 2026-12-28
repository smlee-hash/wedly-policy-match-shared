// 달력과 성과의 달 셈. 오늘 날짜는 늘 받아서 쓴다.
import type { CalendarItem, Day, PolicyLine } from "./guide-types";

export const monthOf = (day: Day): string => day.slice(0, 7);
/** 「2026년 12월」 */
export const monthTitle = (month: string): string => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
/** 이번 해의 달은 「12월」, 다른 해의 달은 해를 붙인다. */
export const monthName = (month: string, today: Day): string => (month.slice(0, 4) === today.slice(0, 4) ? `${Number(month.slice(5))}월` : monthTitle(month));

export function addMonths(month: string, n: number): string {
  const at = new Date(`${month}-01T00:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() + n);
  return at.toISOString().slice(0, 7);
}

/** 일요일부터 시작하는 달력 칸. 그 달이 아닌 칸은 null. */
export function monthDays(month: string): (Day | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const lead = Array<null>(first.getUTCDay()).fill(null);
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const all = [...lead, ...days];
  return [...all, ...Array<null>((7 - (all.length % 7)) % 7).fill(null)];
}

/** 넘길 수 있는 첫 달과 끝 달. 일이 있는 달은 다 들어가고, 뒤로는 적어도 열두 달이다. */
export function monthRange(items: readonly CalendarItem[], today: Day): { first: string; last: string } {
  const now = monthOf(today);
  const used = items.map((x) => monthOf(x.day));
  return { first: [now, ...used].sort()[0], last: [addMonths(now, 12), ...used].sort().reverse()[0] };
}

export const turnable = (month: string, range: { first: string; last: string }) => ({ prev: month > range.first, next: month < range.last });

export const itemsOn = (items: readonly CalendarItem[], day: Day): CalendarItem[] => items.filter((x) => x.day === day);

/** 달을 넘겼을 때 고를 날. */
export function pickDay(month: string, items: readonly CalendarItem[], today: Day): Day {
  if (month === monthOf(today)) return today;
  return items.map((x) => x.day).filter((day) => monthOf(day) === month).sort()[0] ?? `${month}-01`;
}

/** 칸 하나에 보일 이름과 「+N건」의 N. */
export function cellNames(items: CalendarItem[]): { shown: CalendarItem[]; more: number } {
  const shown = items.slice(0, items.length > 3 ? 2 : 3);
  return { shown, more: items.length - shown.length };
}

/** 달력의 신청 마감 줄. `openCustomers` 는 아직 신청 전인 고객 수. */
export function closeItem(policy: Pick<PolicyLine, "bucketKey" | "name" | "close">, openCustomers: number): CalendarItem | null {
  const { bucketKey, name, close } = policy;
  if (!close || openCustomers <= 0) return null;
  return { id: `close:${bucketKey}`, day: close, kind: "apply", name, text: `신청 마감, 고객 ${openCustomers}곳`, open: { to: "policy", bucketKey } };
}
