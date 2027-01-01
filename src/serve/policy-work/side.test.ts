import { describe, expect, it } from "vitest";
import { inSide, sideOf, WEDLY_DIRECT, WORK_SIDES } from "./side";

describe("컨설턴트 소속", () => {
  it("직속과 위들리 사람은 위들리, 나머지는 외부다", () => {
    for (const name of [...WEDLY_DIRECT, "이상민", "이아영"]) expect(sideOf(name)).toBe("wedly");
    expect(sideOf("김외부")).toBe("external");
  });

  it("담당이 없으면 위들리다 — 담당을 정해 주는 것이 위들리 일이다", () => {
    for (const name of [null, undefined, "", "  ", ","]) expect(sideOf(name)).toBe("wedly");
  });

  it("이름이 여럿이면 하나라도 위들리면 위들리다", () => {
    for (const name of ["김외부, 손문기", "김외부/배보라", "김외부·손문기", "손문기&김외부"]) expect(sideOf(name)).toBe("wedly");
    expect(sideOf("김외부, 박외부")).toBe("external");
  });

  it("「전체」는 모두 들고, 한쪽을 고르면 그쪽만 든다", () => {
    expect(inSide("all", "김외부")).toBe(true);
    expect(inSide("wedly", "손문기")).toBe(true);
    expect(inSide("wedly", "김외부")).toBe(false);
    expect(inSide("external", null)).toBe(false);
    expect(WORK_SIDES.map((row) => row.label)).toEqual(["위들리 컨설턴트", "외부 컨설턴트", "전체"]);
  });
});
