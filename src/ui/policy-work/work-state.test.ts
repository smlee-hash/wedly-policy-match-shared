import { describe, expect, it } from "vitest";
import { parseWorkSearch, workSearch, type WorkTab } from "./work-state";
import { state } from "./work.fixture";

const OPTS = { tabs: ["today", "company", "policy", "calendar"] as readonly WorkTab[], defaultTab: "today" as WorkTab };
const parse = (text: string) => parseWorkSearch(new URLSearchParams(text), OPTS);

describe("주소 → 상태", () => {
  it("빈 주소는 기본값이다", () => {
    expect(parse("")).toEqual(state());
  });

  it("모르는 값과 이 화면에 없는 탭은 기본값으로 둔다", () => {
    expect(parse("tab=rooms&when=abc&kind=abc&day=2026-13-01&filter=abc&company=&bucket=")).toEqual(state());
  });
});

describe("상태 → 주소", () => {
  it("적은 주소를 다시 읽으면 같은 상태다", () => {
    const full = state({
      tab: "calendar",
      when: "late",
      company: "c1",
      bucket: "b|1",
      noReview: true,
      calendarKind: "call",
      day: "2026-12-24",
    });
    const text = workSearch(full, new URLSearchParams(), "today");
    expect(text.startsWith("?")).toBe(true);
    expect(parse(text)).toEqual(full);
  });

  it("담당 이름과 찾는 말은 주소에 적지도 읽지도 않는다", () => {
    expect(workSearch(state({ owner: "김담당", q: "가나다" }), new URLSearchParams("owner=김담당"), "today")).toBe("");
    expect(parse("owner=김담당&q=가나다")).toEqual(state());
  });

  it("다른 화면의 링크가 넘긴 할 일은 들어올 때 읽고, 주소를 새로 적을 때 지운다", () => {
    expect(parse("duty=d1")).toEqual(state({ dutyId: "d1" }));
    expect(workSearch(state({ dutyId: "d1" }), new URLSearchParams("work=1&duty=d1"), "today")).toBe("?work=1");
  });

  it("기본값은 빼고 앱이 붙인 값은 남기며 받은 주소는 바꾸지 않는다", () => {
    const before = new URLSearchParams("key=9&q=old&tab=policy&filter=no-review");
    expect(workSearch(state(), before, "today")).toBe("?key=9");
    expect(before.get("q")).toBe("old");
    expect(workSearch(state(), new URLSearchParams(), "today")).toBe("");
  });

  it("기본 탭이 다른 화면에서는 그 탭이 빠지고 오늘 할 일이 적힌다", () => {
    expect(workSearch(state({ tab: "company" }), new URLSearchParams(), "company")).toBe("");
    expect(workSearch(state({ tab: "today" }), new URLSearchParams(), "company")).toBe("?tab=today");
  });
});
