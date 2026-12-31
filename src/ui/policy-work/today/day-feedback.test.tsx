// AI 피드백 카드와 고르는 카드 — 받은 상태만 그리고, 고른 것을 화면에 보인 차례대로 넘긴다.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("../kit/design.stub")).checkboxCard);

import { buttonsWith, byTag, find, mountTree, propOf, textOf, type Root } from "../../policy-deadline/test-kit";
import { DayAi, DayChecks } from "./DayFeedback";
import type { DayAiWork, DayChecksWork, DayDesk } from "./day-types";

const DESK: DayDesk = { busy: false, locked: null, finish: () => {}, again: "내일", askBy: "2026-12-30", today: "2026-12-28" };
const AI: DayAiWork = { type: "ai", state: "none", items: [], failure: null, run: () => {}, label: "확인했어요" };
const COACH: DayChecksWork = {
  type: "coach",
  items: [
    { id: "q1", name: "보증 한도를 늘릴 수 있나요?" },
    { id: "q2", name: "이번 달에 신청해도 되나요?" },
  ],
  none: "물어볼 것이 없습니다. 다음 통화에서 확인하세요.",
  pass: null,
  label: "강사에게 보내기",
};
const MERGE: DayChecksWork = {
  type: "merge",
  items: [
    { id: "m1", name: "매출 자료 받기", text: "AI·강사 같은 의견" },
    { id: "m2", name: "대출 만기 확인", text: "AI 의견" },
    { id: "m3", name: "인증 준비", text: "강사 의견" },
  ],
  none: "넣을 할 일이 없습니다.",
  pass: "확인했어요",
  label: "고른 것을 할 일로 넣기",
};

const ai = (work: Partial<DayAiWork> = {}, desk: Partial<DayDesk> = {}) => mountTree(<DayAi work={{ ...AI, ...work }} desk={{ ...DESK, ...desk }} />);
const checks = (work: DayChecksWork, desk: Partial<DayDesk> = {}, onRead: (() => void) | null = null) => mountTree(<DayChecks work={work} desk={{ ...DESK, ...desk }} onRead={onRead} />);
const button = (root: Root, name: string | RegExp) => buttonsWith(root.tree, name)[0];
/** 긴 질문 `count` 개. 한 개가 `length` 자다. */
const many = (count: number, length: number): DayChecksWork => ({
  ...COACH,
  items: Array.from({ length: count }, (_, i) => ({ id: `q${i}`, name: `${i}`.padStart(length, "가") })),
});
const pickAll = async (root: Root) => {
  const total = byTag(root.tree, "button").filter((node) => node.props.role === "checkbox").length;
  for (let i = 0; i < total; i++) await root.click(byTag(root.tree, "button").filter((node) => node.props.role === "checkbox")[i]);
};

