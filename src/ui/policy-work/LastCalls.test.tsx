// 「지난 통화」 — 최근 세 건, 읽는 중 · 못 읽음 · 0건의 구별, 다른 고객의 통화가 섞이지 않는 것.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));

import type { CallLine } from "../../serve/policy-journey/read";
import { buttonsWith, find, jsonResponse, mountTree, textOf } from "../policy-deadline/test-kit";
import { CaseBench } from "./CaseBench";
import { DutyBench } from "./DutyBench";
import { WithLastCalls } from "./LastCalls";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { duties, duty, policy, work, workCase } from "./work.fixture";

const call = vi.fn<(url: string) => Promise<Response>>();
beforeEach(() => {
  call.mockReset();
  vi.stubGlobal("fetch", call);
});
afterEach(() => vi.unstubAllGlobals());

const answerOf = (lastCalls: CallLine[]) => jsonResponse({ success: true, data: { lastCalls } });
const answer = (lastCalls: CallLine[]) => call.mockImplementation(async () => answerOf(lastCalls));

const CALLS: CallLine[] = [
  { on: "2026-12-22", result: "통화함", line: "승인서를 받으면 보내 주기로 했습니다" },
  { on: "2026-12-19", result: "안 받음", line: "" },
  { on: "2026-12-10", result: "통화함", line: "신청을 마쳤습니다" },
  { on: "2026-12-01", result: "통화함", line: "네 번째 통화" },
];

const view = (over: Partial<WorkView> = {}) => viewOf({ endpoints: { work: "/api/work", journey: "/api/journey" }, ...over });
const box = (shown: WorkView, customerKey = "c1") => (
  <WithLastCalls view={shown} customerKey={customerKey}>
    <p>지금 할 일</p>
  </WithLastCalls>
);
const mount = (over: Partial<WorkView> = {}) => mountTree(box(view(over)));
const text = (root: ReturnType<typeof mountTree>) => textOf(root.tree);

