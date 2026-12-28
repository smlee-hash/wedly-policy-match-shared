import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { buttonsWith, find, findAll, jsonResponse, propOf, textOf, type HostNode } from "../../policy-deadline/test-kit";
import type { PolicyConds } from "../work-api";
import { company, duties, duty, policy, work, workCase } from "../work.fixture";
import { comeBack, ENDPOINTS, first, ok, open, reply, second, sent, staged, stubDesk, unstubDesk } from "./desk.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

beforeEach(stubDesk);
afterEach(unstubDesk);

const ALL = { ...ENDPOINTS, dutyScript: "/api/script", dutySend: "/api/send", dutyConds: "/api/conds" };
const SCRIPT = {
  call: [{ label: "첫인사", text: "안녕하세요, 대표님." }],
  asks: [{ q: "얼마나 걸리나요?", a: "이틀이면 됩니다." }],
  sms: "가나다식품 대표님, 서류를 부탁드립니다.",
  missed: "전화드렸는데 닿지 않아 문자 남깁니다.",
  made: true,
};
const LETTER = { sendId: "k1", state: "waiting", at: "2026-12-24T01:00:10.000Z", cancelUntil: "2026-12-24T01:00:10.000Z" };
const CANNOT = "지금은 이 화면에서 보낼 수 없어요. 글을 복사해 직접 보내 주세요.";
const no = (code: string | null, message: string, status: number) => jsonResponse({ success: false, error: { code, message } }, status);

type Answers = Record<string, () => Response | Promise<Response>>;
/** 서버 한 벌. 적지 않은 주소는 잘됐다고 답한다. */
const server = (over: Answers = {}) => {
  const answers: Answers = {
    "GET /api/send": () => ok({ on: true }),
    "/api/script": () => ok(SCRIPT),
    "/api/conds": () => ok(null),
    "/api/send": () => ok(LETTER),
    ...over,
  };
  reply.mockImplementation((url) => answers[url]?.() ?? ok());
};
const paths = () => sent().map(([url]) => url);
const start = (lines: DutyLine[]) => open(lines, { endpoints: ALL });
/** 첫 고객에게 글을 보내는 자리까지. */
const letterDesk = async (over: Answers = {}) => {
  server(over);
  const desk = await start([first, second]);
  await desk.press("문자로 보내기");
  return desk;
};
const field = (card: HostNode, id: string) => find(card, (node) => node.props.id === id)!;

