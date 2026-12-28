import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, find, findAll, mountTree, textOf, type HostNode } from "../policy-deadline/test-kit";
import { Bench } from "./Bench";
import { PolicyTab } from "./PolicyTab";
import type { WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../policy-deadline/test-kit")).hooks }));

afterEach(() => vi.unstubAllGlobals());

const data = work({
  policies: [policy("p1", { title: "꾸민 지원 사업" })],
  companies: [
    company("c1", "가나다식품", "김담당"),
    company("c2", "라마바테크", "김담당"),
    company("c3", "사아자유통", "김담당"),
    company("c4", "차카타상사", "김담당"),
  ],
  cases: [
    workCase("c1", "p1", 2, "found"),
    workCase("c2", "p1", 3, "guided"),
    workCase("c3", "p1", 5, "applied"),
    workCase("c4", "p1", 2, "found", { fit: "need-materials" }),
  ],
});

const mount = (over: Partial<WorkView> = {}) => {
  const view = viewOf({ data, state: state({ tab: "policy" }), ...over });
  return mountTree(<PolicyTab view={view} />, { opaque: [Bench] });
};

const panelOf = (tree: HostNode): HostNode => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === "꾸민 지원 사업")!;
const listOf = (tree: HostNode): HostNode => find(tree, (node) => node.tag === "section" && node.props["aria-label"] === "목록")!;

describe("정책 목록 — 휴대폰", () => {
  it("첫 줄을 칠해 두고, 보던 정책에서 돌아오면 그 줄을 칠한다. 정책 화면은 열지 않는다", async () => {
    vi.stubGlobal("window", { scrollY: 0, scrollTo: vi.fn() });
    const two = work({ ...data, policies: [policy("p1", { title: "꾸민 지원 사업" }), policy("p2", { title: "둘째 지원 사업" })], cases: [...data.cases, workCase("c1", "p2", 2, "found")] });
    const draw = (bucket: string | null) => <PolicyTab view={viewOf({ data: two, wide: false, state: state({ tab: "policy", bucket }) })} />;
    const root = mountTree(draw(null), { opaque: [Bench] });
    const names = () => findAll(listOf(root.tree), (node) => node.props["aria-current"] === "true").map(textOf);
    const [start] = names();
    const other = start!.includes("꾸민") ? { key: "p2", name: "둘째 지원 사업" } : { key: "p1", name: "꾸민 지원 사업" };
    expect(names()).toHaveLength(1);
    expect(start).not.toContain(other.name);

    root.update(draw(other.key));
    await root.settle();
    root.update(draw(null));
    await root.settle();
    expect(names()).toEqual([expect.stringContaining(other.name)]);
  });
});

describe("맞는 고객사가 없는 정책", () => {
  const none = { policies: [policy("p1", { title: "꾸민 지원 사업" })], cases: [] };
  // 안 맞는다고 판정한 건만 있는 정책도 목록에는 남는다.
  const listed = { ...none, cases: [workCase("c1", "p1", 2, "found", { fit: "not-fit" })] };
  const draw = (over: Parameters<typeof work>[0]) => mount({ data: work({ ...data, ...over }), state: state({ tab: "policy", bucket: "p1" }) }).tree;

  it("AI 가 확인하는 동안에는 「없습니다」로 적지 않는다", () => {
    const reading = [policy("p1", { title: "꾸민 지원 사업" })];
    expect(textOf(draw({ policies: [], cases: [], reading }))).toContain("AI가 맞는 정책을 확인하고 있습니다");
    const text = textOf(draw({ ...listed, reading }));
    expect(text).toContain("AI가 맞는 고객사를 확인하고 있습니다");
    expect(text).toContain("AI가 이 정책에 맞는 고객사를 확인하고 있습니다.");
    expect(text).not.toContain("아직 없습니다");
    expect(text).not.toContain("신청할 수 있는 고객사 0곳");
    // 걸린 정책이 하나도 없어도 판정 전인 고객이 있으면 아직 「없습니다」가 아니다.
    const companies = work().companies.map((one) => ({ ...one, checking: true }));
    expect(textOf(draw({ policies: [], cases: [], companies }))).toContain("AI가 맞는 정책을 확인하고 있습니다");
  });

  it("판정이 끝났는데 없으면 없다고 적는다", () => {
    expect(textOf(draw({ policies: [], cases: [] }))).toContain("아직 맞는 정책이 없습니다");
    const text = textOf(draw(listed));
    expect(text).toContain("맞는 고객사가 아직 없습니다");
    expect(text).toContain("이 정책에 맞는 고객사가 아직 없습니다.");
    expect(text).toContain("신청할 수 있는 고객사 0곳");
    expect(text).not.toContain("확인하고 있습니다");
  });
});

