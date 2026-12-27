// 승인 글 b3-01 ~ b3-12 를 화면에서 확인한다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Skeleton } from "@wedly/ui-shared/ui";
import type { JourneyViewRow } from "../../../serve/policy-journey/read";
import type { WorkCase } from "../../../serve/policy-work/types";
import { buttonsWith, find, findAll, jsonResponse, type HostNode, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import { savedLine } from "../../policy-work/case/case-lines";
import { PolicyTab } from "../../policy-work/PolicyTab";
import { Bench } from "../../policy-work/Bench";
import type { WorkMain } from "../../policy-work/screen-types";
import { viewOf } from "../../policy-work/view.fixture";
import { createDrafts, type WorkDrafts } from "../../policy-work/work-drafts";
import { company, policy, state, work, workCase } from "../../policy-work/work.fixture";
import { ctxOf, fakeSaver, journeyView, readOf, slotOf, URLS, viewRow } from "../case.fixture";
import { freshReview, type ReviewDraft } from "../drafts";
import { TextField } from "../parts";
import { ReviewStage } from "../stages";
import type { CaseRead, Saver } from "../types";
import { draftKeyOf } from "../use-case";
import { ReviewBlock } from "./ReviewBlock";
import { type FillTarget, useSolvedField } from "./solved-field";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
// 4 · 5단계 조각은 이 시험의 대상이 아니다.
vi.mock("../ask/Bands", () => ({ LinkBand: () => null, FileBand: () => null }));
vi.mock("../docs/CaseDocs", () => ({ CaseDocs: () => null }));
vi.mock("../apply/ApplyBlock", () => ({ ApplyBlock: () => null }));
vi.mock("../apply/AppliedLine", () => ({ AppliedLine: () => null }));
vi.mock("../result/ResultBlock", () => ({ ResultBlock: () => null }));
vi.mock("../result/ResultLine", () => ({ ResultLine: () => null }));

const mounted: Root[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) root.unmount();
  vi.unstubAllGlobals();
});

const saved: NonNullable<JourneyViewRow["review"]> = {
  version: 2,
  blockerKinds: ["eligibility", "unknown-kind", "other"],
  blockerNote: "서류가 늦었다",
  solvedNote: "전화로 다시 받았다",
  tip: "접수 전 주에 받아 둔다",
};

interface Setup {
  item?: Partial<WorkCase>;
  row?: Partial<JourneyViewRow>;
  read?: CaseRead;
  saver?: Partial<Saver>;
  draft?: ReviewDraft;
  drafts?: WorkDrafts;
  opaque?: unknown[];
}

function mount({ item = {}, row = {}, read, saver: over = {}, draft = freshReview(), drafts = createDrafts(), opaque = [] }: Setup = {}) {
  const saver = fakeSaver(over);
  const onMain = vi.fn<(main: WorkMain | null) => void>();
  const slot = slotOf({ stage: 6, place: "lost", result: "rejected", ...item }, { onMain, drafts });
  const ctx = ctxOf({ slot, saver, read: read ?? readOf(journeyView(viewRow({ result: slot.item.result, ...row }))) });
  let current = draft;
  let target: FillTarget | null = null;
  const Probe = () => {
    target = useSolvedField(slot.item.id);
    return null;
  };
  const draw = () => (
    <>
      <Probe />
      <ReviewBlock
        ctx={ctx}
        draft={current}
        onChange={(next) => {
          current = typeof next === "function" ? next(current) : next;
          root.update(draw());
        }}
      />
    </>
  );
  const root: Root = mountTree(draw(), { opaque });
  mounted.push(root);
  return {
    root,
    saver,
    slot,
    drafts,
    draft: () => current,
    main: () => onMain.mock.lastCall?.[0] ?? null,
    fill: () => target,
    redraw: async () => {
      root.update(draw());
      await root.settle();
    },
  };
}

const text = (root: Root) => textOf(root.tree);
const button = (root: Root, label: string) => buttonsWith(root.tree, label)[0];
const click = (root: Root, label: string) => root.click(button(root, label));