describe("글을 보내고 저장한다", () => {
  it("글을 먼저 접수하고, 그다음 저장하고, 다음 고객을 연다", async () => {
    const desk = await letterDesk();
    expect(desk.text()).toContain("카카오톡으로 갑니다");
    await desk.press("보내고 다음 고객");
    expect(sent()).toEqual([
      ["/api/send", { id: "d1", version: 3, text: SCRIPT.sms, key: expect.stringMatching(/^[\w-]{20,80}$/) }],
      ["/api/duty", expect.objectContaining({ id: "d1", version: 3, label: "문자 보냄" })],
    ]);
    expect(desk.text()).toContain("라마바테크");
    expect(desk.toasts[0].text).toBe("가나다식품 · 문자 보냄");
  });

  it("고쳐 쓴 글이 그대로 나가고, 빈 글은 보내지 않는다", async () => {
    const desk = await letterDesk();
    await desk.type("job-text", "  ");
    await desk.press("보내고 다음 고객");
    expect(sent()).toEqual([]);
    expect(desk.toasts[0]).toMatchObject({ text: "보낼 글이 비어 있어요", tone: "error" });
    await desk.type("job-text", "제가 고친 글입니다.");
    await desk.press("보내고 다음 고객");
    expect(sent()[0][1]).toMatchObject({ text: "제가 고친 글입니다." });
  });

  it("글을 접수하지 못하면 저장하지 않고 그 카드에 머문다", async () => {
    const desk = await letterDesk({ "/api/send": () => no("OPTED_OUT", "이 고객은 문자를 받지 않겠다고 했습니다.", 409) });
    await desk.press("보내고 다음 고객");
    expect(paths()).toEqual(["/api/send"]);
    expect(desk.text()).toContain("이 고객은 문자를 받지 않겠다고 했습니다.");
    expect(desk.text()).toContain("글은 가지 않았고 저장도 하지 않았어요.");
    expect(desk.text()).toContain("가나다식품");
    // 다른 방법으로 보냈으면 글 없이 저장한다.
    await desk.press("다른 방법으로 보냈어요 · 다음 고객");
    expect(paths()).toEqual(["/api/send", "/api/duty"]);
    expect(desk.text()).toContain("라마바테크");
  });

  it("거절된 글을 고치면 새 글로 보내고, 답을 못 받은 글은 같은 열쇠로 다시 보낸다", async () => {
    const answers = [() => no("AD_TEXT", "광고로 보이는 말이 있습니다.", 400), () => no(null, "잠시 뒤 다시 해 주세요.", 502), () => ok(LETTER)];
    const desk = await letterDesk({ "/api/send": () => answers.shift()!() });
    await desk.press("보내고 다음 고객");
    await desk.press("보내고 다음 고객");
    expect(desk.text()).toContain("다시 눌러도 같은 글이 두 번 가지 않아요.");
    await desk.press("보내고 다음 고객");
    const keys = sent().filter(([url]) => url === "/api/send").map(([, body]) => body.key);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]);
    expect(paths().at(-1)).toBe("/api/duty");
  });

  it("보내기가 꺼져 있으면 복사해서 직접 보내게 한다", async () => {
    const desk = await letterDesk({ "GET /api/send": () => ok({ on: false }) });
    expect(buttonsWith(desk.card(), "보내고 다음 고객")).toEqual([]);
    expect(desk.text()).not.toContain("카카오톡으로 갑니다");
    // 왜 못 보내는지를 단추 옆에 적고, 읽어 주는 도구에도 이어 준다.
    const [button] = buttonsWith(desk.card(), "직접 보냈어요 · 다음 고객");
    expect(propOf(button, "aria-describedby")).toBe("job-why");
    expect(textOf(field(desk.card(), "job-why"))).toBe(CANNOT);
    await desk.press("직접 보냈어요 · 다음 고객");
    expect(paths()).toEqual(["/api/duty"]);
  });

  it("켜졌는지 묻는 동안에는 못 보낸다고 하지 않고, 못 읽었으면 못 보낸다고 한다", async () => {
    const waiting = await letterDesk({ "GET /api/send": () => new Promise<Response>(() => undefined) });
    expect(waiting.text()).not.toContain(CANNOT);
    const broken = await letterDesk({ "GET /api/send": () => no(null, "잠시 뒤 다시 해 주세요.", 502) });
    expect(broken.text()).toContain(CANNOT);
  });

  it("누르는 사이 보내기가 꺼지면 까닭을 말하고 직접 보내는 단추로 바꾼다", async () => {
    const desk = await letterDesk({ "/api/send": () => no("OFF", "아직 이 화면에서 보낼 수 없습니다. 글을 복사해서 보내 주세요.", 503) });
    await desk.press("보내고 다음 고객");
    expect(desk.text()).toContain("글을 복사해서 보내 주세요.");
    expect(buttonsWith(desk.card(), "직접 보냈어요 · 다음 고객")).toHaveLength(1);
    expect(paths()).toEqual(["/api/send"]);
  });

  it("저녁에 보내면 언제 나가는지 말하고 「보냄」이라고 하지 않는다", async () => {
    const desk = await letterDesk({ "/api/send": () => ok({ ...LETTER, state: "scheduled", at: "2026-12-25T00:00:00.000Z" }) });
    await desk.press("보내고 다음 고객");
    expect(desk.toasts[0].text).toBe("가나다식품 · 내일 오전 9시에 보내요");
  });
});

