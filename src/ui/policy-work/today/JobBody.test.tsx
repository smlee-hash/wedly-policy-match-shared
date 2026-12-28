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

  it("되돌린 저장의 이름은 「오늘 끝낸 일」에 남지 않는다", async () => {
    const desk = await open([first, second]);
    await desk.press("이미 통화했어요");
    await desk.press(/^전화를 안 받음/);
    const again = { id: "d1", kind: "first_contact" as const, customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", bucketKey: null, againOn: null, undo: null };
    await desk.reread([second], { doneToday: [{ ...again, at: new Date().toISOString(), result: "서버의 이름" }] });
    expect(textOf(desk.root.tree)).toContain("전화를 안 받음");
    await desk.undo();
    // 되돌린 지 1분 안에 같은 일을 다른 결과로 다시 끝냈다.
    await desk.reread([second], { doneToday: [{ ...again, at: new Date().toISOString(), result: "다시 걸어 달라고 함" }] });
    expect(textOf(desk.root.tree)).toContain("다시 걸어 달라고 함");
    expect(textOf(desk.root.tree)).not.toContain("전화를 안 받음");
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
    // 고른 고객의 지난 통화도 읽으므로, 저장만 붙들어 둔다.
    reply.mockImplementation((url) => (url === ENDPOINTS.duty ? new Promise<Response>((resolve) => void (answer = resolve)) : ok()));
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

  it("전화를 걸거나 끊어 몸통이 바뀌면 카드 머리로 올라간다. 이미 보이면 그대로 둔다", async () => {
    const desk = await open([first, second]);
    const box = find(desk.root.tree, (node) => String(node.props.className).includes("scroll-mt-4"))!;
    const seen = { top: -300, scrolled: 0 };
    (box.props.ref as { current: unknown }).current = { getBoundingClientRect: () => ({ top: seen.top }), scrollIntoView: () => void (seen.scrolled += 1) };
    await desk.press("이미 통화했어요");
    expect(seen.scrolled, "몸통만 바뀐 것은 올리지 않는다").toBe(0);
    await desk.press("할 말 다시 보기");
    await desk.root.click(find(desk.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!);
    await desk.show();
    expect(seen.scrolled).toBe(1);
    seen.top = 390;
    await desk.press("통화 끝냄");
    expect(seen.scrolled, "화면 절반 위에 있으면 그대로 둔다").toBe(1);
    await desk.press("할 말 다시 보기");
    seen.top = 410;
    await desk.root.click(find(desk.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!);
    await desk.show();
    expect(seen.scrolled).toBe(2);
  });

  it("이미 열린 일을 목록에서 다시 누르면 그 카드로 데려가고, 하던 통화는 그대로 둔다", async () => {
    const desk = await open([first, second]);
    const box = find(desk.root.tree, (node) => String(node.props.className).includes("scroll-mt-4"))!;
    const seen = { scrolled: 0 };
    (box.props.ref as { current: unknown }).current = { getBoundingClientRect: () => ({ top: -300 }), scrollIntoView: () => void (seen.scrolled += 1) };
    await desk.press("이미 통화했어요");
    await desk.row("가나다식품");
    expect(seen.scrolled).toBe(1);
    expect(desk.text()).toContain("통화는 어떻게 됐나요?");
  });

  it("빠른 날짜 단추에는 날과 시각을 짧게 적는다", async () => {
    const desk = await open([first]);
    await desk.press("이미 통화했어요");
    await desk.press(/^다시 걸어 달라고 함/);
    expect(textOf(buttonsWith(desk.card(), /오전 10시$/)[0])).toMatch(/12\/28 월 오전 10시$/);
  });

  it("막힘과 안 받은 횟수가 있으면 까닭에 함께 말한다", async () => {
    const blocked: TodayLine = { ...first, missedCount: 2, blocked: { reason: "wrong_number", memo: " 대표님 번호가 아니라고 함 " } };
    const desk = await open([blocked]);
    expect(desk.text()).toContain("적어 둔 말: 「대표님 번호가 아니라고 함」. 지금까지 전화를 2번 안 받았어요.");
    expect(desk.text()).toContain("번호가 틀려서");
  });
});

describe("고객사 기록에서 가져오는 것", () => {
  const past = (data: unknown) => reply.mockImplementation((url) => (url === "GET /api/journey?customer=c1" ? ok(data) : ok({ lastCalls: [], rows: [] })));
  const CALLS = [
    { on: "2026-12-23", result: "안 받음", line: "" },
    { on: "2026-12-22", result: "통화함", line: "냉장고도 되는지 물었습니다" },
  ];

  it("전화 전과 통화 중에 지난 통화와 그때 한 이야기를 보이고, 다른 고객에게는 옮기지 않는다", async () => {
    past({ lastCalls: CALLS, rows: [] });
    const desk = await open([first, second]);
    expect(desk.text()).toContain("지난 통화12월 22일(화)그때 한 이야기냉장고도 되는지 물었습니다");
    await desk.root.click(find(desk.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!);
    await desk.show();
    expect(textOf(find(desk.card(), (node) => node.props["aria-label"] === "통화 중")!)).toContain("가나다식품 대표님과 통화 중");
    expect(desk.text()).toContain("냉장고도 되는지 물었습니다");
    expect(desk.text()).toMatch(/고객 정보 보기\s*고객 정보\s*지난 통화/);
    await desk.row("라마바테크");
    expect(desk.text()).not.toContain("지난 통화");
  });

  it("고른 결과만 적힌 통화는 앞말을 떼고, 통화한 적이 없으면 안 받은 날을 말한다", async () => {
    past({ lastCalls: [{ on: "2026-12-22", result: "통화함", line: "통화 결과: 생각해 보겠다고 함" }], rows: [] });
    expect((await open([first])).text()).toContain("그때 한 이야기생각해 보겠다고 함");
    past({ lastCalls: CALLS.slice(0, 1), rows: [] });
    expect((await open([first])).text()).toContain("지난 통화12월 23일(수) · 안 받음");
  });

  it("기록을 못 읽으면 통화가 없는 것처럼 두지 않는다", async () => {
    reply.mockImplementation((url) => (url.startsWith("GET /api/journey") ? jsonResponse({ success: false, error: { code: "FAILED", message: "못 읽었어요." } }, 500) : ok()));
    expect((await open([first])).text()).toContain("지난 통화읽지 못했어요");
  });

  it("정책이 걸린 전화에는 그 정책을 두고 고객이 한 말만, 결과 확인에는 접수 번호를 보인다", async () => {
    const said = (quote: string) => ({ on: "2026-12-22", quote });
    past({ lastCalls: [], rows: [{ bucketKey: "p9", said: said("다른 정책 이야기"), outcome: { receiptNo: "X-9" } }, { bucketKey: "p1", said: said("내야 할 돈이 걱정이에요"), outcome: { receiptNo: "2026-000-0142" } }] });
    const call = await open([staged("answer", { reason: "no_answer" })]);
    expect(call.text()).toContain("고객이 한 말“내야 할 돈이 걱정이에요”");
    expect(call.text()).not.toContain("다른 정책 이야기");
    const review = await open([staged("review", { reason: "applied_waiting", fields: ["result"], facts: { appliedOn: "2026-12-01" } })]);
    expect(review.text()).toContain("접수 번호2026-000-0142");
    expect(review.text()).not.toMatch(/X-9|걱정이에요/);
  });

  it("신청 카드는 고객사 기록을 읽지 않는다", async () => {
    await open([staged("apply", { reason: "apply_open_ended" })]);
    expect(reply.mock.calls.filter(([url]) => url.startsWith("GET /api/journey"))).toEqual([]);
  });
});

describe("신청 · 결과 확인", () => {
  it("접수 번호를 적고 Enter 를 누르면 보낼 글로 간다. 한글을 짓는 중이면 그대로 둔다", async () => {
    const desk = await open([staged("apply", { reason: "apply_open_ended" })]);
    const link = byTag(desk.card(), "a").find((node) => textOf(node).includes("신청 사이트 열기"))!;
    await desk.root.act(() => (link.props.onClick as () => void)());
    await desk.show();
    const focused: string[] = [];
    vi.stubGlobal("document", { getElementById: (id: string) => ({ focus: () => focused.push(id) }) });
    const press = (key: string, isComposing = false) =>
      (find(desk.card(), (node) => node.props.id === "job-receipt")!.props.onKeyDown as (event: unknown) => void)({ key, nativeEvent: { isComposing }, preventDefault: () => {} });
    press("a");
    press("Enter", true);
    expect(focused).toEqual([]);
    press("Enter");
    expect(focused).toEqual(["job-tell"]);
  });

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

  it("신청하는 순서를 차례로 말하고, 서류는 장수를 알 때만 몇 장인지 말한다", async () => {
    const known = await open([staged("apply", { reason: "apply_open_ended", facts: { docsLeft: 0, docsAll: 2 } })]);
    const steps = (desk: typeof known) => byTag(find(desk.card(), (node) => node.tag === "ol" && !node.props["aria-label"])!, "li").map((node) => textOf(node).replace(/^\d/, ""));
    expect(steps(known)).toEqual([
      "신청 사이트 열기를 눌러요. 로그인은 고객이 보내 준 인증서로 해요.",
      "아래 적을 내용을 그대로 옮겨 적어요.",
      "서류 2장을 올리고 제출해요. 화면에 나온 접수 번호를 여기에 적어요.",
    ]);
    expect(known.text()).toContain("빠진 서류와 인증서가 준비됐는지, 언제 신청할지 물어요.");
    expect(steps(await open([staged("apply", { reason: "apply_open_ended", facts: { docsLeft: null, docsAll: null } })]))[2]).toBe("서류를 올리고 제출해요. 화면에 나온 접수 번호를 여기에 적어요.");
    expect(steps(await open([staged("apply", { reason: "apply_open_ended" })], {}, null))[0]).toBe("신청하는 곳을 열어요. 로그인은 고객이 보내 준 인증서로 해요.");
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
    expect(sent()[0]).toEqual(["/api/duty", expect.objectContaining({ action: "save", values: { result: "approved", amount: "18000000" } })]);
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
    await desk.press(/^날짜 적기/);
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
    await desk.type("job-amount", "0");
    await desk.press("청구서를 보냈어요 · 다음 고객");
    expect(desk.text()).toContain("금액을 적어 주세요.");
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

  it("입금을 여쭤보는 통화 중에도 청구한 돈이 보이고, 통화가 끝나면 결과만 남는다", async () => {
    reply.mockImplementation((url) => ok(url === "/api/money" ? { ...money, paid: 800_000 } : {}));
    const desk = await open([duty("m2", { kind: "paid", reason: "not_paid", fields: ["date"], facts: { claimedOn: "2026-12-20" } })]);
    await desk.press(/^아직 안 들어왔음/);
    await desk.root.click(find(desk.card(), (node) => String(node.props["aria-label"]).endsWith(" 전화 걸기"))!);
    await desk.show();
    expect(desk.text()).toContain("고객 정보 보기");
    expect(desk.text()).toContain("청구한 돈180만 원지금까지 받은 돈80만 원남은 돈100만 원");
    // 카드 위의 칩에도 「청구한 날」이 있다. 고객 정보 안에서 같은 줄이 두 번 나오지 않는지 본다.
    expect(desk.text().split("고객 정보 보기")[1].match(/청구한 날/g)).toHaveLength(1);
    await desk.press("통화 끝냄");
    expect(desk.text()).toContain("통화는 어떻게 됐나요?");
    expect(desk.text()).not.toContain("통장에서 돈을 찾았어요");
    await desk.press("할 말 다시 보기");
    expect(buttonsWith(desk.card(), "통장에서 돈을 찾았어요")).toHaveLength(1);
  });

  it("지원금이 들어왔는지 묻는 전화에는 받을 돈을 함께 보이고, 모르면 비워 두지 않고 뺀다", async () => {
    const line = duty("m4", { kind: "received", reason: "selected_waiting", fields: ["date"], facts: { selectedOn: "2026-12-01" } });
    reply.mockImplementation((url) => ok(url === "/api/money" ? money : {}));
    expect((await open([line])).text()).toContain("뽑힌 날12월 1일(화)받을 돈1,800만 원");
    reply.mockImplementation((url) => ok(url === "/api/money" ? { ...money, grant: null } : {}));
    expect((await open([line])).text()).not.toContain("받을 돈");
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
