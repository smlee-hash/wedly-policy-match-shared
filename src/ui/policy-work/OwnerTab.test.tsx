import { afterEach, describe, expect, it, vi } from "vitest";
import { buildKpiResponse } from "../../serve/consulting-kpi/build";
import type { KpiDailyRow, KpiKey, KpiResponse } from "../../serve/consulting-kpi/types";
import { buttonsWith, byTag, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { OwnerTab } from "./OwnerTab";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { duties, duty, state, work } from "./work.fixture";
import type { WorkSignals } from "./work-signals";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

type Cells = Partial<Record<KpiKey, { n: number; d: number }>>;
const row = (consultantKey: string, cells: Cells): KpiDailyRow => ({
  day: "2026-12-24",
  consultantKey,
  external: false,
  values: { "30d": cells, "90d": cells, quarter: cells, all: cells },
  computedAt: "2026-12-24T05:00:00.000Z",
});
const cells = (guide: number): Cells => ({
  contact14: { n: 10, d: 10 },
  guide: { n: guide, d: 10 },
  followup: { n: 18, d: 20 },
  promise: { n: 0, d: 0 },
});
const respond = (guide = 4): KpiResponse =>
  buildKpiResponse({
    rows: [row("김담당", cells(guide)), row("이담당", cells(8)), row("*all", cells(6))],
    viewer: { name: "김담당", isAdmin: false },
    period: "30d",
    group: "all",
    peerNames: "real",
    now: new Date("2026-12-24T06:00:00.000Z"),
  });

const ok = (data: KpiResponse) => jsonResponse({ success: true, data });
const stubFetch = (answer: () => Promise<Response> | Response) => {
  const fetcher = vi.fn<(url: string) => Promise<Response>>(async () => answer());
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};

const SIGNALS: WorkSignals = {
  byCustomer: { c1: { level: "risk", reason: "", quick: ["q-policy"], workTypes: [], done: false, complaint: null } },
  quicks: [
    { value: "q-policy", label: "정책 미안내" },
    { value: "q-late", label: "팔로업 지연" },
  ],
  workTypes: [],
};

const view = (over: Partial<WorkView> = {}): WorkView =>
  viewOf({ endpoints: { work: "/api/work", kpi: { read: "/api/kpi", todo: "/api/kpi/todo" } }, state: state({ tab: "owner" }), ...over });

const mount = async (over: Partial<WorkView> = {}) => {
  const root = mountTree(<OwnerTab view={view(over)} />);
  await root.settle();
  return root;
};

const cardOf = (tree: HostNode, key: string): HostNode => find(tree, (node) => node.props["data-kpi"] === key)!;

describe("성과 탭 — 무엇을 그리나", () => {
  it("관리자 구역을 받으면 그것만 그리고 지표를 읽지 않는다", async () => {
    const fetcher = stubFetch(() => ok(respond()));
    const root = mountTree(<OwnerTab view={view()} board={<p>담당자별 성과</p>} />);
    await root.settle();
    expect(textOf(root.tree)).toBe("담당자별 성과");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("읽을 주소가 없는 앱에서는 아무것도 그리지 않는다", async () => {
    const fetcher = stubFetch(() => ok(respond()));
    const root = await mount({ endpoints: { work: "/api/work" } });
    expect(textOf(root.tree)).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("카드 넷과 동료 표 — 고른 기간으로 읽고, 동료의 고객사 이름은 응답에 있어도 그리지 않는다", async () => {
    const data = respond();
    Object.assign(data.peers.find((peer) => !peer.me)!, { companyName: "비밀상사", todos: ["비밀상사 통화"] });
    const fetcher = stubFetch(() => ok(data));
    const root = await mount();
    expect(fetcher.mock.calls[0][0]).toBe("/api/kpi?period=30d&group=all");
    expect(findAll(root.tree, (node) => !!node.props["data-kpi"]).map((node) => node.props["data-kpi"])).toEqual([
      "contact14",
      "guide",
      "followup",
      "promise",
    ]);
    const text = textOf(root.tree);
    expect(text).toContain("12월 24일 14시 기준 · 최근 30일");
    expect(text).toContain("이담당");
    expect(text).not.toContain("비밀상사");
    expect(textOf(cardOf(root.tree, "guide"))).toContain("2명 중 2위40%평균보다 20%p 낮음평균 601위 80");
    expect(textOf(cardOf(root.tree, "contact14"))).toContain("모두 같음");
    expect(textOf(cardOf(root.tree, "contact14"))).not.toContain("1위");
    // 센 것이 없는 지표는 0% 가 아니다.
    expect(textOf(cardOf(root.tree, "promise"))).toContain("참고—");
    expect(byTag(root.tree, "tr")).toHaveLength(3);
  });
});

describe("성과 탭 — 눌러 가기", () => {
  it("챙길 곳과 밀린 일은 앞 거르기를 풀고 해당 탭으로 간다", async () => {
    stubFetch(() => ok(respond()));
    const go = vi.fn();
    const data = work({ duties: duties([duty("a", { dueOn: "2026-12-20" })]) });
    const root = await mount({ data, signals: SIGNALS, go, state: state({ tab: "owner", q: "가나다", signal: "ok", closed: true }) });

    const [care] = buttonsWith(root.tree, "챙길 곳 1곳 보기");
    expect(care.props["aria-label"]).toBe("정책 안내 실행률 챙길 곳 1곳 보기");
    await root.click(care);
    expect(go.mock.calls[0]).toEqual([expect.objectContaining({ tab: "company", quick: "q-policy", q: "", signal: null, closed: false }), "push"]);
    expect(textOf(cardOf(root.tree, "followup"))).toContain("챙길 곳 없음");

    await root.click(buttonsWith(root.tree, "밀린 일 1건 보기")[0]);
    expect(go.mock.calls[1]).toEqual([expect.objectContaining({ tab: "today", when: "late", q: "", quick: null }), "push"]);
  });

  it("신호가 없는 앱은 챙길 곳을 0곳처럼 적지 않고, 밀린 일이 없으면 단추가 없다", async () => {
    stubFetch(() => ok(respond()));
    const root = await mount();
    expect(textOf(root.tree)).not.toContain("챙길 곳");
    expect(textOf(root.tree)).not.toContain("밀린 일 0건");
  });

  it("신호나 할 일을 못 읽었으면 그렇게 말하고 다시 읽을 수 있다", async () => {
    stubFetch(() => ok(respond()));
    const reload = vi.fn();
    const retry = vi.fn();
    const root = await mount({ data: work({ duties: null }), signals: null, reload, retry });
    expect(textOf(root.tree)).toContain("신호를 읽지 못했습니다");
    expect(textOf(root.tree)).toContain("할 일을 읽지 못했습니다");
    expect(textOf(root.tree)).not.toContain("챙길 곳 없음");
    const [duties, signals] = buttonsWith(root.tree, "다시 불러오기");
    await root.click(signals);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    await root.click(duties);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("성과 탭 — 읽기", () => {
  it("기간을 바꾼 뒤 늦게 온 옛 답은 버린다", async () => {
    const waiting: ((response: Response) => void)[] = [];
    stubFetch(() => new Promise<Response>((resolve) => waiting.push(resolve)));
    const root = await mount();
    expect(textOf(root.tree)).toContain("불러오는 중입니다.");

    root.update(<OwnerTab view={view({ state: state({ tab: "owner", period: "90d" }) })} />);
    await root.settle();
    waiting[1](ok(respond(9)));
    await root.settle();
    waiting[0](ok(respond(1)));
    await root.settle();

    expect(textOf(cardOf(root.tree, "guide"))).toContain("찾은 정책 10건 가운데 9건 안내");
    expect(textOf(root.tree)).toContain("최근 90일");
  });

  it("못 읽으면 값이나 빈 표를 그리지 않고, 다시 불러와 되면 알린다", async () => {
    let broken = true;
    const fetcher = stubFetch(() => (broken ? jsonResponse({ success: false, error: { message: "" } }, 500) : ok(respond())));
    const notify = vi.fn();
    const root = await mount({ notify });
    expect(textOf(root.tree)).toContain("불러오지 못했습니다");
    expect(textOf(root.tree)).not.toContain("%");
    expect(byTag(root.tree, "table")).toHaveLength(0);

    broken = false;
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(byTag(root.tree, "table")).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith({ text: "다시 불러왔습니다." });
  });

  it("권한이 없으면 서버가 준 까닭을 보이고 다시 읽기를 권하지 않는다", async () => {
    stubFetch(() => jsonResponse({ success: false, error: { message: "성과를 볼 권한이 없습니다." } }, 403));
    const root = await mount();
    expect(textOf(root.tree)).toContain("성과를 볼 권한이 없습니다.");
    expect(buttonsWith(root.tree, "다시 불러오기")).toHaveLength(0);
  });

  it("고른 기간에 기록이 없으면 누적으로 넓힐 수 있다", async () => {
    const data = respond();
    stubFetch(() =>
      ok({ ...data, me: null, peers: [] }),
    );
    const go = vi.fn();
    const root = await mount({ go });
    expect(textOf(root.tree)).toContain("아직 이 기간의 기록이 없습니다");
    await root.click(buttonsWith(root.tree, "누적으로 보기")[0]);
    expect(go).toHaveBeenCalledWith({ period: "all" });
  });
});

describe("성과 탭 — 처음 맡은 사람에게 도움이 되나", () => {
  const NEWCOMER = "처음 맡은 사람에게 도움이 되나";
  const report = { speed: [], speedSkipped: 0, used: { opened: 0, taken: 0 }, applied: null, stuckAgain: null };
  const endpoints = { work: "/api/work", newcomer: "/api/newcomer" };
  const viewer = (manager: boolean) => ({ name: "김담당", manager });
  const stub = () => stubFetch(() => jsonResponse({ success: true, data: report }));

  it("관리자에게는 앱이 넘긴 성과 표 아래에 그린다", async () => {
    const fetcher = stub();
    const root = mountTree(<OwnerTab view={view({ endpoints, viewer: viewer(true) })} board={<p>담당자별 성과</p>} />);
    await root.settle();

    const body = textOf(root.tree);
    expect(body).toContain("담당자별 성과");
    expect(body.indexOf("담당자별 성과")).toBeLessThan(body.indexOf(NEWCOMER));
    expect(fetcher.mock.calls.map((call) => call[0])).toEqual(["/api/newcomer"]);
  });

  it.each([
    ["담당자에게는", { endpoints, viewer: viewer(false) }],
    ["주소가 없으면", { endpoints: { work: "/api/work" }, viewer: viewer(true) }],
  ])("%s 그리지도 부르지도 않는다", async (_, over) => {
    const fetcher = stub();
    const root = await mount(over);

    expect(textOf(root.tree)).not.toContain(NEWCOMER);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("성과 탭 — 담당자별 성과 표", () => {
  type Money = { kim: number; lee: number; total: number; undated: number };
  const adminRespond = (money?: Money): KpiResponse => {
    const paid = (amount: number, undated = 0) => (money ? { month: "2026-12", amount, undated } : null);
    return buildKpiResponse({
      rows: [
        { ...row("김담당", cells(4)), paid: paid(money?.kim ?? 0) },
        { ...row("이담당", cells(8)), paid: paid(money?.lee ?? 0) },
        { ...row("*all", cells(6)), paid: paid(money?.total ?? 0, money?.undated) },
      ],
      viewer: { name: "팀장", isAdmin: true },
      period: "30d",
      group: "all",
      peerNames: "real",
      now: new Date("2026-12-24T06:00:00.000Z"),
    });
  };
  const manager = { name: "팀장", manager: true };
  const mountBoard = async (over: Partial<WorkView> = {}) => {
    const root = mountTree(<OwnerTab view={view({ viewer: manager, ...over })} board={<p>앱이 준 구역</p>} />);
    await root.settle();
    return root;
  };
  const sectionOf = (tree: HostNode) => find(tree, (node) => node.props["aria-label"] === "담당자별 성과");
  const rowOf = (tree: HostNode, name: string): HostNode =>
    byTag(byTag(tree, "tbody")[0], "tr").find((tr) => textOf(byTag(tr, "th")[0]) === name)!;
  const labelled = (tree: HostNode, label: string) => find(tree, (node) => node.tag === "button" && node.props["aria-label"] === label);
  const GUIDE_KIM = "김담당 정책 안내 실행률 40%, 해당 고객사 보기";

  it("관리자에게만 앱이 준 구역 앞에 그린다 — 구역이 없는 앱에는 없다", async () => {
    const fetcher = stubFetch(() => ok(adminRespond()));
    const root = await mountBoard();
    const text = textOf(root.tree);
    expect(sectionOf(root.tree)).toMatchObject({ tag: "section" });
    expect(text.indexOf("담당자별 성과")).toBeLessThan(text.indexOf("앱이 준 구역"));
    expect(text).toContain("12월 24일 14시 기준 · 최근 30일. 이름이나 숫자를 누르면 그 담당자의 할 일이나 고객사가 열립니다.");
    expect(byTag(byTag(root.tree, "thead")[0], "th").map(textOf).slice(0, 5)).toEqual([
      "담당자",
      "밀린 일",
      "오늘까지",
      "이번 달 받은 성공보수",
      "성공보수 수령 비율",
    ]);
    expect(fetcher.mock.calls[0][0]).toBe("/api/kpi?period=30d&group=all");
    root.unmount();

    const member = await mountBoard({ viewer: { name: "김담당", manager: false } });
    expect(textOf(member.tree)).toBe("앱이 준 구역");
    member.unmount();

    const noBoard = await mount({ viewer: manager });
    expect(sectionOf(noBoard.tree)).toBeUndefined();
    noBoard.unmount();
  });

  it("이름과 숫자를 누르면 그 담당자만 거른 탭으로 가고, 나머지 거르기는 풀린다", async () => {
    stubFetch(() => ok(adminRespond()));
    const go = vi.fn();
    const data = work({
      duties: duties([duty("a", { dueOn: "2026-12-20" }), duty("b"), duty("c", { dueOn: "2026-12-20", customerKey: "c2", ownerName: "이담당" })]),
    });
    const before = state({ tab: "owner", q: "가나다", signal: "ok", closed: true, when: "soon" });
    const root = await mountBoard({ data, signals: SIGNALS, go, state: before });
    const cleared = { owner: "김담당", when: null, q: "", signal: null, closed: false };

    await root.click(buttonsWith(root.tree, "김담당")[0]);
    await root.click(labelled(root.tree, "김담당 밀린 일 1건 보기"));
    await root.click(labelled(root.tree, "김담당 오늘까지 1건 보기"));
    expect(go.mock.calls).toEqual([0, 1, 2].map(() => [expect.objectContaining({ ...cleared, tab: "today", quick: null }), "push"]));

    await root.click(labelled(root.tree, GUIDE_KIM));
    expect(go.mock.calls[3]).toEqual([expect.objectContaining({ ...cleared, tab: "company", quick: "q-policy" }), "push"]);

    // 챙길 고객사가 없는 담당자의 값은 글자다. 처진 칸의 평균은 누구에게나 붙는다.
    expect(labelled(root.tree, "이담당 정책 안내 실행률 80%, 해당 고객사 보기")).toBeUndefined();
    expect(textOf(rowOf(root.tree, "김담당"))).toContain("2위 · 평균 60%");
    expect(textOf(rowOf(root.tree, "이담당"))).toContain("오늘까지0건");
    root.unmount();
  });

  it("할 일이나 신호를 못 읽으면 0 으로 적지 않고 단추를 두지 않는다", async () => {
    stubFetch(() => ok(adminRespond()));
    const root = await mountBoard({ data: work({ duties: null }), signals: null });
    const line = rowOf(root.tree, "김담당");
    expect(textOf(line)).toContain("밀린 일못 읽음오늘까지못 읽음");
    expect(textOf(line)).not.toContain("0건");
    expect(byTag(line, "button").map(textOf)).toEqual(["김담당"]);
    root.unmount();
  });

  it("받은 성공보수를 모르면 0원이 아니라 「아직 모름」이고 합계 줄이 없다", async () => {
    stubFetch(() => ok(adminRespond()));
    const root = await mountBoard();
    expect(textOf(rowOf(root.tree, "김담당"))).toContain("이번 달 받은 성공보수아직 모름");
    expect(textOf(root.tree)).not.toContain("0원");
    expect(textOf(root.tree)).not.toContain("이번 달 회사 전체");
    root.unmount();
  });

  it("숨기는 등급이라 feeMonth 칸이 아예 없으면 성공보수 열과 「아직 모름」도 보이지 않는다", async () => {
    const hidden = { ...adminRespond() };
    delete hidden.feeMonth;
    stubFetch(() => ok(hidden));
    const root = await mountBoard();
    expect(textOf(root.tree)).not.toContain("이번 달 받은 성공보수");
    expect(textOf(root.tree)).not.toContain("아직 모름");
    root.unmount();
  });

  it("빠진 돈과 겹쳐 센 돈이 있을 때만 합계 뒤에 말한다", async () => {
    stubFetch(() => ok(adminRespond({ kim: 1_000_000, lee: 500_000, total: 1_200_000, undated: 30_000 })));
    const root = await mountBoard();
    expect(textOf(rowOf(root.tree, "김담당"))).toContain("1,000,000원");
    expect(textOf(root.tree)).toContain(
      "이번 달 회사 전체 1,200,000원. 입금일이 비어 있는 돈 30,000원은 넣지 않았습니다. 담당이 둘인 고객은 두 사람에게 모두 들어갑니다.",
    );
    root.unmount();

    stubFetch(() => ok(adminRespond({ kim: 1_000_000, lee: 500_000, total: 1_500_000, undated: 0 })));
    const plain = await mountBoard();
    expect(textOf(plain.tree)).toContain("이번 달 회사 전체 1,500,000원");
    expect(textOf(plain.tree)).not.toContain("입금일이 비어 있는 돈");
    expect(textOf(plain.tree)).not.toContain("담당이 둘인 고객");
    plain.unmount();
  });

  it("고른 기간에 기록이 없으면 누적으로 넓힐 수 있다", async () => {
    const data = adminRespond();
    stubFetch(() => ok({ ...data, me: null, peers: [] }));
    const go = vi.fn();
    const root = await mountBoard({ go });
    expect(textOf(root.tree)).toContain("아직 이 기간의 기록이 없습니다기간을 늘리면 앞선 기록이 나옵니다.");
    expect(byTag(root.tree, "table")).toHaveLength(0);
    await root.click(buttonsWith(root.tree, "누적으로 보기")[0]);
    expect(go).toHaveBeenCalledWith({ period: "all" });
    root.unmount();
  });
});
