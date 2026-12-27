// 작업판의 「비슷한 사례와 자주 막히는 곳」(조각 C1 · C3) — 그려서 보이는 글과 누른 뒤를 잰다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CaseHelp, { type CaseHelpProps } from "./CaseHelp";
import { BUCKET, CUSTOMER, ENDPOINT, LINKS, caseView, stages, warning, workData } from "./test-data";
import type { KnowhowForWork } from "../../serve/policy-case/answer";
import type { ReadState } from "./use-knowhow";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

let posted: Record<string, unknown>[] = [];
let focused: string[] = [];
beforeEach(() => {
  posted = [];
  focused = [];
  vi.stubGlobal("document", { getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return jsonResponse({ success: true, data: { recorded: true } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const reload = vi.fn();
const element = (state: ReadState<KnowhowForWork>, over: Partial<CaseHelpProps> = {}) => (
  <CaseHelp
    knowhow={{ state, reload }}
    endpoint={ENDPOINT}
    customerKey={CUSTOMER}
    bucketKey={BUCKET}
    stage={4}
    open={false}
    fillField={null}
    onFill={() => true}
    links={LINKS}
    onGo={() => {}}
    {...over}
  />
);
const ready = (data: Partial<KnowhowForWork>): ReadState<KnowhowForWork> => ({ status: "ready", data: workData(data) });
const show = async (data: Partial<KnowhowForWork>, over: Partial<CaseHelpProps> = {}) => {
  const root = mountTree(element(ready(data), over));
  await root.settle();
  return root;
};
const screen = (root: Root) => textOf(root.tree);
const links = (root: Root, text: string) => byTag(root.tree, "a").filter((a) => textOf(a).trim() === text);
const nextActions = (root: Root) =>
  byTag(root.tree, "a").filter((a) => ["이 정책 자료 열기", "옛 건에 돌아보기 남기기"].includes(textOf(a).trim()));
const clickLink = async (root: Root, node: HostNode | undefined, extra: Record<string, unknown> = {}) => {
  const prevented = vi.fn();
  if (!node) throw new Error("누를 링크가 있어야 합니다.");
  await root.act(() => (node.props.onClick as (e: unknown) => void)({ preventDefault: prevented, ...extra }));
  return prevented;
};
const hasClass = (node: HostNode, name: string) => String(node.props.className ?? "").split(" ").includes(name);

const THREE = [
  caseView("가", { same: ["업종", "매출 구간", "직원 구간"], blocker: "증명서가 늦었습니다.", solution: "서류를 나눠 부탁했습니다." }),
  caseView("나", { blocker: "답이 오지 않았습니다.", solution: "통화 시간을 미리 잡았습니다." }),
  caseView("다", { result: "rejected", same: ["업종"], blocker: "체납이 나왔습니다.", solution: "풀지 못했습니다. 정리한 뒤 다시 넣기로 했습니다." }),
];
const APPLIED = [
  warning("서류가 늦거나 모자람", 5, "서류 목록을 먼저 보냈습니다."),
  warning("기관 답 · 심사가 늦음", 3, "주마다 창구에 물었습니다."),
  warning("셋째 막힘", 2, ""),
];
const withWarnings = { cases: THREE, warningsByStage: stages({ applied: APPLIED, found: [warning("찾음 막힘", 4, "")] }) };

describe("c1-02 자주 막히는 곳", () => {
  it("c1-02 지금 단계의 것만 많아야 둘 · 돌아보기 기준 · 푼 방법", async () => {
    const root = await show(withWarnings);
    const text = screen(root);
    expect(text).toContain("「신청」 단계에서 자주 막히는 곳");
    expect(text).toContain("이 정책의 돌아보기 12건 기준");
    expect(text).toContain("서류가 늦거나 모자람 · 12건 가운데 5건");
    expect(text).toContain("푼 방법: 서류 목록을 먼저 보냈습니다.");
    expect(text).toContain("기관 답 · 심사가 늦음 · 12건 가운데 3건");
    expect(text).not.toContain("셋째 막힘");
    expect(text).not.toContain("찾음 막힘");
  });
  it("c1-02 단계마다 그 단계 말이 붙는다", async () => {
    const root = await show(withWarnings, { stage: 1 });
    expect(screen(root)).toContain("「찾음」 단계에서 자주 막히는 곳");
    expect(screen(root)).toContain("찾음 막힘");
  });
  it("c1-02 없으면 이 부분이 없다 — 6단계에도 없다", async () => {
    for (const stage of [2, 6] as const) {
      const root = await show(withWarnings, { stage });
      expect(screen(root)).not.toContain("단계에서 자주 막히는 곳");
      expect(screen(root)).not.toContain("돌아보기 12건 기준");
    }
  });
  it("c1-02 app-02 숫자 칸이 없으면 건수를 그리지 않는다", async () => {
    const bare = [{ kind: "docs" as const, label: "서류가 늦거나 모자람", solution: "목록을 먼저 보냈습니다.", caseId: "w" }];
    const root = await show({ cases: THREE, warningsByStage: stages({ applied: bare }) });
    const text = screen(root);
    expect(text).toContain("서류가 늦거나 모자람");
    for (const word of ["건 가운데", "돌아보기 ", "끝난 ", "새 제안", "undefined", "NaN"]) expect(text).not.toContain(word);
  });
});

describe("c1-03 · perm-06 사례", () => {
  it("c1-03 사례 셋 — 결과 · 같은 점 · 막힌 점 · 푼 방법", async () => {
    const root = await show(withWarnings);
    const text = screen(root);
    expect(text).toContain("비슷한 사례 3건");
    expect(text).toContain("같은 점: 업종 · 매출 구간 · 직원 구간");
    expect(text).toContain("막힌 점증명서가 늦었습니다.");
    expect(text).toContain("푼 방법서류를 나눠 부탁했습니다.");
    expect(text).toContain("선정");
    expect(text).toContain("탈락");
    expect(text).toContain("풀지 못했습니다. 정리한 뒤 다시 넣기로 했습니다.");
  });
  it("c1-03 푼 방법이 비면 「풀지 못했습니다.」", async () => {
    const root = await show({ cases: [caseView("빈", { solution: "" })] });
    expect(screen(root)).toContain("푼 방법풀지 못했습니다.");
  });
  it("c1-03 막히는 곳 부분이 없으면 「비슷한 사례 N건」 머리도 없다(조각 C1 그대로)", async () => {
    const root = await show({ cases: THREE });
    expect(screen(root)).not.toContain("비슷한 사례 3건");
    expect(screen(root)).toContain("증명서가 늦었습니다.");
  });
  it("덧붙임 이 정책의 다른 사례", async () => {
    const root = await show({ cases: [THREE[0]], others: [THREE[1], THREE[2]] });
    expect(screen(root)).toContain("비슷한 사례 1건");
    expect(screen(root)).toContain("이 정책의 다른 사례 2건");
  });
  it("덧붙임 비슷한 것이 없고 다른 것만 있으면 뒤의 제목만", async () => {
    const root = await show({ others: [THREE[1], THREE[2], THREE[0]], warningsByStage: stages({ applied: APPLIED }) });
    expect(screen(root)).toContain("이 정책의 다른 사례 3건");
    expect(screen(root)).not.toContain("비슷한 사례 0건");
  });
  it("perm-06 「포기」는 「탈락」과 다른 색 점 · 다른 글자", async () => {
    const root = await show({ cases: [caseView("포", { result: "dropped" }), caseView("탈", { result: "rejected" }), caseView("선")] });
    const chip = (word: string) =>
      find(root.tree, (n) => n.tag === "span" && textOf(n) === word && hasClass(n, "rounded-full")) as HostNode;
    const dot = (word: string) => find(chip(word), (n) => n !== chip(word) && n.tag === "span") as HostNode;
    expect(hasClass(dot("포기"), "bg-wedly-t2")).toBe(true);
    expect(hasClass(dot("탈락"), "bg-wedly-red")).toBe(true);
    expect(hasClass(dot("선정"), "bg-wedly-green")).toBe(true);
  });
});

describe("c1-06 더 보기", () => {
  it("c1-06 「사례 더 보기 · N건」은 정책 탭으로 사례를 편 채 보낸다", async () => {
    const onGo = vi.fn();
    const root = await show({ cases: THREE, more: 3 }, { onGo });
    const more = links(root, "사례 더 보기 · 3건")[0];
    expect(more.props.href).toBe(LINKS.cases);
    const prevented = await clickLink(root, more);
    expect(prevented).toHaveBeenCalledTimes(1);
    expect(onGo).toHaveBeenCalledWith({ slot: "C1", tab: "policy", bucket: BUCKET, open: "cases", href: LINKS.cases });
  });
  it("c1-06 새 탭으로 여는 누름은 브라우저에 맡긴다", async () => {
    const onGo = vi.fn();
    const root = await show({ cases: THREE, more: 3 }, { onGo });
    for (const extra of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) {
      const prevented = await clickLink(root, links(root, "사례 더 보기 · 3건")[0], extra);
      expect(prevented).not.toHaveBeenCalled();
    }
    expect(onGo).not.toHaveBeenCalled();
  });
  it("c1-06 남은 것이 없으면 안 나온다", async () => {
    const root = await show({ cases: THREE });
    expect(screen(root)).not.toContain("사례 더 보기");
  });
});

describe("c1-04 · c1-05 푼 방법 가져오기", () => {
  const data = { cases: [THREE[0]] };
  const take = (root: Root) => buttonsWith(root.tree, "푼 방법 가져오기")[0];

  it("c1-04 적는 칸이 없으면 단추가 없다", async () => {
    const root = await show(data);
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(0);
  });
  it("c1-04 풀지 못한 사례와 빈 푼 방법에는 단추가 없다", async () => {
    const root = await show({ cases: [THREE[2], caseView("빈", { solution: "  " })] }, { fillField: "memo" });
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(0);
  });
  it("c1-04 붙이면 칸 이름대로 알리고 「되돌리기」, 성공했을 때만 taken 기록", async () => {
    const onFill = vi.fn(() => true);
    const root = await show(data, { fillField: "memo", onFill });
    posted = [];
    await root.click(take(root));
    expect(onFill).toHaveBeenCalledWith({ slot: "C1", field: "memo", text: "참고한 방법: 서류를 나눠 부탁했습니다.", undo: false });
    expect(screen(root)).toContain("「메모」 칸에 붙였습니다. 저장하기 전에 고치거나 지울 수 있습니다.");
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(1);
    expect(posted).toEqual([{ action: "taken", bucket: BUCKET, customer: CUSTOMER, stage: "applied", caseId: "가" }]);
  });
  it("c1-04 돌아보기 칸 이름", async () => {
    const root = await show(data, { fillField: "solvedNote", stage: 6 });
    posted = [];
    await root.click(take(root));
    expect(screen(root)).toContain("「어떻게 풀었나요」 칸에 붙였습니다.");
    expect(posted).toEqual([{ action: "taken", bucket: BUCKET, customer: CUSTOMER, caseId: "가" }]);
  });
  it("c1-05 되돌리기 — 붙였던 칸에서 뺀다", async () => {
    const onFill = vi.fn(() => true);
    const root = await show(data, { fillField: "memo", onFill });
    await root.click(take(root));
    posted = [];
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    expect(onFill).toHaveBeenLastCalledWith({ slot: "C1", field: "memo", text: "참고한 방법: 서류를 나눠 부탁했습니다.", undo: true });
    expect(screen(root)).toContain("「메모」 칸에서 뺐습니다.");
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(1);
    expect(posted).toEqual([]);
  });
  it("c1-05 못 붙이면 직접 적으라 하고 기록하지 않는다", async () => {
    const root = await show(data, { fillField: "memo", onFill: () => false });
    posted = [];
    await root.click(take(root));
    expect(screen(root)).toContain("붙이지 못했습니다. 「메모」 칸에 직접 적어 주세요.");
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(1);
    expect(posted).toEqual([]);
  });
  it("c1-05 이미 고친 글이라 못 빼면 직접 지우라 한다", async () => {
    let answer = true;
    const root = await show(data, { fillField: "memo", onFill: () => answer });
    await root.click(take(root));
    answer = false;
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    expect(screen(root)).toContain("글을 빼지 못했습니다. 「메모」 칸에서 직접 지워 주세요.");
  });
  it("c1-04 칸이 다른 것으로 바뀌면 다시 「푼 방법 가져오기」 — 앞 칸에 돌아와도 처음 상태", async () => {
    const onFill = vi.fn(() => true);
    const root = await show(data, { fillField: "memo", onFill });
    await root.click(take(root));
    root.update(element(ready(data), { fillField: "solvedNote", onFill }));
    await root.settle();
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(1);
    expect(screen(root)).not.toContain("붙였습니다");
    expect(onFill).toHaveBeenCalledTimes(1);
    root.update(element(ready(data), { fillField: "memo", onFill }));
    await root.settle();
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
  });
  it.each([
    ["못 붙였다", () => false, 1],
    ["뺐다", () => true, 2],
  ])("c1-05 「%s」는 말도 칸이 바뀌면 사라지고, 같은 칸이면 남는다", async (_name, onFill, presses) => {
    const root = await show(data, { fillField: "memo", onFill });
    for (let i = 0; i < presses; i++) await root.click(buttonsWith(root.tree, /^(푼 방법 가져오기|되돌리기)$/)[0]);
    expect(screen(root)).toContain("「메모」 칸");
    root.update(element(ready(data), { fillField: null, onFill }));
    await root.settle();
    root.update(element(ready(data), { fillField: "memo", onFill }));
    await root.settle();
    expect(screen(root)).toContain("「메모」 칸");
    root.update(element(ready(data), { fillField: "solvedNote", onFill }));
    await root.settle();
    expect(screen(root)).not.toContain("「메모」 칸");
  });
  it("c1-04 칸이 잠깐 닫혔다 같은 칸이 열리면 「되돌리기」가 남는다", async () => {
    const root = await show(data, { fillField: "memo" });
    await root.click(take(root));
    root.update(element(ready(data), { fillField: null }));
    await root.settle();
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
    root.update(element(ready(data), { fillField: "memo" }));
    await root.settle();
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(1);
  });
  it.each([
    ["고객", { customerKey: "b:0000000002" }],
    ["정책", { bucketKey: "bk-2" }],
    ["단계", { stage: 3 as const }],
  ])("c1-04 %s이 바뀌면 누른 표시가 처음으로 돌아간다", async (_name, changed) => {
    const root = await show(data, { fillField: "memo" });
    await root.click(take(root));
    root.update(element(ready(data), { fillField: "memo", ...changed }));
    await root.settle();
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
    expect(screen(root)).not.toContain("붙였습니다");
  });
});

describe("c3 사례가 없을 때와 불러오기", () => {
  it("c3-01 사례 없음", async () => {
    const root = await show({ level: "empty" });
    expect(screen(root)).toContain("아직 이 정책의 사례가 없습니다");
    expect(screen(root)).toContain("끝난 건에 돌아보기를 남기면 여기에 첫 사례가 생깁니다.");
    expect(screen(root)).not.toContain("다른 정책의");
  });
  it("c3-01 다른 정책 사례 — 정책 이름 · 같은 점 · 막힌 점 · 푼 방법, 가져오기 없음", async () => {
    const near = caseView("n", { policyTitle: "고용 장려금", same: ["업종", "직원 구간"] });
    const root = await show({ level: "near", others: [near] }, { fillField: "memo" });
    const text = screen(root);
    expect(text).toContain("아직 이 정책의 사례가 없습니다");
    expect(text).toContain("다른 정책의 비슷한 사례 1건");
    expect(text).toContain("고용 장려금");
    expect(text).toContain("같은 점: 업종 · 직원 구간");
    expect(text).toContain("n 막힌 글");
    expect(text).toContain("n 푼 글");
    expect(buttonsWith(root.tree, "푼 방법 가져오기")).toHaveLength(0);
  });
  it("덧붙임 다른 정책 사례를 말없이 자르지 않는다", async () => {
    const root = await show({ level: "near", others: [caseView("n", { policyTitle: "고용 장려금" })], more: 2 });
    expect(screen(root)).toContain("다른 정책의 비슷한 사례 3건 가운데 1건");
    expect(screen(root)).not.toContain("사례 더 보기");
  });
  it("c3-02 1~2건이면 3건이 모이면 센다고 알린다", async () => {
    const root = await show({ cases: [THREE[0]] });
    expect(screen(root)).toContain("3건이 모이면 자주 막히는 곳을 셉니다");
    expect(screen(root)).toContain("증명서가 늦었습니다.");
  });
  it("c3-02 다른 단계라도 막히는 곳이 있으면 그 말이 없다", async () => {
    const root = await show({ cases: [THREE[0]], warningsByStage: stages({ found: [warning("찾음 막힘", 4, "")] }) });
    expect(screen(root)).not.toContain("3건이 모이면");
  });
  it("c3-02 3건부터는 그 말이 없다", async () => {
    const root = await show({ cases: THREE });
    expect(screen(root)).not.toContain("3건이 모이면");
  });
  it("c3-03 불러오는 중", async () => {
    const root = mountTree(element({ status: "loading" }));
    await root.settle();
    const status = find(root.tree, (n) => n.props.role === "status") as HostNode;
    expect(textOf(status)).toContain("사례를 불러오는 중입니다. 다른 칸은 지금 쓸 수 있습니다.");
    expect(textOf(status)).toContain("자주 막히는 곳");
    expect(textOf(status)).toContain("비슷한 사례");
    expect(byTag(root.tree, "section")[0].props["aria-busy"]).toBe(true);
    expect(nextActions(root)).toHaveLength(0);
  });
  it("c3-04 오류 — 다시 불러오기", async () => {
    reload.mockClear();
    const root = mountTree(element({ status: "error" }));
    await root.settle();
    const alert = find(root.tree, (n) => n.props.role === "alert") as HostNode;
    expect(textOf(alert)).toContain("사례를 불러오지 못했습니다");
    expect(textOf(alert)).toContain("다른 칸은 그대로 쓸 수 있습니다.");
    expect(screen(root)).not.toContain("아직");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
    // 단추는 곧 사라진다. 상태가 바뀌어도 남는 이 구역이 초점을 받는다.
    const section = byTag(root.tree, "section")[0];
    expect(section.props.tabIndex).toBe(-1);
    expect(focused).toEqual([section.props.id]);
    expect(nextActions(root)).toHaveLength(0);
  });
  it("c3-05 권한 없음 — 내 고객사 목록 보기", async () => {
    const onGo = vi.fn();
    const root = mountTree(element({ status: "denied" }, { onGo }));
    await root.settle();
    expect(screen(root)).toContain("이 정책의 사례를 볼 권한이 없습니다");
    expect(screen(root)).toContain("봐야 하면 관리자에게 말해 주세요. 다른 칸은 그대로 쓸 수 있습니다.");
    await clickLink(root, links(root, "내 고객사 목록 보기")[0]);
    expect(onGo).toHaveBeenCalledWith({ slot: "C3", tab: "company", bucket: BUCKET, href: LINKS.companies });
    expect(nextActions(root)).toHaveLength(0);
  });
  it("c3-06 사례 0건 · 돌아보기를 볼 수 있으면 「옛 건에 돌아보기 남기기」 하나", async () => {
    const onGo = vi.fn();
    const root = await show({ level: "empty" }, { onGo });
    expect(nextActions(root).map((a) => textOf(a))).toEqual(["옛 건에 돌아보기 남기기"]);
    await clickLink(root, nextActions(root)[0]);
    expect(onGo).toHaveBeenCalledWith({ slot: "C3", tab: "policy", bucket: BUCKET, filter: "no-review", href: LINKS.noReview });
  });
  it("c3-06 app-01 볼 수 없으면 「이 정책 자료 열기」 하나", async () => {
    const onGo = vi.fn();
    const root = await show({ level: "empty" }, { onGo, links: { ...LINKS, noReview: null } });
    expect(nextActions(root).map((a) => textOf(a))).toEqual(["이 정책 자료 열기"]);
    await clickLink(root, nextActions(root)[0]);
    expect(onGo).toHaveBeenCalledWith({ slot: "C3", tab: "doc", bucket: BUCKET, href: LINKS.doc });
  });
  it("c3-06 app-01 자료를 이 화면 안에서 열면 주소 없는 단추 하나 — 자료 주소가 함께 와도 그렇다", async () => {
    const onGo = vi.fn();
    const root = await show({ level: "empty" }, { onGo, links: { ...LINKS, noReview: null, docHere: true } });
    expect(nextActions(root)).toHaveLength(0);
    const [button, ...more] = buttonsWith(root.tree, "이 정책 자료 열기");
    expect([more.length, button!.props["aria-haspopup"]]).toEqual([0, "dialog"]);
    await root.click(button);
    expect(onGo).toHaveBeenCalledWith({ slot: "C3", tab: "doc", bucket: BUCKET, href: null });
  });
  it("c3-06 자료를 이 화면 안에서 열어도 읽는 중 · 실패 · 권한 없음에는 단추가 없다", async () => {
    for (const status of ["loading", "error", "denied"] as const) {
      const root = mountTree(element({ status }, { links: { ...LINKS, noReview: null, docHere: true } }));
      await root.settle();
      expect([status, buttonsWith(root.tree, "이 정책 자료 열기").length]).toEqual([status, 0]);
    }
  });
  it("c3-06 1~2건이면 누구에게나 「이 정책 자료 열기」 하나, 3건부터는 없다", async () => {
    const few = await show({ cases: [THREE[0], THREE[1]] });
    expect(nextActions(few).map((a) => textOf(a))).toEqual(["이 정책 자료 열기"]);
    const many = await show({ cases: THREE });
    expect(nextActions(many)).toHaveLength(0);
  });
});

describe("쓰임 기록", () => {
  const seen = { action: "seen", bucket: BUCKET, customer: CUSTOMER, stage: "applied" };
  const opened = { ...seen, action: "opened" };

  it("사례를 받으면 seen 한 번, 펼치면 opened 한 번", async () => {
    const root = await show({ cases: THREE });
    expect(posted).toEqual([seen]);
    root.update(element(ready({ cases: THREE }), { open: true }));
    await root.settle();
    root.update(element(ready({ cases: THREE }), { open: false }));
    await root.settle();
    root.update(element(ready({ cases: THREE }), { open: true, stage: 3 }));
    await root.settle();
    expect(posted).toEqual([seen, opened]);
  });
  it("고객이 바뀌면 다시 센다", async () => {
    const root = await show({ cases: THREE });
    root.update(element(ready({ cases: THREE }), { customerKey: "b:0000000002" }));
    await root.settle();
    expect(posted.map((p) => p.customer)).toEqual([CUSTOMER, "b:0000000002"]);
  });
  it("사례가 없어도 지금 단계의 막히는 곳을 보였으면 보낸다", async () => {
    await show({ level: "empty", warningsByStage: stages({ applied: APPLIED }) }, { open: true });
    expect(posted).toEqual([seen, opened]);
  });
  it("막히는 곳이 다른 단계에만 있으면 보내지 않는다", async () => {
    await show({ level: "empty", warningsByStage: stages({ found: APPLIED }) }, { open: true });
    expect(posted).toEqual([]);
  });
  it("사례가 없으면 보내지 않는다", async () => {
    await show({ level: "empty" }, { open: true });
    expect(posted).toEqual([]);
  });
  it("기록이 실패해도 화면에는 아무 일도 없다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("끊김"))));
    const root = await show({ cases: THREE }, { open: true });
    expect(screen(root)).toContain("증명서가 늦었습니다.");
    expect(findAll(root.tree, (n) => n.props.role === "alert")).toHaveLength(0);
  });
});