describe("글은 접수됐는데 저장하지 못했을 때", () => {
  it("저장이 분명히 안 됐으면 글도 멈춘다", async () => {
    const desk = await letterDesk({ "/api/duty": () => no("BAD", "날짜를 확인해 주세요.", 400) });
    await desk.press("보내고 다음 고객");
    expect(sent()[2]).toEqual(["/api/send/cancel", { sendId: "k1" }]);
    expect(desk.text()).toContain("날짜를 확인해 주세요.");
    expect(desk.text()).toContain("글도 보내지 않았어요.");
  });

  it("글이 이미 갔으면 저장만 안 됐다고 말하고, 다시 누르면 저장만 한다", async () => {
    let broken = true;
    const desk = await letterDesk({
      "/api/duty": () => (broken ? no("BAD", "저장하지 못했습니다.", 400) : ok()),
      "/api/send/cancel": () => no("SENT", "이미 보낸 글은 되돌릴 수 없습니다.", 409),
    });
    await desk.press("보내고 다음 고객");
    expect(desk.text()).toContain("글은 이미 갔고 저장만 안 됐어요.");
    broken = false;
    await desk.press("보내고 다음 고객");
    expect(paths()).toEqual(["/api/send", "/api/duty", "/api/send/cancel", "/api/duty"]);
    expect(desk.text()).toContain("라마바테크");
  });

  it("저장됐는지 모르면 글을 멈추지 않고, 이미 저장된 것으로 드러나도 멈추지 않는다", async () => {
    const answers = [() => no(null, "서버가 답하지 않습니다.", 500), () => no("CONFLICT", "이미 바뀐 일입니다.", 409)];
    const desk = await letterDesk({ "/api/duty": () => answers.shift()!() });
    await desk.press("보내고 다음 고객");
    expect(desk.text()).toContain("글은 접수됐어요.");
    await desk.press("보내고 다음 고객");
    expect(desk.text()).toContain("앞서 누른 저장이 이미 끝났을 수 있어요.");
    expect(paths()).toEqual(["/api/send", "/api/duty", "/api/duty"]);
  });
});

describe("되돌리기", () => {
  it("글이 접수된 뒤 글 없이 저장했어도, 되돌리면 그 글까지 멈춘다", async () => {
    const answers = [() => no(null, "서버가 답하지 않습니다.", 500), () => ok()];
    const desk = await letterDesk({ "/api/duty": () => (answers.shift() ?? ok)() });
    await desk.press("보내고 다음 고객");
    await desk.press("전화로 말하기");
    await desk.press("이미 통화했어요");
    await desk.press(/^전화를 안 받음/);
    await desk.press("문자 없이 다음 고객");
    expect(paths()).toEqual(["/api/send", "/api/duty", "/api/duty"]);
    await desk.undo();
    expect(sent()[3]).toEqual(["/api/send/cancel", { sendId: "k1" }]);
  });

  it("글을 먼저 멈추고 저장을 되돌린다. 고쳐 쓴 글은 그대로 남는다", async () => {
    const desk = await letterDesk();
    await desk.type("job-text", "제가 고친 글입니다.");
    await desk.press("보내고 다음 고객");
    await desk.undo();
    expect(sent().slice(2)).toEqual([
      ["/api/send/cancel", { sendId: "k1" }],
      ["/api/duty", expect.objectContaining({ id: "d1", action: "undo" })],
    ]);
    expect(desk.toasts[1].note).toContain("글도 보내지 않았어요.");
    expect(field(desk.card(), "job-text").props.value).toBe("제가 고친 글입니다.");
  });

  it("이미 나간 글이면 저장도 그대로 둔다", async () => {
    const desk = await letterDesk({ "/api/send/cancel": () => no("SENT", "이미 보낸 글은 되돌릴 수 없습니다.", 409) });
    await desk.press("보내고 다음 고객");
    await desk.undo();
    expect(paths()).toEqual(["/api/send", "/api/duty", "/api/send/cancel"]);
    expect(desk.toasts[1].text).toBe("이미 보낸 글은 되돌릴 수 없어요");
    expect(desk.text()).toContain("라마바테크");
  });

  it("다른 탭으로 옮긴 뒤에 되돌려도 「오늘 할 일」로 돌아와 그 일을 연다", async () => {
    const desk = await letterDesk();
    await desk.press("보내고 다음 고객");
    desk.move({ tab: "calendar" });
    await desk.undo();
    expect(desk.state()).toMatchObject({ tab: "today", dutyId: "d1" });
  });
});

