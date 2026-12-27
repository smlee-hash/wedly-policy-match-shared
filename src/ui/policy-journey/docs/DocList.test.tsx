import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, findAll, type HostNode, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { DocList } from "./DocList";
import { doc, tracked } from "./docs.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const ITEMS = tracked(
  [doc("a", "사업자등록증명"), doc("b", "공장등록증명", "have"), doc("c", "급여 대장"), doc("d", "근로계약서"), doc("e", "신청서", "write"), doc("f", "견적서 모음", "write")],
  { c: "ready", d: "skip", f: "ready" },
);

const draw = (props: Partial<Parameters<typeof DocList>[0]> = {}) => mountTree(createElement(DocList, { items: ITEMS, onMark: () => {}, ...props }));

const rowOf = (tree: HostNode, label: string): HostNode => {
  const found = byTag(tree, "li").find((row) => textOf(row).includes(label));
  if (!found) throw new Error(`「${label}」 줄이 있어야 합니다.`);
  return found;
};
const tagOf = (row: HostNode) => textOf(findAll(row, (node) => node.props["data-tag"] !== undefined));
const toneOf = (row: HostNode) => propOf(findAll(row, (node) => node.props["data-tag"] !== undefined)[0], "data-tag");
const buttonTexts = (row: HostNode) => byTag(row, "button").map((button) => textOf(button));

describe("DocList 두 묶음", () => {
  it("묶음 이름과 「받음 n/n」 「준비됨 n/n」을 보인다", () => {
    const heads = byTag(draw().tree, "h3").map((head) => textOf(head));
    expect(heads).toEqual(["고객이 줄 것 받음 3/4", "내가 만들 것 준비됨 1/2"]);
  });

  it("묶음은 제목 이름을 가진 group 이라 화면 낭독기도 읽는다", () => {
    const { tree } = draw();
    const groups = findAll(tree, (node) => node.props.role === "group");
    const heads = byTag(tree, "h3");
    expect(groups.map((group) => propOf(group, "aria-labelledby"))).toEqual(heads.map((head) => propOf(head, "id")));
    expect(new Set(heads.map((head) => propOf(head, "id"))).size).toBe(2);
  });

  it("두 묶음은 칸이 넓으면 나란히, 좁거나 하나뿐이면 폭을 다 쓴다", () => {
    expect(propOf(byTag(draw().tree, "div")[0], "className")).toBe("grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4");
  });

  it("서류가 없는 묶음은 통째로 그리지 않는다", () => {
    const { tree } = draw({ items: tracked([doc("e", "신청서", "write")]) });
    expect(byTag(tree, "h3").map((head) => textOf(head))).toEqual(["내가 만들 것 준비됨 0/1"]);
    expect(draw({ items: [] }).tree.kids).toEqual([]);
  });

  it("목록을 모를 때는 기관에 확인할 한 줄만 보이고 받은 수를 지어내지 않는다", () => {
    const { tree } = draw({ items: tracked([]) });
    expect(byTag(tree, "h3").map((head) => textOf(head))).toEqual(["먼저 확인할 것"]);
    expect(byTag(tree, "li")).toHaveLength(1);
    const row = rowOf(tree, "필요한 서류를 기관에 확인");
    expect([tagOf(row), buttonTexts(row)]).toEqual(["아직", ["확인함으로 표시"]]);
  });

  it("어떤 때 내는 서류인지 공고에 적혀 있으면 이름 옆에 함께 적는다", () => {
    const { tree } = draw({ items: tracked([doc("a", "임대차계약서", "need", "사업장을 빌려 쓰면"), doc("b", "재무제표")]) });
    expect(byTag(tree, "li").map((row) => byTag(row, "small").map((small) => textOf(small)))).toEqual([["사업장을 빌려 쓰면"], []]);
  });

  it("안내 줄과 선정 뒤 내는 서류는 보이지 않는다", () => {
    const items = tracked([doc("a", "사업자등록증명"), doc("n", "안내 글", "notice"), doc("l", "선정 뒤 서류", "need", "선정 뒤 제출")]);
    expect(textOf(draw({ items }).tree)).not.toMatch(/안내 글|선정 뒤 서류/);
  });
});

