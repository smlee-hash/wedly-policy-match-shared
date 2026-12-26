// 옆 창의 초점 옮기기(manageFocus)와 밀려 나가기(slide) — 켠 곳만 바뀌고, 안 켠 곳은 예전 그대로다.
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

describe("SidePanel 밀려 들어오고 나가기", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
  });

  const sliding = (onClose: () => void, open = true) => (
    <SidePanel open={open} title="업체 01" onClose={onClose} slide closeLabel="옆 창 닫기">
      내용
    </SidePanel>
  );
  const closeButton = (root: Root) => byTag(root.tree, "button")[0];
  const backdrop = (root: Root) => byTag(root.tree, "div").find((d) => propOf(d, "aria-hidden") === "true")!;
  const dialog = (root: Root) => byTag(root.tree, "div").find((d) => propOf(d, "role") === "dialog")!;
  const classes = (node: ReturnType<typeof dialog>) => String(propOf(node, "className")).split(" ");
  const isLeaving = (root: Root) => [classes(dialog(root)).includes("translate-x-full"), classes(backdrop(root)).includes("opacity-0")];
  const press = (root: Root, how: string) => {
    if (how === "Esc") {
      // 처음 그릴 때 건 처리기 둘(Esc·Tab)을 모두 부른다 — Tab 처리기는 Esc 를 지나친다.
      for (const [, handler] of vi.mocked(document.addEventListener).mock.calls) (handler as (e: unknown) => void)({ key: "Escape" });
    } else (propOf(how === "덮개" ? backdrop(root) : closeButton(root), "onClick") as () => void)();
    root.step();
  };

  it.each(["닫기 단추", "덮개", "Esc"])("%s — 먼저 밀려 나가고 0.23초 뒤 한 번만 닫는다", (how) => {
    const onClose = vi.fn();
    const root = mountTree(sliding(onClose));
    expect(isLeaving(root)).toEqual([false, false]);
    press(root, how);
    expect(isLeaving(root)).toEqual([true, true]);
    (propOf(closeButton(root), "onClick") as () => void)(); // 나가는 사이 또 누름
    vi.advanceTimersByTime(229);
    expect(onClose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("나가는 사이 부모가 먼저 닫으면 예약을 버리고, 다시 열 때 처음 모양으로 열린다", () => {
    const onClose = vi.fn();
    const root = mountTree(sliding(onClose));
    press(root, "닫기 단추");
    root.update(sliding(onClose, false));
    root.step();
    expect(vi.getTimerCount()).toBe(0);
    root.update(sliding(onClose));
    expect(isLeaving(root)).toEqual([false, false]);
    press(root, "닫기 단추");
    root.unmount();
    vi.advanceTimersByTime(1000);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("닫기 단추 이름을 받은 대로 읽어 준다", () => {
    expect(propOf(closeButton(mountTree(sliding(() => {}))), "aria-label")).toBe("옆 창 닫기");
  });

  it("닫기 그림과 글자색을 받은 대로 쓴다", () => {
    const root = mountTree(
      <SidePanel open title="업체 01" onClose={() => {}} closeIcon={<i data-mark="x" />} closeClassName="text-wedly-t2">
        내용
      </SidePanel>,
    );
    expect(byTag(closeButton(root), "i").map((n) => propOf(n, "data-mark"))).toEqual(["x"]);
    const names = String(propOf(closeButton(root), "className")).split(" ");
    expect([names.includes("text-wedly-t2"), names.includes("text-wedly-muted")]).toEqual([true, false]);
  });

  it("켜지 않으면 모양·이름·누르자마자 닫기가 예전 그대로다", () => {
    const onClose = vi.fn();
    const root = mountTree(panel(false, onClose));
    expect(propOf(closeButton(root), "className")).toBe(
      "shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-lg text-wedly-muted hover:text-wedly-t1 hover:bg-wedly-bg-gray transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent",
    );
    expect(propOf(dialog(root), "className")).toBe(
      "pointer-events-auto relative z-10 flex flex-col w-full bg-white shadow-2xl border-l border-wedly-bd animate-in slide-in-from-right duration-300 sm:max-w-lg",
    );
    expect(propOf(backdrop(root), "className")).toBe("absolute inset-0 bg-black/30 backdrop-blur-[2px]");
    expect(propOf(closeButton(root), "aria-label")).toBe("닫기");
    expect([propOf(closeButton(root), "onClick"), propOf(backdrop(root), "onClick")]).toEqual([onClose, onClose]);
    press(root, "닫기 단추");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("SidePanel 겹쳐 열기", () => {
  /** 문서에 놓인 차례(order)만 아는 창. 진짜 DOM 처럼 뒤에 있는 창이면 4 를 준다. */
  interface Box {
    order: number;
    compareDocumentPosition: (other: Box) => number;
    contains: () => boolean;
    querySelectorAll: () => { offsetParent: object; focus: () => void }[];
  }
  let listeners: ((event: unknown) => void)[];
  beforeEach(() => {
    listeners = [];
    vi.stubGlobal("document", {
      activeElement: row,
      addEventListener: (_: string, handler: (event: unknown) => void) => listeners.push(handler),
      removeEventListener: (_: string, handler: (event: unknown) => void) => {
        listeners = listeners.filter((one) => one !== handler);
      },
    });
  });
  const press = (event: { key: string; preventDefault?: () => void }) => [...listeners].forEach((handler) => handler(event));

  function openAt(order: number, props: { onClose?: () => void; locked?: boolean; titleId?: string } = {}) {
    const focus = vi.fn();
    const box: Box = {
      order,
      compareDocumentPosition: (other) => (other.order > order ? 4 : 2),
      contains: () => false,
      querySelectorAll: () => [{ offsetParent: {}, focus }],
    };
    const root = mountTree(
      <SidePanel open title={`창 ${order}`} onClose={props.onClose ?? (() => {})} locked={props.locked} titleId={props.titleId}>
        내용
      </SidePanel>,
    );
    const dialog = byTag(root.tree, "div").find((d) => propOf(d, "role") === "dialog")!;
    (propOf(dialog, "ref") as { current: unknown }).current = box;
    return { root, dialog, focus };
  }

  it.each([
    ["아래 창을 먼저 열었을 때", [1, 2]],
    ["위 창의 처리기가 먼저 걸렸을 때", [2, 1]],
  ])("Esc 는 맨 위 창만 닫고, 그 창이 사라지면 아래 창이 다시 받는다 — %s", (_, order) => {
    const closed: number[] = [];
    const panels = new Map<number, ReturnType<typeof openAt>>();
    for (const at of order) {
      panels.set(
        at,
        openAt(at, {
          onClose: () => {
            closed.push(at);
            panels.get(at)!.root.unmount();
          },
        }),
      );
    }
    press({ key: "Escape" });
    expect(closed).toEqual([2]);
    press({ key: "Escape" });
    expect(closed).toEqual([2, 1]);
  });

  it("위 창이 저장하느라 붙들려 있으면 Esc 가 아래 창을 대신 닫지 않는다", () => {
    const below = vi.fn();
    const above = vi.fn();
    const first = openAt(1, { onClose: below });
    const second = openAt(2, { onClose: above, locked: true });
    press({ key: "Escape" });
    expect([below.mock.calls.length, above.mock.calls.length]).toEqual([0, 0]);
    second.root.unmount();
    first.root.unmount();
  });

  it("Tab 은 맨 위 창 안에서만 돈다", () => {
    const first = openAt(1);
    const second = openAt(2);
    press({ key: "Tab", preventDefault: () => {} });
    expect([first.focus.mock.calls.length, second.focus.mock.calls.length]).toEqual([0, 1]);
    second.root.unmount();
    press({ key: "Tab", preventDefault: () => {} });
    expect(first.focus).toHaveBeenCalledTimes(1);
    first.root.unmount();
  });

  it("창마다 제 제목으로 읽히고, 이름을 안 주면 예전 id 그대로다", () => {
    const names = [openAt(1), openAt(2, { titleId: "library-title" })].map(({ root, dialog }) => {
      const title = propOf(byTag(root.tree, "h2")[0]!, "id");
      root.unmount();
      return [propOf(dialog, "aria-labelledby"), title];
    });
    expect(names).toEqual([
      ["side-panel-title", "side-panel-title"],
      ["library-title", "library-title"],
    ]);
  });
});