describe("나중에 못 간 글", () => {
  /** 1초 넘게 기다리는 일은 모아 두었다가 손으로 부른다. */
  const holdTimers = () => {
    const real = globalThis.setTimeout;
    const held: (() => void)[] = [];
    vi.stubGlobal("setTimeout", (run: () => void, wait = 0) => (wait > 1000 ? held.push(run) : real(run, wait)));
    return () => held.splice(0).forEach((run) => run());
  };

  it("화면 위에 알리고, 다시 보내기를 누르면 그 글이 든 카드가 열린다", async () => {
    const tick = holdTimers();
    const desk = await letterDesk({ "/api/send/status": () => ok({ state: "failed", at: LETTER.at, why: "번호가 없는 번호입니다." }) });
    await desk.press("보내고 다음 고객");
    const alarms = () => findAll(desk.root.tree, (node) => node.props.role === "alert").map(textOf);
    expect(alarms()).toEqual([]);
    await desk.root.act(tick);
    await desk.show();
    expect(alarms()).toHaveLength(1);
    expect(alarms()[0]).toContain("가나다식품에 보낸 글이 가지 않은 것 같아요");
    expect(alarms()[0]).toContain("번호가 없는 번호입니다.");
    await desk.root.click(buttonsWith(desk.root.tree, "다시 보내기")[0]);
    await desk.show();
    expect(paths().at(-1)).toBe("/api/duty");
    expect(sent().at(-1)![1]).toMatchObject({ id: "d1", action: "undo" });
    expect(alarms()).toEqual([]);
    expect(desk.text()).toContain("가나다식품");
    expect(field(desk.card(), "job-text").props.value).toBe(SCRIPT.sms);
  });

  it("다시 보내기를 잇달아 눌러도 저장은 한 번만 되돌린다", async () => {
    const tick = holdTimers();
    const desk = await letterDesk({ "/api/send/status": () => ok({ state: "failed", at: LETTER.at }) });
    await desk.press("보내고 다음 고객");
    await desk.root.act(tick);
    await desk.show();
    const again = buttonsWith(desk.root.tree, "다시 보내기")[0].props.onClick as () => void;
    await desk.root.act(() => {
      again();
      again();
    });
    await desk.show();
    expect(sent().filter(([, body]) => body.action === "undo")).toHaveLength(1);
    expect(desk.toasts.filter(({ tone }) => tone === "error")).toEqual([]);
  });

  it("잘 갔으면 더 묻지 않고 아무것도 알리지 않는다", async () => {
    const tick = holdTimers();
    const desk = await letterDesk({ "/api/send/status": () => ok({ state: "sent", at: LETTER.at }) });
    await desk.press("보내고 다음 고객");
    await desk.root.act(tick);
    await desk.show();
    await desk.root.act(tick);
    await desk.show();
    expect(reply.mock.calls.filter(([url]) => url === "/api/send/status")).toHaveLength(1);
    expect(findAll(desk.root.tree, (node) => node.props.role === "alert")).toEqual([]);
  });
});

