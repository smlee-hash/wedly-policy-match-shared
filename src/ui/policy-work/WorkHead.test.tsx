import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, find, findAll, mountTree, textOf } from "../policy-deadline/test-kit";
import type { WorkView } from "./screen-types";
import { SidePills, sidePatch } from "./SidePills";
import { viewOf } from "./view.fixture";
import { company, duties, duty, state, work } from "./work.fixture";
import { ownerOptions, WorkHead } from "./WorkHead";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);

afterEach(() => vi.unstubAllGlobals());

const mount = (view: WorkView, over: Partial<Parameters<typeof WorkHead>[0]> = {}) =>
  mountTree(
    <WorkHead
      tabs={["today", "company", "policy", "calendar", "owner"]}
      state={view.state}
      viewer={view.viewer}
      wide
      go={view.go}
      onPickTab={(tab) => view.go({ tab })}
      notify={view.notify}
      view={view}
      denied={false}
      {...over}
    />,
  );

describe("WorkHead 고정 띠와 탭", () => {
  it("맨 위 고정 띠에 화면 이름 「컨설팅 진행 관리」와 「화면」 탭 다섯 개를 보인다", () => {
    const root = mount(viewOf({}));
    const header = find(root.tree, (node) => node.tag === "header")!;
    expect(String(header.props.className)).toContain("sticky");
    expect(textOf(find(root.tree, (node) => node.tag === "h1")!)).toBe("컨설팅 진행 관리");
    const nav = find(root.tree, (node) => node.tag === "nav" && node.props["aria-label"] === "화면")!;
    const tabs = findAll(nav, (node) => node.tag === "button");
    expect(tabs.map((tab) => textOf(tab))).toEqual(["오늘 할 일", "고객사", "정책", "캘린더", "성과"]);
  });

  it("앱의 머리가 이미 화면 이름을 그리면 제목 없이 탭과 도구만 둔다", () => {
    const heading = (over: Partial<Parameters<typeof WorkHead>[0]>, manager = false) => {
      const root = mount(viewOf({ viewer: { name: "김담당", manager } }), { noTitle: true, ...over });
      const box = find(root.tree, (node) => node.tag === "nav" && node.props["aria-label"] === "화면")!;
      const tools = find(root.tree, (node) => node.tag === "div" && String(node.props.className).includes("flex-wrap"))!;
      return { titles: findAll(root.tree, (node) => node.tag === "h1").length, tabs: findAll(box, (node) => node.tag === "button").length, hidden: String(tools.props.className).split(" ").includes("hidden"), text: textOf(tools), right: String(box.props.className).split(" ").includes("lg:ml-auto") };
    };
    // 제목도 도구도 없으면 빈 줄이 남지 않는다.
    expect(heading({})).toEqual({ titles: 0, tabs: 5, hidden: true, text: "", right: true });
    expect(heading({}, true)).toMatchObject({ titles: 0, tabs: 5, hidden: false });
    expect(heading({}, true).text).toContain("담당자");
    expect(heading({ noTitle: false })).toMatchObject({ titles: 1, hidden: false });
  });

  it("지금 보는 탭 하나에만 선택 상태와 현재 자리를 표시하고, 누르면 탭을 바꾼다", async () => {
    const onPickTab = vi.fn();
    const root = mount(viewOf({ state: state({ tab: "company" }) }), { onPickTab });
    const nav = find(root.tree, (node) => node.tag === "nav")!;
    const tabs = findAll(nav, (node) => node.tag === "button");
    expect(tabs.map((node) => [node.props["aria-pressed"], node.props["aria-current"]])).toEqual([
      [false, undefined],
      [true, "page"],
      [false, undefined],
      [false, undefined],
      [false, undefined],
    ]);
    await root.click(tabs[2]);
    expect(onPickTab).toHaveBeenCalledWith("policy");
  });

  it("권한이 없으면 모든 탭을 누를 수 없다", () => {
    const root = mount(viewOf({}), { denied: true });
    const nav = find(root.tree, (node) => node.tag === "nav")!;
    const tabs = findAll(nav, (node) => node.tag === "button");
    expect(tabs.every((tab) => tab.props.disabled === true)).toBe(true);
    expect(tabs.every((tab) => tab.props["aria-pressed"] === false)).toBe(true);
  });

  it("관리자는 「오늘 할 일」을 포함한 모든 탭에서 담당자를 고르고, 일반 담당자에게는 보이지 않는다", () => {
    for (const tab of ["today", "company", "policy", "calendar", "owner"] as const) {
      const staff = mount(viewOf({ state: state({ tab }), viewer: { name: "김담당", manager: false } }));
      expect(find(staff.tree, (node) => node.props.role === "combobox"), tab).toBeUndefined();
      const lead = mount(viewOf({ state: state({ tab }), viewer: { name: "이대표", manager: true } }));
      expect(find(lead.tree, (node) => node.props.role === "combobox")?.props["aria-label"], tab).toBe("담당자");
    }
  });
});

