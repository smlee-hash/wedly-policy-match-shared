import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, byTag, find, jsonResponse, textOf } from "../../policy-deadline/test-kit";
import { duty, state, TODAY } from "../work.fixture";
import { ENDPOINTS, first, ok, open, PLACES, reply, second, sent, staged, stubDesk, unstubDesk } from "./desk.fixture";
import type { TodayLine } from "./today-line";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

beforeEach(stubDesk);
afterEach(unstubDesk);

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

  it("서버가 준 까닭이 없으면 못 했다는 말을 한 번만 한다", async () => {
    const desk = await open([first, second]);
    await desk.press("이미 통화했어요");
    reply.mockImplementation(() => jsonResponse({ success: false }, 500));
    await desk.press(/^전화를 안 받음/);
    expect(desk.text()).toContain("저장하지 못했습니다.");
    expect(desk.text().split("다시 눌러 주세요").length - 1).toBe(1);
    expect(desk.text().split("그대로 있").length - 1).toBe(1);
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

  it("고객사와 이어지지 않은 약속도 빈칸 없이 보이고 저장된다", async () => {
    const stray: DutyLine = { ...first, kind: "promise", reason: "promised_contact", customerKey: "", companyName: "", fields: ["memo", "date"], facts: { what: "견적 다시 보내기", madeOn: "2026-12-18" } };
    const desk = await open([stray]);
    expect(desk.text()).toContain("누구와 한 약속인지 확인하고 전화하세요.");
    expect(desk.text()).toContain("견적 다시 보내기");
    expect(textOf(desk.root.tree)).toContain("고객사 모름");
    expect(desk.text()).not.toMatch(/고객에 |undefined|null/);
  });

  it("막힘과 안 받은 횟수가 있으면 까닭에 함께 말한다", async () => {
    const blocked: TodayLine = { ...first, missedCount: 2, blocked: { reason: "wrong_number", memo: " 대표님 번호가 아니라고 함 " } };
    const desk = await open([blocked]);
    expect(desk.text()).toContain("적어 둔 말: 「대표님 번호가 아니라고 함」. 지금까지 전화를 2번 안 받았어요.");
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
    expect(buttonsWith(desk.card(), "알렸어요 · 다음 고객")[0].props.disabled).toBe(true);
    expect(desk.text()).toContain("접수 번호를 적으면 눌러져요.");
    await desk.type("job-receipt", "2026-000-0142");
    await desk.press("알렸어요 · 다음 고객");
    expect(sent()).toEqual([["/api/journey", expect.objectContaining({ customerKey: "c1", bucketKey: "p1", version: 7, action: "apply" })]]);
    expect(JSON.stringify(sent()[0][1])).toContain("2026-000-0142");
  });

  it("접수가 끝난 신청은 사이트로 보내지 않고, 신청한 날이나 못 한 까닭을 남긴다", async () => {
    const desk = await open([staged("apply", { reason: "apply_closed", applyEnd: "2026-12-20" })]);
    expect(desk.text()).not.toContain("신청 사이트");
    await desk.type("job-receipt", "A-1");
    expect(desk.text()).toContain("신청한 날을 고르면 눌러져요.");
    await desk.type("job-day", "2026-12-25");
    expect(buttonsWith(desk.card(), "알렸어요 · 다음 고객")[0].props.disabled).toBe(true);
    await desk.type("job-day", "2026-12-20");
    await desk.press("알렸어요 · 다음 고객");
    expect(sent()[0][1]).toMatchObject({ action: "apply", receiptNo: "A-1", appliedOn: "2026-12-20" });
  });

  it("웹 주소가 아니면 열지 않고, 신청하는 곳을 팀장에게 묻게 한다", async () => {
    const desk = await open([staged("apply", { reason: "apply_open_ended" })], {}, "javascript:alert(1)");
    expect(byTag(desk.card(), "a").map((node) => node.props.href)).toEqual(["tel:01000000000"]);
    expect(desk.text()).toContain("팀장에게 신청하는 곳을 물어보세요.");
  });

  it("떨어짐은 이유를 고르고, 뽑힘은 금액을 적어 저장한다", async () => {
    const desk = await open([staged("review", { reason: "applied_waiting", fields: ["result"], facts: { appliedOn: "2026-12-01" }, ref: { kind: "outcome", id: "o1" } })]);
    expect(desk.text()).not.toContain("결과가 어떻게 나왔나요?");
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.type("job-amount", "1,800");
    await desk.press("알렸어요 · 다음 고객");
    expect(sent()[0]).toEqual(["/api/journey", expect.objectContaining({ action: "result", outcomeId: "o1" })]);
    expect(JSON.stringify(sent()[0][1])).toContain("18000000");
  });

  it("날짜 정하기에서 문자로 바꾸고 날짜 고르기를 열어도 파란 단추는 하나뿐이다", async () => {
    reply.mockImplementation((url) =>
      url === "/api/script" ? ok({ call: [{ label: "용건", text: "다시 연락할 날을 정해요." }], sms: "안녕하세요, 다시 연락할 날을 알려 주세요.", asks: [] }) : ok(),
    );
    const desk = await open(
      [duty("sd1", { kind: "set_date", reason: "no_date", fields: ["when"], facts: {} })],
      { endpoints: { ...ENDPOINTS, dutyScript: "/api/script", dutySend: "/api/send" } },
    );
    await desk.press(/문자로 보내기/);
    await desk.press(/^다음 연락할 날을 정함/);
    const blue = [...byTag(desk.card(), "button"), ...byTag(desk.card(), "a")].filter((node) => /(^|\s)bg-wedly-accent(\s|$)/.test(String(node.props.className)));
    expect(blue.length).toBeLessThanOrEqual(1);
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
    // 할 일 문장의 금액은 줄 끝에서 「만」과 「원」이 갈라지지 않는다.
    expect(desk.text()).toMatch(/성공보수 \d+만\u00a0원이 들어왔는지 확인하세요\./);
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

  it("지금은 안 받아도 되는 자료가 더 있으면 몇 가지인지 말하고, 없으면 말하지 않는다", async () => {
    const more = await open([{ ...docs(false), facts: { others: 3 } }]);
    expect(more.text()).toContain("다른 자료 3가지는 신청할 지원금이 정해지면 여기에 나와요.");
    for (const others of [0, null]) expect((await open([{ ...docs(false), facts: { others } }])).text()).not.toContain("다른 자료");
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

describe("정리할 기록", () => {
  const tidy = (reason: string) => duty("d-fill", { kind: "fill", group: "fill", reason, fields: ["date"], customerKey: "c1", companyName: "가나다식품", facts: { policy: "가상지원금", changedOn: "2026-12-20" } });
  const shown = { state: state({ dutyId: "d-fill" }) };

  it("빠진 날짜는 어느 기록인지 말하고 적어 저장한다", async () => {
    const desk = await open([tidy("no_date")], shown);
    expect(desk.text()).toContain("고친 「가상지원금」 기록에 날짜가 비어 있어요.");
    expect(desk.text()).toContain("빠진 날짜는 언제인가요?");
    await desk.press("성과 기록 열기");
    expect(desk.openCompany).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "c1" }), "contract");
  });

  it("빠진 단계는 날짜를 묻지 않고 성과 기록을 열어 준다", async () => {
    const desk = await open([tidy("no_stage")], shown);
    expect(desk.text()).toContain("단계가 비어 있어요.");
    expect(desk.text()).not.toContain("언제인가요?");
    expect(desk.text()).toContain("「성과」 탭에서 단계를 고르고");
    await desk.press("성과 기록 열기");
    expect(desk.openCompany).toHaveBeenCalledWith(expect.objectContaining({ customerKey: "c1" }), "contract");
    expect(sent()).toEqual([]);
  });

  it("고객사를 열 수 없으면 어디서 끝내는지 말한다", async () => {
    const desk = await open([tidy("no_stage")], { ...shown, openCompany: undefined });
    expect(desk.text()).toContain("고객사 화면에서 이 일을 끝내 주세요.");
  });
});
