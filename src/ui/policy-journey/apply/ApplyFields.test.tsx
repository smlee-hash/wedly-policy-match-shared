import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { KIND_LABEL, OUTCOME_KINDS } from "../../../customer-outcome/judgment";
import { buttonsWith, byTag, findAll, mountTree, propOf, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { ApplyFields, type ApplyValue } from "./ApplyFields";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const EMPTY: ApplyValue = { file: null, receiptNo: "", day: "2026-12-24", kind: null };

function mount(over: Partial<Parameters<typeof ApplyFields>[0]> = {}) {
  const changes: Partial<ApplyValue>[] = [];
  const root = mountTree(
    createElement(ApplyFields, {
      value: EMPTY,
      onChange: (patch: Partial<ApplyValue>) => void changes.push(patch),
      empty: null,
      upload: "/api/upload",
      today: "2026-12-24",
      dayHint: "오늘로 넣었습니다. 다르면 바꿔 주세요.",
      askKind: false,
      ...over,
    }),
  );
  return { root, changes };
}

const inputs = (tree: HostNode, type: string) => byTag(tree, "input").filter((node) => node.props.type === type);
const emptyNodes = (tree: HostNode) => findAll(tree, (node) => node.props["data-empty"] === true);
const change = (node: HostNode, value: string) => (propOf(node, "onChange") as (event: unknown) => void)({ target: { value } });

describe("신청 칸", () => {
  it("b1-06 b1-07 b1-08 접수증 · 접수 번호 · 신청한 날 차례로 시안의 글을 보인다", () => {
    const text = textOf(mount().root.tree);
    const places = ["접수증", "파일 고르기", "고른 파일이 없습니다", "접수 번호", "접수증 파일이 없으면 번호를 적어 주세요.", "신청한 날 *", "오늘로 넣었습니다. 다르면 바꿔 주세요."].map(
      (part) => text.indexOf(part),
    );
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBe(0);
    expect(text).not.toContain("정책 종류");
  });

  it("b1-07 b1-08 접수 번호는 100자까지, 신청한 날은 오늘까지다", () => {
    const { root } = mount();
    expect(propOf(inputs(root.tree, "text")[0], "maxLength")).toBe(100);
    expect(propOf(inputs(root.tree, "date")[0], "max")).toBe("2026-12-24");
    expect(propOf(inputs(root.tree, "date")[0], "value")).toBe("2026-12-24");
  });

  it("b1-06 파일을 고르면 이름과 「다른 파일 고르기」를 보인다", () => {
    const { root, changes } = mount({ value: { ...EMPTY, file: { name: "접수증.pdf", id: null, file: null } } });
    expect(textOf(root.tree)).toContain("접수증.pdf");
    expect(buttonsWith(root.tree, "다른 파일 고르기")).toHaveLength(1);

    const file = new File(["x"], "새 접수증.pdf");
    (propOf(inputs(root.tree, "file")[0], "onChange") as (event: unknown) => void)({ target: { files: [file], value: "" } });
    expect(changes).toEqual([{ file: { name: "새 접수증.pdf", id: null, file } }]);
  });

  it("b1-09 정책 종류는 물을 때만 여덟 가지를 보인다", () => {
    const { root, changes } = mount({ askKind: true });
    expect(textOf(root.tree)).toContain("정책 종류 *");
    const names = byTag(root.tree, "option").map((node) => textOf(node));
    expect(names).toEqual(["고르세요", "정책자금", "무상지원금", "보증", "인증", "공공조달 낙찰", "매출채권 유동화", "투자 유치", "기타"]);
    expect(names.slice(1)).toEqual(OUTCOME_KINDS.map((kind) => KIND_LABEL[kind]));
    change(byTag(root.tree, "select")[0], "cert");
    change(byTag(root.tree, "select")[0], "");
    expect(changes).toEqual([{ kind: "cert" }, { kind: null }]);
  });

  it("b1-10 빠진 칸 하나에만 표시를 단다", () => {
    for (const [empty, tag] of [["file", "button"], ["day", "input"], ["kind", "select"]] as const) {
      const marked = emptyNodes(mount({ empty, askKind: true }).root.tree);
      expect(marked.map((node) => node.tag)).toEqual([tag]);
    }
    expect(emptyNodes(mount({ askKind: true }).root.tree)).toHaveLength(0);
  });

  it("b1-20 통신 없이 값만 받아 적은 것을 알린다 — 다른 화면이 같은 칸을 쓴다", () => {
    const { root, changes } = mount();
    change(inputs(root.tree, "text")[0], "2026-7");
    change(inputs(root.tree, "date")[0], "2026-12-20");
    expect(changes).toEqual([{ receiptNo: "2026-7" }, { day: "2026-12-20" }]);
  });
});
