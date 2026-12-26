import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BriefCompanyDocs, PolicyBrief } from "../../../serve/policy-deadline/brief-types";
import type { TrackedDoc } from "../../../serve/policy-deadline/docs-status";
import { buttonsWith, byTag, findAll, type HostNode, jsonResponse, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { ctxOf, slotOf, URLS } from "../case.fixture";
import type { CaseCtx } from "../types";
import { CaseDocs } from "./CaseDocs";
import { doc, tracked } from "./docs.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const BODY = { name: "본문" };
/** 지금 초점이 있는 곳. 초점을 가진 단추가 사라지면 본문이 된다. */
const focusAt = (activeElement: object) => vi.stubGlobal("document", { body: BODY, activeElement });

beforeEach(() => focusAt(BODY));
afterEach(() => vi.unstubAllGlobals());

const TITLE = "서류를 챙기고 신청하세요";
const FAILED = "서류 목록을 불러오지 못했습니다. 신청은 아래에 적을 수 있습니다.";

const companyOf = (items: TrackedDoc[]): BriefCompanyDocs => ({
  customerKey: "c1",
  companyName: "한빛테크",
  files: "ok",
  items,
  unknownFiles: 0,
  ready: { due: null, pace: "open", total: 0, done: 0, left: 0 },
});

const ITEMS = [doc("a", "사업자등록증명", "have"), doc("b", "재무제표"), doc("c", "급여 대장"), doc("d", "신청서", "write")];

type Call = { url: string; body: Record<string, unknown> | null };
type Reply = () => Response | Promise<Response>;

const read = (items: TrackedDoc[], docsFrom?: PolicyBrief["docsFrom"]): Reply => () => jsonResponse({ success: true, data: { brief: { docsFrom }, companies: [], company: companyOf(items), plan: null } });
const saved = (items: TrackedDoc[]): Reply => () => jsonResponse({ success: true, data: { bucketKey: "b1", docs: companyOf(items), plan: null } });
const failed = (status: number, message: string): Reply => () => jsonResponse({ success: false, error: { message } }, status);

/** 적은 차례대로 답한다. */
function serve(...replies: Reply[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null });
      const reply = replies[calls.length - 1];
      if (!reply) throw new Error(`답을 정하지 않은 요청입니다: ${url}`);
      return reply();
    }),
  );
  return calls;
}

/** 답을 시험이 원할 때 보낸다. */
function held(reply: Reply) {
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { reply: async () => (await gate, reply()), open };
}

const element = (ctx: CaseCtx = ctxOf(), canWrite = true) => createElement(CaseDocs, { ctx, canWrite });

const rowOf = (tree: HostNode, label: string): HostNode => {
  const found = byTag(tree, "li").find((row) => textOf(row).includes(label));
  if (!found) throw new Error(`「${label}」 줄이 있어야 합니다.`);
  return found;
};
const labelsOf = (tree: HostNode) => byTag(tree, "li").map((row) => textOf(row.kids[0] as HostNode));
const subOf = (tree: HostNode) => textOf(byTag(tree, "p")[0] ?? "");
const press = (root: ReturnType<typeof mountTree>, label: string) => root.click(byTag(rowOf(root.tree, label), "button")[0]);

async function opened(items: TrackedDoc[] = tracked(ITEMS), ...rest: Reply[]) {
  const calls = serve(read(items), ...rest);
  const root = mountTree(element());
  await root.settle();
  return { root, calls };
}

