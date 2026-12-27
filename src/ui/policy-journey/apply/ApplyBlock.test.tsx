import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import type { JourneyView } from "../../../serve/policy-journey/read";
import { buttonsWith, byTag, find, findAll, mountTree, propOf, textOf, type HostNode, type Root } from "../../policy-deadline/test-kit";
import type { SlotProps, WorkMain, WorkSaved, WorkToast } from "../../policy-work/screen-types";
import { policy, TODAY } from "../../policy-work/work.fixture";
import { LATEST } from "../../policy-work/work-drafts";
import { ctxOf, fakeSaver, journeyView, outcomeView, readOf, slotOf, unlinked, URLS, viewRow } from "../case.fixture";
import { freshApply, type ApplyDraft } from "../drafts";
import { ApplyStage } from "../stages";
import type { CaseCtx, LastSave, Saver } from "../types";
import { draftKeyOf, returnKeyOf, useCase, useStageDraft } from "../use-case";
import { ApplyBlock } from "./ApplyBlock";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("../docs/CaseDocs", () => ({ CaseDocs: () => null }));
vi.mock("../ask/Bands", () => ({ LinkBand: () => null, FileBand: () => null }));

afterEach(() => vi.unstubAllGlobals());

const PICK_TITLE = "이미 다른 화면에 적었다면 여기서 고르세요";

interface Setup {
  view?: JourneyView | null;
  item?: Parameters<typeof slotOf>[0];
  saver?: Partial<Saver>;
  draft?: Partial<ApplyDraft>;
  category?: string;
}

/** 저장기는 누른 것만 모으고, 적던 글은 화면처럼 보관함에 둔다. */
function setup({ view = journeyView(), item, saver: over, draft, category }: Setup = {}) {
  const published: { main: WorkMain | null } = { main: null };
  const slot = slotOf(item, {
    onMain: (main) => void (published.main = main),
    ...(category && { policy: policy("b1", { category }) }),
  });
  const key = draftKeyOf(slot.item, 4);
  if (draft) slot.drafts.set(key, { ...freshApply(), ...draft });
  const saver = fakeSaver(over);
  const ctx = ctxOf({ slot, saver, read: readOf(view) });
  const root = mountTree(createElement(Board, { ctx }));
  return {
    root,
    ctx,
    saver,
    main: () => published.main!,
    draft: () => slot.drafts.get<ApplyDraft>(key),
    update: async (next: Partial<CaseCtx>) => {
      root.update(createElement(Board, { ctx: { ...ctx, ...next } }));
      await root.settle();
    },
  };
}

function Board({ ctx }: { ctx: CaseCtx }) {
  const [draft, onChange] = useStageDraft(ctx, 4, freshApply);
  return createElement(ApplyBlock, { ctx, draft, onChange });
}

const button = (root: Root, text: string | RegExp) => buttonsWith(root.tree, text)[0];
const inputOf = (root: Root, type: string) => byTag(root.tree, "input").find((node) => node.props.type === type)!;
const emptyNodes = (root: Root) => findAll(root.tree, (node) => node.props["data-empty"] === true);
const type = (root: Root, node: HostNode, value: string) => root.act(() => (propOf(node, "onChange") as (event: unknown) => void)({ target: { value } }));
const pickFile = (root: Root, name: string) =>
  root.act(() => (propOf(inputOf(root, "file"), "onChange") as (event: unknown) => void)({ target: { files: [new File(["x"], name)], value: "" } }));
const openFold = (root: Root) => root.click(button(root, new RegExp(PICK_TITLE)));
const rowsOf = (root: Root) => byTag(root.tree, "li").map((li) => textOf(li));
const linkedBand = (root: Root) => find(root.tree, (node) => node.props["data-linked"] === true);

/** 초점을 옮기라고 한 곳을 모은다. */
function watchFocus(root: Root): string[] {
  const asked: string[] = [];
  const box = find(root.tree, (node) => node.tag === "fieldset" && node.props.ref !== undefined)!;
  (propOf(box, "ref") as { current: unknown }).current = { querySelector: (selector: string) => ({ focus: () => void asked.push(selector) }) };
  return asked;
}

