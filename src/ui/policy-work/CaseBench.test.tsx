import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkCase, WorkPolicy } from "../../serve/policy-work/types";
import { buttonsWith, find, findAll, type HostNode, jsonResponse, mountTree, type Root, textOf } from "../policy-deadline/test-kit";
import { CaseBench } from "./CaseBench";
import type { BenchProps, SlotProps, WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { duties, duty, policy, TODAY, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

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
  const reload = vi.fn();
  const notify = vi.fn();
  const open = vi.fn();
  const go = vi.fn();
  const make = (next: WorkCase, more: Partial<Omit<BenchProps, "item">> = {}) => {
    const data = work({ policies: [policy("p1", { applyEnd, ...policyOver }), policy("p2")], cases: [next], duties: duties([line]) });
    const view = viewOf({ endpoints: ENDPOINTS, data, reload, notify, go, ...viewOver });
    return <CaseBench view={view} item={next} duty={line} done={null} after={{ left: 2, saved: 0, open }} nav={null} back={null} start={null} {...propsOver} {...more} />;
  };
  const root = mountTree(make(item));
  return { root, reload, notify, open, go, make };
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

  it("신청 안 함은 이유를 골라야 하고, 저장 값은 옛 이름 그대로 보낸다", async () => {
    const { sent, fetch } = server();
    const { root } = setup();

    await root.click(button(root, "신청 안 함"));
    await root.click(button(root, "저장하고 끝내기"));
    expect(fetch).not.toHaveBeenCalled();
    expect(text(root)).toContain("이유를 골라 주세요.");

    await root.click(button(root, "고객이 따로 신청함"));
    await root.click(button(root, "저장하고 끝내기"));
    expect(sent).toEqual([{ ...TARGET, action: "decide", decision: "exclude", dismissReason: "이미 신청함" }]);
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
    expect(text(root)).toContain("맞는 정책이 정해졌습니다.");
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
    expect(text(root)).toContain("아직 적을 수 없음");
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

  it("지난 단계에는 적는 칸이 없고 「지금 단계 보기」로 돌아온다", async () => {
    const { root } = setup();

    await root.click(step(root, "안내"));
    expect(text(root)).toContain("전화해서 이 정책을 알려 주세요");
    expect(button(root, "전화를 안 받음")).toBeUndefined();
    await root.click(button(root, "지금 단계 보기"));

    expect(text(root)).toContain("고객이 어떻게 답했나요?");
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
