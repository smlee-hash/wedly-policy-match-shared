// 조각을 진짜 작업판에 끼워 누른다 — 파란 단추 · 알림 · 다시 읽기 · 단계 옮김이 조각과 맞물리는지 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyHistory } from "../../serve/policy-journey/history";
import type { JourneyView } from "../../serve/policy-journey/read";
import type { WorkCase } from "../../serve/policy-work/types";
import { buttonsWith, find, findAll, type HostNode, jsonResponse, mountTree, type Root, textOf } from "../policy-deadline/test-kit";
import { CaseBench } from "../policy-work/CaseBench";
import { viewOf } from "../policy-work/view.fixture";
import { createDrafts } from "../policy-work/work-drafts";
import { policy, TODAY, work, workCase } from "../policy-work/work.fixture";
import { journeyView, outcomeView, unlinked, URLS, viewRow } from "./case.fixture";
import { policyJourneySlots } from "./index";
import { eventLine, history } from "./log/log.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
vi.mock("../policy-work/LastCalls", () => ({ WithLastCalls: ({ children }: { children: unknown }) => children }));

beforeEach(() => vi.stubGlobal("document", { getElementById: () => null }));
afterEach(() => vi.unstubAllGlobals());

const SLOTS = policyJourneySlots(URLS);
const go = (over: Partial<WorkCase> = {}) => workCase("c1", "b1", 4, "go", { version: 1, ...over });

/** 통로 하나로 읽기 · 기록 · 저장을 모두 흉내 낸다. 저장하면 다음 읽기부터 `next` 를 준다. */
function serve(first: JourneyView, next: JourneyView = first, log: JourneyHistory = history({ lines: [] })) {
  const sent: Record<string, unknown>[] = [];
  let view = first;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        sent.push(body);
        view = body.off ? first : next;
        // 물음 닫기 · 기록 붙이기는 판을 올리지도, 단계 기록을 남기지도 않는다(`steps/side.ts`).
        const aside = ["dismiss-suggestion", "link", "unlink"].includes(String(body.action));
        return jsonResponse({ success: true, data: aside ? { version: body.version, eventIds: [] } : { version: 2, eventIds: ["e1"] } });
      }
      return jsonResponse({ success: true, data: url.includes("history=1") ? log : url.startsWith(URLS.journey) ? view : { brief: null, companies: [], company: null, plan: null } });
    }),
  );
  return sent;
}

async function open(item: WorkCase) {
  const reload = vi.fn(async () => {});
  const notify = vi.fn();
  const drafts = createDrafts();
  const make = (now: WorkCase) => {
    const data = work({ policies: [policy("b1", { applyEnd: "2027-01-29" })], cases: [now] });
    const view = viewOf({ endpoints: { work: "/api/work", journey: URLS.journey }, data, reload, notify, drafts, slots: SLOTS });
    return <CaseBench view={view} item={now} duty={null} done={null} after={{ left: 0, saved: 0, open: () => {} }} nav={null} back={null} start={null} />;
  };
  const root = mountTree(make(item));
  await root.settle();
  return { root, reload, notify, show: async (now: WorkCase) => { root.update(make(now)); await root.settle(); } };
}

const text = (root: Root) => textOf(root.tree);
const button = (root: Root, name: string | RegExp) => buttonsWith(root.tree, name)[0];
const marked = (root: Root) => findAll(root.tree, (n) => n.props["aria-invalid"] === true || String(n.props.className).split(" ").includes("border-wedly-red-ink")).map((n) => textOf(n) || String(n.props.type));
const input = (root: Root, pick: (n: HostNode) => boolean) => find(root.tree, (n) => n.tag === "input" && pick(n));

