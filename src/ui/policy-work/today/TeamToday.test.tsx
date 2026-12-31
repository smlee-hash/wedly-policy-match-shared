import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkToast, WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { workIndex } from "../work-rows";
import { company, duties, duty, TODAY, work, workCase } from "../work.fixture";
import { ok, reply, stubDesk, unstubDesk } from "./desk.fixture";
import { TodayScreen } from "./TodayScreen";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));
vi.mock("@wedly/ui-shared/design/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
  Toaster: () => null,
}));
vi.mock("@wedly/ui-shared/design/progress", async () => (await import("../kit/design.stub")).progress);
vi.mock("@wedly/ui-shared/design/radio", async () => (await import("../kit/design.stub")).radio);
vi.mock("@wedly/ui-shared/design/radio-card", async () => (await import("../kit/design.stub")).radioCard);
vi.mock("@wedly/ui-shared/design/checkbox-card", async () => (await import("../kit/design.stub")).checkboxCard);
vi.mock("@wedly/ui-shared/design/segmented-control", async () => (await import("../kit/design.stub")).segmented);

beforeEach(stubDesk);
afterEach(unstubDesk);

const ENDPOINTS = { work: "/api/work", duty: "/api/duty", journey: "/api/journey", kpi: { read: "/api/kpi" }, dutyNudge: "/api/nudge", dutyStake: "/api/stake" } as WorkView["endpoints"];
const BOSS = { name: "박대표", manager: true };
const LATE = "2026-12-10";

const docs = duty("d1", { kind: "docs", reason: "materials_missing", bucketKey: "p1", dueOn: LATE, section: "first", card: "docs" });
const call = duty("d2", { customerKey: "c2", companyName: "라마바테크", ownerName: "이담당", section: "today", card: "talk" });
/** 고객사와 이어지지 않은 통화 — 담당 이름이 없고 관리자가 처리한다. 정리할 기록이라 「손대야 할 곳」에는 넣지 않는다. */
const lost = duty("d3", { kind: "call_note", reason: "no_customer", customerKey: "", companyName: "", ownerName: null, ownerRole: "admin", fields: ["memo"], section: "today", card: "talk" });
/** 고객사와 이어지지 않은 약속 — 늦으면 「손대야 할 곳」에 보인다. */
const vow = duty("d5", { ...lost, id: "d5", kind: "promise", reason: "promised_work", fields: ["memo", "date"], dueOn: "2026-12-21", section: "first", card: "talk" });
const nobody = (id: string, customerKey: string, companyName: string, over: Partial<DutyLine> = {}) =>
  duty(id, { kind: "owner", reason: "no_owner", customerKey, companyName, ownerName: null, ownerRole: "admin", fields: ["owner"], version: 5, ...over });

const BEST = "우리 팀 한눈에";
const PEOPLE = "컨설턴트별 고객 관리";
const STOPS = "지금 손대야 할 곳";
const ASSIGN = "담당 정하기";

/** 한 담당이 맡은 고객들 — 관리되는 곳, 연락이 끊긴 곳, 기록이 없는 곳. 담당이 없는 고객은 null. */
const places = (ownerName: string | null, kept: number, silent: number, unknown = 0): DutyPlace[] =>
  Array.from({ length: kept + silent + unknown }, (_, at) => ({
    customerKey: `${ownerName ?? "무"}${at}`,
    companyName: `${ownerName ?? "무담당"} 고객${at}`,
    ownerName,
    place: at < kept ? "dated" : "silent",
    why: at < kept ? null : at < kept + silent ? "silent" : "no_record",
    since: null,
    days: null,
    nextOn: null,
    dutyId: null,
  }));
const month = (rows: Record<string, number>, over: object = {}) => ({
  month: "2026-12",
  mine: null,
  share: null,
  admin: { total: Object.values(rows).reduce((sum, amount) => sum + amount, 0), undated: 0, rows: Object.entries(rows).map(([name, amount]) => ({ name, amount })), ...over },
});

type Answers = { fees?: unknown; peers?: unknown; stakes?: unknown; nudge?: unknown };
/** 따로 읽는 세 주소의 답. 적지 않은 주소는 읽지 못한 것으로 둔다. */
function answer({ fees, peers, stakes, nudge }: Answers, post?: (url: string, body: Record<string, unknown>) => Response | Promise<Response>): void {
  const fail = () => jsonResponse({ success: false, error: { code: "FAILED", message: "못 읽었어요." } }, 500);
  reply.mockImplementation((url, body) => {
    if (url.startsWith("GET /api/kpi")) return fees === undefined ? fail() : ok({ feeMonth: fees, peers });
    if (url.startsWith("GET /api/stake")) return stakes === undefined ? fail() : ok({ customers: stakes });
    if (url.startsWith("GET /api/nudge")) return nudge === undefined ? fail() : ok(nudge);
    return post ? post(url, body) : ok();
  });
}
const posts = () => reply.mock.calls.filter(([url]) => !url.startsWith("GET "));
const refuse = (status: number, code: string, message: string) => jsonResponse({ success: false, error: { code, message } }, status);

async function team(over: Partial<WorkView> = {}, lines: DutyLine[] = [docs, call]) {
  const toasts: WorkToast[] = [];
  let base = viewOf({ data: work({ duties: duties(lines) }), endpoints: ENDPOINTS, viewer: BOSS, notify: (toast) => void toasts.push(toast), ...over });
  let now = base.state;
  const el = () => <TodayScreen view={{ ...base, state: now, go: (patch) => void (now = { ...now, ...patch }) }} />;
  const root = mountTree(el(), { opaque: [Bench, GuidePane] });
  const show = async () => {
    await root.settle();
    root.update(el());
    await root.settle();
  };
  await show();
  const button = (name: string | RegExp): HostNode | undefined =>
    findAll(root.tree, (node) => node.tag === "button").find((node) => {
      const text = String(node.props["aria-label"] ?? textOf(node));
      return typeof name === "string" ? text === name : name.test(text);
    });
  const section = (name: string): HostNode => {
    const found = find(root.tree, (node) => node.tag === "section" && node.props["aria-label"] === name);
    if (!found) throw new Error(`「${name}」 묶음이 없다`);
    return found;
  };
  return {
    text: () => textOf(root.tree),
    part: (name: string) => textOf(section(name)),
    /** 맨 위 카드 셋 — 제목, 이름, 까닭. */
    cards: () => findAll(section(BEST), (node) => node.tag === "h4").map((head) => textOf(find(section(BEST), (node) => node.kids.includes(head))!)),
    /** 컨설턴트마다 한 줄. */
    people: () => find(section(PEOPLE), (node) => node.tag === "ul")!.kids.map((kid) => textOf(kid)),
    rows: (name: string) => findAll(section(name), (node) => node.tag === "tr").slice(1).map(textOf),
    has: (name: string | RegExp) => button(name) !== undefined,
    button,
    press: async (name: string | RegExp) => {
      expect(button(name)?.tag, `「${String(name)}」 단추`).toBe("button");
      await root.click(button(name)!);
      await show();
    },
    /** 서버에서 새 자료가 왔다. */
    reread: async (next: DutyLine[]) => {
      const data = work({ duties: duties(next) });
      base = { ...base, data, index: workIndex(data) };
      await show();
    },
    /** 화면 머리의 「담당자」에서 고른다. */
    pick: async (owner: string) => {
      now = { ...now, owner, dutyId: null, when: null };
      await show();
    },
    state: () => now,
    toasts,
    root,
  };
}