describe("WorkHead 강사 질문함 단추", () => {
  const button = (count: number | null) => {
    const root = mount(viewOf({}), { tabs: ["today"], questions: { count, open: () => undefined } });
    return textOf(buttonsWith(root.tree, /강사 질문함/)[0]);
  };

  it("기다리는 질문 수를 붙인다", () => {
    expect(button(0)).toBe("강사 질문함 0");
  });

  it("못 읽었으면 0으로 적지 않고 단추만 남긴다", () => {
    expect(button(null).trim()).toBe("강사 질문함");
  });
});

describe("WorkHead 컨설턴트 소속", () => {
  const lead = { name: "이상민", manager: true };
  const groupIn = (root: ReturnType<typeof mount>) =>
    find(root.tree, (node) => node.props.role === "group" && node.props["aria-label"] === "컨설턴트 소속");
  const buttonsIn = (root: ReturnType<typeof mount>) => findAll(groupIn(root)!, (node) => node.tag === "button");

  it("소속을 쓰는 앱에서만 담당자 고르기 앞에 보이고, 권한이 없으면 숨긴다", () => {
    const root = mount(viewOf({ viewer: lead, state: state({ side: "wedly" }) }), { sides: true });
    const tools = find(root.tree, (node) => node.tag === "div" && String(node.props.className) === "flex flex-wrap items-center gap-2")!;
    const text = textOf(tools);
    expect(text.indexOf("위들리 컨설턴트")).toBeLessThan(text.indexOf("담당자"));
    expect(buttonsIn(root).map((button) => [textOf(button), button.props["aria-pressed"]])).toEqual([
      ["위들리 컨설턴트", true],
      ["외부 컨설턴트", false],
      ["전체", false],
    ]);
    expect(groupIn(mount(viewOf({ viewer: lead })))).toBeUndefined();
    expect(groupIn(mount(viewOf({ viewer: lead }), { sides: true, denied: true }))).toBeUndefined();
  });

  it("누르면 담당과 고른 것을 풀고 소속을 바꾼다 — 정책 탭에서는 보던 정책을 남긴다", async () => {
    const go = vi.fn();
    const root = mount(viewOf({ viewer: lead, go, state: state({ tab: "policy", bucket: "p1", owner: "김담당", side: "wedly" }) }), { sides: true });
    expect(buttonsIn(root).map((button) => button.props["aria-pressed"])).toEqual([false, false, false]);
    await root.click(buttonsIn(root)[1]);
    expect(go).toHaveBeenCalledWith({ side: "external", owner: "", dutyId: null, when: null, company: null, bucket: "p1" });
    expect(sidePatch(state({ tab: "company", bucket: "p1", company: "c1" }), "all")).toEqual({
      side: "all",
      owner: "",
      dutyId: null,
      when: null,
      company: null,
      bucket: null,
    });
  });

  it("혼자 써도 같은 모양이다", async () => {
    const onPick = vi.fn();
    const root = mountTree(<SidePills side="external" onPick={onPick} />);
    const buttons = findAll(root.tree, (node) => node.tag === "button");
    expect(buttons.map((button) => button.props["aria-pressed"])).toEqual([false, true, false]);
    await root.click(buttons[2]);
    expect(onPick).toHaveBeenCalledWith("all");
  });

  it("담당자 목록은 고른 소속의 이름만 모으고, 고른 이름과 「내 담당」은 남긴다", () => {
    const data = work({
      companies: [company("w", "위상사", "손문기"), company("e", "외상사", "김외부")],
      duties: duties([duty("d1", { ownerName: "배보라" }), duty("d2", { ownerName: "박외부" })]),
    });
    const names = (side: "wedly" | "external" | "all", picked = "") =>
      ownerOptions(viewOf({ data, state: state({ side }) }), lead, picked).map((option) => option.label);
    expect(names("wedly")).toEqual(["전체", "내 담당", "배보라", "손문기"]);
    expect(names("external")).toEqual(["전체", "내 담당", "김외부", "박외부"]);
    expect(names("wedly", "김외부")).toEqual(["전체", "내 담당", "김외부", "배보라", "손문기"]);
    expect(names("all")).toEqual(["전체", "내 담당", "김외부", "박외부", "배보라", "손문기"]);
  });
});
