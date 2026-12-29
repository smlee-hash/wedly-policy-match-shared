// 「오늘 할 일」 새 카드의 따로 읽기 · 즉시 저장 · 피드백 · 질문 · 의견 넣기 · 비동기 경합 방어.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commonAskKey, type DutyBrief, type PolicyBrief } from "../../../serve/policy-duty/today-types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "../work.fixture";
import { stubDesk, unstubDesk } from "./desk.fixture";
import { FEEDBACK_CHANGED } from "./day-read";
import { TodayScreen } from "./TodayScreen";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: toastMock, Toaster: () => null }));
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("../kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("../kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("../kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("../kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);
vi.mock("@wedly/ui-shared/design/input", async () => (await import("../kit/design.stub")).input);

const POLICY: PolicyBrief = {
  bucketKey: "p1",
  name: "정책 p1",
  pays: "grant",
  amount: "최대 2,000만 원",
  closeOn: "2026-12-30",
  closeNote: null,
  answers: [],
  docs: [],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
};

const BRIEF: DutyBrief = {
  today: TODAY,
  askBy: "2026-12-28",
  tomorrow: "2026-12-25",
  againOn: "2026-12-29",
  careOn: "2027-01-23",
  policy: POLICY,
  others: [],
  interview: {
    filled: 10,
    total: 12,
    asks: [
      { key: "emp", name: "직원 수", ask: "직원이 몇 명인가요?", why: "지원 요건" },
      { key: "tax", name: "세금", ask: "밀린 세금이 있나요?", why: "제외 조건" },
    ],
    greet: false,
  },
  feedback: {
    ai: { state: "none", readyOn: null },
    coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
    points: [
      { id: "p-ai", from: "ai", title: "매출 확인 필요", why: "기준 초과 여부", todo: "매출 확인", bucketKey: null },
      { id: "p-both", from: "both", title: "고용보험 가입 확인", why: "", todo: "고용보험 확인", bucketKey: null },
    ],
  },
  promise: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  stubDesk();
  toastMock.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  toastMock.info.mockClear();
});
afterEach(unstubDesk);

const mountLine = async (line: DutyLine, over: Partial<WorkView> = {}) => {
  const root = mountTree(
    <TodayScreen
      view={viewOf({
        data: work({ companies: [company("c1", "가나다식품", "김담당")], policies: [policy("p1")], duties: duties([line]) }),
        ...over,
      })}
    />,
    { opaque: [Bench, GuidePane] },
  );
  await root.settle();
  return root;
};