describe("CaseDocs 머리", () => {
  it("제목 아래에 남은 서류 수를 말한다", async () => {
    const { root, calls } = await opened();
    expect(textOf(byTag(root.tree, "h2"))).toBe(TITLE);
    expect(subOf(root.tree)).toBe("서류 3개가 남았습니다. 다 모이면 기관에 신청하고 아래에 남깁니다.");
    expect(calls.map((call) => call.url)).toEqual([`${URLS.deadline.read}?view=brief&bucket=b1&customerKey=c1`]);
  });

  it("다 모였으면 그렇게 말한다", async () => {
    const { root } = await opened(tracked(ITEMS, { b: "ready", c: "ready", d: "ready" }));
    expect(subOf(root.tree)).toBe("서류 4개가 다 모였습니다. 기관에 신청하고 아래에 남깁니다.");
  });

  it("챙길 서류가 없는 공고는 묶음 없이 안내만 한다", async () => {
    const { root } = await opened([]);
    expect(subOf(root.tree)).toBe("따로 챙길 서류가 없습니다. 기관에 신청하고 아래에 남깁니다.");
    expect(byTag(root.tree, "h3")).toEqual([]);
  });

  it("목록을 모르는 공고는 수 없이 기관에 확인할 것을 말한다", async () => {
    const { root } = await opened(tracked([]));
    expect(subOf(root.tree)).toBe("이 공고에서 필요한 서류 이름을 아직 찾지 못했습니다. 기관에 확인한 뒤 신청하고 아래에 남깁니다.");
    expect(labelsOf(root.tree)).toEqual(["필요한 서류를 기관에 확인"]);
  });

  it.each([
    ["announcement", 0],
    ["sibling", 1],
    ["basic", 1],
  ])("목록이 %s 에서 왔을 때 이 공고의 것이 아니면 한 줄로 밝힌다", async (docsFrom, notes) => {
    serve(() => jsonResponse({ success: true, data: { brief: { docsFrom }, companies: [], company: companyOf(tracked(ITEMS)), plan: null } }));
    const root = mountTree(element());
    await root.settle();
    const lines = byTag(root.tree, "p").slice(1).map((line) => textOf(line));
    expect(lines).toHaveLength(notes);
    expect(lines.join()).not.toContain("원문");
  });

  it("두 묶음을 「받음 n/n」 「준비됨 n/n」으로 보인다", async () => {
    const { root } = await opened();
    expect(byTag(root.tree, "h3").map((head) => textOf(head))).toEqual(["고객이 줄 것 받음 1/3", "내가 만들 것 준비됨 0/1"]);
  });
});

