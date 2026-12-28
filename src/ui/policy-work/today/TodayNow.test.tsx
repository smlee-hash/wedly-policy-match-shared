// 「오늘 할 일」 새 카드의 따로 읽기 · 즉시 저장 · 피드백 · 질문 · 의견 넣기 흐름.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyBrief, PolicyBrief } from "../../../serve/policy-duty/today-types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, findAll, jsonResponse, mountTree, textOf } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, TODAY, work } from "../work.fixture";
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
