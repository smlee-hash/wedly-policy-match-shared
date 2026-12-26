import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
// 결과 단계를 그려 볼 때 옆 조각은 비운다 — 여기서 보는 것은 띠뿐이다.
vi.mock("../apply/AppliedLine", () => ({ AppliedLine: () => null }));
vi.mock("../apply/ApplyBlock", () => ({ ApplyBlock: () => null }));
vi.mock("../docs/CaseDocs", () => ({ CaseDocs: () => null }));
vi.mock("../result/ResultBlock", () => ({ ResultBlock: () => null }));
vi.mock("../result/ResultLine", () => ({ ResultLine: () => null }));
vi.mock("../review/ReviewBlock", () => ({ ReviewBlock: () => null }));

import type { Suggestion } from "../../../serve/policy-journey/read";
import { byTag, find, findAll, type HostNode, jsonResponse, mountTree, propOf, type Root, textOf } from "../../policy-deadline/test-kit";
import { ctxOf, fakeSaver, journeyView, readOf, slotOf, TODAY, unlinked, URLS, viewRow } from "../case.fixture";
import { freshResult, type ResultDraft } from "../drafts";
import { BUTTON } from "../parts";
import { ResultStage } from "../stages";
import type { CaseCtx, Saver } from "../types";
import { draftKeyOf } from "../use-case";
import { FileBand, LinkBand } from "./Bands";

const linkAsk = (over: Parameters<typeof unlinked>[0] = {}, id = "o9"): Suggestion => ({ kind: "link", key: `outcome:${id}`, outcome: unlinked({ id, ...over }) });
const fileAsk = (key = "files:a1", uploadedOn = TODAY): Suggestion => ({ kind: "evidence", key, fileId: "f 1", fileName: "통보서_예시.pdf", uploadedOn });
const closed = (key: string): Saver["last"] => ({
  body: { action: "dismiss-suggestion", key },
  back: { action: "dismiss-suggestion", key, off: true },
  stage: 4,
  attempt: 1,
  from: "band",
  leaves: false,
  eventId: null,
  version: 2,
  draft: null,
});

const ctxWith = (suggestion: Suggestion | null, saver: Saver = fakeSaver(), over: Partial<CaseCtx> = {}): CaseCtx =>
  ctxOf({ read: readOf(journeyView(viewRow({ suggestion }))), saver, ...over });

const link = (ctx: CaseCtx) => mountTree(createElement(LinkBand, { ctx }));
const file = (ctx: CaseCtx, onYes = vi.fn()) => mountTree(createElement(FileBand, { ctx, onYes }));

const group = (tree: HostNode, name: string) => find(tree, (n) => n.props.role === "group" && n.props["aria-label"] === name);
const button = (tree: HostNode, text: string) => byTag(tree, "button").find((one) => textOf(one) === text);
const labels = (tree: HostNode) => byTag(tree, "button").map(textOf);
const alerts = (tree: HostNode) => findAll(tree, (n) => n.props.role === "alert").map(textOf);
const says = (tree: HostNode) => findAll(tree, (n) => n.props.role === "status").map(textOf);

const LINK_CLOSED = "이 기록으로는 다시 묻지 않습니다.";
const FILE_CLOSED = "이 파일로는 다시 묻지 않습니다. 결과가 나왔으면 아래에서 직접 고르세요.";

afterEach(() => vi.unstubAllGlobals());