describe("카드별 따로 읽기 · 즉시 저장", () => {
  it("어느 고객인지 모르는 약속은 나눈 이야기를 부르지 않는다", async () => {
    const asked = vi.fn(async (url: string) => jsonResponse({ success: true, data: url === "/api/talks" ? { talks: [], promise: null } : {} }));
    vi.stubGlobal("fetch", asked);
    const day = { talks: "/api/talks" };
    const line = (customerKey: string) => duty(`d-${customerKey}`, { kind: "promise", card: "talk", section: "today", customerKey, companyName: customerKey ? "가나다식품" : "", brief: { ...BRIEF, promise: "오늘 다시 통화" } });

    const root = await mountLine(line(""), { endpoints: { work: "/api/work", duty: "/api/duty", day } });
    expect(asked.mock.calls.filter(([url]) => url === "/api/talks")).toEqual([]);
    expect(textOf(root.tree)).toContain("어느 고객인지 정하면 나눈 이야기가 여기에 나옵니다.");

    await mountLine(line("c1"), { endpoints: { work: "/api/work", duty: "/api/duty", day } });
    expect(asked.mock.calls.filter(([url]) => url === "/api/talks")).toHaveLength(1);
  });

  it("인터뷰에서 답을 표시하면 interview-mark 로 바로 저장하고 막대에 반영한다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: { heard: ["emp"] } }));
    vi.stubGlobal("fetch", fetchMock);
    const root = await mountLine(
      duty("d-int", { kind: "interview", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF }),
      { endpoints: { work: "/api/work", duty: "/api/duty", day: { interviewMark: "/api/interview-mark" } } },
    );

    const boxes = findAll(root.tree, (node) => node.props.role === "checkbox");
    await root.click(boxes[0]);
    await root.settle();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/interview-mark",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ customerKey: "c1", key: "emp", heard: true }) }),
    );
  });

  describe("공통 서류를 받았다는 표시", () => {
    const paper = { key: "taxNat", name: "국세 완납증명서", got: false, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null };
    const papersLine = duty("d-basics", {
      kind: "basics",
      card: "docs",
      section: "today",
      reason: "common_docs",
      customerKey: "c1",
      companyName: "가나다식품",
      asks: [{ factKey: commonAskKey("taxNat"), label: "", doc: "국세 완납증명서", ask: "", policyCount: 1, got: false }],
      brief: { ...BRIEF, policy: null, papers: [paper] },
    });
    const marked = async (answer: () => Response, day = { commonMark: "/api/common-mark" } as Record<string, string>) => {
      const asked = vi.fn(async (url: string) => (url === "/api/common-mark" ? answer() : jsonResponse({ success: true, data: {} })));
      vi.stubGlobal("fetch", asked);
      const root = await mountLine(papersLine, { endpoints: { work: "/api/work", duty: "/api/duty", day } });
      await root.click(buttonsWith(root.tree, "받았어요")[0]);
      await root.settle();
      return { root, posts: asked.mock.calls.filter(([url]) => url === "/api/common-mark") };
    };

    const pressed = (root: Awaited<ReturnType<typeof mountLine>>) => buttonsWith(root.tree, "받았어요")[0].props["aria-pressed"];

    it("누르면 고객의 표시로 바로 저장한다", async () => {
      const { root, posts } = await marked(() => jsonResponse({ success: true, data: { got: ["taxNat"] } }));
      expect(posts).toEqual([["/api/common-mark", expect.objectContaining({ method: "POST", body: JSON.stringify({ customerKey: "c1", docKey: "taxNat", got: true }) })]]);
      expect(toastMock.error).not.toHaveBeenCalled();
      expect(pressed(root)).toBe(true);
    });

    it("저장하지 못하면 표시를 되돌리고 알린다", async () => {
      const { root } = await marked(() => jsonResponse({ success: false, error: { code: "FAILED", message: "잠시 뒤 다시 해 주세요." } }, 500));
      expect(toastMock.error).toHaveBeenCalledWith("표시를 저장하지 못했습니다.", { description: "잠시 뒤 다시 해 주세요." });
      expect(pressed(root)).toBe(false);
    });

    describe("잇달아 누르면", () => {
      const failed = () => jsonResponse({ success: false, error: { code: "FAILED", message: "잠시 뒤 다시 해 주세요." } }, 500);
      const saved = (got: string[]) => jsonResponse({ success: true, data: { got } });
      /** `times` 번 잇달아 누른다. 저장은 `answers` 를 차례로 풀어 준다. */
      const pressTimes = async (times: number) => {
        const answers = Array.from({ length: times }, () => deferred<Response>());
        const sent: boolean[] = [];
        const day = { commonMark: "/api/common-mark" };
        vi.stubGlobal(
          "fetch",
          vi.fn((url: string, init?: RequestInit) => {
            if (url !== "/api/common-mark") return Promise.resolve(jsonResponse({ success: true, data: {} }));
            sent.push((JSON.parse(String(init!.body)) as { got: boolean }).got);
            return answers[sent.length - 1]!.promise;
          }),
        );
        const root = await mountLine(papersLine, { endpoints: { work: "/api/work", duty: "/api/duty", day } });
        for (let n = 0; n < times; n += 1) await root.click(buttonsWith(root.tree, "받았어요")[0]);
        const answer = async (n: number, response: Response) => {
          answers[n]!.resolve(response);
          await root.settle();
        };
        return { root, sent, answer };
      };

      it("앞의 저장이 끝난 뒤에 다음 것을 보내, 마지막에 누른 것이 남는다", async () => {
        const { root, sent, answer } = await pressTimes(2);
        await root.settle();
        expect(sent).toEqual([true]);
        await answer(0, saved(["taxNat"]));
        expect(sent).toEqual([true, false]);
        await answer(1, saved([]));
        expect(pressed(root)).toBe(false);
      });

      it("앞의 저장이 실패해도 마지막 저장이 되면 그대로 두고 알리지 않는다", async () => {
        const { root, answer } = await pressTimes(3);
        await answer(0, failed());
        await answer(1, saved([]));
        await answer(2, saved(["taxNat"]));
        expect(pressed(root)).toBe(true);
        expect(toastMock.error).not.toHaveBeenCalled();
      });

      it("마지막 저장이 실패하면 저장된 데까지 되돌리고 알린다", async () => {
        const { root, answer } = await pressTimes(2);
        await answer(0, saved(["taxNat"]));
        await answer(1, failed());
        expect(pressed(root)).toBe(true);
        expect(toastMock.error).toHaveBeenCalledTimes(1);
      });
    });

    it("저장할 주소가 없는 앱에서는 이 화면에만 남긴다", async () => {
      const { root, posts } = await marked(() => jsonResponse({}), {});
      expect(posts).toEqual([]);
      expect(pressed(root)).toBe(true);
    });
  });

  it("AI 피드백 받기가 409 로 거절되면 서버가 준 까닭 글을 그대로 보인다", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === "/api/feedback-run"
        ? jsonResponse({ success: false, error: { code: "NO_CALL", message: "읽을 통화가 없습니다." } }, 409)
        : jsonResponse({ success: true, data: { state: "none", runId: null, items: [], failure: null } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const root = await mountLine(
      duty("d-ai", { kind: "ai_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF }),
      {
        endpoints: {
          work: "/api/work",
          duty: "/api/duty",
          day: { feedbackRead: "/api/feedback-read", feedbackRun: "/api/feedback-run" },
        },
      },
    );

    await root.click(buttonsWith(root.tree, "AI 피드백 받기")[0]);
    await root.settle();

    expect(textOf(root.tree)).toContain("읽을 통화가 없습니다.");
  });

  it("강사 질문 보내기는 고른 질문 글을 coach-ask 로 보낸 뒤 할 일을 저장한다", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (url === "/api/feedback-read") return jsonResponse({ success: true, data: { state: "ready", runId: "r1", items: [], failure: null } });
        if (url === "/api/coach-ask") return jsonResponse({ success: true, data: { asked: 1 } });
        return jsonResponse({ success: true, data: {} });
      }),
    );
    const root = await mountLine(
      duty("d-coach", { kind: "coach_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF }),
      {
        endpoints: {
          work: "/api/work",
          duty: "/api/duty",
          day: { feedbackRead: "/api/feedback-read", coachAsk: "/api/coach-ask" },
        },
      },
    );

    const boxes = findAll(root.tree, (node) => node.props.role === "checkbox");
    await root.click(boxes[0]);
    await root.click(buttonsWith(root.tree, "강사에게 보내기")[0]);
    await root.settle();

    expect(calls.find((c) => c.url === "/api/coach-ask")?.body).toMatchObject({
      customerKey: "c1",
      questions: ["매출 확인 필요"],
    });
    expect(calls.some((c) => c.url === "/api/duty")).toBe(true);
  });

  it("의견에서 고른 할 일 넣기가 409 FEEDBACK_CHANGED 면 할 일을 저장하지 않고 목록을 다시 불러온다", async () => {
    const reload = vi.fn(async () => undefined);
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url === "/api/feedback-read") return jsonResponse({ success: true, data: { state: "ready", runId: "run-9", items: [], failure: null } });
        if (url === "/api/feedback-pick") return jsonResponse({ success: false, error: { code: FEEDBACK_CHANGED, message: "바뀜" } }, 409);
        return jsonResponse({ success: true, data: {} });
      }),
    );
    const root = await mountLine(
      duty("d-merge", { kind: "merge_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF }),
      {
        endpoints: {
          work: "/api/work",
          duty: "/api/duty",
          day: { feedbackRead: "/api/feedback-read", feedbackPick: "/api/feedback-pick" },
        },
        reload,
      },
    );

    const boxes = findAll(root.tree, (node) => node.props.role === "checkbox");
    await root.click(boxes[0]);
    await root.click(buttonsWith(root.tree, "고른 것을 할 일로 넣기")[0]);
    await root.settle();

    expect(calls).not.toContain("/api/duty");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith("피드백이 새로 나왔습니다. 목록을 다시 불러옵니다.");
  });
});