/** 이름표 글자가 같은 칸. */
function box(root: Root, name: string): HostNode | undefined {
  const label = find(root.tree, (node) => node.tag === "label" && textOf(node) === name);
  return label && find(root.tree, (node) => node.tag === "textarea" && node.props.id === label.props.htmlFor);
}
/** `TextField` 를 풀지 않은 화면에서 이름표가 같은 칸. */
const field = (root: Root, name: string) => find(root.tree, (node) => node.tag === "TextField" && node.props.label === name);
const type = (root: Root, name: string, value: string) =>
  root.act(() => (propOf(box(root, name), "onChange") as (event: { target: { value: string } }) => void)({ target: { value } }));
const pill = (root: Root, name: string) => button(root, name);
const run = (view: ReturnType<typeof mount>) => view.root.act(() => view.main()?.run());

/** 초점을 받는 구역 — 붙는 순간 초점이 가야 하면 참조가 함수다. */
function focusCalls(root: Root): number {
  const holder = find(root.tree, (node) => (node.tag === "div" || node.tag === "fieldset") && node.props.tabIndex === -1);
  const attach = propOf(holder, "ref") as ((node: { focus: () => void }) => void) | undefined;
  const focus = vi.fn();
  attach?.({ focus });
  return focus.mock.calls.length;
}

const TIP = "다음에 쓸 요령 *";
const BLOCKED = "무엇에서 막혔나요 (선택)";
const SOLVED = "어떻게 풀었나요 (선택)";
const REASON = "달라진 점 *";
const NAMES = [
  "자격·조건에 걸림",
  "체납·연체·신용·대출에 걸림",
  "서류가 늦거나 모자람",
  "고객 연락·결정이 늦음",
  "기관 답·심사가 늦음",
  "마감이 촉박함",
  "예산이 먼저 끝남",
  "기타",
];

describe("b3-01 · b3-02 · b3-03 적는 칸", () => {
  it("b3-01 물음과 누가 보는지를 적는다", () => {
    const view = mount();
    expect(text(view.root)).toContain("다음에는 어떻게 하면 좋을까요?");
    expect(text(view.root)).toContain("적은 글 그대로는 나와 관리자만 봅니다. 관리자가 확인한 글만 다른 담당자에게 보입니다. 고객사 이름은 적지 마세요.");
  });

  it("b3-02 요령은 500자 칸이고, 비면 저장 단추가 까닭을 말한다", async () => {
    const view = mount();
    const tip = box(view.root, TIP);
    expect(propOf(tip, "maxLength")).toBe(500);
    expect(propOf(tip, "placeholder")).toBe("예: 과세표준증명은 접수 전 주에 미리 받아 둔다");
    expect(propOf(tip, "data-empty")).toBe(true);
    expect(view.main()).toMatchObject({ label: "저장하고 끝내기", on: false, why: "다음에 쓸 요령을 한 줄 적어 주세요.", busy: false });
    await run(view);
    expect(view.saver.sent).toEqual([]);
    await type(view.root, TIP, "미리 받아 둔다");
    expect(view.main()).toMatchObject({ on: true, why: "" });
    expect(propOf(box(view.root, TIP), "data-empty")).toBe(undefined);
  });

  it("b3-03 막힌 점은 여덟 개를 여럿 고른다", async () => {
    const view = mount();
    expect(text(view.root)).toContain("막힌 점 (선택 · 여러 개 가능)");
    const group = find(view.root.tree, (node) => node.props.role === "group" && node.props["aria-label"] === "막힌 점")!;
    expect(findAll(group, (node) => node.tag === "button").map(textOf)).toEqual(NAMES);
    await view.root.click(pill(view.root, "기타"));
    await view.root.click(pill(view.root, "자격·조건에 걸림"));
    expect(propOf(pill(view.root, "기타"), "aria-pressed")).toBe(true);
    expect(view.draft().text?.blockerKinds).toEqual(["eligibility", "other"]);
  });
});

