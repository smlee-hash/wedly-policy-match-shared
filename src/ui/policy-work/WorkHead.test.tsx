import { afterEach, describe, expect, it, vi } from "vitest";
import CustomSelect from "../CustomSelect";
import { buttonsWith, mountTree, textOf } from "../policy-deadline/test-kit";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { state } from "./work.fixture";
import { WorkHead } from "./WorkHead";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const room = (companyName: string, ownerName: string) => ({ id: companyName, customerKey: null, companyName, ownerName, waitedMinutes: 30, last: "" });
const head = (view: WorkView) =>
  textOf(
    mountTree(
      <WorkHead tabs={["rooms"]} state={view.state} viewer={view.viewer} today={view.today} wide go={view.go} notify={view.notify} view={view} denied={false} compact={false} />,
      { opaque: [CustomSelect] },
    ).tree,
  );

describe("WorkHead 머리 줄", () => {
  it("화면 이름은 앱의 위 띠에 있으므로 다시 적지 않고, 보는 범위와 기준일만 적는다", () => {
    const text = head(viewOf({}));
    expect(text).not.toContain("컨설팅 진행 관리");
    expect(text).toMatch(/ · .+ 기준/);
  });

  it("보는 사람 이름을 적고, 관리자면 역할도 적는다", () => {
    expect(head(viewOf({ viewer: { name: "김담당", manager: false } }))).toContain("김담당");
    expect(head(viewOf({ viewer: { name: "김담당", manager: false } }))).not.toContain("대표·팀장");
    expect(head(viewOf({ viewer: { name: "이대표", manager: true } }))).toContain("이대표 · 대표·팀장");
    expect(head(viewOf({ viewer: { name: "", manager: true } }))).toMatch(/(?<! · )대표·팀장/);
  });
});

describe("WorkHead 탭", () => {
  it("지금 보는 탭 하나에만 지금 자리라고 적는다", () => {
    const view = viewOf({ state: state({ tab: "company" }) });
    const root = mountTree(
      <WorkHead tabs={["today", "company", "calendar"]} state={view.state} viewer={view.viewer} today={view.today} wide go={view.go} notify={view.notify} view={view} denied={false} compact={false} />,
      { opaque: [CustomSelect] },
    );
    const tabs = buttonsWith(root.tree, /./).filter((node) => node.props.role === "tab");
    expect(tabs.map((node) => [node.props["aria-selected"], node.props["aria-current"]])).toEqual([
      [false, undefined],
      [true, "page"],
      [false, undefined],
    ]);
  });
});

describe("WorkHead 걸린 거르기의 남은 수", () => {
  const view = viewOf({ state: state({ tab: "rooms", q: "가나다" }), rooms: { waiting: [room("가나다식품", "김담당"), room("라마바테크", "이담당")], Panel: () => null } });

  it("팀채팅방 탭은 답을 기다리는 방 가운데 남은 곳 수", () => {
    expect(head(view)).toContain("1 / 2곳");
  });

  it("한 고객사의 방 여럿은 한 곳으로 센다", () => {
    const again = { ...room("가나다식품", "김담당"), id: "r2", waitedMinutes: 200 };
    expect(head({ ...view, rooms: { waiting: [...view.rooms!.waiting!, again], Panel: () => null } })).toContain("1 / 2곳");
  });

  it("정책 탭에서 돌아보기를 안 남긴 건만 보는 중이면 그 거르기가 보인다", () => {
    const only = (noReview: boolean) => head(viewOf({ state: state({ tab: "policy", noReview }) }));
    expect(only(true)).toContain("아직 안 남긴 건");
    expect(only(false)).not.toContain("아직 안 남긴 건");
  });

  it("방을 못 읽었으면 수를 적지 않는다", () => {
    expect(head({ ...view, rooms: { waiting: null, Panel: () => null } })).not.toContain("곳");
  });
});

describe("WorkHead 강사 질문함 단추", () => {
  const button = (count: number | null) => {
    const view = viewOf({});
    return textOf(
      buttonsWith(
        mountTree(
          <WorkHead tabs={["today"]} state={view.state} viewer={view.viewer} today={view.today} wide go={view.go} notify={view.notify} view={view} denied={false} compact={false} questions={{ count, open: () => undefined }} />,
          { opaque: [CustomSelect] },
        ).tree,
        /강사 질문함/,
      )[0],
    );
  };

  it("기다리는 질문 수를 붙인다", () => {
    expect(button(0)).toBe("강사 질문함 0");
  });

  it("못 읽었으면 0으로 적지 않고 단추만 남긴다", () => {
    expect(button(null).trim()).toBe("강사 질문함");
  });
});