describe("P1 회귀 — 금액 격리 · bucketKey 없는 서류 일 · 비동기 경합 방어", () => {
  it("P1-1: 고객 A(500만 원)에서 응답 지연되는 고객 B(100만 원)로 바꾸면 첫 렌더·로딩 중 A 금액이 섞이지 않는다", async () => {
    const moneyB = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url === "/api/money") {
          const { id } = JSON.parse(String(init?.body)) as { id: string };
          if (id === "d-inv-a") return Promise.resolve(jsonResponse({ success: true, data: { grant: 50_000_000, rate: 10, fee: 5_000_000, paid: 0 } }));
          return moneyB.promise;
        }
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );
    const lineA = duty("d-inv-a", { kind: "invoice", card: "money", section: "today", customerKey: "c1", companyName: "가나다식품", bucketKey: "p1", brief: BRIEF });
    const lineB = duty("d-inv-b", { kind: "invoice", card: "money", section: "today", customerKey: "c2", companyName: "라마바테크", bucketKey: "p1", brief: BRIEF });
    const data = work({
      companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")],
      policies: [policy("p1")],
      duties: duties([lineA, lineB]),
    });
    const endpoints = { work: "/api/work", duty: "/api/duty", dutyMoney: "/api/money" };

    const root = mountTree(<TodayScreen view={viewOf({ data, endpoints, state: state({ dutyId: "d-inv-a" }) })} />, { opaque: [Bench, GuidePane] });
    await root.settle();
    await root.click(findAll(root.tree, (node) => node.props.role === "radio" && textOf(node).includes("청구서를 보냄"))[0]);
    expect(find(root.tree, (node) => node.tag === "input" && node.props.value === "5,000,000")?.props.value).toBe("5,000,000");

    // 고객 B로 전환 — B의 금액 응답이 아직 오지 않은 상태.
    root.update(<TodayScreen view={viewOf({ data, endpoints, state: state({ dutyId: "d-inv-b" }) })} />);
    await root.settle();
    const cardDuringLoad = find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!;
    expect(textOf(cardDuringLoad)).toContain("라마바테크");
    expect(textOf(cardDuringLoad)).not.toContain("500만");
    await root.click(findAll(cardDuringLoad, (node) => node.props.role === "radio" && textOf(node).includes("청구서를 보냄"))[0]);
    expect(find(root.tree, (node) => node.tag === "input" && node.props.value === "5,000,000")).toBeUndefined();

    // 고객 B 금액(100만 원) 도착 후에만 B 금액이 채워진다.
    moneyB.resolve(jsonResponse({ success: true, data: { grant: 10_000_000, rate: 10, fee: 1_000_000, paid: 0 } }));
    await root.settle();
    expect(find(root.tree, (node) => node.tag === "input" && node.props.value === "1,000,000")?.props.value).toBe("1,000,000");
  });

  it.each(["basics", "docs"] as const)("P1-2: bucketKey 가 null 인 %s 일은 guide.mark 없이도 체크 · 미루기 · 완료가 endpoints.duty 로 저장된다", async (kind) => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
        return jsonResponse({ success: true, data: {} });
      }),
    );
    const docsLine = duty(`d-${kind}`, {
      kind,
      card: "docs",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: null,
      fields: ["date"],
      asks: [
        { factKey: "doc_reg", label: "사업자등록증", doc: "사업자등록증", ask: "사업자등록증을 보내 주세요.", policyCount: 1, got: false },
        { factKey: "doc_fin", label: "재무제표", doc: "재무제표", ask: "재무제표를 보내 주세요.", policyCount: 1, got: false },
      ],
      brief: { ...BRIEF, policy: null },
    });
    const root = await mountLine(docsLine, { endpoints: { work: "/api/work", duty: "/api/duty" } });
    expect(textOf(root.tree)).not.toContain("받은 것을 저장할 수 없어 여기서는 끝낼 수 없습니다.");

    // 「보냈어요」 클릭 후 못 받은 것 미루기(wait) 동작 확인.
    await root.click(buttonsWith(root.tree, "보냈어요")[0]);
    const waitBtn = buttonsWith(root.tree, /못 받은 것은 .* 확인하기/)[0];
    expect(waitBtn.props.disabled).toBe(false);
    await root.click(waitBtn);
    await root.settle();
    expect(calls.at(-1)).toMatchObject({ url: "/api/duty", body: { id: `d-${kind}`, action: "save", values: { date: "2026-12-28" } } });

    // 서류 두 개를 모두 「받았어요」 표시한 뒤 「모두 받았어요」(done) 저장 확인.
    const root2 = await mountLine(docsLine, { endpoints: { work: "/api/work", duty: "/api/duty" } });
    await root2.click(buttonsWith(root2.tree, "보냈어요")[0]);
    const receiveButtons = buttonsWith(root2.tree, "받았어요");
    expect(receiveButtons).toHaveLength(2);
    await root2.click(receiveButtons[0]);
    await root2.click(buttonsWith(root2.tree, "받았어요")[1]);
    const doneBtn = buttonsWith(root2.tree, "모두 받았어요")[0];
    expect(doneBtn.props.disabled).toBe(false);
    await root2.click(doneBtn);
    await root2.settle();
    expect(calls.at(-1)).toMatchObject({ url: "/api/duty", body: { id: `d-${kind}`, action: "save", outcome: "got_all" } });
  });

  it("P1-6a: 인터뷰 · AI 피드백에서 고객 A→B 전환 뒤 늦게 도착한 A 응답이 B 상태나 drafts 를 덮지 않는다", async () => {
    const markA = deferred<Response>();
    const aiA = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/api/interview-mark") return markA.promise;
        if (url === "/api/feedback-run") return aiA.promise;
        return Promise.resolve(jsonResponse({ success: true, data: { state: "none", runId: null, items: [], failure: null } }));
      }),
    );
    const intA = duty("d-int-a", { kind: "interview", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF });
    const intB = duty("d-int-b", { kind: "interview", card: "meet", section: "today", customerKey: "c2", companyName: "라마바테크", brief: BRIEF });
    const dataInt = work({ companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")], duties: duties([intA, intB]) });
    const baseView = viewOf({ data: dataInt, endpoints: { work: "/api/work", duty: "/api/duty", day: { interviewMark: "/api/interview-mark" } } });

    const root = mountTree(<TodayScreen view={{ ...baseView, state: state({ dutyId: "d-int-a" }) }} />, { opaque: [Bench, GuidePane] });
    await root.settle();
    await root.click(findAll(root.tree, (node) => node.props.role === "checkbox")[0]);

    // 고객 B로 전환 후 A 응답 도착.
    root.update(<TodayScreen view={{ ...baseView, state: state({ dutyId: "d-int-b" }) }} />);
    await root.settle();
    markA.resolve(jsonResponse({ success: true, data: { heard: ["emp"] } }));
    await root.settle();
    expect(findAll(root.tree, (node) => node.props.role === "checkbox").every((node) => node.props["aria-checked"] === false)).toBe(true);
    expect(baseView.drafts.get("day-heard:c1")).toBeUndefined();

    // AI 피드백도 고객 A 실행 중 고객 B로 전환하면 늦은 A 응답이 B에 뜨지 않는다.
    const aiLineA = duty("d-ai-a", { kind: "ai_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF });
    const aiLineB = duty("d-ai-b", { kind: "ai_feedback", card: "meet", section: "today", customerKey: "c2", companyName: "라마바테크", brief: BRIEF });
    const dataAi = work({ companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "김담당")], duties: duties([aiLineA, aiLineB]) });
    const aiEndpoints = { work: "/api/work", duty: "/api/duty", day: { feedbackRead: "/api/feedback-read", feedbackRun: "/api/feedback-run" } };
    const rootAi = mountTree(<TodayScreen view={viewOf({ data: dataAi, endpoints: aiEndpoints, state: state({ dutyId: "d-ai-a" }) })} />, { opaque: [Bench, GuidePane] });
    await rootAi.settle();
    await rootAi.click(buttonsWith(rootAi.tree, "AI 피드백 받기")[0]);
    rootAi.update(<TodayScreen view={viewOf({ data: dataAi, endpoints: aiEndpoints, state: state({ dutyId: "d-ai-b" }) })} />);
    await rootAi.settle();
    aiA.resolve(jsonResponse({ success: true, data: { state: "ready", runId: "r-a", items: ["A 전용 의견"], failure: null } }));
    await rootAi.settle();
    expect(textOf(rootAi.tree)).toContain("라마바테크");
    expect(textOf(rootAi.tree)).not.toContain("A 전용 의견");
  });

  it("P1-6b: 동일 고객 연속 클릭의 역순 응답이 최신 표시를 덮어쓰지 않는다", async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => (++n === 1 ? first.promise : second.promise)),
    );
    const root = await mountLine(
      duty("d-int", { kind: "interview", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF }),
      { endpoints: { work: "/api/work", duty: "/api/duty", day: { interviewMark: "/api/interview-mark" } } },
    );

    const boxes = () => findAll(root.tree, (node) => node.props.role === "checkbox");
    await root.click(boxes()[0]);
    await root.click(boxes()[1]);

    // 두 번째 응답이 먼저 도착하고, 첫 번째 응답이 나중에 도착한다.
    second.resolve(jsonResponse({ success: true, data: { heard: ["emp", "tax"] } }));
    await root.settle();
    first.resolve(jsonResponse({ success: true, data: { heard: ["emp"] } }));
    await root.settle();

    expect(boxes().map((node) => node.props["aria-checked"])).toEqual([true, true]);
  });

  it("P1-6c: 마지막 정책 서류 saveGuideMark 진행 중 「모두 받았어요」를 누르면 mark 완료 뒤 saveDuty 를 보내고, 실패 시 저장을 막는다", async () => {
    const policyDocs: PolicyBrief = {
      ...POLICY,
      docs: [{ key: "doc_fin", name: "재무제표", got: false, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null }],
    };
    const applyDocs = duty("d-apply-docs", {
      kind: "apply",
      card: "docs",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: "p1",
      follows: "d-call",
      brief: { ...BRIEF, policy: policyDocs },
    });

    // 성공 케이스: mark 가 끝난 뒤에야 /api/duty 가 호출된다.
    const markOk = deferred<Response>();
    const order: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        order.push(url);
        if (url === "/api/guide-mark") return markOk.promise;
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );
    const rootOk = await mountLine(applyDocs, { endpoints: { work: "/api/work", duty: "/api/duty", guide: { mark: "/api/guide-mark" } } });
    await rootOk.click(buttonsWith(rootOk.tree, "받았어요")[0]);
    const finishClick = rootOk.click(buttonsWith(rootOk.tree, "모두 받았어요")[0]);
    await Promise.resolve();
    expect(order).toEqual(["/api/guide-mark"]);
    markOk.resolve(jsonResponse({ success: true, data: { doc_fin: "받음" } }));
    await finishClick;
    await rootOk.settle();
    expect(order).toEqual(["/api/guide-mark", "/api/duty"]);

    // 실패 케이스: mark 가 500 으로 실패하면 /api/duty 를 전혀 보내지 않는다.
    const markFail = deferred<Response>();
    const failOrder: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        failOrder.push(url);
        if (url === "/api/guide-mark") return markFail.promise;
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );
    const rootFail = await mountLine(applyDocs, { endpoints: { work: "/api/work", duty: "/api/duty", guide: { mark: "/api/guide-mark" } } });
    await rootFail.click(buttonsWith(rootFail.tree, "받았어요")[0]);
    const failClick = rootFail.click(buttonsWith(rootFail.tree, "모두 받았어요")[0]);
    await Promise.resolve();
    markFail.resolve(jsonResponse({ success: false, error: { message: "저장 오류" } }, 500));
    await failClick;
    await rootFail.settle();
    expect(failOrder).toEqual(["/api/guide-mark"]);
  });

  it("2차 P1-1: saveGuideMark 가 수동 표시 맵만 돌려줘도 기존 got:true 서류 체크가 유지되고 「모두 받았어요」가 저장된다", async () => {
    const policyDocs: PolicyBrief = {
      ...POLICY,
      docs: [
        { key: "reg", name: "사업자등록증", got: true, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null },
        { key: "fin", name: "재무제표", got: false, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null },
      ],
    };
    const applyDocs = duty("d-apply-mixed", {
      kind: "apply",
      card: "docs",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: "p1",
      follows: "d-call",
      brief: { ...BRIEF, policy: policyDocs },
    });
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        // 서버는 수동 표시한 미수령 서류(fin) 1건만 돌려준다(기존 업로드된 reg 는 포함되지 않음).
        if (url === "/api/guide-mark") return jsonResponse({ success: true, data: { fin: "받음" } });
        return jsonResponse({ success: true, data: {} });
      }),
    );

    const root = await mountLine(applyDocs, { endpoints: { work: "/api/work", duty: "/api/duty", guide: { mark: "/api/guide-mark" } } });
    // 아직 안 받은 서류(fin)의 「받았어요」 클릭.
    const receiveBtns = buttonsWith(root.tree, "받았어요");
    expect(receiveBtns.map((btn) => btn.props["aria-pressed"])).toEqual([true, false]);
    await root.click(receiveBtns[1]);
    await root.settle();

    // 기존 got:true(reg) 체크가 풀리지 않고 둘 다 눌린 상태이며 「모두 받았어요」가 활성화된다.
    expect(buttonsWith(root.tree, "받았어요").map((btn) => btn.props["aria-pressed"])).toEqual([true, true]);
    const doneBtn = buttonsWith(root.tree, "모두 받았어요")[0];
    expect(doneBtn.props.disabled).toBe(false);
    await root.click(doneBtn);
    await root.settle();
    expect(calls).toEqual(["/api/guide-mark", "/api/duty"]);
  });

  it("2차 P1-2: feedbackRun 이 10초를 넘어 12초 만에 500 실패해도 폴링이 무효화하지 않고 실패 표시 뒤 재시도가 동작한다", async () => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T01:00:00.000Z`), toFake: ["Date", "setTimeout", "clearTimeout"] });
    const firstRun = deferred<Response>();
    const secondRun = deferred<Response>();
    let runCalls = 0;
    let readCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/api/feedback-read") {
          readCalls += 1;
          return Promise.resolve(jsonResponse({ success: true, data: { state: "none", runId: null, items: [], failure: null } }));
        }
        if (url === "/api/feedback-run") {
          runCalls += 1;
          return runCalls === 1 ? firstRun.promise : secondRun.promise;
        }
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );

    const line = duty("d-ai-slow", { kind: "ai_feedback", card: "meet", section: "today", customerKey: "c1", companyName: "가나다식품", brief: BRIEF });
    const root = mountTree(
      <TodayScreen
        view={viewOf({
          data: work({ companies: [company("c1", "가나다식품", "김담당")], policies: [policy("p1")], duties: duties([line]) }),
          endpoints: { work: "/api/work", duty: "/api/duty", day: { feedbackRead: "/api/feedback-read", feedbackRun: "/api/feedback-run" } },
        })}
      />,
      { opaque: [Bench, GuidePane] },
    );
    await root.actFirstFrame(() => undefined);
    const readsBeforeRun = readCalls;

    await root.clickFirstFrame(buttonsWith(root.tree, "AI 피드백 받기")[0]);
    expect(runCalls).toBe(1);

    // 10초가 지나도 run() 진행 중에는 폴링이 돌지 않는다.
    await root.actFirstFrame(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(readCalls).toBe(readsBeforeRun);

    // 12초 시점에 500 실패가 돌아오면 오류 문구가 표시되고 재시도 버튼이 열린다.
    await root.actFirstFrame(() => {
      vi.advanceTimersByTime(2_000);
      firstRun.resolve(jsonResponse({ success: false, error: { message: "AI 분석 서버 오류" } }, 500));
    });
    await root.actFirstFrame(() => undefined);

    expect(textOf(root.tree)).toContain("AI 분석 서버 오류");
    const retryBtn = buttonsWith(root.tree, "AI 피드백 다시 받기")[0];
    expect(retryBtn.props.disabled).toBe(false);

    // 「AI 피드백 다시 받기」 재클릭 시 두 번째 feedbackRun 요청이 정상 발송된다.
    await root.clickFirstFrame(retryBtn);
    expect(runCalls).toBe(2);
    await root.actFirstFrame(() => {
      secondRun.resolve(jsonResponse({ success: true, data: { state: "ready", runId: "r2", items: ["재시도 성공 의견"], failure: null } }));
    });
    await root.actFirstFrame(() => undefined);
    expect(textOf(root.tree)).toContain("재시도 성공 의견");
  });

  it("P1-6: docs(bucketKey: null)에 단일 정책 brief.policy 가 있으면 답 표시 저장과 「이 정책 끝내기」가 그 정책으로 저장된다", async () => {
    const policyWithBad: PolicyBrief = {
      ...POLICY,
      answers: [{ key: "flag:debt", name: "체납 여부", ask: "세금 체납이 있나요?", more: null, why: null, good: "없음", bad: "있다고 함" }],
      docs: [],
    };
    const docsNull = duty("c1|docs||1", {
      kind: "docs",
      card: "docs",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      bucketKey: null,
      follows: "d-call",
      brief: { ...BRIEF, policy: policyWithBad },
    });
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
        if (url === "/api/guide-mark") return jsonResponse({ success: true, data: { "flag:debt": "있다고 함" } });
        return jsonResponse({ success: true, data: { version: 2, eventIds: ["e1"] } });
      }),
    );

    const root = await mountLine(docsNull, {
      endpoints: { work: "/api/work", duty: "/api/duty", journey: "/api/journey", guide: { mark: "/api/guide-mark" } },
      data: work({
        companies: [company("c1", "가나다식품", "김담당")],
        policies: [policy("p1")],
        cases: [workCase("c1", "p1", 1, "found", { journeyId: "j1" })],
        duties: duties([docsNull]),
      }),
    });

    await root.click(buttonsWith(root.tree, "있다고 함")[0]);
    await root.settle();
    await root.click(buttonsWith(root.tree, "이 정책 끝내기")[0]);
    await root.settle();

    expect(calls.map((c) => c.url)).toEqual(["/api/guide-mark", "/api/journey"]);
    expect(calls[0]!.body).toMatchObject({ customerKey: "c1", bucketKey: "p1" });
    expect(calls[1]!.body).toMatchObject({ bucketKey: "p1", action: "decide", decision: "exclude" });
  });

  it("P2-1: DayInterview 는 진행 중 saveInterviewMark 가 끝나고 성공한 뒤에만 saveDuty 를 보낸다", async () => {
    const interviewLine = duty("d-int", {
      kind: "interview",
      card: "meet",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      brief: {
        ...BRIEF,
        interview: { filled: 1, total: 2, asks: [{ key: "q1", name: "주요 제품", ask: "무엇을 파시나요?", why: "업종 확인" }], heard: [], greet: false },
      },
    });
    const order: string[] = [];
    const markDef = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        order.push(url);
        if (url === "/api/interview-mark") return markDef.promise;
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );
    const root = await mountLine(interviewLine, {
      endpoints: { work: "/api/work", duty: "/api/duty", day: { interviewMark: "/api/interview-mark" } },
    });
    const boxes = findAll(root.tree, (node) => node.props.role === "checkbox");
    await root.click(boxes[0]);
    const finishClick = root.click(buttonsWith(root.tree, "인터뷰 마쳤어요")[0]);
    await Promise.resolve();
    expect(order).toEqual(["/api/interview-mark"]);

    markDef.resolve(jsonResponse({ success: true, data: { heard: ["q1"] } }));
    await finishClick;
    await root.settle();
    expect(order).toEqual(["/api/interview-mark", "/api/duty"]);
  });

  it("P2-2: coachAsk 성공 후 saveDuty 실패 뒤 재시도하면 같은 requestId 를 재사용하고, merge 에서 feedbackRead 실패 후 다시 읽어 저장한다", async () => {
    const coachLine = duty("d-coach", {
      kind: "coach_feedback",
      card: "meet",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      brief: {
        ...BRIEF,
        feedback: {
          ai: { state: "ready", readyOn: TODAY },
          coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
          points: [{ id: "q1", from: "ai", title: "한도 확인", why: "", todo: "한도 확인", bucketKey: null }],
        },
      },
    });
    const coachReqIds: string[] = [];
    let dutyTries = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/coach-ask") {
          coachReqIds.push(JSON.parse(String(init?.body ?? "{}")).requestId);
          return jsonResponse({ success: true, data: {} });
        }
        if (url === "/api/duty") {
          dutyTries += 1;
          if (dutyTries === 1) return jsonResponse({ success: false, error: { message: "일시 오류" } }, 500);
          return jsonResponse({ success: true, data: {} });
        }
        return jsonResponse({ success: true, data: {} });
      }),
    );
    const rootCoach = await mountLine(coachLine, {
      endpoints: { work: "/api/work", duty: "/api/duty", day: { coachAsk: "/api/coach-ask" } },
    });
    await rootCoach.click(findAll(rootCoach.tree, (node) => node.props.role === "checkbox")[0]);
    await rootCoach.click(buttonsWith(rootCoach.tree, "강사에게 보내기")[0]);
    await rootCoach.settle();
    await rootCoach.click(buttonsWith(rootCoach.tree, "강사에게 보내기")[0]);
    await rootCoach.settle();
    expect(coachReqIds).toHaveLength(2);
    expect(coachReqIds[0]).toBe(coachReqIds[1]);

    const mergeLine = duty("d-merge", {
      kind: "merge_feedback",
      card: "meet",
      section: "today",
      customerKey: "c1",
      companyName: "가나다식품",
      brief: {
        ...BRIEF,
        feedback: {
          ai: { state: "ready", readyOn: TODAY },
          coach: { state: "answered", askedOn: TODAY, answeredOn: TODAY, coachName: "박강사", question: "질문" },
          points: [{ id: "p1", from: "coach", title: "재무제표 확인", why: "", todo: "재무제표 확인", bucketKey: null }],
        },
      },
    });
    let readCount = 0;
    const picked: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/feedback-read") {
          readCount += 1;
          if (readCount === 1) return jsonResponse({ success: false, error: { message: "일시 오류" } }, 500);
          return jsonResponse({ success: true, data: { state: "ready", runId: "run-retry", items: [], failure: null } });
        }
        if (url === "/api/feedback-pick") {
          picked.push(JSON.parse(String(init?.body ?? "{}")));
          return jsonResponse({ success: true, data: {} });
        }
        return jsonResponse({ success: true, data: {} });
      }),
    );
    const rootMerge = await mountLine(mergeLine, {
      endpoints: { work: "/api/work", duty: "/api/duty", day: { feedbackRead: "/api/feedback-read", feedbackPick: "/api/feedback-pick" } },
    });
    await rootMerge.click(findAll(rootMerge.tree, (node) => node.props.role === "checkbox")[0]);
    await rootMerge.click(buttonsWith(rootMerge.tree, "고른 것을 할 일로 넣기")[0]);
    await rootMerge.settle();
    expect(readCount).toBe(2);
    expect(picked).toHaveLength(1);
    expect(picked[0]!.runId).toBe("run-retry");
  });
});