const change = (root: Root, target: HostNode | undefined, value: string) => root.act(() => (target!.props.onChange as (e: unknown) => void)({ target: { value } }));
/** 흐린 저장 단추를 누른다. 시험 나무에는 누름이 바깥으로 번지지 않아 바깥 칸의 누름을 직접 부른다. */
const pressBlocked = (root: Root, name: string) => {
  const target = button(root, name);
  expect(target.props["aria-disabled"]).toBe(true);
  const outer = findAll(root.tree, (n) => n.tag === "div" && typeof n.props.onClick === "function" && buttonsWith(n, name).length > 0).at(-1);
  return root.act(() => (outer!.props.onClick as (e: unknown) => void)({ target: { closest: () => target } }));
};
const byType = (type: string) => (n: HostNode) => n.props.type === type;

describe("신청에서 결과로", () => {
  const applied = journeyView(viewRow({ stage: "applied", version: 2, appliedAt: new Date("2026-12-24T09:00:00+09:00"), outcome: outcomeView({ appliedAt: TODAY, receiptNo: "A-12", proof: "number", needsProof: false }) }));

  it("빈칸이 있는 채로 파란 단추를 누르면 저장하지 않고 그 칸에 표시를 켠다", async () => {
    const sent = serve(journeyView());
    const { root } = await open(go());
    expect(text(root)).toContain("접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다.");
    expect(marked(root)).toEqual([]);
    await pressBlocked(root, "저장하고 결과로");
    expect(sent).toEqual([]);
    expect(marked(root)).toEqual(["파일 고르기"]);
    await change(root, input(root, byType("text")), "A-12");
    expect(marked(root)).toEqual([]);
  });

  it("저장하면 알림에 되돌리기가 붙고, 새 내용이 오기 전에는 같은 신청을 다시 적을 수 없다", async () => {
    const sent = serve(journeyView(), applied);
    const { root, notify, reload, show } = await open(go());
    await change(root, input(root, byType("text")), "A-12");
    await root.click(button(root, "저장하고 결과로"));
    await root.settle();
    expect(sent).toEqual([{ customerKey: "c1", bucketKey: "b1", version: 1, action: "apply", uploadId: null, receiptNo: "A-12", appliedOn: TODAY, kind: null }]);
    expect(notify).toHaveBeenCalledWith({ text: "가나다식품 「신청」 저장했어요", undo: expect.any(Function) });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(input(root, byType("text"))).toBeUndefined();

    await show(workCase("c1", "b1", 5, "applied", { version: 2 }));
    expect(text(root)).toContain("5/6 결과");
    expect(text(root)).toContain("A-12");
    expect(button(root, "탈락").props["aria-pressed"]).toBe(false);
  });

  it("알림의 되돌리기를 누르면 그 저장을 되돌리고 다시 읽는다", async () => {
    const sent = serve(journeyView(), applied);
    const { root, notify, reload } = await open(go());
    await change(root, input(root, byType("text")), "A-12");
    await root.click(button(root, "저장하고 결과로"));
    await root.settle();
    await root.act(() => (notify.mock.calls[0][0] as { undo: () => void }).undo());
    await root.settle();
    expect(sent.at(-1)).toEqual({ customerKey: "c1", bucketKey: "b1", version: 2, action: "undo", eventId: "e1" });
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

it("첫 도전에서 적다 만 글은 두 번째 도전의 칸에 남지 않는다", async () => {
  serve(journeyView());
  const { root, show } = await open(go());
  await change(root, input(root, byType("text")), "A-12");
  await show(go({ version: 3, attempt: 2 }));
  expect(input(root, byType("text"))?.props.value).toBe("");
  await show(go());
  expect(input(root, byType("text"))?.props.value).toBe("A-12");
});

describe("결과에서 돌아보기로", () => {
  it("탈락을 이유와 함께 저장하고, 돌아보기로 넘어가면 요령 한 줄을 받는다", async () => {
    const waiting = viewRow({ stage: "applied", outcome: outcomeView({ proof: "number", receiptNo: "A-12", needsProof: false }) });
    const lost = viewRow({ ...waiting, stage: "closed", version: 2, result: "rejected", closedAt: new Date("2026-12-24T09:00:00+09:00"), outcome: outcomeView({ failedAt: TODAY, failure: { category: "score" } }) });
    const sent = serve(journeyView(waiting), journeyView(lost));
    const { root, show } = await open(workCase("c1", "b1", 5, "applied", { version: 1 }));
    await root.click(button(root, "탈락"));
    await pressBlocked(root, "저장하고 돌아보기로");
    expect(sent).toEqual([]);
    expect(marked(root)).toEqual(["요건이 안 맞음", "점수가 모자람", "서류가 모자람", "예산이 먼저 끝남", "기타"]);
    await root.click(button(root, "점수가 모자람"));
    await root.click(button(root, "저장하고 돌아보기로"));
    await root.settle();
    expect(sent).toEqual([{ customerKey: "c1", bucketKey: "b1", version: 1, action: "result", result: "rejected", on: TODAY, reason: { category: "score", said: "" }, uploadIds: [] }]);

    await show(workCase("c1", "b1", 6, "lost", { version: 2 }));
    expect(text(root)).toContain("6/6 돌아보기");
    expect(text(root)).toContain("점수가 모자람 · 다시 신청하려면 아래에서 「다시 도전」을 누릅니다.");
    expect(text(root)).toContain("다음에 쓸 요령 *");
    expect(buttonsWith(root.tree, "다시 도전")).toHaveLength(1);
  });
});

describe("고객 답 단계에 끼운 물음과 인용", () => {
  const asked = viewRow({ stage: "guided", decision: null, decidedAt: null, suggestion: { kind: "link", key: "outcome:o1", outcome: unlinked() }, said: { on: "2026-12-12", quote: "서류만 되면 바로 하고 싶어요" } });

  it("틀의 파란 단추는 그대로 둔 채 물음에 「네」 하면 신청 기록을 잇는다", async () => {
    const sent = serve(journeyView(asked));
    const { root, reload } = await open(workCase("c1", "b1", 3, "guided", { version: 1 }));
    expect(text(root)).toContain("이 신청 기록이 이 정책의 것인가요?");
    expect(text(root)).toContain("“서류만 되면 바로 하고 싶어요”");
    expect(button(root, "저장하기").props["aria-disabled"]).toBe(true);
    await root.click(button(root, "네, 이 건입니다"));
    await root.settle();
    expect(sent).toEqual([{ customerKey: "c1", bucketKey: "b1", version: 1, action: "link-outcome", outcomeId: "o1" }]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("고객이 한 말은 보여 주기만 하고 답을 미리 고르지 않는다", async () => {
    serve(journeyView(asked));
    const { root } = await open(workCase("c1", "b1", 3, "guided", { version: 1 }));
    expect(["신청하기로 함", "생각해 봄", "신청 안 함", "전화를 안 받음"].map((name) => button(root, name).props["aria-pressed"])).toEqual([false, false, false, false]);
  });
});

describe("이 단계를 끝내지 않는 저장은 파란 단추를 바꾸지 않는다", () => {
  const call = { sourceKind: "tiro" as const, sourceId: "s1", at: new Date("2026-12-10T16:02:00+09:00"), calledOn: "2026-12-10", seconds: 240, quote: "접수 일정 이야기가 나옵니다" };
  const talk = history({ suggested: [call] });
  const attach = async (root: Root) => {
    await root.click(button(root, /^이 건의 기록/));
    await root.click(button(root, "이 정책에 붙이기"));
    await root.settle();
  };

  it("안내 단계에서 기록을 붙여도 「저장하고 고객 답으로」가 그대로다", async () => {
    const sent = serve(journeyView(viewRow({ stage: "found", decision: null, guidedAt: null })), undefined, talk);
    const { root, notify } = await open(workCase("c1", "b1", 2, "found", { version: 1 }));
    expect(buttonsWith(root.tree, "저장하고 고객 답으로")).toHaveLength(1);
    await attach(root);
    expect(sent).toEqual([{ customerKey: "c1", bucketKey: "b1", version: 1, action: "link", sourceKind: "tiro", sourceId: "s1" }]);
    expect(buttonsWith(root.tree, "저장하고 고객 답으로")).toHaveLength(1);
    expect(text(root)).not.toContain("오늘 할 일 보기");
    expect(notify).toHaveBeenCalledWith({ text: "가나다식품 「이 정책에 붙이기」 저장했어요" });
  });

  it("방금 끝낸 저장의 「되돌리기」는 기록을 붙인 뒤에도 남는다", async () => {
    serve(journeyView(), journeyView(viewRow({ stage: "applied", version: 2, appliedAt: new Date("2026-12-24T09:00:00+09:00"), outcome: outcomeView({ receiptNo: "A-12" }) })), talk);
    const { root, show } = await open(go());
    await change(root, input(root, byType("text")), "A-12");
    await root.click(button(root, "저장하고 결과로"));
    await root.settle();
    await show(workCase("c1", "b1", 5, "applied", { version: 2 }));
    const undos = () => buttonsWith(root.tree, /되돌리기$/).length;
    const [before, main] = [undos(), text(root).includes("오늘 할 일 보기")];
    expect(before).toBeGreaterThan(0);
    await attach(root);
    // 붙인 줄의 「되돌리기」 하나가 늘어난다.
    expect(undos()).toBe(before + 1);
    expect(text(root).includes("오늘 할 일 보기")).toBe(main);
  });

  it("신청 단계의 물음에 「아니요」 하면 닫았다고 알리고, 되돌리면 물음이 돌아온다", async () => {
    const asked = viewRow({ suggestion: { kind: "link", key: "outcome:o1", outcome: unlinked() } });
    const sent = serve(journeyView(asked), journeyView(viewRow()));
    const { root, notify } = await open(go());
    await change(root, input(root, byType("text")), "A-12");
    await root.click(button(root, "아니요"));
    await root.settle();
    expect(text(root)).toContain("이 기록으로는 다시 묻지 않습니다.");
    expect(text(root)).not.toContain("이 신청 기록이 이 정책의 것인가요?");
    // 적던 신청과 저장 단추는 그대로다.
    expect(input(root, byType("text"))?.props.value).toBe("A-12");
    expect(button(root, "저장하고 결과로").props["aria-disabled"]).not.toBe(true);
    expect(notify).toHaveBeenCalledWith({ text: "가나다식품 「확인 물음」 닫았어요", undo: expect.any(Function) });

    await root.click(findAll(root.tree, (n) => n.props["aria-label"] === "신청 기록 확인 되돌리기")[0]);
    await root.settle();
    expect(sent.at(-1)).toEqual({ customerKey: "c1", bucketKey: "b1", version: 1, action: "dismiss-suggestion", key: "outcome:o1", off: true });
    expect(text(root)).not.toContain("이 기록으로는 다시 묻지 않습니다.");
    expect(text(root)).toContain("이 신청 기록이 이 정책의 것인가요?");
  });
});

it("기록은 어느 단계에서나 같은 자리에 접힌 채 한 줄로 보인다", async () => {
  for (const item of [workCase("c1", "b1", 1, "found"), workCase("c1", "b1", 3, "guided"), go(), workCase("c1", "b1", 5, "applied")]) {
    serve(journeyView(), undefined, history({ lines: [eventLine()] }));
    const { root } = await open(item);
    expect(text(root)).toContain("이 건의 기록 1건 · 마지막 12/24 김담당");
  }
});

it("지난 단계를 다시 볼 때는 적는 칸을 끼우지 않는다", async () => {
  const sent = serve(journeyView(viewRow({ stage: "applied", outcome: outcomeView() })));
  const { root } = await open(workCase("c1", "b1", 5, "applied", { version: 1 }));
  await root.click(findAll(root.tree, (n) => n.tag === "button" && textOf(n).includes("서류와 신청"))[0]);
  await root.settle();
  expect(input(root, byType("text"))).toBeUndefined();
  expect(button(root, "저장하고 결과로")).toBeUndefined();
  expect(sent).toEqual([]);
});
