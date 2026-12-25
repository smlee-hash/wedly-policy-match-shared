import { describe, expect, it, vi } from "vitest";
import { buttonsWith, find, mountTree, type Root, textOf } from "../policy-deadline/test-kit";
import { DelayPicker, type DelayPickerProps } from "./DelayPicker";
import { createDrafts } from "./work-drafts";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

const TODAY = "2026-12-24"; // 목요일. 다음 근무일은 12/28(월), 그다음 월요일은 1/4
const OVER = "기한 넘김";

const mount = (guideDue: string | null, over: Partial<DelayPickerProps> = {}) =>
  mountTree(
    <DelayPicker
      today={TODAY}
      daysOff={["2026-12-25", "2027-01-01"]}
      at={{ stage: 2, applyEnd: null, guideDue }}
      busy={false}
      drafts={createDrafts()}
      draftKey="delay:1"
      onPick={() => {}}
      {...over}
    />,
  );
const text = (root: Root) => textOf(root.tree);
const overs = (root: Root) => text(root).split(OVER).length - 1;
const pickDate = async (root: Root, value: string) => {
  await root.click(buttonsWith(root.tree, /날짜 고르기/)[0]);
  const field = find(root.tree, (n) => n.tag === "input")!;
  await root.act(() => (field.props.onChange as (e: unknown) => void)({ target: { value } }));
};

describe("안내 기한을 넘기는 날", () => {
  it("다음 근무일까지는 넘기지 않으면 그 뒤 단추에만 「기한 넘김」을 붙인다", () => {
    const root = mount("2026-12-28");
    expect(overs(root)).toBe(1);
    expect(text(root)).toContain("안내 기한은 12월 28일입니다");
  });

  it("다음 근무일부터 이미 넘기면 단추에는 붙이지 않고 위의 한 줄로 알린다", () => {
    const root = mount("2026-12-24");
    expect(overs(root)).toBe(0);
    expect(text(root)).toContain("안내 기한 12월 24일을 넘깁니다");
  });

  it("달력에서 고른 날에 맞춰 위의 한 줄이 바뀐다", async () => {
    const root = mount("2026-12-29");
    expect(text(root)).toContain("안내 기한은 12월 29일입니다");
    await pickDate(root, "2026-12-30");
    expect(text(root)).toContain("안내 기한 12월 29일을 넘깁니다");
    await root.click(buttonsWith(root.tree, /날짜 고르기/)[0]);
    expect(text(root)).toContain("안내 기한은 12월 29일입니다");
  });
});

describe("고객 단위 할 일의 미루기", () => {
  it("할 일이 그대로 남는다고 말한다", () => {
    const root = mount(null, { at: null });
    expect(text(root)).toContain("할 일은 그대로 남습니다. 고른 날에 다시 나옵니다.");
    expect(text(root)).not.toContain("누르면 바로 저장됩니다");
  });

  it("고객 할 일은 단추 아래에, 정책 건은 단추 위에 설명을 적는다", () => {
    const duty = text(mount(null, { at: null }));
    expect(duty.indexOf("다음 근무일")).toBeLessThan(duty.indexOf("할 일은 그대로 남습니다"));
    const item = text(mount(null));
    expect(item.indexOf("누르면 바로 저장됩니다")).toBeLessThan(item.indexOf("다음 근무일"));
  });
});
