import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CalendarView, DayCell, DayList } from "./CalendarView";
import type { CalendarItem } from "./guide-types";
import { addMonths, cellNames, closeItem, itemsOn, monthDays, monthRange, monthTitle, pickDay, turnable } from "./month";
import { KIND_LOOK, KIND_ORDER } from "./parts";
import { PickRow } from "./Split";

const TODAY = "2026-12-28";
const item = (id: string, over: Partial<CalendarItem> = {}): CalendarItem => ({
  id,
  day: TODAY,
  kind: "talk",
  name: `${id}상사`,
  text: "전화하기",
  open: { to: "customer", customerKey: id },
  ...over,
});
const four = ["하나", "둘", "셋", "넷"].map((id) => item(id));

const view = (items: CalendarItem[]) => renderToStaticMarkup(<CalendarView today={TODAY} items={items} onOpen={() => {}} />);
const cell = (day: string, items: CalendarItem[], on = false) => renderToStaticMarkup(<DayCell day={day} today={TODAY} items={items} on={on} onPick={() => {}} />);
const side = (day: string, items: CalendarItem[]) => renderToStaticMarkup(<DayList day={day} today={TODAY} items={items} onOpen={() => {}} />);
const tag = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";
const dayNumber = (html: string) => html.match(/<span class="([^"]*)">\d+<\/span>/)?.[1].split(" ") ?? [];

type El = ReactElement<{ children?: ReactNode; onClick?: () => void }>;
const find = (node: ReactNode, type: unknown): El[] => {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => find(child, type));
  if (!isValidElement<El["props"]>(node)) return [];
  return [...(node.type === type ? [node] : []), ...find(node.props.children, type)];
};

describe("달력에 올라가는 일", () => {
  it("calendar-01 받은 일은 오늘 일·다음 일·마감 모두 그 날짜 칸에 올라간다", () => {
    const html = view([
      item("오늘일", { open: { to: "today", jobId: "j1" } }),
      item("다음일", { day: "2026-12-30" }),
      closeItem({ bucketKey: "b1", name: "수출바우처", close: "2026-12-31" }, 2)!,
    ]);
    for (const label of ["12월 28일(월) 할 일 1건", "12월 30일(수) 할 일 1건", "12월 31일(목) 할 일 1건"]) expect(tag(html, label.replace(/[()]/g, "\\$&"))).not.toBe("");
    for (const name of ["오늘일상사", "다음일상사", "수출바우처"]) expect(html).toContain(name);
  });
  it("calendar-02 마감 줄은 정책 이름과 고객 수이고 신청 색이며 마감이나 고객이 없으면 만들지 않는다", () => {
    const policy = { bucketKey: "b1", name: "수출바우처", close: "2026-12-31" };
    expect(closeItem(policy, 3)).toEqual({
      id: "close:b1",
      day: "2026-12-31",
      kind: "apply",
      name: "수출바우처",
      text: "신청 마감, 고객 3곳",
      open: { to: "policy", bucketKey: "b1" },
    });
    expect(closeItem(policy, 0)).toBeNull();
    expect(closeItem({ ...policy, close: null }, 3)).toBeNull();
  });
  it("calendar-03 색은 글을 보고 짐작하지 않고 받은 일의 종류를 따른다", () => {
    for (const kind of ["money", "meet", "apply", "talk"] as const) {
      const items = [item("가", { kind, text: "심사·피드백·신청하기" })];
      expect(side(TODAY, items)).toContain(KIND_LOOK[kind].tile);
      expect(cell(TODAY, items)).toContain(KIND_LOOK[kind].tile);
    }
  });
});