describe("b3-04 막힌 점에 붙는 두 칸", () => {
  it("고르기 전에는 없고, 고르면 보인다", async () => {
    const view = mount();
    expect(box(view.root, BLOCKED)).toBe(undefined);
    await view.root.click(pill(view.root, "마감이 촉박함"));
    expect(propOf(box(view.root, BLOCKED), "maxLength")).toBe(500);
    expect(propOf(box(view.root, SOLVED), "maxLength")).toBe(500);
  });

  it("적은 글이 있으면 막힌 점을 풀어도 칸을 감추지 않는다", async () => {
    const view = mount();
    await view.root.click(pill(view.root, "마감이 촉박함"));
    await type(view.root, BLOCKED, "접수가 늦었다");
    await view.root.click(pill(view.root, "마감이 촉박함"));
    expect(propOf(box(view.root, BLOCKED), "value")).toBe("접수가 늦었다");
  });

  it("「푼 방법 가져오기」로 붙이면 고르기 전이어도 칸이 열리고 그 칸으로 간다", async () => {
    const view = mount({ opaque: [TextField] });
    await view.root.settle();
    expect(view.fill()?.field).toBe("solvedNote");
    let done = false;
    await view.root.actFirstFrame(() => {
      done = view.fill()!.fill({ slot: "C1", field: "solvedNote", text: "참고한 방법: 미리 받기", undo: false });
    });
    expect(done).toBe(true);
    expect(field(view.root, SOLVED)?.props).toMatchObject({ value: "참고한 방법: 미리 받기", focusHere: true });
    await view.root.settle();
    expect(field(view.root, SOLVED)?.props.focusHere).toBe(false);
  });

  it("되돌리면 그 글만 빼고 초점은 옮기지 않는다. 못 붙이면 false 다", async () => {
    const view = mount({ opaque: [TextField] });
    await view.root.settle();
    const fill = (over: { field?: "solvedNote" | "memo"; text?: string; undo?: boolean }) => {
      let done = false;
      return view.root.act(() => {
        done = view.fill()!.fill({ slot: "C1", field: "solvedNote", text: "참고한 방법: 미리 받기", undo: false, ...over });
      }).then(() => done);
    };
    expect(await fill({ field: "memo" })).toBe(false);
    expect(await fill({})).toBe(true);
    expect(await fill({ text: "가".repeat(500) })).toBe(false);
    expect(await fill({ undo: true })).toBe(true);
    expect(view.draft().text?.solvedNote).toBe("");
    expect(await fill({ undo: true })).toBe(false);
  });

  it("적는 칸이 사라지면 붙일 곳이 없다", async () => {
    const view = mount({ row: { review: saved } });
    await view.root.settle();
    expect(view.fill()).toBe(null);
    await click(view.root, "고치기");
    expect(view.fill()?.field).toBe("solvedNote");
    await click(view.root, "돌아가기");
    expect(view.fill()).toBe(null);
  });
});

