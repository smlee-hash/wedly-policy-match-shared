// 저장한 고객만 다시 읽어 끼우기와, 서버가 쥔 마지막 답이 떠 있을 때 누르기 — 답이 오는 차례를 시험이 정한다.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkData } from "../../serve/policy-work/types";
import { find, jsonResponse, mountTree, stubBrowser, textOf, type HostNode, type Root } from "../policy-deadline/test-kit";
import { GuideTab } from "./guide/GuideTab";
import { PolicyWorkScreen } from "./PolicyWorkScreen";
import type { PolicyWorkScreenProps, WorkView } from "./screen-types";
import { TodayScreen } from "./today/TodayScreen";
import { company, work } from "./work.fixture";
import { KEPT_ANSWER_HEADER } from "./work-api";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: toastMock, Toaster: () => null }));
vi.mock("@wedly/ui-shared/design/select", async () => (await import("./kit/design.stub")).select);
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("./kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("./kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("./kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("./kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("./kit/design.stub")).segmented);

afterEach(() => {
  vi.unstubAllGlobals();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

const ok = (data: WorkData) => jsonResponse({ success: true, data });
const bad = (status = 500) => jsonResponse({ success: false, error: { message: "서버가 바쁩니다" } }, status);
const kept = (data: WorkData, behind?: string) =>
  new Response(JSON.stringify({ success: true, data }), {
    headers: { [KEPT_ANSWER_HEADER]: "1", ...(behind === undefined ? {} : { "x-wedly-kept-behind": behind }) },
  });
/** 두 고객의 이름만 바꿔 어느 답이 보이는지 가린다. */
const both = (one: string, two = "라마바테크", over: Partial<WorkData> = {}) =>
  work({ companies: [company("c1", one, "김담당"), company("c2", two, "이담당")], ...over });
const just = (key: string, name: string, over: Partial<WorkData> = {}) => work({ companies: [company(key, name, "김담당")], ...over });

interface Call {
  url: string;
  signal?: AbortSignal;
  answer: (response: Response) => void;
  cut: () => void;
}

/** 요청을 모아 두고 시험이 고른 차례로 답한다. */
function server(): Call[] {
  stubBrowser("", "/policy-work");
  Object.assign(window, { addEventListener: () => {}, removeEventListener: () => {} });
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) =>
          calls.push({ url, signal: init?.signal ?? undefined, answer: resolve, cut: () => reject(new TypeError("끊김")) }),
        ),
    ),
  );
  return calls;
}

const screen = (over: Partial<PolicyWorkScreenProps> = {}) => (
  <PolicyWorkScreen endpoints={{ work: "/api/work" }} tabs={["today", "company"]} viewer={{ name: "김담당", manager: false }} {...over} />
);

async function mount() {
  const root = mountTree(screen(), { opaque: [TodayScreen, GuideTab] });
  await root.settle();
  return root;
}

const view = (root: Root): WorkView => {
  const found = find(root.tree, (node) => node.tag === "TodayScreen")?.props.view as WorkView | undefined;
  if (!found) throw new Error("화면이 그려져 있어야 합니다.");
  return found;
};
const names = (root: Root) => view(root).data.companies.map((row) => row.companyName);
const note = (root: { tree: HostNode }) => textOf(find(root.tree, (node) => node.tag === "p" && node.props.role === "status")!);
const locked = (root: { tree: HostNode }) => find(root.tree, (node) => node.tag === "main")!.props.inert === true;
const urls = (calls: Call[]) => calls.map((call) => call.url);
const answer = (root: Root, call: Call, response: Response) => root.act(() => call.answer(response));
/** reload 를 부르고, 풀렸는지 볼 함수를 돌려준다. */
async function reload(root: Root, keys?: string | readonly string[]) {
  const done = vi.fn();
  await root.act(() => void view(root).reload(keys).then(done));
  return done;
}
/** 마지막 답이 아닌 답으로 처음 연 화면. */
async function opened(data = both("가나다식품")) {
  const calls = server();
  const root = await mount();
  await answer(root, calls[0]!, ok(data));
  return { root, calls };
}

