import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SlotProps } from "../../policy-work/screen-types";
import type { JourneyHistory } from "../../../serve/policy-journey/history";
import { buttonsWith, findAll, type HostNode, jsonResponse, mountTree, propOf, textOf, type Root } from "../../policy-deadline/test-kit";
import { LATEST } from "../../policy-work/work-drafts";
import { journeyView, slotOf, URLS } from "../case.fixture";
import { returnKeyOf } from "../use-case";
import { CaseLog } from "./CaseLog";
import { eventLine, history, when } from "./log.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

beforeEach(() => vi.stubGlobal("document", { getElementById: () => null }));
afterEach(() => vi.unstubAllGlobals());

type Reply = () => Response | Promise<Response>;
type Call = { url: string; body: Record<string, unknown> | null };

const ok = (data: unknown): Reply => () => jsonResponse({ success: true, data });
const fails = (status: number): Reply => () => jsonResponse({ success: false, error: { message: "안 됩니다" } }, status);
const saved = ok({ version: 2, eventIds: ["new"] });

/** 기록 읽기는 적은 차례대로 답하고 마지막 답을 되풀이한다. */
function serve(reads: Reply[], post: Reply = saved) {
  const calls: Call[] = [];
  let at = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null });
      if (init?.method === "POST") return post();
      if (url.includes("history=1")) return reads[Math.min(at++, reads.length - 1)]();
      return jsonResponse({ success: true, data: journeyView() });
    }),
  );
  return calls;
}

const posts = (calls: Call[]) => calls.flatMap((call) => (call.body ? [call.body] : []));
const historyReads = (calls: Call[]) => calls.filter((call) => call.url.includes("history=1")).length;

/** 초점을 옮긴 곳의 이름을 모은다. 화면에 그려진 것만 받는다. */
function watchFocus(tree: () => HostNode) {
  const focused: string[] = [];
  vi.stubGlobal("document", {
    getElementById: (id: string) => (findAll(tree(), (node) => node.props.id === id).length ? { focus: () => focused.push(id) } : null),
  });
  return focused;
}

const head = (root: Root) => findAll(root.tree, (node) => node.tag === "button" && textOf(node).startsWith("이 건의 기록"))[0];
const lines = (node: HostNode) => findAll(node, (one) => one.kids.every((kid) => typeof kid === "string") && one.kids.length > 0).map(textOf);
const shows = (root: Root, text: string) => findAll(root.tree, (node) => textOf(node) === text).length > 0;
const button = (root: Root, text: string | RegExp) => buttonsWith(root.tree, text)[0];
const order = (root: Root, ...texts: string[]) => {
  const all = textOf(root.tree);
  return texts.map((text) => all.indexOf(text));
};

async function opened(data: JourneyHistory, over: Partial<SlotProps> = {}, post?: Reply) {
  const calls = serve([ok(data)], post);
  const slot = slotOf({}, over);
  const root = mountTree(createElement(CaseLog, { slot, urls: URLS }));
  await root.settle();
  await root.click(head(root));
  return { root, calls, slot };
}

const person = (n: number) => eventLine({ id: `p${n}`, at: when("2026-12-01", `10:${String(n).padStart(2, "0")}`) });
const call = { sourceKind: "tiro", sourceId: "s1", at: when("2026-12-10", "16:02"), calledOn: "2026-12-10", seconds: 240, quote: "접수 일정 이야기가 나옵니다" };
const mail = { sourceKind: "email", sourceId: "s2", at: when("2026-12-11", "09:15"), calledOn: "2026-12-11", quote: "추가 서류를 묻는 글입니다" };