describe("서버가 알려 준 가지 않은 글", () => {
  const row = (over: object) => ({ sendId: "old1", id: "d2", companyName: "라마바테크", why: "번호가 없는 번호입니다.", text: "어제 보낸 글", ...over });
  const alarms = (desk: Awaited<ReturnType<typeof letterDesk>>) => findAll(desk.root.tree, (node) => node.props.role === "alert");
  const failing = (...rows: object[]) => ({ "GET /api/send": () => ok({ on: true, state: "waiting", at: LETTER.at, failed: rows }) });

  it("새로 연 화면에서도 알린다. 할 일이 남았으면 그 일을 열고, 끝난 일이면 글만 복사하게 한다", async () => {
    const desk = await letterDesk(failing(row({}), row({ sendId: "old2", id: "끝난 일", companyName: "사아자물산" })));
    const [open, over] = alarms(desk);
    expect(textOf(open)).toContain("라마바테크에 보낸 글이 가지 않은 것 같아요");
    expect(textOf(open)).toContain("번호가 없는 번호입니다.");
    expect(buttonsWith(over, "할 일 열기")).toEqual([]);
    expect(buttonsWith(over, "다시 보내기")).toEqual([]);
    expect(buttonsWith(over, "글 복사")).toHaveLength(1);
    await desk.root.click(buttonsWith(open, "할 일 열기")[0]);
    await desk.show();
    expect(textOf(desk.card())).toContain("라마바테크");
  });

  it("알림을 닫으면 새로 고쳐도 다시 뜨지 않고, 접수 번호만 남긴다", async () => {
    const kept: Record<string, string> = {};
    vi.stubGlobal("localStorage", { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => void (kept[key] = value) });
    Object.assign(window, { localStorage: globalThis.localStorage });
    const desk = await letterDesk(failing(row({})));
    await desk.root.click(buttonsWith(alarms(desk)[0], "알림 닫기")[0]);
    await desk.show();
    expect(alarms(desk)).toEqual([]);
    expect(Object.values(kept)).toEqual(['["old1"]']);
    expect(alarms(await letterDesk(failing(row({}))))).toEqual([]);
  });

  it("여러 건이면 두 건만 먼저 보이고, 남은 수를 눌러 모두 본다", async () => {
    const desk = await letterDesk(failing(...["a", "b", "c", "d"].map((sendId) => row({ sendId, id: sendId }))));
    expect(alarms(desk)).toHaveLength(2);
    await desk.root.click(buttonsWith(desk.root.tree, /^가지 않은 글 2건 더 보기$/)[0]);
    expect(alarms(desk)).toHaveLength(4);
  });

  it("같은 할 일로 다시 보냈으면 앞의 실패는 알리지 않는다", async () => {
    const desk = await letterDesk(failing(row({ id: "d1", companyName: "가나다식품" })));
    expect(alarms(desk)).toHaveLength(1);
    await desk.press("보내고 다음 고객");
    expect(alarms(desk)).toEqual([]);
  });

  it("보내기가 꺼져 있으면 목록이 없어도 화면이 그대로 열린다", async () => {
    server({ "GET /api/send": () => ok({ on: false }) });
    const desk = await start([first]);
    expect(alarms(desk)).toEqual([]);
  });
});

describe("지금 누르면 언제 가는지", () => {
  const reads = () => reply.mock.calls.filter(([url]) => url === "GET /api/send").length;

  it("저녁이면 가는 시각을 미리 말하고, 곧 가는 글에는 시각을 적지 않는다", async () => {
    const evening = await letterDesk({ "GET /api/send": () => ok({ on: true, state: "scheduled", at: "2026-12-25T00:00:00.000Z", failed: [] }) });
    expect(evening.text()).toContain("카카오톡으로 내일 오전 9시에 갑니다");
    const day = await letterDesk({ "GET /api/send": () => ok({ on: true, state: "waiting", at: LETTER.at, failed: [] }) });
    expect(day.text()).toContain("카카오톡으로 갑니다");
  });

  it("다음 일을 열 때와 다른 창에서 돌아왔을 때 다시 읽는다", async () => {
    const desk = await letterDesk();
    const before = reads();
    await desk.press("보내고 다음 고객");
    expect(reads()).toBe(before + 1);
    await desk.root.act(comeBack);
    expect(reads()).toBe(before + 2);
  });
});

