import { describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, mountTree, textOf } from "../../policy-deadline/test-kit";
import { policy, workCase } from "../work.fixture";
import { CasePolicies } from "./CasePolicies";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const keys = ["p1", "p2", "p3", "p4", "p5", "p6"];
const cases = keys.map((key, i) => workCase("c1", key, i === 0 ? 5 : 3, i === 0 ? "applied" : "guided"));
const policies = new Map(keys.map((key) => [key, policy(key, { applyEnd: "2027-01-29" })]));
const rows = (root: ReturnType<typeof mountTree>) => byTag(root.tree, "button").filter((b) => b.props["aria-pressed"] !== undefined);

describe("CasePolicies", () => {
  it("네 줄까지만 펴고 고른 건은 늘 보인다", async () => {
    const onPick = vi.fn();
    const root = mountTree(<CasePolicies cases={cases} policies={policies} current={cases[5]!.id} onPick={onPick} />);

    expect(rows(root).map((b) => textOf(b))).toHaveLength(4);
    expect(textOf(rows(root)[3]!)).toContain("정책 p6");
    expect(rows(root)[3]!.props["aria-pressed"]).toBe(true);
    // 신청을 마친 건에는 마감이 없다.
    expect(textOf(rows(root)[0]!)).not.toContain("신청 마감");
    expect(textOf(rows(root)[1]!)).toContain("신청 마감 1/29");

    await root.click(rows(root)[1]);
    expect(onPick).toHaveBeenCalledWith("p2");
    await root.click(buttonsWith(root.tree, "모두 보기(6)")[0]);
    expect(rows(root)).toHaveLength(6);
  });

  it("마감이 없는 정책은 「상시 접수」, 사라진 공고와 신청을 마친 건은 비운다", () => {
    const open = new Map([
      ["p1", policy("p1", { applyEnd: null })],
      ["p2", policy("p2", { applyEnd: null })],
      ["p3", policy("p3", { applyEnd: null, gone: true })],
    ]);
    const root = mountTree(<CasePolicies cases={cases.slice(0, 3)} policies={open} current={cases[1]!.id} onPick={() => {}} />);

    expect(rows(root).map((b) => textOf(b).includes("상시 접수"))).toEqual([false, true, false]);
  });

  it("정책이 하나면 제목이 없다", () => {
    const root = mountTree(<CasePolicies cases={cases.slice(0, 1)} policies={policies} current={cases[0]!.id} onPick={() => {}} />);

    expect(textOf(root.tree)).not.toContain("이 고객사의 정책");
  });
});