describe("접힌 줄과 읽기 상태", () => {
  it("접혀 있어도 한 번 읽어 건수와 마지막 날 · 이름을 보이고, 파란 단추는 올리지 않는다", async () => {
    const onMain = vi.fn();
    const calls = serve([ok(history({ lines: [eventLine({ at: when("2026-12-23") })] }))]);
    const root = mountTree(createElement(CaseLog, { slot: slotOf({}, { onMain }), urls: URLS }));
    await root.settle();

    expect(textOf(head(root))).toBe("이 건의 기록 1건 · 마지막 12/23 김담당펼치기");
    expect(historyReads(calls)).toBe(1);
    expect(propOf(head(root), "aria-expanded")).toBe(false);
    expect(findAll(root.tree, (node) => node.props.hidden === true && textOf(node).includes("안내"))).toHaveLength(1);
    expect(onMain).not.toHaveBeenCalled();
  });

  it("불러오는 동안의 글(b4-08)", async () => {
    serve([() => new Promise<Response>(() => {})]);
    const root = mountTree(createElement(CaseLog, { slot: slotOf(), urls: URLS }));
    await root.settle();
    await root.click(head(root));

    expect(textOf(head(root))).toBe("이 건의 기록접기");
    expect(shows(root, "기록을 불러오는 중입니다. 위의 할 일은 먼저 하셔도 됩니다.")).toBe(true);
    expect(findAll(root.tree, (node) => String(node.props.className ?? "").includes("animate-pulse"))).toHaveLength(3);
  });

  it("불러오지 못하면 글과 「다시 불러오기」(b4-09)", async () => {
    const calls = serve([fails(500), ok(history())]);
    const root = mountTree(createElement(CaseLog, { slot: slotOf(), urls: URLS }));
    await root.settle();
    await root.click(head(root));

    expect(shows(root, "기록을 불러오지 못했습니다. 저장한 내용은 그대로 있습니다.")).toBe(true);
    await root.click(button(root, "다시 불러오기"));
    expect(historyReads(calls)).toBe(2);
    expect(shows(root, "아직 기록이 없습니다. 위의 할 일을 저장하면 첫 줄이 생깁니다.")).toBe(true);
  });

  it("기록이 없으면(b4-10) 빈 묶음 없이 글만", async () => {
    const { root } = await opened(history());

    expect(shows(root, "아직 기록이 없습니다. 위의 할 일을 저장하면 첫 줄이 생깁니다.")).toBe(true);
    expect(textOf(root.tree)).not.toContain("앞으로");
    expect(textOf(root.tree)).not.toContain("이 정책 이야기로 보이는 기록");
    expect(textOf(root.tree)).not.toContain("어느 정책인지 모르는 기록");
    expect(textOf(root.tree)).not.toContain("사람 기록만");
  });

  it.each([403, 404])("담당자가 아니면(%s) 통화 · 메일 내용 없이 안내만(b4-11)", async (status) => {
    serve([fails(status)]);
    const root = mountTree(createElement(CaseLog, { slot: slotOf(), urls: URLS }));
    await root.settle();
    await root.click(head(root));

    expect(shows(root, "담당자만 볼 수 있음")).toBe(true);
    expect(shows(root, "통화와 메일 내용이 들어 있습니다. 필요한 것은 담당자에게 물어보세요.")).toBe(true);
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(0);
  });

  it("건의 판이 오르면 다시 읽고 그동안 보이던 것을 그대로 둔다", async () => {
    let send = () => {};
    const gate = new Promise<void>((resolve) => {
      send = resolve;
    });
    const calls = serve([ok(history({ lines: [eventLine()] })), async () => (await gate, jsonResponse({ success: true, data: history({ lines: [eventLine(), eventLine({ id: "e2" })] }) }))]);
    const slot = slotOf({ version: 1 });
    const root = mountTree(createElement(CaseLog, { slot, urls: URLS }));
    await root.settle();
    root.update(createElement(CaseLog, { slot: { ...slot, item: { ...slot.item, version: 2 } }, urls: URLS }));
    await root.settle();

    expect(historyReads(calls)).toBe(2);
    expect(textOf(head(root))).toBe("이 건의 기록 1건 · 마지막 12/24 김담당펼치기");
    await root.act(send);
    expect(textOf(head(root))).toBe("이 건의 기록 2건 · 마지막 12/24 김담당펼치기");
  });
});