describe("저장하면서 함께 알리는 글", () => {
  const review = staged("review", { reason: "applied_waiting", fields: ["result"], facts: { appliedOn: "2026-12-01" } });

  it("뽑힌 금액을 고치면 글 속 금액도 바뀌고, 그 글이 나간 뒤 저장된다", async () => {
    server();
    const desk = await start([review]);
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.type("job-amount", "1,800");
    expect(field(desk.card(), "job-tell").props.value).toContain("새싹 자금 1,800만 원에 선정되었습니다.");
    await desk.type("job-tell", "대표님, 1,800만 원에 뽑히셨습니다. 착수금 100만 원은 그대로입니다.");
    await desk.type("job-amount", "2,000");
    const text = "대표님, 2,000만 원에 뽑히셨습니다. 착수금 100만 원은 그대로입니다.";
    expect(field(desk.card(), "job-tell").props.value).toBe(text);
    await desk.press("문자 보내고 다음 고객");
    expect(paths()).toEqual(["/api/send", "/api/duty"]);
    expect(sent()[0][1]).toMatchObject({ text });
    expect(desk.toasts[0].text).toContain("뽑힘 · 2,000만 원 · 문자로 알림");
  });

  it("전화로 알렸으면 글 없이 저장한다", async () => {
    server();
    const desk = await start([review]);
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.type("job-amount", "1,800");
    await desk.press("전화로 알렸어요 · 다음 고객");
    expect(paths()).toEqual(["/api/duty"]);
    expect(desk.toasts[0].text).toContain("전화로 알림");
  });

  it("보내기가 꺼져 있으면 까닭을 적고, 직접 알린 것으로 저장한다", async () => {
    server({ "GET /api/send": () => ok({ on: false }) });
    const desk = await start([review]);
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.type("job-amount", "1,800");
    expect(desk.text()).toContain(CANNOT);
    expect(buttonsWith(desk.card(), "문자 보내고 다음 고객")).toEqual([]);
    await desk.press("알렸어요 · 다음 고객");
    expect(paths()).toEqual(["/api/duty"]);

    const missed = await start([first]);
    await missed.press("이미 통화했어요");
    await missed.press(/^전화를 안 받음/);
    expect(missed.text()).toContain(CANNOT);
    await missed.press("남겼어요 · 다음 고객");
    expect(paths()).toEqual(["/api/duty", "/api/duty"]);
  });

  it("금액을 안 적었으면 글도 보내지 않는다", async () => {
    server();
    const desk = await start([review]);
    await desk.press("이미 확인했어요");
    await desk.press(/^뽑힘/);
    await desk.press("문자 보내고 다음 고객");
    expect(sent()).toEqual([]);
    expect(desk.text()).toContain("금액을 적어 주세요.");
  });

  it("전화를 안 받으면 남길 글을 먼저 보이고, 글 없이도 넘어갈 수 있다", async () => {
    server();
    const desk = await start([first, second]);
    await desk.press("이미 통화했어요");
    await desk.press(/^전화를 안 받음/);
    expect(sent()).toEqual([]);
    expect(field(desk.card(), "job-leave").props.value).toBe(SCRIPT.missed);
    await desk.press("문자 보내고 다음 고객");
    expect(sent()[0]).toEqual(["/api/send", expect.objectContaining({ text: SCRIPT.missed })]);
    expect(sent()[1]).toEqual(["/api/duty", expect.objectContaining({ id: "d1", action: "missed" })]);
    expect(desk.toasts[0].text).toBe("가나다식품 · 전화를 안 받아 문자를 남김");
    await desk.press("이미 통화했어요");
    await desk.press(/^전화를 안 받음/);
    await desk.press("문자 없이 다음 고객");
    expect(paths()).toEqual(["/api/send", "/api/duty", "/api/duty"]);
  });
});

