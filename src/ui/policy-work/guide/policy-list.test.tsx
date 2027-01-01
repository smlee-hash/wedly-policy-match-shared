import { Chip, type ChipColor } from "@wedly/ui-shared/design/chip";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { describe, expect, it, vi } from "vitest";
import { buttonsWith, byTag, find, findAll, type HostNode, mountTree, propOf, textOf } from "../../policy-deadline/test-kit";
import type { GuideActions, GuideLack, ListedPolicy } from "./guide-types";
import { PolicyList } from "./PolicyList";
import { byClose, LONG_CHIP } from "../kit";
import { rowAction, topKey } from "./verdict";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const TODAY = "2026-12-28";
const ASK: GuideLack = { id: "land", kind: "ask", short: "수출할 나라", name: "수출할 나라를 정했나요", why: null, ask: { q: "어느 나라에 파나요?", more: null, good: "정했다고 함", bad: "없다고 함" } };
const PAPER: GuideLack = { id: "tax", kind: "paper", short: "납세증명서", name: "납세증명서", why: null, paper: null };
const UNREAD = "공고에 아직 읽지 못한 조건이 있습니다.";

const policy = (over: Partial<ListedPolicy> = {}): ListedPolicy => ({ group: "수출", customerKey: "c1", customerName: "가나상사", bucketKey: "p1", name: "수출 바우처", amount: "최대 720만 원", close: "2027-01-05", closeNote: null, start: "2026-12-20", total: 5, lacks: [], allRead: true, step: 3, stepName: "신청서 쓰기", blocked: null, jobId: null, ...over });
const spies = () => ({ openJob: vi.fn(), openPath: vi.fn(), makeJob: vi.fn(async (): Promise<string | null> => "j9") });

function mount(policies: ListedPolicy[], extra: { actions?: GuideActions; currentJobId?: string | null } = {}) {
  return mountTree(<PolicyList policies={policies} today={TODAY} actions={extra.actions ?? spies()} currentJobId={extra.currentJobId} />, { opaque: [ProgressTrack] });
}
type Root = ReturnType<typeof mount>;
const one = (over: Partial<ListedPolicy> = {}, extra: Parameters<typeof mount>[1] = {}) => mount([policy(over)], extra);
const text = (root: Root) => textOf(root.tree);
const rows = (root: Root) => byTag(root.tree, "li");
const button = (root: Root, label: string): HostNode | undefined => buttonsWith(root.tree, label)[0];
const count = (root: Root, label: string | RegExp) => buttonsWith(root.tree, label).length;
const chipClass = (root: Root, label: string) => find(root.tree, (n) => n.tag === "span" && textOf(n) === label)?.props.className;
const look = (color: ChipColor, className?: string) => (mountTree(<Chip variant="caption" color={color} className={className}>x</Chip>).tree.kids[0] as HostNode).props.className;