describe("펼친 기록", () => {
  const full = history({
    lines: [
      { kind: "found", id: "f", at: when("2026-12-02", "05:10"), byName: "", canUndo: false },
      eventLine({ id: "g", at: when("2026-12-23", "14:20") }),
      eventLine({ id: "d", action: "decide", decision: "go", note: "신청하기로 함", at: when("2026-12-24", "14:31"), canUndo: true }),
    ],
    ahead: [{ kind: "follow", id: "follow", on: "2026-12-22", byName: "김담당" }],
    suggested: [call, mail],
    unsorted: [{ kind: "contact", id: "c", at: when("2026-12-12", "10:05"), text: "안내 알림톡 보냄" }],
    unsortedCount: 6,
  });

  it("앞으로 → 붙여 줄 것 → 지난 기록 → 정책을 모르는 기록 순서(b4-01)", async () => {
    const { root } = await opened(full);
    const places = order(root, "앞으로", "이 정책 이야기로 보이는 기록 2건 — 맞으면 붙여 주세요", "오늘", "어느 정책인지 모르는 기록 6건");

    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBeGreaterThanOrEqual(0);
    expect(lines(root.tree)).toEqual(expect.arrayContaining(["다시 연락할 날", "통화 4분", "12/10 16:02", "접수 일정 이야기가 나옵니다"]));
    expect(shows(root, "2일 지남")).toBe(true);
  });

  it("날짜 묶음 · 사람 카드 · 「자동 · 」 한 줄, 되돌리기는 되돌릴 수 있는 줄에만(b4-02 · b4-05)", async () => {
    const { root } = await opened(full);
    const headings = findAll(root.tree, (node) => node.tag === "h3").map(textOf);
    const cards = findAll(root.tree, (node) => String(node.props.className ?? "").includes("bg-wedly-bg-gray") && node.tag === "div");

    expect(headings).toEqual(["앞으로", "이 정책 이야기로 보이는 기록 2건 — 맞으면 붙여 주세요", "오늘", "어제", "12/2"]);
    expect(cards.map((card) => lines(card))).toEqual([
      ["고객 답 · 신청하기로 함", "김담당", "14:31", "되돌리기", "고객이 신청하기로 했습니다"],
      ["안내", "김담당", "14:20"],
    ]);
    expect(shows(root, "자동 · 조건에 맞는 정책으로 찾았습니다")).toBe(true);
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(1);
  });

  it("같은 날 자동 기록이 둘 이상이면 「자동 기록 N건」으로 접는다(b4-03)", async () => {
    const auto = (id: string, note: string) => eventLine({ id, byName: "", action: "gone", note, at: when("2026-12-20") });
    const { root } = await opened(history({ lines: [auto("a", "맞는 정책 목록에서 빠짐"), auto("b", "맞는 정책 목록에 다시 들어옴")] }));
    const summary = findAll(root.tree, (node) => node.tag === "summary")[0];

    expect(lines(summary)).toEqual(["자동 기록 2건", "보기", "접기"]);
    expect(shows(root, "자동 · 맞는 정책 목록에 다시 들어옴")).toBe(true);
  });

  it("처음 5건, 「이전 기록 N건 더 보기」를 누르면 모두 펼치고 초점은 목록으로(b4-04)", async () => {
    const { root } = await opened(history({ lines: Array.from({ length: 7 }, (_, n) => person(n)), truncated: true }));
    const focused = watchFocus(() => root.tree);
    const times = () => lines(root.tree).filter((text) => /^\d\d:\d\d$/.test(text));

    expect(times()).toHaveLength(5);
    expect(shows(root, "최근 200건까지 보입니다")).toBe(false);
    expect(buttonsWith(root.tree, "사람 기록만")).toHaveLength(0);
    await root.click(button(root, "이전 기록 2건 더 보기"));
    expect(times()).toHaveLength(7);
    expect(buttonsWith(root.tree, /더 보기/)).toHaveLength(0);
    expect(shows(root, "최근 200건까지 보입니다")).toBe(true);
    expect(focused).toHaveLength(1);
    expect(findAll(root.tree, (node) => node.props.id === focused[0])[0].props.tabIndex).toBe(-1);
  });

  it("다 읽지 못한 연락이 있으면 기록이 없을 때도 그렇다고 알린다", async () => {
    const contactsNote = "보낸 알림톡을 읽지 못했습니다.";
    const { root } = await opened(history({ contactsNote }));

    expect(shows(root, contactsNote)).toBe(true);
    expect(shows((await opened(history())).root, contactsNote)).toBe(false);
  });

  it("10건이 넘을 때만 「사람 기록만」, 다시 누르면 돌아온다(b4-04)", async () => {
    const found = { kind: "found" as const, id: "f", at: when("2026-12-02"), byName: "", canUndo: false };
    const { root } = await opened(history({ lines: [...Array.from({ length: 10 }, (_, n) => person(n)), found] }));
    await root.click(button(root, /더 보기/));

    expect(shows(root, "자동 · 조건에 맞는 정책으로 찾았습니다")).toBe(true);
    await root.click(button(root, "사람 기록만"));
    expect(propOf(button(root, "사람 기록만"), "aria-pressed")).toBe(true);
    expect(shows(root, "자동 · 조건에 맞는 정책으로 찾았습니다")).toBe(false);
    await root.click(button(root, "사람 기록만"));
    expect(shows(root, "자동 · 조건에 맞는 정책으로 찾았습니다")).toBe(true);
  });

  it("어느 정책인지 모르는 기록을 펼친다(b4-07)", async () => {
    const { root } = await opened(full);
    expect(shows(root, "이 고객사와 나눈 연락 가운데 정책이 정해지지 않은 것입니다.")).toBe(false);
    await root.click(findAll(root.tree, (node) => node.tag === "button" && textOf(node).startsWith("어느 정책인지"))[0]);

    expect(shows(root, "이 고객사와 나눈 연락 가운데 정책이 정해지지 않은 것입니다.")).toBe(true);
    expect(lines(root.tree)).toEqual(expect.arrayContaining(["안내 알림톡 보냄", "12/12 10:05", "최근 1건만 보입니다"]));
  });
});

