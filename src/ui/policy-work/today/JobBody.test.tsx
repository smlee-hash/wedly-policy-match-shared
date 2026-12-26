import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, byTag, find, jsonResponse, mountTree, textOf, type HostNode } from "../../policy-deadline/test-kit";
import { Bench } from "../Bench";
import type { WorkToast, WorkView } from "../screen-types";
import { viewOf } from "../view.fixture";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "../work.fixture";
import { TodayScreen } from "./TodayScreen";
import type { TodayLine } from "./today-line";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const reply = vi.fn<(url: string, body: Record<string, unknown>) => Response>();
const sent = () => reply.mock.calls.filter(([url]) => url !== "/api/money");
const ok = (data: unknown = {}) => jsonResponse({ success: true, data });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T01:00:00.000Z`), toFake: ["Date"] });
  vi.stubGlobal("window", { innerHeight: 800, setInterval: () => 1, clearInterval: () => {}, matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", { getElementById: () => null });
  reply.mockReset().mockImplementation(() => ok());
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => reply(url, JSON.parse(String(init.body))));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ENDPOINTS = { work: "/api/work", duty: "/api/duty", journey: "/api/journey", dutyMoney: "/api/money" };
const PLACES = { apply: [4, "go"], review: [5, "applied"], answer: [3, "guided"] } as const;

/** 눌러서 바뀐 주소가 다시 화면으로 들어오는 화면 한 벌. */
async function open(lines: DutyLine[], over: Partial<WorkView> = {}, url: string | null = "https://apply.example.kr/1") {
  const toasts: WorkToast[] = [];
  const openCompany = vi.fn();
  const cases = lines.filter((line) => line.bucketKey).map((line) => {
    const [stage, place] = PLACES[line.kind as keyof typeof PLACES] ?? [6, "won"];
    return workCase(line.customerKey, line.bucketKey!, stage, place, { version: 7 });
  });
  const data = work({
    companies: [company("c1", "가나다식품", "김담당", { phone: "010-0000-0000", industry: "제조" }), company("c2", "라마바테크", "김담당", { phone: "010-0000-0001" })],
    policies: [policy("p1", { title: "새싹 자금", url })],
    cases,
    duties: duties(lines),
  });
  const base = viewOf({ data, endpoints: ENDPOINTS, openCompany, notify: (toast) => void toasts.push(toast), ...over });
  let now = base.state;
  const el = () => <TodayScreen view={{ ...base, state: now, go: (patch) => void (now = { ...now, ...patch }) }} />;
  const root = mountTree(el(), { opaque: [Bench] });
  const show = async () => {
    await root.settle();
    root.update(el());
    await root.settle();
  };
  await show();
  const card = (): HostNode => find(root.tree, (node) => node.props["aria-label"] === "지금 할 일")!;
  return {
    root,
    toasts,
    openCompany,
    card,
    text: () => textOf(card()),
    press: async (name: string | RegExp) => {
      const found = buttonsWith(card(), name);
      expect(found.length, `「${String(name)}」 단추`).toBeGreaterThan(0);
      await root.click(found[0]);
      await show();
    },
    type: async (id: string, value: string) => {
      const field = find(card(), (node) => node.props.id === id)!;
      expect(field?.props.id, "적는 칸").toBe(id);
      await root.act(() => (field.props.onChange as (event: unknown) => void)({ target: { value } }));
      await show();
    },
    row: async (name: string) => {
      const list = find(root.tree, (node) => node.props["aria-label"] === "오늘 할 차례")!;
      const [button] = buttonsWith(list, new RegExp(name));
      await root.click(button);
      await show();
    },
    undo: async () => {
      await root.act(() => toasts[toasts.length - 1].undo!());
      await show();
    },
    show,
  };
}

const first = duty("d1", { reason: "newly_assigned", fields: ["memo", "date"], version: 3 });
const second = duty("d2", { reason: "newly_assigned", fields: ["memo", "date"], customerKey: "c2", companyName: "라마바테크" });
const staged = (kind: DutyLine["kind"], over: Partial<DutyLine> = {}) => duty("s1", { kind, bucketKey: "p1", policyTitle: "새싹 자금", ...over });

describe("전화하는 일", () => {
  it("통화가 끝난 뒤에만 결과를 고른다", async () => {
    const desk = await open([first, second]);
    expect(desk.text()).toContain("고객에게 이렇게 전하세요");
    expect(desk.text()).not.toContain("전화를 안 받음");
    const dial = find(desk.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!;
    expect(dial.props.href).toBe("tel:01000000000");
    await desk.root.click(dial);
    await desk.show();
    expect(desk.text()).toContain("가나다식품 대표님과 통화 중");
    await desk.press("통화 끝냄");
    expect(desk.text()).toContain("통화는 어떻게 됐나요?");
    await desk.press("할 말 다시 보기");
    expect(desk.text()).toContain("고객에게 이렇게 전하세요");
  });

  it("결과를 저장하면 다음 고객이 저절로 열리고, 되돌리면 그 일이 다시 열린다", async () => {
    const desk = await open([first, second]);
    await desk.press("이미 통화했어요");
    await desk.press(/^전화를 안 받음/);
    expect(sent()).toEqual([["/api/duty", expect.objectContaining({ id: "d1", version: 3, action: "missed" })]]);
    expect(desk.text()).toContain("라마바테크");
    const [toast] = desk.toasts;
    expect(toast.text).toContain("가나다식품 · 전화를 안 받음");
    expect(toast.note).toBe("12월 28일(월)에 다시 알려 드려요.");
    await desk.undo();
    expect(sent()[1]).toEqual(["/api/duty", expect.objectContaining({ id: "d1", action: "undo" })]);
    expect(desk.text()).toContain("가나다식품");
    expect(desk.toasts[1].text).toBe("가나다식품 되돌렸어요");
  });

  it("저장하지 못하면 까닭을 말하고 적던 것과 고른 결과를 그대로 둔다", async () => {
    const desk = await open([first, second]);
    await desk.press("이미 통화했어요");
    await desk.press(/^다시 걸어 달라고 함/);
    await desk.press("날짜 고르기");
    await desk.type("job-day", "2026-12-28");
    reply.mockImplementation(() => jsonResponse({ success: false, error: { code: "FAILED", message: "잠시 뒤에 다시 눌러 주세요." } }, 500));
    await desk.press("이 날짜로 저장");
    const alert = find(desk.card(), (node) => node.props.role === "alert" && textOf(node).includes("잠시 뒤에"))!;
    expect(textOf(alert)).toContain("적은 것은 그대로 있어요");
    expect(find(desk.card(), (node) => node.props.id === "job-day")!.props.value).toBe("2026-12-28");
    expect(desk.toasts).toEqual([]);
    reply.mockImplementation(() => jsonResponse({ success: false, error: { code: "CONFLICT", message: "다른 사람이 먼저 처리한 일이에요." } }, 409));
    await desk.press("이 날짜로 저장");
    expect(buttonsWith(desk.card(), "다시 불러오기")).toHaveLength(1);
  });

  it("저장하는 동안 다른 고객을 고르면 그 고객에 머문다", async () => {
    const third = duty("d3", { reason: "newly_assigned", fields: ["memo", "date"], customerKey: "c3", companyName: "사아자상사" });
    const desk = await open([first, second, third]);
    await desk.press("이미 통화했어요");
    let answer: (value: Response) => void = () => {};
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => void (answer = resolve)));
    await desk.press(/^전화를 안 받음/);
    await desk.row("사아자상사");
    await desk.root.act(() => answer(ok()));
    await desk.show();
    expect(desk.text()).toContain("사아자상사");
    expect(desk.toasts[0].text).toContain("가나다식품");
  });

  it("다른 고객으로 옮기면 통화와 열린 칸을 닫는다", async () => {
    const desk = await open([first, second]);
    await desk.root.click(find(desk.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!);
    await desk.show();
    await desk.row("라마바테크");
    expect(desk.text()).toContain("라마바테크");
    await desk.row("가나다식품");
    expect(desk.text()).not.toContain("통화 중");
  });

  it("막힘과 안 받은 횟수가 있으면 까닭에 함께 말한다", async () => {
    const blocked: TodayLine = { ...first, missedCount: 2, blocked: { reason: "wrong_number" } };
    const desk = await open([blocked]);
    expect(desk.text()).toContain("지금까지 전화를 2번 안 받았어요.");
    expect(desk.text()).toContain("번호가 틀려서");
  });
});

describe("신청 · 결과 확인", () => {
  it("신청은 접수 번호가 있어야 저장된다", async () => {
    const desk = await open([staged("apply", { reason: "apply_open_ended" })]);
    const link = byTag(desk.card(), "a").find((node) => textOf(node).includes("신청 사이트 열기"))!;
    expect(link.props).toMatchObject({ href: "https://apply.example.kr/1", target: "_blank", rel: "noopener noreferrer" });
    await desk.root.act(() => (link.props.onClick as () => void)());
    await desk.show();
    expect(buttonsWith(desk.card(), "저장하고 다음 고객")[0].props.disabled).toBe(true);
    expect(desk.text()).toContain("접수 번호를 적으면 눌러져요.");
    await desk.type("job-receipt", "2026-000-0142");
    await desk.press("저장하고 다음 고객");
    expect(sent()).toEqual([["/api/journey", expect.objectContaining({ customerKey: "c1", bucketKey: "p1", version: 7, action: "apply" })]]);
    expect(JSON.stringify(sent()[0][1])).toContain("2026-000-0142");
  });

  it("접수가 끝난 신청은 사이트로 보내지 않고, 신청한 날이나 못 한 까닭을 남긴다", async () => {
    const desk = await open([staged("apply", { reason: "apply_closed", applyEnd: "2026-12-20" })]);
    expect(desk.text()).not.toContain("신청 사이트");
    await desk.type("job-receipt", "A-1");
    expect(desk.text()).toContain("신청한 날을 고르면 눌러져요.");
    await desk.type("job-day", "2026-12-25");
    expect(buttonsWith(desk.card(), "저장하고 다음 고객")[0].props.disabled).toBe(true);
    await desk.type("job-day", "2026-12-20");
    await desk.press("저장하고 다음 고객");
    expect(sent()[0][1]).toMatchObject({ action: "apply", receiptNo: "A-1", appliedOn: "2026-12-20" });
  });

  it("웹 주소가 아니면 열지 않고, 신청하는 곳을 팀장에게 묻게 한다", async () => {
    const desk = await open([staged("apply", { reason: "apply_open_ended" })], {}, "javascript:alert(1)");
    expect(byTag(desk.card(), "a").map((node) => node.props.href)).toEqual(["tel:01000000000"]);
    expect(desk.text()).toContain("팀장에게 신청하는 곳을 물어보세요.");
  });

  it("떨어짐은 이유를 고르고, 뽑힘은 금액을 적어 저장한다", async () => {
    const desk = await open([staged("review", { reason: "applied_waiting", fields: ["result"], facts: { appliedOn: "2026-12-01" } })]);
    expect(desk.text()).not.toContain("결과가 어떻게 나왔나요?");
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.type("job-amount", "1,800");
    await desk.press(/저장/);
    expect(sent()[0]).toEqual(["/api/journey", expect.objectContaining({ action: "result" })]);
    expect(JSON.stringify(sent()[0][1])).toContain("18000000");
  });

  it("단계를 찾지 못한 일은 옛 작업판에 맡긴다", async () => {
    const desk = await open([staged("review", { bucketKey: null, fields: ["result"] })]);
    expect(buttonsWith(desk.card(), "이미 확인했어요")).toEqual([]);
  });
});

describe("돈", () => {
  const money = { grant: 18_000_000, rate: 10, fee: 1_800_000, paid: null };

  it("청구는 약속한 금액을 채워 두고, 고친 금액으로 저장한다", async () => {
    reply.mockImplementation((url) => ok(url === "/api/money" ? money : {}));
    const desk = await open([duty("m1", { kind: "invoice", reason: "not_claimed", fields: ["date"], facts: { receivedOn: "2026-12-23" } })]);
    expect(reply.mock.calls[0]).toEqual(["/api/money", { id: "m1" }]);
    expect(desk.text()).toContain("10%");
    expect(find(desk.card(), (node) => node.props.id === "job-amount")!.props.value).toBe("180");
    await desk.type("job-amount", "백만");
    await desk.press("청구서를 보냈어요 · 다음 고객");
    expect(desk.text()).toContain("금액은 숫자로 적어 주세요.");
    expect(sent()).toEqual([]);
    await desk.type("job-amount", "150");
    await desk.press("청구서를 보냈어요 · 다음 고객");
    expect(sent()).toEqual([["/api/duty", expect.objectContaining({ id: "m1", action: "save", values: expect.objectContaining({ date: TODAY, amount: "1500000" }) })]]);
  });

  it("금액을 읽지 못하면 없는 것처럼 두지 않고 말한다", async () => {
    reply.mockImplementation(() => jsonResponse({ success: false }, 500));
    const desk = await open([duty("m1", { kind: "invoice", reason: "not_claimed", fields: ["date"] })]);
    expect(desk.text()).toContain("금액을 불러오지 못했어요.");
  });

  it("성공보수가 통장에 없으면 여쭤볼 말로 바뀌고, 찾으면 되돌아간다", async () => {
    reply.mockImplementation((url) => ok(url === "/api/money" ? { ...money, paid: 800_000 } : {}));
    const desk = await open([duty("m2", { kind: "paid", reason: "not_paid", fields: ["date"], facts: { claimedOn: "2026-12-20" } })]);
    expect(desk.text()).toContain("통장에 성공보수가 들어왔나요?");
    expect(desk.text()).toContain("남은 돈100만 원");
    await desk.press(/^아직 안 들어왔음/);
    expect(sent()).toEqual([]);
    expect(desk.text()).toContain("고객에게 이렇게 전하세요");
    await desk.press("통장에서 돈을 찾았어요");
    await desk.press(/^들어왔음/);
    expect(find(desk.card(), (node) => node.props.id === "job-amount")!.props.value).toBe("100");
  });

  it("정산에는 있는데 돈이 확인되지 않은 일은 청구한 적이 있다고 말하지 않는다", async () => {
    reply.mockImplementation(() => ok(money));
    const desk = await open([duty("m3", { kind: "paid", reason: "settle_unpaid" as DutyLine["reason"], fields: ["date"], facts: { receivedOn: "2026-12-10" } })]);
    expect(desk.text()).toContain("받을 성공보수");
    expect(desk.text()).not.toMatch(/청구한 (내용|돈)/);
  });
});

describe("서류", () => {
  const ask = (factKey: string, doc: string, got: boolean) => ({ factKey, label: factKey, doc, ask: "", policyCount: 1, got });
  const docs = (got: boolean) => staged("docs", { reason: "materials_missing", fields: ["date"], asks: [ask("a", "재무제표", true), ask("b", "사업자등록증", got)] });

  it("안 온 서류마다 파일 올리기가 있고, 이 화면 위에 고객사 창을 연다", async () => {
    const desk = await open([docs(false)]);
    expect(desk.text()).toContain("필요한 서류 2장");
    expect(desk.text()).toContain("1장이 아직 안 왔어요");
    const upload = byTag(desk.card(), "button").filter((node) => textOf(node) === "파일 올리기");
    expect(upload.map((node) => node.props["aria-label"])).toEqual(["사업자등록증 파일 올리기"]);
    await desk.root.click(upload[0]);
    expect(desk.openCompany).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "c1" }), "files");
  });

  it("다 받았으면 신청으로 넘기는 단추 하나만 남는다", async () => {
    const desk = await open([docs(true)]);
    expect(desk.text()).toContain("다 받았어요");
    expect(desk.text()).not.toContain("고객에게 이렇게 전하세요");
    await desk.press("신청할 곳으로 넘기기");
    expect(sent()).toEqual([["/api/duty", expect.objectContaining({ id: "s1", action: "save" })]]);
  });
});

describe("24종 모두", () => {
  it.each(DUTY_KINDS.map(({ kind }) => kind))("%s — 카드가 그려지고 할 일을 끝낼 단추가 있다", async (kind) => {
    const line = duty("k1", { kind, reason: "", bucketKey: kind in PLACES ? "p1" : null, fields: [], ownerName: kind === "owner" ? "" : "김담당" });
    const desk = await open([line], { state: state({ dutyId: "k1" }) });
    if (["owner", "link", "look_back"].includes(kind)) return expect(desk.card()).toBeUndefined();
    const blue = [...byTag(desk.card(), "button"), ...byTag(desk.card(), "a")].filter((node) => /(^|\s)bg-wedly-accent(\s|$)/.test(String(node.props.className)));
    expect(blue.length, "파란 단추는 하나를 넘지 않는다").toBeLessThanOrEqual(1);
    const acts = [...byTag(desk.card(), "button"), ...byTag(desk.card(), "a")].filter((node) => !String(node.props["aria-label"] ?? "").endsWith("고객 보기"));
    expect(acts.length).toBeGreaterThan(0);
  });
});
