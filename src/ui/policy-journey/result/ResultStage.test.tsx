import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
// 확인 띠는 다른 조각이다 — 여기서는 「네, 선정입니다」가 부르는 약속만 흉내 낸다.
vi.mock("../ask/Bands", async () => {
  const { createElement } = await import("react");
  return {
    LinkBand: () => null,
    FileBand: ({ onYes }: { onYes: (file: { name: string; id: string; file: null }) => void }) =>
      createElement("button", { type: "button", onClick: () => onYes({ name: "통보서_예시.pdf", id: "u1", file: null }) }, "네, 선정입니다"),
  };
});

import { createElement } from "react";
import { buttonsWith, byTag, jsonResponse, mountTree, textOf } from "../../policy-deadline/test-kit";
import type { WorkMain } from "../../policy-work/screen-types";
import { dayWithWeek } from "../../policy-work/work-format";
import { journeyView, outcomeView, slotOf, URLS, viewRow } from "../case.fixture";
import { ResultStage } from "../stages";

afterEach(() => vi.unstubAllGlobals());

const APPLIED = { stage: "applied" as const, appliedAt: new Date("2026-12-18T10:00:00+09:00") };

async function mount(view = journeyView(viewRow({ ...APPLIED, outcome: outcomeView() }))) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ success: true, data: view })),
  );
  const onMain = vi.fn<(main: WorkMain | null) => void>();
  const onOpenList = vi.fn();
  const root = mountTree(createElement(ResultStage, { slot: slotOf({ stage: 5 }, { onMain, onOpenList }), urls: URLS }));
  await root.settle();
  return { root, onMain, onOpenList };
}

describe("b2-11 결과 칸 위의 「신청함」 줄", () => {
  it("신청한 날과 안내가 결과 물음보다 위에 있다", async () => {
    const { root } = await mount();
    const text = textOf(root.tree);
    expect(text).toContain(`신청함${dayWithWeek("2026-12-18")}`);
    expect(text).toContain("결과 통보를 받으면 아래에 남깁니다.");
    expect(text.indexOf("결과 통보를 받으면 아래에 남깁니다.")).toBeLessThan(text.indexOf("결과가 나왔나요?"));
  });
});

describe("b2-07 「네, 선정입니다」", () => {
  it("선정이 골라지고 제목이 날짜를 묻는다", async () => {
    const { root } = await mount();
    await root.click(buttonsWith(root.tree, "네, 선정입니다")[0]);
    expect(textOf(byTag(root.tree, "h2")[0])).toBe("선정된 날이 맞나요?");
    expect(textOf(byTag(root.tree, "a")[0])).toBe("통보서_예시.pdf");
    expect(buttonsWith(root.tree, "선정")[0]?.props["aria-pressed"]).toBe(true);
  });
});

describe("b2-08 성과를 적을 수 없는 사람", () => {
  it("보기만 할 수 있음과 안내, 목록 단추만 나오고 저장 단추를 올리지 않는다", async () => {
    const { root, onMain, onOpenList } = await mount(journeyView(viewRow({ stage: "applied" }), { savesOutcome: false }));
    expect(textOf(root.tree)).toContain("보기만 할 수 있음이 건의 결과를 적을 권한이 없습니다. 적어야 하면 관리자에게 권한을 요청하세요.");
    expect(buttonsWith(root.tree, "탈락")).toEqual([]);
    expect(onMain.mock.calls.at(-1)?.[0] ?? null).toBe(null);
    await root.click(buttonsWith(root.tree, "내 고객사 목록 보기")[0]);
    expect(onOpenList).toHaveBeenCalledTimes(1);
  });
});
