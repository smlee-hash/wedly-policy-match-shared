// 아래 화살표로 열 때 어디부터 가리키나 — 켠 곳(openAtSelected)만 지금 고른 항목부터, 안 켠 곳은 예전처럼 첫 항목부터다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./policy-deadline/test-kit")).hooks,
}));

import CustomSelect from "./CustomSelect";
import { byTag, mountTree, propOf } from "./policy-deadline/test-kit";

// 열리면 자리 계산·바깥 누름 감시를 걸므로 창과 문서의 듣는 함수만 흉내 낸다.
beforeEach(() => {
  const listeners = () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("window", listeners());
  vi.stubGlobal("document", listeners());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const options = ["가", "나", "다", "라"].map((label) => ({ value: label, label }));

/** 키를 눌러 연 뒤 가리키는 항목의 번호. */
function pointedAfter(key: string, value: string, openAtSelected?: boolean): number {
  const root = mountTree(<CustomSelect value={value} onChange={() => {}} options={options} openAtSelected={openAtSelected} />);
  const button = () => byTag(root.tree, "button")[0];
  (propOf(button(), "onKeyDown") as (e: unknown) => void)({ key, preventDefault() {} });
  root.step();
  expect(propOf(button(), "aria-expanded")).toBe(true);
  return Number(String(propOf(button(), "aria-activedescendant")).split("-opt-")[1]);
}

describe("CustomSelect 화살표로 열기", () => {
  it("켜면 아래 화살표가 지금 고른 항목부터 가리킨다", () => {
    expect(pointedAfter("ArrowDown", "다", true)).toBe(2);
  });
  it("켰어도 고른 것이 없으면 첫 항목부터다", () => {
    expect(pointedAfter("ArrowDown", "", true)).toBe(0);
  });
  it("켜지 않으면 예전처럼 첫 항목부터다", () => {
    expect(pointedAfter("ArrowDown", "다")).toBe(0);
  });
  it.each([true, false])("위 화살표(끝)와 Enter(고른 항목)는 켜고 끄고가 같다 — %s", (on) => {
    expect([pointedAfter("ArrowUp", "나", on), pointedAfter("Enter", "나", on)]).toEqual([3, 1]);
  });
});
