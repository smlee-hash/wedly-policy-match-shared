import { expect, it, vi } from "vitest";
import { buttonsWith, mountTree, propOf } from "../../policy-deadline/test-kit";
import type { GuideLack } from "./guide-types";
import type { Marks } from "./lack-state";
import { Lacks } from "./Lacks";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const paper = (id: string): GuideLack => ({ kind: "paper", id, short: id, name: id, why: null, paper: { from: "홈택스", how: [], look: [] } });
const PAPERS = ["a", "b", "c"].map(paper);

function mount() {
  const onValue = vi.fn();
  const view = (value: Marks) => <Lacks items={PAPERS} title="받을 서류" value={value} onValue={onValue} label="신청하기" />;
  const root = mountTree(view({}));
  return {
    onValue,
    save: (value: Marks) => root.update(view(value)),
    /** 펼쳐진 서류. 없으면 null. */
    open: () => {
      const at = buttonsWith(root.tree, /^받는 방법/).findIndex((node) => propOf(node, "aria-expanded"));
      return at < 0 ? null : PAPERS[at].id;
    },
    how: (id: string) => root.click(buttonsWith(root.tree, /^받는 방법/)[PAPERS.findIndex((x) => x.id === id)]),
    got: (id: string) => root.click(buttonsWith(root.tree, "받았어요")[PAPERS.findIndex((x) => x.id === id)]),
  };
}

it("lacks-13 「받았어요」를 눌러도 저장된 값이 오기 전에는 보던 서류가 열려 있고, 온 뒤에 다음 서류가 열린다", async () => {
  const t = mount();
  expect(t.open()).toBe("a");
  await t.how("b");
  await t.got("b");
  expect(t.onValue).toHaveBeenCalledWith("b", "받음");
  expect(t.open()).toBe("b");
  t.save({ b: "받음" });
  expect(t.open()).toBe("a");
  await t.got("a");
  expect(t.open()).toBe("a");
  t.save({ b: "받음", a: "받음" });
  expect(t.open()).toBe("c");
});

it("lacks-13 표시를 풀거나 직접 열고 닫은 자리는 그대로 둔다", async () => {
  const t = mount();
  t.save({ a: "받음" });
  expect(t.open()).toBe("b");
  await t.got("a");
  expect(t.onValue).toHaveBeenLastCalledWith("a", null);
  t.save({});
  expect(t.open()).toBe("b");
  await t.how("b");
  expect(t.open()).toBe(null);
  await t.how("c");
  expect(t.open()).toBe("c");
});