describe("되돌리기(b4-05 · save-06)", () => {
  const data = history({ lines: [eventLine({ id: "e7", canUndo: true })] });

  it("그 줄의 번호로 저장하고 use-case 와 같은 글을 알린 뒤 다시 읽는다", async () => {
    const onSaved = vi.fn();
    const { root, calls } = await opened(data, { onSaved });
    await root.click(button(root, "되돌리기"));

    expect(posts(calls)).toEqual([expect.objectContaining({ action: "undo", eventId: "e7", customerKey: "c1", bucketKey: "b1" })]);
    expect(onSaved.mock.calls[0][0].text).toBe("한빛테크 되돌렸어요. 기록에는 「되돌림」으로 남습니다");
    expect(historyReads(calls)).toBeGreaterThan(1);
  });

  it("방금 저장한 것이면 저장기의 되돌리기를 써서 적던 글이 돌아온다", async () => {
    const onSaved = vi.fn();
    const slot = slotOf({}, { onSaved });
    slot.drafts.set(`slot-saved:${slot.item.id}`, {
      body: { action: "retry", reason: "이유" },
      stage: slot.stage,
      attempt: slot.item.attempt,
      from: "form",
      leaves: true,
      back: { action: "undo", eventId: "e7" },
      eventId: "e7",
      version: slot.item.version,
      draft: { key: "글", value: "적던 글" },
    });
    slot.drafts.set(LATEST, `case:${slot.item.id}`);
    const calls = serve([ok(data)]);
    const root = mountTree(createElement(CaseLog, { slot, urls: URLS }));
    await root.settle();
    await root.click(head(root));
    await root.click(button(root, "되돌리기"));

    expect(posts(calls)).toEqual([expect.objectContaining({ action: "undo", eventId: "e7", version: slot.item.version })]);
    expect(slot.drafts.get("글")).toBe("적던 글");
    expect(slot.drafts.get(returnKeyOf(slot.item, slot.stage))).toBe(true);
  });

  it("실패하면 누른 줄 아래에 까닭", async () => {
    const { root } = await opened(data, {}, fails(500));
    await root.click(button(root, "되돌리기"));

    expect(findAll(root.tree, (node) => node.props.role === "alert").map(textOf)).toEqual(["안 됩니다"]);
    expect(buttonsWith(root.tree, "다시 저장")).toHaveLength(1);
  });
});

