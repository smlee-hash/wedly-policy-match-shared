// 캘린더 — 빠지는 일이 없는지(칸 넘침 · 「오늘」 묶음과 같은 수 · 못 읽음)와 저장 뒤에도 서랍이 그 건에 머무는지.
// 작업판은 다른 부품이라 받은 값만 적어 둔다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../policy-deadline/test-kit")).hooks,
}));
const bench = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock("./Bench", () => ({
  Bench: (props: unknown) => {
    bench.props.push(props);
    return null;
  },
}));

import { buttonsWith, byTag, find, findAll, type HostNode, mountTree, propOf, type Root, textOf } from "../policy-deadline/test-kit";
import { CalendarTab } from "./CalendarTab";
import type { BenchProps, WorkView } from "./screen-types";
import { viewOf } from "./view.fixture";
import { todayGroups } from "./work-rows";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";

beforeEach(() => {
  bench.props.length = 0;
  vi.stubGlobal("document", { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const benchNow = () => bench.props[bench.props.length - 1] as BenchProps;
const draw = (view: WorkView) => mountTree(<CalendarTab view={view} />);
const area = (root: Root, label: string): HostNode => find(root.tree, (node) => node.tag === "section" && propOf(node, "aria-label") === label)!;
const dayList = (root: Root) => area(root, "고른 날의 일");
const dialog = (root: Root) => find(root.tree, (node) => propOf(node, "role") === "dialog");
const drawerTitle = (root: Root) => textOf(byTag(dialog(root)!, "h2")[0]!);
const labelled = (root: Root, start: string) => findAll(root.tree, (node) => node.tag === "button" && String(propOf(node, "aria-label")).startsWith(start))[0]!;
const button = (root: Root, text: string | RegExp) => buttonsWith(root.tree, text)[0];

const DAY = "2026-12-28";
const crowded = () =>
  work({
    companies: [
      company("c1", "가나다식품", "김담당"),
      company("c2", "라마바테크", "김담당"),
      company("c3", "바사물산", "김담당"),
      company("c4", "아자산업", "김담당"),
    ],
    duties: duties([
      duty("d1", { dueOn: DAY }),
      duty("d2", { dueOn: DAY, kind: "basics" }),
      duty("d3", { dueOn: DAY, customerKey: "c2", companyName: "라마바테크" }),
      duty("d4", { dueOn: DAY, customerKey: "c3", companyName: "바사물산" }),
      duty("d5", { dueOn: DAY, customerKey: "c4", companyName: "아자산업" }),
    ]),
  });

describe("CalendarTab 고른 날의 일", () => {
  it("고객사를 모르는 줄은 할 일 이름을 한 번만 적는다", () => {
    const data = work({ duties: duties([duty("d1", { dueOn: DAY, customerKey: "", companyName: "" })]) });
    const said = textOf(dayList(draw(viewOf({ data, state: state({ day: DAY }) }))));
    const known = textOf(dayList(draw(viewOf({ data: work({ duties: duties([duty("d1", { dueOn: DAY })]) }), state: state({ day: DAY }) }))));
    expect(known.split("첫 연락 하기")).toHaveLength(2);
    expect(said.split("첫 연락 하기")).toHaveLength(2);
  });
});

describe("CalendarTab 빠짐없음", () => {
  it("세 줄이 넘으면 「+N건」이고, 누르면 그날을 골라 옆 칸에 모두 나온다", async () => {
    const go = vi.fn();
    const view = viewOf({ data: crowded(), go });
    const root = draw(view);
    const grid = area(root, "캘린더");
    expect(byTag(grid, "button").filter((b) => propOf(b, "title"))).toHaveLength(3);
    expect(textOf(grid)).toContain("가나다식품 외 1건");
    const name = find(grid, (node) => node.tag === "span" && textOf(node) === "가나다식품 외 1건")!;
    expect(String(propOf(name, "className")).split(" ")).toContain("truncate");
    // 이름은 한 줄에서 잘리니, 마우스를 올리면 상호와 남은 건수까지 다 나와야 한다.
    const titles = byTag(grid, "button").flatMap((b) => (propOf(b, "title") ? [String(propOf(b, "title"))] : []));
    expect(titles.filter((title) => title.includes(" · 가나다식품 · ") && title.endsWith(" · 외 1건"))).toHaveLength(1);
    expect(propOf(labelled(root, "12월 28일(월)"), "aria-label")).toBe("12월 28일(월) 5건");
    await root.click(button(root, "+1건"));
    expect(go).toHaveBeenCalledWith({ day: DAY });

    root.update(<CalendarTab view={{ ...view, state: state({ day: DAY }) }} />);
    expect(textOf(dayList(root))).toContain("12월 28일(월)5건");
    expect(byTag(dayList(root), "button")).toHaveLength(5);
  });

  it("오늘의 건수는 「오늘 할 일」의 오늘 묶음과 같다", () => {
    const data = work({
      duties: duties([
        duty("late", { dueOn: "2026-12-23" }),
        duty("a"),
        duty("b", { customerKey: "c2", companyName: "라마바테크", group: "contact", kind: "promise" }),
        duty("c", { kind: "basics" }),
        duty("next", { dueOn: "2026-12-29" }),
      ]),
    });
    const view = viewOf({ data });
    const count = todayGroups(view.index, view.state, TODAY)!.today.reduce((sum, group) => sum + group.lines.length, 0);
    const root = draw(view);
    expect(count).toBe(3);
    expect(textOf(dayList(root))).toContain(`12월 24일(목) 오늘${count}건`);
    expect(byTag(dayList(root), "button")).toHaveLength(count);
    expect(propOf(labelled(root, "12월 24일(목)"), "aria-label")).toBe(`12월 24일(목) ${count}건`);
  });

  it("못 읽었으면 빈 달이 아니라 못 읽었다고 하고 다시 불러온다", async () => {
    const reload = vi.fn();
    const root = draw(viewOf({ data: work({ duties: null }), reload }));
    expect(textOf(root.tree)).toContain("일정을 읽지 못했습니다");
    expect(textOf(root.tree)).not.toContain("0건");
    expect(button(root, "이전 달")).toBeUndefined();
    await root.click(button(root, "다시 불러오기"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("이번 달에 일이 없으면 빈 글과 「오늘 할 일 보기」", async () => {
    const go = vi.fn();
    const root = draw(viewOf({ go }));
    expect(textOf(root.tree)).toContain("아직 이번 달에 잡힌 일이 없습니다");
    expect(button(root, "다음 달")?.tag).toBe("button");
    await root.click(button(root, "오늘 할 일 보기"));
    expect(go).toHaveBeenCalledWith({ tab: "today", dutyId: null, company: null, bucket: null, when: null });
  });

  it("밀린 일과 날짜 없는 건은 오늘 할 일 탭의 그 묶음으로 간다", async () => {
    const go = vi.fn();
    const data = work({
      policies: [policy("b1")],
      cases: [workCase("c2", "b1", 1, "found")],
      duties: duties([duty("late", { dueOn: "2026-12-23" })]),
    });
    const root = draw(viewOf({ data, go }));
    await root.click(button(root, "밀린 일 1건 보기"));
    expect(go).toHaveBeenLastCalledWith(expect.objectContaining({ tab: "today", when: "late" }));
    await root.click(button(root, "날짜 없음 1건 보기"));
    expect(go).toHaveBeenLastCalledWith(expect.objectContaining({ tab: "today", when: "later" }));
    expect(textOf(root.tree)).toContain("상시 접수 정책 1건은 신청 마감이 없어");
  });

  it("승인한 일 이름을 쓰고, 뒤로 밀린 안내는 「다시 볼 날」", () => {
    const data = work({
      duties: duties([
        duty("a", { kind: "first_guide" }),
        duty("b", { kind: "guide", movedFrom: "2026-12-20" }),
        duty("b2", { kind: "guide", reason: "asked_later" }),
        duty("c", { kind: "apply", group: "policy" }),
        duty("d", { kind: "review", group: "money" }),
      ]),
    });
    const text = textOf(dayList(draw(viewOf({ data }))));
    for (const name of ["안내 기한", "다시 볼 날", "서류와 신청", "결과 확인"]) expect(text).toContain(name);
    expect(text.split("다시 볼 날")).toHaveLength(3);
  });

  it("휴대폰은 일곱 칸 주 띠와 고른 날의 목록이고 주 단위로 넘긴다", async () => {
    const go = vi.fn();
    const root = draw(viewOf({ data: crowded(), wide: false, go, state: state({ day: DAY }) }));
    const strip = find(root.tree, (node) => propOf(node, "aria-label") === "날짜 고르기")!;
    expect(byTag(strip, "button")).toHaveLength(7);
    expect(byTag(strip, "button").every((b) => String(propOf(b, "className")).split(" ").includes("rounded-xl"))).toBe(true);
    expect(byTag(dayList(root), "button")).toHaveLength(5);
    await root.click(button(root, "다음 주"));
    expect(go).toHaveBeenCalledWith({ day: "2027-01-04" });
  });
});

const before = () =>
  work({
    policies: [policy("b1"), policy("b2")],
    cases: [workCase("c1", "b1", 1, "found"), workCase("c1", "b2", 1, "found")],
    duties: duties([duty("d1", { kind: "first_guide", bucketKey: "b1", policyTitle: "정책 b1" })]),
  });

async function openFirst(view: WorkView) {
  const root = draw(view);
  await root.click(byTag(dayList(root), "button")[0]);
  return root;
}

describe("CalendarTab 서랍", () => {
  it("줄을 누르면 그 건의 작업판이 넓은 서랍에 열리고, 닫기로 닫힌다", async () => {
    const root = await openFirst(viewOf({ data: before() }));
    expect(drawerTitle(root)).toBe("가나다식품 · 첫 정책 안내 하기");
    expect(benchNow()).toMatchObject({ item: { id: workCase("c1", "b1", 1, "found").id }, duty: { id: "d1" }, done: null, back: null, start: null });
    await root.click(button(root, "닫기"));
    await new Promise((resolve) => setTimeout(resolve, 260));
    await root.settle();
    expect(dialog(root)).toBeUndefined();
  });

  it("저장 뒤 다시 읽어 줄이 사라져도 서랍은 그 건에 머문다", async () => {
    const view = viewOf({ data: before() });
    const root = await openFirst(view);
    const done = { id: "d1", kind: "first_guide", customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", bucketKey: "b1", againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: null };
    const data = { ...before(), duties: duties([], { doneToday: [done] }) };
    root.update(<CalendarTab view={viewOf({ data })} />);
    expect(drawerTitle(root)).toBe("가나다식품 · 첫 정책 안내 하기");
    expect(benchNow()).toMatchObject({ item: { bucketKey: "b1" }, duty: { id: "d1" }, done: { id: "d1" } });
  });

  it("서랍에서 정책을 바꾸면 제목과 건이 따라가고, 그 할 일은 넘기지 않는다", async () => {
    const go = vi.fn();
    const root = await openFirst(viewOf({ data: before(), go }));
    await root.act(() => benchNow().view.go({ bucket: "b2" }));
    expect(drawerTitle(root)).toBe("가나다식품 · 정책 b2");
    expect(benchNow()).toMatchObject({ item: { bucketKey: "b2" }, duty: null, done: null });
    expect(go).not.toHaveBeenCalled();
  });

  it("고객 할 일은 서랍 제목에 할 일 이름이, 날 목록 둘째 줄에 까닭이 나온다", async () => {
    const data = before();
    data.duties = duties([duty("m1", { kind: "basics", reason: "materials_missing" })]);
    const root = await openFirst(viewOf({ data }));
    expect(drawerTitle(root)).toBe("가나다식품 · 기본 자료 받기");
    expect(textOf(dayList(root))).toContain("맞는 정책을 정하려면 이 자료가 필요합니다");
  });

  it("「다음 고객」은 서랍을 닫고 오늘 할 일의 남은 건을 연다", async () => {
    const go = vi.fn();
    const data = before();
    data.duties = duties([data.duties!.duties[0]!, duty("d9", { customerKey: "c2", companyName: "라마바테크" })]);
    const root = await openFirst(viewOf({ data, go }));
    expect(benchNow().after).toMatchObject({ left: 1, saved: 0 });
    await root.act(() => benchNow().after!.open());
    expect(dialog(root)).toBeUndefined();
    expect(go).toHaveBeenLastCalledWith({ tab: "today", dutyId: "d9", company: null, bucket: null, when: null });
  });

  it("「고객사 상세」는 서랍을 닫고 연다", async () => {
    const openCompany = vi.fn();
    const root = await openFirst(viewOf({ data: before(), openCompany }));
    await root.act(() => benchNow().view.openCompany!(company("c1", "가나다식품", "김담당")));
    expect(dialog(root)).toBeUndefined();
    expect(openCompany).toHaveBeenCalledTimes(1);
  });

  it("고객사만 있는 통화 약속은 그 고객사의 건을 연다", async () => {
    const data = work({
      companies: [company("c1", "가나다식품", "김담당", { nextContactOn: TODAY })],
      policies: [policy("b1")],
      cases: [workCase("c1", "b1", 2, "guided")],
    });
    const root = await openFirst(viewOf({ data }));
    expect(benchNow()).toMatchObject({ item: { bucketKey: "b1" }, duty: null });
    expect(drawerTitle(root)).toBe("가나다식품 · 정책 b1");
  });
});

// 「강사 질문함」에서 고른 건은 달력에 줄이 없어도 같은 서랍으로 연다.
describe("CalendarTab 질문함에서 연 건", () => {
  const asked = () =>
    work({
      companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당")],
      policies: [policy("b1")],
      cases: [workCase("c1", "b1", 3, "guided")],
    });
  const openWith = (bucketKey: string | null, over: Partial<WorkView["state"]> = {}) => {
    const took = vi.fn();
    const view = viewOf({ data: asked(), state: state(over), picked: { customerKey: "c1", bucketKey, took } });
    return { root: draw(view), view, took };
  };

  it("달력에 없는 건을 서랍으로 열고 한 번만 받는다", async () => {
    const { root, view, took } = openWith("b1");
    await root.settle();

    expect(drawerTitle(root)).toBe("가나다식품 · 정책 b1");
    expect(benchNow().item?.bucketKey).toBe("b1");
    expect(benchNow().duty).toBeNull();
    expect(took).toHaveBeenCalledTimes(1);

    root.update(<CalendarTab view={{ ...view, picked: null }} />);
    await root.settle();
    expect(drawerTitle(root)).toBe("가나다식품 · 정책 b1");
    await root.click(button(root, "닫기"));
    await new Promise((resolve) => setTimeout(resolve, 260));
    await root.settle();
    expect(dialog(root)).toBeUndefined();
  });

  it.each([
    [true, "AI가 맞는 정책을 확인하고 있습니다", "아직 안내할 정책이 없어요"],
    [false, "아직 안내할 정책이 없어요", "확인하고 있습니다"],
  ])("건이 하나도 없는 고객사(확인하는 중: %s)는 그 까닭에 맞는 말을 적는다", async (checking, said, not) => {
    const data = work({ companies: [company("c1", "가나다식품", "김담당", { checking })] });
    const root = draw(viewOf({ data, picked: { customerKey: "c1", bucketKey: null, took: vi.fn() } }));
    await root.settle();
    expect(textOf(dialog(root)!)).toContain(said);
    expect(textOf(dialog(root)!)).not.toContain(not);
  });

  it.each([
    ["정책이 없는 질문", null],
    ["받은 자료에 그 건이 없는 정책", "gone"],
  ])("%s은 고객사 탭과 같은 건을 연다 — 달력에 걸어 둔 담당 · 찾는 말과 상관없이", async (_name, bucketKey) => {
    const { root } = openWith(bucketKey, { owner: "이담당", q: "없는 말" });
    await root.settle();

    expect(drawerTitle(root)).toBe("가나다식품 · 정책 b1");
    expect(benchNow().item?.bucketKey).toBe("b1");
  });
});
