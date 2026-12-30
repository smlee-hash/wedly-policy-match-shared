import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, find, findAll, mountTree, textOf } from "../policy-deadline/test-kit";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { state } from "./work.fixture";
import { WorkHead } from "./WorkHead";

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
