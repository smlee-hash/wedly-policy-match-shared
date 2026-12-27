/** 날짜 셈(NO.1061) — 날짜는 모두 KST YYYY-MM-DD 글자이고, 쉬는 날 판정은 앱의 달력을 받는다. */

/** 쉬는 날(주말·공휴일)인가. */
export type IsDayOff = (dateKey: string) => boolean;

const DAY_MS = 24 * 60 * 60 * 1000;

export const addDays = (dateKey: string, n: number): string =>
  new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** 토·일요일인가. */
export const isWeekend = (dateKey: string): boolean => new Date(`${dateKey}T00:00:00Z`).getUTCDay() % 6 === 0;

function stepBusinessDays(dateKey: string, n: number, step: 1 | -1, isDayOff: IsDayOff): string {
  let at = dateKey;
  for (let left = n; left > 0; ) {
    at = addDays(at, step);
    if (!isDayOff(at)) left -= 1;
  }
  return at;
}

/** dateKey 다음 날부터 세어 n번째 영업일. n 이 0 이하면 그날 그대로. */
export const addBusinessDays = (dateKey: string, n: number, isDayOff: IsDayOff): string => stepBusinessDays(dateKey, n, 1, isDayOff);

/** 내일부터 days일 안에서 평일인데 쉬는 날(공휴일) — 화면이 서버와 같은 달력으로 다음 연락일을 미리 보게 한다. */
export function weekdaysOff(dateKey: string, days: number, isDayOff: IsDayOff): string[] {
  const off: string[] = [];
  for (let n = 1; n <= days; n += 1) {
    const at = addDays(dateKey, n);
    if (!isWeekend(at) && isDayOff(at)) off.push(at);
  }
  return off;
}

/** dateKey 전날부터 거꾸로 세어 n번째 영업일. n 이 0 이하면 그날 그대로. */
export const subBusinessDays = (dateKey: string, n: number, isDayOff: IsDayOff): string => stepBusinessDays(dateKey, n, -1, isDayOff);

/** 접수 마감 전에 일할 수 있는 마지막 날 — 마감이 쉬는 날이면 그 앞 근무일. */
export const lastChanceOn = (applyEnd: string, isDayOff: IsDayOff): string =>
  isDayOff(applyEnd) ? subBusinessDays(applyEnd, 1, isDayOff) : applyEnd;

/** 접수 마감 며칠 전. 쉬는 날 마감은 일할 수 있는 마지막 날부터 거슬러 센다. */
export const daysBeforeClose = (applyEnd: string, workdays: number, isDayOff: IsDayOff): string =>
  subBusinessDays(lastChanceOn(applyEnd, isDayOff), workdays, isDayOff);
