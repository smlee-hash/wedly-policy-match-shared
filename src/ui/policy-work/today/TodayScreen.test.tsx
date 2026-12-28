import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyDone } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { duties, duty, state, TODAY, work } from "../work.fixture";
import { stubPage } from "./desk.fixture";
import { createDrafts } from "../work-drafts";
import { doneText, keepDone } from "./today-done";
import { TodayScreen } from "./TodayScreen";
import type { Letter } from "./use-letters";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const YESTERDAY = "2026-12-23";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T01:00:00.000Z`), toFake: ["Date"] });
  stubPage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const element = (over: Partial<WorkView> = {}) => <TodayScreen view={viewOf(over)} />;
const mount = (over: Partial<WorkView> = {}) => mountTree(element(over), { opaque: [Bench] });
const card = (tree: HostNode): string => textOf(find(tree, (node) => node.props["aria-label"] === "지금 할 일")!);
const list = (tree: HostNode): HostNode => find(tree, (node) => node.props["aria-label"] === "오늘 할 차례")!;
const rows = (tree: HostNode): HostNode[] => findAll(list(tree), (node) => node.tag === "button" && String(node.props.className).includes("grid-cols-[20px"));
const withLines = (lines: Parameters<typeof duties>[0], over: Parameters<typeof duties>[1] = {}) => work({ duties: duties(lines, over) });

const late = duty("d-late", { kind: "docs", reason: "materials_missing", customerKey: "c1", companyName: "가나다식품", dueOn: YESTERDAY, bucketKey: "p1" });
const call = duty("d-call", { customerKey: "c3", companyName: "하하물산" });
const apply = duty("d-apply", { kind: "apply", reason: "apply_open_ended", customerKey: "c4", companyName: "바사아상사", bucketKey: "p1" });
const done = (id: string, at: string, over: Partial<DutyDone> = {}): DutyDone => ({ id, kind: "check_in", customerKey: "c9", companyName: "끝난상사", ownerName: "김담당", bucketKey: null, againOn: null, at, undo: null, ...over });

describe("오늘 할 일 — 한 번에 하나", () => {
  it("늦은 일이 1번이고, 처음 열면 그 일이 가운데에 저절로 열려 있다", async () => {
    const root = mount({ data: withLines([call, apply, late]) });
    await root.settle();
    expect(rows(root.tree).map((row) => textOf(row))).toEqual([expect.stringContaining("가나다식품"), expect.stringContaining("바사아상사"), expect.stringContaining("하하물산")]);
    expect(card(root.tree)).toContain("가나다식품");
    expect(card(root.tree)).toContain("1 / 3");
    expect(rows(root.tree)[0].props["aria-current"]).toBe("true");
  });

  it("우리가 정한 차례로 오늘 남긴 일은 카드에서도 늦었다고 하지 않는다", async () => {
    const kept = duty("d-kept", { kind: "check_in", reason: "silent", customerKey: "c3", companyName: "하하물산", dueOn: "2026-12-10", backlog: true });
    const root = mount({ data: withLines([kept]) });
    await root.settle();
    expect(textOf(rows(root.tree)[0])).toContain("오늘 안에");
    expect(card(root.tree)).toContain("하하물산");
    expect(card(root.tree)).not.toMatch(/지났어요|늦은 일/);
    expect(textOf(root.tree)).not.toContain("늦음 1곳");
  });

  it("줄을 누르거나 다음을 누르면 그 일이 열린다", async () => {
    const go = vi.fn();
    const root = mount({ data: withLines([call, apply, late]), go });
    await root.settle();
    await root.click(rows(root.tree)[2]);
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-call" });
    root.update(element({ data: withLines([call, apply, late]), go, state: state({ dutyId: "d-apply" }) }));
    await root.settle();
    expect(card(root.tree)).toContain("바사아상사");
    expect(card(root.tree)).toContain("2 / 3");
    await root.click(find(root.tree, (node) => node.props["aria-label"] === "다음 고객 보기")!);
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-call" });
  });

  it("같은 고객의 전화는 한 줄이고, 한 건을 끝내면 남은 일이 그 줄에 남는다", async () => {
    const old = duty("d-old", { kind: "check_in", reason: "silent", customerKey: "c3", companyName: "하하물산", dueOn: YESTERDAY });
    const root = mount({ data: withLines([late, call, old]), state: state({ dutyId: "d-old" }) });
    await root.settle();
    expect(rows(root.tree)).toHaveLength(2);
    expect(card(root.tree)).toContain("이번 전화로 함께 할 일");
    root.update(element({ data: withLines([late, call]), state: state() }));
    await root.settle();
    expect(rows(root.tree)).toHaveLength(2);
    expect(textOf(rows(root.tree)[1])).toContain("하하물산");
  });

  it("관리자의 「내 할 일」에는 다른 담당의 일이 없고, 그 일을 눌러 오면 그 담당의 목록에서 연다", async () => {
    const other = duty("d-other", { customerKey: "c2", companyName: "라마바테크", ownerName: "이담당" });
    const root = mount({ data: withLines([call, other]), viewer: { name: "김담당", manager: true }, state: state({ owner: "김담당" }) });
    await root.settle();
    expect(textOf(root.tree)).toContain("하하물산");
    expect(textOf(root.tree)).not.toContain("라마바테크");
    // 다른 탭에서 그 일을 눌러 들어오면 열리고, 저장한 뒤에도 그 담당의 목록에 남도록 주소를 바꾼다.
    const go = vi.fn();
    root.update(element({ data: withLines([call, other]), viewer: { name: "김담당", manager: true }, state: state({ dutyId: "d-other" }), go }));
    await root.settle();
    expect(textOf(root.tree)).toContain("이담당 담당의 할 일을 보고 있어요");
    expect(card(root.tree)).toContain("라마바테크");
    expect(rows(root.tree)).toHaveLength(1);
    expect(go).toHaveBeenCalledExactlyOnceWith({ owner: "이담당" }, "replace");
  });
});

describe("오늘 할 일 — 종류만 보기", () => {
  it("종류 칸을 누르면 그 종류만 남고, 다시 누르면 모두 보인다", async () => {
    const root = mount({ data: withLines([call, apply, late]) });
    await root.settle();
    const cell = () => find(root.tree, (node) => node.tag === "button" && node.props["aria-pressed"] !== undefined && textOf(node).includes("신청"))!;
    await root.click(cell());
    expect(rows(root.tree)).toHaveLength(1);
    expect(card(root.tree)).toContain("바사아상사");
    await root.click(cell());
    expect(rows(root.tree)).toHaveLength(3);
  });

  it("보던 종류를 다 끝내면 모두 보기로 돌아간다", async () => {
    const go = vi.fn();
    const root = mount({ data: withLines([call]), state: state({ when: "late" }), go });
    await root.settle();
    expect(rows(root.tree)).toHaveLength(1);
    expect(textOf(root.tree)).toContain("위에서부터 하세요");
    expect(go).toHaveBeenCalledWith({ when: null });
  });
});

describe("오늘 할 일 — 남은 일이 없을 때와 못 읽었을 때", () => {
  it("다 끝냈으면 끝낸 수를 말하고 정리할 기록으로 보낸다", async () => {
    const tidy = duty("d-fill", { kind: "fill", reason: "no_date", bucketKey: "p1" });
    const go = vi.fn();
    const root = mount({ data: withLines([tidy], { doneToday: [done("a", `${TODAY}T00:10:00.000Z`)] }), go });
    await root.settle();
    expect(textOf(root.tree)).toContain("오늘 할 일 1건을 다 끝냈어요");
    expect(textOf(root.tree)).toContain("빠진 고객이 한 곳도 없어요.");
    expect(textOf(root.tree)).toContain("남은 일이 없어요.");
    // 승인본은 남은 일이 없어도 목록 머리 글을 그대로 둔다.
    expect(textOf(root.tree)).toContain("위에서부터 하세요");
    // 내일(12/25)은 쉬는 날이고 그 뒤는 주말이다.
    expect(textOf(root.tree)).toContain("다음 할 일은 12월 28일(월) 아침 9시에 여기에 나와요.");
    await root.click(buttonsWith(root.tree, "틈날 때 정리할 기록 1건 하기")[0]);
    expect(go).toHaveBeenCalledWith({ dutyId: "d-fill" });
  });

  it("할 일을 읽지 못했거나 일부를 못 읽었으면 다 끝냈다고 말하지 않는다", async () => {
    const reload = vi.fn(async () => {});
    const none = mount({ data: work({ duties: null }), reload });
    await none.settle();
    expect(textOf(none.tree)).toContain("오늘 할 일을 불러오지 못했어요");
    await none.click(buttonsWith(none.tree, "다시 불러오기")[0]);
    expect(reload).toHaveBeenCalledTimes(1);
    const part = mount({ data: withLines([], { failed: [{ customerKey: "c1", companyName: "가나다식품", part: "docs" }] }) });
    await part.settle();
    expect(textOf(part.tree)).toContain("일부 고객의 할 일을 읽지 못했어요");
    expect(textOf(part.tree)).not.toContain("끝냈어요");
  });

  it("다음 할 일이 없는 고객이 있으면 「빠진 고객이 없다」고 말하지 않는다", async () => {
    const root = mount({ data: withLines([], { doneToday: [done("a", `${TODAY}T00:10:00.000Z`)], noDuty: ["c1"] }) });
    await root.settle();
    expect(textOf(root.tree)).not.toContain("빠진 고객이 한 곳도 없어요");
  });
});

describe("오늘 할 일 — 되돌리기", () => {
  it("가장 최근에 끝낸 일 하나만 되돌릴 수 있고, 되돌리면 다시 읽는다", async () => {
    const calls = vi.fn(async () => jsonResponse({ success: true, data: {} }));
    vi.stubGlobal("fetch", calls);
    const reload = vi.fn(async () => {});
    const notify = vi.fn();
    const doneToday = [done("a", `${TODAY}T00:10:00.000Z`, { undo: { by: "duty", version: 3 } }), done("b", `${TODAY}T00:50:00.000Z`, { companyName: "방금상사", undo: { by: "duty", version: 7 } })];
    const root = mount({ data: withLines([call], { doneToday }), endpoints: { work: "/api/work", duty: "/api/duty" }, reload, notify });
    await root.settle();
    expect(buttonsWith(root.tree, "되돌리기")).toHaveLength(1);
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    const [url, init] = calls.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/duty");
    expect(JSON.parse(String(init.body))).toMatchObject({ id: "b", version: 7, action: "undo" });
    expect(notify).toHaveBeenCalledWith({ text: "방금상사 되돌렸어요. 다시 할 차례에 넣었어요." });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("목록에서 되돌리면 방금 저장하며 맡아 둔 이름도 지운다", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse({ success: true, data: {} }));
    const drafts = createDrafts();
    const saved = done("b", `${TODAY}T00:50:00.000Z`, { kind: "invoice", result: "청구서 보냄", undo: { by: "duty", version: 7 } });
    keepDone(drafts, "b", "청구서 보냄 · 300만 원", Date.parse(saved.at));
    const root = mount({ data: withLines([call], { doneToday: [saved] }), drafts, endpoints: { work: "/api/work", duty: "/api/duty" } });
    await root.settle();
    expect(doneText(saved, drafts)).toBe("청구서 보냄 · 300만 원");
    await root.click(buttonsWith(list(root.tree), "되돌리기")[0]);
    expect(doneText(saved, drafts)).toBe("청구서 보냄");
  });

  it("되돌리지 못하면 못 했다고 말하고, 글만 멈췄으면 그것도 말한다", async () => {
    const failing = async (url: string) =>
      url === "/api/duty" ? jsonResponse({ success: false, error: { message: "서버가 답하지 않습니다." } }, 500) : jsonResponse({ success: true, data: {} });
    vi.stubGlobal("fetch", failing);
    const undoWith = async (letters: Letter[]) => {
      const notify = vi.fn();
      const drafts = createDrafts();
      drafts.set("today:letters", letters);
      const data = withLines([call], { doneToday: [done("b", `${TODAY}T00:50:00.000Z`, { undo: { by: "duty", version: 7 } })] });
      const root = mount({ data, drafts, notify, endpoints: { work: "/api/work", duty: "/api/duty", dutySend: "/api/send" } });
      await root.settle();
      await root.click(buttonsWith(list(root.tree), "되돌리기")[0]);
      return notify.mock.calls;
    };
    const waiting: Letter = { sendId: "k1", line: { ...call, id: "b" }, text: "글", state: "waiting", at: "", why: null, since: Date.now(), looks: 0, undo: null, kept: {} };
    expect(await undoWith([])).toEqual([[{ text: "되돌리지 못했어요", note: "서버가 답하지 않습니다.", tone: "error" }]]);
    expect(await undoWith([waiting])).toEqual([
      [{ text: "글은 멈췄지만 저장은 되돌리지 못했어요", note: "서버가 답하지 않습니다. 「오늘 끝낸 일」에서 다시 되돌려 주세요.", tone: "error" }],
    ]);
  });
});

describe("오늘 끝낸 일에 남는 말", () => {
  const said = (over: Partial<DutyDone>, drafts = createDrafts()) => doneText(done("a", `${TODAY}T00:10:00.000Z`, over), drafts);

  it("무엇을 했는지 결과를 적고, 결과를 모르면 할 일의 이름과 다시 나올 날을 적는다", () => {
    expect(said({ result: "전화를 안 받음", againOn: "2026-12-28" })).toBe("전화를 안 받음");
    expect(said({ kind: "docs" })).toBe("자료 받기");
    expect(said({ kind: "docs", againOn: "2026-12-28" })).toBe("자료 받기 · 12/28에 다시");
  });

  it("결과를 모르는 첫 연락은 새 고객인지 알 수 없어 「첫」이라고 적지 않는다", () => {
    expect(said({ kind: "first_contact" })).toBe("고객에게 연락하기");
  });

  it("이 화면에서 방금 저장한 것은 고른 그대로 적고, 그 뒤에 다른 곳에서 다시 저장했으면 서버의 것을 적는다", () => {
    const drafts = createDrafts();
    keepDone(drafts, "a", "청구서 보냄 · 300만원", Date.parse(`${TODAY}T00:10:02.000Z`));
    expect(said({ kind: "invoice", result: "청구서 보냄" }, drafts)).toBe("청구서 보냄 · 300만원");
    expect(said({ kind: "invoice", result: "청구서 보냄", at: `${TODAY}T03:00:00.000Z` }, drafts)).toBe("청구서 보냄");
    expect(said({ id: "b", kind: "invoice", result: "청구서 보냄" }, drafts)).toBe("청구서 보냄");
  });
});

describe("맨 위 묶음의 기한 글자", () => {
  const due = (tree: HostNode, name: string): HostNode => {
    const [, , last] = rows(tree).find((row) => textOf(row).includes(name))!.kids.filter((kid): kid is HostNode => typeof kid !== "string");
    return last;
  };

  it("늦은 신청이 오늘 마감이면 「오늘 마감」을 빨간 글자로 적고, 시각이 된 약속은 검은 글자로 적는다", () => {
    const root = mount({
      data: withLines([
        duty("old", { kind: "apply", dueOn: YESTERDAY, applyEnd: TODAY }),
        duty("new", { kind: "promise", customerKey: "c2", companyName: "라마바테크", facts: { dueTime: "09:30" } }),
      ]),
    });

    expect(textOf(due(root.tree, "가나다식품"))).toBe("오늘 마감");
    expect(due(root.tree, "가나다식품").props.className).toContain("text-wedly-red-ink");
    expect(textOf(due(root.tree, "라마바테크"))).toBe("09:30 약속");
    expect(due(root.tree, "라마바테크").props.className).not.toContain("text-wedly-red-ink");
    expect(due(root.tree, "라마바테크").props.className).toContain("text-wedly-t1");
  });
});