describe("정책 한 건 — 어디까지 갔나", () => {
  it("칸마다 그 단계까지 간 고객사 수를 세고, 0인 칸은 눌리지 않는다", () => {
    const panel = panelOf(mount().tree);
    for (const text of ["3맞는 곳", "2안내함", "1신청하기로 함", "1신청함", "0결과 나옴"]) expect(buttonsWith(panel, text)).toHaveLength(1);
    expect(buttonsWith(panel, "0결과 나옴")[0]!.props.disabled).toBe(true);
    // 승인 시안의 모서리 12px
    expect(find(panel, (node) => node.props["aria-label"] === "어디까지 갔나")!.props.className).toContain("rounded-xl");
  });

  it("칸을 누르면 그 값으로 거르고, 거른 화면에는 그 단계까지 간 고객사만 남는다", async () => {
    const go = vi.fn();
    const root = mount({ go });
    await root.click(buttonsWith(panelOf(root.tree), "1신청함")[0]);
    expect(go).toHaveBeenCalledWith({ reach: "sent" });

    const text = textOf(panelOf(mount({ state: state({ tab: "policy", bucket: "p1", reach: "sent" }) }).tree));
    expect(text).toContain("사아자유통");
    expect(text).not.toContain("가나다식품");
    expect(text).not.toContain("라마바테크");
  });

  it("왼쪽 줄의 칸을 누르면 그 정책을 그 값으로 연다", async () => {
    const go = vi.fn();
    const root = mount({ go });
    await root.click(find(listOf(root.tree), (node) => node.props["aria-label"] === "꾸민 지원 사업 안내함 2곳"));
    expect(go).toHaveBeenCalledWith({ bucket: "p1", company: null, reach: "told" }, "replace");
  });

  it("「자료 받으면 정해지는 고객사」는 접지 않고 늘 보인다", () => {
    const panel = panelOf(mount().tree);
    expect(textOf(panel)).toContain("자료 받으면 정해지는 고객사 1곳");
    expect(textOf(panel)).toContain("차카타상사");
    expect(buttonsWith(panel, /자료 받으면 정해지는/)).toHaveLength(0);
  });

  it("담당 이름은 관리자에게만, 까닭 뒤에 붙는다", () => {
    const lines = duties([duty("d1", { customerKey: "c1", bucketKey: "p1", kind: "guide" })]);
    const line = (manager: boolean) =>
      textOf(panelOf(mount({ data: { ...data, duties: lines }, viewer: { ...viewOf({}).viewer, manager } }).tree));
    expect(line(true)).toMatch(/\S 김담당/);
    expect(line(true)).not.toContain("가나다식품김담당");
    expect(line(false)).not.toContain("김담당");
  });

  it("지원 형태는 다른 분야와 같은 회색 꼬리표로 적는다", () => {
    const cash = { ...data, policies: [policy("p1", { title: "꾸민 지원 사업", supportType: "cashFree" })] };
    const tag = find(panelOf(mount({ data: cash }).tree), (node) => node.props["data-tag"] !== undefined && textOf(node) === "자부담 없는 현금 지원");
    expect(tag?.props["data-tag"]).toBe("gray");
  });

  it("AI가 확인하는 고객사와 맞지 않는 고객사는 맞는 곳으로 세지 않고 까닭과 함께 따로 보인다", () => {
    const mixed = work({
      ...data,
      cases: [workCase("c1", "p1", 2, "found", { fit: "reading" }), workCase("c2", "p1", 2, "found", { fit: "not-fit" })],
    });
    const root = mount({ data: mixed });
    const text = textOf(panelOf(root.tree));
    expect(text).toContain("AI가 조건을 확인하는 고객사 1곳");
    expect(text).toContain("지금 조건으로는 맞지 않는 고객사 1곳");
    expect(text).not.toContain("신청할 수 있는 고객사");
    expect(text).not.toContain("이 정책에 맞는 고객사가 아직 없습니다");
    expect(text).toContain("가나다식품AI가 조건을 확인하고 있습니다");
    expect(text).toContain("라마바테크지금 조건으로는 맞지 않습니다");
    expect(text).not.toContain("차례가 되면 나옵니다");
    expect(textOf(listOf(root.tree))).toContain("AI가 확인하는 중 1곳");
  });

  it("공고를 열어 보라는 단추는 없다", () => {
    const linked = { ...data, policies: [policy("p1", { title: "꾸민 지원 사업", url: "https://example.org/notice" })] };
    const tree = mount({ data: linked }).tree;
    expect(textOf(tree)).not.toContain("공고");
    expect(findAll(tree, (node) => node.tag === "a")).toHaveLength(0);
  });

  it("「돌아보기 남기기」로 거르면 돌아보기가 남은 건만 보인다", () => {
    const reviewed = {
      ...data,
      companies: [...data.companies, company("c5", "파하무역", "김담당"), company("c6", "거너상회", "김담당")],
      cases: [...data.cases, workCase("c5", "p1", 6, "won", { result: "approved" }), workCase("c6", "p1", 6, "won", { result: "approved", finished: true })],
    };
    const text = textOf(panelOf(mount({ data: reviewed, state: state({ tab: "policy", bucket: "p1", noReview: true }) }).tree));
    expect(text).toContain("파하무역");
    for (const name of ["가나다식품", "라마바테크", "사아자유통", "차카타상사", "거너상회"]) expect(text).not.toContain(name);
  });

  it("할 일을 읽지 못하면 「기한 없음」으로 보이지 않는다", () => {
    const text = textOf(panelOf(mount({ data: { ...data, duties: null } }).tree));
    expect(text).toContain("할 일을 읽지 못했습니다");
    expect(text).not.toContain("기한 없음");
  });

  it("자료를 받기로 한 날이 있으면 그날을, 지났으면 빨간 딱지로 보인다", async () => {
    const chip = async (dueOn: string) => {
      const ask = { factKey: "biz", label: "사업자등록증", doc: "사업자등록증", ask: "", policyCount: 1, got: false };
      const root = mount({ data: { ...data, duties: duties([duty("d1", { kind: "docs", customerKey: "c4", asks: [ask], dueOn })]) } });
      return textOf(panelOf(root.tree));
    };
    expect(await chip("2027-01-04")).toContain("자료 1/4까지");
    expect(await chip("2027-01-04")).toContain("자료 1개를 받으면 신청할 수 있는지 정해집니다");
    expect(await chip("2026-12-22")).toContain("자료 12/22까지");
  });

  it("정책 건을 고르면 그 고객의 작업판을 열고 정책 이름으로 돌아가게 한다", () => {
    const root = mount({ state: state({ tab: "policy", bucket: "p1", company: "c2" }) });
    const bench = find(root.tree, (node) => node.tag === "Bench")!;
    expect(bench.props.back).toMatchObject({ label: "정책 › 꾸민 지원 사업", always: true });
  });

  it("고른 건에도 「다음 고객」과 오늘 끝낸 건수를 넘긴다", () => {
    const go = vi.fn();
    const lines = [
      duty("mine", { kind: "guide", customerKey: "c2", bucketKey: "p1", dueOn: TODAY }),
      duty("next", { customerKey: "c1", dueOn: TODAY }),
    ];
    const done = { id: "old", kind: "guide", customerKey: "c3", companyName: "사아자유통", ownerName: "김담당", bucketKey: "p1", againOn: null, at: `${TODAY}T00:00:00.000Z`, undo: null };
    const today = { ...data, duties: duties(lines, { doneToday: [done] }) };
    const root = mount({ data: today, go, state: state({ tab: "policy", bucket: "p1", company: "c2" }) });
    const after = find(root.tree, (node) => node.tag === "Bench")!.props.after as { left: number; saved: number; open: () => void };
    expect(after).toMatchObject({ left: 1, saved: 1 });
    after.open();
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: "next", company: null, bucket: null }, "push");
  });
});