describe("우리 팀 한눈에", () => {
  const data = (list: DutyPlace[]) => work({ duties: duties([docs, call], { places: list }) });
  const three = data([...places("김담당", 8, 2), ...places("이담당", 3, 7), ...places("최담당", 5, 5)]);

  it("관리가 가장 잘 되는 사람 · 성과가 가장 좋은 사람 · 함께 낮은 사람을 이름부터 보인다", async () => {
    answer({ fees: month({ 김담당: 1_000_000, 이담당: 0, 최담당: 12_340_000 }) });
    const page = await team({ data: three });
    expect(page.cards()).toEqual([
      "관리가 가장 잘 되는 사람김담당고객 10곳 가운데 8곳(80%)이 관리되고 있습니다.",
      "성과가 가장 좋은 사람최담당이번 달에 성공보수 12,340,000원을 받았습니다.",
      "관리와 성과가 함께 낮은 사람이담당관리 안 되는 고객이 7곳입니다. 관리와 성과를 모두 비교할 수 있는 3명 가운데 관리 3위 · 성과 3위입니다.",
    ]);
  });

  it("관리는 낮아도 성과가 가장 좋은 사람을 「둘 다 낮은 사람」이라고 하지 않는다", async () => {
    answer({ fees: month({ 김담당: 0, 이담당: 5_000_000 }) });
    const page = await team({ data: data([...places("김담당", 8, 2), ...places("이담당", 3, 7)]) });
    expect(page.cards()[2]).toBe("관리 · 성과가 가장 낮은 사람관리이담당성과김담당관리는 2명, 성과는 2명끼리 비교했습니다.");
  });

  it("통화 · 문자 기록이 모이지 않는 사람은 순위에서 빼고, 뺐다고 적는다", async () => {
    answer({ fees: month({ 김담당: 1, 이담당: 1 }) });
    const page = await team({ data: data([...places("김담당", 8, 2), ...places("이담당", 0, 0, 9)]) });
    expect(page.cards()[0]).toContain("아직 비교할 수 없습니다");
    expect(page.part(BEST)).toContain("통화·문자 기록이 모이지 않아 관리 순위에서 뺀 사람: 이담당");
  });

  it("이번 달에 받은 돈이 아직 없으면 성공보수를 받은 비율로 견준다", async () => {
    const peer = (label: string, n: number) => ({ label, metrics: { feeAll: { rate: (n / 8) * 100, n, d: 8 } } });
    answer({ fees: month({ 김담당: 0, 이담당: 0 }), peers: [peer("김담당", 1), peer("이담당", 4)] });
    const [, result] = (await team({ data: three })).cards();
    expect(result).toBe("성과가 가장 좋은 사람이담당이번 달에 받은 성공보수가 아직 없어, 지금까지 맡은 고객 8곳 가운데 4곳에서 받은 것으로 비교했습니다.");
  });

  it("「성과」 탭에서 고른 기간과 상관없이 지금까지의 것으로 견준다", async () => {
    answer({ fees: month({ 김담당: 0 }) });
    await team({ data: three, state: viewOf({ state: { period: "30d" } as never }).state });
    expect(reply.mock.calls.map(([url]) => url).filter((url) => url.startsWith("GET /api/kpi"))).toEqual(["GET /api/kpi?period=all&group=all"]);
  });

  it("비율이 가장 높은 사람이 둘이면 한 사람의 수가 아니라 같은 비율을 적는다", async () => {
    const peer = (label: string, n: number, d: number) => ({ label, metrics: { feeAll: { rate: (n / d) * 100, n, d } } });
    answer({ fees: month({ 김담당: 0, 이담당: 0, 최담당: 0 }), peers: [peer("김담당", 4, 8), peer("이담당", 6, 12), peer("최담당", 1, 10)] });
    const [, result] = (await team({ data: three })).cards();
    expect(result).toBe("성과가 가장 좋은 사람이담당김담당이번 달에 받은 성공보수가 아직 없어, 지금까지 맡은 고객 가운데 성공보수를 받은 비율로 비교했습니다. 저마다 50%입니다.");
  });

  it("받은 성공보수가 가장 많은 사람이 둘이면 저마다 받은 금액이라고 적는다", async () => {
    answer({ fees: month({ 김담당: 3_000_000, 이담당: 3_000_000, 최담당: 0 }) });
    expect((await team({ data: three })).cards()[1]).toBe("성과가 가장 좋은 사람이담당김담당이번 달에 성공보수를 저마다 3,000,000원 받았습니다.");
  });

  it("입금 기록을 못 읽었으면 비율을 알아도 성과를 견주지 않고 모른다고 한다", async () => {
    const peer = (label: string, n: number) => ({ label, metrics: { feeAll: { rate: (n / 8) * 100, n, d: 8 } } });
    answer({ fees: null, peers: [peer("김담당", 1), peer("이담당", 4)] });
    const [, result, low] = (await team({ data: three })).cards();
    expect(result).toBe("성과가 가장 좋은 사람아직 모릅니다입금 기록을 아직 읽지 못했습니다.");
    expect(low).toBe("관리와 성과가 함께 낮은 사람아직 비교할 수 없습니다입금 기록을 아직 읽지 못했습니다.");
  });

  it("담당이 있는 입금이 없으면 받은 돈이 없다고도, 모두 같다고도 하지 않는다", async () => {
    answer({ fees: month({ 김담당: 0, 이담당: 0 }, { total: 5_000_000 }) });
    expect((await team({ data: three })).cards()[1]).toBe("성과가 가장 좋은 사람아직 없습니다이번 달에 받은 성공보수 가운데 담당이 정해진 것이 아직 없습니다.");
  });

  it("함께 낮은 사람의 등수는 두 순위에 모두 있는 사람끼리의 등수다", async () => {
    answer({ fees: month({ 김담당: 9_000_000, 이담당: 5_000_000, 외부: 1_000_000 }) });
    const page = await team({ data: data([...places("김담당", 8, 2), ...places("이담당", 3, 7), ...places("외부", 0, 0, 9)]) });
    expect(page.cards()[2]).toBe("관리와 성과가 함께 낮은 사람이담당관리 안 되는 고객이 7곳입니다. 관리와 성과를 모두 비교할 수 있는 2명 가운데 관리 2위 · 성과 2위입니다.");
  });

  it("등수의 합은 같고 등수가 서로 다르면 한 사람의 등수를 모두의 것으로 적지 않는다", async () => {
    // 관리 1 · 2 · 3위, 성과 1 · 3 · 2위 — 이담당 5, 최담당 5.
    answer({ fees: month({ 김담당: 9_000_000, 이담당: 1_000_000, 최담당: 5_000_000 }) });
    const page = await team({ data: data([...places("김담당", 9, 1), ...places("이담당", 6, 5), ...places("최담당", 4, 5)]) });
    expect(page.cards()[2]).toBe("관리와 성과가 함께 낮은 사람이담당최담당저마다 관리 안 되는 고객이 5곳입니다. 관리와 성과 등수를 합치면 같습니다.");
  });

  it("두 순위에 모두 있는 사람이 둘이 안 되어도 가장 낮은 사람을 나눠 보인다", async () => {
    answer({ fees: month({ 김담당: 9_000_000, 외부: 1_000_000 }) });
    const page = await team({ data: data([...places("김담당", 8, 2), ...places("이담당", 3, 7), ...places("외부", 0, 0, 9)]) });
    expect(page.cards()[2]).toBe("관리 · 성과가 가장 낮은 사람관리이담당성과외부관리는 2명, 성과는 2명끼리 비교했습니다.");
    await page.press("외부 할 일 보기");
    expect(page.state()).toMatchObject({ tab: "today", owner: "외부" });
  });

  it("두 순위의 가장 낮은 사람이 같으면 함께 비교한 사람이 적어도 한 이름으로 보인다", async () => {
    answer({ fees: month({ 이담당: 1_000_000, 외부: 9_000_000 }) });
    const page = await team({ data: data([...places("김담당", 8, 2), ...places("이담당", 3, 7), ...places("외부", 0, 0, 9)]) });
    expect(page.cards()[2]).toBe("관리와 성과가 함께 낮은 사람이담당관리 안 되는 고객이 7곳입니다. 관리는 2명, 성과는 2명끼리 비교했을 때 모두 가장 낮습니다.");
  });

  it("함께 가장 낮은 두 사람의 관리 안 되는 고객 수가 서로 다르면 한 사람의 수를 적지 않는다", async () => {
    answer({ fees: month({ 이담당: 0, 최담당: 0, 외부: 9_000_000 }) });
    const page = await team({ data: data([...places("김담당", 9, 1), ...places("이담당", 5, 5), ...places("최담당", 10, 10), ...places("외부", 0, 0, 9)]) });
    expect(page.cards()[2]).toBe("관리와 성과가 함께 낮은 사람최담당이담당관리는 3명, 성과는 3명끼리 비교했을 때 모두 가장 낮습니다.");
  });

  it("입금 기록을 읽는 동안에는 못 읽었다고 하지 않고 읽고 있다고 한다", async () => {
    answer({});
    const rest = reply.getMockImplementation()!;
    reply.mockImplementation((url, body) => (url.startsWith("GET /api/kpi") ? new Promise<Response>(() => undefined) : rest(url, body)));
    const page = await team({ data: three });
    expect(page.cards().slice(1)).toEqual(["성과가 가장 좋은 사람읽고 있습니다입금 기록을 읽는 중입니다.", "관리와 성과가 함께 낮은 사람읽고 있습니다입금 기록을 읽는 중입니다."]);
    expect(page.people().map((row) => row.endsWith("읽는 중"))).toEqual([true, true, true, true]);
    expect(page.text()).not.toMatch(/읽지 못했습니다|아직 모름/);
  });

  it("카드의 이름을 누르면 그 사람의 할 일로 간다", async () => {
    answer({ fees: month({ 김담당: 1_000_000, 이담당: 0, 최담당: 0 }) });
    const page = await team({ data: three });
    await page.press("이담당 할 일 보기");
    expect(page.state()).toMatchObject({ tab: "today", owner: "이담당" });
  });
});

