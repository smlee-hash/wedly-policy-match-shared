// 할 일 판의 저장한 뒤 · 적던 글 · 흐린 단추 · 다음 연락일 · 고객사 머리.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DutyDone, DutyLine } from "../../serve/policy-work/duty";
import { buttonsWith, find, type HostNode, jsonResponse, mountTree, type Root, textOf } from "../policy-deadline/test-kit";
import { DutyBench } from "./DutyBench";
import type { BenchProps, WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { company, duties, duty, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
// 지난 통화의 읽기는 LastCalls.test 가 본다. 여기의 fetch 흉내는 저장 통로만 받는다.
vi.mock("./LastCalls", () => ({ WithLastCalls: ({ children }: { children: unknown }) => children }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const URL = "/api/duty";
const view = (over: Partial<WorkView> = {}) => viewOf({ endpoints: { work: "/api/work", duty: URL }, ...over });
const props = (over: Partial<BenchProps> = {}): BenchProps => ({ view: view(), item: null, duty: null, done: null, after: null, nav: null, back: null, start: null, ...over });
const mount = (over: Partial<BenchProps> = {}) => mountTree(<DutyBench {...props(over)} />);

const contact = (over: Partial<DutyLine> = {}) => duty("d1", { kind: "first_contact", reason: "newly_assigned", fields: ["memo", "date"], contact: "phone", ...over });
const finished: DutyDone = { id: "d1", kind: "invoice", customerKey: "c1", companyName: "가나다식품", ownerName: null, bucketKey: null, againOn: null, undo: null, at: "2026-12-24T01:00:00.000Z" };

function server(body: unknown = { success: true, data: {} }) {
  const sent: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return jsonResponse(body);
  });
  vi.stubGlobal("fetch", fetch);
  return { sent, fetch };
}

const node = (root: Root, tag: string) => find(root.tree, (n) => n.tag === tag);
const input = (root: Root, type: string) => find(root.tree, (n) => n.tag === "input" && n.props.type === type);
const type = (root: Root, target: HostNode | undefined, value: string) => root.act(() => (target!.props.onChange as (e: unknown) => void)({ target: { value } }));
const button = (root: Root, text: string | RegExp) => buttonsWith(root.tree, text)[0];
const text = (root: Root) => textOf(root.tree);

describe("저장하면 목록에서 사라지는 줄", () => {
  const owner = duty("d1", { kind: "owner", fields: ["owner"] });
  const withLines = (lines: DutyLine[], over: Partial<WorkView> = {}) => view({ data: work({ duties: duties(lines) }), ...over });
  const save = async (root: Root) => {
    await root.click(button(root, /이담당/));
    await root.click(button(root, "담당 정하기"));
  };

  it("다시 읽기 전에는 저장 단추가 다시 눌리지 않고, 다시 읽어 줄이 없으면 빈 양식 대신 「끝냄」과 다음 고객", async () => {
    const { sent } = server();
    const open = vi.fn();
    const first = withLines([owner]);
    const base = { duty: owner, after: { left: 2, saved: 1, open } };
    const root = mount({ ...base, view: first });
    await save(root);
    expect(button(root, "저장하는 중")?.props.disabled).toBe(true);
    await root.click(button(root, "저장하는 중"));
    expect(sent).toHaveLength(1);

    root.update(<DutyBench {...props({ ...base, view: withLines([], { drafts: first.drafts }) })} />);
    await root.settle();
    expect(text(root)).toContain("끝냄");
    expect(text(root)).toContain("이담당에게 맡겼습니다.");
    expect(button(root, "담당 정하기")).toBeUndefined();
    expect(button(root, /이담당/)).toBeUndefined();
    expect(button(root, "미루기")).toBeUndefined();
    await root.click(button(root, "다음 고객(남은 2건)"));
    expect(open).toHaveBeenCalled();

    await root.click(button(root, "되돌리기"));
    expect(sent[1]).toEqual({ id: "d1", version: 1, action: "undo", values: {} });
  });

  it("고객사 창의 저장 통로로 보낸 줄(신청 기록 맞추기)도 사라지면 끝난 것이다", async () => {
    server({ success: true, data: { version: 8, eventIds: ["e9"] } });
    const line = duty("d1", { kind: "link", bucketKey: "k:1", ref: { kind: "outcome", id: "o1" } });
    const cases = [workCase("c1", "k:1", 5, "applied", { version: 7 })];
    const endpoints = { work: "/api/work", duty: URL, journey: "/api/journey" };
    const first = view({ data: work({ cases, duties: duties([line]) }), endpoints });
    const root = mount({ view: first, duty: line });
    await root.click(button(root, "기록 연결하기"));
    expect(button(root, "저장하는 중")?.props.disabled).toBe(true);

    root.update(<DutyBench {...props({ view: view({ data: work({ cases }), endpoints, drafts: first.drafts }), duty: line })} />);
    await root.settle();
    expect(text(root)).toContain("끝냄");
    expect(button(root, "기록 연결하기")).toBeUndefined();
    expect(button(root, "되돌리기")?.tag).toBe("button");
  });

  it("할 일을 못 읽었으면 끝난 것으로 보지 않는다", async () => {
    server();
    const first = withLines([owner]);
    const root = mount({ view: first, duty: owner });
    await save(root);
    root.update(<DutyBench {...props({ view: view({ data: work({ duties: null }), drafts: first.drafts }), duty: owner })} />);
    await root.settle();
    expect(text(root)).not.toContain("끝냄");
    expect(button(root, "담당 정하기")?.tag).toBe("button");
  });

  it("「되돌리기」는 가장 최근에 저장한 하나에만 있다", async () => {
    server();
    const other = duty("d2", { kind: "owner", fields: ["owner"], customerKey: "c2", companyName: "라마바테크" });
    const first = withLines([owner, other]);
    const after = withLines([], { drafts: first.drafts });
    const root = mount({ view: first, duty: owner });
    await save(root);
    root.update(<DutyBench {...props({ view: first, duty: other })} />);
    await root.settle();
    await save(root);
    root.update(<DutyBench {...props({ view: after, duty: owner })} />);
    await root.settle();
    expect(text(root)).toContain("끝냄");
    expect(button(root, "되돌리기")).toBeUndefined();
  });
});

describe("저장하지 않은 글", () => {
  it("다른 줄에 다녀와도 남고, 저장하면 비고, 되돌리면 저장 직전 값이 돌아온다", async () => {
    server();
    const notify = vi.fn();
    const same = view({ notify });
    const root = mount({ view: same, duty: contact() });
    await type(root, node(root, "textarea"), "적던 말");
    root.update(<DutyBench {...props({ view: same, duty: contact({ id: "d2", customerKey: "c2" }) })} />);
    await root.settle();
    root.update(<DutyBench {...props({ view: same, duty: contact() })} />);
    await root.settle();
    expect(node(root, "textarea")?.props.value).toBe("적던 말");

    await root.click(button(root, "저장하고 기본 자료로"));
    expect(node(root, "textarea")?.props.value).toBe("");
    await root.act(() => notify.mock.calls[0]![0].undo());
    expect(node(root, "textarea")?.props.value).toBe("적던 말");
  });
});

describe("흐린 저장 단추", () => {
  const press = async (line: DutyLine, label: string) => {
    const focus = vi.fn();
    const getElementById = vi.fn<(id: string) => { focus: () => void }>(() => ({ focus }));
    vi.stubGlobal("document", { getElementById });
    const { fetch } = server();
    const root = mount({ duty: line });
    await root.click(button(root, label));
    expect(fetch).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(1);
    return { root, focused: getElementById.mock.calls[0]![0] };
  };

  it("누르면 빈 칸을 말하고 그 칸으로 초점을 옮긴다", async () => {
    const memo = await press(contact(), "저장하고 기본 자료로");
    expect(text(memo.root)).toContain("고객이 말한 것을 한 줄 적어 주세요.");
    expect(memo.focused).toBe(node(memo.root, "textarea")?.props.id);
    await type(memo.root, node(memo.root, "textarea"), "말");
    expect(text(memo.root)).not.toContain("한 줄 적어 주세요.");
  });

  it("날짜 칸은 칸 이름으로, 둘째 칸이 비면 둘째 칸으로", async () => {
    const docs = await press(duty("d1", { kind: "docs", fields: ["date"] }), "저장하고 그날 다시 보기");
    expect(text(docs.root)).toContain("보내 주기로 한 날을 적어 주세요.");
    const check = await press(duty("d1", { kind: "check_in", fields: ["memo", "date"] }), "저장하고 그날 다시 보기");
    expect(text(check.root)).toContain("다음 연락 날짜를 적어 주세요.");
    expect(check.focused).toBe(input(check.root, "date")?.props.id);
  });

  it("담당 · 때 칸", async () => {
    const owner = await press(duty("d1", { kind: "owner", fields: ["owner"] }), "담당 정하기");
    expect(text(owner.root)).toContain("맡을 사람을 골라 주세요.");
    const when = await press(duty("d1", { kind: "set_date", fields: ["when"] }), "저장하고 그날 다시 보기");
    expect(text(when.root)).toContain("고객이 말한 때를 고르거나 날짜를 적어 주세요.");
  });
});

describe("다음 연락일 고르기", () => {
  const line = duty("w", { kind: "set_date", fields: ["when"] });

  it("단추에 날짜가 있고, 누르면 날짜 칸이 채워지며 고른 말을 보낸다", async () => {
    const { sent } = server();
    const root = mount({ duty: line });
    expect(textOf(button(root, /다음 주쯤/)!)).toContain("12/28(월)");
    expect(textOf(button(root, /다음 달쯤/)!)).toContain("1/4(월)");
    // 서버가 다른 날로 세는 동안에는 날짜를 말하지 않는다.
    expect(textOf(button(root, /날짜를 말하지 않음/)!)).not.toMatch(/\d+\/\d+/);
    await root.click(button(root, /다음 주쯤/));
    expect(input(root, "date")?.props.value).toBe("2026-12-28");
    await root.click(button(root, "저장하고 그날 다시 보기"));
    expect(sent[0]!.values).toEqual({ when: "next_week" });
  });

  it("저장한 줄에는 고른 날이 남는다", async () => {
    server();
    const same = view();
    const root = mount({ view: same, duty: line });
    await root.click(button(root, /다음 달쯤/));
    await root.click(button(root, "저장하고 그날 다시 보기"));
    root.update(<DutyBench {...props({ view: same, duty: line, done: { ...finished, id: "w", kind: "set_date" } })} />);
    await root.settle();
    expect(text(root)).toContain("다음 연락 날짜 1/4(월)");
  });

  it("날짜를 직접 적으면 같은 날 단추가 눌리고 날짜로 보낸다", async () => {
    const { sent } = server();
    const root = mount({ duty: line });
    await type(root, input(root, "date"), "2026-12-28");
    expect(button(root, /다음 주쯤/)?.props["aria-pressed"]).toBe(true);
    expect(button(root, /다음 달쯤/)?.props["aria-pressed"]).toBe(false);
    await root.click(button(root, "저장하고 그날 다시 보기"));
    expect(sent[0]!.values).toEqual({ date: "2026-12-28" });
  });
});

describe("고객사 머리", () => {
  const head = (over: Parameters<typeof company>[3], owner = "김담당") => {
    const data = work({ companies: [company("c1", "가나다식품", owner, over)] });
    return text(mount({ view: view({ data }), duty: contact() }));
  };

  it("마지막 연락과 담당", () => {
    const called = { lastContactOn: "2026-12-05", lastContactCalled: true, region: "가나시" };
    expect(head(called)).toContain("가나시 · 마지막 연락 12월 5일 통화 · 담당 김담당");
    expect(head({ ...called, lastContactCalled: false })).toContain("가나시 · 마지막 연락 12월 5일 · 담당 김담당");
    expect(head({}, "")).toContain("마지막 연락 아직 없음 · 담당 아직 없음");
  });
});