describe("CaseDocs 읽기", () => {
  it("읽는 중에는 머리 글과 회색 자리표시만 보인다", async () => {
    const gate = held(read(tracked(ITEMS)));
    serve(gate.reply);
    const root = mountTree(element());
    await root.settle();
    expect(textOf(root.tree)).toBe(TITLE);
    expect(findAll(root.tree, (node) => String(node.props.className ?? "").includes("animate-pulse")).length).toBeGreaterThan(0);
    expect(byTag(root.tree, "button")).toEqual([]);
    gate.open();
    await root.settle();
    expect(byTag(root.tree, "li")).toHaveLength(4);
  });

  it("못 읽으면 까닭과 「다시 불러오기」를 보이고, 누르면 다시 읽으며 초점을 지킨다", async () => {
    const calls = serve(failed(500, "서버 오류"), read(tracked(ITEMS)));
    const root = mountTree(element());
    await root.settle();
    expect(textOf(findAll(root.tree, (node) => node.props.role === "alert"))).toBe(FAILED);
    expect(byTag(root.tree, "li")).toEqual([]);
    const box = findAll(root.tree, (node) => node.props.tabIndex === -1)[0];
    const focus = vi.fn();
    (propOf(box, "ref") as { current: unknown }).current = { focus };
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    await root.settle();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect(byTag(root.tree, "li")).toHaveLength(4);
  });

  it("답에 업체 자료가 없으면 빈 목록이 아니라 못 읽은 것이다", async () => {
    serve(() => jsonResponse({ success: true, data: { brief: {}, companies: [], company: null, plan: null } }));
    const root = mountTree(element());
    await root.settle();
    expect(textOf(root.tree)).toContain(FAILED);
    expect(textOf(root.tree)).not.toContain("따로 챙길 서류가 없습니다");
  });

  it("정책자금 · 보증 상품은 읽지 않고, 다시 불러오라는 말 대신 기관에 확인할 것을 말한다", async () => {
    const calls = serve();
    const root = mountTree(element(ctxOf({ slot: slotOf({ bucketKey: "canon:kodit-startup" }) })));
    await root.settle();
    expect(textOf(root.tree)).toBe(`${TITLE}이 상품은 정리된 서류 목록이 아직 없습니다. 필요한 서류를 기관에 확인해 주세요.`);
    expect(byTag(root.tree, "button")).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("서류 목록 통로가 없는 앱에서는 아무것도 그리지 않고 읽지도 않는다", async () => {
    const calls = serve();
    const root = mountTree(element(ctxOf({ urls: { ...URLS, deadline: { read: "/api/deadline", progress: "/api/deadline/progress" } } })));
    await root.settle();
    expect(root.tree.kids).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("CaseDocs 표시", () => {
  it("누르면 그 줄만 바로 저장하고 「받음」과 「되돌리기」로 바뀐다", async () => {
    const { root, calls } = await opened(tracked(ITEMS), saved(tracked(ITEMS, { b: "ready" })));
    await press(root, "재무제표");
    expect(calls[1]).toEqual({ url: URLS.deadline.guide, body: { customerKey: "c1", bucketKey: "b1", docKeys: ["b"], mark: "ready" } });
    expect(textOf(rowOf(root.tree, "재무제표"))).toBe("재무제표받음되돌리기");
    expect(subOf(root.tree)).toBe("서류 2개가 남았습니다. 다 모이면 기관에 신청하고 아래에 남깁니다.");
  });

  it("「되돌리기」는 표시를 지우고 다시 「아직」이 된다", async () => {
    const { root, calls } = await opened(tracked(ITEMS, { b: "ready" }), saved(tracked(ITEMS)));
    await press(root, "재무제표");
    expect(calls[1]?.body).toMatchObject({ docKeys: ["b"], mark: null });
    expect(textOf(rowOf(root.tree, "재무제표"))).toBe("재무제표아직받음으로 표시");
  });

  it("못 받은 것이 위에 있고 누르는 동안 · 누른 뒤에도 차례가 그대로다", async () => {
    const gate = held(saved(tracked(ITEMS, { b: "ready" })));
    const { root } = await opened(tracked(ITEMS), gate.reply);
    const before = ["재무제표", "급여 대장", "사업자등록증명", "신청서"];
    expect(labelsOf(root.tree)).toEqual(before);
    await press(root, "재무제표");
    expect(labelsOf(root.tree)).toEqual(before);
    expect(propOf(byTag(rowOf(root.tree, "재무제표"), "button")[0], "aria-disabled")).toBe(true);
    expect(propOf(byTag(rowOf(root.tree, "급여 대장"), "button")[0], "aria-disabled")).toBeUndefined();
    gate.open();
    await root.settle();
    expect(labelsOf(root.tree)).toEqual(before);
    expect(propOf(byTag(rowOf(root.tree, "재무제표"), "button")[0], "aria-disabled")).toBeUndefined();
  });

  it("저장 답에 새 서류가 있으면 그 묶음 끝에 붙인다", async () => {
    const more = [doc("n", "새로 생긴 서류"), ...ITEMS];
    const { root } = await opened(tracked(ITEMS), saved(tracked(more, { b: "ready" })));
    await press(root, "재무제표");
    expect(labelsOf(root.tree)).toEqual(["재무제표", "급여 대장", "사업자등록증명", "새로 생긴 서류", "신청서"]);
  });

  it("다른 건으로 바뀌면 차례를 다시 정한다", async () => {
    const other = tracked(ITEMS, { b: "ready" });
    const calls = serve(read(tracked(ITEMS)), saved(tracked(ITEMS, { b: "ready" })), read(other));
    const root = mountTree(element());
    await root.settle();
    await press(root, "재무제표");
    root.update(element(ctxOf({ slot: slotOf({ customerKey: "c2", id: "c2:b1" }) })));
    await root.settle();
    expect(calls[2]?.url).toBe(`${URLS.deadline.read}?view=brief&bucket=b1&customerKey=c2`);
    expect(labelsOf(root.tree)).toEqual(["급여 대장", "사업자등록증명", "재무제표", "신청서"]);
  });

  it("저장에 실패하면 그 줄 아래에 까닭과 「다시 저장」을 보이고, 누르면 다시 보낸다", async () => {
    const { root, calls } = await opened(tracked(ITEMS), failed(500, "잠시 뒤 다시 시도하세요."), saved(tracked(ITEMS, { b: "ready" })));
    await press(root, "재무제표");
    const row = rowOf(root.tree, "재무제표");
    expect(textOf(findAll(row, (node) => node.props.role === "alert"))).toBe("잠시 뒤 다시 시도하세요.");
    expect(textOf(row)).toContain("아직");
    await root.click(buttonsWith(row, "다시 저장")[0]);
    expect(calls[2]?.body).toMatchObject({ docKeys: ["b"], mark: "ready" });
    expect(textOf(rowOf(root.tree, "재무제표"))).toBe("재무제표받음되돌리기");
  });

  it("먼저 바뀐 목록(409)은 스스로 다시 읽고 알린다", async () => {
    const { root, calls } = await opened(tracked(ITEMS), failed(409, "바뀜"), read(tracked(ITEMS, { c: "ready" })));
    await press(root, "재무제표");
    expect(calls).toHaveLength(3);
    expect(textOf(rowOf(root.tree, "급여 대장"))).toBe("급여 대장받음되돌리기");
    expect(textOf(findAll(root.tree, (node) => node.props.role === "alert"))).toBe("서류 목록이 바뀌어 새로 불러왔습니다. 확인한 뒤 다시 누르세요.");
  });

  it("다시 읽은 목록이 이 공고의 것이면 「보통 내는 서류」 안내를 거둔다", async () => {
    serve(read(tracked(ITEMS), "basic"), failed(409, "바뀜"), read(tracked(ITEMS), "announcement"), saved(tracked(ITEMS, { b: "ready" })));
    const root = mountTree(element());
    await root.settle();
    const told = () => textOf(root.tree).includes("보통 내는 서류를 적었습니다");
    expect(told()).toBe(true);
    await press(root, "재무제표");
    expect(told()).toBe(false);
    // 저장 응답에는 목록이 온 곳이 없다.
    await press(root, "재무제표");
    expect([told(), textOf(rowOf(root.tree, "재무제표"))]).toEqual([false, "재무제표받음되돌리기"]);
  });

  it.each([
    ["없으면 묶음이", ["a", "c", "d"], 1],
    ["그대로면 묶음은 받지 않고 단추가", ["a", "b", "c", "d"], 0],
  ])("다시 읽은 목록에 누른 서류가 %s 초점을 지킨다", async (_name, keys, times) => {
    const { root } = await opened(tracked(ITEMS), failed(409, "바뀜"), read(tracked(ITEMS.filter((item) => keys.includes(item.docKey)))));
    const focus = vi.fn();
    (propOf(byTag(root.tree, "div")[0], "ref") as { current: unknown }).current = { focus };
    await press(root, "재무제표");
    expect(focus).toHaveBeenCalledTimes(times);
    await press(root, "급여 대장").catch(() => {});
    expect(focus).toHaveBeenCalledTimes(times);
  });

  it("다시 읽는 사이 다른 칸으로 옮겨 갔으면 초점을 빼앗지 않고, 나중에 되가져오지도 않는다", async () => {
    const { root } = await opened(tracked(ITEMS), failed(409, "바뀜"), read(tracked(ITEMS.filter((item) => item.docKey !== "b"))));
    const focus = vi.fn();
    (propOf(byTag(root.tree, "div")[0], "ref") as { current: unknown }).current = { focus };
    focusAt({ name: "접수 번호" });
    await press(root, "재무제표");
    expect(textOf(root.tree)).not.toContain("재무제표");
    focusAt(BODY);
    root.update(element());
    expect(focus).not.toHaveBeenCalled();
  });

  it("다시 읽은 목록에서 자료를 찾아 표시 단추가 없어졌으면 묶음이 초점을 받는다", async () => {
    const found = ITEMS.map((item) => (item.docKey === "b" ? doc("b", "재무제표", "have") : item));
    const { root } = await opened(tracked(ITEMS), failed(409, "바뀜"), read(tracked(found)));
    const focus = vi.fn();
    (propOf(byTag(root.tree, "div")[0], "ref") as { current: unknown }).current = { focus };
    await press(root, "재무제표");
    expect(byTag(rowOf(root.tree, "재무제표"), "button")).toEqual([]);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("가진 자료의 표시를 되돌려 단추가 없어진 때는 줄이 초점을 받아 묶음이 빼앗지 않는다", async () => {
    const { root } = await opened(tracked(ITEMS, { a: "ready" }), saved(tracked(ITEMS)));
    const [box, row] = [vi.fn(), vi.fn()];
    (propOf(byTag(root.tree, "div")[0], "ref") as { current: unknown }).current = { focus: box };
    (propOf(rowOf(root.tree, "사업자등록증명"), "ref") as { current: unknown }).current = { focus: row };
    await press(root, "사업자등록증명");
    expect(byTag(rowOf(root.tree, "사업자등록증명"), "button")).toEqual([]);
    expect([row.mock.calls.length, box.mock.calls.length]).toEqual([1, 0]);
  });

  it("권한이 없으면 읽기 전용이다", async () => {
    serve(read(tracked(ITEMS)));
    const root = mountTree(element(ctxOf(), false));
    await root.settle();
    expect(byTag(root.tree, "li")).toHaveLength(4);
    expect(byTag(root.tree, "button")).toEqual([]);
  });

  it("서류가 남아 있거나 못 읽어도 맨 아래 단추를 건드리지 않아 신청은 적을 수 있다", async () => {
    const onMain = vi.fn();
    serve(read(tracked(ITEMS)), failed(500, "서버 오류"));
    for (let turn = 0; turn < 2; turn++) {
      const root = mountTree(element(ctxOf({ slot: slotOf({}, { onMain }) })));
      await root.settle();
    }
    expect(onMain).not.toHaveBeenCalled();
  });
});
