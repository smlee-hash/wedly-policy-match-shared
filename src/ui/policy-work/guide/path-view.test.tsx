import { toast } from "@wedly/ui-shared/design/toast";
import { type ReactElement, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, findAll, type HostNode, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import { buildSteps } from "./build-steps";
import type { GuideActions, GuideLack, GuidePath, GuidePolicy, StepFacts, StepNo } from "./guide-types";
import { Lacks } from "./Lacks";
import { announceMake, madeNotice } from "./make-job";
import { PathView } from "./PathView";
import { Ring, Road } from "./Road";
import { Rules } from "./Rules";
import { StepWork } from "./StepWork";
import { blockedByAnswer, firstStep, mainButton, verdictOf } from "./verdict";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const TODAY = "2026-12-28";
const ASK: GuideLack = { id: "land", kind: "ask", short: "수출할 나라", name: "수출할 나라를 정했나요", why: null, ask: { q: "어느 나라에 파나요?", more: null, good: "정했다고 함", bad: "없다고 함" } };
const PAPER: GuideLack = { id: "tax", kind: "paper", short: "납세증명서", name: "납세증명서", why: null, paper: null };
const FACTS: StepFacts = { customerName: "가나상사", group: "spend", spend: "export", papers: ["납세증명서"], allRead: true, docsWorkdays: 2, money: null, field: null, close: "2027-01-05", resultDay: null, promiseWithin: null, promiseDay: null, workMonths: null, spendTime: null, cashTime: null, cashDay: null, paid: null, feeRate: null, fee: null, screens: {} };
const STEPS = buildSteps(FACTS, TODAY);

const policy = (over: Partial<GuidePolicy> = {}): GuidePolicy => ({ customerKey: "c1", customerName: "가나상사", bucketKey: "p1", name: "수출 바우처", amount: "최대 720만 원", close: "2027-01-05", closeNote: null, start: "2026-12-20", total: 5, lacks: [], allRead: true, step: 3, stepName: "신청서 쓰기", blocked: null, jobId: null, ...over });
const path = (over: Partial<GuidePolicy> = {}): GuidePath => ({ policy: policy(over), sources: [], rules: [], facts: FACTS });
const spies = () => ({ openJob: vi.fn(), openPath: vi.fn(), makeJob: vi.fn(async (): Promise<string | null> => "j9") });

function mount(over: Partial<GuidePolicy> = {}, extra: { actions?: GuideActions; onClose?: () => void; tell?: (step: StepNo) => string } = {}) {
  return mountTree(<PathView path={path(over)} today={TODAY} onClose={extra.onClose ?? (() => {})} actions={extra.actions ?? spies()} tell={extra.tell} />, { opaque: [Road, Ring, StepWork, Rules, Lacks] });
}
type Root = ReturnType<typeof mount>;
const text = (root: Root) => textOf(root.tree);
const at = (root: Root) => propOf(byTag(root.tree, "Road")[0], "at");
const button = (root: Root, label: string | RegExp): HostNode | undefined => buttonsWith(root.tree, label)[0];
const count = (root: Root, label: string | RegExp) => buttonsWith(root.tree, label).length;
const next = async (root: Root) => root.click(button(root, /^다음 단계: /));
const foot = (root: Root) => byTag(root.tree, "StepWork")[0].props.foot;

beforeEach(() => vi.clearAllMocks());

describe("길잡이 머리", () => {
  it("path-19 길잡이는 「정책 이름 길잡이」 한 상자다", () => {
    const boxes = byTag(mount().tree, "article");
    expect(boxes).toHaveLength(1);
    expect(boxes[0].props["aria-label"]).toBe("수출 바우처 길잡이");
  });

  it("path-20 「돌아가기」를 누르면 닫는다", async () => {
    const onClose = vi.fn();
    const root = mount({}, { onClose });
    await root.click(button(root, "돌아가기"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("path-21 고객 이름 · 정책 이름 · 금액을 적는다", () => {
    for (const word of ["가나상사", "수출 바우처", "최대 720만 원"]) expect(text(mount())).toContain(word);
    expect(text(mount({ amount: null }))).toContain("자료에 없음");
  });

  it("path-22 막힌 정책은 까닭을 적는다", () => {
    const why = "직원이 5명이 안 됩니다.";
    expect(verdictOf(policy({ blocked: why, lacks: [ASK] }))).toEqual({ title: "이 정책은 신청할 수 없습니다", text: why });
    expect(text(mount({ blocked: why }))).toContain(why);
  });

  it("path-23 모자란 것이 있으면 짧은 이름을 모두 적는다", () => {
    const shown = text(mount({ lacks: [ASK, PAPER] }));
    expect(shown).toContain("아직 신청할 수 없습니다");
    expect(shown).toContain("더 필요한 것은 수출할 나라, 납세증명서입니다.");
  });

  it("path-24 다 갖췄고 신청 전이면 모든 조건이 맞다고 한다", () => {
    expect(verdictOf(policy())).toEqual({ title: "모든 조건이 맞습니다", text: "이제 신청서를 쓰면 됩니다." });
  });

  it("path-24 공고를 다 읽지 못했으면 맞다고 하지 않는다", () => {
    const shown = text(mount({ allRead: false }));
    expect(shown).toContain("조건을 더 확인해야 합니다");
    expect(shown).toContain("공고에 아직 읽지 못한 조건이 있습니다. AI가 다시 읽기를 마친 뒤 신청하세요.");
    expect(shown).not.toContain("모든 조건이 맞습니다");
    expect(count(mount({ allRead: false }), "신청하기를 할 일로 만들기")).toBe(1);
  });

  it("path-25 신청한 뒤에는 지금 단계 이름을 적는다", () => {
    const shown = text(mount({ step: 5, allRead: false }));
    expect(shown).toContain("신청을 마쳤습니다");
    expect(shown).toContain("지금은 「심사 기다리기」 단계입니다.");
  });

  it("path-25 채용 지원금은 길 지도와 같은 달 수를 적고, 모르면 달 수를 지어내지 않는다", () => {
    const shown = (workMonths: number | null) => {
      const hire: GuidePath = { ...path({ step: 6, stepName: "계속 일하기" }), facts: { ...FACTS, group: "hire", workMonths } };
      return textOf(mountTree(<PathView path={hire} today={TODAY} onClose={() => {}} actions={spies()} />, { opaque: [Road, Ring, StepWork, Rules, Lacks] }).tree);
    };
    expect(shown(3)).toContain("지금은 「3개월 일하기」 단계입니다.");
    expect(shown(null)).toContain("지금은 「계속 일하기」 단계입니다.");
  });

  it("path-25 신청한 뒤에는 표시하지 않은 답이 남아 있어도 신청할 수 없다고 하지 않는다", () => {
    const root = mount({ step: 5, lacks: [ASK] });
    expect(text(root)).toContain("신청을 마쳤습니다");
    expect(text(root)).not.toContain("아직 신청할 수 없습니다");
    expect(at(root)).toBe(5);
    expect(text(mount({ step: 5, lacks: [ASK], blocked: "접수가 끝났습니다." }))).toContain("이 정책은 신청할 수 없습니다");
  });

  it("path-26 신청 전이고 막히지 않았을 때만 마감과 남은 날을 보인다", () => {
    const shown = text(mount());
    expect(shown).toContain("신청 마감 1월 5일(화)");
    expect(shown).toContain("8일 남음");
    expect(text(mount({ blocked: "막힘" }))).not.toContain("신청 마감");
    expect(text(mount({ step: 5 }))).not.toContain("신청 마감");
  });

  it("path-26 마감 날짜가 없으면 까닭을, 지났으면 지난 날수를 적는다", () => {
    const open = text(mount({ close: null, closeNote: "예산이 떨어지면 끝남" }));
    expect(open).toContain("신청 마감 예산이 떨어지면 끝남");
    expect(open).not.toMatch(/남음|지남/);
    expect(text(mount({ close: null }))).toContain("신청 마감 자료에 없음");
    expect(text(mount({ close: "2026-12-26" }))).toContain("2일 지남");
  });
});

describe("길잡이 주 단추", () => {
  it("path-27 일이 있으면 「할 일 열기」가 그 일을 연다", async () => {
    const actions = spies();
    const root = mount({ jobId: "j1", lacks: [ASK] }, { actions });
    await root.click(button(root, "할 일 열기"));
    expect(actions.openJob).toHaveBeenCalledWith("j1");
    expect(actions.makeJob).not.toHaveBeenCalled();
    expect(button(mount(), "할 일 열기")).toBeUndefined();
  });

  it("path-28 일이 없고 모자라면 모자란 수를 적어 일을 만든다", async () => {
    const actions = spies();
    const root = mount({ lacks: [ASK, PAPER] }, { actions });
    await root.click(button(root, "모자란 2가지를 할 일로 만들기"));
    expect(actions.makeJob).toHaveBeenCalledWith(policy({ lacks: [ASK, PAPER] }));
  });

  it("path-29 일이 없고 다 맞으면 신청하기를 만든다", () => {
    expect(mainButton(policy())).toBe("apply");
    expect(count(mount(), "신청하기를 할 일로 만들기")).toBe(1);
  });

  it("path-30 막혔거나 신청 뒤 일이 없으면 단추가 없다", () => {
    expect(button(mount({ blocked: "막힘", jobId: "j1" }), /할 일/)).toBeUndefined();
    expect(button(mount({ step: 6 }), /할 일/)).toBeUndefined();
    expect((foot(mount({ step: 6, jobId: "j1" })) as ReactElement<{ children: string }>).props.children).toBe("할 일 열기");
    expect(foot(mount({ step: 6 }))).toBe(false);
    expect(foot(mount({ step: 6, jobId: "j1", blocked: "막힘" }))).toBe(false);
  });

  it("path-28 만들기가 없으면 만드는 단추를 그리지 않는다", () => {
    const readOnly: GuideActions = { openJob: vi.fn(), openPath: vi.fn() };
    expect(count(mount({ lacks: [ASK] }, { actions: readOnly }), /할 일로 만들기/)).toBe(0);
    expect(count(mount({}, { actions: readOnly }), /할 일로 만들기/)).toBe(0);
  });

  it("path-27 만들기가 없어도 「할 일 열기」는 남는다", () => {
    expect(count(mount({ jobId: "j1" }, { actions: { openJob: vi.fn(), openPath: vi.fn() } }), "할 일 열기")).toBe(1);
  });

  it("path-28 만드는 동안에는 단추를 잠근다", async () => {
    let finish: (id: string) => void = () => {};
    const actions = { ...spies(), makeJob: vi.fn(() => new Promise<string | null>((resolve) => (finish = resolve))) };
    const root = mount({}, { actions });
    await root.click(button(root, "신청하기를 할 일로 만들기"));
    expect(propOf(button(root, "신청하기를 할 일로 만들기"), "disabled")).toBe(true);
    await root.act(() => finish("j9"));
    expect(propOf(button(root, "신청하기를 할 일로 만들기"), "disabled")).toBe(false);
  });

  it("path-28 연달아 눌러도, 다른 정책을 보다 와도 끝날 때까지 잠겨 있다", async () => {
    const finish: Record<string, (id: string) => void> = {};
    const actions = { ...spies(), makeJob: vi.fn((p: GuidePolicy) => new Promise<string | null>((resolve) => (finish[p.bucketKey] = resolve))) };
    const view = (bucketKey: string) => <PathView path={path({ bucketKey })} today={TODAY} onClose={() => {}} actions={actions} />;
    const root = mountTree(view("p1"), { opaque: [Road, Ring, StepWork, Rules, Lacks] });
    const make = () => button(root, "신청하기를 할 일로 만들기");
    const twice = make();
    await root.act(() => {
      (propOf(twice, "onClick") as () => void)();
      (propOf(twice, "onClick") as () => void)();
    });
    expect(propOf(make(), "disabled")).toBe(true);
    root.update(view("p2"));
    await root.click(make());
    await root.act(() => finish.p1("j1"));
    expect(propOf(make(), "disabled")).toBe(true);
    await root.act(() => finish.p2("j2"));
    expect(propOf(make(), "disabled")).toBe(false);
    expect(actions.makeJob).toHaveBeenCalledTimes(2);
  });
});

describe("할 일 만들기 알림", () => {
  const made = async (over: Partial<GuidePolicy>) => {
    const actions = spies();
    await announceMake(policy(over), actions);
    const [title, options] = vi.mocked(toast.success).mock.calls[0];
    return { actions, title, options };
  };

  it("path-31 받기 일은 모자란 수와 고객 · 정책을 알리고 「지금 하기」가 그 일을 연다", async () => {
    const { actions, title, options } = await made({ lacks: [ASK, PAPER] });
    expect(title).toBe("모자란 2가지를 할 일로 만들었습니다.");
    expect(options?.description).toBe("가나상사, 수출 바우처");
    expect(options?.actions?.[0].label).toBe("지금 하기");
    expect(actions.openJob).not.toHaveBeenCalled();
    options?.actions?.[0].onClick?.();
    expect(actions.openJob).toHaveBeenCalledWith("j9");
  });

  it("path-32 신청 일은 신청하기를 만들었다고 알린다", async () => {
    expect(madeNotice(policy()).title).toBe("신청하기를 할 일로 만들었습니다.");
    const { title, options } = await made({});
    expect(title).toBe("신청하기를 할 일로 만들었습니다.");
    expect(options?.actions?.[0].label).toBe("지금 하기");
  });

  it("path-32 조건 · 서류를 아직 모르면 무슨 일을 만들었는지 단정하지 않는다", async () => {
    const { title, options } = await made({ total: null, allRead: false });
    expect(title).toBe("할 일로 만들었습니다.");
    expect(options?.description).toBe("가나상사, 수출 바우처");
    expect(madeNotice(policy({ total: null, lacks: [ASK] })).title).toBe("모자란 1가지를 할 일로 만들었습니다.");
  });

  it("path-31 만들지 못했으면 만들었다고 하지 않는다", async () => {
    await announceMake(policy(), { ...spies(), makeJob: async () => null });
    await announceMake(policy(), { ...spies(), makeJob: () => Promise.reject(new Error("끊김")) });
    expect(toast.success).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error).mock.calls).toEqual(Array(2).fill(["할 일로 만들지 못했습니다.", { description: "잠시 뒤 다시 눌러 주세요." }]));
  });

  it("path-31 두 번 눌러도 하나만 만든다", async () => {
    const actions = spies();
    await Promise.all([announceMake(policy(), actions), announceMake(policy(), actions)]);
    expect(actions.makeJob).toHaveBeenCalledTimes(1);
    await announceMake(policy(), actions);
    expect(actions.makeJob).toHaveBeenCalledTimes(2);
  });
});

describe("길잡이 단계", () => {
  it("path-33 모자란 것이 있으면 1단계, 없으면 지금 단계를 연다", () => {
    expect(at(mount({ lacks: [ASK], step: 2 }))).toBe(1);
    expect(at(mount({ step: 4 }))).toBe(4);
    expect(at(mount({ allRead: false, step: 3 }))).toBe(1);
    expect(firstStep(policy({ allRead: false, step: 5 }))).toBe(5);
    expect(propOf(byTag(mount({ step: 4 }).tree, "Road")[0], "now")).toBe(4);
  });

  it("path-33 길 지도에서 고른 단계를 보이고, 다른 정책을 열면 그 정책의 처음 단계를 보인다", async () => {
    const root = mount({ step: 4 });
    await root.act(() => (byTag(root.tree, "Road")[0].props.onPick as (n: StepNo) => void)(6));
    expect(at(root)).toBe(6);
    root.update(<PathView path={path({ bucketKey: "p2", step: 3 })} today={TODAY} onClose={() => {}} actions={spies()} />);
    expect(at(root)).toBe(3);
  });

  it("path-33 다른 고객이나 정책으로 바뀌면 펼친 조건과 전할 말을 새로 연다", async () => {
    let opened = 0;
    function Tell() {
      const [n] = useState(() => (opened += 1));
      return <p>{`새로 연 말 ${n}`}</p>;
    }
    const rule = { id: "r1", q: "중소기업인가요?", plain: "작은 회사여야 합니다.", plainByAi: false, cite: null, state: "ok" as const, value: null, valueFrom: null };
    const view = (over: Partial<GuidePolicy>) => <PathView path={{ ...path(over), rules: [rule] }} today={TODAY} onClose={() => {}} actions={spies()} tell={() => <Tell />} />;
    const root = mountTree(view({ lacks: [ASK] }), { opaque: [Road, Ring, StepWork, Lacks] });
    await root.click(button(root, /중소기업인가요/));
    expect(propOf(button(root, /중소기업인가요/), "aria-expanded")).toBe(true);
    root.update(view({ lacks: [ASK], customerKey: "c2" }));
    expect(propOf(button(root, /중소기업인가요/), "aria-expanded")).toBe(false);
    await next(root);
    expect(text(root)).toContain("새로 연 말 1");
    root.update(view({ step: 2, lacks: [ASK], customerKey: "c3" }));
    await next(root);
    expect(text(root)).toContain("새로 연 말 2");
    for (const n of [3, 4]) {
      root.update(view({ step: 3, customerKey: `n${n}` }));
      expect(text(root)).toContain(`새로 연 말 ${n}`);
    }
  });

  it("path-53 path-54 1 · 2단계도 번호 · 이름 · 목표와 걸리는 시간을 단계 머리에 적는다", async () => {
    const headOf = (root: Root) => findAll(root.tree, (node) => node.tag === "h3" || (node.tag === "p" && /^(걸리는|신청할 수 있는 회사|답과 서류를)/.test(textOf(node)))).map(textOf);
    const root = mount({ lacks: [ASK] });
    expect(headOf(root)).toEqual(["1단계조건 확인", "신청할 수 있는 회사인지 봅니다.", "걸리는 시간 AI가 끝냄"]);
    await next(root);
    expect(headOf(root)).toEqual(["2단계모자란 것 받기", "답과 서류를 모두 받으면 바로 신청할 수 있습니다.", "걸리는 시간 이틀"]);
  });

  it("path-34 1단계는 읽은 문서와 조건을 그대로 넘긴다", () => {
    const given = path({ lacks: [ASK] });
    const root = mountTree(<PathView path={given} today={TODAY} onClose={() => {}} actions={spies()} />, { opaque: [Road, Ring, StepWork, Rules, Lacks] });
    const rules = byTag(root.tree, "Rules")[0];
    expect(rules.props.sources).toBe(given.sources);
    expect(rules.props.rules).toBe(given.rules);
  });

  it("path-35 2단계에서 모자란 것은 읽기 전용 목록과 전할 말로 보인다", async () => {
    const root = mount({ lacks: [ASK, PAPER] }, { tell: (n) => `전할 말 ${n}` });
    expect(text(root)).not.toContain("전할 말");
    await next(root);
    const list = byTag(root.tree, "Lacks")[0];
    expect(list.props.items).toEqual([ASK, PAPER]);
    expect(list.props.title).toBe("더 있어야 하는 것 2가지");
    expect(list.props.onValue).toBeUndefined();
    expect(list.props.onFinish).toBeUndefined();
    expect(text(root)).toContain("전할 말 2");
  });

  it("path-36 모두 있으면 더 받을 것이 없다고 한다", () => {
    const root = mount({ step: 2 });
    expect(text(root)).toContain("모두 받았습니다. 더 받을 것이 없습니다.");
    expect(byTag(root.tree, "Lacks")).toHaveLength(0);
  });

  it("path-36 공고를 다 읽지 못했으면 모두 받았다고 하지 않는다", async () => {
    const root = mount({ allRead: false, step: 2 });
    await next(root);
    expect(at(root)).toBe(2);
    expect(text(root)).not.toContain("모두 받았습니다");
    expect(findAll(root.tree, (n) => n.tag === "p" && textOf(n) === "공고에 아직 읽지 못한 조건이 있습니다.")).toHaveLength(1);
  });

  it("path-37 3~8단계는 순서 · 그림과 전할 말을 보인다", () => {
    for (const n of [3, 4, 5, 6, 7, 8] as const) {
      const root = mount({ step: n }, { tell: (k) => `전할 말 ${k}` });
      const work = byTag(root.tree, "StepWork")[0];
      expect(work.props.step).toEqual(STEPS[n - 1]);
      expect(work.props.n).toBe(n);
      expect(text(root)).toContain(`전할 말 ${n}`);
    }
  });

  it("path-37 심사 기다리기부터 일이 있으면 「할 일 열기」를 단계 아래에 하나만 둔다", async () => {
    const actions = spies();
    const root = mountTree(<PathView path={path({ step: 5, jobId: "j1" })} today={TODAY} onClose={() => {}} actions={actions} />, { opaque: [Road, Ring, Rules, Lacks] });
    expect(buttonsWith(root.tree, "할 일 열기")).toHaveLength(1);
    await root.click(button(root, "할 일 열기"));
    expect(actions.openJob).toHaveBeenCalledWith("j1");
    const earlier = mount({ step: 4, jobId: "j1" });
    expect(foot(earlier)).toBe(false);
    expect(count(earlier, "할 일 열기")).toBe(1);
  });

  it("path-38 「이전 단계」는 앞 단계를 보이고 1단계에서는 잠긴다", async () => {
    expect(propOf(button(mount({ lacks: [ASK] }), "이전 단계"), "disabled")).toBe(true);
    const root = mount({ step: 3 });
    await root.click(button(root, "이전 단계"));
    expect(at(root)).toBe(2);
  });

  it("path-39 「다음 단계: 이름」은 8단계에서 없다", async () => {
    const root = mount({ step: 3 });
    await root.click(button(root, `다음 단계: ${STEPS[3].name}`));
    expect(at(root)).toBe(4);
    expect(button(mount({ step: 8 }), /다음 단계/)).toBeUndefined();
  });
});

describe("길잡이 판정 값", () => {
  it("path-72 고리는 조건 수와 서류 수에서 모자란 것을 뺀 값이다", () => {
    const ring = (over: Partial<GuidePolicy>) => byTag(mount(over).tree, "Ring")[0]?.props;
    expect(ring({ lacks: [ASK, PAPER] })).toMatchObject({ done: 3, total: 5 });
    expect(ring({ total: 1, lacks: [ASK, PAPER] })).toMatchObject({ done: 0, total: 1 });
  });

  it("path-72 조건이 자료에 없으면 고리를 그리지 않고 그렇게 적는다", () => {
    const root = mount({ total: 0 });
    expect(byTag(root.tree, "Ring")).toHaveLength(0);
    expect(text(root)).toContain("조건이 아직 자료에 없습니다");
    expect(text(root)).toContain("조건을 더 확인해야 합니다");
    expect(text(root)).not.toContain("모든 조건이 맞습니다");
  });

  it("path-72 전체 수를 모르면 고리 대신 「자료에 없음」을 적고 다 맞다고 하지 않는다", async () => {
    const root = mount({ total: null, step: 2 });
    expect(byTag(root.tree, "Ring")).toHaveLength(0);
    expect(findAll(root.tree, (n) => n.tag === "p" && textOf(n) === "자료에 없음")).toHaveLength(1);
    expect(text(root)).toContain("조건을 더 확인해야 합니다");
    expect(text(root)).not.toContain("모든 조건이 맞습니다");
    await next(root);
    expect(at(root)).toBe(2);
    expect(text(root)).not.toContain("모두 받았습니다");
    const lacking = mount({ total: null, lacks: [ASK, PAPER] });
    expect(text(lacking)).toContain("더 필요한 것은 수출할 나라, 납세증명서입니다.");
    expect(count(lacking, "모자란 2가지를 할 일로 만들기")).toBe(1);
  });

  it("path-73 안 되는 답으로 막힌 까닭을 적는다", () => {
    const why = "「받았다고 함」이라서 조건이 맞지 않습니다. 다음 정책을 준비하세요.";
    expect(blockedByAnswer("받았다고 함")).toBe(why);
    expect(text(mount({ blocked: why }))).toContain(why);
  });

  it("path-74 답의 받침에 맞춰 「이라서」와 「라서」를 고른다", () => {
    expect(blockedByAnswer("아니요")).toContain("「아니요」라서");
    expect(blockedByAnswer("없음")).toContain("「없음」이라서");
  });
});

describe("길잡이가 넘기는 것", () => {
  it("lacks-07 받는 곳을 모르는 서류에 적을 기한은 마감 날짜, 까닭, 없음 차례로 만든다", async () => {
    const due = async (over: Partial<GuidePolicy>) => {
      const root = mount({ lacks: [PAPER], ...over });
      await next(root);
      return byTag(root.tree, "Lacks")[0].props.due;
    };
    expect(await due({})).toBe("신청 마감 1월 5일(화)까지 필요합니다.");
    expect(await due({ close: null, closeNote: "예산이 떨어지면 끝남" })).toBe("신청 마감: 예산이 떨어지면 끝남");
    expect(await due({ close: null })).toBe("신청 마감은 자료에 없음");
  });

  it("card-19 처음 보일 단계를 주면 그 단계부터 연다", () => {
    const view = (start?: StepNo) => mountTree(<PathView path={path({ lacks: [ASK] })} today={TODAY} onClose={() => {}} actions={spies()} start={start} />, { opaque: [Road, Ring, StepWork, Rules, Lacks] });
    expect([at(view(5)), at(view(2)), at(view())]).toEqual([5, 2, 1]);
  });
});
