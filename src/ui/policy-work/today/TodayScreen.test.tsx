// 「오늘 할 일」 새 화면 통합 — 요약, 목록 차례, 종류 거르기, 끝냄과 이어진 일, 되돌리기, 관리자 전환.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dutyId } from "../../../serve/policy-duty/id";
import type { DutyBrief, PolicyBrief } from "../../../serve/policy-duty/today-types";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { DutyDone, DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, state, TODAY, work } from "../work.fixture";
import { stubPage } from "./desk.fixture";
import { TodayScreen } from "./TodayScreen";
import { SENT_NOTE_KEY } from "./use-day";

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
  amount: "최대 3,000만 원",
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
  interview: null,
  feedback: {
    ai: { state: "ready", readyOn: TODAY },
    coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
    points: [{ id: "pt1", from: "ai", title: "서류 준비", why: "", todo: "서류 준비", bucketKey: null }],
  },
  promise: null,
};

const line = (id: string, over: Partial<DutyLine> = {}): DutyLine =>
  duty(id, { section: "today", card: "talk", brief: BRIEF, ...over });

const place = (customerKey: string, kind: DutyPlace["place"], over: Partial<DutyPlace> = {}): DutyPlace => ({
  customerKey,
  companyName: `${customerKey}상사`,
  ownerName: "김담당",
  place: kind,
  why: null,
  since: null,
  days: null,
  nextOn: null,
  next: null,
  dutyId: null,
  ...over,
});

const doneRow = (id: string, at: string, over: Partial<DutyDone> = {}): DutyDone => ({
  id,
  kind: "check_in",
  customerKey: "c9",
  companyName: "끝난상사",
  ownerName: "김담당",
  bucketKey: null,
  againOn: null,
  at,
  undo: null,
  ...over,
});