describe("신청 조건", () => {
  const conds = (over: Partial<PolicyConds> = {}): PolicyConds => ({
    fit: "can-apply",
    allRead: true,
    employees: 3,
    conds: [
      { text: "직원: 10명 이하 — 상시 근로자 수 3명", ok: true },
      { text: "세금 체납 — 해당 없음", ok: true },
    ],
    ...over,
  });
  const applyCard = async (value: PolicyConds | null) => {
    server({ "/api/conds": () => ok(value) });
    return start([staged("apply", { reason: "apply_open_ended" })]);
  };

  it("모두 확인했을 때만 모두 확인했다고 말하고, 적을 내용에 직원 수를 넣는다", async () => {
    const desk = await applyCard(conds());
    expect(reply.mock.calls.find(([url]) => url === "/api/conds")![1]).toEqual({ customerKey: "c1", bucketKey: "p1" });
    expect(desk.text()).toContain("AI가 조건 2개를 모두 확인했어요. 신청할 수 있어요.");
    expect(desk.text()).toContain("상시 근로자 수 3명");
    expect(desk.text()).toContain("직원 수");
  });

  it.each([
    ["맞을 수 있는 정책", conds({ fit: "maybe" }), "AI가 조건 2개를 모두 확인했어요."],
    ["못 읽은 조건이 있음", conds({ allRead: false }), "아직 확인하지 못한 조건이 있어요."],
    ["안 맞는 조건이 있음", conds({ fit: "no", conds: [{ text: "업력 7년 이하 — 업력 9년", ok: false }] }), "맞지 않는 조건이 1개 있어요."],
  ])("%s 이면 신청할 수 있다고 하지 않는다", async (_name, value, text) => {
    const desk = await applyCard(value);
    expect(desk.text()).toContain(text);
    expect(desk.text()).not.toContain("신청할 수 있어요");
  });

  it("고객 자료로 확인한 것이 아닌 것은 따로 적는다", async () => {
    const desk = await applyCard(conds({ assumed: [{ by: "agency", label: "사업성", text: "기관 심사로 정해요" }] }));
    expect(desk.text()).toContain("기관이 심사에서 정할 것");
    expect(desk.text()).toContain("사업성 — 기관 심사로 정해요");
  });

  it("판정이 없거나 아직 비었으면 상자를 그리지 않는다", async () => {
    for (const value of [null, conds({ allRead: false, employees: null, conds: [] })]) {
      const desk = await applyCard(value);
      expect(find(desk.card(), (node) => node.props["aria-label"] === "신청 조건")).toBeUndefined();
      expect(desk.text()).not.toContain("직원 수");
    }
  });
});