const link = (over: Partial<LastSave> = {}): LastSave => ({
  body: { action: "link-outcome", outcomeId: "o1" },
  stage: 4,
  attempt: 1,
  back: { action: "undo", eventId: "e1" },
  from: "form",
  leaves: false,
  eventId: "e1",
  version: 2,
  draft: null,
  ...over,
});
const linkedRow = (over: Parameters<typeof outcomeView>[0] = {}) => viewRow({ outcome: outcomeView({ policyName: "운전자금 신청", appliedAt: "2026-12-16", ...over }) });

describe("신청했나요", () => {
  it("b1-01 머리와 설명을 시안 글 그대로 보이고, 다시 도전이면 몇 번째인지 붙인다", () => {
    const first = textOf(setup().root.tree);
    expect(first).toContain("신청했나요?");
    expect(first).toContain("접수증이나 접수 번호를 남기면 결과를 기다리는 건이 됩니다. 아직이면 그대로 두면 됩니다.");
    expect(first).not.toContain("번째 도전");
    expect(textOf(setup({ item: { attempt: 2 } }).root.tree)).toContain("2번째 도전");
  });

  it("b1-02 안 이은 신청이 있으면 접힌 줄에 건수를 보이고, 지금 묻고 있는 것은 뺀다", async () => {
    const asked = unlinked({ id: "o9", policyName: "묻는 중" });
    const view = journeyView(viewRow({ suggestion: { kind: "link", key: "k", outcome: asked } }), {
      unlinked: [unlinked({ id: "o2", policyName: "새 신청" }), asked, unlinked({ id: "o3", policyName: "옛 신청" })],
    });
    const { root } = setup({ view });
    expect(textOf(root.tree)).toContain(`${PICK_TITLE} · 2건`);
    expect(rowsOf(root)).toHaveLength(0);
    await openFold(root);
    expect(rowsOf(root).map((row) => row.slice(0, 4))).toEqual(["새 신청", "옛 신청"]);
  });

  it.each([
    ["안 이은 신청이 없으면", {}],
    ["이미 이은 신청이 있으면", { view: journeyView(linkedRow(), { unlinked: [unlinked({ id: "o2" })] }) }],
    ["다시 도전이면", { view: journeyView(viewRow(), { unlinked: [unlinked()] }), item: { attempt: 2 } }],
    ["읽지 못했으면", { view: null }],
  ])("b1-02 %s 접힌 줄이 없다", (_, over) => {
    expect(textOf(setup(over).root.tree)).not.toContain(PICK_TITLE);
  });

  it("b1-03 펼치면 설명과 이름 · 신청한 날 · 적은 곳 · 근거를 보인다", async () => {
    const view = journeyView(viewRow(), {
      unlinked: [
        unlinked({ id: "a", policyName: "소상공인 정책자금(운전)", appliedAt: "2026-12-20", proof: "number" }),
        unlinked({ id: "b", policyName: "운전자금 신청", appliedAt: "2026-12-16", card: false, proof: null }),
        unlinked({ id: "c", policyName: "시설자금", appliedAt: "2026-11-02", card: false, proof: "file", ended: { result: "rejected", on: "2026-12-01" } }),
      ],
    });
    const { root } = setup({ view });
    await openFold(root);
    expect(textOf(root.tree)).toContain("적힌 이름이 조금 달라도 같은 신청이면 이으세요. 누르면 바로 저장되고, 되돌릴 수 있습니다.");
    expect(rowsOf(root)).toEqual([
      "소상공인 정책자금(운전)이 건에 잇기12/20 신청 · 김담당이 「AI 피드백」에 적음 · 접수 번호 있음",
      "운전자금 신청이 건에 잇기12/16 신청 · 김담당이 고객사 상세의 「성과」 탭에 적음 · 접수증도 접수 번호도 없음",
      "시설자금이 건에 잇기11/2 신청 · 김담당이 고객사 상세의 「성과」 탭에 적음 · 접수증 있음 · 12/1 탈락",
    ]);
    expect(buttonsWith(root.tree, "이 건에 잇기")).toHaveLength(3);
  });

  it.each([
    ["근거가 있으면", { proof: "number" as const }, true],
    ["결과가 났으면", { proof: null, ended: { result: "approved" as const, on: null } }, true],
    ["근거가 없으면", { proof: null }, false],
  ])("b1-04 「이 건에 잇기」는 바로 저장하고, %s 적는 칸이 끝나는지가 맞다", async (_, over, leaves) => {
    const { root, saver } = setup({ view: journeyView(viewRow(), { unlinked: [unlinked(over)] }) });
    await openFold(root);
    await root.click(button(root, "이 건에 잇기"));
    expect(saver.sent).toEqual([{ body: { action: "link-outcome", outcomeId: "o1" }, done: { text: "「신청 기록 이음」 저장했어요", leaves } }]);
  });

  it("b1-04 근거 없는 신청을 이으면 「이은 신청」과 「되돌리기」가 있고 저장 단추 이름은 그대로다", async () => {
    let undone = 0;
    const { root, main, saver } = setup({ view: journeyView(linkedRow()), saver: { last: link(), undo: () => void (undone += 1) } });
    const band = textOf(linkedBand(root)!);
    expect(band).toContain("이은 신청운전자금 신청");
    expect(band).toContain("접수증이나 접수 번호가 필요합니다. 아래에 넣고 저장하면 이 기록에 더해집니다.");
    expect(main().label).toBe("저장하고 결과로");
    await root.click(button(root, "되돌리기"));
    expect(undone).toBe(1);

    await type(root, inputOf(root, "text"), "2026-3");
    await root.act(() => main().run());
    expect(saver.sent[0].body).toEqual({ action: "apply", uploadId: null, receiptNo: "2026-3", appliedOn: "2026-12-16", kind: null });
  });

  it("b1-04 방금 이은 것이 아니면 「되돌리기」가 없다", () => {
    const { root } = setup({ view: journeyView(linkedRow()) });
    expect(textOf(linkedBand(root)!)).toContain("이은 신청운전자금 신청");
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(0);
  });

  it("b1-05 이으면 날짜가 그 신청의 날로, 되돌리면 접힌 줄과 오늘로 돌아오고 초점이 따라간다", async () => {
    const before = journeyView(viewRow(), { unlinked: [unlinked({ proof: null })] });
    const { root, update } = setup({ view: before });
    const asked = watchFocus(root);
    const date = () => propOf(inputOf(root, "date"), "value");
    expect(date()).toBe(TODAY);
    expect(textOf(root.tree)).toContain("오늘로 넣었습니다. 다르면 바꿔 주세요.");

    await update({ read: readOf(journeyView(linkedRow())), saver: fakeSaver({ last: link() }) });
    expect(date()).toBe("2026-12-16");
    expect(textOf(root.tree)).toContain("이은 신청에 적힌 날입니다. 다르면 바꿔 주세요.");
    expect(textOf(root.tree)).not.toContain(PICK_TITLE);
    expect(asked).toEqual(["[data-linked] button"]);

    await update({ read: readOf(before), saver: fakeSaver() });
    expect(date()).toBe(TODAY);
    expect(textOf(root.tree)).toContain(PICK_TITLE);
    expect(asked).toEqual(["[data-linked] button", "[data-pick] button[aria-expanded]"]);
  });

  it("b1-05 사람이 고친 날은 이어도 덮지 않는다", async () => {
    const { root } = setup({ view: journeyView(linkedRow()), draft: { day: "2026-12-10" } });
    expect(propOf(inputOf(root, "date"), "value")).toBe("2026-12-10");
  });

  it("b1-10 빠진 것을 하나씩 알리고 그 칸에 표시를 단다. 저장하지 않는다", async () => {
    const { root, main, saver } = setup({ category: "기타" });
    expect(main()).toMatchObject({ label: "저장하고 결과로", on: false, why: "접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다." });
    expect(emptyNodes(root).map((node) => textOf(node))).toEqual(["파일 고르기"]);

    await type(root, inputOf(root, "text"), "2026-1");
    await type(root, inputOf(root, "date"), "");
    expect(main()).toMatchObject({ on: false, why: "신청한 날을 골라 주세요." });
    expect(emptyNodes(root).map((node) => node.props.type)).toEqual(["date"]);

    await type(root, inputOf(root, "date"), TODAY);
    expect(main()).toMatchObject({ on: false, why: "정책 종류를 골라 주세요." });
    expect(emptyNodes(root).map((node) => node.tag)).toEqual(["select"]);

    await root.act(() => main().run());
    expect(saver.sent).toHaveLength(0);

    await type(root, byTag(root.tree, "select")[0], "other");
    expect(main()).toMatchObject({ on: true, why: "" });
  });

  it("b1-09 정책 분야로 정해지거나 이은 신청이 있으면 종류를 묻지 않는다", () => {
    expect(textOf(setup().root.tree)).not.toContain("정책 종류");
    expect(textOf(setup({ category: "기타" }).root.tree)).toContain("정책 종류 *");
    expect(textOf(setup({ category: "기타", view: journeyView(linkedRow()) }).root.tree)).not.toContain("정책 종류");
  });

  it("b1-11 저장하면 「신청」 알림을 부탁하고 적던 글을 비우며 끝난 줄로 넘긴다", async () => {
    const { root, main, saver } = setup();
    await type(root, inputOf(root, "text"), "2026-1");
    await root.act(() => main().run());
    expect(saver.sent).toEqual([
      {
        body: { action: "apply", uploadId: null, receiptNo: "2026-1", appliedOn: TODAY, kind: null },
        done: { text: "「신청」 저장했어요", draftKey: "slot:c1|b1:1:4", leaves: true },
      },
    ]);
  });

  it("b1-12 「신청 안 함」을 누르면 왜 신청하지 않는지 묻고 「돌아가기」로 돌아온다", async () => {
    const { root, main } = setup();
    const asked = watchFocus(root);
    await root.click(button(root, "신청 안 함"));
    const text = textOf(root.tree);
    expect(text).toContain("왜 우리가 신청하지 않나요?");
    expect(text).toContain("저장하면 이 건은 「신청 안 함」으로 끝납니다. 우리가 이미 신청했다면 「돌아가기」를 눌러 접수증이나 접수 번호를 적으세요.");
    expect(text).not.toContain("고른 파일이 없습니다");
    expect(byTag(root.tree, "input")).toHaveLength(0);
    expect(main().label).toBe("저장하고 끝내기");

    await root.click(button(root, "돌아가기"));
    expect(textOf(root.tree)).toContain("신청했나요?");
    expect(main().label).toBe("저장하고 결과로");
    expect(asked).toEqual([`[aria-label="신청하지 않는 이유"] button`, "[data-open-drop]"]);
  });

  it("b1-13 다섯 이유 가운데 고르고, 「기타」는 500자 글을 적는다", async () => {
    const { root, main, saver } = setup({ draft: { mode: "exclude" } });
    const asked = watchFocus(root);
    const group = find(root.tree, (node) => node.props["aria-label"] === "신청하지 않는 이유")!;
    expect(byTag(group, "button").map((node) => textOf(node))).toEqual([...DISMISS_REASONS]);
    expect(textOf(root.tree)).toContain("이유 *");
    expect(main()).toMatchObject({ on: false, why: "이유를 골라 주세요." });
    expect(emptyNodes(root)).toHaveLength(DISMISS_REASONS.length);
    expect(byTag(root.tree, "textarea")).toHaveLength(0);

    await root.click(button(root, "기타"));
    const area = byTag(root.tree, "textarea")[0];
    expect(textOf(root.tree)).toContain("어떤 이유인가요? *");
    expect(propOf(area, "maxLength")).toBe(500);
    expect(main()).toMatchObject({ on: false, why: "어떤 이유인지 적어 주세요." });
    expect(emptyNodes(root).map((node) => node.tag)).toEqual(["textarea"]);
    expect(asked).toEqual(["textarea"]);

    await type(root, area, "고객 사정");
    await root.act(() => main().run());
    expect(saver.sent).toEqual([
      {
        body: { action: "decide", decision: "exclude", dismissReason: "기타", memo: "고객 사정" },
        done: { text: "「신청 안 함」 저장했어요", draftKey: "slot:c1|b1:1:4", leaves: true },
      },
    ]);
  });

  it("b1-16 저장하는 동안에는 저장 · 잇기 · 「신청 안 함」을 누를 수 없다", async () => {
    const { root, main } = setup({ view: journeyView(viewRow(), { unlinked: [unlinked()] }), saver: { busy: true } });
    await openFold(root);
    expect(main().busy).toBe(true);
    expect(propOf(button(root, "이 건에 잇기"), "disabled")).toBe(true);
    expect(propOf(button(root, "신청 안 함"), "disabled")).toBe(true);
  });

  it("저장하는 동안에는 이 묶음의 칸을 모두 잠근다", () => {
    const locked = (busy: boolean) => propOf(find(setup({ saver: { busy } }).root.tree, (node) => node.tag === "fieldset"), "disabled");
    expect([locked(false), locked(true)]).toEqual([false, true]);
  });

  it("되돌려서 돌아왔으면 이 묶음으로 초점을 한 번 옮긴다", async () => {
    const { root, ctx, update } = setup();
    let focused = 0;
    const box = find(root.tree, (node) => node.tag === "fieldset")!;
    (propOf(box, "ref") as { current: unknown }).current = { focus: () => void (focused += 1) };
    await update({});
    expect(focused).toBe(0);
    ctx.slot.drafts.set(returnKeyOf(ctx.slot.item, 4), true);
    await update({});
    await update({});
    expect(focused).toBe(1);
  });

  it("b1-17 저장하지 못하면 적은 것을 둔 채 「다시 저장」을 보인다", async () => {
    let again = 0;
    const problem = { text: "저장하지 못했습니다. 적은 내용은 그대로 있습니다.", from: "form" as const, stale: false, again: () => void (again += 1) };
    const { root } = setup({ saver: { problem }, draft: { receiptNo: "2026-1", file: { name: "접수증.pdf", id: null, file: null } } });
    expect(textOf(root.tree)).toContain("저장하지 못했습니다. 적은 내용은 그대로 있습니다.");
    expect(textOf(root.tree)).toContain("접수증.pdf");
    expect(propOf(inputOf(root, "text"), "value")).toBe("2026-1");
    await root.click(button(root, "다시 저장"));
    expect(again).toBe(1);
  });

  it("b1-18 다른 사람이 먼저 저장했으면 「지금 내용 보기」를 보이고 적은 것은 남는다", async () => {
    let shown = 0;
    const problem = { text: "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요.", from: "form" as const, stale: true, again: null };
    const { root } = setup({ saver: { problem, showNow: () => void (shown += 1) }, draft: { receiptNo: "2026-1" } });
    expect(textOf(root.tree)).toContain(problem.text);
    expect(buttonsWith(root.tree, "다시 저장")).toHaveLength(0);
    await root.click(button(root, "지금 내용 보기"));
    expect(shown).toBe(1);
    expect(propOf(inputOf(root, "text"), "value")).toBe("2026-1");
  });

  it.each([
    ["저장 실패는 지운다 — 「다시 저장」이 옛 값을 보내지 않는다", false, 1],
    ["겹친 저장 알림은 남긴다 — 「지금 내용 보기」가 필요하다", true, 0],
  ])("고쳐 적으면 %s", async (_, stale, expected) => {
    let cleared = 0;
    const problem = { text: "실패", from: "form" as const, stale, again: null };
    const { root } = setup({ saver: { problem, clearProblem: () => void (cleared += 1) } });
    await type(root, inputOf(root, "text"), "1");
    expect(cleared).toBe(expected);
  });
});

