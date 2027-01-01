import { describe, expect, it } from "vitest";
import { defaultWorkSide, defaultWorkTab, parseWorkSearch, workSearch, type WorkTab } from "./work-state";
import { state } from "./work.fixture";

const OPTS = { tabs: ["today", "company", "policy", "calendar"] as readonly WorkTab[], defaultTab: "today" as WorkTab, defaultSide: "all" as const };
const parse = (text: string) => parseWorkSearch(new URLSearchParams(text), OPTS);
const asManager = (text: string) => parseWorkSearch(new URLSearchParams(text), { ...OPTS, defaultSide: "wedly" });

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
    const text = workSearch(full, new URLSearchParams(), "today", "all");
    expect(text.startsWith("?")).toBe(true);
    expect(parse(text)).toEqual(full);
  });

  it("담당 이름과 찾는 말은 주소에 적지도 읽지도 않는다", () => {
    expect(workSearch(state({ owner: "김담당", q: "가나다" }), new URLSearchParams("owner=김담당"), "today", "all")).toBe("");
    expect(parse("owner=김담당&q=가나다")).toEqual(state());
  });

  it("다른 화면의 링크가 넘긴 할 일은 들어올 때 읽고, 주소를 새로 적을 때 지운다", () => {
    expect(parse("duty=d1")).toEqual(state({ dutyId: "d1" }));
    expect(workSearch(state({ dutyId: "d1" }), new URLSearchParams("work=1&duty=d1"), "today", "all")).toBe("?work=1");
  });

  it("기본값은 빼고 앱이 붙인 값은 남기며 받은 주소는 바꾸지 않는다", () => {
    const before = new URLSearchParams("key=9&q=old&tab=policy&filter=no-review");
    expect(workSearch(state(), before, "today", "all")).toBe("?key=9");
    expect(before.get("q")).toBe("old");
    expect(workSearch(state(), new URLSearchParams(), "today", "all")).toBe("");
  });

  it("고객사 탭은 기본 탭이어도 적고, 다른 기본 탭은 빠진다", () => {
    expect(workSearch(state({ tab: "company" }), new URLSearchParams(), "company", "all")).toBe("?tab=company");
    expect(workSearch(state({ tab: "today" }), new URLSearchParams(), "company", "all")).toBe("?tab=today");
    expect(workSearch(state({ tab: "policy" }), new URLSearchParams(), "policy", "all")).toBe("");
  });

  it("고객이 적히면 기본 탭이어도 탭을 적는다 — 안 적으면 다시 읽을 때 고객사 탭이 된다", () => {
    expect(workSearch(state({ company: "c1" }), new URLSearchParams(), "today", "all")).toBe("?tab=today&company=c1");
  });

  it("어느 탭이든 고객이 있든 없든, 적은 주소를 다시 읽으면 같은 상태다", () => {
    for (const defaultTab of OPTS.tabs) {
      for (const tab of OPTS.tabs) {
        for (const company of [null, "c1"]) {
          const next = state({ tab, company });
          const text = workSearch(next, new URLSearchParams(), defaultTab, "all");
          expect(parseWorkSearch(new URLSearchParams(text), { ...OPTS, defaultTab })).toEqual(next);
        }
      }
    }
  });
});

describe("처음 여는 탭", () => {
  it("관리자도 「오늘 할 일」이 먼저이고, 없으면 첫 탭이다", () => {
    expect(defaultWorkTab(["company", "today"])).toBe("today");
    expect(defaultWorkTab(["company", "policy"])).toBe("company");
  });

  it("탭 없이 고객만 적힌 옛 주소는 고객사 탭으로 읽고, 탭이 적혀 있으면 그대로다", () => {
    expect(parse("work=1&company=c1")).toEqual(state({ tab: "company", company: "c1" }));
    expect(parse("tab=nope&company=c1")).toEqual(state({ tab: "company", company: "c1" }));
    expect(parse("tab=calendar&company=c1")).toEqual(state({ tab: "calendar", company: "c1" }));
    expect(parseWorkSearch(new URLSearchParams("company=c1"), { ...OPTS, tabs: ["today", "policy"] }).tab).toBe("today");
  });
});

describe("컨설턴트 소속", () => {
  it("관리자는 위들리부터이고, 적힌 값만 따른다", () => {
    expect(defaultWorkSide(true)).toBe("wedly");
    expect(asManager("").side).toBe("wedly");
    expect(asManager("side=external").side).toBe("external");
    expect(asManager("side=all").side).toBe("all");
    expect(asManager("side=nope").side).toBe("wedly");
  });

  it("관리자가 아니면 주소에 무엇이 적혀도 전체다", () => {
    expect(defaultWorkSide(false)).toBe("all");
    expect(parse("side=external").side).toBe("all");
    expect(parse("side=wedly").side).toBe("all");
    expect(workSearch(state(), new URLSearchParams("side=external&work=1"), "today", "all")).toBe("?work=1");
  });

  it("기본값과 다를 때만 적고, 다시 읽으면 같다", () => {
    expect(workSearch(state({ side: "wedly" }), new URLSearchParams(), "today", "wedly")).toBe("");
    for (const side of ["external", "all"] as const) {
      const text = workSearch(state({ side }), new URLSearchParams("side=wedly"), "today", "wedly");
      expect(text).toBe(`?side=${side}`);
      expect(asManager(text).side).toBe(side);
    }
  });
});