describe("지난 통화", () => {
  it("「모두 보기」는 기록 화면이 있는 앱이면 통화 수와 상관없이 나와 그 고객의 기록을 연다", async () => {
    const openLog = vi.fn();
    for (const calls of [CALLS, CALLS.slice(0, 3), []]) {
      answer(calls);
      const root = mount({ openLog });
      expect(buttonsWith(root.tree, "모두 보기")).toHaveLength(1);
      await root.settle();
      await root.click(buttonsWith(root.tree, "모두 보기")[0]!);
    }
    expect(openLog.mock.calls.map(([company]) => company.customerKey)).toEqual(["c1", "c1", "c1"]);
  });

  it("그 고객을 읽어 최근 세 건의 결과 · 한 줄 · 날짜만 보이고, 기록 화면이 없는 앱에는 「모두 보기」가 없다", async () => {
    answer(CALLS);
    const root = mount();
    await root.settle();

    expect(call.mock.calls.map(([url]) => url)).toEqual(["/api/journey?customer=c1"]);
    expect(text(root)).toContain("통화함 승인서를 받으면 보내 주기로 했습니다12/22안 받음 12/19통화함 신청을 마쳤습니다12/10");
    expect(text(root)).not.toContain("네 번째 통화");
    expect(text(root)).not.toContain("모두 보기");
  });

  it.each([
    [1199, false],
    [1200, true],
  ])("폭 %i 에서 처음 펴져 있는지는 %s 이고, 어느 폭에서나 단추로 바꾼다", async (innerWidth, opened) => {
    vi.stubGlobal("window", { innerWidth });
    answer(CALLS);
    const root = mount();
    await root.settle();
    const toggle = () => buttonsWith(root.tree, /^지난 통화/)[0]!;
    const hidden = () => String(find(root.tree, (n) => n.tag === "div" && n.props.id === toggle().props["aria-controls"])!.props.className).split(" ").includes("hidden");
    const now = () => [toggle().props["aria-expanded"], hidden(), textOf(toggle())];
    const shape = (open: boolean) => [open, !open, open ? "지난 통화접기" : "지난 통화펼치기"];

    expect(now()).toEqual(shape(opened));
    await root.click(toggle());
    expect(now()).toEqual(shape(!opened));
  });

  it("읽는 중 · 0건 · 못 읽음을 구별하고, 못 읽었으면 다시 부른다", async () => {
    call.mockImplementation(() => new Promise<Response>(() => {}));
    const loading = mount();
    expect(text(loading)).toContain("불러오는 중입니다.");
    // 읽는 중인 요청은 함께 나눠 쓴다 — 내려야 다음 읽기가 새로 나간다.
    loading.unmount();

    answer([]);
    const empty = mount();
    await empty.settle();
    expect(text(empty)).toContain("통화 기록이 없습니다.");

    call.mockImplementation(async () => jsonResponse({ success: false, error: { message: "고객 정보를 읽지 못했습니다." } }, 500));
    const failed = mount();
    await failed.settle();
    expect(text(failed)).toContain("고객 정보를 읽지 못했습니다.");
    expect(text(failed)).not.toContain("통화 기록이 없습니다.");

    answer(CALLS);
    await failed.click(buttonsWith(failed.tree, "다시 불러오기")[0]);
    expect(text(failed)).toContain("신청을 마쳤습니다");
    expect(text(failed)).not.toContain("고객 정보를 읽지 못했습니다.");
  });

  it("다른 고객으로 옮기면 앞 고객의 통화가 바로 사라진다", async () => {
    answer(CALLS);
    const shown = view();
    const root = mountTree(box(shown));
    await root.settle();

    call.mockImplementation(() => new Promise<Response>(() => {}));
    root.update(box(shown, "c2"));

    expect(text(root)).not.toContain("승인서를 받으면");
    expect(text(root)).toContain("불러오는 중입니다.");
    root.unmount();
  });

  it("늦게 온 앞 고객의 답은 버린다", async () => {
    let late!: (response: Response) => void;
    call.mockImplementationOnce(() => new Promise<Response>((resolve) => (late = resolve)));
    const shown = view();
    const root = mountTree(box(shown));
    answer([{ on: "2026-12-23", result: "통화함", line: "뒤 고객의 말" }]);
    root.update(box(shown, "c2"));
    await root.settle();
    await root.act(() => late(answerOf([{ on: "2026-12-22", result: "통화함", line: "앞 고객의 말" }])));

    expect(text(root)).toContain("뒤 고객의 말");
    expect(text(root)).not.toContain("앞 고객의 말");
  });

  it("화면 자료가 새로 읽히면 다시 읽는다", async () => {
    answer(CALLS);
    const root = mount();
    await root.settle();

    answer([{ on: "2026-12-24", result: "통화함", line: "방금 적은 말" }, ...CALLS]);
    root.update(box(view({ data: work({ readAt: "2026-12-24T01:00:00.000Z" }) })));
    await root.settle();

    expect(call).toHaveBeenCalledTimes(2);
    expect(text(root)).toContain("방금 적은 말");
  });

  it("읽을 주소가 없는 앱이나 고객을 모르는 일에는 자리가 없다", () => {
    for (const root of [mount({ endpoints: { work: "/api/work" } }), mountTree(box(view(), ""))]) expect(text(root)).toBe("지금 할 일");
    expect(call).not.toHaveBeenCalled();
  });
});

describe("지난 통화가 놓이는 자리", () => {
  const bench = { done: null, after: null, nav: null, back: null, start: null };

  it("할 일 화면은 해야 할 일과 함께 나온다", async () => {
    answer(CALLS);
    const root = mountTree(<DutyBench view={view()} item={null} duty={duty("d1", { kind: "first_contact" })} {...bench} />);
    await root.settle();

    expect(call.mock.calls.map(([url]) => url)).toEqual(["/api/journey?customer=c1"]);
    expect(text(root).indexOf("지난 통화")).toBeGreaterThan(text(root).indexOf("해야 할 일"));
  });

  it("정책 한 건 화면도 같다", async () => {
    answer(CALLS);
    const item = workCase("c1", "p1", 3, "guided");
    const line = duty("d1", { kind: "guide", bucketKey: "p1" });
    const data = work({ policies: [policy("p1")], cases: [item], duties: duties([line]) });
    const root = mountTree(<CaseBench view={view({ data })} item={item} duty={line} {...bench} />);
    await root.settle();

    expect(call.mock.calls.map(([url]) => url)).toContain("/api/journey?customer=c1");
    expect(text(root).indexOf("지난 통화")).toBeGreaterThan(text(root).indexOf("해야 할 일"));
  });
});