/** 진짜 저장 고리를 태운다 — 통신만 꾸민다. */
function live(view: JourneyView = journeyView(viewRow({ version: 0 })), refuse = 0) {
  const posts: { url: string; body: unknown }[] = [];
  let refusals = refuse;
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (init.method !== "POST") return answer(200, { success: true, data: view });
    if (url === URLS.upload) {
      posts.push({ url, body: "file" });
      return answer(200, { success: true, data: { id: "f9" } });
    }
    posts.push({ url, body: JSON.parse(String(init.body)) });
    if (refusals-- > 0) return answer(500, { success: false, error: { message: "저장하지 못했습니다. 적은 내용은 그대로 있습니다." } });
    return answer(200, { success: true, data: { version: 1, eventIds: ["e1"] } });
  });
  const published: { main: WorkMain | null; saved: WorkSaved[]; told: WorkToast[] } = { main: null, saved: [], told: [] };
  const slot: SlotProps = slotOf(
    { version: 0 },
    {
      onMain: (main) => void (published.main = main),
      onSaved: (saved) => {
        slot.drafts.set(LATEST, `case:${slot.item.id}`);
        published.saved.push(saved);
      },
      onNotice: (toast) => void published.told.push(toast),
    },
  );
  const root = mountTree(createElement(Live, { slot }));
  return { root, posts, main: () => published.main!, saved: published.saved, told: published.told, draft: () => slot.drafts.get<ApplyDraft>(draftKeyOf(slot.item, 4)) };
}

