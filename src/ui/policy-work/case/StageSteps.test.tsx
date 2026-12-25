import { describe, expect, it, vi } from "vitest";
import { byTag, mountTree, textOf } from "../../policy-deadline/test-kit";
import { TODAY, workCase } from "../work.fixture";
import { StageSteps } from "./StageSteps";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const steps = (root: ReturnType<typeof mountTree>) => byTag(root.tree, "button").filter((b) => b.props["aria-pressed"] !== undefined);
const folded = (root: ReturnType<typeof mountTree>) => byTag(root.tree, "button")[0]!;

describe("StageSteps", () => {
  it("끝난 칸은 ✓, 적지 않은 칸은 「기록 없음」, 멈춘 칸은 「멈춤」이다", async () => {
    const onPick = vi.fn();
    const item = workCase("c1", "p1", 3, "guided", { blanks: [2], since: TODAY });
    const root = mountTree(<StageSteps item={item} here={3} at={2} today={TODAY} stuck onPick={onPick} />);

    expect(steps(root)).toHaveLength(6);
    expect(textOf(steps(root)[0]!)).toContain("✓ 찾음");
    expect(textOf(steps(root)[1]!)).toContain("2 안내기록 없음");
    expect(textOf(steps(root)[2]!)).toContain("멈춤 · 오늘 시작");
    expect(steps(root)[2]!.props["aria-current"]).toBe("step");
    expect(steps(root)[1]!.props["aria-pressed"]).toBe(true);
    expect(textOf(folded(root))).toBe("3/6 고객 답 멈춤 · 오늘 시작, 「안내」 보는 중펼치기");

    await root.click(steps(root)[4]);
    expect(onPick).toHaveBeenCalledWith(5);
    await root.click(folded(root));
    expect(folded(root).props["aria-expanded"]).toBe(true);
    expect(textOf(folded(root))).toContain("접기");
  });

  it("신청하지 않고 끝난 건은 그 뒤 칸이 「해당 없음」이다", () => {
    const item = workCase("c1", "p1", 6, "declined");
    const root = mountTree(<StageSteps item={item} here={6} at={6} today={TODAY} stuck={false} onPick={() => {}} />);

    expect(textOf(steps(root)[3]!)).toContain("해당 없음");
    expect(textOf(steps(root)[4]!)).toContain("해당 없음");
    expect(textOf(folded(root))).toContain("끝남");
  });
});
