// 옆 창의 초점 옮기기(manageFocus) — 켠 곳만 닫기 단추로 옮겼다가 돌려주고, 안 켠 곳은 예전 그대로다.
// 이 보관함 시험에는 DOM 이 없어 document 와 닫기 단추를 흉내 낸다. 진짜 화면 나무 시험은 앱(하이브)에 있다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./policy-deadline/test-kit")).hooks,
}));

import { byTag, mountTree, propOf, type Root } from "./policy-deadline/test-kit";
import { SidePanel } from "./SidePanel";

interface FakeElement {
  isConnected: boolean;
  focus: ReturnType<typeof vi.fn>;
}
const fake = (): FakeElement => ({ isConnected: true, focus: vi.fn() });
let row: FakeElement;

beforeEach(() => {
  row = fake();
  vi.stubGlobal("document", { activeElement: row, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const panel = (manageFocus?: boolean, onClose: () => void = () => {}) => (
  <SidePanel open title="업체 01" onClose={onClose} manageFocus={manageFocus}>
    내용
  </SidePanel>
);

/** 닫기 단추 자리에 흉내 낸 요소를 꽂는다 — 진짜 React 는 그리면서 꽂아 준다. */
function attachClose(root: Root): FakeElement {
  const close = fake();
  const button = byTag(root.tree, "button").find((b) => propOf(b, "aria-label") === "닫기")!;
  (propOf(button, "ref") as { current: unknown }).current = close;
  return close;
}

describe("SidePanel 초점", () => {
  it("켜면 닫기 단추로 옮기고, 닫히면 열기 전 자리로 돌려준다", () => {
    const root = mountTree(panel(false));
    const close = attachClose(root);
    root.update(panel(true));
    expect(close.focus).toHaveBeenCalledTimes(1);
    expect(row.focus).not.toHaveBeenCalled();
    root.unmount();
    expect(row.focus).toHaveBeenCalledTimes(1);
  });

  it("다시 그려도(닫기 함수가 새로 와도) 초점을 또 옮기지 않는다", () => {
    const root = mountTree(panel(false));
    const close = attachClose(root);
    root.update(panel(true));
    root.update(panel(true, () => {}));
    expect(close.focus).toHaveBeenCalledTimes(1);
    expect(row.focus).not.toHaveBeenCalled();
  });

  it("누른 줄이 사라졌으면 돌려주지 않는다", () => {
    const root = mountTree(panel(true));
    row.isConnected = false;
    root.unmount();
    expect(row.focus).not.toHaveBeenCalled();
  });

  it("켜면 본문에 Tab 으로 들어가 내려 볼 수 있고, 안 켜면 본문 칸은 예전 그대로다", () => {
    const body = (root: Root) => byTag(root.tree, "div").find((d) => String(propOf(d, "className")).includes("overflow-y-auto"))!;
    const on = body(mountTree(panel(true)));
    expect([propOf(on, "tabIndex"), propOf(on, "role"), propOf(on, "aria-label")]).toEqual([0, "region", "내용"]);
    const off = body(mountTree(panel()));
    expect(propOf(off, "className")).toBe("flex-1 overflow-y-auto p-4");
    expect([propOf(off, "tabIndex"), propOf(off, "role"), propOf(off, "aria-label")]).toEqual([undefined, undefined, undefined]);
  });

  it("켜지 않으면 아무 초점도 건드리지 않는다", () => {
    const root = mountTree(panel());
    const close = attachClose(root);
    root.update(panel());
    root.unmount();
    expect(close.focus).not.toHaveBeenCalled();
    expect(row.focus).not.toHaveBeenCalled();
  });
});
