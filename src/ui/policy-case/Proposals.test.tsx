// 「새 제안」(조각 C2) — 반영 · 버림 · 되돌리기 · 막기. 제안 칸은 반영할 수 있는 사람의 답에만 있다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PolicyKnowhow from "./PolicyKnowhow";
import { BUCKET, ENDPOINT, LINKS, caseProposal, fitProposal, policyData, tipProposal } from "./test-data";
import type { KnowhowForPolicy } from "../../serve/policy-case/answer";
import { buttonsWith, byTag, find, jsonResponse, mountTree, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

let posted: Record<string, unknown>[] = [];
let answer: (body: Record<string, unknown>) => Response | Promise<Response>;
let focused: string[] = [];
const saved = (body: Record<string, unknown>) =>
  jsonResponse({ success: true, data: { kind: body.kind, id: body.id, version: Number(body.version) + 1 } });
beforeEach(() => {
  posted = [];
  focused = [];
  answer = saved;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      posted.push(body);
      return answer(body);
    }),
  );
  vi.stubGlobal("document", { getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
});
afterEach(() => vi.unstubAllGlobals());

const reload = vi.fn();
const element = (data: KnowhowForPolicy) => (
  <PolicyKnowhow
    knowhow={{ state: { status: "ready", data }, reload, more: () => {}, moreBusy: false, moreFailed: false }}
    endpoint={ENDPOINT}
    bucketKey={BUCKET}
    links={LINKS}
    onGo={() => {}}
  />
);
const withProposals = (proposals: KnowhowForPolicy["proposals"]) => policyData({ proposals });
const show = async (proposals: KnowhowForPolicy["proposals"], open = true) => {
  reload.mockClear();
  const root = mountTree(element(withProposals(proposals)));
  await root.settle();
  if (open) await root.click(buttonsWith(root.tree, "제안 보기")[0]);
  return root;
};
const screen = (root: Root) => textOf(root.tree);
const box = (root: Root) => byTag(root.tree, "textarea");
const labelled = (root: Root, label: string) => {
  const found = byTag(root.tree, "label").find((l) => textOf(l) === label);
  return find(root.tree, (n) => n.tag === "textarea" && n.props.id === found?.props.htmlFor) as HostNode;
};
const type = (root: Root, node: HostNode, value: string) =>
  root.act(() => (node.props.onChange as (e: unknown) => void)({ target: { value } }));
const click = (root: Root, text: string) => root.click(buttonsWith(root.tree, text)[0]);
const alertText = (root: Root) =>
  byTag(root.tree, "span")
    .filter((n) => n.props.role === "alert")
    .map(textOf)
    .join("");
const focusedNode = (root: Root) => find(root.tree, (n) => n.props.id === focused.at(-1));

describe("c2-06 새 제안 묶음", () => {
  it("c2-06 「새 제안 N건」 · 접고 펼치기 · 한 번에 하나", async () => {
    const root = await show([tipProposal("t1"), caseProposal("c1")], false);
    expect(screen(root)).toContain("새 제안 2건");
    const toggle = () => buttonsWith(root.tree, /^제안 (보기|접기)$/)[0];
    const list = () => find(root.tree, (n) => n.props.id === toggle().props["aria-controls"]) as HostNode;
    expect(toggle().props["aria-expanded"]).toBe(false);
    expect(list().props.hidden).toBe(true);
    await root.click(toggle());
    expect(textOf(toggle())).toBe("제안 접기");
    expect(toggle().props["aria-expanded"]).toBe(true);
    expect(list().props.hidden).toBe(false);
    expect(screen(root)).toContain("고칠 요령");
    expect(screen(root)).toContain("하나를 정하면 다음 제안이 나옵니다");
    expect(screen(root)).not.toContain("새 사례");
  });
  it("c2-06 남은 것이 하나면 다음 제안 말이 없다", async () => {
    const root = await show([tipProposal("t1")]);
    expect(screen(root)).not.toContain("하나를 정하면");
  });
  it("c2-06 app-01 제안 칸이 없거나 비면 자리를 안 그린다", async () => {
    for (const proposals of [undefined, []]) {
      const root = await show(proposals, false);
      expect(screen(root)).not.toContain("새 제안");
      expect(buttonsWith(root.tree, "제안 보기")).toHaveLength(0);
    }
  });
});

