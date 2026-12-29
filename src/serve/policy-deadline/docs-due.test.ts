import { describe, expect, it } from "vitest";
import { addBusinessDays, subBusinessDays } from "./business-days";
import { docsDueOf, docsPaceOf, docsWatchFrom } from "./docs-due";

/** 토·일과 2027-01-01 만 쉬는 달력. */
const isDayOff = (dateKey: string): boolean => {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 || dateKey === "2027-01-01";
};

describe("영업일 셈", () => {
  it("앞뒤로 쉬는 날을 건너뛰어 센다", () => {
    expect(addBusinessDays("2026-12-31", 1, isDayOff)).toBe("2027-01-04");
    expect(subBusinessDays("2027-01-04", 1, isDayOff)).toBe("2026-12-31");
    expect(subBusinessDays("2026-12-23", 3, isDayOff)).toBe("2026-12-18");
    expect(subBusinessDays("2026-12-20", 0, isDayOff)).toBe("2026-12-20");
  });
});

describe("서류 준비 마감일", () => {
  it("공고 마감 14일 전이다", () => {
    expect(docsDueOf("2026-12-30", isDayOff)).toBe("2026-12-16");
  });
  it("그날이 쉬는 날이면 앞 영업일로 당긴다", () => {
    // 2027-01-15(금)의 14일 전은 새해 첫날(금) → 전날 목요일
    expect(docsDueOf("2027-01-15", isDayOff)).toBe("2026-12-31");
    // 2027-01-17(일)의 14일 전은 일요일 → 새해 연휴를 지나 12-31
    expect(docsDueOf("2027-01-17", isDayOff)).toBe("2026-12-31");
  });
  it("마감이 없는 상시 공고에는 서류 마감도 없다", () => {
    expect(docsDueOf(null, isDayOff)).toBeNull();
  });
  it("서류 마감 3영업일 전부터 매일 챙긴다", () => {
    expect(docsWatchFrom("2026-12-23", isDayOff)).toBe("2026-12-18");
  });
});

describe("서류 준비 상태", () => {
  const pace = (due: string | null, left: number, today = "2026-12-23") => docsPaceOf({ due, left, today, isDayOff });
  it("남은 서류가 없으면 마감이 지났어도 준비됨이다", () => {
    expect(pace("2026-12-01", 0)).toBe("ready");
    expect(pace(null, 0)).toBe("ready");
  });
  it("서류 마감 당일까지는 임박이고 다음 날부터 지남이다", () => {
    expect(pace("2026-12-23", 1)).toBe("soon");
    expect(pace("2026-12-22", 1)).toBe("late");
  });
  it("챙기기 시작하는 날 하루 전까지는 여유다", () => {
    // 12-29 의 3영업일 전 = 12-24
    expect(pace("2026-12-29", 2, "2026-12-23")).toBe("ok");
    expect(pace("2026-12-29", 2, "2026-12-24")).toBe("soon");
  });
  it("상시 공고는 남은 서류가 있어도 마감 없음으로 둔다", () => {
    expect(pace(null, 3)).toBe("open");
  });
});
