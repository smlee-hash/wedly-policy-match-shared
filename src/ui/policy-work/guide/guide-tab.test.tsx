import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextField } from "@wedly/ui-shared/design/input";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { SearchField } from "@wedly/ui-shared/design/search-field";
import { toast } from "@wedly/ui-shared/design/toast";
import type { DutyWords, NeedAnswer, NeedDoc, PolicyAt } from "../../../serve/policy-duty/today-types";
import type { WorkData } from "../../../serve/policy-work/types";
import { buttonsWith, byTag, find, jsonResponse, mountTree, textOf, type Root } from "../../policy-deadline/test-kit";
import { Tell } from "../kit";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, state, TODAY, work } from "../work.fixture";
import type { WorkState, WorkTab } from "../work-state";
import { CustomersView } from "./CustomersView";
import type { GuidePathRead, GuidePolicyRead } from "./guide-read";
import { guideActions, GuidePane, GuideTab } from "./GuideTab";
import type { StepNo } from "./guide-types";
import { Lacks } from "./Lacks";
import { Ring, Road } from "./Road";
import { Rules } from "./Rules";
import { StepWork } from "./StepWork";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const GUIDE = { path: "/g/path", policy: "/g/policy", job: "/g/job", score: "/g/score" };
const ENDPOINTS = { work: "/api/work", noFits: "/api/nofits", day: { talks: "/g/talks" }, guide: GUIDE };

const answer: NeedAnswer = { key: "a1", name: "수출 금액", ask: "지난해 수출이 얼마인가요?", more: null, why: "금액이 정해집니다", good: null, bad: null };
const doc: NeedDoc = { key: "d1", name: "납세증명서", got: false, source: "홈택스", how: ["로그인"], look: ["발급일"], tell: null, why: null, workdays: null };

const at = (customerKey: string, bucketKey: string, over: Partial<PolicyAt> = {}): PolicyAt => ({
  customerKey, bucketKey, name: `정책 ${bucketKey}`, pays: "grant", amount: null, closeOn: null, answers: [], docs: [], owedOn: null,
  resultOn: null, reviewText: null, payText: null, fee: null, attempt: 1, step: "lacks", ended: null, conds: 2, papers: 1, dutyId: null, prep: null, notFit: null, allRead: true, closeNote: null, promiseText: null,
  ...over,
});

const stepsWith = (first: Partial<PolicyAt> = {}) => [
  at("c1", "p1", { name: "청년 지원금", closeOn: "2026-12-30", answers: [answer], docs: [doc], ...first }),
  at("c2", "p2", { name: "수출 바우처", closeOn: "2027-01-20" }),
];

const dataWith = (over: Partial<WorkData> = {}) =>
  work({
    policies: [policy("p1", { title: "청년 지원금", amountText: "최대 720만 원", applyEnd: "2026-12-30" }), policy("p2", { title: "수출 바우처", applyEnd: "2027-01-20" })],
    duties: duties([], { steps: stepsWith() }),
    ...over,
  });

const viewWith = (tab: WorkTab, patch: Partial<WorkState> = {}, over: Partial<WorkView> = {}): WorkView =>
  viewOf({ endpoints: ENDPOINTS, data: dataWith(), state: state({ tab, ...patch }), go: vi.fn(), reload: vi.fn(async () => {}), ...over });

const PATH: GuidePathRead = {
  sources: [],
  rules: [],
  facts: { spend: null, money: null, field: null, resultDay: null, promiseWithin: null, promiseDay: null, workMonths: null, spendTime: null, cashTime: null, cashDay: null, paid: null, feeRate: null, fee: null, screens: {} },
  answers: [answer],
  docs: [doc],
  marks: {},
};
const POLICY: GuidePolicyRead = { sources: [], rules: [{ id: "a1", q: "수출했나요?", plain: null, plainByAi: false, cite: null }], papers: ["사업자등록증", "재무제표"] };

type Body = Record<string, unknown> | null;
let sent: { url: string; method: string; body: Body }[] = [];

