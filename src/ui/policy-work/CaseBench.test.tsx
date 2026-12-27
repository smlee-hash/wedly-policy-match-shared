import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KnowhowForWork } from "../../serve/policy-case/answer";
import type { WorkStage } from "../../serve/policy-work/stage";
import type { WorkCase, WorkPolicy } from "../../serve/policy-work/types";
import { KNOWHOW_ROW_NAME } from "../policy-case";
import { caseView, workData } from "../policy-case/test-data";
import { useSolvedFieldTarget } from "../policy-journey/review/solved-field";
import { buttonsWith, find, findAll, type HostNode, jsonResponse, mountTree, type Root, stubBrowser, textOf } from "../policy-deadline/test-kit";
import { CaseBench } from "./CaseBench";
import type { BenchProps, SlotProps, WorkView } from "./screen-types";
import { dutyText } from "./duty-text";
import { viewOf } from "./view.fixture";
import { createDrafts } from "./work-drafts";
import { duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));
// 지난 통화의 읽기는 LastCalls.test 가 본다. 여기의 fetch 흉내는 저장 통로만 받는다.
vi.mock("./LastCalls", () => ({ WithLastCalls: ({ children }: { children: unknown }) => children }));

afterEach(() => vi.unstubAllGlobals());

const ENDPOINTS = { work: "/api/work", journey: "/api/journey" };
const TARGET = { customerKey: "c1", bucketKey: "p1", version: 1 };
const AT_28 = "2026-12-28T09:00:00+09:00";

const line = duty("d1", { kind: "guide", reason: "guide_due", group: "start", bucketKey: "p1", dueOn: TODAY });
const at = (stage: WorkCase["stage"], over: Partial<WorkCase> = {}) => workCase("c1", "p1", stage, stage >= 3 ? "guided" : "found", over);

interface Setup {
  item?: WorkCase;
  applyEnd?: string | null;
  policyOver?: Partial<WorkPolicy>;
  view?: Partial<WorkView>;
  props?: Partial<Omit<BenchProps, "item">>;
}

function setup({ item = at(3), applyEnd = "2027-01-29", policyOver, view: viewOver, props: propsOver }: Setup = {}) {
  const reload = vi.fn(async () => {});
  const notify = vi.fn();
  const open = vi.fn();
  const go = vi.fn();
  // 진짜 화면처럼 보관함은 하나다.
  const drafts = createDrafts();
  const make = (next: WorkCase, more: Partial<Omit<BenchProps, "item">> = {}) => {
    const data = work({ policies: [policy("p1", { applyEnd, ...policyOver }), policy("p2")], cases: [next], duties: duties([line]) });
    const view = viewOf({ endpoints: ENDPOINTS, data, reload, notify, go, drafts, ...viewOver });
    return <CaseBench view={view} item={next} duty={line} done={null} after={{ left: 2, saved: 0, open }} nav={null} back={null} start={null} {...propsOver} {...more} />;
  };
  const root = mountTree(make(item));
  return { root, reload, notify, open, go, make, drafts };
}

function server(body: unknown = { success: true, data: { version: 2, eventIds: ["e1"] } }, status = 200) {
  const sent: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return jsonResponse(body, status);
  });
  vi.stubGlobal("fetch", fetch);
  return { sent, fetch };
}

const button = (root: Root, name: string | RegExp) => buttonsWith(root.tree, name)[0];
const step = (root: Root, label: string) => find(find(root.tree, (n) => n.tag === "nav")!, (n) => n.tag === "button" && textOf(n).includes(` ${label}`));
const text = (root: Root) => textOf(root.tree);
const textarea = (root: Root, placeholder?: string) => find(root.tree, (n) => n.tag === "textarea" && (!placeholder || String(n.props.placeholder ?? "").startsWith(placeholder)));
const dateInput = (root: Root) => find(root.tree, (n) => n.tag === "input" && n.props.type === "date");
const type = (root: Root, target: HostNode | undefined, value: string) => root.act(() => (target!.props.onChange as (e: unknown) => void)({ target: { value } }));
const primary = (root: Root) => findAll(root.tree, (n) => n.tag === "button" && String(n.props.className).includes("bg-wedly-accent "));

describe("먼저 할 고객 할 일", () => {
  const first = duty("first", { bucketKey: null, dueOn: TODAY });
  const opened = (lines: ReturnType<typeof duty>[], props: Setup["props"] = { duty: null }, state?: WorkView["state"]) => {
    const data = work({ policies: [policy("p1")], cases: [at(1)], duties: duties(lines) });
    return setup({ item: at(1), view: { data, index: viewOf({ data }).index, ...(state && { state }) }, props });
  };

  it("고객사 · 정책 탭에서 연 「찾음」 건은 그 고객의 먼저 할 일로 보낸다", async () => {
    const { root, go } = opened([first]);
    expect(button(root, "다음: 안내")).toBeUndefined();
    await root.click(button(root, "첫 연락 하기"));
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: "first" });
  });

  it("할 일에서 연 건이거나 「오늘 할 일」에 없는 할 일이면 이 정책을 그대로 이어 간다", () => {
    for (const { root } of [
      opened([first], { duty: line }),
      opened([]),
      opened([duty("far", { dueOn: "2027-01-15" })]),
      opened([first], { duty: null }, { ...viewOf().state, owner: "이담당" }),
      opened([duty("case", { kind: "guide", bucketKey: "p1" })]),
    ])
      expect(buttonsWith(root.tree, "다음: 안내")).toHaveLength(1);
  });
});

