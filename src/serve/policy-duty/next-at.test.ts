import { describe, expect, it } from "vitest";
import { isTime } from "../policy-deadline/kst";
import { nextAtOf, pickedAt, pickedTimeOf, stampedTime, timeOn } from "./next-at";

const DAY = "2026-12-29";

describe("표시에 적은 시각", () => {
  it("적은 그대로 읽는다", () => {
    expect([nextAtOf(DAY, "14:30"), nextAtOf(DAY, undefined)]).toEqual(["2026-12-29 14:30", DAY]);
    expect(timeOn(nextAtOf(DAY, "00:00"), DAY)).toBe("00:00");
  });

  it.each([
    ["날짜만", DAY],
    ["다른 날", "2026-12-30 14:30"],
    ["없는 시각", "2026-12-29 24:00"],
    ["빈 글자", ""],
  ])("%s 이면 시각이 없다", (_name, nextAt) => {
    expect(timeOn(nextAt, DAY)).toBe("");
  });

  it("같은 날을 다시 정했으면 나중 것만 본다", () => {
    const mark = (nextAt: string, day: number) => ({ nextAt, updatedAt: new Date(Date.UTC(2026, 11, day)) });
    const first = mark("2026-12-29 14:30", 20);
    expect(stampedTime([], DAY)).toBe("");
    expect(stampedTime([first, mark("2026-12-30 09:00", 22)], DAY)).toBe("14:30");
    expect(stampedTime([mark("2026-12-29 10:00", 21), first], DAY)).toBe("10:00");
    expect(stampedTime([first, mark(DAY, 21)], DAY)).toBe("");
  });
});

describe("단계 줄에 적은 시각", () => {
  it("한국 시각으로 적고 읽는다", () => {
    expect(pickedAt(DAY, "00:05").toISOString()).toBe("2026-12-28T15:05:01.000Z");
    expect(pickedTimeOf(pickedAt(DAY, "00:05"))).toBe("00:05");
    // 오전 9시를 사람이 고른 것과 안 고른 것을 가른다.
    expect(pickedTimeOf(pickedAt(DAY, "09:00"))).toBe("09:00");
    expect(pickedTimeOf(new Date(`${DAY}T09:00:00+09:00`))).toBe("");
  });
});

describe("시각 모양", () => {
  it.each(["00:00", "09:05", "23:59"])("%s 은 받는다", (value) => expect(isTime(value)).toBe(true));
  it.each(["24:00", "9:00", "12:60", "14:30:00", " 14:30", ""])("%s 은 받지 않는다", (value) => expect(isTime(value)).toBe(false));
});