describe("정책 줄", () => {
  const three = [policy({ bucketKey: "none", name: "마감 없는 것", close: null }), policy({ bucketKey: "late", name: "늦은 것", close: "2027-02-01" }), policy({ bucketKey: "soon", name: "가까운 것", close: "2026-12-30" })];

  it("path-40 마감이 가까운 차례로 번호를 붙이고 마감이 없는 것은 뒤에 둔다", () => {
    expect(byClose(three).map((p) => p.bucketKey)).toEqual(["soon", "late", "none"]);
    const lines = rows(mount(three));
    expect(lines.map((li) => textOf(li.kids[0]))).toEqual(["1", "2", "3"]);
    ["가까운 것", "늦은 것", "마감 없는 것"].forEach((name, i) => expect(textOf(lines[i])).toContain(name));
  });

  it("종류마다 이름과 건수를 적고, 그 안에서 마감이 가까운 차례로 번호를 다시 붙인다", () => {
    const root = mount([
      policy({ bucketKey: "h1", name: "고용 하나", group: "고용지원금", close: "2026-12-29" }),
      policy({ bucketKey: "f2", name: "자금 둘", group: "정책자금", close: "2027-02-01" }),
      policy({ bucketKey: "g1", name: "무상 하나", group: "무상지원금 (자부담금 없음)", close: null }),
      policy({ bucketKey: "f1", name: "자금 하나", group: "정책자금", close: "2027-01-10" }),
    ]);
    expect(byTag(root.tree, "h3").map(textOf)).toEqual(["정책자금2건", "무상지원금 (자부담금 없음)1건", "고용지원금1건"]);
    expect(byTag(root.tree, "ol").map((ol) => byTag(ol, "li").map((li) => textOf(li.kids[0])))).toEqual([["1", "2"], ["1"], ["1"]]);
    const names = ["자금 하나", "자금 둘", "무상 하나", "고용 하나"];
    expect(rows(root).map((li) => names.find((name) => textOf(li).includes(name)))).toEqual(names);
  });

  it("종류마다 앞의 세 건만 보이고 「모두 보기」로 편다. 지금 보는 일과 가장 먼저 만들 일은 접지 않는다", async () => {
    const many = (group: ListedPolicy["group"], month: number, over: (i: number) => Partial<ListedPolicy> = () => ({})) =>
      Array.from({ length: 5 }, (_, i) => policy({ bucketKey: `${group}${i}`, name: `${group} ${i}번`, group, close: `2027-0${month}-1${i}`, start: "2027-05-01", ...over(i) }));
    const root = mount(
      [...many("정책자금", 1), ...many("고용지원금", 2, (i) => (i === 4 ? { jobId: "j4" } : {})), ...many("수출", 3, (i) => (i === 3 ? { start: null } : {}))],
      { currentJobId: "j4" },
    );
    const lists = () => byTag(root.tree, "ol").map((ol) => byTag(ol, "li").map((li) => textOf(li.kids[0])));
    expect(lists()).toEqual([["1", "2", "3"], ["1", "2", "3", "5"], ["1", "2", "3", "4"]]);
    expect(count(root, "모두 보기")).toBe(3);
    await root.click(button(root, "모두 보기")!);
    expect(lists()[0]).toEqual(["1", "2", "3", "4", "5"]);
    expect(count(root, "모두 보기")).toBe(2);
    expect(count(mount(many("정책자금", 1).slice(0, 3)), "모두 보기")).toBe(0);
  });

  it("path-40 0건이면 아무것도 그리지 않는다", () => {
    expect(mount([]).tree.kids).toEqual([]);
  });

  it("path-41 정책 이름과 금액을 적는다", () => {
    expect(text(one())).toContain("수출 바우처");
    expect(text(one())).toContain("최대 720만 원");
    expect(text(one({ amount: null }))).toContain("자료에 없음");
  });

  it("path-42 신청한 정책은 마감 대신 단계 이름을 연두 꼬리표로 보인다", () => {
    const root = one({ step: 6, stepName: "약정하기" });
    expect(chipClass(root, "약정하기")).toBe(look("lime"));
    expect(text(root)).not.toContain("마감");
    expect(byTag(root.tree, "ProgressTrack")).toHaveLength(0);
  });

  it("path-43 신청 전 정책은 마감과 남은 날을 보인다", () => {
    expect(text(one())).toContain("마감 1월 5일");
    expect(text(one())).toContain("8일 남음");
    expect(text(one({ close: "2026-12-26" }))).toContain("2일 지남");
    const open = text(one({ close: null, closeNote: "예산이 떨어지면 끝남" }));
    expect(open).toContain("마감 예산이 떨어지면 끝남");
    expect(open).not.toMatch(/남음|지남/);
    expect(text(one({ close: null }))).toContain("마감 자료에 없음");
  });

  it("path-44 신청 전 정책은 막대와 준비된 수를 보인다", () => {
    const root = one({ lacks: [ASK, PAPER] });
    expect(propOf(byTag(root.tree, "ProgressTrack")[0], "percentage")).toBe(60);
    expect(text(root)).toContain("준비된 것 3/5");
    expect(text(one({ total: 1, lacks: [ASK, PAPER] }))).toContain("준비된 것 0/1");
  });

  it("path-44 조건이 자료에 없으면 0으로 나누지 않고 그렇게 적는다", () => {
    const root = one({ total: 0 });
    expect(byTag(root.tree, "ProgressTrack")).toHaveLength(0);
    expect(text(root)).toContain("조건이 아직 자료에 없습니다");
    expect(text(root)).not.toContain("0/0");
    expect(text(root)).not.toContain("모든 조건이 맞습니다");
  });

  it("path-44 전체 수를 모르면 막대와 수 대신 볼 곳을 알려 주고 다 맞다고 하지 않는다", () => {
    const root = one({ total: null, allRead: false });
    expect(byTag(root.tree, "ProgressTrack")).toHaveLength(0);
    expect(text(root)).toContain("조건과 서류는 「자세히 보기」에서 확인하세요.");
    expect(text(root)).not.toMatch(/준비된 것|모든 조건이 맞습니다|자료에 없음/);
    // 아직 열어 보지 않은 것이지 공고를 못 읽은 것이 아니다.
    expect(text(root)).not.toContain(UNREAD);
    const lacking = one({ total: null, lacks: [ASK, PAPER] });
    expect(text(lacking)).toContain("더 필요한 것 2가지");
    expect(text(lacking)).toContain("수출할 나라");
    expect(findAll(lacking.tree, (n) => n.tag === "span" && textOf(n) === "자료에 없음")).toHaveLength(1);
  });

  it("path-45 막힌 정책은 까닭만 적고 모자란 것과 할 일 단추를 뺀다", () => {
    const root = one({ blocked: "직원이 5명이 안 됩니다.", lacks: [ASK], jobId: "j1" });
    const why = find(root.tree, (n) => n.tag === "p" && textOf(n) === "직원이 5명이 안 됩니다.");
    expect(why?.props.className).toContain("text-status-rose-text");
    expect(text(root)).not.toContain("더 필요한 것");
    expect(buttonsWith(root.tree, /할 일/)).toHaveLength(0);
    expect(count(root, "자세히 보기")).toBe(1);
  });

  it("path-46 모자란 것은 수와 짧은 이름을 답은 보라, 서류는 회색으로 보인다", () => {
    const root = one({ lacks: [ASK, PAPER] });
    expect(text(root)).toContain("더 필요한 것 2가지");
    expect(chipClass(root, "수출할 나라")).toBe(look("purple", LONG_CHIP));
    expect(chipClass(root, "납세증명서")).toBe(look("neutral", LONG_CHIP));
    expect(look("purple", LONG_CHIP)).not.toBe(look("neutral", LONG_CHIP));
    expect(String(look("neutral", LONG_CHIP)).split(" ")).not.toContain("whitespace-nowrap");
  });

  it("path-47 모자란 것이 없으면 바로 신청하라고 한다", () => {
    expect(text(one())).toContain("모든 조건이 맞습니다. 바로 신청하세요.");
  });

  it("path-47 공고를 다 읽지 못했으면 맞다고 하지 않는다", () => {
    const root = one({ allRead: false });
    expect(text(root)).toContain(UNREAD);
    expect(text(root)).not.toContain("모든 조건이 맞습니다");
    expect(count(root, "할 일로 만들기")).toBe(1);
  });

  it("path-48 「자세히 보기」는 그 정책 길잡이를 연다", async () => {
    const actions = spies();
    const root = one({}, { actions });
    await root.click(button(root, "자세히 보기"));
    expect(actions.openPath).toHaveBeenCalledWith("c1", "p1");
  });

  it("path-49 지금 보는 일이 아니면 「할 일 열기」가 그 일을 연다", async () => {
    for (const currentJobId of [undefined, null, "j2"]) expect(rowAction(policy({ jobId: "j1" }), TODAY, currentJobId)).toBe("open");
    const actions = spies();
    const root = one({ jobId: "j1", step: 6 }, { actions, currentJobId: "j2" });
    await root.click(button(root, "할 일 열기"));
    expect(actions.openJob).toHaveBeenCalledWith("j1");
  });

  it("path-50 지금 보는 일이면 지금 하고 있다고 적는다", () => {
    const root = one({ jobId: "j1" }, { currentJobId: "j1" });
    expect(text(root)).toContain("지금 하고 있는 일입니다.");
    expect(button(root, "할 일 열기")).toBeUndefined();
  });

  it("path-51 준비를 시작할 날이 아직이면 올라올 날을 적는다", () => {
    const root = one({ start: "2027-01-04" });
    expect(text(root)).toContain("1월 4일에 할 일로 올라옵니다.");
    expect(button(root, "할 일로 만들기")).toBeUndefined();
    expect(rowAction(policy({ start: TODAY }), TODAY)).toBe("make");
    expect(rowAction(policy({ start: null }), TODAY)).toBe("make");
  });

  it("path-52 「할 일로 만들기」는 마감이 가장 가까운 하나만 강조한다", async () => {
    const list = [
      policy({ bucketKey: "far", close: "2027-03-01" }),
      policy({ bucketKey: "later", close: "2026-12-29", start: "2027-01-04" }),
      policy({ bucketKey: "mid", close: "2027-01-10" }),
      policy({ bucketKey: "sent", close: "2026-12-30", step: 5 }),
    ];
    expect(topKey(byClose(list), TODAY)).toBe("c1:mid");
    const root = mount(list);
    await root.click(buttonsWith(root.tree, "모두 보기")[0]);
    const makes = buttonsWith(root.tree, "할 일로 만들기");
    expect(makes.map((b) => String(b.props.className).includes("bg-button-primary"))).toEqual([true, false]);
  });

  it("path-52 누른 줄의 일을 만들고 만드는 동안 그 줄만 잠근다", async () => {
    let finish: (id: string) => void = () => {};
    const actions = { ...spies(), makeJob: vi.fn(() => new Promise<string | null>((resolve) => (finish = resolve))) };
    const second = policy({ bucketKey: "p2", close: "2027-02-01" });
    const root = mount([policy(), second], { actions });
    await root.click(buttonsWith(root.tree, "할 일로 만들기")[1]);
    expect(actions.makeJob).toHaveBeenCalledWith(second);
    expect(buttonsWith(root.tree, "할 일로 만들기").map((b) => b.props.disabled)).toEqual([false, true]);
    await root.act(() => finish("j9"));
    expect(buttonsWith(root.tree, "할 일로 만들기").map((b) => b.props.disabled)).toEqual([false, false]);
  });

  it("path-52 만들기가 없으면 「할 일로 만들기」를 그리지 않고 「할 일 열기」는 남는다", () => {
    const root = mount([policy(), policy({ bucketKey: "p2", jobId: "j1" })], { actions: { openJob: vi.fn(), openPath: vi.fn() } });
    expect(count(root, "할 일로 만들기")).toBe(0);
    expect(count(root, "할 일 열기")).toBe(1);
    expect(count(root, "자세히 보기")).toBe(2);
  });

  it("path-72 정책 줄은 받은 모자란 것 · 단계 · 막힌 까닭을 그대로 보인다", () => {
    const [ready, sent, blocked] = rows(
      mount([policy({ bucketKey: "a", close: "2027-01-01", lacks: [PAPER] }), policy({ bucketKey: "b", close: "2027-01-02", step: 7, stepName: "돈 받기" }), policy({ bucketKey: "c", close: "2027-01-03", blocked: "업력이 모자랍니다." })]),
    ).map(textOf);
    expect(ready).toContain("더 필요한 것 1가지");
    expect(sent).toContain("돈 받기");
    expect(blocked).toContain("업력이 모자랍니다.");
  });
});