describe("단계별 저장 모양", () => {
  it("찾음의 「다음: 안내」는 저장 없이 넘어가고, 안내에서 guide 를 보낸다", async () => {
    const { sent, fetch } = server();
    const { root, notify, reload } = setup({ item: at(1) });

    await root.click(button(root, "다음: 안내"));
    expect(fetch).not.toHaveBeenCalled();
    expect(text(root)).toContain("누르면 「안내」로 남습니다.");

    await root.click(button(root, "저장하고 고객 답으로"));
    expect(sent).toEqual([{ ...TARGET, action: "guide" }]);
    expect(notify).toHaveBeenCalledWith({ text: "가나다식품 「안내」 저장했어요", undo: expect.any(Function) });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(text(root)).toContain("통화에서 이 정책을 안내했습니다.");
  });

  it("신청하기로 함은 decide go 와 메모를 보낸다", async () => {
    const { sent } = server();
    const { root } = setup();

    await root.click(button(root, "신청하기로 함"));
    await type(root, textarea(root, "예:"), " 서류는 금요일 ");
    await root.click(button(root, "저장하고 신청으로"));

    expect(sent).toEqual([{ ...TARGET, action: "decide", decision: "go", memo: "서류는 금요일" }]);
  });

  it.each([
    ["생각해 봄", { action: "decide", decision: "hold", followUpAt: AT_28 }],
    ["전화를 안 받음", { action: "later", kind: "missed", followUpAt: AT_28 }],
  ])("%s 은 다음 근무일이 채워진 채로 저장한다", async (answer, body) => {
    const { sent } = server();
    const { root } = setup();

    await root.click(button(root, answer));
    expect(dateInput(root)?.props.value).toBe("2026-12-28");
    await root.click(button(root, "저장하고 12/28에 다시 보기"));

    expect(sent).toEqual([{ ...TARGET, ...body }]);
    // 적는 칸은 접히고 저장한 줄과 「되돌리기」만 남는다.
    expect(button(root, "신청하기로 함")).toBeUndefined();
    expect(text(root)).toContain("단계는 그대로입니다.");
    expect(button(root, "되돌리기")?.tag).toBe("button");
  });

  it("신청 안 함은 이유를 골라야 하고, 고른 이름 그대로 보낸다", async () => {
    const { sent, fetch } = server();
    const { root } = setup();

    await root.click(button(root, "신청 안 함"));
    await root.click(button(root, "저장하고 끝내기"));
    expect(fetch).not.toHaveBeenCalled();
    expect(text(root)).toContain("이유를 골라 주세요.");

    await root.click(button(root, "고객이 따로 신청함"));
    await root.click(button(root, "저장하고 끝내기"));
    expect(sent).toEqual([{ ...TARGET, action: "decide", decision: "exclude", dismissReason: "고객이 따로 신청함" }]);
  });

  it("미루기는 later delay, 막혔어요는 later stuck 을 보낸다", async () => {
    const { sent } = server();
    const delayed = setup();
    await delayed.root.click(button(delayed.root, "미루기"));
    await delayed.root.click(button(delayed.root, /다음 근무일 오전/));
    expect(delayed.notify).toHaveBeenCalledWith({ text: "가나다식품 일을 12/28(월)로 미뤘어요", undo: expect.any(Function) });
    expect(text(delayed.root)).toContain("다시 볼 날입니다. 「고객 답」 단계는 그대로입니다.");
    expect(button(delayed.root, "신청하기로 함")).toBeUndefined();
    expect(button(delayed.root, "미루기")).toBeUndefined();
    expect(button(delayed.root, "다음 고객(남은 2건)")?.tag).toBe("button");

    const stuck = setup();
    await stuck.root.click(button(stuck.root, "막혔어요"));
    await stuck.root.click(button(stuck.root, "서류를 기다리는 중"));
    expect(text(stuck.root)).toContain("막힘");
    expect(textOf(find(stuck.root.tree, (n) => n.tag === "nav")!)).toContain("멈춤");

    expect(sent).toEqual([
      { ...TARGET, action: "later", kind: "delay", followUpAt: AT_28 },
      { ...TARGET, action: "later", kind: "stuck", why: "서류를 기다리는 중", followUpAt: AT_28 },
    ]);
  });

  it("방법을 모르겠음은 물어볼 글이 있어야 하고 memo 로 보낸다", async () => {
    const { sent, fetch } = server();
    const { root, notify } = setup();

    await root.click(button(root, "막혔어요"));
    await root.click(button(root, "방법을 모르겠음"));
    await root.click(button(root, "질문함에 넣기"));
    expect(fetch).not.toHaveBeenCalled();
    expect(text(root)).toContain("물어볼 글을 적어 주세요.");

    await type(root, textarea(root), "어느 서류부터 받나요");
    await root.click(button(root, "질문함에 넣기"));
    expect(sent).toEqual([{ ...TARGET, action: "later", kind: "stuck", why: "방법을 모르겠음", followUpAt: AT_28, memo: "어느 서류부터 받나요" }]);
    expect(notify.mock.calls[0]![0].text).toBe("가나다식품 질문을 강사 질문함에 넣었어요. 12/28(월)에 다시 봅니다");
    expect(text(root)).toContain("강사에게 물어봄");
  });
});