describe("c2-07 · c2-08 제안 모양", () => {
  it("c2-07 고칠 요령 — 근거 · 지금 문장 · 바꿀 문장 · 안내", async () => {
    const root = await show([tipProposal("t1")]);
    const text = screen(root);
    expect(text).toContain("근거끝난 3건의 「푼 방법」 · 「이 요령 안 맞아요」를 누른 사람 1명");
    expect(text).toContain("지금 문장지금 요령 문장");
    expect(labelled(root, "바꿀 문장").props.value).toBe("바꿀 요령 문장");
    expect(text).toContain("반영하면 바꿀 문장이, 버리면 지금 문장이 「확인됨」으로 모든 담당자에게 보입니다.");
  });
  it("c2-07 근거에서 0인 쪽은 뺀다", async () => {
    const root = await show([tipProposal("t1", { basis: { cases: 0, flags: 2 } })]);
    expect(screen(root)).toContain("근거「이 요령 안 맞아요」를 누른 사람 2명");
    expect(screen(root)).not.toContain("끝난 0건");
  });
  it("덧붙임 새 요령 — 지금 문장 없음 · 「새 문장」 · 안내와 결과 글", async () => {
    const fresh = tipProposal("t9", { tipId: undefined, now: undefined, next: "새로 쓸 문장", basis: { cases: 2, flags: 0 } });
    const root = await show([fresh, fresh.id === "t9" ? caseProposal("c1") : fresh]);
    expect(screen(root)).toContain("새 요령");
    expect(screen(root)).not.toContain("지금 문장");
    expect(labelled(root, "새 문장").props.value).toBe("새로 쓸 문장");
    expect(screen(root)).toContain("반영하면 이 문장이 「확인됨」으로 모든 담당자에게 보입니다. 버리면 아무에게도 보이지 않습니다.");
    await click(root, "반영");
    expect(posted[0]).toEqual({ action: "apply", kind: "tip", id: "t9", version: 2, text: "새로 쓸 문장" });
    expect(screen(root)).toContain("반영했습니다. 「다음에 쓸 요령」에 한 줄이 늘었습니다.");
  });
  it("덧붙임 새 요령 버림", async () => {
    const root = await show([tipProposal("t9", { tipId: undefined, now: undefined })]);
    await click(root, "버림");
    expect(screen(root)).toContain("버렸습니다. 요령에 넣지 않습니다.");
  });
  it("c2-08 새 사례 — 결과와 업종 · 적은 글 · 두 칸 · 안내", async () => {
    const root = await show([caseProposal("c1")]);
    const text = screen(root);
    expect(text).toContain("새 사례");
    expect(text).toContain("선정 · 음식·숙박업");
    expect(text).toContain("담당자가 적은 글원문 막힌 글. 원문 푼 글.");
    expect(labelled(root, "막힌 점").props.value).toBe("제안 막힌 글");
    expect(labelled(root, "푼 방법").props.value).toBe("제안 푼 글");
    expect(text).toContain("고객사 · 사람 이름과 금액이 남아 있으면 지우고 반영해 주세요.");
  });
});

