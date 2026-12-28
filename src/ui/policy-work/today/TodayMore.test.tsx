import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyDone } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import type { WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { calendarSideCounts } from "../work-calendar";
import { duties, duty, policy, state, TODAY, work } from "../work.fixture";
import { stubDesk, unstubDesk } from "./desk.fixture";
import { TodayScreen } from "./TodayScreen";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

beforeEach(stubDesk);
afterEach(unstubDesk);

const mount = async (over: Partial<WorkView> = {}) => {
  const root = mountTree(<TodayScreen view={viewOf(over)} />, { opaque: [Bench] });
  await root.settle();
  return root;
};
const labelled = (tree: HostNode, name: string) => findAll(tree, (node) => node.tag === "button" && node.props["aria-label"] === name);
/** 제목이 이 글자로 시작하는 접힘. 여닫는 것은 브라우저가 한다. */
const fold = (tree: HostNode, title: string) => find(tree, (node) => node.tag === "details" && textOf(node).startsWith(title))!;
const later = duty("d9", { customerKey: "c3", companyName: "바다물산", dueOn: "2026-12-28" });

describe("빠지는 줄이 없게", () => {
  it("할 일이 1,001줄이어도 자르지 않는다", async () => {
    const lines = Array.from({ length: 1001 }, (_, at) => duty(`m${at}`, { customerKey: `k${at}`, companyName: `회사${at}번` }));
    const root = await mount({ data: work({ duties: duties(lines) }) });
    const text = () => textOf(find(root.tree, (node) => node.props["aria-label"] === "오늘 할 차례")!);
    expect(text()).toContain("곳 더 보기");
    await root.click(buttonsWith(root.tree, /곳 더 보기$/)[0]);
    expect(lines.filter((line) => !text().includes(line.companyName)).map((line) => line.companyName)).toEqual([]);
  });

  it("뒤 날짜 할 일은 접어 두고, 그 일을 골라 들어오면 펴 둔다", async () => {
    const data = work({ duties: duties([duty("d1"), later]) });
    const shut = await mount({ data });
    expect(fold(shut.tree, "다음 7일에 할 일 1건").props.open).toBeUndefined();
    const opened = await mount({ data, state: state({ dutyId: "d9" }) });
    expect(textOf(find(opened.tree, (node) => node.props["aria-label"] === "지금 할 일")!)).toContain("바다물산");
    expect(fold(opened.tree, "다음 7일에 할 일 1건").props.open).toBe(true);
    expect(labelled(opened.tree, "바다물산 미리 하기")).toHaveLength(1);
  });

  it("차례가 안 된 정책은 까닭과 함께 두고, 캘린더의 「날짜 없음」과 같은 수다", async () => {
    const data = work({
      policies: [policy("p1"), policy("p2"), policy("p3", { applyEnd: "2026-12-20" }), policy("p4")],
      waiting: { c1: { ready: [0, 1, 2], materials: [3] } },
      duties: duties([duty("guide", { kind: "first_guide", bucketKey: "p2", policyTitle: "정책 p2" })]),
    });
    const go = vi.fn();
    const root = await mount({ data, go });
    expect(calendarSideCounts(viewOf({ data }).index, state(), TODAY)?.undated).toBe(1);
    expect(textOf(fold(root.tree, "아직 차례가 아닌 정책 1건"))).toContain("정책 p1 · 앞선 정책부터 안내합니다. 차례가 되면 나옵니다");
    await root.click(labelled(root.tree, "가나다식품 보기")[0]);
    expect(go).toHaveBeenLastCalledWith({ tab: "company", company: "c1", bucket: "p1", dutyId: null });
  });
});

describe("AI 가 맞는 정책을 확인하는 고객", () => {
  const TITLE = "AI가 맞는 정책을 확인하는 고객";

  it("안내할 일을 숨긴 고객을 「곧 할 일」에 남기고, 누르면 그 고객으로 간다", async () => {
    const go = vi.fn();
    const root = await mount({ go, data: work({ duties: duties([], { checking: [{ customerKey: "c1", ownerName: "김담당" }] }) }) });
    expect(textOf(fold(root.tree, `${TITLE} 1곳`))).toContain("AI가 맞는 정책을 확인하고 있습니다");
    await root.click(labelled(root.tree, "가나다식품 보기")[0]);
    expect(go).toHaveBeenLastCalledWith({ tab: "company", company: "c1", bucket: null, dutyId: null });
  });

  it("없으면 그 줄도 없고, 다른 담당의 고객은 고른 담당에서 세지 않는다", async () => {
    expect(fold((await mount()).tree, TITLE)).toBeUndefined();
    const data = work();
    const owner = data.companies.find((company) => company.customerKey === "c1")!.owner;
    const asked = { ...data, companies: [...data.companies, { ...data.companies[0]!, customerKey: "c8", companyName: "사아자상사", owner: "다른담당" }], duties: duties([], { checking: [{ customerKey: "c1", ownerName: "김담당" }, { customerKey: "c8", ownerName: "다른담당" }] }) };
    expect(textOf(fold((await mount({ data: asked, state: state({ owner }), viewer: { name: owner, manager: true } })).tree, TITLE))).not.toContain("사아자상사");
  });
});

describe("답할 팀채팅방", () => {
  const room = (id: string, waitedMinutes: number, customerKey = "c1") => ({ id, customerKey, companyName: "가나다식품", ownerName: "김담당", waitedMinutes, last: `마지막 말 ${id}` });

  it("한 고객사의 방 여럿은 가장 오래 기다린 한 줄이고, 누르면 그 고객의 방으로 간다", async () => {
    const go = vi.fn();
    const root = await mount({ go, rooms: { waiting: [room("r1", 30), room("r2", 180)], Panel: () => null } });
    expect(textOf(fold(root.tree, "답할 팀채팅방 1곳"))).toContain("3시간째 기다림 · 마지막 말 r2");
    expect(textOf(root.tree)).not.toContain("마지막 말 r1");
    await root.click(labelled(root.tree, "가나다식품 답하기")[0]);
    expect(go).toHaveBeenLastCalledWith({ tab: "rooms", company: "c1", dutyId: null });
  });

  it("고객 일이 남지 않았을 때, 한 일이 없으면 끝냈다고 말하지 않는다", async () => {
    const rooms: WorkView["rooms"] = { waiting: [room("r1", 30)], Panel: () => null };
    const none = textOf((await mount({ rooms, data: work({ duties: duties([]) }) })).tree);
    expect(none).toContain("오늘 할 고객 일은 없어요");
    expect(none).toContain("오늘 잡힌 일이 없어요");
    expect(none).not.toContain("끝냈어요");
    expect(none).not.toContain("0건 중");

    const done: DutyDone = { id: "d0", kind: "guide", customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", bucketKey: null, againOn: null, at: `${TODAY}T00:30:00.000Z`, undo: null };
    const tidy = duty("d-fill", { kind: "fill", reason: "no_date", bucketKey: "p1" });
    const go = vi.fn();
    const root = await mount({ go, rooms, data: work({ duties: duties([tidy], { doneToday: [done] }) }) });
    const some = textOf(root.tree);
    expect(some).toContain("오늘 할 일 1건을 다 끝냈어요");
    expect(some).toContain("고객이 답을 기다리는 팀채팅방이 1곳 있어요.");
    expect(some).toContain("다음 할 일은 12월 28일(월) 아침 9시에 여기에 나와요.");
    expect(some).toContain("다음 할 일로 잡아 둔 것");
    expect(some, "답을 기다리는 고객이 있다").not.toContain("빠진 고객이 한 곳도 없어요");
    expect(some).toContain("1건 중 1건 끝냄");
    // 답할 방이 먼저고, 정리할 기록은 그 옆에 남는다.
    const end = find(root.tree, (node) => node.props["aria-label"] === "오늘 할 일 끝")!;
    expect(findAll(end, (node) => node.tag === "button").map((node) => textOf(node))).toEqual(["팀채팅방 보기", "틈날 때 정리할 기록 1건 하기"]);
    await root.click(buttonsWith(end, "틈날 때 정리할 기록 1건 하기")[0]);
    expect(go).toHaveBeenLastCalledWith({ dutyId: "d-fill" });
  });

  it("목록의 맨 아래는 정리할 기록과 오늘 끝낸 일이다", async () => {
    const tidy = duty("d-fill", { kind: "fill", reason: "no_date", bucketKey: "p1" });
    const done: DutyDone = { id: "d0", kind: "guide", customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", bucketKey: null, againOn: null, at: `${TODAY}T00:30:00.000Z`, undo: null };
    const root = await mount({ rooms: { waiting: [room("r1", 30)], Panel: () => null }, data: work({ duties: duties([duty("d1"), later, tidy], { doneToday: [done] }) }) });
    const titles = findAll(root.tree, (node) => node.tag === "summary").map((node) => textOf(node));
    expect(titles.slice(-2)).toEqual([expect.stringContaining("틈날 때 정리할 기록 1건"), expect.stringContaining("오늘 끝낸 일 1건")]);
    expect(titles.slice(0, -2)).toEqual(expect.arrayContaining([expect.stringContaining("답할 팀채팅방 1곳"), expect.stringContaining("다음 7일에 할 일 1건")]));
  });

  it("방을 읽지 못하면 그렇게 말하고, 방을 읽은 앱이 다시 읽게 한다", async () => {
    const reload = vi.fn(async () => {});
    const retry = vi.fn();
    const root = await mount({ rooms: { waiting: null, Panel: () => null }, reload, retry });
    expect(textOf(root.tree)).toContain("답할 팀채팅방을 읽지 못했어요");
    await root.click(buttonsWith(root.tree, "다시 불러오기")[0]);
    expect(retry).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("미룬 일과 다시 도전하는 일", () => {
  const moved = (id: string, reason: string) => duty(id, { kind: "apply", group: "policy", reason, customerKey: id, companyName: `${id}상사`, bucketKey: "p1", dueOn: "2026-12-29" });
  const put = (id: string): DutyDone => ({ id, kind: "apply", customerKey: id, companyName: `${id}상사`, ownerName: "김담당", bucketKey: "p1", againOn: "2026-12-29", at: `${TODAY}T01:00:00.000Z`, undo: null }) as DutyDone;

  it("미루기만 했으면 다 끝냈다고 말하지 않는다", async () => {
    const root = await mount({ data: work({ duties: duties([moved("미룬", "asked_later")], { doneToday: [put("미룬")] }) }) });
    expect(textOf(root.tree)).not.toContain("다 끝냈");
    expect(textOf(root.tree)).toContain("오늘 할 일이 없어요");
  });

  it("몇 번째 도전인지 신청 카드에서 말한다. 처음이면 말하지 않는다", async () => {
    const apply = (attempt: number) => work({ policies: [policy("p1")], duties: duties([duty("a", { kind: "apply", group: "policy", reason: "apply_open_ended", bucketKey: "p1", attempt })]) });
    expect(textOf((await mount({ data: apply(2) })).tree)).toContain("이번이 2번째 도전이에요.");
    expect(textOf((await mount({ data: apply(1) })).tree)).not.toContain("번째 도전");
  });
});
