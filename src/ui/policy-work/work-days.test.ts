import { describe, expect, it } from "vitest";
import { addDays } from "../../serve/policy-deadline/business-days";
import { setDateOf } from "../../serve/policy-duty/save";
import { dayOffOf, delayChoices, guideDueText, lastDelayDay, pickError, stuckDay, whenDays } from "./work-days";

const TODAY = "2026-12-24"; // 목요일
const off = dayOffOf(["2026-12-25", "2027-01-01"]);
const closing = (applyEnd: string | null, stage: 1 | 4 | 5 = 4) => lastDelayDay({ stage, applyEnd }, TODAY, off);

describe("미룰 수 있는 마지막 날", () => {
  it("신청 전이고 마감이 있으면 마감 전 마지막 근무일이다", () => {
    expect(closing("2026-12-31")).toEqual({ max: "2026-12-30", closesOn: "2026-12-31" });
    expect(closing("2027-01-02")).toEqual({ max: "2026-12-31", closesOn: "2027-01-02" });
  });
  it("신청한 뒤나 상시 접수나 고객 단위 할 일은 1년 안 마지막 근무일이다", () => {
    for (const limit of [closing("2026-12-31", 5), closing(null), lastDelayDay(null, TODAY, off)]) expect(limit).toEqual({ max: "2027-12-24", closesOn: null });
  });
  it("오늘보다 앞으로 가지 않는다", () => expect(closing("2026-12-24").max).toBe(TODAY));
});

describe("바로 저장되는 단추", () => {
  const show = (today: string, max = "2027-12-24", halves = true) => delayChoices(today, max, off, halves).map((c) => [c.name, c.day, c.part, c.off]);
  it("내일이 쉬는 날이면 「다음 근무일」이고, 그날이 월요일이면 그다음 월요일을 준다", () => {
    expect(show(TODAY)).toEqual([
      ["다음 근무일 오전", "2026-12-28", "am", false],
      ["다음 근무일 오후", "2026-12-28", "pm", false],
      ["그다음 월요일", "2027-01-04", null, false],
    ]);
  });
  it("내일이 근무일이면 「내일」이다", () => {
    expect(show("2026-12-28")).toEqual([
      ["내일 오전", "2026-12-29", "am", false],
      ["내일 오후", "2026-12-29", "pm", false],
      ["다음 월요일", "2027-01-04", null, false],
    ]);
  });
  it("다음 월요일이 쉬는 날이면 그다음 월요일이다", () => {
    const holiday = dayOffOf(["2027-01-04"]);
    expect(delayChoices("2026-12-29", "2027-12-24", holiday, false).at(-1)).toMatchObject({ name: "그다음 월요일", day: "2027-01-11" });
  });
  it("마감을 넘기는 날은 누를 수 없다", () => expect(show(TODAY, "2026-12-30").map((c) => c[3])).toEqual([false, false, true]));
  it("고객 단위 할 일은 둘뿐이다", () => expect(show(TODAY, undefined, false).map((c) => c[0])).toEqual(["다음 근무일", "그다음 월요일"]));
});

describe("고를 수 없는 날의 까닭", () => {
  const why = (day: string, applyEnd: string | null = "2026-12-31") => pickError(day, TODAY, closing(applyEnd), off);
  it("비었거나 없는 날짜", () => {
    expect(why("")).toBe("날짜를 골라 주세요.");
    expect(why("2026-02-31")).toBe("날짜를 골라 주세요.");
  });
  it("오늘과 지난 날", () => expect(why(TODAY)).toBe("내일부터 고를 수 있습니다."));
  it("마감 뒤", () => expect(why("2026-12-31")).toBe("신청 마감이 12월 31일이라 12/30(수)까지만 고를 수 있습니다."));
  it("1년 뒤", () => expect(why("2028-01-03", null)).toBe("12/24(금)까지만 고를 수 있습니다."));
  it("쉬는 날은 다음 근무일을 알려 준다", () => expect(why("2026-12-26")).toBe("12/26(토)은 쉬는 날입니다. 12/28(월)처럼 근무일을 골라 주세요."));
  it("고를 수 있으면 빈 글", () => expect(why("2026-12-29")).toBe(""));
});

describe("「고객이 말한 때」 단추의 날짜", () => {
  it("「다음 주쯤」은 다음 주 첫 근무일, 「다음 달쯤」은 다음 달 첫 근무일이다", () => {
    expect(whenDays(TODAY, off)).toEqual({ next_week: "2026-12-28", next_month: "2027-01-04", unknown: "2027-01-25" });
  });

  it("어느 날에 눌러도 서버가 잡는 첫 날과 같다", () => {
    const holidays = dayOffOf(["2026-12-25", "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-01"]);
    for (let i = 0; i < 120; i += 1) {
      const today = addDays(TODAY, i);
      for (const when of ["next_week", "next_month", "unknown"] as const) {
        const { dueDate, fromDate } = setDateOf(when, today, holidays);
        expect(whenDays(today, holidays)[when], `${today} ${when}`).toBe(fromDate ?? dueDate);
      }
    }
  });
});

describe("막힌 건과 안내 기한", () => {
  it("3일 뒤가 쉬는 날이면 다음 근무일, 마감이 더 가까우면 마감 전 근무일", () => {
    expect(stuckDay(TODAY, "2027-12-24", off)).toBe("2026-12-28");
    expect(stuckDay(TODAY, "2026-12-24", off)).toBe("2026-12-24");
  });
  it("안내 기한을 넘기는지 미리 알려 준다", () => {
    expect(guideDueText(null, TODAY, "2026-12-28")).toBeNull();
    expect(guideDueText("2026-12-23", TODAY, "2026-12-28")).toEqual({ text: "안내 기한 12월 23일이 이미 지났습니다", tone: "red" });
    expect(guideDueText("2026-12-24", TODAY, "2026-12-28")).toEqual({ text: "안내 기한 12월 24일을 넘깁니다", tone: "yellow" });
    expect(guideDueText("2026-12-29", TODAY, "2026-12-28")).toEqual({ text: "안내 기한은 12월 29일입니다", tone: "gray" });
  });
});