describe("c2-09 반영 · 버림 · 되돌리기", () => {
  it("c2-09 고칠 요령 반영 → 되돌리기", async () => {
    const root = await show([tipProposal("t1")]);
    await type(root, box(root)[0], "  고쳐 적은 문장 ");
    await click(root, "반영");
    expect(posted[0]).toEqual({ action: "apply", kind: "tip", id: "t1", version: 2, text: "고쳐 적은 문장" });
    const status = find(root.tree, (n) => n.props.role === "status" && textOf(n).startsWith("반영")) as HostNode;
    expect(textOf(status)).toBe("반영했습니다. 「다음에 쓸 요령」이 바뀌었습니다.");
    expect(screen(root)).toContain("새 제안을 모두 봤습니다");
    expect(box(root)).toHaveLength(0);
    expect(focusedNode(root)).toBe(buttonsWith(root.tree, "되돌리기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);

    await click(root, "되돌리기");
    expect(posted[1]).toEqual({ action: "undo", kind: "tip", id: "t1", version: 3 });
    expect(screen(root)).toContain("새 제안 1건");
    expect(box(root)[0].props.value).toBe("  고쳐 적은 문장 ");
    expect(focusedNode(root)).toBe(buttonsWith(root.tree, "반영")[0]);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it("c2-09 되돌린 제안을 다시 읽은 답의 판 번호로 보낸다", async () => {
    const root = await show([tipProposal("t1")]);
    await click(root, "반영");
    await click(root, "되돌리기");
    root.update(element(withProposals([tipProposal("t1", { version: 4 })])));
    await root.settle();
    await click(root, "버림");
    expect(posted[2]).toEqual({ action: "drop", kind: "tip", id: "t1", version: 4 });
  });
  it("c2-09 되돌리는 사이에 늦은 읽기가 와서 목록에 없어도, 되돌린 제안과 초점이 남는다", async () => {
    const root = await show([tipProposal("t1")]);
    await click(root, "반영");
    let release: () => void = () => {};
    answer = (body) =>
      new Promise<Response>((resolve) => {
        release = () => resolve(saved(body));
      });
    await click(root, "되돌리기");
    root.update(element(withProposals([])));
    await root.settle();
    release();
    await root.settle();
    expect(screen(root)).toContain("새 제안 1건");
    expect(focusedNode(root)).toBe(buttonsWith(root.tree, "반영")[0]);
    answer = saved;
    await click(root, "버림");
    expect(posted[2]).toEqual({ action: "drop", kind: "tip", id: "t1", version: 4 });
  });
  it("c2-09 되돌린 제안이 새 답에 실린 뒤 빠지면 다시 보이지 않는다", async () => {
    const root = await show([tipProposal("t1")]);
    await click(root, "반영");
    await click(root, "되돌리기");
    root.update(element(withProposals([tipProposal("t1", { version: 4 })])));
    await root.settle();
    root.update(element(withProposals([])));
    await root.settle();
    expect(buttonsWith(root.tree, "반영")).toEqual([]);
    expect(screen(root)).not.toContain("새 제안");
  });
  it("c2-09 되돌린 제안을 그사이 다른 사람이 끝냈으면 그 말을 보이고, 다시 읽은 답에 없으면 거둔다", async () => {
    const root = await show([tipProposal("t1")]);
    await click(root, "반영");
    await click(root, "되돌리기");
    answer = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "그사이 다른 사람이 고쳤습니다." } }, 409);
    await click(root, "반영");
    expect(alertText(root)).toBe("그사이 다른 사람이 고쳤습니다.");
    root.update(element(withProposals([])));
    await root.settle();
    expect(buttonsWith(root.tree, "반영")).toEqual([]);
  });
  it("c2-09 둘을 잇달아 되돌리면 방금 되돌린 것이 보이고 그 단추로 초점", async () => {
    const root = await show([tipProposal("t1"), caseProposal("c1")]);
    await click(root, "반영");
    await click(root, "반영");
    await click(root, "되돌리기");
    expect(screen(root)).toContain("고칠 요령");
    await click(root, "되돌리기");
    expect(screen(root)).toContain("새 제안 2건");
    expect(screen(root)).toContain("새 사례");
    expect(buttonsWith(root.tree, "반영")).toHaveLength(1);
    expect(focusedNode(root)).toBe(buttonsWith(root.tree, "반영")[0]);
    await click(root, "반영");
    expect(posted.at(-1)).toMatchObject({ action: "apply", kind: "case", id: "c1" });
    expect(screen(root)).toContain("고칠 요령");
  });
  it("c2-05 끝낸 요령에 제안이 새로 생기면 옛 글이 아니라 새 제안의 문장에서 시작한다", async () => {
    const root = await show([tipProposal("t1")]);
    await type(root, labelled(root, "바꿀 문장"), "버린 고친 글");
    await click(root, "버림");
    root.update(element(withProposals([tipProposal("t1", { version: 5, next: "새로 온 문장" })])));
    await root.settle();
    expect(labelled(root, "바꿀 문장").props.value).toBe("새로 온 문장");
    expect(screen(root)).not.toContain("버렸습니다");
    expect(screen(root)).toContain("새 제안 1건");
  });
  it("c2-09 버림 글 — 고칠 요령 · 새 사례", async () => {
    const tipRoot = await show([tipProposal("t1")]);
    await click(tipRoot, "버림");
    expect(screen(tipRoot)).toContain("버렸습니다. 지금 문장이 「확인됨」으로 남습니다.");
    const caseRoot = await show([caseProposal("c1")]);
    await click(caseRoot, "버림");
    expect(posted.at(-1)).toEqual({ action: "drop", kind: "case", id: "c1", version: 4 });
    expect(screen(caseRoot)).toContain("버렸습니다. 사례에 넣지 않습니다.");
  });
  it("c2-09 새 사례 반영 · 덧붙임 이미 보이는 사례", async () => {
    const root = await show([caseProposal("c1")]);
    await click(root, "반영");
    expect(posted[0]).toEqual({ action: "apply", kind: "case", id: "c1", version: 4, blocker: "제안 막힌 글", solution: "제안 푼 글" });
    expect(screen(root)).toContain("반영했습니다. 「사례」에 한 건이 늘었습니다.");
    const shared = await show([caseProposal("c2", { isShared: true })]);
    await click(shared, "반영");
    expect(screen(shared)).toContain("반영했습니다. 「사례」의 글이 바뀌었습니다.");
    const dropped = await show([caseProposal("c3", { isShared: true })]);
    await click(dropped, "버림");
    expect(screen(dropped)).toContain("버렸습니다. 「사례」에서 뺐습니다.");
  });
});

describe("c2-10 막기와 실패", () => {
  it("c2-10 빈 칸은 보내지 않고 그 칸으로 초점", async () => {
    const root = await show([caseProposal("c1")]);
    await type(root, labelled(root, "푼 방법"), "   ");
    await click(root, "반영");
    expect(posted).toEqual([]);
    expect(alertText(root)).toBe("「푼 방법」 칸이 비어 있습니다. 한 줄을 적거나 「버림」을 눌러 주세요.");
    expect(focusedNode(root)).toBe(labelled(root, "푼 방법"));
  });
  it("c2-10 고칠 요령의 빈 칸 이름", async () => {
    const root = await show([tipProposal("t1")]);
    await type(root, box(root)[0], "");
    await click(root, "반영");
    expect(alertText(root)).toBe("「바꿀 문장」 칸이 비어 있습니다. 한 줄을 적거나 「버림」을 눌러 주세요.");
    expect(posted).toEqual([]);
  });
  it("덧붙임 80자를 넘으면 보내지 않는다", async () => {
    const root = await show([caseProposal("c1")]);
    await type(root, labelled(root, "막힌 점"), "가".repeat(81));
    await click(root, "반영");
    expect(alertText(root)).toBe("「막힌 점」 칸은 80자까지 쓸 수 있습니다. 지금 81자입니다.");
    expect(posted).toEqual([]);
    await type(root, labelled(root, "막힌 점"), "가".repeat(80));
    await click(root, "반영");
    expect(posted).toHaveLength(1);
  });
  it("c2-10 409 는 서버 말을 보이고 적은 글을 둔 채 다시 읽는다", async () => {
    const root = await show([tipProposal("t1")]);
    answer = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "그사이 다른 사람이 고쳤습니다." } }, 409);
    await type(root, box(root)[0], "내가 적던 글");
    await click(root, "반영");
    expect(alertText(root)).toBe("그사이 다른 사람이 고쳤습니다.");
    expect(box(root)[0].props.value).toBe("내가 적던 글");
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("c2-10 400 은 서버 말, 500 과 통신 끊김은 다시 눌러 달라", async () => {
    const root = await show([tipProposal("t1")]);
    answer = () => jsonResponse({ success: false, error: { code: "PRIVATE_TEXT", message: "금액이 있습니다." } }, 400);
    await click(root, "반영");
    expect(alertText(root)).toBe("금액이 있습니다.");
    expect(reload).not.toHaveBeenCalled();
    answer = () => jsonResponse({ success: false, error: { code: "SERVER", message: "내부" } }, 500);
    await click(root, "반영");
    expect(alertText(root)).toBe("저장하지 못했습니다. 다시 눌러 주세요.");
    answer = () => Promise.reject(new Error("끊김"));
    await click(root, "버림");
    expect(alertText(root)).toBe("저장하지 못했습니다. 다시 눌러 주세요.");
    expect(box(root)[0].props.value).toBe("바꿀 요령 문장");
  });
  it("보내는 동안 단추를 모두 막아 두 번 눌러도 한 번만 보낸다", async () => {
    const root = await show([tipProposal("t1")]);
    let release: () => void = () => {};
    answer = (body) =>
      new Promise<Response>((resolve) => {
        release = () => resolve(saved(body));
      });
    const apply = buttonsWith(root.tree, "반영")[0].props.onClick as () => void;
    const drop = buttonsWith(root.tree, "버림")[0].props.onClick as () => void;
    await root.actFirstFrame(() => {
      apply();
      apply();
      drop();
    });
    expect(posted).toHaveLength(1);
    expect(buttonsWith(root.tree, "반영")[0].props.disabled).toBe(true);
    expect(buttonsWith(root.tree, "버림")[0].props.disabled).toBe(true);
    await root.act(() => release());
    expect(screen(root)).toContain("반영했습니다.");
  });
  it("c2-09 다시 읽어 제안이 빠져도 끝낸 줄과 적던 글이 남는다", async () => {
    const root = await show([tipProposal("t1"), caseProposal("c1")]);
    await click(root, "반영");
    await type(root, labelled(root, "막힌 점"), "적던 글");
    root.update(element(withProposals([caseProposal("c1")])));
    await root.settle();
    expect(screen(root)).toContain("반영했습니다. 「다음에 쓸 요령」이 바뀌었습니다.");
    expect(screen(root)).toContain("새 제안 1건");
    expect(labelled(root, "막힌 점").props.value).toBe("적던 글");
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(1);
  });
  it("c2-09 먼저 것을 되돌리면 그 자리에 다시 나오고 뒤에 끝낸 줄은 남는다", async () => {
    const root = await show([tipProposal("t1"), caseProposal("c1")]);
    await click(root, "반영");
    await click(root, "버림");
    root.update(element(withProposals([])));
    await root.settle();
    expect(screen(root)).toContain("새 제안을 모두 봤습니다");
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    expect(screen(root)).toContain("새 제안 1건");
    expect(box(root)).toHaveLength(1);
    expect(screen(root)).toContain("버렸습니다. 사례에 넣지 않습니다.");
  });
});