describe("AI 피드백", () => {
  it("읽을 자료 세 칸과 받기 단추가 보인다 (ai-01, ai-02, ai-03, ai-04)", () => {
    const root = ai();
    const text = textOf(root.tree);
    for (const words of ["AI가 이 자료를 읽고 할 일을 적어 줍니다", "기업상태표인터뷰에서 들은 답", "통화 내용고객이 바라는 것", "받은 서류매출과 직원 수"]) expect(text).toContain(words);
    expect(propOf(button(root, "AI 피드백 받기"), "disabled")).toBe(false);
    expect(text).not.toContain("AI 피드백이 나왔습니다");
  });

  it("받기를 누르면 읽기를 시작한다 (ai-05)", async () => {
    const run = vi.fn();
    const root = ai({ run });
    await root.click(button(root, "AI 피드백 받기"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("읽는 동안에는 새로 시작할 수 없다 (ai-06)", () => {
    const root = ai({ state: "running" });
    expect(propOf(button(root, "AI가 읽고 있습니다"), "disabled")).toBe(true);
    expect(buttonsWith(root.tree, "AI 피드백 받기")).toEqual([]);
  });

  it("결과는 번호 목록으로 모두 보이고 다음에 이어질 일을 적는다 (ai-07, ai-08, ai-09)", () => {
    const root = ai({ state: "ready", items: ["매출 자료를 받으세요.", "보증 상담을 잡으세요."] });
    expect(textOf(root.tree)).toContain("AI 피드백이 나왔습니다");
    expect(byTag(root.tree, "li").map((li) => textOf(li))).toEqual(["1매출 자료를 받으세요.", "2보증 상담을 잡으세요."]);
    expect(textOf(root.tree)).toContain("확인하면 「강사 피드백 받기」가 바로 이어집니다.");
    expect(buttonsWith(root.tree, /AI 피드백 (다시 )?받기/)).toEqual([]);
  });

  it("끝내기를 누르면 마친 것으로 넘긴다 (ai-10)", async () => {
    const finish = vi.fn();
    const root = ai({ state: "ready", items: ["매출 자료를 받으세요."] }, { finish });
    await root.click(button(root, "확인했어요"));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
  });

  it("나온 의견이 없으면 있는 것처럼 보이지 않는다 (ai-07)", () => {
    const root = ai({ state: "ready" });
    expect(textOf(root.tree)).toContain("나온 의견이 없습니다");
    expect(textOf(root.tree)).not.toContain("AI 피드백이 나왔습니다");
    expect(byTag(root.tree, "ol")).toEqual([]);
  });

  it("못 만들었으면 받은 까닭을 그대로 보이고 다시 받는다 (ai-05)", async () => {
    const run = vi.fn();
    const root = ai({ state: "failed", failure: "읽을 통화가 없습니다.", run });
    expect(textOf(find(root.tree, (node) => node.props.role === "alert")!)).toBe("읽을 통화가 없습니다.");
    await root.click(button(root, "AI 피드백 다시 받기"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("시작할 수 없으면 단추를 잠그고 까닭을 적는다 (ai-05)", () => {
    const root = ai({ run: null });
    expect(propOf(button(root, "AI 피드백 받기"), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("지금은 AI 피드백을 시작할 수 없습니다.");
  });

  it("볼 수만 있으면 받기와 끝내기가 잠기고 까닭이 보인다", () => {
    const locked = "볼 수만 있습니다.";
    const before = ai({}, { locked });
    expect(propOf(button(before, "AI 피드백 받기"), "disabled")).toBe(true);
    expect(textOf(before.tree)).toContain(locked);
    const after = ai({ state: "ready", items: ["확인"] }, { locked });
    expect(propOf(button(after, "확인했어요"), "disabled")).toBe(true);
    expect(textOf(after.tree)).toContain(locked);
  });

  it("저장하는 동안에는 끝내기를 다시 누를 수 없다", () => {
    const root = ai({ state: "ready", items: ["확인"] }, { busy: true });
    expect(propOf(button(root, "저장하는 중"), "disabled")).toBe(true);
  });
});

describe("고르고 끝내기", () => {
  it("강사 질문은 하나 이상 골라야 보낼 수 있다 (ai-11, ai-12)", () => {
    const root = checks(COACH);
    for (const words of ["강사에게 물어볼 것", "기업상태표와 AI 피드백도 함께 보냅니다.", "0/2", "하나 이상 고르세요."]) expect(textOf(root.tree)).toContain(words);
    expect(propOf(button(root, "강사에게 보내기"), "disabled")).toBe(true);
  });

  it("누른 차례가 아니라 화면에 보인 차례로 넘긴다 (ai-12)", async () => {
    const finish = vi.fn();
    const root = checks(COACH, { finish });
    await root.click(button(root, /^이번 달에/));
    await root.click(button(root, /^보증 한도/));
    expect(textOf(root.tree)).not.toContain("하나 이상 고르세요.");
    await root.click(button(root, "강사에게 보내기"));
    expect(finish.mock.calls).toEqual([[{ how: "chosen", ids: ["q1", "q2"], sent: null }]]);
  });

  it("할 일마다 누구의 의견인지 보이고 고른 것만 넘긴다 (ai-13, ai-14, ai-15)", async () => {
    const finish = vi.fn();
    const root = checks(MERGE, { finish });
    for (const words of ["이 고객에게 할 일", "할 것만 고르세요.", "매출 자료 받기 — AI·강사 같은 의견", "대출 만기 확인 — AI 의견", "인증 준비 — 강사 의견"]) expect(textOf(root.tree)).toContain(words);
    await root.click(button(root, /^인증 준비/));
    await root.click(button(root, /^매출 자료/));
    await root.click(button(root, /^대출 만기/));
    await root.click(button(root, /^대출 만기/));
    await root.click(button(root, "고른 것을 할 일로 넣기"));
    expect(finish.mock.calls).toEqual([[{ how: "chosen", ids: ["m1", "m3"], sent: null }]]);
  });

  it("고를 것이 없으면 까닭만 보이고 끝내기 단추가 없다", () => {
    const root = checks({ ...COACH, items: [] });
    expect(textOf(root.tree)).toContain("물어볼 것이 없습니다. 다음 통화에서 확인하세요.");
    expect(textOf(root.tree)).not.toContain("함께 보냅니다");
    expect(byTag(root.tree, "button")).toEqual([]);
  });

  it("고를 것이 없어도 끝낼 수 있는 일은 빈 채로 끝낸다", async () => {
    const finish = vi.fn();
    const root = checks({ ...MERGE, items: [] }, { finish });
    expect(textOf(root.tree)).toContain("넣을 할 일이 없습니다.");
    await root.click(button(root, "확인했어요"));
    expect(finish.mock.calls).toEqual([[{ how: "done", sent: null }]]);
    expect(propOf(button(checks({ ...MERGE, items: [] }, { locked: "볼 수만 있습니다." }), "확인했어요"), "disabled")).toBe(true);
  });

  it("읽고 와야 하는 일은 그 자료를 여는 단추가 먼저 나오고, 열 수 없는 앱에서는 단추가 없다", async () => {
    const onRead = vi.fn();
    const work: DayChecksWork = { ...MERGE, items: [], read: "강사 피드백 열기" };
    const root = checks(work, {}, onRead);
    expect(byTag(root.tree, "button").map((node) => textOf(node))).toEqual(["강사 피드백 열기", "확인했어요"]);
    await root.click(button(root, "강사 피드백 열기"));
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(byTag(checks(work).tree, "button").map((node) => textOf(node))).toEqual(["확인했어요"]);
  });

  it("강사 질문이 10개를 넘으면 몇 개 넘었는지 적고 잠근다 (ai-12)", async () => {
    const root = checks(many(12, 10));
    await pickAll(root);
    expect(textOf(root.tree)).toContain("한 번에 10개까지 보낼 수 있습니다. 2개 넘었습니다.");
    expect(textOf(root.tree)).not.toContain("자 넘었습니다");
    expect(propOf(button(root, "강사에게 보내기"), "disabled")).toBe(true);
  });

  it("강사 질문이 모두 합쳐 1,500자를 넘으면 몇 자 넘었는지 적고 잠근다 (ai-12)", async () => {
    const root = checks(many(2, 751));
    await pickAll(root);
    expect(textOf(root.tree)).toContain("모두 합쳐 1,500자까지 보낼 수 있습니다. 2자 넘었습니다.");
    expect(propOf(button(root, "강사에게 보내기"), "disabled")).toBe(true);
  });

  it("딱 10개 1,500자는 보낼 수 있다 (ai-12)", async () => {
    const root = checks(many(10, 150));
    await pickAll(root);
    expect(textOf(root.tree)).not.toContain("넘었습니다");
    expect(propOf(button(root, "강사에게 보내기"), "disabled")).toBe(false);
  });

  it("할 일 고르기에는 개수와 글자 제한이 없다 (ai-15)", async () => {
    const root = checks({ ...many(12, 200), type: "merge", label: "고른 것을 할 일로 넣기" });
    await pickAll(root);
    expect(textOf(root.tree)).not.toContain("넘었습니다");
    expect(propOf(button(root, "고른 것을 할 일로 넣기"), "disabled")).toBe(false);
  });

  it("볼 수만 있으면 골라도 보낼 수 없고 그 까닭이 먼저다", async () => {
    const root = checks(COACH, { locked: "볼 수만 있습니다." });
    await root.click(button(root, /^보증 한도/));
    expect(propOf(button(root, "강사에게 보내기"), "disabled")).toBe(true);
    expect(textOf(root.tree)).toContain("볼 수만 있습니다.");
  });
});
