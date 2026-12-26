import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

import type { SlotProps } from "../../policy-work/screen-types";
import type { JourneyViewRow } from "../../../serve/policy-journey/read";
import { byTag, buttonsWith, jsonResponse, mountTree, textOf } from "../../policy-deadline/test-kit";
import { journeyView, slotOf, unlinked, URLS, viewRow } from "../case.fixture";
import { Quote } from "./Quote";
import { TopSlot } from "./TopSlot";

const LINK = { kind: "link", key: "outcome:o9", outcome: unlinked({ id: "o9" }) } as const;
const SAID = { on: "2026-12-16", quote: "이번 달 안에 넣고 싶어요" };

/** 읽기와 저장을 흉내 낸다. 저장한 몸은 `sent` 에 모은다. */
const server = (row: Partial<JourneyViewRow>, status = 200) => {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method) {
        sent.push(JSON.parse(String(init.body)));
        return jsonResponse({ success: true, data: { eventIds: ["e1"], version: 2 } });
      }
      return status === 200 ? jsonResponse({ success: true, data: journeyView(viewRow(row)) }) : jsonResponse({ success: false, error: { message: "못 읽음" } }, status);
    }),
  );
  return sent;
};

const mount = async (piece: typeof TopSlot, slot: SlotProps = slotOf({ stage: 3 })) => {
  const root = mountTree(createElement(piece, { slot, urls: URLS }));
  await root.settle();
  return root;
};

afterEach(() => vi.unstubAllGlobals());

describe("1~3단계 맨 위", () => {
  it.each([1, 2, 3] as const)("%d단계에도 잇기 물음이 보인다", async (stage) => {
    server({ suggestion: LINK });

    const root = await mount(TopSlot, slotOf({ stage }));

    expect(textOf(byTag(root.tree, "b"))).toBe("이 신청 기록이 이 정책의 것인가요?");
  });

  it("파일 물음은 여기에 그리지 않는다", async () => {
    server({ suggestion: { kind: "evidence", key: "files:a1", fileId: "f1", fileName: "통보서_예시.pdf", uploadedOn: "2026-12-18" } });

    expect(textOf((await mount(TopSlot)).tree)).toBe("");
  });

  it("읽는 중에는 아무것도 그리지 않는다", () => {
    server({ suggestion: LINK });

    const root = mountTree(createElement(TopSlot, { slot: slotOf({ stage: 3 }), urls: URLS }));

    expect(textOf(root.tree)).toBe("");
  });

  it.each([403, 500])("읽기가 %d 로 실패하면 아무것도 그리지 않는다", async (status) => {
    server({ suggestion: LINK }, status);

    expect(textOf((await mount(TopSlot)).tree)).toBe("");
  });

  it("근거가 있는 신청을 이으면 새 단계가 올 때까지 저장했다는 줄만 보인다", async () => {
    const sent = server({ suggestion: LINK });
    const root = await mount(TopSlot);

    await root.click(buttonsWith(root.tree, "네, 이 건입니다")[0]);

    expect(sent).toMatchObject([{ action: "link-outcome", outcomeId: "o9" }]);
    expect(buttonsWith(root.tree, "네, 이 건입니다")).toEqual([]);
    expect(textOf(root.tree)).toBe("저장했습니다. 새 내용을 불러오는 중입니다.");
  });
});

describe("고객이 한 말", () => {
  it("언제 통화에서 무슨 말을 했는지 한 줄로 보인다", async () => {
    server({ said: SAID });

    const root = await mount(Quote);

    expect(byTag(root.tree, "p").map(textOf)).toEqual(["12/16 통화에서 고객이 한 말: “이번 달 안에 넣고 싶어요”"]);
  });

  it("답을 미리 고르지 않는다 — 누를 것이 없고 저장도 하지 않는다", async () => {
    const sent = server({ said: SAID });

    const root = await mount(Quote);

    expect(byTag(root.tree, "button")).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("한 말이 없으면 아무것도 그리지 않는다", async () => {
    server({ said: null });

    expect(textOf((await mount(Quote)).tree)).toBe("");
  });

  it("읽는 중이거나 못 읽었으면 아무것도 그리지 않는다", async () => {
    server({ said: SAID }, 500);
    const failed = await mount(Quote);
    server({ said: SAID });
    const loading = mountTree(createElement(Quote, { slot: slotOf({ stage: 3 }), urls: URLS }));

    expect(textOf(failed.tree)).toBe("");
    expect(textOf(loading.tree)).toBe("");
  });
});
