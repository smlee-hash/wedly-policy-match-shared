// 「정책 자료」 서랍 — 불러오는 중 · 못 읽음 · 안내 글 · 종류 묶음과 더 보기 · 카드 본문 · 닫힌 뒤 온 답.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

import type { BodyPiece } from "../../serve/policy-library/body";
import type { PolicyLibraryCard, PolicyLibraryView } from "../../serve/policy-library/read";
import { buttonsWith, byTag, find, findAll, type HostNode, mountTree, propOf, type Root, textOf } from "../policy-deadline/test-kit";
import { LibraryDrawer } from "./LibraryDrawer";

beforeEach(() => {
  vi.stubGlobal("document", { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const FAILED = "정책 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.";
const NONE = "보여 드릴 자료가 아직 없습니다. 확인이 끝난 자료가 생기면 여기에 나옵니다.";
const SAME_DOMAIN = "이 정책만 다룬 자료는 아직 없습니다. 같은 분야 자료를 보여 드립니다.";

const card = (id: string, over: Partial<PolicyLibraryCard> = {}): PolicyLibraryCard => ({
  id,
  kindLabel: "지원 자격",
  title: `${id} 제목`,
  sectionTitle: "",
  onlyFor: "",
  body: [{ type: "text", text: `${id} 본문` }],
  source: { name: "", ref: "", quote: "", url: "" },
  ...over,
});

const cardsOf = (count: number, kindLabel = "제출 서류", prefix = "f") =>
  Array.from({ length: count }, (_, i) => card(`${prefix}${i + 1}`, { kindLabel }));

const viewOf = (cards: PolicyLibraryCard[], over: Partial<PolicyLibraryView> = {}): PolicyLibraryView => ({
  title: "가상 설비 지원",
  scope: "policy",
  domainName: "바우처",
  total: cards.length,
  cards,
  ...over,
});

/** 시험이 때를 정해 답하는 읽기. */
function held() {
  let resolve!: (view: PolicyLibraryView) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<PolicyLibraryView>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function open(view: PolicyLibraryView) {
  const read = vi.fn(async () => view);
  const onClose = vi.fn();
  const root = mountTree(<LibraryDrawer read={read} onClose={onClose} />);
  await root.settle();
  return { root, read, onClose };
}

const said = (root: Root) => textOf(root.tree);
const content = (root: Root) => find(root.tree, (node) => propOf(node, "tabIndex") === -1)!;
const blocks = (root: Root) => content(root).kids as HostNode[];
const notice = (root: Root) => (blocks(root)[0]!.kids as HostNode[]).map((line) => textOf(line));
const toggles = (root: Root) => findAll(root.tree, (node) => node.tag === "button" && propOf(node, "aria-expanded") !== undefined);
const opened = (root: Root) => toggles(root).map((node) => propOf(node, "aria-expanded"));
const alertOf = (root: Root) => find(root.tree, (node) => propOf(node, "role") === "alert");
const heads = (root: Root) => byTag(root.tree, "h3").map((head) => textOf(head));
const classOf = (node: HostNode | undefined) => String(propOf(node, "className"));
const refOf = (node: HostNode | undefined) => propOf(node, "ref") as { current: unknown };

describe("LibraryDrawer — 읽기", () => {
  it("제목은 「정책 자료」이고 기본 폭 서랍이며, 닫기를 누르면 닫는다", async () => {
    const { root, onClose } = await open(viewOf([card("a")]));
    const dialog = find(root.tree, (node) => propOf(node, "role") === "dialog")!;

    expect(textOf(byTag(dialog, "h2")[0]!)).toBe("정책 자료");
    expect(classOf(dialog)).toContain("sm:max-w-[600px]");
    await root.click(buttonsWith(root.tree, "닫기")[0]);
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("읽는 동안은 불러오는 중이라고만 한다 — 자료가 없다고 하지 않는다", () => {
    const root = mountTree(<LibraryDrawer read={() => held().promise} onClose={() => {}} />);
    const status = find(root.tree, (node) => propOf(node, "role") === "status")!;

    expect(textOf(status)).toBe("불러오는 중입니다.");
    expect(classOf(status)).toContain("text-wedly-t2");
    expect(said(root)).not.toContain(NONE);
    expect(alertOf(root)).toBeUndefined();
  });

  it("읽지 못하면 오류의 글과 「다시 불러오기」를 보이고 빈 자료로 보이지 않는다", async () => {
    const read = vi.fn(async (): Promise<PolicyLibraryView> => {
      throw new Error("담당하시는 고객사에 걸린 정책이 아니어서 자료를 열 수 없습니다.");
    });
    const root = mountTree(<LibraryDrawer read={read} onClose={() => {}} />);
    await root.settle();

    expect(textOf(alertOf(root)!)).toBe("담당하시는 고객사에 걸린 정책이 아니어서 자료를 열 수 없습니다.다시 불러오기");
    expect(said(root)).not.toContain(NONE);
    expect(said(root)).not.toContain("불러오는 중");
    expect(said(root)).not.toContain("확인이 끝난 자료");
  });

  it.each([[new Error("")], [{}], [null]])("오류에 글이 없으면(%s) 정해 둔 말을 쓴다", async (error) => {
    const root = mountTree(<LibraryDrawer read={() => Promise.reject(error)} onClose={() => {}} />);
    await root.settle();

    expect(textOf(alertOf(root)!)).toContain(FAILED);
  });

  it("「다시 불러오기」를 누르면 다시 읽고, 불러오는 중으로 바뀌며 내용 칸에 초점을 준다", async () => {
    const second = held();
    const read = vi.fn<(signal: AbortSignal) => Promise<PolicyLibraryView>>();
    read.mockRejectedValueOnce(new Error("")).mockReturnValueOnce(second.promise);
    const root = mountTree(<LibraryDrawer read={read} onClose={() => {}} />);
    await root.settle();
    const focus = vi.fn();
    refOf(content(root)).current = { focus };

    await root.clickFirstFrame(buttonsWith(root.tree, "다시 불러오기")[0]);

    expect(read).toHaveBeenCalledTimes(2);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(said(root)).toContain("불러오는 중입니다.");
    expect(alertOf(root)).toBeUndefined();
    second.resolve(viewOf([card("a")]));
    await root.settle();
    expect(said(root)).toContain("a 본문");
  });

  it("다시 그려 새 함수를 받아도 다시 읽지 않고, 「다시 불러오기」는 가장 새 함수를 부른다", async () => {
    const first = vi.fn(() => Promise.reject(new Error("")));
    const next = vi.fn(async () => viewOf([card("a")]));
    const root = mountTree(<LibraryDrawer read={first} onClose={() => {}} />);
    await root.settle();

    root.update(<LibraryDrawer read={next} onClose={() => {}} />);
    await root.settle();
    expect(first).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();

    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each(["answer", "failure"])("닫히면 읽기를 끊고, 뒤늦게 온 것(%s)은 버린다", async (kind) => {
    const late = held();
    let signal!: AbortSignal;
    const root = mountTree(
      <LibraryDrawer
        read={(given) => {
          signal = given;
          return late.promise;
        }}
        onClose={() => {}}
      />,
    );
    expect(signal.aborted).toBe(false);

    root.unmount();
    expect(signal.aborted).toBe(true);
    if (kind === "answer") late.resolve(viewOf([card("a")]));
    else late.reject(new Error("늦은 실패"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.isDirty).toBe(false);
  });
});

describe("LibraryDrawer — 안내 상자", () => {
  it("이 정책의 자료면 정책 이름과 장수를 보이고, 맨 첫 카드만 펼친다", async () => {
    const { root } = await open(viewOf([card("a"), card("b"), card("c", { kindLabel: "지원 금액" })]));

    expect(notice(root)).toEqual(["가상 설비 지원", "확인이 끝난 자료 3장입니다."]);
    expect(classOf(blocks(root)[0]!.kids[0] as HostNode)).toContain("text-wedly-section");
    expect(opened(root)).toEqual([true, false, false]);
    expect(said(root)).toContain("a 본문");
    expect(said(root)).not.toContain("b 본문");
    expect(toggles(root).map((node) => textOf(node))).toEqual(["a 제목접기", "b 제목펼치기", "c 제목펼치기"]);
    expect(classOf(toggles(root)[0]!.kids[0] as HostNode)).toBe("min-w-0 break-keep break-words");

    await root.click(toggles(root)[2]);
    expect(opened(root)).toEqual([true, false, true]);
    await root.click(toggles(root)[0]);
    expect(opened(root)).toEqual([false, false, true]);
  });

  it("분야 자료면 두 줄로 알리고 모두 접는다", async () => {
    const { root } = await open(viewOf([card("a"), card("b")], { scope: "domain" }));

    expect(notice(root)).toEqual(["가상 설비 지원", SAME_DOMAIN, "바우처 분야에서 확인이 끝난 자료 2장입니다."]);
    expect(opened(root)).toEqual([false, false]);
    expect(said(root)).not.toContain("a 본문");
  });

  it("분야 이름을 모르면 분야를 적지 않는다", async () => {
    const { root } = await open(viewOf([card("a")], { scope: "domain", domainName: "" }));

    expect(notice(root)).toEqual(["가상 설비 지원", SAME_DOMAIN, "확인이 끝난 자료 1장입니다."]);
  });

  it.each(["policy", "domain"] as const)("자료가 0장이면(%s) 없다는 한 줄만 보인다", async (scope) => {
    const { root } = await open(viewOf([], { scope }));

    expect(notice(root)).toEqual(["가상 설비 지원", NONE]);
    expect(blocks(root)).toHaveLength(1);
    expect(alertOf(root)).toBeUndefined();
  });

  it("다 보내지 못한 만큼은 모두 몇 장인지 알린다", async () => {
    const { root } = await open(viewOf(cardsOf(100), { total: 130 }));
    expect(notice(root)).toEqual(["가상 설비 지원", "모두 130장 가운데 100장을 보여 드립니다."]);

    const domain = await open(viewOf(cardsOf(100), { total: 130, scope: "domain" }));
    expect(notice(domain.root)).toEqual(["가상 설비 지원", SAME_DOMAIN, "모두 130장 가운데 100장을 보여 드립니다."]);
  });

  it("정책 이름이 빈 글자면 이름 줄을 그리지 않는다", async () => {
    const { root } = await open(viewOf([card("a")], { title: "" }));

    expect(notice(root)).toEqual(["확인이 끝난 자료 1장입니다."]);
  });
});

describe("LibraryDrawer — 종류 묶음", () => {
  it("이어진 종류끼리 묶고, 머리에 이름과 장수를 둔다", async () => {
    const { root } = await open(
      viewOf([card("a"), card("b"), card("c", { kindLabel: "지원 금액" }), card("d", { kindLabel: "자주 하는 실수" })]),
    );

    expect(heads(root)).toEqual(["지원 자격2장", "지원 금액1장", "자주 하는 실수1장"]);
    const head = byTag(root.tree, "h3")[0]!;
    expect(classOf(head)).toContain("text-wedly-sub");
    expect(classOf(head.kids[0] as HostNode)).toContain("text-wedly-sub");
    expect(blocks(root)).toHaveLength(4);
    for (const block of blocks(root)) expect(classOf(block)).toContain("shrink-0");
    expect(classOf(blocks(root)[1])).toContain("max-[861px]:[&_button[aria-expanded]]:min-h-11");
    expect(classOf(blocks(root)[1])).toContain("[&_button[aria-expanded]]:gap-3");
  });

  it("5장까지는 더 보기가 없다", async () => {
    const { root } = await open(viewOf(cardsOf(5)));

    expect(toggles(root)).toHaveLength(5);
    expect(buttonsWith(root.tree, /더 보기/)).toHaveLength(0);
  });

  it("묶음마다 처음 5장만 보이고, 「더 보기」를 누르면 그 묶음만 다 보이며 여섯 번째 줄에 초점을 준다", async () => {
    const { root } = await open(viewOf([...cardsOf(8), ...cardsOf(7, "자주 하는 실수", "t")]));
    expect(toggles(root)).toHaveLength(10);
    expect(heads(root)).toEqual(["제출 서류8장", "자주 하는 실수7장"]);
    expect(buttonsWith(root.tree, /더 보기/).map((node) => textOf(node))).toEqual(["제출 서류 3장 더 보기", "자주 하는 실수 2장 더 보기"]);
    expect(classOf(buttonsWith(root.tree, /더 보기/)[0])).toContain("max-[861px]:min-h-10");

    const lines = Array.from({ length: 8 }, () => ({ focus: vi.fn() }));
    const querySelectorAll = vi.fn(() => lines);
    refOf(blocks(root)[1]).current = { querySelectorAll };
    await root.click(buttonsWith(root.tree, "제출 서류 3장 더 보기")[0]);

    expect(toggles(root)).toHaveLength(13);
    expect(buttonsWith(root.tree, /더 보기/).map((node) => textOf(node))).toEqual(["자주 하는 실수 2장 더 보기"]);
    expect(querySelectorAll).toHaveBeenCalledWith("button[aria-expanded]");
    expect(lines.map((line) => line.focus.mock.calls.length)).toEqual([0, 0, 0, 0, 0, 1, 0, 0]);
    // 펼쳐 둔 첫 카드는 그대로다.
    expect(opened(root)[0]).toBe(true);
  });
});

describe("LibraryDrawer — 카드 본문", () => {
  const draw = async (over: Partial<PolicyLibraryCard>) => (await open(viewOf([card("a", over)]))).root;
  const textNode = (root: Root, tag: string, text: string) => byTag(root.tree, tag).find((node) => textOf(node) === text);

  it("조각 여섯 가지를 차례대로 그린다", async () => {
    const body: BodyPiece[] = [
      { type: "heading", text: "먼저 볼 것" },
      { type: "text", text: "첫 줄\n둘째 줄" },
      { type: "list", ordered: true, items: ["하나", "둘"] },
      { type: "list", ordered: false, items: ["점 하나"] },
      { type: "table", head: ["구분", "금액"], rows: [["가", "1만 원"], ["나", "2만 원"]] },
      { type: "note", text: "참고하세요" },
      { type: "gap", text: "눌러 보는 도구는 이 화면에 나오지 않습니다." },
    ];
    const root = await draw({ body });

    const head = byTag(root.tree, "h4")[0]!;
    expect(textOf(head)).toBe("먼저 볼 것");
    expect(classOf(head)).toContain("text-wedly-sub");
    expect(classOf(head.kids[0] as HostNode)).toBe("block text-wedly-sub");

    expect(classOf(textNode(root, "p", "첫 줄\n둘째 줄"))).toContain("whitespace-pre-line");
    expect(classOf(textNode(root, "p", "참고하세요"))).toContain("whitespace-pre-line");
    expect(classOf(textNode(root, "p", "눌러 보는 도구는 이 화면에 나오지 않습니다."))).toContain("text-wedly-t2");

    expect(byTag(root.tree, "ol").map((list) => byTag(list, "li").map((item) => textOf(item)))).toEqual([["하나", "둘"]]);
    expect(byTag(root.tree, "ul").map((list) => byTag(list, "li").map((item) => textOf(item)))).toEqual([["점 하나"]]);
    expect(classOf(byTag(root.tree, "ol")[0])).toContain("list-decimal");
    expect(classOf(byTag(root.tree, "ul")[0])).toContain("list-disc");

    const region = find(root.tree, (node) => propOf(node, "aria-label") === "표")!;
    expect([propOf(region, "role"), propOf(region, "tabIndex")]).toEqual(["region", 0]);
    expect(classOf(region)).toContain("overflow-x-auto");
    expect(byTag(region, "th").map((cell) => [textOf(cell), propOf(cell, "scope")])).toEqual([["구분", "col"], ["금액", "col"]]);
    expect(byTag(region, "td").map((cell) => textOf(cell))).toEqual(["가", "1만 원", "나", "2만 원"]);
    expect(classOf(byTag(region, "thead")[0])).toContain("text-wedly-tablehead");

    expect(said(root)).toContain("먼저 볼 것첫 줄\n둘째 줄하나둘점 하나구분금액가1만 원나2만 원참고하세요눌러 보는 도구는");
  });

  it("머리가 빈 표는 머리를 그리지 않는다", async () => {
    const root = await draw({ body: [{ type: "table", head: ["", ""], rows: [["가", "나"]] }] });

    expect(byTag(root.tree, "thead")).toHaveLength(0);
    expect(byTag(root.tree, "th")).toHaveLength(0);
    expect(byTag(root.tree, "td").map((cell) => textOf(cell))).toEqual(["가", "나"]);
  });

  it("「이런 회사만」은 본문 맨 위에 두고, 없으면 그리지 않는다", async () => {
    const root = await draw({ onlyFor: "직원이 5명 이상인 회사" });
    expect(said(root)).toContain("이런 회사만직원이 5명 이상인 회사a 본문");

    expect(said(await draw({}))).not.toContain("이런 회사만");
  });

  it("출처는 이름·위치·원문 열기·인용을 보이고, 원문은 새 창으로 연다", async () => {
    const root = await draw({ source: { name: "공고 원문", ref: "3쪽", quote: "지원 대상은 중소기업", url: "https://example.com/notice" } });
    const link = byTag(root.tree, "a")[0]!;

    expect([propOf(link, "href"), propOf(link, "target"), propOf(link, "rel")]).toEqual([
      "https://example.com/notice",
      "_blank",
      "noopener noreferrer",
    ]);
    expect(classOf(link)).toContain("text-wedly-accent-ink underline");
    expect(textOf(find(link, (node) => propOf(node, "className") === "sr-only")!)).toBe("(새 창)");
    expect(said(root)).toContain("출처공고 원문 · 3쪽 · 원문 열기(새 창)“지원 대상은 중소기업”");
  });

  it("주소가 없으면 링크를 만들지 않는다", async () => {
    const root = await draw({ source: { name: "업무 매뉴얼", ref: "", quote: "", url: "" } });

    expect(byTag(root.tree, "a")).toHaveLength(0);
    expect(said(root)).toContain("출처업무 매뉴얼");
    expect(said(root)).not.toContain("원문 열기");
    expect(said(root)).not.toContain(" · ");
    expect(said(root)).not.toContain("“");
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "/api/files/1", " https://example.com/a"])("웹 주소가 아니면 링크를 만들지 않는다: %s", async (url) => {
    const root = await draw({ source: { name: "업무 매뉴얼", ref: "", quote: "", url } });

    expect(byTag(root.tree, "a")).toHaveLength(0);
    expect(said(root)).toContain("출처업무 매뉴얼");
    expect(said(root)).not.toContain("원문 열기");
  });

  it("이름과 위치 없이 주소만 있으면 가운뎃점 없이 링크만 둔다", async () => {
    const root = await draw({ source: { name: "", ref: "", quote: "", url: "https://example.com/a" } });

    expect(said(root)).toContain("출처원문 열기(새 창)");
  });

  it("출처가 다 비면 칸을 그리지 않는다", async () => {
    expect(said(await draw({}))).not.toContain("출처");
  });
});