describe("이 정책에 붙이기(b4-06)", () => {
  const linkButtons = (root: Root) => buttonsWith(root.tree, "이 정책에 붙이기");
  const before = history({ suggested: [call, mail] });
  const after = history({
    lines: [{ kind: "reading", id: "r", at: call.at, byName: "김담당", canUndo: false, sourceKind: "tiro", sourceId: "s1", calledOn: "2026-12-10", shows: { sourceKind: "tiro", sourceId: "s1" }, seconds: 240, quote: call.quote }],
    suggested: [mail],
  });

  it("누른 것만 붙고 줄이 옮겨지며, 되돌리면 제자리로", async () => {
    const onNotice = vi.fn();
    const calls = serve([ok(before), ok(after), ok(before)]);
    const slot = slotOf({}, { onNotice });
    const root = mountTree(createElement(CaseLog, { slot, urls: URLS }));
    const focused = watchFocus(() => root.tree);
    await root.settle();
    await root.click(head(root));
    expect(posts(calls)).toEqual([]);

    await root.click(linkButtons(root)[0]);
    expect(posts(calls)).toEqual([expect.objectContaining({ action: "link", sourceKind: "tiro", sourceId: "s1" })]);
    expect(onNotice.mock.calls[0][0].text).toBe("한빛테크 「이 정책에 붙이기」 저장했어요");
    expect(shows(root, "통화 4분을 이 건의 기록에 붙였습니다.")).toBe(true);
    expect(linkButtons(root)).toHaveLength(1);
    expect(findAll(root.tree, (node) => node.tag === "h3").map(textOf)).toContain("이 정책 이야기로 보이는 기록 1건 — 맞으면 붙여 주세요");
    const linked = findAll(root.tree, (node) => node.props.id === focused[0])[0];
    expect([linked.props.tabIndex, linked.props.hidden]).toEqual([-1, false]);
    expect(lines(root.tree)).toEqual(expect.arrayContaining(["통화 4분", "김담당", "16:02", "접수 일정 이야기가 나옵니다"]));

    await root.click(button(root, "되돌리기"));
    expect(posts(calls)[1]).toEqual(expect.objectContaining({ action: "unlink", sourceKind: "tiro", sourceId: "s1" }));
    expect(shows(root, "통화 4분을 이 건의 기록에 붙였습니다.")).toBe(false);
    expect(linkButtons(root)).toHaveLength(2);
    expect(findAll(root.tree, (node) => node.props.id === focused[1])[0]).toBe(linkButtons(root)[0]);
  });

  it("저장하지 못하면 줄은 그대로고 누른 줄 아래에 까닭", async () => {
    const { root } = await opened(before, {}, fails(500));
    await root.click(linkButtons(root)[1]);

    expect(linkButtons(root)).toHaveLength(2);
    expect(findAll(root.tree, (node) => node.props.role === "alert").map(textOf)).toEqual(["안 됩니다"]);
    expect(shows(root, "메일을 이 건의 기록에 붙였습니다.")).toBe(false);
  });

  it("둘째를 못 붙였으면, 첫째를 되돌린 뒤에도 못 붙인 줄은 붙은 것으로 바뀌지 않는다", async () => {
    let posted = 0;
    const calls = serve([ok(before), ok(after), ok(before)], () => (posted++ === 1 ? fails(500)() : saved()));
    const root = mountTree(createElement(CaseLog, { slot: slotOf(), urls: URLS }));
    watchFocus(() => root.tree);
    await root.settle();
    await root.click(head(root));
    await root.click(linkButtons(root)[0]);
    await root.click(linkButtons(root)[0]);
    await root.click(button(root, "되돌리기"));
    expect(posts(calls).map((body) => `${String(body.action)} ${String(body.sourceId)}`)).toEqual(["link s1", `link ${mail.sourceId}`, "unlink s1"]);
    expect(linkButtons(root)).toHaveLength(2);
    expect(shows(root, "메일을 이 건의 기록에 붙였습니다.")).toBe(false);
  });
});