function Live({ slot }: { slot: SlotProps }) {
  const ctx = useCase(slot, URLS);
  return createElement(Board, { ctx });
}

describe("신청 저장", () => {
  it("b1-11 고른 파일은 저장할 때 올리고 그 번호로 저장한다. 다시 눌러도 두 번 저장하지 않는다", async () => {
    const { root, posts, main, saved } = live();
    await root.settle();
    await pickFile(root, "접수증.pdf");
    expect(posts).toHaveLength(0);
    await root.act(() => {
      main().run();
      main().run();
    });
    expect(posts.map((post) => post.url)).toEqual([URLS.upload, URLS.journey]);
    expect(posts[1].body).toMatchObject({ action: "apply", uploadId: "f9", appliedOn: TODAY, version: 0 });
    expect(saved.map((one) => one.text)).toEqual(["한빛테크 「신청」 저장했어요"]);
  });

  it("b1-17 저장에 실패하면 파일과 글이 남고, 「다시 저장」은 파일을 다시 올리지 않는다", async () => {
    const { root, posts, main, draft } = live(undefined, 1);
    await root.settle();
    await pickFile(root, "접수증.pdf");
    await root.act(() => main().run());
    expect(textOf(root.tree)).toContain("저장하지 못했습니다. 적은 내용은 그대로 있습니다.");
    expect(draft()?.file).toMatchObject({ name: "접수증.pdf", id: "f9" });
    await root.click(button(root, "다시 저장"));
    expect(posts.map((post) => post.url)).toEqual([URLS.upload, URLS.journey, URLS.journey]);
  });

  it("b1-14 「되돌리기」를 누르면 적은 값이 돌아온다", async () => {
    const { root, posts, main, saved, draft } = live();
    await root.settle();
    await type(root, inputOf(root, "text"), "2026-1");
    await root.act(() => main().run());
    expect(draft()).toBeUndefined();
    await root.act(() => saved[0].undo?.());
    expect(posts.at(-1)?.body).toMatchObject({ action: "undo", eventId: "e1", version: 1 });
    expect(draft()?.receiptNo).toBe("2026-1");
  });

  it("b1-19 잇기와 그 되돌리기를 서버에 보낸다 — 기록 글은 서버가 남긴다", async () => {
    const { root, posts, saved, told } = live(journeyView(viewRow({ version: 0 }), { unlinked: [unlinked({ proof: null })] }));
    await root.settle();
    await openFold(root);
    await root.click(button(root, "이 건에 잇기"));
    // 접수증이나 번호를 아직 안 적었으니 이 단계를 끝낸 저장이 아니다.
    expect([saved, told.map((one) => one.text)]).toEqual([[], ["한빛테크 「신청 기록 이음」 저장했어요"]]);
    await root.act(() => told[0].undo?.());
    expect(posts.map((post) => post.body)).toMatchObject([
      { action: "link-outcome", outcomeId: "o1", version: 0 },
      { action: "undo", eventId: "e1", version: 1 },
    ]);
  });
});

describe("권한", () => {
  it("b1-15 성과를 저장할 수 없으면 적는 칸 대신 까닭과 갈 곳을 보인다", async () => {
    let listed = 0;
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ success: true, data: journeyView(viewRow(), { savesOutcome: false }) })));
    const slot = slotOf({}, { onOpenList: () => void (listed += 1) });
    const root = mountTree(createElement(ApplyStage, { slot, urls: URLS }));
    await root.settle();
    const text = textOf(root.tree);
    expect(text).toContain("보기만 할 수 있음");
    expect(text).toContain("이 건에 신청을 적을 권한이 없습니다. 적어야 하면 관리자에게 권한을 요청하세요.");
    expect(byTag(root.tree, "input")).toHaveLength(0);
    await root.click(button(root, "내 고객사 목록 보기"));
    expect(listed).toBe(1);
  });
});