describe("청구서", () => {
  it("고친 금액으로 글을 다시 받은 뒤에만 보낸다", async () => {
    let script: (() => Response) | null = null;
    server({
      "/api/money": () => ok({ grant: 18_000_000, rate: 10, fee: 1_800_000, paid: null }),
      "/api/script": () => (script ? script() : ok({ ...SCRIPT, sms: "성공보수는 180만 원입니다." })),
    });
    const desk = await start([duty("m1", { kind: "invoice", reason: "not_claimed", fields: ["date"], facts: { receivedOn: "2026-12-23" } })]);
    expect(reply.mock.calls.filter(([url]) => url === "/api/script").map(([, body]) => body)).toEqual([{ id: "m1", amount: 1_800_000 }]);
    script = () => ok({ ...SCRIPT, sms: "성공보수는 200만 원입니다." });
    await desk.type("job-amount", "200");
    const send = () => buttonsWith(desk.card(), "이대로 청구서 보내기")[0];
    expect(send().props.disabled).toBe(true);
    expect(desk.text()).toContain("금액에 맞춰 글을 고치는 중이에요.");
    await new Promise((resolve) => setTimeout(resolve, 450));
    await desk.show();
    expect(send().props.disabled).toBe(false);
    await desk.press("이대로 청구서 보내기");
    expect(sent()[0]).toEqual(["/api/send", expect.objectContaining({ text: "성공보수는 200만 원입니다." })]);
    expect(sent()[1][0]).toBe("/api/duty");
    expect(JSON.stringify(sent()[1][1])).toContain("2000000");
  });

  it("보내기가 꺼져 있으면 까닭을 적고, 고친 금액에 맞춘 글을 받은 뒤에 직접 보냈다고 적는다", async () => {
    server({
      "GET /api/send": () => ok({ on: false }),
      "/api/money": () => ok({ grant: 18_000_000, rate: 10, fee: 1_800_000, paid: null }),
    });
    const desk = await start([duty("m1", { kind: "invoice", reason: "not_claimed", fields: ["date"], facts: { receivedOn: "2026-12-23" } })]);
    const done = () => buttonsWith(desk.card(), "청구서를 보냈어요 · 다음 고객")[0];
    expect(desk.text()).toContain(CANNOT);
    await desk.type("job-amount", "200");
    expect(done().props.disabled).toBe(true);
    expect(desk.text()).toContain("금액에 맞춰 글을 고치는 중이에요.");
    await new Promise((resolve) => setTimeout(resolve, 450));
    await desk.show();
    expect(done().props.disabled).toBe(false);
    await desk.press("청구서를 보냈어요 · 다음 고객");
    expect(paths()).toEqual(["/api/duty"]);
  });

  it("서버 원 단위 청구 글을 고친 뒤 금액을 바꾸면 새 금액으로 치환·계산 근거를 빼고, 비우면 옛 금액이 남아 보내기를 막는다", async () => {
    const serverSms =
      "안녕하세요, 대표님.\n\n계약한 성공보수는 1,800,000원입니다.\n통장에 들어온 자금 18,000,000원의 10%로 계산한 금액입니다.";
    server({
      "/api/money": () => ok({ grant: 18_000_000, rate: 10, fee: 1_800_000, paid: null }),
      "/api/script": () => ok({ ...SCRIPT, sms: serverSms }),
    });
    const desk = await start([duty("m1", { kind: "invoice", reason: "not_claimed", fields: ["date"], facts: { receivedOn: "2026-12-23" } })]);
    const send = () => buttonsWith(desk.card(), "이대로 청구서 보내기")[0];
    await desk.type("job-text", `${serverSms}\n감사합니다.`);
    await desk.type("job-amount", "150");
    expect(send().props.disabled).toBe(false);
    await desk.type("job-amount", "");
    expect(desk.text()).toContain("글에 적힌 금액도 고쳐 주세요.");
    expect(send().props.disabled).toBe(true);
    await desk.type("job-amount", "150");
    expect(send().props.disabled).toBe(false);
    await desk.press("이대로 청구서 보내기");
    expect(sent()[0]).toEqual([
      "/api/send",
      expect.objectContaining({
        text: "안녕하세요, 대표님.\n\n계약한 성공보수는 1,500,000원입니다.\n감사합니다.",
      }),
    ]);
    expect(JSON.stringify(sent()[1][1])).toContain("1500000");
  });
});

describe("신청 정책 종류", () => {
  it("분야로 종류를 못 정하는 정책은 정책 종류를 고른 뒤에만 신청을 저장한다", async () => {
    server({ "GET /api/send": () => ok({ on: false }) });
    const line = duty("a1", { kind: "apply", bucketKey: "p1", policyTitle: "R&D 과제" });
    const data = work({
      companies: [company("c1", "가나다식품", "김담당", { phone: "010-0000-0000" })],
      policies: [policy("p1", { title: "R&D 과제", category: "R&D·기술", url: null })],
      cases: [workCase("c1", "p1", 4, "applied", { version: 7 })],
      duties: duties([line]),
    });
    const desk = await open([line], { data }, null);
    const done = () => buttonsWith(desk.card(), "알렸어요 · 다음 고객")[0];
    await desk.type("job-receipt", "2026-RD-01");
    expect(done().props.disabled).toBe(true);
    expect(desk.text()).toContain("정책 종류를 고르면 눌러져요.");
    await desk.type("job-kind", "grant");
    expect(done().props.disabled).toBe(false);
    await desk.press("알렸어요 · 다음 고객");
    expect(sent()[0]).toEqual(["/api/journey", expect.objectContaining({ action: "apply", receiptNo: "2026-RD-01", kind: "grant" })]);
  });
});