describe("DocList 줄의 꼬리표와 단추", () => {
  it("받지 않은 줄은 「아직」과 「받음으로 표시」 「준비됨으로 표시」", () => {
    const { tree } = draw();
    expect([tagOf(rowOf(tree, "사업자등록증명")), buttonTexts(rowOf(tree, "사업자등록증명"))]).toEqual(["아직", ["받음으로 표시"]]);
    expect([tagOf(rowOf(tree, "신청서")), buttonTexts(rowOf(tree, "신청서"))]).toEqual(["아직", ["준비됨으로 표시"]]);
  });

  it("받은 줄은 「받음」 「준비됨」과 「되돌리기」", () => {
    const { tree } = draw();
    expect([tagOf(rowOf(tree, "급여 대장")), toneOf(rowOf(tree, "급여 대장")), buttonTexts(rowOf(tree, "급여 대장"))]).toEqual(["받음", "green", ["되돌리기"]]);
    expect([tagOf(rowOf(tree, "견적서 모음")), buttonTexts(rowOf(tree, "견적서 모음"))]).toEqual(["준비됨", ["되돌리기"]]);
  });

  it("「필요 없음」은 회색 꼬리표와 「되돌리기」", () => {
    const row = rowOf(draw().tree, "근로계약서");
    expect([tagOf(row), toneOf(row), buttonTexts(row)]).toEqual(["필요 없음", "gray", ["되돌리기"]]);
  });

  it("자료에서 스스로 찾아 표시가 없는 줄은 「받음」만 보이고 단추가 없다", () => {
    const row = rowOf(draw().tree, "공장등록증명");
    expect([tagOf(row), buttonTexts(row)]).toEqual(["받음", []]);
  });

  it("단추 이름은 어느 서류인지 말한다", () => {
    expect(propOf(byTag(rowOf(draw().tree, "사업자등록증명"), "button")[0], "aria-label")).toBe("사업자등록증명 받음으로 표시");
  });

  it("「받음으로 표시」는 준비됨을, 「되돌리기」는 표시 없음을 그 줄에만 남긴다", async () => {
    const onMark = vi.fn();
    const root = draw({ onMark });
    await root.click(byTag(rowOf(root.tree, "사업자등록증명"), "button")[0]);
    await root.click(byTag(rowOf(root.tree, "신청서"), "button")[0]);
    await root.click(byTag(rowOf(root.tree, "급여 대장"), "button")[0]);
    await root.click(byTag(rowOf(root.tree, "근로계약서"), "button")[0]);
    expect(onMark.mock.calls).toEqual([
      ["a", "ready"],
      ["e", "ready"],
      ["c", null],
      ["d", null],
    ]);
  });

  it("저장하는 동안 그 줄의 단추만 잠그고, 눌러도 다시 보내지 않는다", async () => {
    const onMark = vi.fn();
    const root = draw({ onMark, pending: new Set(["a"]) });
    const locked = byTag(rowOf(root.tree, "사업자등록증명"), "button")[0];
    expect(propOf(locked, "aria-disabled")).toBe(true);
    expect(propOf(byTag(rowOf(root.tree, "급여 대장"), "button")[0], "aria-disabled")).toBeUndefined();
    await root.click(locked);
    expect(onMark).not.toHaveBeenCalled();
  });

  it("`onMark` 가 없으면 읽기 전용이라 단추가 하나도 없다", () => {
    const { tree } = draw({ onMark: undefined, errors: { a: "못 저장" } });
    expect(byTag(tree, "button")).toEqual([]);
    expect(tagOf(rowOf(tree, "사업자등록증명"))).toBe("아직");
    expect(textOf(tree)).not.toContain("못 저장");
  });
});

describe("DocList 저장 실패와 초점", () => {
  const WHY = "저장됐는지 확인하지 못했습니다. 다시 누르세요.";

  it("까닭과 「다시 저장」은 실패한 줄 아래에만 보인다", () => {
    const { tree } = draw({ errors: { a: WHY } });
    const row = rowOf(tree, "사업자등록증명");
    expect(textOf(findAll(row, (node) => node.props.role === "alert"))).toBe(WHY);
    expect(buttonTexts(row)).toEqual(["받음으로 표시", "다시 저장"]);
    expect(buttonsWith(tree, "다시 저장")).toHaveLength(1);
  });

  it("「다시 저장」은 같은 것을 다시 보내고 초점을 그 줄의 단추에 둔다", async () => {
    const onMark = vi.fn();
    const root = draw({ onMark, errors: { c: WHY } });
    const row = rowOf(root.tree, "급여 대장");
    const focus = vi.fn();
    (propOf(byTag(row, "button")[0], "ref") as { current: unknown }).current = { focus };
    await root.click(buttonsWith(row, "다시 저장")[0]);
    expect(onMark.mock.calls).toEqual([["c", null]]);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it.each(["되돌리기", "다시 저장"])("「%s」를 누르면 단추가 없어지는 줄은 초점을 그 줄이 받는다", async (name) => {
    const root = draw({ items: tracked([doc("b", "공장등록증명", "have")], { b: "ready" }), errors: { b: WHY } });
    const row = rowOf(root.tree, "공장등록증명");
    const focus = vi.fn();
    (propOf(row, "ref") as { current: unknown }).current = { focus };
    expect(propOf(row, "tabIndex")).toBe(-1);
    await root.click(buttonsWith(row, name)[0]);
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