beforeEach(() => {
  stubPage();
  toastMock.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  toastMock.info.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const withLines = (lines: DutyLine[], over: Partial<DutyResult> = {}) =>
  work({
    companies: [
      company("c1", "가나다식품", "김담당"),
      company("c2", "라마바테크", "이담당"),
      company("c3", "하하물산", "김담당"),
      company("c4", "바사아상사", "김담당"),
    ],
    policies: [policy("p1")],
    duties: duties(lines, over),
  });

const element = (over: Partial<WorkView> = {}) => <TodayScreen view={viewOf(over)} />;
const mount = (over: Partial<WorkView> = {}) => mountTree(element(over), { opaque: [Bench, GuidePane] });
const list = (tree: HostNode): HostNode => find(tree, (node) => node.props["aria-label"] === "오늘 할 차례")!;
const rows = (tree: HostNode): HostNode[] => findAll(list(tree), (node) => node.tag === "button" && node.props.onClick !== undefined && !textOf(node).includes("모두 보기"));
const card = (tree: HostNode): string => textOf(find(tree, (node) => node.props["aria-label"] === "지금 할 일")!);

const firstLine = line("d1", { section: "first", card: "docs", kind: "docs", customerKey: "c1", companyName: "가나다식품", bucketKey: "p1" });
const quietLine = line("d2", { section: "quiet", card: "quiet", kind: "check_in", customerKey: "c3", companyName: "하하물산", silent: true });
const applyLine = line("d3", { section: "today", card: "apply", kind: "apply", customerKey: "c4", companyName: "바사아상사", bucketKey: "p1" });

describe("오늘 할 일 — 새 화면 기본 동작", () => {
  it("서버가 준 묶음과 차례 그대로 목록이 보이고 첫 일이 오른쪽 카드에 열린다", async () => {
    const root = mount({
      data: withLines([quietLine, firstLine, applyLine], {
        places: [place("c1", "today"), place("c3", "silent"), place("c4", "today"), place("c5", "dated"), place("c6", "checking")],
      }),
    });
    await root.settle();
    expect(rows(root.tree).map((row) => textOf(row))).toEqual([
      expect.stringContaining("가나다식품"),
      expect.stringContaining("하하물산"),
      expect.stringContaining("바사아상사"),
    ]);
    expect(card(root.tree)).toContain("하하물산");
    expect(textOf(root.tree)).toContain("내 고객 5곳");
  });

  it("줄을 누르면 그 일이 열리고, 종류 칸을 누르면 그 종류만 보이며 다시 누르면 전체로 돌아간다", async () => {
    const go = vi.fn();
    const root = mount({ data: withLines([firstLine, quietLine, applyLine]), go });
    await root.settle();
    await root.click(rows(root.tree)[2]);
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d3" }, "replace");

    const group = find(root.tree, (node) => node.props["aria-label"] === "할 일 종류")!;
    const applyBtn = buttonsWith(group, /정책 신청/)[0];
    await root.click(applyBtn);
    expect(rows(root.tree)).toHaveLength(1);
    expect(card(root.tree)).toContain("바사아상사");

    await root.click(buttonsWith(find(root.tree, (node) => node.props["aria-label"] === "할 일 종류")!, /정책 신청/)[0]);
    expect(rows(root.tree)).toHaveLength(3);
  });

  it("관리자는 「내 할 일」에서 자기 고객만 보고, 다른 담당 일을 눌러 오면 그 담당 목록에서 연다", async () => {
    const other = line("d-other", { customerKey: "c2", companyName: "라마바테크", ownerName: "이담당" });
    const root = mount({ data: withLines([quietLine, other]), viewer: { name: "김담당", manager: true }, state: state({ owner: "김담당" }) });
    await root.settle();
    expect(textOf(root.tree)).toContain("하하물산");
    expect(textOf(root.tree)).not.toContain("라마바테크");

    const go = vi.fn();
    root.update(element({ data: withLines([quietLine, other]), viewer: { name: "김담당", manager: true }, state: state({ dutyId: "d-other" }), go }));
    await root.settle();
    expect(textOf(root.tree)).toContain("이담당 담당의 할 일을 보고 있습니다");
    expect(card(root.tree)).toContain("라마바테크");
    expect(go).toHaveBeenCalledExactlyOnceWith({ owner: "이담당" }, "replace");
  });
});

describe("오늘 할 일 — 끝냄 · 이어진 일 · 되돌리기 · 끝 화면", () => {
  it("「지금 인터뷰하기로 함」을 저장하면 같은 줄이 인터뷰로 열리고 「이어서 할 일」로 알린다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
    const own = { kind: "ai_feedback" as const, card: "meet" as const, customerKey: "c1", companyName: "가나다식품" };
    const go = vi.fn();
    const endpoints = { work: "/api/work", duty: "/api/duty" };
    const reload = vi.fn(async () => {
      root.update(element({ endpoints, data: withLines([quietLine, line("d-meet", { ...own, kind: "interview", reason: "agreed_now" })]), go, reload, state: state({ dutyId: "d-meet" }) }));
    });
    const root = mount({ endpoints, data: withLines([quietLine, line("d-meet", own)]), go, reload, state: state({ dutyId: "d-meet" }) });
    await root.settle();
    await root.click(buttonsWith(root.tree, "확인했어요")[0]);
    await root.settle();

    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-meet" }, "replace");
    expect(toastMock.success).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ description: expect.stringContaining("이어서 할 일:") }));
  });

  it("일을 끝내면 이어진 일(follows)이 같은 자리에 바로 열리고 「이어서 할 일」 알림이 뜬다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
    const aiLine = line("d-ai", { kind: "ai_feedback", card: "meet", customerKey: "c1", companyName: "가나다식품" });
    const coachLine = line("d-coach", { kind: "coach_feedback", card: "meet", customerKey: "c1", companyName: "가나다식품", follows: "d-ai" });
    const go = vi.fn();
    const reload = vi.fn(async () => {
      root.update(
        element({
          endpoints: { work: "/api/work", duty: "/api/duty" },
          data: withLines([coachLine]),
          go,
          reload,
        }),
      );
    });
    const root = mount({
      endpoints: { work: "/api/work", duty: "/api/duty" },
      data: withLines([aiLine]),
      go,
      reload,
    });
    await root.settle();

    await root.click(buttonsWith(root.tree, "확인했어요")[0]);
    await root.settle();

    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-coach" }, "replace");
    expect(toastMock.success).toHaveBeenCalledWith(
      "가나다식품: AI 피드백 확인",
      expect.objectContaining({
        description: expect.stringContaining("이어서 할 일:"),
        actions: [expect.objectContaining({ label: "되돌리기" })],
      }),
    );
  });

  it("이어진 일은 서버가 뒤에 놓아도 끝낸 일의 자리에 들어가 「가장 먼저」를 이어받고, 되돌리면 풀린다 (state-06)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
    const endpoints = { work: "/api/work", duty: "/api/duty" };
    const aiLine = line("d-ai", { section: "first", kind: "ai_feedback", card: "meet", customerKey: "c1", companyName: "가나다식품" });
    const coachLine = line("d-coach", { kind: "coach_feedback", card: "meet", customerKey: "c1", companyName: "가나다식품", follows: "d-ai" });
    const done = doneRow("d-ai", new Date().toISOString(), { kind: "ai_feedback", companyName: "가나다식품", undo: { by: "duty", version: 2 } });
    const go = vi.fn();
    let next = withLines([applyLine, coachLine], { doneToday: [done] });
    const reload = vi.fn(async () => root.update(element({ endpoints, data: next, go, reload })));
    const root = mount({ endpoints, data: withLines([aiLine, applyLine]), go, reload });
    await root.settle();
    await root.click(buttonsWith(root.tree, "확인했어요")[0]);
    await root.settle();
    expect(rows(root.tree).map((row) => textOf(row))).toEqual([expect.stringContaining("가나다식품"), expect.stringContaining("바사아상사")]);
    expect(textOf(list(root.tree))).toMatch(/가장 먼저1.*가나다식품.*오늘 안에1.*바사아상사/);

    next = withLines([applyLine, aiLine]);
    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    await root.settle();
    expect(rows(root.tree)).toHaveLength(2);
    expect(go).toHaveBeenLastCalledWith({ tab: "today", dutyId: "d-ai" }, "replace");
  });

  describe("끝낸 고객을 다시 읽는 동안", () => {
    const endpoints = { work: "/api/work", duty: "/api/duty" };
    const ai = (id: string, key: string, name: string) => line(id, { section: "first", kind: "ai_feedback", card: "meet", customerKey: key, companyName: name });
    const one = ai("d-1", "c1", "가나다식품");
    const two = ai("d-2", "c2", "라마바테크");

    async function finished() {
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
      const reads: (() => void)[] = [];
      const reload = vi.fn(() => new Promise<void>((resolve) => reads.push(resolve)));
      let dutyId: string | null = "d-1";
      let data = withLines([one, two, applyLine]);
      const draw = () => element({ endpoints, data, go, reload, state: state({ dutyId }) });
      const go = vi.fn((patch: { dutyId?: string | null }) => void (dutyId = patch.dutyId ?? null));
      const root = mount({ endpoints, data, go, reload, state: state({ dutyId }) });
      await root.settle();
      const press = async () => {
        await root.click(buttonsWith(root.tree, "확인했어요")[0]);
        await root.settle();
      };
      await press();
      return {
        root,
        go,
        press,
        /** 새 자료를 그린다. */
        async arrive(lines: DutyLine[]) {
          data = withLines(lines);
          root.update(draw());
          await root.settle();
        },
        async pick(id: string) {
          dutyId = id;
          root.update(draw());
          await root.settle();
        },
        /** `at` 번째로 끝낸 고객의 다시 읽기가 끝난다. */
        async read(at: number) {
          await root.act(() => reads[at]!());
          await root.settle();
        },
      };
    }

    it("다른 답이 먼저 와도 그 고객의 답이 올 때까지 다음 일로 넘어가지 않는다", async () => {
      const page = await finished();
      await page.arrive([one, two, applyLine]);
      expect(page.go).not.toHaveBeenCalled();
      expect(toastMock.success).not.toHaveBeenCalled();

      await page.arrive([two, applyLine]);
      await page.read(0);
      expect(page.go).toHaveBeenCalledExactlyOnceWith({ dutyId: "d-2" }, "replace");
      expect(toastMock.success).toHaveBeenCalledOnce();
    });

    it("다른 일로 옮겨 끝내도 두 일 모두 끝났다고 알리고, 보고 있는 일을 바꾸지 않는다", async () => {
      const page = await finished();
      await page.pick("d-2");
      await page.press();

      await page.arrive([two, applyLine]);
      await page.read(0);
      expect(page.go).not.toHaveBeenCalled();
      await page.arrive([applyLine]);
      await page.read(1);

      expect(toastMock.success.mock.calls.map(([text]) => text)).toEqual([expect.stringContaining("가나다식품"), expect.stringContaining("라마바테크")]);
      expect(page.go).toHaveBeenCalledExactlyOnceWith({ dutyId: applyLine.id }, "replace");
    });
  });

  it("서류를 모두 받으면 이어진 신청 일이 서류 받기의 자리와 「가장 먼저」를 이어받는다 (state-06)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
    const endpoints = { work: "/api/work", duty: "/api/duty", guide: { mark: "/api/guide-mark" } };
    const mine = { kind: "apply", customerKey: "c1", companyName: "가나다식품", bucketKey: "p1" } as const;
    const docs: PolicyBrief["docs"] = [{ key: "reg", name: "사업자등록증", got: true, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null }];
    const docsLine = line("d-farm", { ...mine, section: "first", card: "docs", follows: "d-call", brief: { ...BRIEF, policy: { ...POLICY, docs } } });
    const nextLine = line("d-farm", { ...mine, card: "apply", follows: dutyId({ customerKey: "c1", kind: "docs", target: "p1", attempt: docsLine.attempt }) });
    const go = vi.fn();
    const reload = vi.fn(async () => root.update(element({ endpoints, data: withLines([applyLine, nextLine]), go, reload })));
    const root = mount({ endpoints, data: withLines([docsLine, applyLine]), go, reload });
    await root.settle();
    await root.click(buttonsWith(root.tree, "모두 받았어요")[0]);
    await root.settle();
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-farm" }, "replace");
    expect(textOf(list(root.tree))).toMatch(/가장 먼저1.*가나다식품.*오늘 안에1.*바사아상사/);

    // 이어진 일을 다시 읽지 못했으면 보던 줄의 다음 줄로 간다. 맨 위로 튀지 않는다.
    const above = line("d-top", { ...mine, kind: "docs", card: "docs", section: "first", customerKey: "c2", companyName: "라마바테크" });
    const stale = mount({ endpoints, data: withLines([above, docsLine, applyLine]), go, reload: vi.fn(async () => undefined), state: state({ dutyId: "d-farm" }) });
    await stale.settle();
    await stale.click(buttonsWith(stale.tree, "모두 받았어요")[0]);
    await stale.settle();
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d3" }, "replace");
  });

  it("끝낸 일의 되돌리기를 누르면 복원하고, 이미 보낸 글이 있었으면 되돌릴 수 없다고 알린다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const reload = vi.fn(async () => undefined);
    const view = viewOf({
      endpoints: { work: "/api/work", duty: "/api/duty" },
      data: withLines([], {
        doneToday: [doneRow("d-done", `${TODAY}T01:00:00Z`, { undo: { by: "duty", version: 2 } })],
      }),
      reload,
    });
    view.drafts.set(SENT_NOTE_KEY("d-done"), true);
    const root = mountTree(<TodayScreen view={view} />, { opaque: [Bench, GuidePane] });
    await root.settle();

    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    await root.settle();

    expect(fetchMock).toHaveBeenCalledWith("/api/duty", expect.objectContaining({ method: "POST" }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("끝난상사 일을 되돌렸습니다.", {
      description: "이미 보낸 글은 되돌릴 수 없습니다.",
    });
  });

  it("종류로 거른 채 되돌리면 거르기가 풀리고 되돌린 일이 원래 차례에 골라진다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, data: {} })));
    const done = doneRow("d1", `${TODAY}T01:00:00Z`, { companyName: "가나다식품", undo: { by: "duty", version: 2 } });
    const go = vi.fn();
    const reload = vi.fn(async () => {
      root.update(element({ endpoints: { work: "/api/work", duty: "/api/duty" }, data: withLines([firstLine, quietLine, applyLine]), go, reload }));
    });
    const root = mount({ endpoints: { work: "/api/work", duty: "/api/duty" }, data: withLines([quietLine, applyLine], { doneToday: [done] }), go, reload });
    await root.settle();
    await root.click(buttonsWith(find(root.tree, (node) => node.props["aria-label"] === "할 일 종류")!, /정책 신청/)[0]);
    expect(rows(root.tree)).toHaveLength(1);

    await root.click(buttonsWith(root.tree, "되돌리기")[0]);
    await root.settle();

    expect(rows(root.tree)).toHaveLength(3);
    expect(go).toHaveBeenLastCalledWith({ tab: "today", dutyId: "d1" }, "replace");
  });

  it("남은 일이 없으면 끝 화면에 내 고객 묶음과 끊긴 고객 재전화 날을 보이고, 못 읽은 고객이 있으면 끝냈다고 말하지 않는다", async () => {
    const doneRoot = mount({
      data: withLines([line("d-ahead", { section: undefined, customerKey: "c3", companyName: "하하물산", dueOn: "2026-12-28" })], {
        places: [place("c1", "dated", { nextOn: "2026-12-29" }), place("c2", "checking"), place("c3", "silent")],
      }),
    });
    await doneRoot.settle();
    const doneText = textOf(doneRoot.tree);
    expect(doneText).toContain("오늘 할 일을 모두 끝냈습니다");
    expect(doneText).toContain("내 고객 3곳 가운데 1곳은 다음 날짜를 정했습니다. 1곳은 AI가 맞는 정책을 확인하고 있습니다.");
    expect(doneText).toContain("연락 끊긴 고객 1곳에는 12월 28일에 다시 전화합니다.");

    const failedRoot = mount({
      data: { ...withLines([]), failed: [{ customerKey: "c1", companyName: "가나다식품", part: "case" }] },
    });
    await failedRoot.settle();
    expect(textOf(failedRoot.tree)).toContain("일부 고객의 할 일을 읽지 못했습니다");
    expect(textOf(failedRoot.tree)).not.toContain("오늘 할 일을 모두 끝냈습니다");

    const noneRoot = mount({ data: work({ duties: null }) });
    await noneRoot.settle();
    expect(textOf(noneRoot.tree)).toContain("오늘 할 일을 읽지 못했습니다");
  });
});
