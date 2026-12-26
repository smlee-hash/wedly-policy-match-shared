// 서랍 — 닫는 세 길(닫기 · 바깥 누름 · Esc), 이름 연결, 초점 되돌림. DOM 이 없어 document 를 흉내 낸다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

import { buttonsWith, byTag, find, findAll, mountTree, propOf, type Root, textOf } from "../policy-deadline/test-kit";
import { WorkDrawer } from "./WorkDrawer";

let keys: ((event: unknown) => void)[];
let opener: { isConnected: boolean; focus: ReturnType<typeof vi.fn> };

beforeEach(() => {
  keys = [];
  opener = { isConnected: true, focus: vi.fn() };
  vi.stubGlobal("document", {
    activeElement: opener,
    addEventListener: (_type: string, handler: (event: unknown) => void) => keys.push(handler),
    removeEventListener: (_type: string, handler: (event: unknown) => void) => {
      keys = keys.filter((item) => item !== handler);
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/** 밀려 나가는 움직임이 끝날 때까지. */
const slideOut = () => new Promise((resolve) => setTimeout(resolve, 260));

function open(wide?: boolean, locked?: boolean) {
  const onClose = vi.fn();
  const root = mountTree(
    <WorkDrawer title="가나다식품 · 정책 b1" wide={wide} locked={locked} onClose={onClose}>
      안의 내용
    </WorkDrawer>,
  );
  return { root, onClose };
}
const panel = (root: Root) => find(root.tree, (node) => propOf(node, "role") === "dialog")!;

describe("WorkDrawer", () => {
  it("모달 창이고 제목이 창 이름으로 이어지며 닫기 글이 보인다", () => {
    const { root } = open();
    const heading = byTag(root.tree, "h2")[0]!;
    expect(propOf(panel(root), "aria-modal")).toBe("true");
    expect(propOf(panel(root), "aria-labelledby")).toBe(propOf(heading, "id"));
    expect(textOf(heading)).toBe("가나다식품 · 정책 b1");
    expect(buttonsWith(root.tree, "닫기")).toHaveLength(1);
    expect(textOf(panel(root))).toContain("안의 내용");
  });

  it("폭은 600, 한 건을 열면 900", () => {
    expect(propOf(panel(open().root), "className")).toContain("sm:max-w-[600px]");
    expect(propOf(panel(open(true).root), "className")).toContain("sm:max-w-[900px]");
  });

  it("휴대폰에서는 제목 줄 좌우 여백이 본문과 같은 16px 이다", () => {
    const { root } = open();
    const band = findAll(panel(root), (node) => String(propOf(node, "className")).includes("border-b"))[0]!;
    expect(byTag(band, "h2")).toHaveLength(1);
    expect(String(propOf(band, "className")).split(" ")).toEqual(expect.arrayContaining(["px-6", "max-[861px]:px-4"]));
  });

  it("Esc 로 닫힌다", async () => {
    const { onClose } = open();
    for (const key of keys) key({ key: "Escape" });
    await slideOut();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("바깥을 누르면 닫힌다", async () => {
    const { root, onClose } = open();
    const scrim = findAll(root.tree, (node) => propOf(node, "aria-hidden") === "true" && node.tag === "div")[0];
    await root.click(scrim);
    await slideOut();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("붙들린 동안에는 닫기 · 바깥 누름 · Esc 가 모두 듣지 않는다", async () => {
    const { root, onClose } = open(false, true);
    expect(propOf(buttonsWith(root.tree, "닫기")[0], "disabled")).toBe(true);
    await root.click(find(root.tree, (node) => propOf(node, "aria-hidden") === "true" && node.tag === "div"));
    for (const key of keys) key({ key: "Escape" });
    await slideOut();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("사라지면 열기 전 자리로 초점을 돌려준다", () => {
    const { root } = open();
    expect(opener.focus).not.toHaveBeenCalled();
    root.unmount();
    expect(opener.focus).toHaveBeenCalledTimes(1);
  });
});
