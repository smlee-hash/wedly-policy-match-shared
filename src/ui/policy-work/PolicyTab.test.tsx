import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, find, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { PolicyTab } from "./PolicyTab";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { company, duties, duty, policy, state, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const data = work({
  policies: [policy("p1", { title: "꾸민 지원 사업" })],
  companies: [
    company("c1", "가나다식품", "김담당"),
    company("c2", "라마바테크", "김담당"),
    company("c3", "사아자유통", "김담당"),
    company("c4", "차카타상사", "김담당"),
  ],
  cases: [
    workCase("c1", "p1", 2, "found"),
    workCase("c2", "p1", 3, "guided"),
    workCase("c3", "p1", 5, "applied"),
    workCase("c4", "p1", 2, "found", { fit: "need-materials" }),
  ],
});

const mount = (over: Partial<WorkView> = {}) => {
  const view = viewOf({ data, state: state({ tab: "policy" }), ...over });
  return mountTree(<PolicyTab view={view} />, { opaque: [Bench] });
};

const panelOf = (tree: HostNode): HostNode => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === "꾸민 지원 사업")!;
const listOf = (tree: HostNode): HostNode => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === "목록")!;

describe("정책 한 건 — 어디까지 갔나", () => {
  it("칸마다 그 단계까지 간 고객사 수를 세고, 0인 칸은 눌리지 않는다", () => {
    const panel = panelOf(mount().tree);
    for (const text of ["3맞는 곳", "2안내함", "1신청하기로 함", "1신청함", "0결과 나옴"]) expect(buttonsWith(panel, text)).toHaveLength(1);
    expect(buttonsWith(panel, "0결과 나옴")[0]!.props.disabled).toBe(true);
  });

  it("칸을 누르면 그 값으로 거르고, 거른 화면에는 그 단계까지 간 고객사만 남는다", async () => {
    const go = vi.fn();
    const root = mount({ go });
    await root.click(buttonsWith(panelOf(root.tree), "1신청함")[0]);
    expect(go).toHaveBeenCalledWith({ reach: "sent" });

    const text = textOf(panelOf(mount({ state: state({ tab: "policy", bucket: "p1", reach: "sent" }) }).tree));
    expect(text).toContain("사아자유통");
    expect(text).not.toContain("가나다식품");
    expect(text).not.toContain("라마바테크");
  });

  it("왼쪽 줄의 칸을 누르면 그 정책을 그 값으로 연다", async () => {
    const go = vi.fn();
    const root = mount({ go });
    await root.click(find(listOf(root.tree), (node) => node.props["aria-label"] === "꾸민 지원 사업 안내함 2곳"));
    expect(go).toHaveBeenCalledWith({ bucket: "p1", company: null, reach: "told" }, "replace");
  });

  it("「자료 받으면 정해지는 고객사」는 접어 두고, 펼치면 모두 나온다", async () => {
    const root = mount();
    expect(textOf(panelOf(root.tree))).not.toContain("차카타상사");
    const head = buttonsWith(panelOf(root.tree), /자료 받으면 정해지는 고객사 1곳/)[0]!;
    expect(head.props["aria-expanded"]).toBe(false);
    await root.click(head);
    expect(textOf(panelOf(root.tree))).toContain("차카타상사");
  });

  it("할 일을 읽지 못하면 「기한 없음」으로 보이지 않는다", () => {
    const text = textOf(panelOf(mount({ data: { ...data, duties: null } }).tree));
    expect(text).toContain("할 일을 읽지 못했습니다");
    expect(text).not.toContain("기한 없음");
  });

  it("자료를 받기로 한 날이 있으면 그날을, 지났으면 빨간 딱지로 보인다", async () => {
    const chip = async (dueOn: string) => {
      const ask = { factKey: "biz", label: "사업자등록증", doc: "사업자등록증", ask: "", policyCount: 1, got: false };
      const root = mount({ data: { ...data, duties: duties([duty("d1", { kind: "docs", customerKey: "c4", asks: [ask], dueOn })]) } });
      await root.click(buttonsWith(panelOf(root.tree), /자료 받으면 정해지는 고객사 1곳/)[0]);
      return textOf(panelOf(root.tree));
    };
    expect(await chip("2027-01-04")).toContain("자료 1/4까지");
    expect(await chip("2026-12-22")).toContain("자료 12/22까지");
  });

  it("정책 건을 고르면 그 고객의 작업판을 열고 정책 이름으로 돌아가게 한다", () => {
    const root = mount({ state: state({ tab: "policy", bucket: "p1", company: "c2" }) });
    const bench = find(root.tree, (node) => node.tag === "Bench")!;
    expect(bench.props.back).toMatchObject({ label: "정책 › 꾸민 지원 사업", always: true });
  });
});