describe("b3-05 저장한 돌아보기", () => {
  it("저장하면 review 한 번을 보내고, 적는 칸을 감추고, 저장 뒤 초점을 남긴다", async () => {
    const view = mount();
    await view.root.click(pill(view.root, "자격·조건에 걸림"));
    await type(view.root, BLOCKED, " 업력 ");
    await type(view.root, TIP, " 미리 확인한다 ");
    await run(view);
    expect(view.saver.sent).toEqual([
      {
        body: { action: "review", blockerKinds: ["eligibility"], blockerNote: "업력", solvedNote: "", tip: "미리 확인한다", reviewVersion: null },
        done: { text: "「돌아보기」 저장했어요", draftKey: draftKeyOf(view.slot.item, 6), leaves: true, then: expect.any(Function) },
      },
    ]);
    expect(view.drafts.get(draftKeyOf(view.slot.item, 6, "focus"))).toBe(true);
  });

  it("저장된 모습 — 막힌 점과 요령. 모르는 열쇠는 뺀다", () => {
    const view = mount({ row: { review: saved } });
    expect(text(view.root)).toContain("돌아보기 남김");
    expect(text(view.root)).toContain("막힌 점: 자격·조건에 걸림 · 기타");
    expect(text(view.root)).toContain("요령 접수 전 주에 받아 둔다");
    expect(box(view.root, TIP)).toBe(undefined);
    expect(view.main()).toBe(null);
  });

  it("막힌 점이 없으면 「없음」이다", () => {
    const view = mount({ row: { review: { version: 1, blockerKinds: [], tip: "가" } } });
    expect(text(view.root)).toContain("막힌 점: 없음");
  });

  it("저장하고 돌아오면 저장된 모습으로 초점이 한 번 간다", () => {
    const drafts = createDrafts();
    drafts.set("slot:c1|b1:1:6:focus", true);
    const first = mount({ drafts, row: { review: saved } });
    expect(focusCalls(first.root)).toBe(1);
    expect(drafts.get("slot:c1|b1:1:6:focus")).toBe(undefined);
    const again = mount({ drafts, row: { review: saved } });
    expect(focusCalls(again.root)).toBe(0);
  });

  it("「고치기」는 저장된 글을 채워 다시 연다. 「돌아가기」는 저장된 모습으로 초점을 옮긴다", async () => {
    const view = mount({ row: { review: saved }, opaque: [TextField] });
    await click(view.root, "고치기");
    expect(field(view.root, TIP)?.props).toMatchObject({ value: "접수 전 주에 받아 둔다", focusHere: true });
    expect(field(view.root, BLOCKED)?.props.value).toBe("서류가 늦었다");
    expect(field(view.root, SOLVED)?.props.value).toBe("전화로 다시 받았다");
    expect(button(view.root, "다시 도전")).toBe(undefined);
    expect(view.main()?.label).toBe("저장하고 끝내기");
    await click(view.root, "돌아가기");
    expect(view.draft().mode).toBe(null);
    expect(focusCalls(view.root)).toBe(1);
  });

  it("고친 것은 그 판 번호로 저장한다", async () => {
    const view = mount({ row: { review: saved } });
    await click(view.root, "고치기");
    await type(view.root, TIP, "더 일찍 받는다");
    await run(view);
    expect(view.saver.sent[0]?.body).toEqual({
      action: "review",
      blockerKinds: ["eligibility", "other"],
      blockerNote: "서류가 늦었다",
      solvedNote: "전화로 다시 받았다",
      tip: "더 일찍 받는다",
      reviewVersion: 2,
    });
  });

  it("방금 저장한 돌아보기에만 「되돌리기」가 있다", async () => {
    expect(button(mount({ row: { review: saved } }).root, "되돌리기")).toBe(undefined);
    const undo = vi.fn();
    const view = mount({
      row: { review: saved },
      saver: { last: { body: { action: "review", blockerKinds: [], blockerNote: "", solvedNote: "", tip: "가", reviewVersion: null }, stage: 6, attempt: 1, from: "form", leaves: true, eventId: "e1", back: { action: "undo", eventId: "e1" }, version: 2, draft: null }, undo },
    });
    const back = button(view.root, "되돌리기");
    expect(propOf(back, "aria-label")).toBe("돌아보기 되돌리기");
    await view.root.click(back);
    expect(undo).toHaveBeenCalledTimes(1);
  });
});

describe("b3-06 다시 도전", () => {
  it.each([
    ["탈락", "rejected"],
    ["포기", "dropped"],
  ] as const)("%s 건은 저장하기 전에도 뒤에도 누를 수 있다", (_name, result) => {
    expect(button(mount({ item: { result } }).root, "다시 도전")?.tag).toBe("button");
    expect(button(mount({ item: { result }, row: { review: saved } }).root, "다시 도전")?.tag).toBe("button");
  });

  it("달라진 점을 묻고, 비면 저장 단추가 까닭을 말한다", async () => {
    const view = mount({ opaque: [TextField] });
    await click(view.root, "다시 도전");
    expect(view.draft().mode).toBe("retry");
    expect(text(view.root)).toContain("지난번과 무엇이 달라졌나요?");
    expect(text(view.root)).toContain("「신청」 단계부터 다시 합니다. 지난 기록은 그대로 남습니다.");
    expect(field(view.root, REASON)?.props).toMatchObject({ max: 500, placeholder: "예: 모자랐던 서류를 갖췄다", empty: true, focusHere: true, value: "" });
    expect(view.main()).toMatchObject({ label: "저장하고 신청으로", on: false, why: "달라진 점을 한 줄 적어 주세요." });
    await view.root.act(() => (field(view.root, REASON)!.props.onChange as (value: string) => void)("서류를 갖췄다"));
    expect(view.main()).toMatchObject({ on: true, why: "" });
  });

  it("「돌아가기」는 적는 칸으로 돌아가고 초점이 남는다", async () => {
    const view = mount();
    await click(view.root, "다시 도전");
    await click(view.root, "돌아가기");
    expect(view.draft().mode).toBe(null);
    expect(box(view.root, TIP)?.tag).toBe("textarea");
    expect(focusCalls(view.root)).toBe(1);
  });

  it("저장한 모습에서 눌렀으면 저장한 모습으로 돌아간다", async () => {
    const view = mount({ row: { review: saved } });
    await click(view.root, "다시 도전");
    await click(view.root, "돌아가기");
    expect(text(view.root)).toContain("돌아보기 남김");
    expect(focusCalls(view.root)).toBe(1);
  });
});