describe("컨설턴트별 고객 관리", () => {
  it("이름이 먼저 나오고, 관리 안 됨 · 관리되고 있음 · 단계마다 몇 곳인지 이어진다", async () => {
    answer({ fees: month({ 김담당: 12_340_000 }, { undated: 500_000 }) });
    const list = [...places("김담당", 3, 2), ...places("이담당", 0, 0, 4)];
    const cases = [workCase("김담당0", "p1", 4, "go"), workCase("김담당4", "p1", 4, "go")];
    const page = await team({ data: work({ cases, duties: duties([docs, call], { places: list }) }) });
    const [kim, lee, all] = page.people();
    expect(kim).toMatch(/^김담당맡은 고객 5곳오늘 할 일 0\/1건 끝냄/);
    expect(kim).toMatch(/관리 안 됨\s*2곳|2곳\s*관리 안 됨/);
    expect(kim).toMatch(/관리되고 있음\s*3곳|3곳\s*관리되고 있음/);
    expect(kim).toContain("7일 넘게 연락 없음 2곳");
    expect(kim).toMatch(/2곳신청안 됨 1/);
    expect(kim).toMatch(/12,340,000원$/);
    // 기록이 없는 사람을 「관리 안 됨 0곳」이라고 적으면 잘하고 있다는 말로 읽힌다.
    expect(lee).toContain("통화·문자 기록이 모이지 않습니다.");
    expect(lee).not.toMatch(/관리 안 됨|관리되고 있음/);
    expect(lee).toMatch(/아직 모름$/);
    expect(all).toMatch(/^우리 팀 전체고객 9곳/);
    expect(all).toMatch(/입금일을 안 적은 500,000원은 빠졌습니다\.$/);
  });

  // 옆 메뉴를 펴면 창이 1024 여도 이 칸은 600 남짓이다. 창 폭으로 나누면 단계 이름이 겹친다.
  it("창 폭이 아니라 이 칸의 폭으로 배치를 고른다", async () => {
    const page = await team();
    const list = find(page.root.tree, (node) => node.tag === "section" && node.props["aria-label"] === PEOPLE)!;
    const names = findAll(list, (node) => typeof node.props.className === "string").map((node) => String(node.props.className));
    expect(names.filter((name) => name.split(" ").includes("@container"))).toHaveLength(1);
    expect(names.filter((name) => /(^| )(max-)?(md|lg|xl):/.test(name))).toEqual([]);
  });

  it("휴대폰에서는 고객이 없는 단계를 접는다", async () => {
    const cases = [workCase("김담당0", "p1", 4, "go")];
    const page = await team({ data: work({ cases, duties: duties([], { places: places("김담당", 2, 1) }) }) });
    const list = find(page.root.tree, (node) => node.tag === "section" && node.props["aria-label"] === PEOPLE)!;
    const steps = findAll(list, (node) => node.tag === "li" && String(node.props.className).includes("text-center")).slice(0, 7);
    expect(steps.map((node) => [/^0곳/.test(textOf(node)), String(node.props.className).includes("max-sm:hidden")])).toEqual(steps.map((node) => { const empty = /^0곳/.test(textOf(node)); return [empty, empty]; }));
    expect(steps.filter((node) => /^0곳/.test(textOf(node)))).toHaveLength(5);
  });

  it.each([
    ["읽지 못함", {}],
    ["빈 답", { fees: null }],
    ["관리자 칸이 없는 답", { fees: { month: "2026-12", mine: 0, share: null } }],
  ])("입금 기록이 %s이면 0원으로 적지 않는다", async (_name, answers) => {
    answer(answers);
    const page = await team();
    expect(page.people().map((row) => row.endsWith("아직 모름"))).toEqual([true, true, true]);
    expect(page.cards()[1]).toBe("성과가 가장 좋은 사람아직 모릅니다입금 기록을 아직 읽지 못했습니다.");
    expect(page.part(PEOPLE)).not.toContain("0원");
  });

  it.each([
    ["금액을 감춘 사람", ENDPOINTS],
    ["금액 주소가 없는 앱", { ...ENDPOINTS, kpi: undefined } as WorkView["endpoints"]],
  ])("%s에게는 성과 카드도 성공보수 칸도 없고, 읽지 못했다고 하지 않는다", async (_name, endpoints) => {
    reply.mockImplementation((url) => (url.startsWith("GET /api/kpi") ? ok({ peers: [] }) : ok({ customers: [] })));
    const page = await team({ endpoints });
    expect(page.cards()).toHaveLength(1);
    expect(page.cards()[0]).toMatch(/^관리가 가장 잘 되는 사람/);
    expect(page.part(BEST)).not.toMatch(/성과|성공보수|입금/);
    expect(page.part(PEOPLE)).not.toContain("이번 달 성공보수");
    expect(page.people().filter((row) => row.endsWith("아직 모름"))).toEqual([]);
  });

  it("알 수 없는 까닭이 섞이면 까닭마다 몇 곳인지 적는다", async () => {
    answer({ fees: month({ 김담당: 1 }) });
    const mixed = places("김담당", 4, 0, 3).map((place, at) => (at === 6 ? { ...place, why: "unread" as const } : at === 0 ? { ...place, unsure: "none" as const } : place));
    const page = await team({ data: work({ duties: duties([docs], { places: mixed }) }) });
    expect(page.people()[0]).toContain("알 수 없음: 연락 기록 없음 2곳 · 기록을 읽지 못함 1곳 · 아직 연락이 오가기 전 1곳");
  });

  it("할 일을 못 읽으면 0건 대신 다시 불러오기를 보인다", async () => {
    const page = await team({ data: work({ duties: null }) });
    expect(page.has("다시 불러오기")).toBe(true);
    expect(page.text()).not.toContain("0건");
  });

  it("일부 고객을 못 읽었으면 숫자가 적을 수 있다고 말한다", async () => {
    const page = await team({ data: work({ duties: duties([], { failed: [{ customerKey: "c1", companyName: "가나다식품", part: "marks" }] as never }) }) });
    expect(page.text()).toContain("일부 고객의 할 일을 읽지 못했습니다");
    expect(page.text()).not.toContain("모두 잘 가고 있습니다");
    expect(page.text()).not.toContain("모든 고객에게 담당이 있습니다");
  });
});

