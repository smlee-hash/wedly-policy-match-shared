// 시험 전용 — 지표 하루 줄을 짧게 만드는 자료. 앱 코드는 가져가지 않는다. 사람·회사 이름과 숫자는 지어낸 값이다.
import type { KpiCellOrUncollected, KpiDailyRow, KpiKey, KpiPeriod, KpiValues } from "./types";

export type Cells = Partial<Record<KpiKey, KpiCellOrUncollected>>;

export const DAY = "2026-12-22";
export const COMPUTED_AT = "2026-12-22T00:10:00.000Z"; // 한국 09:10

const PERIODS: readonly KpiPeriod[] = ["30d", "90d", "quarter", "all"];

/** 네 기간에 같은 칸을 넣는다. */
export function values(cells: Cells): KpiValues {
  const out: KpiValues = { "30d": {}, "90d": {}, quarter: {}, all: {} };
  for (const period of PERIODS) out[period] = { ...cells };
  return out;
}

export function row(consultantKey: string, external: boolean, cells: Cells, over: Partial<KpiDailyRow> = {}): KpiDailyRow {
  return { day: DAY, consultantKey, external, values: values(cells), computedAt: COMPUTED_AT, ...over };
}

export const NO_DATA: KpiCellOrUncollected = { uncollected: true };

/** 내부 3명·외부 3명 + 전사 세 줄. 외부는 연락·약속을 모으지 못한다. */
export function sampleRows(): KpiDailyRow[] {
  const person = (
    name: string,
    external: boolean,
    fee: number,
    contact: number,
    guide: number,
    risk: number,
    amount: number,
  ) =>
    row(name, external, {
      fee60: { n: fee, d: 100, count: fee, amount },
      contact14: external ? NO_DATA : { n: contact, d: 100, late: 100 - contact, days: 1 },
      contact7: external ? NO_DATA : { n: contact - 10, d: 100, days: 1 },
      guide: { n: guide, d: 100, late: 100 - guide },
      followup: { n: guide, d: 100, late: 100 - guide },
      promise: external ? NO_DATA : { n: contact, d: 100, late: 100 - contact },
      risk: { n: risk, d: 100, count: 0, days: 1 },
    });
  return [
    person("한서윤", false, 34, 85, 94, 8, 111_000_000),
    person("오지훈", false, 41, 64, 71, 17, 222_000_000),
    person("문태오", false, 55, 78, 88, 5, 333_000_000),
    person("강도현", true, 28, 0, 52, 21, 444_000_000),
    person("백시우", true, 37, 0, 60, 16, 555_000_000),
    person("임나경", true, 19, 0, 44, 28, 666_000_000),
    row("*all", false, {
      fee60: { n: 36, d: 100, count: 36, amount: 420_000_000 },
      contact14: { n: 76, d: 100, days: 1 },
      contact7: { n: 66, d: 100, days: 1 },
      guide: { n: 68, d: 100 },
      followup: { n: 68, d: 100 },
      promise: { n: 76, d: 100 },
      risk: { n: 16, d: 100, count: 0, days: 1 },
    }),
    row("*in", false, {
      fee60: { n: 43, d: 100, amount: 666_000_000 },
      contact14: { n: 76, d: 100, days: 1 },
      guide: { n: 84, d: 100 },
      risk: { n: 10, d: 100, days: 1 },
    }),
    row("*ex", true, {
      fee60: { n: 28, d: 100, amount: 999_000_000 },
      contact14: NO_DATA,
      contact7: NO_DATA,
      promise: NO_DATA,
      guide: { n: 52, d: 100 },
      risk: { n: 22, d: 100, days: 1 },
    }),
  ];
}
