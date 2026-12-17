// 펼친 목록의 모양 — 켠 곳(listFitsContent)만 긴 항목에 맞춰 넓어지고 회색으로 가리킨다. 안 켠 곳은 예전 모양 그대로다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./policy-deadline/test-kit")).hooks,
}));
vi.mock("react-icons/io5", () => ({
  IoChevronDown: ({ className }: { className?: string }) => <i data-icon="IoChevronDown" className={className} />,
  IoCheckmark: ({ className }: { className?: string }) => <i data-icon="IoCheckmark" className={className} />,
}));
vi.mock("react-dom", () => ({ createPortal: (children: ReactNode) => children }));

const anchor = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@wedly/ui-shared/ui/useAnchoredPosition", () => ({
  useAnchoredPosition: (open: boolean) => (open ? anchor.current : null),
}));

import CustomSelect from "./CustomSelect";
import { byTag, mountTree, propOf, type HostNode } from "./policy-deadline/test-kit";

const down = { placement: "down", top: 120, left: 40, width: 144, maxHeight: 240 };

beforeEach(() => {
  anchor.current = down;
  const listeners = () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("window", listeners());
  vi.stubGlobal("document", { ...listeners(), getElementById: () => null });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const options = [
  { value: "a", label: "담당 전체" },
  { value: "b", label: "이름이 아주 긴 담당 컨설턴트" },
];

/** 마우스로 연 뒤 목록과 항목을 돌려준다. */
function opened(listFitsContent?: boolean) {
  const root = mountTree(<CustomSelect value="a" onChange={() => {}} options={options} listFitsContent={listFitsContent} />);
  (propOf(byTag(root.tree, "button")[0], "onClick") as (e: unknown) => void)({ defaultPrevented: false });
  root.step();
  return { root, list: () => byTag(root.tree, "ul")[0], items: () => byTag(root.tree, "li") };
}
const classOf = (node: HostNode) => String(propOf(node, "className"));
const box = "px-3 py-2 text-sm cursor-pointer transition-colors";
const picked = `${box} font-bold text-wedly-accent-ink bg-wedly-bg-blue`;

describe("CustomSelect 펼친 목록", () => {
  it("켜지 않으면 폭·높이·항목 클래스가 예전과 한 글자도 다르지 않다", () => {
    const { root, list, items } = opened();
    expect(propOf(list(), "style")).toEqual({ position: "fixed", pointerEvents: "auto", left: 40, width: 144, maxHeight: 240, top: 120 });
    expect(items().map(classOf)).toEqual([picked, `${box} text-wedly-t1 hover:bg-wedly-bg-blue hover:text-wedly-accent-ink`]);
    (propOf(items()[1], "onMouseEnter") as () => void)();
    root.step();
    expect(classOf(items()[1])).toBe(`${box} bg-wedly-bg-blue text-wedly-accent-ink`);
  });

  it("화살표와 체크는 켠 곳만 시안 그림이고, 안 켠 곳은 예전 선 그림 그대로다", () => {
    const before = opened();
    expect(byTag(before.root.tree, "i")).toEqual([]);
    expect(byTag(before.root.tree, "svg").map(classOf)).toEqual([
      "w-3.5 h-3.5 text-wedly-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none transition-transform rotate-180",
      "w-4 h-4 text-wedly-accent-ink flex-shrink-0 ml-2",
    ]);
    const after = opened(true);
    expect(byTag(after.root.tree, "svg")).toEqual([]);
    expect(byTag(after.root.tree, "i").map((n) => [propOf(n, "data-icon"), classOf(n)])).toEqual([
      ["IoChevronDown", "h-3.5 w-3.5 text-wedly-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"],
      ["IoCheckmark", "ml-3 h-3.5 w-3.5 shrink-0 text-wedly-accent-ink"],
    ]);
  });

  it("켜면 여는 단추보다 좁아지지 않으면서 긴 항목에 맞춰 화면 안까지 넓어진다", () => {
    expect(propOf(opened(true).list(), "style")).toEqual({
      position: "fixed",
      pointerEvents: "auto",
      left: 40,
      minWidth: 144,
      width: "max-content",
      maxWidth: "calc(100vw - 48px)",
      maxHeight: "min(260px, max(96px, calc(100dvh - 128px)))",
      top: 120,
    });
  });

  it("켜고 위로 펼치면 아래쪽 거리로 높이를 잰다", () => {
    anchor.current = { placement: "up", bottom: 30, left: 40, width: 144, maxHeight: 240 };
    const style = propOf(opened(true).list(), "style");
    expect(style).toMatchObject({ bottom: 30, maxHeight: "min(260px, max(96px, calc(100dvh - 38px)))" });
    expect(style).not.toHaveProperty("top");
  });

  it("켜면 가리킨 항목은 회색 바탕에 글자색 그대로고, 고른 항목은 예전 파란 모양 그대로다", () => {
    const { root, items } = opened(true);
    expect(items().map(classOf)).toEqual([picked, `${box} text-wedly-t1 hover:bg-wedly-bg-gray`]);
    (propOf(items()[1], "onMouseEnter") as () => void)();
    root.step();
    expect(classOf(items()[1])).toBe(`${box} bg-wedly-bg-gray text-wedly-t1`);
  });
});
