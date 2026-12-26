import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

import { createElement } from "react";
import { buttonsWith, byTag, find, findAll, type HostNode, jsonResponse, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import type { WorkMain } from "../../policy-work/screen-types";
import { ctxOf, fakeSaver, journeyView, readOf, slotOf, TODAY, URLS, viewRow } from "../case.fixture";
import { freshResult, type ResultDraft } from "../drafts";
import type { CaseCtx, Saver } from "../types";
import { draftKeyOf, returnKeyOf } from "../use-case";
import { ResultBlock } from "./ResultBlock";
import { ResultFields } from "./ResultFields";

afterEach(() => vi.unstubAllGlobals());

function mount(over: Partial<ResultDraft> = {}, saverOver: Partial<Saver> = {}, ctxOver: Partial<CaseCtx> = {}) {
  let draft: ResultDraft = { ...freshResult(), ...over };
  let focusAt = 0;
  const onMain = vi.fn<(main: WorkMain | null) => void>();
  const saver = fakeSaver(saverOver);
  const ctx = ctxOf({ slot: slotOf({ stage: 5 }, { onMain }), saver, ...ctxOver });
  const element = () =>
    createElement(ResultBlock, {
      ctx,
      draft,
      focusAt,
      onChange: (next: ResultDraft | ((now: ResultDraft) => ResultDraft)) => {
        draft = typeof next === "function" ? next(draft) : next;
        root.update(element());
      },
    });
  const root = mountTree(element());
  return {
    root,
    ctx,
    saver,
    draft: () => draft,
    main: (): WorkMain | null => onMain.mock.calls.at(-1)?.[0] ?? null,
    focus: (at: number) => {
      focusAt = at;
      root.update(element());
    },
  };
}

type Mounted = ReturnType<typeof mount>;

const click = (screen: Mounted, label: string) => screen.root.click(buttonsWith(screen.root.tree, label)[0]);
const group = (screen: Mounted, label: string): HostNode | undefined => find(screen.root.tree, (node) => node.props.role === "group" && node.props["aria-label"] === label);
const namesIn = (screen: Mounted, label: string): string[] => byTag(group(screen, label) ?? screen.root.tree, "button").map(textOf);
const pressedIn = (screen: Mounted, label: string): string[] =>
  byTag(group(screen, label) ?? screen.root.tree, "button")
    .filter((button) => button.props["aria-pressed"] === true)
    .map(textOf);
const groupNames = (screen: Mounted): unknown[] => findAll(screen.root.tree, (node) => node.props.role === "group").map((node) => node.props["aria-label"] ?? "파일");
const labels = (screen: Mounted): string[] => byTag(screen.root.tree, "label").map(textOf);
const title = (screen: Mounted): string => textOf(byTag(screen.root.tree, "h2")[0]);
const dayInput = (screen: Mounted): HostNode | undefined => byTag(screen.root.tree, "input").find((node) => node.props.type === "date");
const areaOf = (screen: Mounted): HostNode | undefined => byTag(screen.root.tree, "textarea")[0];
const hintsOf = (screen: Mounted): string[] => byTag(screen.root.tree, "p").map(textOf);
const type = (screen: Mounted, node: HostNode | undefined, value: string) =>
  screen.root.act(() => (propOf(node, "onChange") as (event: { target: { value: string } }) => void)({ target: { value } }));
const pickFile = (screen: Mounted, file: File) =>
  screen.root.act(() =>
    (propOf(byTag(screen.root.tree, "input").find((node) => node.props.type === "file"), "onChange") as (event: unknown) => void)({ target: { files: [file], value: "" } }),
  );
const save = async (screen: Mounted) => {
  await screen.root.act(() => screen.main()?.run());
};

const DATE_HINT = "오늘로 넣었습니다. 통보서에 적힌 날과 다르면 바꿔 주세요.";
const ASK_TITLE = "결과가 나왔나요?";
const ASK_SUB = "통보받은 대로 고르세요. 신청한 뒤 그만두었으면 「포기」입니다. 아직이면 그대로 두면 됩니다.";

describe("b2-01 결과를 고르기 전", () => {
  it("물음과 안내, 선정 · 탈락 · 포기만 보인다", () => {
    const screen = mount();
    expect(title(screen)).toBe(ASK_TITLE);
    expect(hintsOf(screen)).toEqual([ASK_SUB]);
    expect(namesIn(screen, "결과")).toEqual(["선정", "탈락", "포기"]);
    expect(groupNames(screen)).toEqual(["결과"]);
    expect(labels(screen)).toEqual([]);
    expect(byTag(screen.root.tree, "input")).toEqual([]);
  });

  it("고르면 날짜 칸은 오늘로 채워져 있다", async () => {
    const screen = mount();
    await click(screen, "선정");
    expect(pressedIn(screen, "결과")).toEqual(["선정"]);
    expect(propOf(dayInput(screen), "value")).toBe(TODAY);
  });
});

describe("b2-02 선정", () => {
  it("선정된 날 · 받는 금액 · 승인서 파일 칸이 나오고 날은 오늘까지다", async () => {
    const screen = mount();
    await click(screen, "선정");
    expect(labels(screen)).toEqual(["선정된 날 *", "받는 금액 (선택)"]);
    expect(hintsOf(screen)).toContain(DATE_HINT);
    expect(propOf(dayInput(screen), "max")).toBe(TODAY);
    const amount = byTag(screen.root.tree, "input").find((node) => node.props.inputMode === "numeric");
    expect(propOf(amount, "placeholder")).toBe("원 단위 숫자");
    const file = find(screen.root.tree, (node) => node.props.role === "group" && node.props["aria-label"] === undefined);
    expect(textOf(file ?? screen.root.tree)).toBe("승인서나 선정 통보서 (선택)파일 고르기고른 파일이 없습니다");
  });

  it("금액은 적은 대로 초안에 남는다", async () => {
    const screen = mount({ result: "approved" });
    await type(screen, byTag(screen.root.tree, "input").find((node) => node.props.inputMode === "numeric"), "3000");
    expect(screen.draft().amount).toBe("3000");
  });
});

describe("b2-03 탈락", () => {
  it("이유 단추 다섯, 탈락한 날, 기관이 말한 내용(500자)이 나온다", async () => {
    const screen = mount();
    await click(screen, "탈락");
    expect(namesIn(screen, "탈락한 이유")).toEqual(["요건이 안 맞음", "점수가 모자람", "서류가 모자람", "예산이 먼저 끝남", "기타"]);
    expect(textOf(screen.root.tree)).toContain("탈락한 이유 *");
    expect(labels(screen)).toEqual(["탈락한 날 *", "기관이 말한 내용 (선택)"]);
    expect(hintsOf(screen)).toContain(DATE_HINT);
    expect(propOf(dayInput(screen), "max")).toBe(TODAY);
    expect(propOf(areaOf(screen), "maxLength")).toBe(500);
    expect(propOf(areaOf(screen), "placeholder")).toBe("들은 그대로 적어 주세요");
  });

  it("이유는 하나만 고른다", async () => {
    const screen = mount({ result: "rejected" });
    await click(screen, "서류가 모자람");
    await click(screen, "예산이 먼저 끝남");
    expect(pressedIn(screen, "탈락한 이유")).toEqual(["예산이 먼저 끝남"]);
    expect(screen.draft().category).toBe("budget");
  });

  it("자세한 이유 줄은 「요건이 안 맞음」(여섯)과 「기타」(하나)에만 나오고 안 골라도 저장된다", async () => {
    const screen = mount({ result: "rejected" });
    for (const name of ["점수가 모자람", "서류가 모자람", "예산이 먼저 끝남"]) {
      await click(screen, name);
      expect(group(screen, "자세한 이유")).toBe(undefined);
    }
    await click(screen, "요건이 안 맞음");
    expect(namesIn(screen, "자세한 이유")).toEqual(["매출 조건", "신용점수", "기존 대출이 많음", "업력", "안 되는 업종", "다른 지원과 겹침"]);
    expect(screen.main()?.on).toBe(true);
    await click(screen, "기타");
    expect(namesIn(screen, "자세한 이유")).toEqual(["이유를 안 알려 줌"]);
    expect(screen.draft().category).toBe("other");
  });

  it("큰 묶음을 바꾸면 자세한 것은 비워지고, 다시 누르면 묶음 값으로 돌아간다", async () => {
    const screen = mount({ result: "rejected" });
    await click(screen, "요건이 안 맞음");
    await click(screen, "신용점수");
    expect(screen.draft().category).toBe("credit");
    await click(screen, "요건이 안 맞음");
    expect(screen.draft().category).toBe("credit");
    await click(screen, "신용점수");
    expect(screen.draft().category).toBe("requirement");
    await click(screen, "업력");
    await click(screen, "서류가 모자람");
    await click(screen, "요건이 안 맞음");
    expect(screen.draft().category).toBe("requirement");
  });

  it("옛 값 「정책우선도평가」는 「점수가 모자람」이 눌려 있고 값을 그대로 둔다. 그 단추와 펼침 목록은 없다", async () => {
    const screen = mount({ result: "rejected", category: "priority" });
    expect(pressedIn(screen, "탈락한 이유")).toEqual(["점수가 모자람"]);
    await click(screen, "점수가 모자람");
    expect(screen.draft().category).toBe("priority");
    expect(textOf(screen.root.tree)).not.toContain("정책우선도평가");
    expect(byTag(screen.root.tree, "select")).toEqual([]);
  });
});

describe("b2-04 포기", () => {
  it("이유 넷이 나오고 다시 누르면 풀린다", async () => {
    const screen = mount();
    await click(screen, "포기");
    expect(namesIn(screen, "포기한 이유")).toEqual(["고객이 원하지 않음", "자격이 안 됨", "다른 정책으로 진행", "기타"]);
    expect(textOf(screen.root.tree)).toContain("포기한 이유 (선택)");
    expect(labels(screen)).toEqual(["포기한 날 *"]);
    await click(screen, "자격이 안 됨");
    expect(pressedIn(screen, "포기한 이유")).toEqual(["자격이 안 됨"]);
    await click(screen, "자격이 안 됨");
    expect(pressedIn(screen, "포기한 이유")).toEqual([]);
    expect(screen.draft().dropWhy).toBe("");
  });

  it("날은 「오늘로 넣었습니다. 다르면 바꿔 주세요.」이고 오늘까지다", () => {
    const screen = mount({ result: "dropped" });
    expect(hintsOf(screen)).toContain("오늘로 넣었습니다. 다르면 바꿔 주세요.");
    expect(propOf(dayInput(screen), "max")).toBe(TODAY);
  });

  it("「기타」를 고르면 500자 적는 칸이 나오고 초점이 간다", async () => {
    const screen = mount({ result: "dropped" });
    expect(byTag(screen.root.tree, "textarea")).toEqual([]);
    await click(screen, "기타");
    expect(labels(screen)).toEqual(["어떤 이유인가요? (선택)", "포기한 날 *"]);
    expect(propOf(areaOf(screen), "maxLength")).toBe(500);
    await type(screen, areaOf(screen), "사정이 생김");
    expect(screen.draft().dropMemo).toBe("사정이 생김");
    await click(screen, "기타");
    expect(byTag(screen.root.tree, "textarea")).toEqual([]);
  });
});

describe("b2-05 빠진 것이 있으면 누르면 저장되지 않는다", () => {
  const marked = (screen: Mounted): string[] => findAll(screen.root.tree, (node) => node.props["data-empty"] === true).map((node) => (node.tag === "button" ? textOf(node) : node.tag));

  it("결과를 고르기 전", async () => {
    const screen = mount();
    expect(screen.main()).toMatchObject({ label: "저장하고 돌아보기로", on: false, why: "결과를 골라 주세요.", busy: false });
    expect(marked(screen)).toEqual(["선정", "탈락", "포기"]);
    await save(screen);
    expect(screen.saver.sent).toEqual([]);
  });

  it("탈락한 이유를 고르기 전", async () => {
    const screen = mount({ result: "rejected" });
    expect(screen.main()?.why).toBe("탈락한 이유를 골라 주세요.");
    expect(marked(screen)).toEqual(["요건이 안 맞음", "점수가 모자람", "서류가 모자람", "예산이 먼저 끝남", "기타"]);
    await save(screen);
    expect(screen.saver.sent).toEqual([]);
  });

  it.each([
    ["선정", "선정된 날을 골라 주세요."],
    ["탈락", "탈락한 날을 골라 주세요."],
    ["포기", "포기한 날을 골라 주세요."],
  ])("%s 의 날을 지웠을 때", async (name, why) => {
    const screen = mount({ category: "score" });
    await click(screen, name);
    await type(screen, dayInput(screen), "");
    expect(screen.main()).toMatchObject({ on: false, why });
    expect(marked(screen)).toEqual(["input"]);
    await save(screen);
    expect(screen.saver.sent).toEqual([]);
  });

  it("신청한 날보다 앞선 날을 고르면 저장하지 않는다. 신청한 날부터는 된다", async () => {
    // 통로가 준 줄이라 신청한 때가 글자다.
    const row = JSON.parse(JSON.stringify(viewRow({ stage: "applied", appliedAt: new Date("2026-12-18T08:00:00+09:00") }))) as ReturnType<typeof viewRow>;
    const screen = mount({ result: "approved" }, {}, { read: readOf(journeyView(row)) });
    await type(screen, dayInput(screen), "2026-12-17");
    expect(screen.main()).toMatchObject({ on: false, why: "결과 날짜는 신청 날짜보다 앞설 수 없습니다." });
    await save(screen);
    expect(screen.saver.sent).toEqual([]);
    await type(screen, dayInput(screen), "2026-12-18");
    expect(screen.main()).toMatchObject({ on: true, why: "" });
  });

  it("금액이 숫자가 아니면 흐린 단추를 누른 뒤에 그 칸에 까닭을 잇는다", async () => {
    const screen = mount({ result: "approved", amount: "5000만원" });
    const amount = () => byTag(screen.root.tree, "input").find((node) => node.props.inputMode === "numeric");
    expect([amount()?.props["aria-invalid"], amount()?.props["aria-describedby"]]).toEqual([undefined, undefined]);
    await screen.root.act(() => screen.main()?.onMissed?.());
    const why = String(amount()?.props["aria-describedby"]);
    expect(amount()?.props["aria-invalid"]).toBe(true);
    expect(textOf(find(screen.root.tree, (node) => node.props.id === why) ?? "")).toBe("받는 금액은 원 단위 숫자로만 적어 주세요. 예: 50000000");
  });
});

describe("저장", () => {
  it("저장하면 결과 · 날 · 끝난 줄로 바뀐다는 뜻을 함께 보낸다", async () => {
    const screen = mount({ result: "approved" });
    expect(screen.main()).toMatchObject({ on: true, why: "" });
    await save(screen);
    expect(screen.saver.sent).toEqual([
      {
        body: { action: "result", result: "approved", on: TODAY, amount: null, uploadIds: [] },
        done: { text: "「결과 · 선정」 저장했어요", draftKey: draftKeyOf(screen.ctx.slot.item, 5), leaves: true },
      },
    ]);
  });

  it.each([
    ["rejected", "「결과 · 탈락」 저장했어요"],
    ["dropped", "「결과 · 포기」 저장했어요"],
  ] as const)("%s 의 알림 글", async (result, text) => {
    const screen = mount({ result, category: "score" });
    await save(screen);
    expect(screen.saver.sent[0].done.text).toBe(text);
  });

  it("사람이 고른 파일은 저장할 때 올리고 번호를 초안에 남긴다", async () => {
    const fetch = vi.fn(async () => jsonResponse({ success: true, data: { id: "u9" } }));
    vi.stubGlobal("fetch", fetch);
    const screen = mount({ result: "approved" });
    await pickFile(screen, new File(["x"], "승인서_예시.pdf"));
    expect(textOf(screen.root.tree)).toContain("다른 파일 고르기승인서_예시.pdf");
    expect(fetch).not.toHaveBeenCalled();
    await save(screen);
    expect(fetch).toHaveBeenCalledWith(URLS.upload, expect.objectContaining({ method: "POST" }));
    expect(screen.saver.sent[0].body).toMatchObject({ uploadIds: ["u9"] });
    expect(screen.draft().file).toMatchObject({ id: "u9", name: "승인서_예시.pdf" });
  });
});

describe("b2-07 올라온 파일이 선정 통보서라고 답하고 온 때", () => {
  const file = { name: "통보서_예시.pdf", id: "u1", file: null };
  const answered = () => mount({ result: "approved", fromFile: true, file });
  const DATE_ASK = "올라온 파일을 보고 「선정」을 골라 두었습니다. 날짜를 확인하고 저장하세요. 결과가 다르면 다시 고르면 됩니다.";

  it("제목과 안내가 날짜를 묻고 그 파일이 붙어 있다", () => {
    const screen = answered();
    expect(title(screen)).toBe("선정된 날이 맞나요?");
    expect(hintsOf(screen)[0]).toBe(DATE_ASK);
    const link = byTag(screen.root.tree, "a")[0];
    expect(textOf(link)).toBe("통보서_예시.pdf");
    expect(propOf(link, "href")).toBe(`${URLS.upload}/u1`);
  });

  it("focusAt 이 오르면 날짜 칸으로 초점이 간다", () => {
    const screen = answered();
    const focus = vi.fn();
    (propOf(dayInput(screen), "ref") as { current: unknown }).current = { focus };
    screen.focus(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("다른 결과를 고르면 원래 제목, 다시 「선정」이면 파일을 보고 답한 것으로 본다", async () => {
    const screen = answered();
    await click(screen, "탈락");
    expect(title(screen)).toBe(ASK_TITLE);
    expect(hintsOf(screen)[0]).toBe(ASK_SUB);
    await click(screen, "선정");
    expect(title(screen)).toBe("선정된 날이 맞나요?");
    expect(screen.draft().fromFile).toBe(true);
  });

  it("미리 붙은 파일은 다시 올리지 않고 선정 본문에 싣는다", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const screen = answered();
    await save(screen);
    expect(screen.saver.sent[0].body).toMatchObject({ result: "approved", uploadIds: ["u1"] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("다른 결과로 바꿔 저장하면 그 파일을 싣지 않는다", async () => {
    const screen = mount({ result: "rejected", category: "score", fromFile: true, file });
    await save(screen);
    expect(screen.saver.sent[0].body).toMatchObject({ result: "rejected", uploadIds: [] });
  });
});

describe("b2-09 저장 중 · 실패 · 겹침", () => {
  it("저장하는 동안 아래 단추에 저장하는 중이라고 알린다", () => {
    expect(mount({ result: "approved" }, { busy: true }).main()?.busy).toBe(true);
  });

  it("못 저장했으면 까닭과 「다시 저장」", async () => {
    const again = vi.fn();
    const screen = mount({ result: "approved" }, { problem: { text: "저장하지 못했습니다. 적은 내용은 그대로 있습니다.", from: "form", stale: false, again } });
    expect(hintsOf(screen)).toContain("저장하지 못했습니다. 적은 내용은 그대로 있습니다.");
    await click(screen, "다시 저장");
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("다른 사람이 먼저 저장했으면 「지금 내용 보기」", async () => {
    const showNow = vi.fn();
    const screen = mount(
      { result: "approved" },
      { problem: { text: "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.", from: "form", stale: true, again: null }, showNow },
    );
    expect(hintsOf(screen)).toContain("다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.");
    await click(screen, "지금 내용 보기");
    expect(showNow).toHaveBeenCalledTimes(1);
  });
});

describe("b2-10 카드의 결과 칸도 같은 이름을 쓴다", () => {
  it("「선정」 「탈락」 「포기」이고 「됐어요」 「떨어졌어요」는 없다", () => {
    const screen = mount();
    expect(namesIn(screen, "결과")).toEqual(["선정", "탈락", "포기"]);
    expect(textOf(screen.root.tree)).not.toContain("됐어요");
    expect(textOf(screen.root.tree)).not.toContain("떨어졌어요");
  });

  it("탈락한 날이 이미 적힌 건에 까닭만 물으면 날짜 칸이 없다", () => {
    const labelsOf = (askDay?: boolean) =>
      byTag(
        mountTree(<ResultFields draft={{ ...freshResult(), result: "rejected" }} onChange={() => {}} empty={null} today={TODAY} upload={URLS.upload} askDay={askDay} />).tree,
        "label",
      ).map(textOf);
    expect(labelsOf()).toEqual(["탈락한 날 *", "기관이 말한 내용 (선택)"]);
    expect(labelsOf(false)).toEqual(["기관이 말한 내용 (선택)"]);
  });
});

it("저장하는 동안에는 이 묶음의 칸을 모두 잠근다", () => {
  const locked = (busy: boolean) => propOf(byTag(mount({ result: "rejected" }, { busy }).root.tree, "fieldset")[0], "disabled");
  expect([locked(false), locked(true)]).toEqual([false, true]);
});

describe("b2-06 「되돌리기」로 돌아온 칸", () => {
  async function focusesWith(undone: boolean): Promise<number> {
    const screen = mount({ result: "approved" });
    const { slot } = screen.ctx;
    if (undone) slot.drafts.set(returnKeyOf(slot.item, 5), true);
    let focused = 0;
    const choices = findAll(screen.root.tree, (node) => node.props.ref !== undefined && find(node, (child) => child.props["aria-label"] === "결과") !== undefined)[0];
    (propOf(choices, "ref") as { current: unknown }).current = {
      querySelector: (selector: string) => (selector === '[aria-pressed="true"]' ? { focus: () => void (focused += 1) } : null),
    };
    for (let drawn = 0; drawn < 2; drawn++) {
      screen.focus(0);
      await screen.root.settle();
    }
    return focused;
  }

  it("골라 둔 결과로 초점을 한 번만 옮긴다", async () => {
    expect(await focusesWith(true)).toBe(1);
  });

  it("되돌려 온 것이 아니면 초점을 옮기지 않는다", async () => {
    expect(await focusesWith(false)).toBe(0);
  });
});