describe("저장한 고객만 다시 읽기", () => {
  it("그 고객만 읽어 끼우고, 기다림은 그린 뒤에 푼다", async () => {
    const { root, calls } = await opened();

    const done = await reload(root, "c1");
    expect(urls(calls).slice(1)).toEqual(["/api/work?scope=mine&only=c1"]);
    expect(done).not.toHaveBeenCalled();
    await answer(root, calls[1]!, ok(just("c1", "고친식품")));

    expect(names(root)).toEqual(["고친식품", "라마바테크"]);
    expect(done).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(2);
  });

  it("열쇠가 여럿이면 only 를 여러 번 싣는다", async () => {
    const { root, calls } = await opened();
    await reload(root, ["c1", "c2"]);
    expect(calls[1]!.url).toBe("/api/work?scope=mine&only=c1&only=c2");
  });

  it.each([
    ["열쇠 없이", undefined],
    ["빈 글자로", ""],
    ["빈 목록으로", []],
    ["21곳을", Array.from({ length: 21 }, (_, at) => `c${at}`)],
    ["누른 이벤트를 받고", { type: "click" }],
  ])("%s 부르면 전체를 읽는다", async (_name, given) => {
    const { root, calls } = await opened();
    await root.act(() => void Reflect.apply(view(root).reload, undefined, [given]));
    expect(urls(calls).slice(1)).toEqual(["/api/work?scope=mine"]);
  });

  it.each([
    ["서버 오류", (call: Call) => call.answer(bad())],
    ["권한 오류", (call: Call) => call.answer(bad(403))],
    ["통신 끊김", (call: Call) => call.cut()],
    ["날이 바뀐 답", (call: Call) => call.answer(ok(just("c1", "고친식품", { today: "2026-12-25" })))],
    ["할 일을 못 읽은 답", (call: Call) => call.answer(ok(just("c1", "고친식품", { duties: null })))],
  ])("부분 읽기가 %s이면 전체를 읽고, 기다림은 전체가 온 뒤에 푼다", async (_name, end) => {
    const { root, calls } = await opened();
    const done = await reload(root, "c1");

    await root.act(() => end(calls[1]!));

    expect(urls(calls).slice(2)).toEqual(["/api/work?scope=mine"]);
    expect(names(root)).toEqual(["가나다식품", "라마바테크"]);
    expect(done).not.toHaveBeenCalled();
    await answer(root, calls[2]!, ok(both("전체식품")));
    expect(names(root)).toEqual(["전체식품", "라마바테크"]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("도는 중인 전체 읽기보다 나중에 저장한 것은, 늦게 온 전체 답 위에 다시 얹는다", async () => {
    const { root, calls } = await opened();
    const whole = await reload(root);
    const part = await reload(root, "c1");

    await answer(root, calls[2]!, ok(just("c1", "고친식품")));
    expect(names(root)).toEqual(["고친식품", "라마바테크"]);
    expect(part).toHaveBeenCalledOnce();
    expect(whole).not.toHaveBeenCalled();
    await answer(root, calls[1]!, ok(both("저장 전", "새 라마바")));

    expect(names(root)).toEqual(["고친식품", "새 라마바"]);
    expect(whole).toHaveBeenCalledOnce();
  });

  it("전체 답이 먼저 와도 그 뒤에 온 부분 답은 얹는다", async () => {
    const { root, calls } = await opened();
    await reload(root);
    await reload(root, "c1");

    await answer(root, calls[1]!, ok(both("저장 전", "새 라마바")));
    await answer(root, calls[2]!, ok(just("c1", "고친식품")));

    expect(names(root)).toEqual(["고친식품", "새 라마바"]);
  });

  it("전체 읽기보다 먼저 시작한 부분 답은 버린다", async () => {
    const { root, calls } = await opened();
    const part = await reload(root, "c1");
    await reload(root);

    await answer(root, calls[2]!, ok(both("전체식품")));
    await answer(root, calls[1]!, ok(just("c1", "옛 부분")));

    expect(names(root)).toEqual(["전체식품", "라마바테크"]);
    expect(part).toHaveBeenCalledOnce();
  });

  it("전체 답과 한꺼번에 와서 버린 부분 답도, 그 전체 답을 그린 뒤에 기다림을 푼다", async () => {
    const { root, calls } = await opened();
    let seen: string[] = [];
    await root.act(() => void view(root).reload("c1").then(() => (seen = names(root))));
    await reload(root);

    await root.act(() => {
      calls[2]!.answer(ok(both("전체식품")));
      calls[1]!.answer(ok(just("c1", "옛 부분")));
    });

    expect(seen).toEqual(["전체식품", "라마바테크"]);
  });

  it("두 고객을 잇달아 저장해도 서로 취소하지 않는다", async () => {
    const { root, calls } = await opened();
    await reload(root, "c1");
    await reload(root, "c2");
    expect(calls[1]!.signal!.aborted).toBe(false);

    await answer(root, calls[2]!, ok(just("c2", "고친 라마바")));
    await answer(root, calls[1]!, ok(just("c1", "고친식품")));

    expect(names(root)).toEqual(["고친식품", "고친 라마바"]);
  });

  it("같은 고객을 두 번 저장하면 나중에 시작한 것이 이긴다", async () => {
    const { root, calls } = await opened();
    await reload(root, "c1");
    await reload(root, "c1");

    await answer(root, calls[2]!, ok(just("c1", "두 번째")));
    await answer(root, calls[1]!, ok(just("c1", "첫 번째")));

    expect(names(root)).toEqual(["두 번째", "라마바테크"]);
  });

  it("늦게 온 앞 부분 답도 읽은 때를 바꿔, 그 고객의 딸린 자료를 다시 읽게 한다", async () => {
    const { root, calls } = await opened();
    await reload(root, "c1");
    await reload(root, "c2");

    await answer(root, calls[2]!, ok(just("c2", "고친 라마바", { readAt: "2026-12-24T02:00:00.000Z" })));
    await answer(root, calls[1]!, ok(just("c1", "고친식품", { readAt: "2026-12-24T01:00:00.000Z" })));

    expect(view(root).data.readAt).toBe("2026-12-24T01:00:00.000Z");
  });

  it.each([
    ["먼저 온 답 뒤에", [1, 2]],
    ["나중 답 앞에", [2, 1]],
  ])("두 고객 가운데 하나가 %s 실패해도, 읽은 고객은 남기고 전체를 한 번만 읽는다", async (_name, order) => {
    const { root, calls } = await opened();
    const first = await reload(root, "c1");
    const second = await reload(root, "c2");

    for (const at of order) await answer(root, calls[at]!, at === 1 ? ok(just("c1", "고친식품")) : bad());

    expect(names(root)).toEqual(["고친식품", "라마바테크"]);
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    expect(urls(calls).slice(3)).toEqual(["/api/work?scope=mine"]);
    await answer(root, calls[3]!, ok(both("고친식품", "고친 라마바")));
    expect(names(root)).toEqual(["고친식품", "고친 라마바"]);
    expect(second).toHaveBeenCalledOnce();
  });

  it("담당 범위가 바뀌면 부분 읽기를 버린다", async () => {
    const { root, calls } = await opened();
    const done = await reload(root, "c1");

    root.update(screen({ viewer: { name: "김담당", manager: true } }));
    await root.settle();
    expect(calls[1]!.signal!.aborted).toBe(true);
    await answer(root, calls[1]!, ok(just("c1", "옛 범위")));

    expect(names(root)).toEqual(["가나다식품", "라마바테크"]);
    expect(done).toHaveBeenCalledOnce();
    await answer(root, calls[2]!, ok(both("전체식품")));
    expect(names(root)).toEqual(["전체식품", "라마바테크"]);
  });

  it("화면을 떠나면 부분 읽기를 버린다", async () => {
    const { root, calls } = await opened();
    await reload(root, "c1");
    root.unmount();
    expect(calls[1]!.signal!.aborted).toBe(true);
  });
});

describe("서버가 쥔 마지막 답이 떠 있을 때", () => {
  const older = both("옛날상사", "라마바테크", { readAt: "2026-12-24T09:50:00.000Z" });
  const AT = "오후 6시 50분에 읽은 내용입니다.";
  const READING = `${AT} 새 내용을 읽고 있습니다.`;
  const LOCKED = `${AT} 새로 읽은 뒤 누를 수 있습니다.`;
  async function withKept(behind?: string) {
    const calls = server();
    const root = await mount();
    await answer(root, calls[0]!, kept(older, behind));
    return { root, calls };
  }

  it("바로 누를 수 있고, 새 내용을 읽고 있다고 알린다", async () => {
    const { root, calls } = await withKept();

    expect(names(root)).toEqual(["옛날상사", "라마바테크"]);
    expect(locked(root)).toBe(false);
    expect(note(root)).toBe(READING);
    expect(urls(calls)).toEqual(["/api/work?scope=mine&last=1", "/api/work?scope=mine"]);
  });

  it("그 뒤에 바뀐 고객이 있으면 그 고객을 읽어 끼울 때까지만 보기만 한다", async () => {
    const { root, calls } = await withKept("c1,p%3A2");

    expect(urls(calls)).toEqual(["/api/work?scope=mine&last=1", "/api/work?scope=mine&only=c1&only=p%3A2", "/api/work?scope=mine"]);
    expect(locked(root)).toBe(true);
    expect(note(root)).toBe(LOCKED);
    await answer(root, calls[1]!, ok(just("c1", "고친식품")));

    expect(names(root)).toEqual(["고친식품", "라마바테크"]);
    expect(locked(root)).toBe(false);
    expect(note(root)).toBe(READING);
    await answer(root, calls[2]!, ok(both("새식품")));
    expect(names(root)).toEqual(["새식품", "라마바테크"]);
    expect(note(root)).toBe("");
  });

  it("바뀐 고객이 너무 많으면 새 전체 답이 올 때까지 보기만 한다", async () => {
    const { root, calls } = await withKept("many");

    expect(calls).toHaveLength(2);
    expect(locked(root)).toBe(true);
    expect(note(root)).toBe(LOCKED);
    await answer(root, calls[1]!, ok(both("새식품")));
    expect(locked(root)).toBe(false);
    expect(note(root)).toBe("");
  });

  it("바뀐 고객을 못 읽으면 전체를 또 부르지 않고 오고 있는 전체 답을 기다린다", async () => {
    const { root, calls } = await withKept("c1");

    await answer(root, calls[1]!, bad());

    expect(calls).toHaveLength(3);
    expect(locked(root)).toBe(true);
    await answer(root, calls[2]!, ok(both("새식품")));
    expect(locked(root)).toBe(false);
  });

  it("다시 읽으면 마지막 답을 또 받지 않고 전체를 새로 읽는다", async () => {
    const { root, calls } = await withKept();

    const done = await reload(root);

    expect(urls(calls).slice(2)).toEqual(["/api/work?scope=mine"]);
    expect(done).not.toHaveBeenCalled();
    await answer(root, calls[2]!, ok(both("새식품")));
    expect(done).toHaveBeenCalledOnce();
  });

  it("그 위에서 저장한 고객은 부분만 읽고, 먼저 떠난 전체 답이 와도 남는다", async () => {
    const { root, calls } = await withKept();

    const done = await reload(root, "c1");
    expect(calls[2]!.url).toBe("/api/work?scope=mine&only=c1");
    await answer(root, calls[2]!, ok(just("c1", "고친식품")));
    expect(names(root)).toEqual(["고친식품", "라마바테크"]);
    expect(note(root)).toBe(READING);
    expect(done).toHaveBeenCalledOnce();
    await answer(root, calls[1]!, ok(both("저장 전", "새 라마바")));

    expect(names(root)).toEqual(["고친식품", "새 라마바"]);
    expect(note(root)).toBe("");
  });

  it("새로 읽지 못해도 지우지 않고 옛것이라고 알리며, 다시 읽으면 전체를 읽는다", async () => {
    const { root, calls } = await withKept();

    await answer(root, calls[1]!, bad());

    expect(names(root)).toEqual(["옛날상사", "라마바테크"]);
    expect(view(root).stale).toBe(true);
    expect(toastMock.error).toHaveBeenCalledWith("서버가 바쁩니다", expect.any(Object));
    expect(locked(root)).toBe(false);
    expect(note(root)).toBe(AT);
    await reload(root);
    expect(calls[2]!.url).toBe("/api/work?scope=mine");
    expect(note(root)).toBe(READING);
    await answer(root, calls[2]!, ok(both("새식품")));
    expect(view(root).stale).toBe(false);
    expect(note(root)).toBe("");
  });
});