describe("b3-07 「저장하고 신청으로」", () => {
  it("retry 한 번을 보내고 적는 칸을 감춘다", async () => {
    const view = mount({ draft: { mode: "retry", text: null, reason: " 서류를 갖췄다 " } });
    await run(view);
    expect(view.saver.sent).toEqual([
      { body: { action: "retry", reason: "서류를 갖췄다" }, done: { text: "「다시 도전」 저장했어요", draftKey: draftKeyOf(view.slot.item, 6), leaves: true } },
    ]);
  });

  it("저장한 뒤 작업판에는 「N번째 도전」 줄이 선다", () => {
    const item = workCase("c1", "b1", 4, "go", { attempt: 2 });
    expect(savedLine({ id: "s", version: 2, kind: "slot", stage: 6 }, item, 4)).toEqual({ tag: "2번째 도전", tone: "blue", text: "「신청」 단계부터 다시 합니다." });
  });
});

describe("b3-08 신청하지 않고 끝난 건의 「다시 열기」", () => {
  const declined = { item: { place: "declined", result: null, finished: true, stoppedAt: 3 }, row: { result: null } } as const;

  it("「다시 도전」 대신 「다시 열기」이고, 묻지 않고 바로 저장한다", async () => {
    const view = mount(declined);
    expect(button(view.root, "다시 도전")).toBe(undefined);
    await click(view.root, "다시 열기");
    expect(view.saver.sent).toEqual([{ body: { action: "reopen" }, done: { text: "「다시 열기」 저장했어요", draftKey: draftKeyOf(view.slot.item, 6), leaves: true } }]);
  });

  it("돌아보기를 남긴 뒤에도 있다", () => {
    expect(button(mount({ ...declined, row: { result: null, review: saved } }).root, "다시 열기")?.tag).toBe("button");
  });

  it("저장한 뒤 작업판에는 「다시 열었음」 줄이 선다", () => {
    const item = workCase("c1", "b1", 3, "guided");
    expect(savedLine({ id: "s", version: 2, kind: "slot", stage: 6 }, item, 3)).toEqual({ tag: "다시 열었음", tone: "blue", text: "고객 답을 다시 적습니다." });
  });
});

describe("b3-09 선정", () => {
  it("「다시 도전」도 「다시 열기」도 없다", () => {
    const won = { item: { place: "won", result: "approved" }, row: { result: "approved" } } as const;
    for (const view of [mount(won), mount({ ...won, row: { result: "approved", review: saved } })]) {
      expect(button(view.root, "다시 도전")).toBe(undefined);
      expect(button(view.root, "다시 열기")).toBe(undefined);
    }
  });
});

describe("b3-10 권한이 없는 사람", () => {
  it("보기만 할 수 있다고 알리고 내 고객사 목록으로 보낸다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: journeyView(viewRow({ result: "rejected" }), { saves: false }) })));
    const onOpenList = vi.fn();
    const root = mountTree(<ReviewStage slot={slotOf({ stage: 6, place: "lost", result: "rejected" }, { onOpenList })} urls={URLS} />);
    mounted.push(root);
    await root.settle();
    expect(textOf(root.tree)).toContain("보기만 할 수 있음");
    expect(textOf(root.tree)).toContain("이 건의 돌아보기를 적을 권한이 없습니다. 적어야 하면 관리자에게 권한을 요청하세요.");
    expect(findAll(root.tree, (node) => node.tag === "textarea")).toEqual([]);
    await root.click(buttonsWith(root.tree, "내 고객사 목록 보기")[0]);
    expect(onOpenList).toHaveBeenCalledTimes(1);
  });
});