describe("단계와 손대야 할 곳", () => {
  it("단계를 누르면 그 단계만 남고, 「전체」로 되돌린다", async () => {
    const page = await team({}, [docs, duty("d4", { ...call, id: "d4", dueOn: "2026-12-21" })]);
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^가나다식품서류 단계.*14일째 멈춤담당김담당/), expect.stringMatching(/^라마바테크/)]);
    expect(page.button("전체 2")?.props["aria-pressed"]).toBe(true);
    await page.press("서류 1");
    expect(page.button("서류 1")?.props["aria-pressed"]).toBe(true);
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^가나다식품/)]);
    await page.press("결과 0");
    expect(page.part(STOPS)).toContain("결과 단계에는 지금 고객이 없습니다.");
    await page.press("전체 2");
    expect(page.rows(STOPS)).toHaveLength(2);
  });

  it("우리가 정한 차례와 연락한 기록이 없는 고객은 표에 남기되 멈췄다고 하지 않는다", async () => {
    const turn = duty("d6", { customerKey: "c3", companyName: "사아자상사", kind: "first_guide", reason: "turn", dueOn: LATE, backlog: true });
    const old = (id: string, companyName: string, facts: DutyLine["facts"]) =>
      duty(id, { customerKey: id, companyName, kind: "first_contact", reason: "never_linked", dueOn: LATE, backlog: true, facts });
    const page = await team({}, [turn, old("d7", "차카타식품", { startedOn: "2026-09-01", assignedOn: "2026-12-14" }), old("d8", "파하상사", { startedOn: "2026-09-01" })]);
    const row = (name: string) => page.rows(STOPS).find((text) => text.includes(name));
    expect(row("사아자상사")).toMatch(/맞는 지원금을 찾았는데 아직 알려 드리지 않았습니다/);
    expect(row("차카타식품")).toMatch(/연락한 기록이 아직 한 번도 없습니다맡은 지 \d+일/);
    expect(row("파하상사")).toMatch(/연락한 기록이 아직 한 번도 없습니다시작한 지 \d+일/);
    expect(page.part(STOPS)).not.toMatch(/일째 멈춤|새 고객/);
    expect(page.part(PEOPLE)).not.toContain("기한 지난 일이 있는 고객");
  });

  it("걸린 성공보수는 금액을 아는 곳만 더하고, 몇 곳인지 함께 적는다", async () => {
    answer({ stakes: { c1: { sum: 3_000_000, known: 1, total: 2 }, c2: { sum: 0, known: 0, total: 1 } } });
    const page = await team({}, [docs, duty("d4", { ...call, id: "d4", dueOn: "2026-12-21" })]);
    expect(page.rows(STOPS)).toEqual([expect.stringContaining("3,000,000원"), expect.stringContaining("아직 모름")]);
    await page.press("서류 1");
    expect(page.part(STOPS)).toContain("서류 단계에 걸린 성공보수 3,000,000원 · 금액을 아는 1곳 합계");
    // 금액을 아는 고객이 없는 단계에서는 「아직 모름」만 있는 칸을 두지 않는다.
    await page.press("연락 1");
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^라마바테크/)]);
    expect(page.part(STOPS)).not.toContain("걸린 성공보수");
  });

  it("아는 금액이 하나도 없으면 그 칸을 만들지 않는다", async () => {
    answer({ stakes: { c1: { sum: 0, known: 0, total: 2 } } });
    expect((await team()).text()).not.toContain("걸린 성공보수");
  });

  it("줄이 많으면 접되, 오늘 마감은 접지 않는다", async () => {
    const many = Array.from({ length: 12 }, (_, at) => company(`k${at}`, `회사${String(at).padStart(2, "0")}`, "김담당"));
    const lines = many.map(({ customerKey, companyName }, at) =>
      at === 11 ? duty("z", { kind: "apply", reason: "apply_before_close", customerKey, companyName, bucketKey: "p1", dueOn: TODAY, applyEnd: TODAY }) : duty(`m${at}`, { kind: "docs", reason: "materials_missing", customerKey, companyName, dueOn: LATE }),
    );
    const page = await team({ data: work({ companies: many, duties: duties(lines) }) });
    expect(page.rows(STOPS)).toHaveLength(11);
    expect(page.part(STOPS)).toContain("회사11");
    expect(page.part(STOPS)).toContain("오늘 마감");
    await page.press("1곳 더 보기");
    expect(page.rows(STOPS)).toHaveLength(12);
  });

  it("고객 열기는 고객사 화면으로, 고객사를 모르는 일은 그 일로 간다", async () => {
    const page = await team({}, [docs, vow]);
    // 고객 수와 섞이지 않게 고객사를 모르는 일은 따로 모은다.
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^가나다식품/)]);
    expect(page.has("전체 1")).toBe(true);
    await page.press("고객사 모름 1");
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^고객사 모름(?!.*단계)/)]);
    expect(page.part(STOPS)).toContain("어느 고객사의 일인지 아직 모르는 할 일입니다.");
    await page.press("고객사 모름 할 일 열기");
    expect(page.state().dutyId).toBe("d5");
    expect(page.text()).toContain("담당 없는 할 일을 보고 있습니다");
    await page.press("우리 팀 보기");
    await page.press("가나다식품 고객 열기");
    expect(page.state()).toMatchObject({ tab: "company", company: "c1", owner: "" });
  });

  it("고객사를 모르는 일만 남았으면 멈춘 고객은 없다고 하고 그 일이 있는 곳을 알린다", async () => {
    const page = await team({}, [vow]);
    expect(page.part(STOPS)).toContain("멈춘 고객이 없습니다. 고객사를 모르는 할 일은 「고객사 모름」에 있습니다.");
    await page.press("고객사 모름 1");
    expect(page.rows(STOPS)).toHaveLength(1);
    // 보고 있던 일이 새 자료에서 모두 정리되면 빈 칸에 갇히지 않고 「전체」로 돌아간다.
    await page.reread([docs]);
    expect(page.has(/^고객사 모름 \d/)).toBe(false);
    expect(page.button("전체 1")?.props["aria-pressed"]).toBe(true);
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^가나다식품/)]);
    // 그런 일이 다시 생겨도 보고 있던 「전체」에서 저절로 옮겨 가지 않는다.
    await page.reread([docs, vow]);
    expect(page.button("전체 1")?.props["aria-pressed"]).toBe(true);
    expect(page.rows(STOPS)).toEqual([expect.stringMatching(/^가나다식품/)]);
  });

  it("업무가 끝난 고객에게 남은 일은 끝난 고객의 일이라고 적는다", async () => {
    const page = await team({ data: work({ duties: duties([docs, { ...call, dueOn: "2026-12-21" }], { finished: ["c1"] }) }) });
    const [first, second] = page.rows(STOPS);
    expect(first).toMatch(/^가나다식품서류 단계 · 업무가 끝난 고객/);
    expect(second).toMatch(/^라마바테크연락 단계(?! ·)/);
  });
});

