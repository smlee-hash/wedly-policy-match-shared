/** 날짜 셈(NO.1061) — 날짜는 모두 KST YYYY-MM-DD 글자이고, 쉬는 날 판정은 앱의 달력을 받는다. */

/** 쉬는 날(주말·공휴일)인가. */
export type IsDayOff = (dateKey: string) => boolean;

const DAY_MS = 24 * 60 * 60 * 1000;

export const addDays = (dateKey: string, n: number): string =>
  new Date(Date.parse(`${dateKey}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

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

/** dateKey 전날부터 거꾸로 세어 n번째 영업일. n 이 0 이하면 그날 그대로. */
export const subBusinessDays = (dateKey: string, n: number, isDayOff: IsDayOff): string => stepBusinessDays(dateKey, n, -1, isDayOff);
