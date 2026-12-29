import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import { GuidePane } from "../guide/GuideTab";
import type { WorkToast, WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { workIndex } from "../work-rows";
import { company, duties, duty, TODAY, work } from "../work.fixture";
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

type Answers = { fees?: unknown; stakes?: unknown; nudge?: unknown };
/** 따로 읽는 세 주소의 답. 적지 않은 주소는 읽지 못한 것으로 둔다. */
function answer({ fees, stakes, nudge }: Answers, post?: (url: string, body: Record<string, unknown>) => Response): void {
  const fail = () => jsonResponse({ success: false, error: { code: "FAILED", message: "못 읽었어요." } }, 500);
  reply.mockImplementation((url, body) => {
    if (url.startsWith("GET /api/kpi")) return fees === undefined ? fail() : ok({ feeMonth: fees });
    if (url.startsWith("GET /api/stake")) return stakes === undefined ? fail() : ok({ customers: stakes });
    if (url.startsWith("GET /api/nudge")) return nudge === undefined ? fail() : ok(nudge);
    return post ? post(url, body) : ok();
  });
}
const posts = () => reply.mock.calls.filter(([url]) => !url.startsWith("GET "));
const refuse = (status: number, code: string, message: string) => jsonResponse({ success: false, error: { code, message } }, status);

async function team(over: Partial<WorkView> = {}, lines: DutyLine[] = [docs, call]) {
  const toasts: WorkToast[] = [];
  const base = viewOf({ data: work({ duties: duties(lines) }), endpoints: ENDPOINTS, viewer: BOSS, notify: (toast) => void toasts.push(toast), ...over });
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
  return {
    text: () => textOf(root.tree),
    part: (id: string) => textOf(find(root.tree, (node) => node.props["aria-labelledby"] === id)!),
    totals: () => find(root.tree, (node) => node.props["aria-label"] === "오늘 우리 팀")!,
    rows: (id: string) => findAll(find(root.tree, (node) => node.props["aria-labelledby"] === id)!, (node) => node.tag === "tr").slice(1).map(textOf),
    has: (name: string | RegExp) => button(name) !== undefined,
    button,
    press: async (name: string | RegExp) => {
      expect(button(name)?.tag, `「${String(name)}」 단추`).toBe("button");
      await root.click(button(name)!);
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

describe("숫자 카드 넷", () => {
  it("받은 성공보수 · 오늘 할 일 · 늦은 일 · 놓친 고객을 차례로 보인다", async () => {
    answer({ fees: { month: "2026-12", mine: null, share: null, admin: { total: 12_340_000, undated: 500_000, rows: [{ name: "김담당", amount: 12_340_000 }] } } });
    const data = work({ duties: duties([docs, call], { noDuty: ["c2"] }) });
    const page = await team({ data });
    const cards = page.totals().kids.map(textOf);
    expect(cards).toEqual([
      expect.stringMatching(/^이번 달 받은 성공보수1,234만 원.*입금일을 안 적은 50만\u00a0원은 빠졌어요$/),
      expect.stringMatching(/^오늘 할 일0 \/ 2건/),
      expect.stringMatching(/^늦은 일1건/),
      expect.stringMatching(/^놓친 고객1곳/),
    ]);
    expect(page.rows("team-owners")[0]).toContain("1,234만 원");
  });

  it.each([
    ["읽지 못함", {}],
    ["빈 답", { fees: null }],
    ["관리자 칸이 없는 답", { fees: { month: "2026-12", mine: 0, share: null } }],
  ])("입금 기록이 %s이면 0원으로 적지 않는다", async (_name, answers) => {
    answer(answers);
    const page = await team();
    const [fee] = page.totals().kids.map(textOf);
    expect(fee).toContain("아직 모름");
    expect(fee).not.toMatch(/\d/);
    expect(page.part("team-owners")).not.toContain("이번 달 받은 성공보수");
  });

  it("할 일을 못 읽으면 0건 대신 다시 불러오기를 보인다", async () => {
    const page = await team({ data: work({ duties: null }) });
    expect(page.has("다시 불러오기")).toBe(true);
    expect(page.text()).not.toContain("0건");
  });

  it("일부 고객을 못 읽었으면 숫자가 적을 수 있다고 말한다", async () => {
    const page = await team({ data: work({ duties: duties([], { failed: [{ customerKey: "c1", companyName: "가나다식품", part: "marks" }] as never }) }) });
    expect(page.text()).toContain("일부 고객의 할 일을 읽지 못했어요");
    expect(page.text()).not.toContain("모두 잘 가고 있어요");
    expect(page.text()).not.toContain("모든 고객에게 담당이 있어요");
  });
});

describe("단계와 손대야 할 곳", () => {
  it("단계를 누르면 그 단계만 남고, 모두 보기로 되돌린다", async () => {
    const page = await team({}, [docs, duty("d4", { ...call, id: "d4", dueOn: "2026-12-21" })]);
    expect(page.rows("team-stops")).toEqual([expect.stringMatching(/^가나다식품서류 단계.*14일째 멈춤담당김담당/), expect.stringMatching(/^라마바테크/)]);
    await page.press(/^서류/);
    expect(page.part("team-stops")).toContain("지금 손대야 할 곳 — 서류");
    expect(page.rows("team-stops")).toHaveLength(1);
    await page.press("모두 보기");
    expect(page.rows("team-stops")).toHaveLength(2);
    await page.press(/^결과/);
    expect(page.part("team-stops")).toContain("결과 단계에는 지금 고객이 없어요.");
    await page.press("모두 보기");
    const color = (status: string) => findAll(page.root.tree, (node) => node.tag === "span" && textOf(node).trim() === status).at(-1)!.props.className;
    expect(color("지금은 없어요")).toContain("text-wedly-t2");
  });

  it("늦은 일이 있는 단계는 멈춘 단계가 아니어도 빨간 글자로 말한다", async () => {
    const page = await team({}, [{ ...docs, dueOn: "2026-12-22" }]);
    const status = findAll(page.root.tree, (node) => node.tag === "span" && textOf(node).trim() === "1곳이 늦었어요").at(-1)!;
    expect(status.props.className).toContain("text-wedly-red-ink");
  });

  it("우리가 정한 차례와 연락한 기록이 없는 고객은 표에 남기되 멈췄다고 하지 않는다", async () => {
    const turn = duty("d6", { customerKey: "c3", companyName: "사아자상사", kind: "first_guide", reason: "turn", dueOn: LATE, backlog: true });
    const old = (id: string, companyName: string, facts: DutyLine["facts"]) =>
      duty(id, { customerKey: id, companyName, kind: "first_contact", reason: "never_linked", dueOn: LATE, backlog: true, facts });
    const page = await team({}, [turn, old("d7", "차카타식품", { startedOn: "2026-09-01", assignedOn: "2026-12-14" }), old("d8", "파하상사", { startedOn: "2026-09-01" })]);
    const row = (name: string) => page.rows("team-stops").find((text) => text.includes(name));
    expect(row("사아자상사")).toMatch(/맞는 지원금을 찾았는데 아직 알려 드리지 않았어요/);
    expect(row("차카타식품")).toMatch(/연락한 기록이 아직 한 번도 없어요맡은 지 \d+일/);
    expect(row("파하상사")).toMatch(/연락한 기록이 아직 한 번도 없어요시작한 지 \d+일/);
    expect(page.part("team-stops")).not.toMatch(/일째 멈춤|새 고객/);
    expect(textOf(page.totals())).toContain("늦은 일0건");
  });

  it("걸린 성공보수는 금액을 아는 곳만 더하고, 몇 곳인지 함께 적는다", async () => {
    answer({ stakes: { c1: { sum: 3_000_000, known: 1, total: 2 }, c2: { sum: 0, known: 0, total: 1 } } });
    const page = await team({}, [docs, duty("d4", { ...call, id: "d4", dueOn: "2026-12-21" })]);
    expect(page.part("team-steps")).toContain("걸린 성공보수 300만\u00a0원 · 금액을 아는 1곳 합계");
    expect(page.rows("team-stops")).toEqual([expect.stringContaining("300만 원"), expect.stringContaining("아직 모름")]);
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
    expect(page.rows("team-stops")).toHaveLength(11);
    expect(page.part("team-stops")).toContain("회사11");
    expect(page.part("team-stops")).toContain("오늘 마감");
    await page.press("1곳 더 보기");
    expect(page.rows("team-stops")).toHaveLength(12);
  });

  it("고객 열기는 고객사 화면으로, 고객사를 모르는 일은 그 일로 간다", async () => {
    const page = await team({}, [docs, vow]);
    expect(page.rows("team-stops")[1]).toContain("고객사 모름");
    await page.press("고객사 모름 할 일 열기");
    expect(page.state().dutyId).toBe("d5");
    expect(page.text()).toContain("담당 없는 할 일을 보고 있습니다");
    await page.press("우리 팀 보기");
    await page.press("가나다식품 고객 열기");
    expect(page.state()).toMatchObject({ tab: "company", company: "c1", owner: "" });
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
    expect(page.text()).not.toContain("알릴 수 있어요");
  });

  it("누르면 할 일 번호를 본문으로만 보내고, 알렸다고 바꾼다", async () => {
    answer({ nudge: { on: true } });
    const page = await team();
    expect(page.text()).toContain("아래 표에서 담당에게 알릴 수 있어요");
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
    expect(page.rows("team-stops")[0]).toContain("담당없음");
    expect(page.has(/알리기$/)).toBe(false);
  });
});

describe("컨설턴트별 오늘", () => {
  it("이름을 누르면 그 사람의 할 일을 보고, 우리 팀으로 돌아온다", async () => {
    const page = await team();
    expect(page.rows("team-owners")).toEqual([expect.stringMatching(/^김담당.*0 \/ 1건.*1건/), expect.stringMatching(/^이담당/)]);
    await page.press("이담당 할 일 보기");
    expect(page.state()).toMatchObject({ tab: "today", owner: "이담당" });
    expect(page.text()).toContain("이담당 담당의 할 일을 보고 있습니다");
    expect(page.text()).toContain("라마바테크");
    expect(page.text()).not.toContain("가나다식품");
    await page.press("우리 팀 보기");
    expect(page.text()).toContain("고객이 지금 있는 단계");
  });

  it("담당 이름이 없는 일도 맨 끝 줄로 보이고, 누르면 그 일만 모아 보인다", async () => {
    const page = await team({}, [docs, call, lost, nobody("o1", "c9", "바사아상사")]);
    expect(page.rows("team-owners").at(-1)).toMatch(/^담당 없는 일/);
    await page.press("담당 없는 할 일 보기");
    expect(page.text()).toContain("담당 없는 할 일을 보고 있습니다");
    expect(page.text()).toContain("고객사 모름");
    for (const name of ["가나다식품", "라마바테크", "바사아상사"]) expect(page.text()).not.toContain(name);
  });

  it("위에서 담당자를 고르면 그 담당의 할 일만 보이고, 담당 없는 일을 보던 중이었어도 「전체」는 우리 팀으로 간다", async () => {
    const page = await team({}, [docs, call, lost]);
    await page.press("담당 없는 할 일 보기");
    await page.pick("이담당");
    expect(page.text()).toContain("이담당 담당의 할 일을 보고 있습니다");
    expect(page.text()).toContain("라마바테크");
    expect(page.text()).not.toContain("가나다식품");
    await page.pick("");
    expect(page.text()).toContain("고객이 지금 있는 단계");
    expect(page.text()).not.toContain("담당 없는 할 일을 보고 있습니다");
  });

  it("담당 없는 일이 없으면 그 줄을 만들지 않는다", async () => {
    expect((await team({}, [docs, nobody("o1", "c9", "바사아상사")])).part("team-owners")).not.toContain("담당 없는 일");
  });
});

describe("담당 정하기", () => {
  const lines = [docs, nobody("o1", "c8", "하하물산"), nobody("o2", "c9", "바사아상사", { reason: "no_account" })];

  it("이름을 누르면 저장하고, 새로 읽고, 누구로 정했는지 알린다", async () => {
    answer({});
    const reload = vi.fn(async () => {});
    const page = await team({ reload }, lines);
    expect(page.part("team-assign")).toContain("담당 정하기 2곳");
    expect(page.part("team-assign")).toContain("담당자의 계정이 없어요");
    const [group] = findAll(page.root.tree, (node) => node.props["aria-label"] === "하하물산 담당 고르기");
    expect(findAll(group, (node) => node.tag === "button").map(textOf)).toEqual(["김담당", "이담당"]);
    await page.root.click(buttonsWith(group, "이담당")[0]);
    await page.root.settle();
    expect(posts()).toEqual([["/api/duty", { id: "o1", version: 5, action: "save", values: { owner: "이담당" } }]]);
    expect(page.toasts).toEqual([{ text: "담당을 정했어요", note: "하하물산 · 이담당" }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("저장하지 못하면 정했다고 하지 않는다", async () => {
    answer({}, () => refuse(409, "STALE", "다른 사람이 먼저 바꿨어요."));
    const reload = vi.fn(async () => {});
    const page = await team({ reload }, lines);
    await page.press("김담당");
    expect(page.toasts).toEqual([{ text: "다른 사람이 먼저 바꿨어요.", tone: "error" }]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("모두 정해졌으면 그렇다고 말한다", async () => {
    expect((await team()).part("team-assign")).toContain("모든 고객에게 담당이 있어요.");
  });

  it("담당을 정하지 않는 앱에는 단추 없이 몇 곳인지만 보인다", async () => {
    const index = workIndex(work({ duties: duties(lines, { noOwner: ["c8", "c9", ""] }) }), true, false);
    const page = await team({ index, data: index.data, noAssign: true });
    expect(page.text()).toContain("담당 없는 고객이 2곳 있어요.");
    expect(page.text()).not.toContain("담당 정하기");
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
    expect(page.text()).toContain("고객이 지금 있는 단계");
  });

  it("맡은 고객이 없는 관리자에게는 내 할 일 단추가 없다", async () => {
    expect((await team()).has("내 할 일")).toBe(false);
  });

  it("담당 정하기를 눌러 오면 우리 팀 화면에서 정한다", async () => {
    const page = await team({ state: { ...viewOf().state, dutyId: "o1" } }, [docs, nobody("o1", "c9", "바사아상사")]);
    expect(page.part("team-assign")).toContain("바사아상사");
  });

  it("컨설턴트에게는 팀 화면이 없고, 팀 숫자를 읽지도 않는다", async () => {
    const page = await team({ viewer: { name: "김담당", manager: false } }, [docs]);
    expect(page.text()).not.toContain("컨설턴트별 오늘");
    expect(reply.mock.calls.filter(([url]) => /kpi|stake|nudge/.test(url))).toEqual([]);
  });
});
