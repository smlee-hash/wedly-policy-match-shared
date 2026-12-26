import { describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, mountTree, textOf } from "../policy-deadline/test-kit";
import { createDrafts, useDraft, type WorkDrafts } from "./work-drafts";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

const blank = () => ({ memo: "", day: "" });

function Form({ drafts, id }: { drafts: WorkDrafts; id: string }) {
  const [draft, setDraft, clear] = useDraft(drafts, `duty:${id}`, blank);
  return (
    <div>
      <p>{`${draft.memo}|${draft.day}`}</p>
      <button
        onClick={() => {
          setDraft((now) => ({ ...now, memo: "통화함" }));
          setDraft((now) => ({ ...now, day: "2026-12-30" }));
        }}
      >
        적기
      </button>
      <button onClick={clear}>비우기</button>
    </div>
  );
}

const shown = (root: ReturnType<typeof mountTree>) => textOf(byTag(root.tree, "p")[0]!);

describe("적던 글 보관", () => {
  it("다른 건을 보고 돌아와도 적던 글이 남고, 다른 건에는 섞이지 않는다", async () => {
    const drafts = createDrafts();
    const first = mountTree(<Form drafts={drafts} id="d1" />);
    await first.click(buttonsWith(first.tree, "적기")[0]!);
    expect(shown(first)).toBe("통화함|2026-12-30");

    expect(shown(mountTree(<Form drafts={drafts} id="d2" />))).toBe("|");
    expect(shown(mountTree(<Form drafts={drafts} id="d1" />))).toBe("통화함|2026-12-30");
  });

  it("비우면 처음 값으로 돌아간다", async () => {
    const drafts = createDrafts();
    const root = mountTree(<Form drafts={drafts} id="d1" />);
    await root.click(buttonsWith(root.tree, "적기")[0]!);
    await root.click(buttonsWith(root.tree, "비우기")[0]!);

    expect(shown(root)).toBe("|");
    expect(drafts.get("duty:d1")).toBeUndefined();
  });
});