describe("달 넘기기", () => {
  it("calendar-04 달 제목과 앞 달·다음 달 단추가 있고 범위 끝에서는 잠긴다", () => {
    const now = view([]);
    expect(now).toContain("2026년 12월");
    expect(tag(now, "앞 달")).toContain('disabled=""');
    expect(tag(now, "다음 달")).not.toContain('disabled=""');
    expect(tag(view([item("지난", { day: "2026-11-03" })]), "앞 달")).not.toContain('disabled=""');

    expect(monthRange([], TODAY)).toEqual({ first: "2026-12", last: "2027-12" });
    const range = monthRange([item("앞", { day: "2026-10-02" }), item("뒤", { day: "2028-02-01" })], TODAY);
    expect(range).toEqual({ first: "2026-10", last: "2028-02" });
    expect(turnable("2026-10", range)).toEqual({ prev: false, next: true });
    expect(turnable("2028-02", range)).toEqual({ prev: true, next: false });
    expect([addMonths("2026-12", 1), addMonths("2027-01", -1)]).toEqual(["2027-01", "2026-12"]);
    expect([monthTitle("2026-12"), monthTitle("2027-01")]).toEqual(["2026년 12월", "2027년 1월"]);
  });
  it("calendar-05 달을 넘기면 오늘 달은 오늘, 다른 달은 일이 있는 첫날, 없으면 1일을 고른다", () => {
    const items = [item("뒤", { day: "2027-01-20" }), item("앞", { day: "2027-01-05" }), item("이달", { day: "2026-12-02" })];
    expect(pickDay("2026-12", items, TODAY)).toBe(TODAY);
    expect(pickDay("2027-01", items, TODAY)).toBe("2027-01-05");
    expect(pickDay("2027-02", items, TODAY)).toBe("2027-02-01");
  });
});

describe("달력 칸", () => {
  it("calendar-06 요일은 일요일부터 일곱 칸이다", () => {
    const heads = [...view([]).matchAll(/<span[^>]*text-center[^>]*>([일월화수목금토])<\/span>/g)].map((m) => m[1]);
    expect(heads.join("")).toBe("일월화수목금토");
  });
  it("calendar-07 1일 요일만큼 비우고 마지막 주를 일곱 칸으로 채운다", () => {
    const december = monthDays("2026-12");
    expect(december).toHaveLength(35);
    expect(december.slice(0, 3)).toEqual([null, null, "2026-12-01"]);
    expect(december.slice(-3)).toEqual(["2026-12-31", null, null]);
    const january = monthDays("2027-01");
    expect(january).toHaveLength(42);
    expect(january.indexOf("2027-01-01")).toBe(5);
    expect(monthDays("2026-02")).toHaveLength(28);
    expect(monthDays("2026-02")).not.toContain(null);
    const html = view([]);
    expect(html.match(/<span aria-hidden="true"><\/span>/g)).toHaveLength(4);
    expect(html.match(/aria-label="[^"]*할 일 \d+건"/g)).toHaveLength(31);
  });
  it("calendar-08 누른 날이 눌림 상태이고 읽기 이름에 날짜와 건수가 있다", () => {
    const two = [item("가", { day: "2026-12-30" }), item("나", { day: "2026-12-30" })];
    expect(cell("2026-12-30", two, true)).toContain('aria-pressed="true"');
    expect(cell("2026-12-30", two)).toContain('aria-pressed="false"');
    expect(cell("2026-12-30", two)).toContain('aria-label="12월 30일(수) 할 일 2건"');
    const pressed = view([]).match(/<button[^>]*aria-pressed="true"[^>]*>/g);
    expect(pressed).toHaveLength(1);
    expect(pressed?.[0]).toContain("12월 28일(월) 할 일 0건");
    const onPick = vi.fn();
    (DayCell({ day: "2026-12-30", today: TODAY, items: two, on: false, onPick }) as El).props.onClick?.();
    expect(onPick).toHaveBeenCalledWith("2026-12-30");
  });
  it("calendar-09 오늘 숫자는 강조색 동그라미, 지난 날은 흐린 글자다", () => {
    expect(dayNumber(cell(TODAY, []))).toEqual(expect.arrayContaining(["rounded-full", "bg-accent-500", "text-text-white"]));
    expect(dayNumber(cell("2026-12-27", []))).toContain("text-text-tertiary");
    expect(dayNumber(cell("2026-12-29", []))).toContain("text-text-primary");
    expect(dayNumber(cell("2026-12-29", []))).not.toContain("bg-accent-500");
  });
  it("calendar-10 이름은 세 개까지, 네 건부터는 두 개와 나머지 건수를 받은 차례로 보인다", () => {
    expect(cellNames(four.slice(0, 3))).toEqual({ shown: four.slice(0, 3), more: 0 });
    expect(cellNames(four)).toEqual({ shown: four.slice(0, 2), more: 2 });
    const mixed = [item("나중", { day: "2026-12-30" }), item("먼저"), item("다음")];
    expect(itemsOn(mixed, TODAY).map((x) => x.id)).toEqual(["먼저", "다음"]);
    const html = cell(TODAY, four);
    expect(html.indexOf("하나상사")).toBeGreaterThan(-1);
    expect(html.indexOf("둘상사")).toBeGreaterThan(html.indexOf("하나상사"));
    expect(html).not.toContain("셋상사");
    expect(html).toContain("+2건");
    expect(cell(TODAY, four.slice(0, 3))).toContain("셋상사");
    expect(cell(TODAY, four.slice(0, 3))).not.toContain("+");
  });
  it("calendar-11 좁은 화면은 이름을 숨기고 건수만 보인다", () => {
    const html = cell(TODAY, four.slice(0, 2));
    expect(html).toMatch(/<span class="[^"]*sm:hidden[^"]*">2건<\/span>/);
    expect(html).toMatch(/<span class="hidden [^"]*sm:block[^"]*">하나상사<\/span>/);
    expect(cell(TODAY, [])).not.toContain("0건</span>");
  });
  it("calendar-12 넓은 화면 아래에 여섯 종류의 색 설명이 있다", () => {
    const list = view([]).match(/<ul class="([^"]*)" aria-label="색이 뜻하는 일">(.*?)<\/ul>/);
    expect(list?.[1].split(" ")).toEqual(expect.arrayContaining(["hidden", "sm:flex"]));
    expect([...(list?.[2] ?? "").matchAll(/<li[^>]*>([^<]+)<\/li>/g)].map((m) => m[1])).toEqual(KIND_ORDER.map((k) => KIND_LOOK[k].name));
    for (const kind of KIND_ORDER) expect(list?.[2]).toContain(KIND_LOOK[kind].tile);
  });
});