describe("고객 열기", () => {
  it("고객사 창을 열 수 있으면 이 화면 위에 열고 화면을 옮기지 않는다", async () => {
    const openCompany = vi.fn();
    const page = await team({ openCompany }, [docs, vow]);
    const before = page.state();
    await page.press("가나다식품 고객 열기");
    expect(openCompany.mock.calls.map(([company]) => company.customerKey)).toEqual(["c1"]);
    expect(page.state()).toEqual(before);
  });
});

describe("담당에게 알리기", () => {
  it.each([
    ["꺼짐", { nudge: { on: false } }],
    ["못 읽음", {}],
  ])("%s이면 단추가 없다", async (_name, answers) => {
    answer(answers);
    const page = await team();
    expect(page.has(/알리기$/)).toBe(false);
  });

  it("누르면 할 일 번호를 본문으로만 보내고, 알렸다고 바꾼다", async () => {
    answer({ nudge: { on: true } });
    const page = await team();
    await page.press("가나다식품 담당에게 알리기");
    expect(posts()).toEqual([["/api/nudge", { id: "d1" }]]);
    expect(page.toasts).toEqual([{ text: "담당에게 알렸어요", note: "김담당 담당의 「오늘 할 일」에도 이 일이 있어요." }]);
    expect(page.button("가나다식품 담당에게 알렸어요")?.props.disabled).toBe(true);
  });

  it("오늘 이미 알린 일은 「알렸어요」로 바꾸고, 보내지 못한 일은 다시 누를 수 있다", async () => {
    let turn = 0;
    answer({ nudge: { on: true } }, () => (turn++ === 0 ? refuse(502, "SEND_FAILED", "알리지 못했어요. 다시 눌러 주세요.") : refuse(409, "ALREADY", "오늘 이미 알렸어요.")));
    const page = await team();
    await page.press("가나다식품 담당에게 알리기");
    expect(page.toasts.at(-1)).toEqual({ text: "알리지 못했어요. 다시 눌러 주세요.", tone: "error" });
    await page.press("가나다식품 담당에게 알리기");
    expect(page.toasts.at(-1)?.text).toBe("오늘 이미 알렸어요.");
    expect(page.has("가나다식품 담당에게 알렸어요")).toBe(true);
  });

  it("담당이 없는 일에는 단추가 없다", async () => {
    answer({ nudge: { on: true } });
    const page = await team({}, [{ ...docs, ownerName: null, ownerRole: "admin" }]);
    expect(page.rows(STOPS)[0]).toContain("담당없음");
    expect(page.has(/알리기$/)).toBe(false);
  });
});