describe("저장의 안전", () => {
  it("두 번 눌러도 한 번만 보낸다", async () => {
    const { fetch } = server();
    const { root } = setup({ item: at(2) });
    const press = button(root, "저장하고 고객 답으로")!.props.onClick as () => void;

    await root.act(() => {
      press();
      press();
    });

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("실패하면 적은 값이 남고 까닭을 보인다", async () => {
    server({ success: false, error: { message: "잠시 뒤 다시 눌러 주세요." } }, 500);
    const { root, notify, reload } = setup();

    await root.click(button(root, "생각해 봄"));
    await type(root, textarea(root, "예:"), "다음 주에 연락");
    await root.click(button(root, /다시 보기$/));

    expect(text(root)).toContain("잠시 뒤 다시 눌러 주세요.");
    expect(textarea(root, "예:")?.props.value).toBe("다음 주에 연락");
    expect(button(root, "생각해 봄")?.props["aria-pressed"]).toBe(true);
    expect(button(root, "다시 불러오기")).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("409 는 서버 글과 「다시 불러오기」를 보인다", async () => {
    server({ success: false, error: { message: "다른 사람이 먼저 바꿨습니다." } }, 409);
    const { root, reload } = setup({ item: at(2) });

    await root.click(button(root, "저장하고 고객 답으로"));
    expect(text(root)).toContain("다른 사람이 먼저 바꿨습니다.");
    await root.click(button(root, "다시 불러오기"));

    expect(reload).toHaveBeenCalledTimes(1);
    expect(text(root)).not.toContain("다른 사람이 먼저 바꿨습니다.");
  });

  it.each([1, 2, 3, 4] as const)("저장 주소가 없으면 %i단계에 적는 칸과 저장 단추가 없다", (stage) => {
    const Slot = () => <p>신청 조각</p>;
    const { root } = setup({ item: at(stage), view: { endpoints: { work: "/api/work" }, slots: { stages: { 4: Slot } } } });

    expect(primary(root)).toHaveLength(0);
    expect(buttonsWith(root.tree, /저장|미루기|막혔어요|다음: 안내|안 받음|다시 열기|다음 고객/)).toHaveLength(0);
    expect(findAll(root.tree, (n) => n.tag === "input" || n.tag === "textarea")).toHaveLength(0);
    expect(text(root)).not.toContain("신청 조각");
    expect(text(root)).toContain("아직 안내하지 않았습니다");
  });
});

describe("저장 뒤", () => {
  it("그 건에 머물고 「다음 고객」이 되며, 이어서 적으면 저장 단추로 돌아온다. 되돌리기는 새 판 번호로 보낸다", async () => {
    const { sent } = server();
    const { root, open, notify, make } = setup({ item: at(2) });

    await root.click(button(root, "저장하고 고객 답으로"));
    await root.click(button(root, "다음 고객(남은 2건)"));
    expect(open).toHaveBeenCalledTimes(1);

    await root.act(() => root.update(make(at(3, { version: 2 }))));
    expect(button(root, "다음 고객(남은 2건)")?.tag).toBe("button");
    expect(primary(root)).toHaveLength(1);

    await root.click(button(root, "신청하기로 함"));
    expect(button(root, "저장하고 신청으로")?.tag).toBe("button");
    expect(button(root, "다음 고객(남은 2건)")).toBeUndefined();

    await root.click(button(root, "되돌리기"));
    expect(sent[1]).toEqual({ ...TARGET, version: 2, action: "undo", eventId: "e1" });
    expect(notify.mock.calls.at(-1)![0].text).toContain("되돌렸어요");
    expect(button(root, "되돌리기")).toBeUndefined();
    expect(button(root, "신청하기로 함")?.props["aria-pressed"]).toBe(true);
  });

  it("다시 읽기 전에 되돌려도 저장 뒤의 판 번호를 보낸다", async () => {
    const { sent } = server();
    const { root, notify } = setup({ item: at(2) });
    await root.click(button(root, "저장하고 고객 답으로"));
    await root.act(() => notify.mock.calls[0]![0].undo());
    expect(sent[1]).toEqual({ ...TARGET, version: 2, action: "undo", eventId: "e1" });
  });

  it("「생각해 봄」으로 둔 건은 열자마자 「다음 고객」이고 「다시 열기」로 적는다", async () => {
    const { root } = setup({ item: at(3, { place: "hold", followUpOn: "2027-01-05" }) });

    expect(button(root, "다음 고객(남은 2건)")?.tag).toBe("button");
    expect(button(root, "신청하기로 함")).toBeUndefined();
    await root.click(button(root, "다시 열기"));

    expect(text(root)).toContain("지난번에는 「생각해 봄」이었습니다.");
    expect(button(root, "저장하기")?.tag).toBe("button");
  });

  it("지난번에 전화를 안 받았으면 답을 고르기 전에 다시 전화하라고 말한다", () => {
    const missed = duty("d2", { kind: "answer", reason: "not_answered", bucketKey: "p1", facts: { missedOn: "2026-12-23" } });
    const data = work({ policies: [policy("p1")], cases: [at(3)], duties: duties([missed]) });
    const { root } = setup({ view: { data, index: viewOf({ data }).index }, props: { duty: missed } });

    expect(text(root)).toContain("지난번에는 전화를 안 받았습니다. 다시 전화한 뒤 답을 고르세요.");
    // 값이 없으면 안 받았다고 지어내지 않는다.
    const plain = text(setup().root);
    expect(plain).toContain("아직 답을 못 들었으면 전화부터 하세요.");
    expect(plain).not.toContain("전화를 안 받았습니다");
  });

  it("다른 건을 보고 돌아와도 적던 값이 남는다", async () => {
    const { root, make } = setup();
    await type(root, textarea(root, "예:"), "적던 글");

    await root.act(() => root.update(make(workCase("c2", "p1", 3, "guided"))));
    expect(textarea(root, "예:")?.props.value).toBe("");
    await root.act(() => root.update(make(at(3))));

    expect(textarea(root, "예:")?.props.value).toBe("적던 글");
  });
});

describe("단계 이동과 조각", () => {
  function Slot({ onMain }: SlotProps) {
    useEffect(() => {
      onMain({ label: "저장하고 결과로", on: true, why: "", busy: false, run: () => {} });
      return () => onMain(null);
    }, [onMain]);
    return <p>신청 조각</p>;
  }

  it("신청 전에는 결과를 적지 못하고 신청 기록으로 보낸다", async () => {
    const Result = () => <p>결과 조각</p>;
    const { root } = setup({ view: { slots: { stages: { 4: Slot, 5: Result } } } });

    await root.click(step(root, "결과"));
    expect(textOf(find(root.tree, (n) => n.props["data-tag"] === "gray")!)).toBe("아직 적을 수 없음");
    expect(text(root)).toContain("신청한 기록을 먼저 남겨 주세요.");
    expect(text(root)).not.toContain("결과 조각");

    await root.click(button(root, "신청 기록하러 가기"));
    expect(text(root)).toContain("신청 조각");
    expect(text(root)).toContain("적지 않은 단계는 「기록 없음」으로 남습니다.");
    expect(button(root, "저장하고 결과로")?.tag).toBe("button");

    // 조각이 내려가면 단추도 사라진다.
    await root.click(step(root, "돌아보기"));
    expect(button(root, "저장하고 결과로")).toBeUndefined();
  });

  describe("맨 위 확인 띠와 고객이 한 말", () => {
    const Top = ({ onSaved, onMain }: SlotProps) => {
      useEffect(() => onMain({ label: "띠의 단추", on: true, why: "", busy: false, run: () => {} }), [onMain]);
      return (
        <button type="button" onClick={() => onSaved({ text: "신청 기록을 이 정책에 남겼어요", undo: undone })}>
          네, 이 정책입니다
        </button>
      );
    };
    const undone = vi.fn();
    const Quote = () => <p>12/22 통화에서 고객이 한 말</p>;
    const slots = { top: Top, quote: Quote };

    it("띠는 지금 단계가 1~3일 때만, 고객이 한 말은 답을 적는 칸에만 보인다", async () => {
      const seen = (stage: WorkStage) => {
        const { root } = setup({ item: at(stage), view: { slots } });
        return [buttonsWith(root.tree, "네, 이 정책입니다").length, text(root).includes("고객이 한 말")];
      };
      expect([1, 2, 3, 4, 5, 6].map((stage) => seen(stage as WorkStage))).toEqual([[1, false], [1, false], [1, true], [0, false], [0, false], [0, false]]);

      const { root } = setup({ view: { slots } });
      await root.click(step(root, "안내"));
      expect(button(root, "네, 이 정책입니다")).toBeUndefined();
    });

    it("띠에서 저장한 뒤 새 판을 다 읽을 때까지는 이 단계를 저장하지 못한다", async () => {
      let read!: () => void;
      const reload = () => new Promise<void>((resolve) => (read = resolve));
      const { root } = setup({ item: at(2), view: { slots, reload } });
      const busy = () => primary(root).map((node) => node.props.disabled === true || node.props["aria-disabled"] === true);
      expect(busy()).toEqual([false]);

      await root.click(button(root, "네, 이 정책입니다"));
      expect(busy()).toEqual([true]);
      await root.act(() => read());
      expect(busy()).toEqual([false]);
    });

    it("띠에서 저장하면 알리고 다시 읽되, 파란 단추와 적던 답은 그대로다", async () => {
      const { root, notify, reload, go } = setup({ view: { slots } });
      await root.click(button(root, "신청하기로 함"));
      const before = primary(root).map(textOf);

      await root.click(button(root, "네, 이 정책입니다"));

      expect(notify).toHaveBeenCalledWith({ text: "신청 기록을 이 정책에 남겼어요", undo: expect.any(Function) });
      expect(reload).toHaveBeenCalledTimes(1);
      expect(primary(root).map(textOf)).toEqual(before);
      expect(before.join()).not.toContain("띠의 단추");
      expect(button(root, "신청하기로 함")?.props["aria-pressed"]).toBe(true);

      await root.act(() => notify.mock.calls[0]![0].undo());
      expect(undone).toHaveBeenCalledOnce();
      expect(go).toHaveBeenCalledWith(expect.objectContaining({ tab: "today" }));
    });
  });

  it("조각에 고객사 목록 열기와, 다 읽으면 풀리는 다시 읽기를 넘긴다", async () => {
    let slot!: SlotProps;
    const Catch = (props: SlotProps) => {
      slot = props;
      return <p>신청 조각</p>;
    };
    const openList = vi.fn();
    const { reload } = setup({ item: at(4), view: { openList, slots: { stages: { 4: Catch } } } });
    slot.onOpenList!();
    expect(openList).toHaveBeenCalledOnce();
    void slot.onReload();
    expect(reload).toHaveBeenCalledOnce();

    setup({ item: at(4), view: { slots: { stages: { 4: Catch } } } });
    expect(slot.onOpenList).toBeUndefined();
  });

  it("지난 단계에는 적는 칸이 없고 「지금 단계 보기」로 돌아온다", async () => {
    const { root } = setup();

    await root.click(step(root, "안내"));
    expect(text(root)).toContain("전화해서 이 정책을 알려 주세요");
    expect(button(root, "전화를 안 받음")).toBeUndefined();
    await root.click(button(root, "지금 단계 보기"));

    expect(text(root)).toContain("고객이 어떻게 답했나요?");
  });

  it("지난 「안내」에도 전화를 안 받았을 때 할 일을 적고, 한 일 한 줄과 선으로 나눈다", async () => {
    const { root } = setup();

    await root.click(step(root, "안내"));
    expect(text(root)).toContain("고객이 안 받았으면 「전화를 안 받음」을 누릅니다.");
    const info = findAll(root.tree, (n) => n.tag === "div" && String(n.props.className).includes("justify-items-start") && textOf(n).includes("신청 마감")).at(-1);
    expect(String(info?.props.className)).toContain("border-t");
  });

  it("지금 「안내」 단계에는 위에 한 일 줄이 없어 선을 더 긋지 않는다", () => {
    const { root } = setup({ item: at(2) });
    const info = findAll(root.tree, (n) => n.tag === "div" && String(n.props.className).includes("justify-items-start") && textOf(n).includes("신청 마감")).at(-1);
    expect(String(info?.props.className)).not.toContain("border-t");
  });
});

describe("이을 신청이 있는 「찾음」", () => {
  const link = (bucketKey: string) => duty("k1", { kind: "link", bucketKey, dueOn: TODAY });
  const opened = (bucketKey: string, slots: WorkView["slots"]) => {
    const data = work({ policies: [policy("p1"), policy("p2")], cases: [at(1)], duties: duties([line, link(bucketKey)]) });
    return text(setup({ item: at(1), view: { data, index: viewOf({ data }).index, slots } }).root);
  };
  const Ask = () => <p>이 신청이 이 정책인가요?</p>;

  it("물음 조각이 있으면 먼저 답하라고 적는다", () => {
    expect(opened("p1", { top: Ask })).toContain("위 물음에 먼저 답해 주세요.");
  });

  it("물음이 화면에 없거나 다른 정책의 일이면 적지 않는다", () => {
    expect(opened("p1", {})).not.toContain("위 물음에 먼저 답해 주세요.");
    expect(opened("p2", { top: Ask })).not.toContain("위 물음에 먼저 답해 주세요.");
  });
});

describe("저장한 뒤 다시 읽기가 실패한 건", () => {
  it("「다시 불러오기」로 다시 읽고 저장은 다시 보내지 않는다", async () => {
    const { fetch } = server();
    const { root, reload } = setup({ item: at(2), view: { stale: true } });

    await root.click(button(root, "저장하고 고객 답으로"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(text(root)).toContain("저장은 됐습니다. 화면을 새로 읽지 못했습니다.");
    expect(buttonsWith(root.tree, /^다음 고객/)).toHaveLength(0);

    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("저장한 적이 없으면 옛 자료여도 하던 일을 그대로 할 수 있다", () => {
    const { root } = setup({ item: at(2), view: { stale: true } });
    expect(buttonsWith(root.tree, /^저장하고 고객 답으로/)).toHaveLength(1);
    expect(text(root)).not.toContain("저장은 됐습니다.");
  });
});

describe("「해야 할 일」 머리 줄", () => {
  const head = (root: Root) => findAll(root.tree, (n) => n.tag === "div" && String(n.props.className).includes("border-y") && textOf(n).includes("해야 할 일")).at(-1);

  it("늘 있고, 까닭과 기한과 「막혔어요」는 지금 단계를 볼 때만 같은 줄에 붙는다", async () => {
    const { root } = setup();
    expect(textOf(head(root)!)).toContain(dutyText(line, TODAY).why);
    expect(buttonsWith(head(root)!, "막혔어요")).toHaveLength(1);

    await root.click(step(root, "안내"));
    expect(textOf(head(root)!)).toBe("해야 할 일");
  });

  it("할 일을 못 읽었어도 머리 줄은 남고, 다시 불러오게 한다", async () => {
    const data = work({ policies: [policy("p1"), policy("p2")], cases: [at(3)], duties: null });
    const { root, reload } = setup({ view: { data }, props: { duty: null } });
    expect(textOf(head(root)!)).toBe("해야 할 일");
    expect(text(root)).toContain("할 일을 읽지 못했습니다.");
    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("미루기 날짜 제한", () => {
  it("신청 마감 전 마지막 근무일을 넘는 날은 저장하지 못한다", async () => {
    const { fetch } = server();
    const { root } = setup({ applyEnd: "2026-12-30" });

    await root.click(button(root, "미루기"));
    expect(button(root, /그다음 월요일/)?.props.disabled).toBe(true);
    await root.click(button(root, /날짜 고르기/));
    await type(root, dateInput(root), "2026-12-31");
    await root.click(button(root, "이 날로 미루기"));
    expect(text(root)).toContain("신청 마감이 12월 30일이라 12/29(화)까지만 고를 수 있습니다.");

    await root.click(button(root, "미루기"));
    await root.click(button(root, "생각해 봄"));
    await type(root, dateInput(root), "2026-12-31");
    expect(button(root, "저장하기")?.props["aria-disabled"]).toBe(true);
    await root.click(button(root, "저장하기"));

    expect(fetch).not.toHaveBeenCalled();
  });

  it("미룰 날이 없으면 「미루기」와 「막혔어요」가 없다", () => {
    const { root } = setup({ applyEnd: "2026-12-28" });

    expect(button(root, "미루기")).toBeUndefined();
    expect(button(root, "막혔어요")).toBeUndefined();
  });
});

describe("목록에서 연 것", () => {
  it("「미루기」로 열면 미루기 칸이 펴지고, 「기록하기」로 열면 첫 칸으로 간다", async () => {
    const delayed = setup({ props: { start: { kind: "delay", at: 1 } } });
    await delayed.root.settle();
    expect(text(delayed.root)).toContain("언제 다시 볼까요?");

    const focus = vi.fn();
    const { root, make } = setup();
    const form = find(root.tree, (n) => !!n.props.ref)!;
    (form.props.ref as { current: unknown }).current = { querySelector: () => ({ focus }) };
    await root.act(() => root.update(make(at(3), { start: { kind: "record", at: 1 } })));
    await root.act(() => root.update(make(at(3), { start: { kind: "record", at: 1 } })));
    expect(focus).toHaveBeenCalledTimes(1);
    await root.act(() => root.update(make(at(3), { start: { kind: "record", at: 2 } })));

    expect(focus).toHaveBeenCalledTimes(2);
  });
});

describe("이 단계로 되돌리기", () => {
  it("지난 단계에서 누르면 그 단계부터 다시 적고, 되돌리면 원래 단계로 간다", async () => {
    const { sent } = server();
    const { root, notify, make } = setup();
    expect(button(root, "이 단계로 되돌리기")).toBeUndefined();

    await root.click(step(root, "안내"));
    expect(text(root)).toContain("적은 기록은 지워지지 않습니다.");
    await root.click(button(root, "이 단계로 되돌리기"));
    expect(sent[0]).toMatchObject({ action: "rewind", to: "found", version: 1 });
    expect(notify.mock.calls[0]![0].text).toContain("「안내」 단계로 되돌렸어요");

    await root.act(() => root.update(make(at(2, { version: 2 }))));
    expect(text(root)).toContain("「안내」부터 다시 적습니다. 앞서 적은 기록은 그대로 있습니다.");
    expect(button(root, "저장하고 고객 답으로")!.props["aria-disabled"]).toBe(undefined);

    await root.act(() => notify.mock.calls[0]![0].undo());
    expect(sent[1]).toMatchObject({ action: "undo", eventId: "e1", version: 2 });
  });

  it.each([
    ["고객 답", "guided"],
    ["신청", "decided"],
  ] as const)("「%s」 단계는 %s 로 되돌린다", async (label, to) => {
    const { sent } = server();
    const { root } = setup({ item: at(5) });
    await root.click(step(root, label));
    await root.click(button(root, "이 단계로 되돌리기"));
    expect(sent[0]).toMatchObject({ action: "rewind", to });
  });

  it.each([
    ["결과가 난 건", { result: "approved" }],
    ["끝난 건", { finished: true }],
  ] as const)("%s에는 없다", async (_, over) => {
    const { root } = setup({ item: at(5, over as Partial<WorkCase>) });
    await root.click(step(root, "안내"));
    expect(button(root, "이 단계로 되돌리기")).toBeUndefined();
  });
});

describe("되돌리기", () => {
  it("화면이 그 뒤에 읽은 판 번호가 아니라 그 저장이 만든 판 번호를 보낸다", async () => {
    const { sent } = server();
    const { root, notify, make } = setup({ item: at(2) });
    await root.click(button(root, "저장하고 고객 답으로"));
    await root.act(() => root.update(make(at(3, { version: 5 }))));

    await root.act(() => notify.mock.calls[0]![0].undo());

    expect(sent[1]).toMatchObject({ action: "undo", version: 2 });
  });

  it("저장하면 적던 답을 비우고, 되돌리면 되살린다", async () => {
    server();
    const { root, notify, drafts } = setup();
    await root.click(button(root, "신청하기로 함"));
    await type(root, textarea(root, "예:"), "서류는 금요일");
    await root.click(button(root, "저장하고 신청으로"));
    expect(drafts.get("case:c1|p1")).toBeUndefined();

    await root.act(() => notify.mock.calls[0]![0].undo());

    expect(drafts.get("case:c1|p1")).toMatchObject({ draft: { answer: "go", memo: "서류는 금요일" } });
    expect(textarea(root, "예:")?.props.value).toBe("서류는 금요일");
  });

  it.each([
    ["today", { tab: "today", dutyId: "d1" }],
    ["company", { tab: "company", company: "c1", bucket: "p1" }],
  ] as const)("「%s」 탭에서 저장한 것을 되돌리면 원래 건을 다시 연다", async (tab, where) => {
    server();
    const { root, notify, go } = setup({ item: at(2), view: { state: state({ tab }) } });
    await root.click(button(root, "저장하고 고객 답으로"));
    expect(go).not.toHaveBeenCalled();

    await root.act(() => notify.mock.calls[0]![0].undo());

    expect(go).toHaveBeenCalledWith(where);
  });

  it("되돌리지 못하면 옮기지 않는다", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { version: 2, eventIds: ["e1"] } }))
      .mockResolvedValueOnce(jsonResponse({ success: false, error: { message: "다른 사람이 먼저 바꿨습니다." } }, 409));
    vi.stubGlobal("fetch", fetch);
    const { root, notify, go } = setup({ item: at(2) });
    await root.click(button(root, "저장하고 고객 답으로"));

    await root.act(() => notify.mock.calls[0]![0].undo());

    expect(go).not.toHaveBeenCalled();
    expect(notify.mock.calls.at(-1)![0]).toMatchObject({ tone: "error" });
  });
});

describe("적던 글 보관", () => {
  it("막힌 이유에 적던 글은 칸을 닫아도 남고, 저장하면 비운다", async () => {
    server();
    const { root, drafts } = setup();
    await root.click(button(root, "막혔어요"));
    expect(find(root.tree, (n) => n.props["aria-label"] === "막힌 이유")?.props.role).toBe("group");
    await root.click(button(root, "방법을 모르겠음"));
    await type(root, textarea(root), "어느 서류부터 받나요");
    await root.click(button(root, "막혔어요"));
    await root.click(button(root, "막혔어요"));
    expect(textarea(root)?.props.value).toBe("어느 서류부터 받나요");

    await root.click(button(root, "질문함에 넣기"));

    expect(drafts.get("stuck:c1|p1")).toBeUndefined();
  });
});

describe("단계 도움 접기", () => {
  const TITLE = "「고객 답」 단계가 처음이라면";
  const memory = () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => kept.set(key, value),
        removeItem: (key: string) => kept.delete(key),
      },
    });
    return kept;
  };
  const opened = async (name = "김담당") => {
    const made = setup({ view: { viewer: { name, manager: false } } });
    await made.root.settle();
    return made.root;
  };

  it("처음에는 펼쳐 있고, 접은 것은 사람마다 이 기기에 기억한다", async () => {
    const kept = memory();
    const first = await opened();
    expect(text(first)).toContain(TITLE);

    await first.click(button(first, /단계 도움/));
    expect(text(first)).not.toContain(TITLE);
    expect(kept.get("policy-work:help-closed:김담당")).toBe("1");
    expect(text(await opened())).not.toContain(TITLE);
    expect(text(await opened("이담당"))).toContain(TITLE);
  });

  it("저장 자리를 못 써도 펼친 채로 뜨고 접힌다", async () => {
    vi.stubGlobal("window", {
      get localStorage(): never {
        throw new Error("막힘");
      },
    });
    const root = await opened();
    expect(text(root)).toContain(TITLE);

    await root.click(button(root, /단계 도움/));

    expect(text(root)).not.toContain(TITLE);
  });
});

describe("단계 칸 글", () => {
  const ask = { factKey: "biz", label: "사업자등록증", doc: "사업자등록증", ask: "", policyCount: 1, got: false };

  it("자료가 모자란 「찾음」 건은 받을 자료를 보이고, 맞는 건은 신청할 수 있다고 말한다", () => {
    const item = at(1, { fit: "need-materials" });
    const data = work({ policies: [policy("p1")], cases: [item], duties: duties([duty("m", { kind: "docs", bucketKey: "p1", asks: [ask] })]) });
    const short = text(setup({ item, view: { data }, props: { duty: null } }).root);
    expect(short).toContain("이 자료를 받으면 정해집니다");
    expect(short).toContain("받을 자료 1개");
    expect(short).toContain("사업자등록증");
    expect(short).not.toContain("공고");

    const fine = text(setup({ item: at(1) }).root);
    expect(fine).toContain("신청할 수 있습니다");
    expect(fine).toContain("조건은 AI가 모두 확인했습니다.");
    expect(fine).not.toContain("받을 자료");
  });

  it("지난 단계의 한 일에는 아는 날짜를 붙이고, 모르면 붙이지 않는다", async () => {
    const { root } = setup({ item: at(3, { since: "2026-12-22" }) });
    await root.click(step(root, "안내"));
    expect(text(root)).toContain("12/22(화)통화에서 이 정책을 안내했습니다.");

    await root.click(step(root, "찾음"));
    expect(text(root)).not.toContain("12/22(화)");
  });

  it("「결과」 칸 위의 「신청함」 줄은 조각이 그린다 — 여기서 겹쳐 적지 않는다", () => {
    const Result = () => <p>결과 조각</p>;
    const { root } = setup({ item: at(5, { place: "applied", since: "2026-12-22" }), view: { slots: { stages: { 5: Result } } } });

    expect(text(root)).toContain("결과 조각");
    expect(text(root)).not.toContain("결과 통보를 받으면");
  });

  it("「돌아보기」에서 다시 도전하면 몇 번째인지 남기고, 되돌리면 원래 건을 연다", async () => {
    const undo = vi.fn();
    const Review = ({ onSaved }: SlotProps) => (
      <button type="button" onClick={() => onSaved({ text: "다시 도전해요", undo })}>
        다시 도전
      </button>
    );
    const { root, make, go } = setup({ item: at(6, { place: "lost" }), view: { slots: { stages: { 6: Review } } } });
    await root.click(button(root, "다시 도전"));
    await root.act(() => root.update(make(at(4, { attempt: 2, version: 2, place: "go" }))));
    expect(text(root)).toContain("2번째 도전");

    await root.click(button(root, "되돌리기"));

    expect(undo).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: "d1" });
  });
});

describe("저장 뒤 안내 글", () => {
  const held = at(3, { place: "hold", followUpOn: "2027-01-05" });
  const left = [duty("x", { customerKey: "c2", bucketKey: "p1" }), duty("y", { customerKey: "c2" })];
  const done = (id: string, bucketKey: string | null) => ({ id, kind: "docs", customerKey: "c2", companyName: "라마바테크", ownerName: "김담당", bucketKey, againOn: null, undo: null, at: AT_28 });
  const view = (saved: ReturnType<typeof done>[]) => ({ data: work({ policies: [policy("p1")], cases: [held], duties: duties(left, { doneToday: saved }) }) });

  it("남은 건이 모두 오늘 한 번 저장한 건이면 그렇게 말한다", () => {
    const all = text(setup({ item: held, view: view([done("a", "p1"), done("b", null)]) }).root);
    expect(all).toContain("한 번씩 다 저장했어요. 이어서 할 일이 남은 곳입니다.");

    const some = text(setup({ item: held, view: view([done("a", "p1")]) }).root);
    expect(some).not.toContain("한 번씩 다 저장했어요.");
    expect(some).toContain("이 건은 1/5에 다시 나옵니다.");
  });
});

describe("좁은 화면", () => {
  it("단계 막대가 맨 위이고, 고객사 아래에 정책을 적고, 정책 고르기는 적는 칸 아래다", () => {
    const narrow = text(setup({ view: { wide: false } }).root);

    expect(narrow.indexOf("3/6")).toBeLessThan(narrow.indexOf("가나다식품"));
    expect(narrow).toContain("정책 p1신청 마감 1/29");
    expect(narrow.lastIndexOf("정책 p1")).toBeGreaterThan(narrow.indexOf("고객이 어떻게 답했나요?"));

    const broad = text(setup().root);
    expect(broad.indexOf("가나다식품")).toBeLessThan(broad.indexOf("3/6"));
    expect(broad).not.toContain("정책 p1신청 마감");
  });
});

describe("노하우 조각", () => {
  const ONE = workData({ cases: [caseView("a")] });
  const TAKEN = "참고한 방법: a 푼 글";

  function knowhowServer(data: KnowhowForWork, status: number) {
    const posted: Record<string, unknown>[] = [];
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return jsonResponse({ success: status === 200, data }, status);
      posted.push(JSON.parse(String(init.body)));
      return jsonResponse({ success: true, data: { recorded: true } });
    });
    vi.stubGlobal("fetch", fetch);
    return { posted, fetch };
  }

  async function opened(over: Setup = {}, data: KnowhowForWork = ONE, status = 200) {
    stubBrowser();
    const server = knowhowServer(data, status);
    const made = setup({ ...over, view: { endpoints: { ...ENDPOINTS, knowhow: "/api/knowhow" }, ...over.view } });
    await made.root.settle();
    return { ...made, ...server };
  }

  const row = (root: Root) => find(root.tree, (n) => n.tag === "button" && n.props["aria-label"] === KNOWHOW_ROW_NAME);
  const folded = (root: Root) => find(root.tree, (n) => n.props.hidden === true && !!find(n, (kid) => kid.tag === "section" && kid.props["aria-label"] === KNOWHOW_ROW_NAME));
  const link = (root: Root, words: string) => find(root.tree, (n) => n.tag === "a" && textOf(n) === words);
  const memo = (root: Root) => textarea(root, "예:")?.props.value;

  it("주소가 없으면 부르지도, 접는 줄을 그리지도 않는다", async () => {
    stubBrowser();
    const { fetch } = knowhowServer(ONE, 200);
    const { root } = setup();
    await root.settle();

    expect(row(root)).toBeUndefined();
    expect(text(root)).not.toContain("비슷한 사례");
    // 단계 도움을 접었다 펴도 남길 곳이 없다.
    await root.click(button(root, /단계 도움/));
    await root.click(button(root, /단계 도움/));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("처음에는 접힌 채 붙어 있고, 펼치면 보인다", async () => {
    const { root, posted } = await opened();
    expect(textOf(row(root)!)).toBe("비슷한 사례 1건펼치기");
    expect(row(root)?.props["aria-expanded"]).toBe(false);
    expect(folded(root)?.props.hidden).toBe(true);
    expect(posted.map((body) => body.action)).toEqual(["seen"]);

    await root.click(row(root));

    expect(folded(root)).toBeUndefined();
    expect(posted.map((body) => body.action)).toEqual(["seen", "opened"]);
  });

  it("지금 할 일 → 단계 도움 → 비슷한 사례 → 기록 조각 순서다. 기록 줄은 조각이 스스로 그린다", async () => {
    const { root } = await opened({ view: { slots: { log: () => <p>기록 조각</p> } } });
    const body = text(root);
    const spots = ["고객이 어떻게 답했나요?", "단계 도움", "비슷한 사례 1건", "기록 조각"].map((words) => body.indexOf(words));

    expect(spots[0]).toBeGreaterThan(-1);
    expect(spots).toEqual([...spots].sort((a, b) => a - b));
  });

  it("「푼 방법 가져오기」는 적던 메모 뒤에 붙이고, 되돌리면 그 글만 뺀다", async () => {
    const { root, posted } = await opened();
    await type(root, textarea(root, "예:"), "서류는 금요일");

    await root.click(button(root, "푼 방법 가져오기"));
    expect(memo(root)).toBe(`서류는 금요일\n${TAKEN}`);
    expect(posted.map((body) => body.action)).toContain("taken");

    await root.click(button(root, "되돌리기"));
    expect(memo(root)).toBe("서류는 금요일");
  });

  it("붙인 글을 사람이 고쳤으면 되돌리기는 아무것도 빼지 않는다", async () => {
    const { root } = await opened();
    await root.click(button(root, "푼 방법 가져오기"));
    expect(memo(root)).toBe(TAKEN);
    await type(root, textarea(root, "예:"), `${TAKEN} (고침)`);

    await root.click(button(root, "되돌리기"));

    expect(memo(root)).toBe(`${TAKEN} (고침)`);
    expect(text(root)).toContain("글을 빼지 못했습니다. 「메모」 칸에서 직접 지워 주세요.");
  });

  // 줄 바꿈 한 자와 붙는 글 13자 — 적던 메모가 486자까지면 500자다.
  it.each([
    [486, true],
    [487, false],
  ])("적던 메모가 %i자면 붙임은 %s", async (length, added) => {
    const { root, posted } = await opened();
    const typed = "가".repeat(length);
    await type(root, textarea(root, "예:"), typed);

    await root.click(button(root, "푼 방법 가져오기"));

    expect(memo(root)).toBe(added ? `${typed}\n${TAKEN}` : typed);
    expect(text(root).includes("붙이지 못했습니다. 「메모」 칸에 직접 적어 주세요.")).toBe(!added);
    expect(posted.some((body) => body.action === "taken")).toBe(added);
  });

  it("6단계에서는 조각이 띄운 「어떻게 풀었나요」 칸에 붙인다", async () => {
    const got: string[] = [];
    const Review = ({ item }: SlotProps) => {
      useSolvedFieldTarget(item.id, ({ text: solution }) => {
        got.push(solution);
        return true;
      });
      return <p>돌아보기 조각</p>;
    };
    const { root } = await opened({ item: at(6), view: { slots: { stages: { 6: Review } } } });

    await root.click(button(root, "푼 방법 가져오기"));

    expect(got).toEqual([TAKEN]);
    root.unmount();
    // 조각이 사라지면 붙일 칸도 사라진다 — 남으면 다음 건에 엉뚱하게 붙는다.
    const again = await opened({ item: at(4, { place: "go" }) });
    expect(button(again.root, "푼 방법 가져오기")).toBeUndefined();
  });

  it("고객사 정보가 나중에 들어와도 떠 있던 작업판이 이어서 그려진다", async () => {
    const lost = { ...at(6), customerKey: "b:0" };
    const { root, make } = setup({ item: lost });
    expect(text(root)).toContain("고객사 · 정책 정보를 읽지 못했습니다.");

    await root.update(make(at(6)));

    expect(text(root)).not.toContain("정보를 읽지 못했습니다");
  });

  it("메모 칸이 없는 단계에는 가져오기 단추가 없다", async () => {
    const { root } = await opened({ item: at(4, { place: "go" }) });
    expect(text(root)).toContain("a 푼 글");
    expect(button(root, "푼 방법 가져오기")).toBeUndefined();
  });

  it("「옛 건에 돌아보기 남기기」는 관리자에게만 있고, 자료 주소를 넘기지 않으면 자료 길도 없다", async () => {
    const empty = workData();
    const manager = await opened({ view: { viewer: { name: "김담당", manager: true } } }, empty);
    expect(String(link(manager.root, "옛 건에 돌아보기 남기기")?.props.href)).toContain("filter=no-review");

    const member = await opened({}, empty);
    expect(text(member.root)).toContain("아직 이 정책의 사례가 없습니다");
    expect(link(member.root, "옛 건에 돌아보기 남기기")).toBeUndefined();
    expect(link(member.root, "이 정책 자료 열기")).toBeUndefined();

    const documented = await opened({ view: { policyDocHref: (bucket) => `/docs?policy=${bucket}` } }, empty);
    expect(link(documented.root, "이 정책 자료 열기")?.props.href).toBe("/docs?policy=p1");
  });

  it("「사례 더 보기」는 그 정책의 사례를 펼친 채로 연다", async () => {
    const { root, go } = await opened({}, workData({ cases: [caseView("a")], more: 4 }));
    const more = link(root, "사례 더 보기 · 4건");
    expect(String(more?.props.href)).toContain("cases=open");

    await root.click(more);

    expect(go).toHaveBeenCalledWith(expect.objectContaining({ tab: "policy", bucket: "p1", openCases: true, company: null, dutyId: null }), "replace");
  });

  it("읽지 못하면 빈 목록이 아니라 읽지 못했다고 한다", async () => {
    const { root } = await opened({}, ONE, 500);
    expect(textOf(row(root)!)).toContain("불러오지 못함");
    expect(text(root)).toContain("사례를 불러오지 못했습니다");
    expect(text(root)).not.toContain("아직 이 정책의 사례가 없습니다");
  });

  it("처음부터 펼쳐 있는 단계 도움은 세지 않고, 접었다 다시 펴면 남긴다", async () => {
    const { root, posted } = await opened({}, workData());
    const helps = () => posted.filter((body) => body.action === "help");

    await root.click(button(root, /단계 도움/));
    expect(helps()).toEqual([]);

    await root.click(button(root, /단계 도움/));
    expect(helps()).toEqual([{ action: "help", bucket: "p1", customer: "c1", stage: "decided" }]);
  });

  it("「돌아보기」 단계의 도움 기록에는 단계를 싣지 않는다", async () => {
    const { root, posted } = await opened({ item: at(6, { place: "lost" }) }, workData());

    await root.click(button(root, /단계 도움/));
    await root.click(button(root, /단계 도움/));

    expect(posted.filter((body) => body.action === "help")).toEqual([{ action: "help", bucket: "p1", customer: "c1" }]);
  });
});

describe("끼운 조각의 저장과 알림", () => {
  it.each([
    [undefined, "다음 고객(남은 2건)"],
    [true, "저장하고 결과로"],
  ])("조각이 저장 뒤 스스로 되돌렸는지(undone=%s)에 따라 아래 단추는 %s", async (undone, label) => {
    function Slot({ onMain, onSaved }: SlotProps) {
      useEffect(() => {
        onMain({ label: "저장하고 결과로", on: true, why: "", busy: false, run: () => onSaved({ text: "저장했어요", undone }) });
        return () => onMain(null);
      }, [onMain]);
      return <p>신청 조각</p>;
    }
    const { root } = setup({ item: at(4, { place: "go" }), view: { slots: { stages: { 4: Slot } } } });
    await root.settle();

    await root.click(button(root, "저장하고 결과로"));

    expect(primary(root).map((node) => textOf(node))).toEqual([label]);
  });

  /** 고른 모양의 단추 하나만 누른 것처럼 답하는 이벤트. */
  const pressOn = (own: string) => ({ target: { closest: (query: string) => (query.split(",").includes(own) ? {} : null) } });

  it("빈칸이 남아 못 누르는 단추를 누르면 조각에 알린 다음 첫 빈칸으로 간다", async () => {
    const order: string[] = [];
    function Slot({ onMain }: SlotProps) {
      useEffect(() => {
        onMain({ label: "저장하고 결과로", on: false, why: "날짜를 골라 주세요", busy: false, run: () => {}, onMissed: () => order.push("알림") });
        return () => onMain(null);
      }, [onMain]);
      return <p>신청 조각</p>;
    }
    const { root } = setup({ item: at(4, { place: "go" }), view: { slots: { stages: { 4: Slot } } } });
    await root.settle();
    (find(root.tree, (n) => !!n.props.ref)!.props.ref as { current: unknown }).current = { querySelector: () => ({ focus: () => order.push("빈칸") }) };
    const bar = find(root.tree, (n) => n.props.className === "contents" && !!n.props.onClick && !n.props.onChange)!;

    await root.act(() => (bar.props.onClick as (event: unknown) => void)(pressOn('[aria-disabled="false"]')));
    expect(order).toEqual([]);
    await root.act(() => (bar.props.onClick as (event: unknown) => void)(pressOn('[aria-disabled="true"]')));
    expect(order).toEqual(["알림", "빈칸"]);
  });

  it("저장한 뒤 조각의 「다시 도전」처럼 새로 적기를 여는 단추를 누르면 저장 단추로 돌아온다", async () => {
    function Slot({ onMain, onSaved }: SlotProps) {
      useEffect(() => {
        onMain({ label: "저장하고 결과로", on: true, why: "", busy: false, run: () => onSaved({ text: "저장했어요" }) });
        return () => onMain(null);
      }, [onMain]);
      return <p>신청 조각</p>;
    }
    const { root } = setup({ item: at(4, { place: "go" }), view: { slots: { stages: { 4: Slot } } } });
    await root.settle();
    await root.click(button(root, "저장하고 결과로"));
    const press = (own: string) =>
      root.act(() => (find(root.tree, (n) => n.props.className === "contents" && !!n.props.onChange)!.props.onClick as (event: unknown) => void)(pressOn(own)));

    await press("button");
    expect(primary(root).map((node) => textOf(node))).toEqual(["다음 고객(남은 2건)"]);
    await press("[data-starts]");
    expect(primary(root).map((node) => textOf(node))).toEqual(["저장하고 결과로"]);
  });

  it("조각의 알림은 화면 알림으로 낸다", async () => {
    const Slot = ({ onNotice }: SlotProps) => (
      <button type="button" onClick={() => onNotice?.({ text: "알림 한 줄", tone: "error" })}>
        알리기
      </button>
    );
    const { root, notify } = setup({ item: at(4, { place: "go" }), view: { slots: { stages: { 4: Slot } } } });

    await root.click(button(root, "알리기"));

    expect(notify).toHaveBeenCalledWith({ text: "알림 한 줄", tone: "error" });
  });
});