describe("고른 날 목록", () => {
  it("calendar-13 제목은 오늘이면 「오늘 · 날짜」, 아니면 날짜이고 건수가 보인다", () => {
    const html = side(TODAY, four.slice(0, 2));
    expect(html).toContain(">오늘 · 12월 28일(월)</h3>");
    expect(html).toMatch(/<\/h3><\/div><span[^>]*>2<\/span>/);
    expect(side("2026-12-30", [])).toContain(">12월 30일(수)</h3>");
    expect(side("2026-12-30", [])).not.toContain("오늘 ·");
  });
  it("calendar-14 줄마다 종류 그림, 이름, 할 일, 화살표가 보인다", () => {
    const html = side(TODAY, [item("가", { kind: "docs", text: "서류 받기 전화" }), item("나", { kind: "money", text: "입금 확인하기" })]);
    expect(html.match(/<li/g)).toHaveLength(2);
    // 다른 화면으로 가는 줄이라 눌림 단추로 읽히면 안 된다.
    expect(html).not.toContain("aria-pressed");
    expect(html.match(/size-4 shrink-0 text-text-tertiary/g)).toHaveLength(2);
    for (const text of ["가상사", "서류 받기 전화", "나상사", "입금 확인하기", KIND_LOOK.docs.tile, KIND_LOOK.money.tile]) expect(html).toContain(text);
  });
  it("calendar-15 오늘 일 줄을 누르면 오늘 할 일의 그 일을 연다", () => {
    const onOpen = vi.fn();
    const items = [item("가", { open: { to: "today", jobId: "j1" } })];
    find(DayList({ day: TODAY, today: TODAY, items, onOpen }), PickRow)[0].props.onClick?.();
    expect(onOpen).toHaveBeenCalledWith({ to: "today", jobId: "j1" });
  });
  it("calendar-16 고객 줄은 그 고객을, 마감 줄은 그 정책을 연다", () => {
    const onOpen = vi.fn();
    const items = [item("가"), closeItem({ bucketKey: "b1", name: "수출바우처", close: TODAY }, 1)!];
    for (const row of find(DayList({ day: TODAY, today: TODAY, items, onOpen }), PickRow)) row.props.onClick?.();
    expect(onOpen.mock.calls).toEqual([[{ to: "customer", customerKey: "가" }], [{ to: "policy", bucketKey: "b1" }]]);
  });
  it("calendar-17 일이 없는 날은 까닭과 다음 할 일을 적는다", () => {
    const html = side("2026-12-29", []);
    expect(html).toContain("정해진 일이 없습니다");
    expect(html).toContain("색이 있는 날짜를 누르면 그날 할 일이 나옵니다.");
    expect(html).not.toContain("<li");
  });
});