describe("이름을 누르면", () => {
  it("그 사람의 할 일을 보고, 우리 팀으로 돌아온다", async () => {
    const page = await team();
    expect(page.people()).toEqual([expect.stringMatching(/^김담당.*기한 지난 일이 있는 고객 1곳/), expect.stringMatching(/^이담당/), expect.stringMatching(/^우리 팀 전체/)]);
    await page.press("이담당 할 일 보기");
    expect(page.state()).toMatchObject({ tab: "today", owner: "이담당" });
    expect(page.text()).toContain("이담당 담당의 할 일을 보고 있습니다");
    expect(page.text()).toContain("라마바테크");
    expect(page.text()).not.toContain("가나다식품");
    await page.press("우리 팀 보기");
    expect(page.text()).toContain(PEOPLE);
  });

  it("담당 이름이 없는 일도 맨 끝 줄로 보이고, 누르면 그 일만 모아 보인다", async () => {
    const page = await team({}, [docs, call, lost, nobody("o1", "c9", "바사아상사")]);
    expect(page.people().at(-2)).toMatch(/^담당 없음고객 \d+곳/);
    await page.press("담당 없는 할 일 보기");
    expect(page.text()).toContain("담당 없는 할 일을 보고 있습니다");
    expect(page.text()).toContain("고객사 모름");
    for (const name of ["가나다식품", "라마바테크", "바사아상사"]) expect(page.text()).not.toContain(name);
  });

  it("담당 없는 화면에는 담당 없는 고객만 세고, 담당을 정하라고 적는다", async () => {
    const unowned = [...places(null, 0, 2), ...places("김담당", 3, 4)];
    const page = await team({ data: work({ duties: duties([docs, call, lost], { places: unowned }) }) });
    await page.press("담당 없는 할 일 보기");
    expect(page.part("오늘 전체")).toContain("담당 없는 고객 2곳");
    expect(page.part("오늘 전체")).toContain("담당이 정해지면 이 고객들의 할 일이 나옵니다.");
    for (const text of ["내 고객", "다음 날짜를 정한 고객", "김담당 고객"]) expect(page.text()).not.toContain(text);
    expect(page.part("다음에 할 일")).toBe("다음에 할 일담당을 정하면 그 담당의 「오늘 할 일」에 나옵니다.2무담당 고객0담당을 정하면 할 일이 나옵니다.담당 없음무담당 고객1담당을 정하면 할 일이 나옵니다.담당 없음");
  });

  it("담당 없는 일을 모두 끝냈어도 「내 고객」이라고 적지 않는다", async () => {
    const page = await team({ data: work({ duties: duties([docs], { places: [...places(null, 0, 2), ...places("김담당", 3, 4)] }) }) });
    await page.press("담당 없는 할 일 보기");
    expect(page.part("오늘 할 일 끝")).toBe("담당 없는 할 일이 남아 있지 않습니다담당 없는 고객 2곳은 담당이 정해지면 할 일이 나옵니다.");
    expect(page.part("오늘 할 차례")).toBe("담당 없는 할 일이 남아 있지 않습니다.");
  });

  it("위에서 담당자를 고르면 그 담당의 할 일만 보이고, 담당 없는 일을 보던 중이었어도 「전체」는 우리 팀으로 간다", async () => {
    const page = await team({}, [docs, call, lost]);
    await page.press("담당 없는 할 일 보기");
    await page.pick("이담당");
    expect(page.text()).toContain("이담당 담당의 할 일을 보고 있습니다");
    expect(page.text()).toContain("라마바테크");
    expect(page.text()).not.toContain("가나다식품");
    await page.pick("");
    expect(page.text()).toContain(PEOPLE);
    expect(page.text()).not.toContain("담당 없는 할 일을 보고 있습니다");
  });

  it("담당 없는 일이 없으면 그 줄을 만들지 않는다", async () => {
    expect((await team({}, [docs, nobody("o1", "c9", "바사아상사")])).part(PEOPLE)).not.toContain("담당 없음");
  });
});