describe("b3-11 저장 중 · 저장 실패 · 다른 사람이 먼저", () => {
  it("저장 중에는 아래 단추가 바쁘고 안쪽 단추가 눌리지 않는다", () => {
    const view = mount({ saver: { busy: true }, row: { review: saved } });
    expect(propOf(button(view.root, "고치기"), "disabled")).toBe(true);
    expect(propOf(button(view.root, "다시 도전"), "disabled")).toBe(true);
    expect(mount({ saver: { busy: true } }).main()?.busy).toBe(true);
  });

  it("저장하는 동안에는 적는 칸을 모두 잠근다", () => {
    const locked = (busy: boolean) => propOf(find(mount({ saver: { busy } }).root.tree, (node) => node.tag === "fieldset"), "disabled");
    expect([locked(false), locked(true)]).toEqual([false, true]);
  });

  it("되돌려서 돌아왔으면 요령 칸으로 초점을 한 번 옮긴다", async () => {
    const drafts = createDrafts();
    const view = mount({ drafts });
    const focus = vi.fn();
    const box = find(view.root.tree, (node) => node.tag === "textarea" && typeof node.props.ref === "object" && node.props.ref !== null)!;
    (propOf(box, "ref") as { current: unknown }).current = { focus };
    await view.redraw();
    expect(focus).not.toHaveBeenCalled();
    drafts.set("slot:c1|b1:1:6:undone", true);
    await view.redraw();
    await view.redraw();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("「다시 열기」를 저장하는 동안 그 단추가 「저장하는 중」이다", async () => {
    const view = mount({ item: { place: "declined", result: null, finished: true }, row: { result: null }, saver: { save: () => new Promise(() => {}) } });
    await click(view.root, "다시 열기");
    expect(button(view.root, "저장하는 중")?.tag).toBe("button");
    expect(button(view.root, "다시 열기")).toBe(undefined);
  });

  it("못 저장했으면 까닭과 「다시 저장」", async () => {
    const again = vi.fn();
    const view = mount({ saver: { problem: { text: "저장하지 못했습니다. 적은 내용은 그대로 있습니다.", from: "form", stale: false, again } } });
    const alert = find(view.root.tree, (node) => node.props.role === "alert")!;
    expect(textOf(alert)).toBe("저장하지 못했습니다. 적은 내용은 그대로 있습니다.");
    await click(view.root, "다시 저장");
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("다른 사람이 먼저 저장했으면 「지금 내용 보기」", async () => {
    const showNow = vi.fn();
    const view = mount({ saver: { problem: { text: "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.", from: "form", stale: true, again: null }, showNow } });
    expect(text(view.root)).toContain("다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.");
    await click(view.root, "지금 내용 보기");
    expect(showNow).toHaveBeenCalledTimes(1);
  });

  it("모습을 바꾸면 그 까닭을 지운다", async () => {
    const clearProblem = vi.fn();
    const view = mount({ row: { review: saved }, saver: { clearProblem } });
    await click(view.root, "고치기");
    await click(view.root, "돌아가기");
    await click(view.root, "다시 도전");
    await click(view.root, "돌아가기");
    expect(clearProblem).toHaveBeenCalledTimes(4);
  });
});

describe("b3-12 끝난 건", () => {
  it("돌아보기까지 끝난 건과 신청하지 않고 끝난 건은 정책 목록에 그렇게 적힌다", () => {
    const data = work({
      policies: [policy("p1", { title: "꾸민 지원 사업" })],
      companies: [company("c1", "한빛테크", "김담당"), company("c2", "두빛물산", "김담당")],
      cases: [workCase("c1", "p1", 6, "lost", { finished: true }), workCase("c2", "p1", 6, "declined", { finished: true })],
    });
    const root = mountTree(<PolicyTab view={viewOf({ data, state: state({ tab: "policy", bucket: "p1" }) })} />, { opaque: [Bench] });
    mounted.push(root);
    expect(textOf(root.tree)).toContain("돌아보기까지 끝냈습니다");
    expect(textOf(root.tree)).toContain("신청하지 않고 끝냈습니다");
  });
});

describe("읽는 동안과 아직 아닌 건", () => {
  it("끝난 건은 읽는 중에 빈 칸 대신 회색 자리를 둔다", () => {
    const view = mount({ item: { finished: true }, read: readOf(null), opaque: [Skeleton] });
    expect(findAll(view.root.tree, (node) => node.tag === "Skeleton").length).toBeGreaterThan(0);
    expect(findAll(view.root.tree, (node) => node.tag === "textarea")).toEqual([]);
    expect(view.main()).toBe(null);
  });

  it("끝나지 않은 건은 읽는 중에도 적는 칸을 보인다", () => {
    expect(box(mount({ read: readOf(null) }).root, TIP)?.tag).toBe("textarea");
  });

  it("아직 끝난 단계가 아니면 아무것도 그리지 않는다", () => {
    const view = mount({ item: { stage: 4, place: "go", result: null } });
    expect(text(view.root)).toBe("");
    expect(view.main()).toBe(null);
  });
});