describe("판정 점검 제안", () => {
  const heavy = fitProposal({ id: "heavy:field:revenue", rule: "heavy", total: 5, count: 5, details: [], unknown: 0, item: "전년도 매출" });

  it("빠진 조건 — 이름표 · 문장 · 안내 · 단추, 적는 칸 없음", async () => {
    const root = await show([fitProposal()]);
    const text = screen(root);
    expect(text).toContain("새 제안 1건");
    expect(text).toContain("판정 점검");
    expect(text).toContain(
      "높음으로 추천된 7건 가운데 5건이 「요건이 안 맞음」으로 탈락했습니다(매출 조건 3건, 자세한 이유 없음 2건). 빠진 조건이 있을 수 있습니다.",
    );
    expect(text).toContain("눌러도 판정은 바로 바뀌지 않습니다. 조건은 사람이 고칩니다.");
    expect(buttonsWith(root.tree, "받아들임")).toHaveLength(1);
    expect(buttonsWith(root.tree, "넘김")).toHaveLength(1);
    expect(buttonsWith(root.tree, /^(반영|버림)$/)).toHaveLength(0);
    expect(box(root)).toHaveLength(0);
  });
  it("자세한 이유가 하나도 없으면 괄호를 빼고, 모르는 것이 없으면 그 말을 뺀다", async () => {
    const none = await show([fitProposal({ details: [], unknown: 5 })]);
    expect(screen(none)).toContain("탈락했습니다. 빠진 조건이 있을 수 있습니다.");
    expect(screen(none)).not.toContain("자세한 이유");
    const details = [
      { label: "매출 조건", count: 3 },
      { label: "업력 조건", count: 2 },
    ];
    const all = await show([fitProposal({ details, unknown: 0 })]);
    expect(screen(all)).toContain("탈락했습니다(매출 조건 3건, 업력 조건 2건). 빠진 조건");
    expect(screen(all)).not.toContain("자세한 이유");
  });
  it("너무 무거운 항목", async () => {
    const root = await show([heavy]);
    expect(screen(root)).toContain(
      "「전년도 매출」 항목을 확인할 것으로 둔 5건이 모두 선정됐습니다. 이 항목을 너무 무겁게 보고 있을 수 있습니다.",
    );
  });
  it("받아들임 · 넘김 · 되돌리기 — 정책 열쇠와 판 번호를 함께 보낸다", async () => {
    const root = await show([heavy]);
    await click(root, "받아들임");
    expect(posted[0]).toEqual({ action: "apply", kind: "fit", id: "heavy:field:revenue", bucket: BUCKET, version: 0 });
    expect(screen(root)).toContain("받아들였다고 적었습니다. 조건은 사람이 고칩니다.");
    expect(screen(root)).toContain("새 제안을 모두 봤습니다");
    expect(reload).toHaveBeenCalledTimes(1);
    await click(root, "되돌리기");
    expect(posted[1]).toEqual({ action: "undo", kind: "fit", id: "heavy:field:revenue", bucket: BUCKET, version: 1 });
    expect(screen(root)).toContain("새 제안 1건");
    await click(root, "넘김");
    expect(posted[2]).toEqual({ action: "drop", kind: "fit", id: "heavy:field:revenue", bucket: BUCKET, version: 2 });
    expect(screen(root)).toContain("넘겼습니다. 같은 일이 5건 더 쌓이면 다시 보입니다.");
  });
  it("넘긴 뒤 같은 판으로 건수만 늘어 다시 오면 새 차례다", async () => {
    const root = await show([fitProposal()]);
    await click(root, "넘김");
    expect(screen(root)).toContain("넘겼습니다");
    // 쌓인 건수가 늘어 다시 나온 제안은 저장된 줄이 그대로라 판 번호가 넘긴 때와 같다.
    await root.update(element(withProposals([fitProposal({ version: 1, count: 10, total: 12 })])));
    expect(screen(root)).toContain("10건");
    expect(screen(root)).toContain("새 제안 1건");
    expect(screen(root)).not.toContain("넘겼습니다");
    await click(root, "넘김");
    expect(posted[1]).toEqual({ action: "drop", kind: "fit", id: "missing", bucket: BUCKET, version: 1 });
  });
  it("넘기기 전에 읽어 둔 옛 답이 늦게 와도 끝낸 줄을 둔다", async () => {
    const root = await show([fitProposal()]);
    await click(root, "넘김");
    await root.update(element(withProposals([fitProposal()])));
    expect(screen(root)).toContain("넘겼습니다");
    expect(screen(root)).toContain("새 제안을 모두 봤습니다");
  });
  it("409 는 서버 말을 보이고 다시 읽는다", async () => {
    const root = await show([fitProposal()]);
    answer = () => jsonResponse({ success: false, error: { code: "CONFLICT", message: "그사이 다른 사람이 고쳤습니다." } }, 409);
    await click(root, "넘김");
    expect(alertText(root)).toBe("그사이 다른 사람이 고쳤습니다.");
    expect(buttonsWith(root.tree, "넘김")).toHaveLength(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("요령 · 사례와 같은 목록에서 한 번에 하나씩 나온다", async () => {
    const root = await show([tipProposal("t1"), fitProposal()]);
    expect(screen(root)).toContain("새 제안 2건");
    expect(screen(root)).not.toContain("판정 점검");
    await click(root, "버림");
    expect(posted[0]).toEqual({ action: "drop", kind: "tip", id: "t1", version: 2 });
    expect(screen(root)).toContain("판정 점검");
    expect(screen(root)).toContain("새 제안 1건");
  });
});