describe("담당 정하기", () => {
  const lines = [docs, nobody("o1", "c8", "하하물산"), nobody("o2", "c9", "바사아상사", { reason: "no_account" })];

  type Page = Awaited<ReturnType<typeof team>>;
  /** 하하물산의 담당을 고르는 자리. 정하고 나면 없어진다. */
  const picker = (page: Page) => findAll(page.root.tree, (node) => node.props["aria-label"] === "하하물산 담당 고르기");
  const undo = async (page: Page) => {
    await page.root.act(() => page.toasts[0].undo!());
    await page.root.settle();
  };

  it("이름을 누르면 저장하고, 새로 읽고, 누구로 정했는지 알린다", async () => {
    answer({});
    const reload = vi.fn(async () => {});
    const page = await team({ reload }, lines);
    expect(page.part(ASSIGN)).toContain("담당 정하기 2곳");
    expect(page.part(ASSIGN)).toContain("담당자의 계정이 없습니다");
    const [group] = picker(page);
    expect(findAll(group, (node) => node.tag === "button").map(textOf)).toEqual(["김담당", "이담당"]);
    await page.root.click(buttonsWith(group, "이담당")[0]);
    await page.root.settle();
    expect(posts()).toEqual([["/api/duty", { id: "o1", version: 5, action: "save", values: { owner: "이담당" } }]]);
    expect(page.toasts).toEqual([{ text: "담당을 정했어요", note: "하하물산 · 이담당", undo: expect.any(Function) }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("새 자료에서 그 고객의 담당이 또 비어 있으면 다시 고를 수 있다", async () => {
    answer({});
    const page = await team({}, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    expect(page.part(ASSIGN)).toContain("하하물산 · 이담당");
    await page.reread([docs, lines[2]]);
    expect(page.part(ASSIGN)).toContain("하하물산 · 이담당");
    await page.reread(lines);
    expect(page.part(ASSIGN)).not.toContain("하하물산 · 이담당");
    expect(picker(page)).toHaveLength(1);
    // 그 뒤에 다른 사람이 정했으면 앞서 정한 이름을 다시 꺼내지 않는다.
    await page.reread([docs, lines[2]]);
    expect(page.part(ASSIGN)).not.toContain("하하물산");
  });

  it("잇달아 정할 때, 앞 저장 뒤에 읽은 자료가 늦게 와도 뒤에 정한 고객을 다시 고르게 하지 않는다", async () => {
    let finish = () => {};
    const second = new Promise<Response>((resolve) => void (finish = () => resolve(ok())));
    answer({}, (_url, body) => (body.id === "o2" ? second : ok()));
    // 새 자료는 아래에서 직접 보낸다.
    const page = await team({ reload: () => new Promise<void>(() => {}) }, lines);
    const other = () => findAll(page.root.tree, (node) => node.props["aria-label"] === "바사아상사 담당 고르기");
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    expect(page.part(ASSIGN)).toContain("담당 정하기 1곳");
    await page.root.click(buttonsWith(other()[0], "김담당")[0]);
    // 첫 저장 뒤에 읽은 자료 — 둘째 저장은 아직 들어 있지 않다.
    await page.reread([docs, lines[2]]);
    finish();
    await page.root.settle();
    expect(other()).toHaveLength(0);
    expect(page.part(ASSIGN)).toContain("바사아상사 · 김담당");
    expect(page.part(ASSIGN)).not.toMatch(/담당 정하기 \d곳/);
  });

  it("정한 고객을 다시 읽는 동안 다른 고객의 답이 먼저 와도 정한 담당을 그대로 보인다", async () => {
    answer({});
    let read = () => {};
    const page = await team({ reload: () => new Promise<void>((resolve) => void (read = resolve)) }, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();

    // 이 고객의 새 자료는 아직 들어 있지 않다.
    await page.reread([...lines]);
    expect(page.part(ASSIGN)).toContain("하하물산 · 이담당");
    expect(picker(page)).toHaveLength(0);

    // 이 고객을 다시 읽었는데도 담당이 비어 있으면 다시 고르게 한다.
    await page.root.act(() => read());
    await page.root.settle();
    expect(page.part(ASSIGN)).not.toContain("하하물산 · 이담당");
    expect(picker(page)).toHaveLength(1);
  });

  it("새 자료가 온 뒤에 되돌려도 다음 자료를 기다리지 않고 다시 고를 수 있다", async () => {
    answer({});
    const page = await team({}, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    await page.reread([docs, lines[2]]);
    await undo(page);
    expect(picker(page)).toHaveLength(1);
    expect(page.part(ASSIGN)).toContain("담당 정하기 2곳");
    // 되돌린 것이 담긴 자료가 오면 한 번만 보인다.
    await page.reread(lines);
    expect(picker(page)).toHaveLength(1);
    expect(page.part(ASSIGN)).toContain("담당 정하기 2곳");
  });

  it("잘못 눌렀으면 새로 읽는 동안에도 알림에서 바로 되돌린다", async () => {
    answer({});
    // 새 자료가 아직 오지 않았다.
    const reload = vi.fn(() => new Promise<void>(() => {}));
    const page = await team({ reload }, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    expect(picker(page)).toHaveLength(0);
    await undo(page);
    expect(picker(page)).toHaveLength(1);
    expect(posts().map(([, sent]) => sent)).toEqual([
      { id: "o1", version: 5, action: "save", values: { owner: "이담당" } },
      { id: "o1", version: 5, action: "undo", values: {} },
    ]);
    expect(page.toasts.slice(1)).toEqual([{ text: "담당 정한 것을 되돌렸어요", note: "하하물산" }]);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("다른 고객을 저장하는 중에 되돌리기를 눌러도 묻히지 않는다", async () => {
    let finish = () => {};
    const second = new Promise<Response>((resolve) => void (finish = () => resolve(ok())));
    answer({}, (_url, body) => (body.id === "o2" ? second : ok()));
    const page = await team({}, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    await page.press("김담당");
    await undo(page);
    expect(posts().map(([, sent]) => [sent.id, sent.action])).toEqual([["o1", "save"], ["o2", "save"]]);
    finish();
    await page.root.settle();
    await page.root.settle();
    expect(posts().map(([, sent]) => [sent.id, sent.action])).toEqual([["o1", "save"], ["o2", "save"], ["o1", "undo"]]);
    expect(page.toasts.map(({ text }) => text)).toEqual(["담당을 정했어요", "담당을 정했어요", "담당 정한 것을 되돌렸어요"]);
  });

  it("되돌리지 못하면 까닭을 알리고 정한 담당을 그대로 보인다", async () => {
    let tries = 0;
    answer({}, () => (tries++ === 0 ? ok() : refuse(409, "STALE", "그사이 다른 사람이 바꿨어요.")));
    const page = await team({}, lines);
    await page.root.click(buttonsWith(picker(page)[0], "이담당")[0]);
    await page.root.settle();
    await undo(page);
    expect(picker(page)).toHaveLength(0);
    expect(page.toasts.slice(1)).toEqual([{ text: "그사이 다른 사람이 바꿨어요.", tone: "error" }]);
  });

  it("저장하지 못하면 정했다고 하지 않는다", async () => {
    answer({}, () => refuse(409, "STALE", "다른 사람이 먼저 바꿨어요."));
    const reload = vi.fn(async () => {});
    const page = await team({ reload }, lines);
    await page.press("김담당");
    expect(page.toasts).toEqual([{ text: "다른 사람이 먼저 바꿨어요.", tone: "error" }]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("정할 고객이 없으면 그렇다고 말한다", async () => {
    expect((await team()).part(ASSIGN)).toContain("담당을 정할 고객이 없습니다.");
  });

  describe("해피콜", () => {
    const called = nobody("o1", "c8", "하하물산", { facts: { happycall: "done" } });
    const waiting = nobody("o2", "c9", "바사아상사", { facts: { happycall: "not_yet" } });
    const group = (page: Page, name: string) => findAll(page.root.tree, (node) => node.tag === "section" && node.props["aria-label"] === name);

    it("해피콜을 마친 고객만 담당을 고르고, 안 한 고객은 해피콜부터 하게 한다", async () => {
      const openCompany = vi.fn();
      const lines = [docs, called, waiting];
      const page = await team({ openCompany, data: work({ companies: [company("c9", "바사아상사", "김담당"), company("c8", "하하물산", "이담당")], duties: duties(lines) }) }, lines);
      const [done] = group(page, "해피콜 완료");
      const [before] = group(page, "해피콜 전");
      expect(textOf(done)).toContain("하하물산");
      expect(textOf(done)).not.toContain("바사아상사");
      expect(findAll(done, (node) => node.tag === "button").map(textOf)).toEqual(["김담당", "이담당"]);
      expect(textOf(before)).toContain("바사아상사");
      // 해피콜 전에는 담당 이름이 없고, 해피콜을 적는 고객사 정보만 열린다.
      expect(findAll(before, (node) => node.tag === "button").map(textOf)).toEqual(["고객사 정보"]);
      await page.root.click(buttonsWith(before, "고객사 정보")[0]);
      expect(openCompany.mock.calls.map(([company]) => company.customerKey)).toEqual(["c9"]);
    });

    it("한쪽이 비면 그 묶음을 만들지 않는다", async () => {
      const page = await team({}, [docs, called]);
      expect(group(page, "해피콜 완료")).toHaveLength(1);
      expect(group(page, "해피콜 전")).toHaveLength(0);
    });

    it("해피콜 기록을 읽지 못했으면 모른다고 하고 담당은 정할 수 있다", async () => {
      const page = await team({}, [docs, nobody("o1", "c8", "하하물산", { facts: { happycall: null } })]);
      expect(page.part(ASSIGN)).toContain("해피콜 기록을 읽지 못했습니다");
      expect(picker(page)).toHaveLength(1);
    });
  });

  it("한 고객의 기록만 못 읽었으면 그 고객을 「해피콜 완료」에 섞지 않는다", async () => {
    const lines = [
      docs,
      nobody("o1", "c8", "하하물산", { facts: { happycall: "done" } }),
      nobody("o2", "c9", "바사아상사", { facts: { happycall: null } }),
    ];
    const page = await team({}, lines);
    const group = (name: string) => find(page.root.tree, (node) => node.tag === "section" && node.props["aria-label"] === name)!;
    expect(textOf(group("해피콜 완료"))).toContain("하하물산");
    expect(textOf(group("해피콜 완료"))).toContain("담당 컨설턴트를 정해 주세요.");
    expect(textOf(group("해피콜 완료"))).not.toContain("바사아상사");
    expect(textOf(group("해피콜 기록을 읽지 못함"))).toContain("바사아상사");
    expect(textOf(group("해피콜 기록을 읽지 못함"))).toContain("확인한 뒤 담당을 정해 주세요.");
    for (const name of ["해피콜 완료", "해피콜 기록을 읽지 못함"]) expect(findAll(group(name), (node) => node.tag === "button").map(textOf)).toEqual(["김담당", "이담당"]);
  });

  it("담당을 정하지 않는 앱에는 단추 없이 몇 곳인지만 보인다", async () => {
    const index = workIndex(work({ duties: duties(lines, { noOwner: ["c8", "c9", ""] }) }), true, false);
    const page = await team({ index, data: index.data, noAssign: true });
    expect(page.text()).toContain("담당 없는 고객이 2곳 있습니다.");
    expect(page.text()).not.toContain(ASSIGN);
    expect(page.has("이담당")).toBe(false);
  });
});

describe("누구에게 무엇이 보이나", () => {
  it("맡은 고객이 있는 관리자는 우리 팀과 내 할 일을 오간다", async () => {
    const page = await team({ viewer: { name: "김담당", manager: true } });
    expect(page.button("우리 팀")?.props["aria-pressed"]).toBe(true);
    await page.press("내 할 일");
    expect(page.state().owner).toBe("김담당");
    expect(page.text()).toContain("오늘 할 일");
    expect(page.text()).not.toContain("라마바테크");
    await page.press("우리 팀");
    expect(page.text()).toContain(PEOPLE);
  });

  it("맡은 고객이 없는 관리자에게는 내 할 일 단추가 없다", async () => {
    expect((await team()).has("내 할 일")).toBe(false);
    // 이름이 빈 관리자를 담당 없는 고객의 담당으로 보지 않는다.
    expect((await team({ viewer: { name: "", manager: true } })).has("내 할 일")).toBe(false);
  });

  it("담당 정하기를 눌러 오면 우리 팀 화면에서 정한다", async () => {
    const page = await team({ state: { ...viewOf().state, dutyId: "o1" } }, [docs, nobody("o1", "c9", "바사아상사")]);
    expect(page.part(ASSIGN)).toContain("바사아상사");
  });

  it("컨설턴트에게는 팀 화면이 없고, 팀 숫자를 읽지도 않는다", async () => {
    const page = await team({ viewer: { name: "김담당", manager: false } }, [docs]);
    for (const name of [BEST, PEOPLE, STOPS, ASSIGN]) expect(page.text()).not.toContain(name);
    expect(reply.mock.calls.filter(([url]) => /kpi|stake|nudge/.test(url))).toEqual([]);
  });
});
