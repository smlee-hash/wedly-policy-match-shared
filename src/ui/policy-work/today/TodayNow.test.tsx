// 약속한 시각이 됐을 때 — 그 일이 저절로 열리는 것과, 하던 일을 끊지 않는 것.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buttonsWith, find, textOf } from "../../policy-deadline/test-kit";
import { duty, TODAY } from "../work.fixture";
import { first, open, second, stubDesk, unstubDesk } from "./desk.fixture";

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...(await import("../../policy-deadline/test-kit")).hooks }));

const ticks = new Set<() => void>();
let active: { tagName: string } | null = null;
beforeEach(() => {
  stubDesk();
  ticks.clear();
  active = null;
  Object.assign(window, { setInterval: (tick: () => void) => void ticks.add(tick) });
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => active });
});
afterEach(unstubDesk);

/** 서울 10시 30분에 걸기로 한 전화. */
const promise = duty("p1030", { kind: "promise", reason: "promised_contact", customerKey: "c2", companyName: "라마바테크", facts: { dueTime: "10:30" } });
const other = duty("d3", { ...second, id: "d3", kind: "check_in", reason: "silent", customerKey: "c3", companyName: "하하물산" });

type Desk = Awaited<ReturnType<typeof open>>;
const clock = async (desk: Desk, time: string) => {
  vi.setSystemTime(new Date(`${TODAY}T${time}:00+09:00`));
  await desk.root.act(() => ticks.forEach((tick) => tick()));
  await desk.show();
};
const HERE = "그래서 이 일을 맨 위로 올렸어요. 먼저 하세요.";
const LATER = "지금 보는 일을 마치면 바로 하세요.";
const page = (desk: Desk) => textOf(desk.root.tree);
const cell = (desk: Desk, name: string) =>
  buttonsWith(find(desk.root.tree, (node) => node.props["aria-label"] === "종류별로 보기")!, new RegExp(name))[0];