describe("잇기 물음", () => {
  it("머리 · 누가 어디에 적었는지 · 누르면 생길 일 · 테두리 단추 둘", () => {
    const root = link(ctxWith(linkAsk()));
    const band = group(root.tree, "신청 기록 확인")!;

    expect(textOf(byTag(band, "b"))).toBe("이 신청 기록이 이 정책의 것인가요?");
    expect(byTag(band, "span").map(textOf)).toEqual([
      "김담당이 「AI 피드백」에 적은 신청입니다: 12/18 신청 · 심사 중",
      "정책 이름이 똑같습니다. 맞으면 이 건이 「신청함」으로 바뀌고, 아니면 그대로입니다.",
    ]);
    expect(labels(band)).toEqual(["네, 이 건입니다", "아니요"]);
    expect(byTag(band, "button").map((one) => propOf(one, "className"))).toEqual([BUTTON, BUTTON]);
  });

  it("지금 단계가 어디든 물음이 있으면 보인다", () => {
    for (const stage of ["found", "guided", "decided", "applied", "closed"] as const) {
      const root = link(ctxOf({ read: readOf(journeyView(viewRow({ stage, suggestion: linkAsk() }))) }));

      expect(textOf(root.tree)).toContain("이 신청 기록이 이 정책의 것인가요?");
    }
  });

  it("누르기 전에는 아무것도 저장하지 않는다", () => {
    const saver = fakeSaver();
    link(ctxWith(linkAsk(), saver));

    expect(saver.sent).toEqual([]);
  });

  it.each([
    ["접수 번호가 있으면 단계가 바뀐다", {}, true],
    ["근거도 결과도 없으면 잇기만 한다", { proof: null }, false],
    ["결과가 적혀 있으면 근거가 없어도 끝난다", { proof: null, ended: { result: "rejected", on: "2027-01-15" } }, true],
  ] as const)("「네, 이 건입니다」 — %s", async (_name, over, leaves) => {
    const saver = fakeSaver();
    const root = link(ctxWith(linkAsk(over), saver));

    await root.click(button(root.tree, "네, 이 건입니다"));

    expect(saver.sent).toEqual([{ body: { action: "link-outcome", outcomeId: "o9" }, done: { text: "「신청 기록 이음」 저장했어요", from: "band", leaves } }]);
  });

  it("「아니요」는 이 물음을 닫는 저장만 한다", async () => {
    const saver = fakeSaver();
    const root = link(ctxWith(linkAsk(), saver));

    await root.click(button(root.tree, "아니요"));

    expect(saver.sent).toEqual([{ body: { action: "dismiss-suggestion", key: "outcome:o9" }, done: { text: "「확인 물음」 닫았어요", from: "band", then: expect.any(Function) } }]);
  });

  it("닫은 뒤에는 새 내용을 읽기 전이라도 물음 대신 닫음 글과 「되돌리기」를 보인다", async () => {
    const undo = vi.fn();
    const root = link(ctxWith(linkAsk(), fakeSaver({ last: closed("outcome:o9"), undo })));

    expect(says(root.tree)).toEqual([LINK_CLOSED]);
    expect(labels(root.tree)).toEqual(["되돌리기"]);
    expect(group(root.tree, "신청 기록 확인")).toBe(undefined);
    expect(propOf(button(root.tree, "되돌리기"), "aria-label")).toBe("신청 기록 확인 되돌리기");

    await root.click(button(root.tree, "되돌리기"));

    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("다음 물음이 이어 나오면 닫음 글이 먼저다", () => {
    const root = link(ctxWith(linkAsk({}, "o10"), fakeSaver({ last: closed("outcome:o9") })));

    expect(labels(root.tree)).toEqual(["되돌리기", "네, 이 건입니다", "아니요"]);
    expect(textOf(root.tree).indexOf(LINK_CLOSED)).toBeLessThan(textOf(root.tree).indexOf("이 신청 기록이 이 정책의 것인가요?"));
  });

  it("물음이 없거나 파일 물음이면 아무것도 그리지 않는다", () => {
    expect(textOf(link(ctxWith(null)).tree)).toBe("");
    expect(textOf(link(ctxWith(fileAsk())).tree)).toBe("");
    expect(textOf(link(ctxWith(null, fakeSaver({ last: closed("files:a1") }))).tree)).toBe("");
  });

  it("못 저장한 까닭은 띠에서 누른 것만 띠에 보인다", () => {
    const problem = { text: "저장하지 못했습니다.", stale: false, again: null };

    expect(alerts(link(ctxWith(linkAsk(), fakeSaver({ problem: { ...problem, from: "band" } }))).tree)).toEqual(["저장하지 못했습니다."]);
    expect(alerts(link(ctxWith(linkAsk(), fakeSaver({ problem: { ...problem, from: "form" } }))).tree)).toEqual([]);
  });

  it("닫음 글 아래 파일 물음이 따로 있으면 못 저장한 까닭은 파일 물음 쪽에만 보인다", () => {
    const saver = fakeSaver({ last: closed("outcome:o9"), problem: { text: "저장하지 못했습니다.", from: "band", stale: false, again: null } });
    const ctx = ctxWith(fileAsk(), saver);

    expect(alerts(link(ctx).tree)).toEqual([]);
    expect(alerts(file(ctx).tree)).toEqual(["저장하지 못했습니다."]);
  });
});

describe("파일 물음", () => {
  it("새 창으로 여는 파일 이름 · 언제 올렸는지 · 안내 글 · 테두리 단추 둘", () => {
    const band = group(file(ctxWith(fileAsk())).tree, "올라온 파일 확인")!;
    const name = byTag(band, "a")[0];

    expect(textOf(byTag(band, "b"))).toBe("새로 올라온 파일이 선정 통보서인가요?");
    expect([textOf(name), propOf(name, "href"), propOf(name, "target"), propOf(name, "rel")]).toEqual(["통보서_예시.pdf", "/api/upload/f%201", "_blank", "noreferrer"]);
    expect(textOf(band)).toContain("오늘 올림 · 신청한 뒤에 올라온 파일입니다");
    expect(textOf(band)).toContain("「네」면 아래에 「선정」을 골라 두고, 저장은 따로 누릅니다. 「아니요」면 결과를 아래에서 직접 고릅니다.");
    expect(labels(band)).toEqual(["네, 선정입니다", "아니요"]);
    expect(byTag(band, "button").map((one) => propOf(one, "className"))).toEqual([BUTTON, BUTTON]);
  });

  it("「네, 선정입니다」는 저장하지 않고 그 파일을 결과 칸에 넘긴다", async () => {
    const saver = fakeSaver();
    const onYes = vi.fn();
    const root = file(ctxWith(fileAsk(), saver), onYes);

    await root.click(button(root.tree, "네, 선정입니다"));

    expect(onYes).toHaveBeenCalledWith({ name: "통보서_예시.pdf", id: "f 1", file: null });
    expect(saver.sent).toEqual([]);
  });

  it("「아니요」는 탈락이 아니라 이 파일로 다시 묻지 않는 저장이다", async () => {
    const saver = fakeSaver();
    const root = file(ctxWith(fileAsk(), saver));

    await root.click(button(root.tree, "아니요"));

    expect(saver.sent).toEqual([{ body: { action: "dismiss-suggestion", key: "files:a1" }, done: { text: "「확인 물음」 닫았어요", from: "band", then: expect.any(Function) } }]);
  });

  it("닫은 뒤에는 닫음 글과 「되돌리기」만 보인다", () => {
    const root = file(ctxWith(fileAsk(), fakeSaver({ last: closed("files:a1") })));

    expect(says(root.tree)).toEqual([FILE_CLOSED]);
    expect(labels(root.tree)).toEqual(["되돌리기"]);
    expect(propOf(button(root.tree, "되돌리기"), "aria-label")).toBe("올라온 파일 확인 되돌리기");
  });

  it("새 파일이 또 올라오면 다시 묻는다", () => {
    const root = file(ctxWith(fileAsk("files:b2"), fakeSaver({ last: closed("files:a1") })));

    expect(labels(root.tree)).toEqual(["되돌리기", "네, 선정입니다", "아니요"]);
  });

  it("서버가 파일 물음을 주지 않으면 아무것도 그리지 않는다", () => {
    expect(textOf(file(ctxWith(null)).tree)).toBe("");
    expect(textOf(file(ctxWith(linkAsk())).tree)).toBe("");
    expect(textOf(file(ctxWith(null, fakeSaver({ last: closed("outcome:o9") }))).tree)).toBe("");
  });
});

describe("초점", () => {
  /** 띠의 틀에 가짜 DOM 을 붙여, 어느 단추에 초점이 갔는지 글로 모은다. */
  const watchFocus = (root: Root): string[] => {
    const focused: string[] = [];
    const box = find(root.tree, (n) => !!n.props.ref)!;
    (box.props.ref as { current: unknown }).current = {
      querySelector: (selector: string) => {
        const part = find(root.tree, (n) => selector === `[data-part="${String(n.props["data-part"])}"] button`);
        const first = part && byTag(part, "button")[0];
        return first ? { focus: () => focused.push(textOf(first)) } : null;
      },
    };
    return focused;
  };

  it("「아니요」 뒤에는 「되돌리기」로, 되돌리면 물음이 다시 나온 때 첫 단추로", async () => {
    const saver: Saver = fakeSaver({
      save: async (_action, done) => {
        saver.last = closed("outcome:o9");
        done.then?.();
        return true;
      },
      undo: (then) => {
        saver.last = null;
        then?.();
      },
    });
    const show = (suggestion: Suggestion | null) => createElement(LinkBand, { ctx: ctxWith(suggestion, saver) });
    const root = mountTree(show(linkAsk()));
    const focused = watchFocus(root);

    await root.click(button(root.tree, "아니요"));
    await root.act(() => root.update(show(linkAsk())));
    expect(focused).toEqual(["되돌리기"]);

    await root.click(button(root.tree, "되돌리기"));
    await root.act(() => root.update(show(null)));
    await root.act(() => root.update(show(linkAsk())));
    expect(focused).toEqual(["되돌리기", "네, 이 건입니다"]);
  });

  it("닫아 둔 채 다시 열었을 때는 초점을 옮기지 않는다", async () => {
    const ctx = ctxWith(null, fakeSaver({ last: closed("outcome:o9") }));
    const root = link(ctx);
    const focused = watchFocus(root);

    await root.act(() => root.update(createElement(LinkBand, { ctx })));

    expect(focused).toEqual([]);
  });
});

describe("결과 단계에서", () => {
  const stage = async (suggestion: Suggestion, draft: Partial<ResultDraft>) => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: journeyView(viewRow({ stage: "applied", suggestion })) })));
    const slot = slotOf({ stage: 5 });
    slot.drafts.set(draftKeyOf(slot.item, 5), { ...freshResult(), ...draft });
    const root = mountTree(createElement(ResultStage, { slot, urls: URLS }));
    await root.settle();
    return { root, slot };
  };

  it("결과를 직접 고르면 파일 물음이 사라진다", async () => {
    expect(labels((await stage(fileAsk(), {})).root.tree)).toEqual(["네, 선정입니다", "아니요"]);
    expect(labels((await stage(fileAsk(), { result: "rejected" })).root.tree)).toEqual([]);
  });

  it("결과를 직접 골라도 잇기 물음은 남는다", async () => {
    expect(labels((await stage(linkAsk(), { result: "rejected" })).root.tree)).toEqual(["네, 이 건입니다", "아니요"]);
  });

  it("「네, 선정입니다」를 누르면 「선정」과 그 파일이 골라지고 물음은 사라진다", async () => {
    const { root, slot } = await stage(fileAsk(), {});

    await root.click(button(root.tree, "네, 선정입니다"));

    expect(slot.drafts.get(draftKeyOf(slot.item, 5))).toEqual({ ...freshResult(), result: "approved", fromFile: true, file: { name: "통보서_예시.pdf", id: "f 1", file: null } });
    expect(labels(root.tree)).toEqual([]);
  });
});