/** 주소마다 돌려줄 답. 함수면 부를 때마다 새로 만들고, 약속이면 풀릴 때까지 기다린다. */
const serve = (routes: Record<string, unknown> = {}) => {
  const all: Record<string, unknown> = { "/g/talks": { talks: [], promise: null }, "/g/path": PATH, "/g/policy": POLICY, "/g/score": [], "/g/job": { dutyId: "d7" }, "/api/nofits": [], ...routes };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as Body) : null;
      sent.push({ url, method: init.method ?? "GET", body });
      const reply = all[url.split("?")[0]];
      const data = await (typeof reply === "function" ? (reply as (body: Body) => unknown)(body) : reply);
      return data instanceof Response ? data : jsonResponse({ success: true, data });
    }),
  );
};
const callsTo = (url: string) => sent.filter((call) => call.url.split("?")[0] === url);
const failed = () => jsonResponse({ success: false, error: { code: "X", message: "없음" } }, 500);
const deferred = () => {
  let resolve: (value: unknown) => void = () => {};
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const mount = async (view: WorkView, saveList?: () => Promise<void>) => {
  const root = mountTree(<GuideTab view={view} saveList={saveList} />, { opaque: [SearchField, ProgressTrack, Road, Ring, StepWork, Rules, Lacks, Tell, TextField] });
  await root.settle();
  return root;
};
const show = async (root: Root, view: WorkView) => {
  root.update(<GuideTab view={view} />);
  await root.settle();
};
const text = (root: Root) => textOf(root.tree);
const button = (root: Root, label: string | RegExp) => buttonsWith(root.tree, label)[0];
const labelled = (root: Root, label: string) => find(root.tree, (node) => node.props["aria-label"] === label);
/** 고르는 줄과 달력 옆 목록 줄은 읽기 이름을 따로 달지 않은 단추다. */
const row = (root: Root, words: string) => byTag(root.tree, "button").find((b) => !b.props["aria-label"] && textOf(b).includes(words));
const cell = (root: Root, day: string) => find(root.tree, (node) => node.tag === "button" && String(node.props["aria-label"]).startsWith(day));

afterEach(() => {
  sent = [];
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("GuideTab 고객사", () => {
  it("customers-05 네 탭이 아니면 아무것도 그리지 않는다", async () => {
    serve();
    for (const tab of ["today", "rooms"] as const) expect((await mount(viewWith(tab))).tree.kids).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("customers-05 넓은 화면은 첫 고객의 내용을 열고 좁은 화면은 아무도 고르지 않는다", async () => {
    serve();
    expect(labelled(await mount(viewWith("company")), "가나다식품 정보")?.props["aria-label"]).toBe("가나다식품 정보");
    const narrow = await mount(viewWith("company", {}, { wide: false }));
    expect(labelled(narrow, "가나다식품 정보")).toBeUndefined();
    expect(text(narrow)).toContain("왼쪽에서 고객을 고르세요");
  });

  it("읽은 고객에게 진행 중인 단계가 없으면, 읽지 못했다고 하지 않는다", async () => {
    serve();
    const none = text(await mount(viewWith("company")));
    expect(none).toContain("지금 진행 중인 단계가 없습니다.");
    expect(none).not.toContain("지금 단계를 읽지 못했습니다.");
    const failed = dataWith({ duties: duties([], { steps: stepsWith(), failed: [{ customerKey: "c1", companyName: "가나다식품", part: "case" }] }) });
    expect(text(await mount(viewWith("company", {}, { data: failed })))).toContain("지금 단계를 읽지 못했습니다.");
  });

  it("customers-05 고객을 누르면 길잡이를 닫고 그 고객을 연다", async () => {
    serve();
    for (const [wide, how] of [[true, "replace"], [false, "push"]] as const) {
      const view = viewWith("company", {}, { wide });
      const root = await mount(view);
      await root.click(row(root, "라마바테크"));
      expect(view.go).toHaveBeenCalledWith({ company: "c2", bucket: null }, how);
    }
  });

  it("customers-05 customers-11 고객사 탭에서 Detail 과 TalkList 의 key 가 겹치지 않는다", async () => {
    serve();
    const root = mountTree(<GuideTab view={viewWith("company")} />, { opaque: [CustomersView] });
    await root.settle();
    const cv = find(root.tree, (node) => node.tag === "CustomersView");
    const talksEl = cv?.props.talks as { key?: string | null } | undefined;
    expect(talksEl?.key).toBe("talks:c1");
  });

  it("고객사 · 정책 목록 머리에서 엑셀을 내려받고, 받는 동안 다시 눌리지 않는다", async () => {
    serve();
    const label = /엑셀 내려받기|내려받는 중/;
    const buttons = (root: Root) => buttonsWith(root.tree, label).map((btn) => [textOf(btn), Boolean(btn.props.disabled)]);
    for (const tab of ["company", "policy"] as const) {
      let finish!: () => void;
      const saveList = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
      const root = await mount(viewWith(tab), saveList);
      expect(buttons(root)).toEqual([["엑셀 내려받기", false]]);
      await root.click(button(root, label));
      expect(buttons(root)).toEqual([["내려받는 중", true]]);
      await root.act(() => finish());
      expect(buttons(root)).toEqual([["엑셀 내려받기", false]]);
      expect(saveList).toHaveBeenCalledTimes(1);
      // 받을 수 없으면 단추가 없다.
      expect(buttons(await mount(viewWith(tab)))).toEqual([]);
    }
  });

  it("customers-05 다른 탭에서 고객을 들고 오면 좁은 화면에서도 내용부터 보인다", async () => {
    serve();
    const root = await mount(viewWith("company", { company: "c1" }, { wide: false }));
    const detail = find(root.tree, (node) => node.kids.some((kid) => typeof kid !== "string" && kid.tag === "button" && textOf(kid) === "고객 목록"));
    expect(detail === undefined).toBe(false);
    expect(String(detail?.props.className)).not.toContain("max-lg:hidden");
  });

  it("customers-05 담당을 바꿔 목록에서 빠진 고객은 오른쪽에도 남기지 않고 길잡이도 닫는다", async () => {
    serve();
    const manager = { name: "박관리", manager: true };
    const root = await mount(viewWith("company", { company: "c1", bucket: "p1" }, { viewer: manager }));
    expect(labelled(root, "청년 지원금 길잡이")?.tag).toBe("article");
    await show(root, viewWith("company", { company: "c1", bucket: "p1", owner: "이담당" }, { viewer: manager }));
    expect(labelled(root, "라마바테크 정보")?.props["aria-label"]).toBe("라마바테크 정보");
    expect(labelled(root, "청년 지원금 길잡이")).toBeUndefined();
    const narrow = await mount(viewWith("company", { company: "c1", owner: "이담당" }, { viewer: manager, wide: false }));
    expect(text(narrow)).toContain("왼쪽에서 고객을 고르세요");
  });

  it("customers-05 policies-03 좁은 화면에서 목록으로 돌아가면 고른 것을 주소에서도 지우고, 다시 들어오면 내용이 보인다", async () => {
    serve();
    for (const [tab, patch, label] of [["company", { company: "c1" }, "고객 목록"], ["policy", { bucket: "p1" }, "정책 목록"]] as const) {
      const hidden = (root: Root) => String(find(root.tree, (node) => node.kids.some((kid) => typeof kid !== "string" && kid.tag === "button" && textOf(kid) === label))?.props.className).includes("max-lg:hidden");
      const view = viewWith(tab, patch, { wide: false });
      const root = await mount(view);
      await root.click(button(root, label));
      expect(view.go).toHaveBeenCalledWith({ company: null, bucket: null }, "replace");
      await show(root, viewWith(tab, {}, { wide: false }));
      expect(hidden(root)).toBe(true);
      await show(root, view);
      expect(hidden(root)).toBe(false);

      // 넓은 화면은 늘 하나를 골라 두므로 주소를 건드리지 않고 목록만 보인다.
      const wide = viewWith(tab, patch);
      const both = await mount(wide);
      await both.click(button(both, label));
      expect(wide.go).not.toHaveBeenCalled();
      expect(hidden(both)).toBe(true);
    }
  });

  it("customers-22 고객과 나눈 이야기를 본문에 고객 번호만 실어 읽고 내용 아래에 보인다", async () => {
    serve({ "/g/talks": { talks: [{ id: "t1", day: TODAY, how: "phone", text: "서류를 보내기로 했습니다" }], promise: "금요일까지 보내기" } });
    const root = await mount(viewWith("company"));
    expect(callsTo("/g/talks")).toEqual([{ url: "/g/talks", method: "POST", body: { customerKey: "c1" } }]);
    for (const words of ["지금까지 나눈 이야기", "서류를 보내기로 했습니다", "금요일까지 보내기"]) expect(text(root)).toContain(words);
  });

  it("customers-22 읽는 중 · 못 읽음 · 주소 없음 · 이야기 없음의 글이 모두 다르다", async () => {
    const none = "아직 나눈 이야기가 없습니다";
    serve({ "/g/talks": deferred().promise });
    const loading = await mount(viewWith("company"));
    expect(text(loading)).toContain("나눈 이야기를 불러오는 중입니다");
    expect(text(loading)).not.toContain(none);

    serve({ "/g/talks": failed });
    const broken = await mount(viewWith("company"));
    expect(text(broken)).toContain("나눈 이야기를 읽지 못했습니다");
    expect(text(broken)).not.toContain(none);

    serve();
    sent = [];
    const missing = await mount(viewWith("company", {}, { endpoints: { ...ENDPOINTS, day: undefined } }));
    expect(text(missing)).toContain("나눈 이야기가 아직 자료에 없습니다");
    expect(text(missing)).not.toContain(none);
    expect(callsTo("/g/talks")).toEqual([]);

    expect(text(await mount(viewWith("company")))).toContain(none);
  });

  it("customers-22 고객을 빨리 바꾸면 앞 고객의 이야기가 뒤 고객에게 붙지 않는다", async () => {
    const first = deferred();
    const second = deferred();
    serve({ "/g/talks": (body: Body) => (body?.customerKey === "c1" ? first.promise : second.promise) });
    const talk = (words: string) => ({ talks: [{ id: words, day: TODAY, how: "talk", text: words }], promise: null });
    const root = await mount(viewWith("company", { company: "c1" }));
    await show(root, viewWith("company", { company: "c2" }));
    await root.act(() => first.resolve(talk("앞 고객 이야기")));
    expect(text(root)).not.toContain("앞 고객 이야기");
    await root.act(() => second.resolve(talk("뒤 고객 이야기")));
    expect(text(root)).toContain("뒤 고객 이야기");
    expect(text(root)).not.toContain("앞 고객 이야기");
  });

  it("customers-22 저장 뒤 다시 읽는 동안 앞 이야기가 남고 새 것이 오면 바꾼다", async () => {
    const again = deferred();
    let count = 0;
    const talk = (words: string) => ({ talks: [{ id: words, day: TODAY, how: "talk", text: words }], promise: null });
    serve({ "/g/talks": () => (count++ === 0 ? talk("처음 이야기") : again.promise) });
    const root = await mount(viewWith("company"));
    await show(root, viewWith("company", {}, { data: dataWith({ readAt: `${TODAY}T01:00:00.000Z` }) }));
    expect(callsTo("/g/talks")).toHaveLength(2);
    expect(text(root)).toContain("처음 이야기");
    await root.act(() => again.resolve(talk("둘째 이야기")));
    expect(text(root)).toContain("둘째 이야기");
  });

  it("customers-21 맞지 않는 정책은 읽는 중에는 상자를 그리지 않고, 읽으면 이름과 까닭을 보인다", async () => {
    const rows = deferred();
    serve({ "/api/nofits": rows.promise });
    const root = await mount(viewWith("company", {}, { data: dataWith({ noFits: { companies: { c1: 1 }, policies: {} } }) }));
    expect(callsTo("/api/nofits").map((call) => call.url)).toEqual(["/api/nofits?customer=c1&scope=mine"]);
    expect(labelled(root, "맞지 않는 정책")).toBeUndefined();
    await root.act(() => rows.resolve([{ customerKey: "c1", companyName: "가나다식품", owner: "김담당", bucketKey: "p9", title: "고용 장려금", why: "직원 수가 모자랍니다" }]));
    expect(labelled(root, "맞지 않는 정책")?.props["aria-label"]).toBe("맞지 않는 정책");
    expect(text(root)).toContain("고용 장려금");
    expect(text(root)).toContain("직원 수가 모자랍니다");
  });

  it("customers-17 「모두 보기」를 누르면 다 보이고, 다시 누르거나 다른 고객을 고르면 세 건으로 접힌다", async () => {
    serve();
    const keys = Array.from({ length: 11 }, (_, i) => `m${i}`);
    const data = dataWith({ policies: keys.map((key) => policy(key)), duties: duties([], { steps: ["c1", "c2"].flatMap((who) => keys.map((key) => at(who, key))) }) });
    const root = await mount(viewWith("company", { company: "c1" }, { data }));
    const count = () => buttonsWith(root.tree, "자세히 보기").length;
    expect(count()).toBe(3);
    await root.click(button(root, "모두 보기"));
    expect(count()).toBe(11);
    await root.click(button(root, "줄여 보기"));
    expect(count()).toBe(3);
    await root.click(button(root, "모두 보기"));
    await show(root, viewWith("company", { company: "c2" }, { data }));
    expect(labelled(root, "라마바테크 정보")?.props["aria-label"]).toBe("라마바테크 정보");
    expect(count()).toBe(3);
    expect(button(root, "모두 보기")?.props["aria-expanded"]).toBe(false);
  });

  it("customers-21 맞지 않는 정책이 0건이면 부르지 않고 상자도 없다", async () => {
    serve();
    const root = await mount(viewWith("company"));
    expect(callsTo("/api/nofits")).toEqual([]);
    expect(labelled(root, "맞지 않는 정책")).toBeUndefined();
  });

  it("customers-21 맞지 않는 정책을 못 읽었거나 주소가 없으면 못 읽었다고 적는다", async () => {
    const data = dataWith({ noFits: { companies: { c1: 1 }, policies: {} } });
    serve({ "/api/nofits": failed });
    expect(text(await mount(viewWith("company", {}, { data })))).toContain("맞지 않는 정책을 읽지 못했습니다.");
    sent = [];
    const root = await mount(viewWith("company", {}, { data, endpoints: { work: "/api/work", guide: GUIDE } }));
    expect(text(root)).toContain("맞지 않는 정책을 읽지 못했습니다.");
    expect(callsTo("/api/nofits")).toEqual([]);
  });

  it("customers-22 주소가 없으면 아무것도 부르지 않는다", async () => {
    serve();
    await mount(viewWith("company", {}, { endpoints: { work: "/api/work", guide: {} } }));
    await mount(viewWith("company", { bucket: "p1", company: "c1" }, { endpoints: { work: "/api/work", guide: {} } }));
    await mount(viewWith("policy", {}, { endpoints: { work: "/api/work", guide: {} } }));
    await mount(viewWith("owner", {}, { endpoints: { work: "/api/work", guide: {} } }));
    expect(sent).toEqual([]);
  });
});

describe("GuideTab 길잡이", () => {
  const open = (over: Partial<WorkView> = {}, bucket = "p1") => viewWith("company", { company: "c1", bucket }, over);

  it("customers-11 고객의 진행 중인 정책 길잡이를 열면 내용 자리에 길잡이가 보인다", async () => {
    serve();
    const root = await mount(open());
    expect(labelled(root, "청년 지원금 길잡이")?.props["aria-label"]).toBe("청년 지원금 길잡이");
    expect(labelled(root, "가나다식품 정보")).toBeUndefined();
    expect(callsTo("/g/path")).toEqual([{ url: "/g/path", method: "POST", body: { customerKey: "c1", bucketKey: "p1" } }]);
    expect(callsTo("/g/talks")).toEqual([]);
  });

  it("customers-11 진행 중인 정책 목록에 없는 길잡이는 열지 않고 고객 내용을 보인다", async () => {
    serve();
    for (const view of [open({}, "zz"), open({ data: dataWith({ duties: duties([], { steps: stepsWith({ ended: "done" }) }) }) })]) {
      expect(labelled(await mount(view), "가나다식품 정보")?.props["aria-label"]).toBe("가나다식품 정보");
    }
    expect(callsTo("/g/path")).toEqual([]);
  });

  it("path-20 「돌아가기」를 누르면 길잡이를 닫는다", async () => {
    serve();
    const view = open();
    const root = await mount(view);
    await root.click(button(root, "돌아가기"));
    expect(view.go).toHaveBeenCalledWith({ bucket: null }, "replace");
  });

  it("path-20 읽는 중 · 못 읽음 · 주소 없음에도 글이 다르고 「돌아가기」가 있다", async () => {
    serve({ "/g/path": deferred().promise });
    const loading = await mount(open());
    expect(text(loading)).toContain("불러오는 중입니다");
    expect(button(loading, "돌아가기")?.tag).toBe("button");

    let count = 0;
    serve({ "/g/path": () => (count++ === 0 ? failed() : PATH) });
    const view = open();
    const broken = await mount(view);
    expect(text(broken)).toContain("내용을 읽지 못했습니다");
    await broken.click(button(broken, "돌아가기"));
    expect(view.go).toHaveBeenCalledWith({ bucket: null }, "replace");
    await broken.click(button(broken, "다시 읽기"));
    expect(labelled(broken, "청년 지원금 길잡이")?.props["aria-label"]).toBe("청년 지원금 길잡이");

    sent = [];
    const missing = await mount(open({ endpoints: { ...ENDPOINTS, guide: { ...GUIDE, path: undefined } } }));
    expect(text(missing)).toContain("조건과 근거가 아직 자료에 없습니다");
    expect(button(missing, "돌아가기")?.tag).toBe("button");
    expect(callsTo("/g/path")).toEqual([]);
  });

  it("path-72 길잡이의 준비 수는 그 고객의 정책 줄과 같다", async () => {
    serve({ "/g/path": { ...PATH, answers: [], docs: [] } });
    expect(text(await mount(viewWith("company")))).toContain("준비된 것 1/3");
    const ring = find((await mount(open())).tree, (node) => node.tag === "Ring");
    expect(ring?.props).toMatchObject({ done: 1, total: 3 });
  });

  it("path-72 policies-08 아직 손대지 않은 정책도 길잡이가 열리고, 열면 읽은 조건 · 서류로 준비 수가 나온다", async () => {
    const rules = [{ id: "a1", q: "수출했나요?", plain: null, plainByAi: false, cite: null, state: "ask", value: null, valueFrom: null }, { id: "r2", q: "직원이 있나요?", plain: null, plainByAi: false, cite: null, state: "ok", value: null, valueFrom: null }];
    serve({ "/g/path": { ...PATH, rules, allRead: true } });
    const data = dataWith({ waiting: { c1: { ready: [0], materials: [] } }, duties: duties([], { steps: [] }) });
    expect(text(await mount(viewWith("company", {}, { data })))).toContain("조건과 서류는 「자세히 보기」에서 확인하세요.");
    const root = await mount(open({ data }));
    expect(find(root.tree, (node) => node.tag === "Ring")?.props).toMatchObject({ done: 1, total: 3 });
    await root.click(button(root, "모자란 2가지를 할 일로 만들기"));
    expect(callsTo("/g/job")).toEqual([{ url: "/g/job", method: "POST", body: { customerKey: "c1", bucketKey: "p1" } }]);
  });

  it("path-28 할 일 만들기 주소가 없으면 만드는 단추가 없다", async () => {
    serve();
    const endpoints = { ...ENDPOINTS, guide: { ...GUIDE, job: undefined } };
    const listed = await mount(viewWith("company", {}, { endpoints }));
    expect(button(listed, "자세히 보기")?.tag).toBe("button");
    expect(button(listed, /할 일로 만들기/)).toBeUndefined();
    expect(button(await mount(open({ endpoints })), /할 일로 만들기/)).toBeUndefined();
  });

  it("path-27 만들기 주소가 없어도 이미 만든 일의 「할 일 열기」는 남는다", async () => {
    serve();
    const over = { endpoints: { ...ENDPOINTS, guide: { ...GUIDE, job: undefined } }, data: dataWith({ duties: duties([], { steps: stepsWith({ dutyId: "d9" }) }) }) };
    for (const view of [viewWith("company", {}, over), open(over)]) {
      const root = await mount(view);
      await root.click(button(root, "할 일 열기"));
      expect(view.go).toHaveBeenCalledWith({ tab: "today", dutyId: "d9", company: null, bucket: null }, "push");
    }
  });

  it("path-31 할 일로 만들면 서버에 만들고 화면을 다시 읽은 뒤 「지금 하기」가 그 일을 연다", async () => {
    serve();
    const view = open();
    const root = await mount(view);
    await root.click(button(root, "모자란 2가지를 할 일로 만들기"));
    expect(callsTo("/g/job")).toEqual([{ url: "/g/job", method: "POST", body: { customerKey: "c1", bucketKey: "p1" } }]);
    expect(view.reload).toHaveBeenCalledTimes(1);
    const [title, options] = vi.mocked(toast.success).mock.calls[0];
    expect(title).toBe("모자란 2가지를 할 일로 만들었습니다.");
    expect(vi.mocked(view.reload).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(toast.success).mock.invocationCallOrder[0]);
    options?.actions?.[0].onClick?.();
    expect(view.go).toHaveBeenCalledWith({ tab: "today", dutyId: "d7", company: null, bucket: null }, "push");
  });

  it("path-48 정책 줄의 「자세히 보기」는 그 정책 길잡이를 연다", async () => {
    serve();
    const view = viewWith("company");
    const root = await mount(view);
    await root.click(button(root, "자세히 보기"));
    expect(view.go).toHaveBeenCalledWith({ tab: "company", company: "c1", bucket: "p1" }, "push");
  });
});

describe("GuideTab 정책", () => {
  it("policies-03 넓은 화면은 첫 정책을 읽어 돈 · 서류 · 조건 · 고객을 보인다", async () => {
    serve();
    const root = await mount(viewWith("policy"));
    expect(callsTo("/g/policy")).toEqual([{ url: "/g/policy", method: "POST", body: { bucketKey: "p1" } }]);
    for (const words of ["받을 수 있는 돈", "최대 720만 원", "필요한 서류 2개", "사업자등록증", "신청 조건 1가지", "수출했나요?", "가나다식품"]) expect(text(root)).toContain(words);
  });

  it("policies-02 좁은 화면은 고르기 전에는 읽지 않고, 들고 온 정책은 바로 읽는다", async () => {
    serve();
    expect(text(await mount(viewWith("policy", {}, { wide: false })))).toContain("왼쪽에서 정책을 고르세요");
    expect(callsTo("/g/policy")).toEqual([]);
    await mount(viewWith("policy", { bucket: "p2" }, { wide: false }));
    expect(callsTo("/g/policy").map((call) => call.body)).toEqual([{ bucketKey: "p2" }]);
  });

  it("policies-02 정책을 누르면 그 정책을 연다", async () => {
    serve();
    const view = viewWith("policy");
    const root = await mount(view);
    await root.click(row(root, "수출 바우처"));
    expect(view.go).toHaveBeenCalledWith({ bucket: "p2", company: null }, "replace");
  });

  it("policies-13 고객 「자세히 보기」는 고객사 탭에서 그 길잡이를 연다", async () => {
    serve();
    const view = viewWith("policy");
    const root = await mount(view);
    await root.click(labelled(root, "가나다식품 자세히 보기"));
    expect(view.go).toHaveBeenCalledWith({ tab: "company", company: "c1", bucket: "p1" }, "push");
  });

  it("policies-07 「모두 보기」를 누르면 맞는 고객이 다 보이고, 다른 정책을 고르면 다시 열 곳으로 접힌다", async () => {
    serve();
    const keys = Array.from({ length: 11 }, (_, i) => `k${i}`);
    const data = dataWith({ companies: keys.map((key) => company(key, `상사${key}`, "김담당")), duties: duties([], { steps: ["p1", "p2"].flatMap((which) => keys.map((key) => at(key, which))) }) });
    const root = await mount(viewWith("policy", { bucket: "p1" }, { data }));
    const count = () => byTag(root.tree, "button").filter((b) => String(b.props["aria-label"]).endsWith(" 자세히 보기")).length;
    expect(count()).toBe(10);
    await root.click(button(root, "모두 보기"));
    expect(count()).toBe(11);
    await show(root, viewWith("policy", { bucket: "p2" }, { data }));
    expect(count()).toBe(10);
  });

  it("policies-04 읽는 중 · 못 읽음 · 주소 없음을 가른다", async () => {
    const absent = "필요한 서류가 아직 자료에 없습니다";
    serve({ "/g/policy": deferred().promise });
    const loading = await mount(viewWith("policy"));
    expect(text(loading)).toContain("불러오는 중입니다");
    expect(text(loading)).not.toContain(absent);

    serve({ "/g/policy": failed });
    const broken = await mount(viewWith("policy"));
    expect(text(broken)).toContain("내용을 읽지 못했습니다");
    expect(text(broken)).not.toContain(absent);
    expect(button(broken, "다시 읽기")?.tag).toBe("button");

    sent = [];
    const missing = await mount(viewWith("policy", {}, { endpoints: { ...ENDPOINTS, guide: { ...GUIDE, policy: undefined } } }));
    expect(text(missing)).toContain(absent);
    expect(text(missing)).toContain("신청 조건이 아직 자료에 없습니다");
    expect(labelled(missing, "가나다식품 자세히 보기")?.props["aria-label"]).toBe("가나다식품 자세히 보기");
    expect(callsTo("/g/policy")).toEqual([]);
  });

  it("policies-13 고객 목록을 못 읽었으면 「없음」이 아니라 못 읽었다고 적는다", async () => {
    serve();
    const root = await mount(viewWith("policy", {}, { data: dataWith({ duties: duties() }) }));
    expect(text(root)).toContain("이 정책에 맞는 고객을 읽지 못했습니다.");
    expect(text(root)).not.toContain("이 정책에 맞는 고객이 아직 없습니다");
  });
});

describe("GuideTab 달력", () => {
  const data = () => dataWith({ duties: duties([duty("d-today"), duty("d-later", { customerKey: "c2", companyName: "라마바테크", dueOn: "2026-12-28" })], { steps: stepsWith() }) });

  it("calendar-15 오늘 일은 오늘 할 일 탭에서 연다", async () => {
    const view = viewWith("calendar", {}, { data: data() });
    const root = await mount(view);
    await root.click(row(root, "가나다식품"));
    expect(view.go).toHaveBeenCalledWith({ tab: "today", dutyId: "d-today", company: null, bucket: null }, "push");
  });

  it("calendar-16 앞날의 고객 일은 고객사 탭, 정책 마감은 정책 탭에서 연다", async () => {
    const view = viewWith("calendar", {}, { data: data() });
    const root = await mount(view);
    await root.click(cell(root, "12월 28일"));
    await root.click(row(root, "라마바테크"));
    expect(view.go).toHaveBeenLastCalledWith({ tab: "company", company: "c2", bucket: null }, "push");
    await root.click(cell(root, "12월 30일"));
    await root.click(row(root, "청년 지원금"));
    expect(view.go).toHaveBeenLastCalledWith({ tab: "policy", bucket: "p1", company: null }, "push");
  });

  it("calendar-16 할 사람은 고른 담당인데 고객 담당은 다른 줄을 열면 담당 고르기를 풀어 그 고객이 보인다", async () => {
    const lent = dataWith({ duties: duties([duty("d-lent", { ownerName: "이담당", dueOn: "2026-12-28" })], { steps: stepsWith() }) });
    const view = viewWith("calendar", { owner: "이담당" }, { data: lent, viewer: { name: "박관리", manager: true } });
    const root = await mount(view);
    await root.click(cell(root, "12월 28일"));
    await root.click(row(root, "가나다식품"));
    expect(view.go).toHaveBeenLastCalledWith({ tab: "company", company: "c1", bucket: null, owner: "" }, "push");
  });

  it("calendar-01 할 일을 못 읽었으면 그렇게 적고 다시 읽는다", async () => {
    const view = viewWith("calendar", {}, { data: dataWith({ duties: null }) });
    const root = await mount(view);
    expect(text(root)).toContain("할 일을 읽지 못했습니다");
    expect(text(root)).not.toContain("정해진 일이 없습니다");
    await root.click(button(root, "다시 읽기"));
    expect(view.reload).toHaveBeenCalledTimes(1);
  });
});

describe("GuideTab 성과", () => {
  const MONTH = { month: "2026-12", sent: 3, won: 1, grant: 12_000_000, fee: 1_000_000 };

  it("score-01 볼 수 있는 모두를 읽고, 관리자가 고른 담당이 있으면 그 담당 것만 읽는다", async () => {
    serve();
    const manager = { name: "박관리", manager: true };
    await mount(viewWith("owner"));
    await mount(viewWith("owner", { owner: "이담당" }, { viewer: manager }));
    await mount(viewWith("owner", { owner: "이담당" }));
    expect(callsTo("/g/score").map((call) => call.body)).toEqual([{ owner: null }, { owner: "이담당" }, { owner: null }]);
  });

  it("고른 소속을 함께 보내고 바뀌면 다시 읽는다 — 담당을 고른 동안과 「전체」에는 보내지 않는다", async () => {
    serve();
    const manager = { name: "박관리", manager: true };
    const view = viewWith("owner", { side: "wedly" }, { viewer: manager });
    const root = await mount(view);
    const next = (patch: Partial<WorkState>) => show(root, { ...view, state: { ...view.state, ...patch } });
    await next({ side: "external" });
    await next({ side: "all" });
    await next({ side: "external", owner: "이담당" });
    expect(callsTo("/g/score").map((call) => call.body)).toEqual([
      { owner: null, side: "wedly" },
      { owner: null, side: "external" },
      { owner: null },
      { owner: "이담당" },
    ]);
  });

  it("목록에 없는 다른 소속 고객을 열면 담당을 풀고 그 고객의 소속으로 옮긴다", () => {
    const view = viewWith("owner", { side: "wedly" });
    guideActions(view).openPath("c2", "p2");
    expect(view.go).toHaveBeenLastCalledWith({ tab: "company", company: "c2", bucket: "p2", owner: "", side: "external" }, "push");
    const same = viewWith("owner", { side: "external" });
    guideActions(same).openPath("c2", "p2");
    expect(same.go).toHaveBeenLastCalledWith({ tab: "company", company: "c2", bucket: "p2" }, "push");
  });

  it("score-08 성과와 마감 임박을 보이고 「오늘 할 일로 가기」가 오늘 탭으로 간다", async () => {
    serve({ "/g/score": [MONTH] });
    const view = viewWith("owner");
    const root = await mount(view);
    for (const words of ["이번 달 성과", "3건", "가나다식품", "청년 지원금"]) expect(text(root)).toContain(words);
    await root.click(button(root, "오늘 할 일로 가기"));
    expect(view.go).toHaveBeenCalledWith({ tab: "today", dutyId: null, company: null, bucket: null }, "push");
  });

  it("score-02 성과를 읽는 중 · 못 읽음 · 주소 없음에는 「기록 없음」이라고 하지 않고 마감 임박은 보인다", async () => {
    const check = (root: Root, words: string) => {
      expect(text(root)).toContain(words);
      expect(text(root)).not.toContain("기록 없음");
      expect(text(root)).toContain("2주 안에 마감하는 신청");
      expect(text(root)).toContain("가나다식품");
    };
    serve({ "/g/score": deferred().promise });
    check(await mount(viewWith("owner")), "성과를 불러오는 중입니다");
    serve({ "/g/score": failed });
    const broken = await mount(viewWith("owner"));
    check(broken, "성과를 읽지 못했습니다");
    expect(button(broken, "다시 읽기")?.tag).toBe("button");
    sent = [];
    check(await mount(viewWith("owner", {}, { endpoints: { ...ENDPOINTS, guide: { ...GUIDE, score: undefined } } })), "성과가 아직 자료에 없습니다");
    expect(callsTo("/g/score")).toEqual([]);
  });

  it("score-07 마감 임박을 못 읽었으면 「없음」이 아니라 못 읽었다고 적고 성과는 보인다", async () => {
    serve({ "/g/score": [MONTH] });
    const root = await mount(viewWith("owner", {}, { data: dataWith({ duties: duties() }) }));
    expect(text(root)).toContain("2주 안에 마감하는 신청을 읽지 못했습니다");
    expect(text(root)).not.toContain("2주 안에 마감하는 신청이 없습니다");
    expect(text(root)).toContain("3건");
  });
});

const DAYS = { today: TODAY, askBy: "2026-12-30", tomorrow: "2026-12-29", againOn: "2027-01-04", careOn: "2027-01-11" };
const DAY_ENDPOINTS = { ...ENDPOINTS, guide: { ...GUIDE, days: "/g/days" } };
const opened = (data: WorkData, over: Partial<WorkView> = {}) => viewWith("company", { company: "c1", bucket: "p1" }, { data, ...over });
const stepData = (first: Partial<PolicyAt>, over: Partial<WorkData> = {}) => dataWith({ duties: duties([], { steps: stepsWith(first) }), ...over });
const pick = (root: Root, n: number) => root.act(() => (byTag(root.tree, "Road")[0].props.onPick as (n: number) => void)(n));
const fields = (root: Root) => byTag(root.tree, "TextField");
const fieldLabel = (root: Root) => (fields(root)[0].props.children as ReactElement<{ children: string }>[])[0].props.children;
const type = (root: Root, value: string) => root.act(() => (fields(root)[0].props.onChange as (value: string) => void)(value));
const said = (root: Root) => byTag(root.tree, "Tell")[0]?.props.words as DutyWords | undefined;

describe("GuideTab 막힌 정책", () => {
  it("policies-13 막힌 고객을 눌러도 길잡이가 열린다", async () => {
    serve();
    for (const ended of ["not_fit", "closed"] as const) {
      const root = await mount(opened(stepData({ ended })));
      expect(labelled(root, "청년 지원금 길잡이")?.props["aria-label"]).toBe("청년 지원금 길잡이");
    }
  });

  it("customers-18 customers-19 답으로 막힌 정책은 정책 줄에 빨간 까닭으로 나오고 「맞지 않는 정책」에는 다시 안 나온다", async () => {
    const noFit = (bucketKey: string, title: string) => ({ customerKey: "c1", companyName: "가나다식품", owner: "김담당", bucketKey, title, why: null });
    serve({ "/api/nofits": [noFit("p1", "청년 지원금"), noFit("p9", "고용 장려금")] });
    const root = await mount(viewWith("company", {}, { data: stepData({ ended: "not_fit", notFit: "받았다고 함" }, { noFits: { companies: { c1: 2 }, policies: {} } }) }));
    const reason = find(root.tree, (node) => node.tag === "p" && textOf(node) === "「받았다고 함」이라서 조건이 맞지 않습니다. 다음 정책을 준비하세요.");
    expect(String(reason?.props.className)).toContain("text-status-rose-text");
    const list = textOf(labelled(root, "맞지 않는 정책")!);
    expect(list).toContain("고용 장려금");
    expect(list).not.toContain("청년 지원금");
  });
});

describe("GuideTab 단계의 말", () => {
  it("path-35 2단계의 부탁 말과 카톡 글은 길잡이로 읽은 말이고, 읽은 것에 없는 서류는 넣지 않는다", async () => {
    serve({ "/g/path": { ...PATH, answers: [{ ...answer, ask: "읽은 묻는 말이에요?" }], docs: [{ ...doc, tell: "홈택스에서 받아요" }] } });
    const companies = [company("c1", "가나다식품", "김담당", { phone: "010-1234-5678" }), company("c2", "라마바테크", "이담당")];
    const root = await mount(opened(dataWith({ companies, duties: duties([], { steps: stepsWith({ docs: [doc, { ...doc, key: "d2", name: "재무제표" }] }), days: DAYS }) })));
    // 모자란 것이 있으면 1단계부터 열린다. 부탁 말은 2단계에 있다.
    await pick(root, 2);
    const tell = byTag(root.tree, "Tell")[0];
    expect(tell.props).toMatchObject({ name: "가나다식품", phone: "010-1234-5678" });
    expect([tell.props.onSent, tell.props.miss]).toEqual([undefined, undefined]);
    expect(said(root)?.needs.map((need) => need.name)).toEqual(["수출 금액", "납세증명서"]);
    expect(said(root)?.talk.after).toContain("읽은 묻는 말이에요?");
    expect(said(root)?.talk.after).toContain("홈택스에서 받아요");
    expect(JSON.stringify(said(root))).not.toContain("재무제표");
  });

  it("path-37 5단계에서는 5단계 말, 앞 단계를 고르면 그 단계 말이고 신청서 단계에는 없다", async () => {
    serve();
    const root = await mount(opened(dataWith({ duties: duties([], { steps: stepsWith({ step: "wait", resultOn: "2027-01-20" }), days: DAYS }) })));
    expect(said(root)?.say).toEqual(["대표님, 안녕하세요. 청년 지원금 신청을 마쳤습니다.", "결과는 1월 20일에 나옵니다. 그때까지 부탁드릴 것을 말씀드리겠습니다."]);
    expect(said(root)?.needs.map((need) => need.name)).toEqual(["기관 전화 받기", "서류 요청 알리기"]);
    await pick(root, 4);
    expect(said(root)?.say[0]).toBe("대표님, 안녕하세요. 지금 청년 지원금 신청서를 냅니다.");
    await pick(root, 2);
    expect(said(root)?.say.slice(0, 2)).toEqual(["대표님, 안녕하세요. 청년 지원금 신청에 필요한 것을 부탁드리려고 전화드렸습니다.", "신청은 12월 30일에 끝납니다."]);
    for (const n of [3, 1]) {
      await pick(root, n);
      expect(byTag(root.tree, "Tell")).toHaveLength(0);
    }
  });

  it("path-35 받는 곳을 모르는 서류는 고객에게 이름만 부탁한다", async () => {
    const unknown = { ...doc, source: null, how: [], look: [] };
    serve({ "/g/path": { ...PATH, docs: [unknown] } });
    const root = await mount(opened(dataWith({ duties: duties([], { steps: stepsWith({ docs: [unknown] }), days: DAYS }) })));
    await pick(root, 2);
    expect(said(root)?.talk.after).toContain("납세증명서");
    expect(JSON.stringify(said(root))).not.toMatch(/받는 곳|확인 필요/);
  });

  it("path-35 말에 넣을 날짜(days)가 없으면 말을 그리지 않는다", async () => {
    serve();
    const root = await mount(opened(stepData({})));
    await pick(root, 2);
    expect(byTag(root.tree, "Lacks")).toHaveLength(1);
    expect(byTag(root.tree, "Tell")).toHaveLength(0);
  });
});

describe("GuideTab 담당자가 적는 날", () => {
  it("path-37 주소가 없거나, 단계 전이거나, 융자가 아니거나, 막힌 정책이면 적는 칸이 없다", async () => {
    serve();
    const shown = async (first: Partial<PolicyAt>, n: number, endpoints: WorkView["endpoints"] = DAY_ENDPOINTS) => {
      const root = await mount(opened(stepData(first), { endpoints }));
      await pick(root, n);
      return fields(root).length ? fieldLabel(root) : null;
    };
    expect([await shown({ step: "wait" }, 5), await shown({ step: "promise", pays: "loan" }, 6), await shown({ step: "cash" }, 7)]).toEqual(["심사 결과가 나오는 날", "약정하러 갈 마지막 날", "돈이 들어오기로 한 날"]);
    expect([await shown({ step: "wait" }, 5, ENDPOINTS), await shown({ step: "send" }, 5), await shown({ step: "promise" }, 6), await shown({ step: "wait", ended: "not_fit" }, 5)]).toEqual([null, null, null, null]);
  });

  it("path-37 날을 적어 두면 고객 · 정책 · 칸 · 날을 보내고 화면을 다시 읽는다", async () => {
    for (const [step, field] of [["wait", "result"], ["promise", "promise"], ["cash", "cash"]] as const) {
      const saving = deferred();
      sent = [];
      vi.clearAllMocks();
      serve({ "/g/days": saving.promise });
      const view = opened(stepData({ step, pays: "loan" }), { endpoints: DAY_ENDPOINTS });
      const root = await mount(view);
      expect(button(root, "적어 두기")?.props.disabled).toBe(true);
      await type(root, "2027-01-20");
      await root.click(button(root, "적어 두기"));
      expect(button(root, "저장하는 중")?.props.disabled).toBe(true);
      expect(view.reload).not.toHaveBeenCalled();
      await root.act(() => saving.resolve({}));
      expect(callsTo("/g/days")).toEqual([{ url: "/g/days", method: "POST", body: { customerKey: "c1", bucketKey: "p1", field, value: "2027-01-20" } }]);
      expect(view.reload).toHaveBeenCalledTimes(1);
      expect(vi.mocked(toast.success).mock.calls).toEqual([["날짜를 적었습니다."]]);
    }
  });

  it("path-37 다시 읽은 새 날이 들어오면 읽는 모양이 되고, 「고치기」로 열어 「그만두기」로 닫는다", async () => {
    let saved: string | null = null;
    serve({
      "/g/path": () => ({ ...PATH, facts: { ...PATH.facts, resultDay: saved } }),
      "/g/days": (body: Body) => {
        saved = String(body?.value);
        return {};
      },
    });
    const over = { endpoints: DAY_ENDPOINTS };
    const root = await mount(opened(stepData({ step: "wait" }), over));
    await type(root, "2027-01-20");
    await root.click(button(root, "적어 두기"));
    await show(root, opened(stepData({ step: "wait" }, { readAt: `${TODAY}T01:00:00.000Z` }), over));
    expect(fields(root)).toHaveLength(0);
    expect(text(root)).toContain("심사 결과가 나오는 날 1월 20일(수)");
    await root.click(button(root, "고치기"));
    expect(fields(root)[0].props.value).toBe("2027-01-20");
    await root.click(button(root, "그만두기"));
    expect(fields(root)).toHaveLength(0);
    // 같은 날을 다시 적어도 읽는 모양으로 돌아간다.
    await root.click(button(root, "고치기"));
    await root.click(button(root, "적어 두기"));
    expect(fields(root)).toHaveLength(0);
  });

  it("path-37 화면을 다시 읽지 못해도 적은 날이 그림과 부탁 말에 바로 보이고, 새로 읽은 값이 오면 그 값이다", async () => {
    let read: GuidePathRead = PATH;
    serve({ "/g/days": {}, "/g/path": () => read });
    const view = (over: Partial<WorkData> = {}) => opened(dataWith({ duties: duties([], { steps: stepsWith({ step: "wait" }), days: DAYS }), ...over }), { endpoints: DAY_ENDPOINTS });
    const root = await mount(view());
    await type(root, "2027-01-20");
    await root.click(button(root, "적어 두기"));
    expect(callsTo("/g/path")).toHaveLength(1);
    expect(fields(root)).toHaveLength(0);
    expect(text(root)).toContain("심사 결과가 나오는 날 1월 20일(수)");
    expect(JSON.stringify(byTag(root.tree, "StepWork")[0].props.step)).toContain("1월 20일(수)");
    expect(said(root)?.say[1]).toContain("결과는 1월 20일에 나옵니다.");

    read = { ...PATH, facts: { ...PATH.facts, resultDay: "2027-01-25" } };
    await show(root, view({ readAt: `${TODAY}T01:00:00.000Z` }));
    expect(text(root)).toContain("심사 결과가 나오는 날 1월 25일(월)");
    expect(said(root)?.say[1]).toContain("결과는 1월 25일에 나옵니다.");
  });

  it("path-37 다시 그리기 전에 두 번 눌러도 한 번만 보내고, 저장하는 동안 칸을 잠근다", async () => {
    const saving = deferred();
    serve({ "/g/days": saving.promise });
    const root = await mount(opened(stepData({ step: "wait" }), { endpoints: DAY_ENDPOINTS }));
    await type(root, "2027-01-20");
    const press = button(root, "적어 두기")!.props.onClick as () => void;
    await root.act(() => {
      press();
      press();
    });
    expect(callsTo("/g/days")).toHaveLength(1);
    expect(fields(root)[0].props.isDisabled).toBe(true);
    await root.act(() => saving.resolve({}));
    expect(callsTo("/g/days")).toHaveLength(1);
    expect(fields(root)).toHaveLength(0);
  });

  it("path-37 저장하는 동안 다른 고객이나 단계로 옮기거나 화면을 닫아도, 적은 날이 딴 자리에 나오지 않는다", async () => {
    const steps = [at("c1", "p1", { name: "청년 지원금", step: "wait" }), at("c2", "p1", { name: "청년 지원금", step: "wait" })];
    const data = dataWith({ duties: duties([], { steps }) });
    const view = (company: string) => viewWith("company", { company, bucket: "p1" }, { data, endpoints: DAY_ENDPOINTS });
    const start = async () => {
      const saving = deferred();
      sent = [];
      vi.clearAllMocks();
      serve({ "/g/days": saving.promise });
      const root = await mount(view("c1"));
      await type(root, "2027-01-20");
      await root.click(button(root, "적어 두기"));
      return { root, finish: () => root.act(() => saving.resolve({})) };
    };

    const moved = await start();
    await show(moved.root, view("c2"));
    await moved.finish();
    expect(callsTo("/g/days").map((call) => call.body?.customerKey)).toEqual(["c1"]);
    expect(fields(moved.root)[0].props).toMatchObject({ value: "", isDisabled: false });
    expect(text(moved.root)).not.toContain("1월 20일");

    const turned = await start();
    await pick(turned.root, 2);
    await turned.finish();
    expect(fields(turned.root)).toHaveLength(0);
    await pick(turned.root, 5);
    expect(text(turned.root)).toContain("심사 결과가 나오는 날 1월 20일(수)");

    const closed = await start();
    closed.root.unmount();
    await closed.finish();
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled();
    expect(callsTo("/g/days")).toHaveLength(1);
  });

  it("path-37 저장에 실패하면 알리고 적던 값이 남는다", async () => {
    serve({ "/g/days": failed });
    const view = opened(stepData({ step: "wait" }), { endpoints: DAY_ENDPOINTS });
    const root = await mount(view);
    await type(root, "2027-01-20");
    await root.click(button(root, "적어 두기"));
    expect(vi.mocked(toast.error).mock.calls).toEqual([["날짜를 적지 못했습니다. 다시 눌러 주세요."]]);
    expect(fields(root)[0].props.value).toBe("2027-01-20");
    expect(button(root, "적어 두기")?.props.disabled).toBe(false);
    expect(view.reload).not.toHaveBeenCalled();
  });
});

const pane = async (view: WorkView, onClose = vi.fn(), bucketKey = "p1", start?: StepNo) => {
  const root = mountTree(<GuidePane view={view} customerKey="c1" bucketKey={bucketKey} start={start} onClose={onClose} />, { opaque: [Road, Ring, StepWork, Rules, Lacks, Tell, TextField] });
  await root.settle();
  return root;
};

describe("GuidePane", () => {
  it("path-19 path-20 card-19 「오늘 할 일」에서도 그 정책 길잡이를 고른 단계로 열고, 「돌아가기」는 연 곳이 닫는다", async () => {
    serve();
    const view = viewWith("today");
    const onClose = vi.fn();
    const root = await pane(view, onClose, "p1", 4);
    expect(labelled(root, "청년 지원금 길잡이")?.props["aria-label"]).toBe("청년 지원금 길잡이");
    expect(byTag(root.tree, "Road")[0].props.at).toBe(4);
    await root.click(button(root, "돌아가기"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(view.go).not.toHaveBeenCalled();
  });

  it("path-20 불러오는 중에도 「돌아가기」는 연 곳이 닫는다", async () => {
    serve({ "/g/path": deferred().promise });
    const onClose = vi.fn();
    const root = await pane(viewWith("today"), onClose);
    expect(text(root)).toContain("불러오는 중입니다");
    await root.click(button(root, "돌아가기"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("path-19 열 수 없는 정책이면 아무것도 그리지 않고 읽지도 않는다", async () => {
    serve();
    const root = await pane(viewWith("today"), vi.fn(), "p9");
    expect(root.tree.kids).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("path-20 고객사 탭에서 「돌아가기」를 누르면 그 고객 상세로 돌아간다", async () => {
    serve();
    const view = viewWith("company", { company: "c1", bucket: "p1" });
    const root = await mount(view);
    await root.click(button(root, "돌아가기"));
    expect(view.go).toHaveBeenCalledWith({ bucket: null }, "replace");
  });

  it("path-27 card-19 연 곳이 단추가 하는 일을 넘기면 「할 일 열기」는 그것을 부른다", async () => {
    serve();
    const view = viewWith("today", {}, { data: dataWith({ duties: duties([], { steps: stepsWith({ dutyId: "d9" }) }) }) });
    const openJob = vi.fn();
    const root = mountTree(<GuidePane view={view} customerKey="c1" bucketKey="p1" onClose={vi.fn()} actions={{ ...guideActions(view), openJob }} />, { opaque: [Road, Ring, StepWork, Rules, Lacks, Tell, TextField] });
    await root.settle();
    await root.click(button(root, "할 일 열기"));
    expect(openJob).toHaveBeenCalledWith("d9");
    expect(view.go).not.toHaveBeenCalled();
  });

  it("path-20 길잡이의 할 일 · 정책 열기는 같은 묶음을 쓴다", () => {
    const view = viewWith("today");
    guideActions(view).openJob("d1");
    expect(view.go).toHaveBeenCalledWith({ tab: "today", dutyId: "d1", company: null, bucket: null }, "push");
  });

  it("path-48 고른 담당의 고객이 아니면 담당 고르기를 풀고 그 정책을 연다", () => {
    const view = viewWith("today", { owner: "이담당" }, { viewer: { name: "박관리", manager: true } });
    guideActions(view).openPath("c1", "p1");
    guideActions(view).openPath("c2", "p2");
    expect(vi.mocked(view.go).mock.calls).toEqual([
      [{ tab: "company", company: "c1", bucket: "p1", owner: "" }, "push"],
      [{ tab: "company", company: "c2", bucket: "p2" }, "push"],
    ]);
  });
});
