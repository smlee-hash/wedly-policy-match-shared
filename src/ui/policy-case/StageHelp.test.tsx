// 첫날 도움(조각 C4) — 단계 여섯의 글. 접는 줄과 help 기록은 작업판 시험(CaseBench.test)이 본다.
import { describe, expect, it, vi } from "vitest";
import StageHelp, { type StageHelpProps } from "./StageHelp";
import { byTag, mountTree, textOf, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

const show = async (props: Partial<StageHelpProps>) => {
  const root = mountTree(<StageHelp stage={1} hasDue={true} {...props} />);
  await root.settle();
  return root;
};
const title = (root: Root) => textOf(byTag(root.tree, "h4")[0]);
const lines = (root: Root) => byTag(root.tree, "li").map((li) => textOf(li).trim());

const STAGES: [StageHelpProps["stage"], string, string[]][] = [
  [1, "찾음", ["AI가 맞다고 한 까닭부터 읽습니다.", "하나라도 모르면 고객에게 먼저 묻습니다."]],
  [
    2,
    "안내",
    ["얼마를 받는지, 신청 기간이 언제인지, 고객이 할 일이 무엇인지 셋만 말합니다.", "체납 · 연체가 있는지 이때 먼저 묻습니다.", "답을 들을 날을 그 통화에서 정합니다."],
  ],
  [3, "고객 답", ["고객이 정하지 못하면 마감에서 거꾸로 센 마지막 결정 날을 알려 줍니다.", "신청하지 않기로 해도 이유를 고릅니다. 다음 안내에 씁니다."]],
  [
    4,
    "신청",
    ["발급이 오래 걸리는 서류부터 부탁합니다.", "고객사 대표가 뗄 서류와 세무 대리인이 뗄 서류를 나눠 부탁합니다.", "접수한 날 접수증이나 접수 번호를 바로 남깁니다."],
  ],
  [5, "결과", ["접수 뒤에는 주마다 한 번 기관에 진행 상황을 묻습니다.", "보완 요청이 오면 그날 고객에게 알립니다."]],
  [6, "돌아보기", ["다음에 쓸 요령 한 줄은 꼭 적습니다.", "막힌 점이 있었으면 모두 고르고, 어떻게 풀었는지 적습니다.", "고객사 이름과 연락처는 적지 않습니다."]],
];

describe("c4-01 · c4-02 · c4-04 단계마다의 도움", () => {
  it.each(STAGES)("c4-01 c4-04 %s단계 「%s」", async (stage, name, expected) => {
    const root = await show({ stage });
    expect(title(root)).toBe(`「${name}」 단계가 처음이라면`);
    expect(lines(root)).toEqual(expected);
  });
  it("c4-02 마감이 없으면 고객 답 첫 줄이 다르다", async () => {
    const root = await show({ stage: 3, hasDue: false });
    expect(lines(root)).toEqual([
      "고객이 정하지 못하면 다시 연락할 날을 그 통화에서 정합니다.",
      "신청하지 않기로 해도 이유를 고릅니다. 다음 안내에 씁니다.",
    ]);
  });
});

describe("c4-03 본문", () => {
  it("c4-03 지금 단계의 도움만, 영역 이름은 「단계 도움」", async () => {
    const root = await show({ stage: 2 });
    expect(byTag(root.tree, "section")[0].props["aria-label"]).toBe("단계 도움");
    expect(textOf(root.tree)).not.toContain("AI가 맞다고 한 까닭");
  });
  it("접는 단추를 따로 두지 않는다", async () => {
    expect(byTag((await show({})).tree, "button")).toEqual([]);
  });
});
