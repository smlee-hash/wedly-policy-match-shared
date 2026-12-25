import { describe, expect, it } from "vitest";
import { dayWithWeek, dueText, longDay, sinceText, stageText, waitText } from "./work-format";
import { workCase } from "./work.fixture";

const TODAY = "2026-12-24";

describe("기한 글", () => {
  it("지난 날 · 오늘 · 앞날 · 없음을 가른다", () => {
    expect(dueText("2026-12-22", TODAY)).toEqual({ text: "2일 지남", tone: "red" });
    expect(dueText("2026-12-24", TODAY)).toEqual({ text: "오늘까지", tone: "yellow" });
    expect(dueText("2027-01-04", TODAY)).toEqual({ text: "1/4까지", tone: "gray" });
    expect(dueText(null, TODAY)).toEqual({ text: "기한 없음", tone: "gray" });
  });
  it("요일은 서버 시간대와 상관없이 그 날짜의 요일이다", () => {
    expect(dayWithWeek("2026-12-24")).toBe("12/24(목)");
    expect(longDay("2026-01-05")).toBe("1월 5일");
  });
});

describe("단계 글", () => {
  it("결과가 있으면 결과, 신청하지 않고 끝났으면 그렇게 적는다", () => {
    expect(stageText(workCase("c1", "p1", 6, "lost", { result: "rejected" })).text).toBe("탈락");
    expect(stageText(workCase("c1", "p1", 6, "declined", { finished: true })).text).toBe("신청 안 함");
  });
  it("자료를 받아야 하는 건도 고객 답부터는 단계 이름으로 보인다", () => {
    expect(stageText(workCase("c1", "p1", 2, "found", { fit: "need-materials" })).text).toBe("자료 받으면 정해짐");
    expect(stageText(workCase("c1", "p1", 3, "guided", { fit: "need-materials" })).text).toBe("고객 답");
  });
  it("시작한 날을 1일째로 센다", () => {
    expect(sinceText("2026-12-24", TODAY)).toBe("오늘 시작");
    expect(sinceText("2026-12-22", TODAY)).toBe("3일째");
    expect(sinceText(null, TODAY)).toBeNull();
  });
  it("기다린 시간", () => {
    expect(waitText(95)).toBe("1시간 35분째 기다림");
    expect(waitText(40)).toBe("40분째 기다림");
  });
});