describe("약속한 시각이 되면", () => {
  it("다른 일을 보고 있었어도 그 일이 저절로 열린다", async () => {
    const desk = await open([first, promise, other]);
    await desk.row("하하물산");
    expect(desk.text()).toContain("하하물산");
    await clock(desk, "10:29");
    expect(desk.text()).toContain("하하물산");
    await clock(desk, "10:30");
    expect(desk.text()).toContain("라마바테크");
    expect(page(desk)).toContain(HERE);
  });

  it("오늘 마감인 신청이 이미 위에 있어도, 시각이 된 약속을 띠로 알리고 연다", async () => {
    const closing = duty("end", { kind: "apply", reason: "apply_before_close", bucketKey: "p1", customerKey: "c1", applyEnd: TODAY });
    const desk = await open([closing, promise]);
    expect(page(desk)).toContain("가나다식품 신청 마감이 오늘이에요");
    expect(desk.text()).toContain("마감이 가까워서 전화보다 먼저 해요");
    expect(desk.text()).not.toContain("시각이 됐어요");
    await clock(desk, "10:30");
    expect(page(desk)).toContain("라마바테크에 오전 10시 30분에 전화하기로 했어요");
    expect(desk.text()).toContain("라마바테크");
    expect(desk.text()).toContain("시각이 됐어요. 지금 바로 하세요.");
  });

  it("전화가 아닌 일의 시각을 전화 약속이나 마감이라고 말하지 않는다", async () => {
    const lines = [
      duty("doc", { kind: "docs", reason: "materials_missing", bucketKey: "p1", facts: { dueTime: "10:30" } }),
      duty("go", { kind: "apply", reason: "apply_open_ended", bucketKey: "p1", facts: { dueTime: "10:30" } }),
      duty("vow", { kind: "promise", reason: "promised_work", facts: { dueTime: "10:30" } }),
    ];
    for (const line of lines) {
      vi.setSystemTime(new Date(`${TODAY}T10:00:00+09:00`));
      const desk = await open([line]);
      await clock(desk, "10:30");
      expect(page(desk), line.id).toContain("가나다식품 일을 오전 10시 30분에 하기로 했어요");
      expect(page(desk), line.id).not.toMatch(/전화하기로 했어요|마감이 오늘/);
    }
  });

  it("한 번만 연다 — 그 뒤 다른 일을 고르면 그 일에 머문다", async () => {
    const desk = await open([first, promise]);
    await clock(desk, "10:30");
    await desk.row("가나다식품");
    await clock(desk, "10:31");
    expect(desk.text()).toContain("가나다식품");
    expect(page(desk)).toContain(LATER);
  });

  it("처음 열 때 이미 시각이 지난 일이 있어도 주소로 고른 일을 바꾸지 않는다", async () => {
    vi.setSystemTime(new Date(`${TODAY}T10:40:00+09:00`));
    const desk = await open([first, promise], { state: { ...(await import("../work.fixture")).state({ dutyId: "d1" }) } });
    expect(desk.text()).toContain("가나다식품");
    await clock(desk, "10:41");
    expect(desk.text()).toContain("가나다식품");
  });

  it("다시 읽어 오늘 마감인 신청이 새로 들어와도 보던 일을 바꾸지 않고 띠로만 알린다", async () => {
    const desk = await open([first, other]);
    await desk.row("하하물산");
    await desk.reread([duty("end", { kind: "apply", reason: "apply_before_close", bucketKey: "p1", customerKey: "c2", companyName: "라마바테크", applyEnd: TODAY }), first, other]);
    expect(page(desk)).toContain("라마바테크 신청 마감이 오늘이에요");
    expect(page(desk)).toContain(LATER);
    expect(desk.text()).toContain("하하물산");
  });

  it("통화 중이거나 결과 칸을 연 중이거나 글을 적는 중이면 하던 일을 그대로 둔다", async () => {
    const calling = await open([first, promise]);
    await calling.root.click(find(calling.card(), (node) => node.props["aria-label"] === "가나다식품 전화 걸기")!);
    await calling.show();
    await clock(calling, "10:30");
    expect(calling.text()).toContain("가나다식품 대표님과 통화 중");
    expect(page(calling)).toContain(LATER);

    vi.setSystemTime(new Date(`${TODAY}T10:00:00+09:00`));
    const choosing = await open([first, promise]);
    await choosing.press("이미 통화했어요");
    await choosing.press(/^다시 걸어 달라고 함/);
    await clock(choosing, "10:30");
    expect(choosing.text()).toContain("언제 다시 할까요?");
    expect(choosing.text()).toContain("가나다식품");

    vi.setSystemTime(new Date(`${TODAY}T10:00:00+09:00`));
    const typing = await open([first, promise]);
    active = { tagName: "TEXTAREA" };
    await clock(typing, "10:30");
    expect(typing.text()).toContain("가나다식품");
    expect(page(typing)).toContain(LATER);
  });
});

describe("「지금 하기」와 종류 거르기", () => {
  it("다른 종류만 보던 중에도 거르기를 풀고 그 일을 연다", async () => {
    const docs = duty("doc", { kind: "docs", reason: "materials_missing", bucketKey: "p1" });
    const desk = await open([docs, promise]);
    await desk.root.click(cell(desk, "서류"));
    await desk.show();
    await clock(desk, "10:30");
    expect(page(desk)).toContain("서류 받을 곳만 보는 중");
    await desk.root.click(buttonsWith(desk.root.tree, "지금 하기")[0]);
    await desk.show();
    expect(desk.text()).toContain("라마바테크");
    expect(page(desk)).not.toContain("만 보는 중");
  });

  it("종류를 거르면 보던 일의 통화와 열린 칸을 닫는다", async () => {
    const docs = duty("doc", { kind: "docs", reason: "materials_missing", bucketKey: "p1", customerKey: "c2", companyName: "라마바테크" });
    const desk = await open([first, docs]);
    await desk.press("이미 통화했어요");
    await desk.press(/^다시 걸어 달라고 함/);
    expect(desk.text()).toContain("언제 다시 할까요?");
    await desk.root.click(cell(desk, "서류"));
    await desk.show();
    expect(desk.text()).toContain("라마바테크");
    await desk.root.click(cell(desk, "서류"));
    await desk.show();
    await desk.row("가나다식품");
    expect(desk.text()).toContain("통화는 어떻게 됐나요?");
    expect(desk.text()).not.toContain("언제 다시 할까요?");
  });
});
