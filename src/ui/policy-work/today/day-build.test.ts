// 「오늘 할 일」의 목록과 셈 — 서버가 준 차례와 묶음을 그대로 옮기는지, 끝낸 뒤 어느 일을 여는지 본다.
import { describe, expect, it } from "vitest";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { DutyDone, DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import { createDrafts } from "../work-drafts";
import { CHECKING_TEXT, workIndex } from "../work-rows";
import { duties, duty, TODAY, work } from "../work.fixture";
import { DUTY_LIMITS } from "../../../serve/policy-duty/limits";
import { dayBoard, dayCount, dayTally, followOf, openAfter, seatOf, takeSeats, type DayBoard } from "./day-build";
import { forgetDone, keepDone } from "./today-done";

const NEXT_WORKDAY = "2026-12-28";

/** 오늘 목록에 오르는 한 줄. 고객마다 하나라 줄 번호를 고객 열쇠로도 쓴다. */
const line = (id: string, over: Partial<DutyLine> = {}): DutyLine => duty(id, { customerKey: id, companyName: `${id}상사`, section: "today", ...over });
/** 앞날의 줄 — 서버가 묶음을 주지 않는다. */
const later = (id: string, over: Partial<DutyLine> = {}): DutyLine => duty(id, { customerKey: id, companyName: `${id}상사`, dueOn: NEXT_WORKDAY, ...over });

const place = (customerKey: string, over: Partial<DutyPlace> = {}): DutyPlace => ({
  customerKey,
  companyName: `${customerKey}상사`,
  ownerName: "김담당",
  place: "today",
  why: null,
  since: null,
  days: null,
  nextOn: null,
  next: null,
  dutyId: null,
  ...over,
});

const dated = (key: string, on: string, exact = true): DutyPlace =>
  place(key, { place: "dated", nextOn: on, next: { kind: "check_in", policyTitle: null, on, exact } });

const finished = (id: string, at: string, over: Partial<DutyDone> = {}): DutyDone => ({
  id,
  kind: "docs",
  customerKey: id,
  companyName: `${id}상사`,
  ownerName: "김담당",
  bucketKey: null,
  againOn: null,
  at,
  undo: null,
  ...over,
});

const indexOf = (lines: DutyLine[], extra: Partial<DutyResult> = {}) => workIndex(work({ duties: duties(lines, extra) }), true);

function boardOf(lines: DutyLine[], extra: Partial<DutyResult> = {}, owner = ""): DayBoard {
  const board = dayBoard(indexOf(lines, extra), owner, TODAY, createDrafts());
  if (!board) throw new Error("할 일을 읽지 못함");
  return board;
}

const ids = (board: DayBoard): string[] => board.rows.map((row) => row.id);

describe("목록과 셈", () => {
  it("사람마다 세는 남은 일 · 끝낸 일은 그 사람 화면의 줄 수와 같다", () => {
    const at = `${TODAY}T01:00:00.000Z`;
    const lines = [line("a"), line("b", { ownerName: "이담당" }), line("m", { kind: "interview", card: "meet", reason: "agreed_now" }), line("u", { section: undefined, under: "a" }), later("c")];
    const extra = { doneToday: [finished("z", at), finished("m", at), finished("a", at), finished("y", at, { ownerName: "이담당" })] };
    for (const owner of ["", "김담당", "이담당", "없는사람"]) {
      const board = boardOf(lines, extra, owner);
      expect(dayTally(indexOf(lines, extra), owner, TODAY), owner).toEqual({ left: board.rows.length, done: board.ended.length });
    }
    expect(dayTally(indexOf(lines, extra), "김담당", TODAY)).toEqual({ left: 2, done: 2 });
    expect(dayTally(workIndex(work({ duties: null }), true), "", TODAY)).toBeNull();
  });

  it("받은 차례를 다시 세우지 않아 마감·늦음이 뒤섞여 와도 그대로고 맨 앞의 끊긴 고객 줄은 맨 앞에 남는다 (list-04)", () => {
    const board = boardOf([
      line("끊긴", { section: "quiet", card: "quiet", silent: true }),
      line("보통"),
      line("곧마감", { section: "first", applyEnd: "2026-12-26" }),
      line("오래늦음", { section: "first", dueOn: "2026-12-01" }),
      line("약속", { section: "first", time: "09:00" }),
    ]);
    expect(ids(board)).toEqual(["끊긴", "보통", "곧마감", "오래늦음", "약속"]);
    expect(board.rows.map((row) => row.section)).toEqual(["quiet", "today", "first", "first", "first"]);
  });

  it("묶음이 없는 앞날 줄과 딸린 줄은 목록·줄 모음·종류 수·탭 숫자 어디에도 없다 (summary-02)", () => {
    const lines = [line("a", { card: "docs" }), later("b", { card: "apply" }), duty("c", { customerKey: "a", under: "a", card: "money" })];
    const board = boardOf(lines);
    expect(ids(board)).toEqual(["a"]);
    expect([...board.lines.keys()]).toEqual(["a"]);
    expect(board.counts).toEqual({ quiet: 0, meet: 0, talk: 0, docs: 1, apply: 0, money: 0 });
    expect(dayCount(indexOf(lines), "")).toBe(1);
  });

  it("네 묶음을 더하면 맡은 고객 수이고 담당을 고르면 그 담당 것만 센다 (summary-06)", () => {
    const places = [
      place("a", { place: "silent" }),
      place("b"),
      place("c", { place: "dated" }),
      place("d", { place: "checking" }),
      place("e", { place: "dated", ownerName: "이담당" }),
      place("f", { place: "silent", ownerName: "이담당" }),
    ];
    const lines = [line("a", { section: "quiet" }), line("b"), line("f", { section: "quiet", ownerName: "이담당" })];
    expect(boardOf(lines, { places }).cover).toEqual({ all: 6, quiet: 2, today: 1, dated: 2, checking: 1 });
    const theirs = boardOf(lines, { places }, "이담당");
    expect(theirs.cover).toEqual({ all: 2, quiet: 1, today: 0, dated: 1, checking: 0 });
    expect(ids(theirs)).toEqual(["f"]);
    expect(dayCount(indexOf(lines, { places }), "이담당")).toBe(1);
  });

  it("오늘 줄이 있는 고객은 다음에 할 일에 없고 정한 날은 날짜로, AI 확인 중은 늦어도 날짜와 확인 중 글로 온다 (list-21)", () => {
    const board = boardOf([line("busy"), later("dated", { kind: "docs" })], {
      places: [
        place("busy"),
        place("dated", { place: "dated", nextOn: NEXT_WORKDAY, next: { kind: "docs", policyTitle: null, on: NEXT_WORKDAY, exact: true } }),
        place("checking", { place: "checking", nextOn: "2026-12-31", next: { kind: "check_in", policyTitle: null, on: "2026-12-31", exact: false } }),
      ],
    });
    expect(board.waits).toEqual([
      { key: "dated", name: "dated상사", what: "모자란 것 받기", day: NEXT_WORKDAY, by: null },
      { key: "checking", name: "checking상사", what: CHECKING_TEXT, day: null, by: "2026-12-31" },
    ]);
  });

  it("끊긴 고객이 전화를 안 받아 내일 줄만 남으면 그 줄의 제목과 날짜가 다음에 할 일이다 (list-19)", () => {
    const board = boardOf([later("lost", { silent: true, reason: "not_answered", contact: "phone" })], { places: [place("lost", { place: "silent", why: "never" })] });
    expect(ids(board)).toEqual([]);
    expect(board.cover).toEqual({ all: 1, quiet: 1, today: 0, dated: 0, checking: 0 });
    expect(board.waits).toEqual([{ key: "lost", name: "lost상사", what: "다시 전화하기", day: NEXT_WORKDAY, by: null }]);
  });

  it("다음에 할 일은 날짜가 빠른 차례이고 날짜를 모르는 것은 맨 뒤다 (list-19)", () => {
    const board = boardOf([], {
      places: [
        place("모름", { place: "silent", why: "unread" }),
        dated("늦은날", "2027-01-05"),
        dated("늦어도", "2026-12-29", false),
        dated("나중", "2026-12-30"),
        dated("빠른날", NEXT_WORKDAY),
      ],
    });
    expect(board.waits.map((wait) => [wait.key, wait.day, wait.by])).toEqual([
      ["빠른날", NEXT_WORKDAY, null],
      ["늦어도", null, "2026-12-29"],
      ["나중", "2026-12-30", null],
      ["늦은날", "2027-01-05", null],
      ["모름", null, null],
    ]);
  });

  it("고객마다 줄이 하나면 오늘 줄의 고객 수와 다음에 할 일의 수를 더해 맡은 고객 수가 된다 (summary-07)", () => {
    const places = [place("a"), place("b", { place: "silent" }), dated("c", NEXT_WORKDAY), place("d", { place: "checking" }), place("e", { place: "silent" })];
    const board = boardOf([line("a"), line("b", { section: "quiet" }), later("c"), later("e")], { places });
    const busy = new Set([...board.lines.values()].map((one) => one.customerKey));
    expect([...busy]).toEqual(["a", "b"]);
    expect(board.waits.map((wait) => wait.key).sort()).toEqual(["c", "d", "e"]);
    expect(busy.size + board.waits.length).toBe(board.cover.all);
  });

  it("끝낸 일은 다시 열린 줄을 빼고 최근에 끝낸 것이 앞이다 (list-25)", () => {
    const board = boardOf([line("reopened"), later("moved")], {
      doneToday: [
        finished("early", "2026-12-24T00:10:00.000Z", { result: "서류를 받음" }),
        finished("reopened", "2026-12-24T03:00:00.000Z"),
        finished("late", "2026-12-24T05:00:00.000Z"),
        finished("moved", "2026-12-24T02:00:00.000Z", { againOn: NEXT_WORKDAY }),
      ],
    });
    expect(board.ended.map((one) => one.done.id)).toEqual(["late", "moved", "early"]);
    expect(board.ended[2]).toMatchObject({ name: "early상사", title: "모자란 것 받기", picked: "서류를 받음" });
  });

  it("방금 끝낸 일은 카드에 보이던 제목 그대로 적고, 되돌리면 지운다 (list-25)", () => {
    const drafts = createDrafts();
    const at = "2026-12-24T05:00:00.000Z";
    const index = indexOf([], { doneToday: [finished("a", at, { kind: "guide", result: "신청하기로 함" })] });
    const first = () => dayBoard(index, "", TODAY, drafts)!.ended[0];
    keepDone(drafts, "a", { label: "신청하기로 함", title: "디지털 전환 지원 안내하기" }, Date.parse(at));
    expect(first()).toMatchObject({ title: "디지털 전환 지원 안내하기", picked: "신청하기로 함" });
    // 한참 앞서 끝낸 같은 일의 제목은 쓰지 않는다.
    keepDone(drafts, "a", { label: "신청하기로 함", title: "디지털 전환 지원 안내하기" }, Date.parse(at) - 120_000);
    expect(first()).toMatchObject({ title: "맞는 정책 안내하기" });
    keepDone(drafts, "a", { label: "신청하기로 함", title: "디지털 전환 지원 안내하기" }, Date.parse(at));
    forgetDone(drafts, "a");
    expect(first()).toMatchObject({ title: "맞는 정책 안내하기" });
  });

  it("「지금 인터뷰하기로 함」은 같은 줄이 인터뷰로 이어져도 끝낸 일에 적어 되돌릴 수 있다 (list-25 · quiet-18)", () => {
    const done = finished("a", "2026-12-24T01:00:00.000Z", { kind: "interview", result: "지금 인터뷰하기로 함", undo: { by: "duty", version: 1 } });
    const board = boardOf([line("a", { kind: "interview", card: "meet", reason: "agreed_now" })], { doneToday: [done] });
    expect(ids(board)).toEqual(["a"]);
    expect(board.ended).toMatchObject([{ done: { id: "a", undo: { by: "duty" } }, title: "기업상태표 인터뷰 하기", picked: "지금 인터뷰하기로 함" }]);
    // 그 밖의 까닭으로 아직 열려 있는 줄은 끝낸 일이 아니다.
    expect(boardOf([line("a", { kind: "interview", card: "meet", reason: "blank_left" })], { doneToday: [done] }).ended).toEqual([]);
  });

  it("할 일을 읽지 못했으면 목록과 탭 숫자가 모두 null 이고 할 일이 0건이면 0이다", () => {
    const unread = workIndex(work({ duties: null }), true);
    expect(dayBoard(unread, "", TODAY, createDrafts())).toBeNull();
    expect(dayCount(unread, "")).toBeNull();
    expect(dayCount(indexOf([]), "")).toBe(0);
  });
});

describe("끊긴 고객에게 다시 전화할 날", () => {
  const silent = (key: string): DutyPlace => place(key, { place: "silent" });

  it("끊긴 고객의 앞날 줄이 하나면 그날이다", () => {
    expect(boardOf([later("a")], { places: [silent("a")] }).again).toEqual({ day: NEXT_WORKDAY, more: false });
  });

  it("고객마다 날이 다르면 가장 빠른 날과 더 있다는 표시를 준다", () => {
    const lines = [later("b", { dueOn: "2026-12-29" }), later("a")];
    expect(boardOf(lines, { places: [silent("b"), silent("a")] }).again).toEqual({ day: NEXT_WORKDAY, more: true });
  });

  it("고객이 여럿이어도 날이 같으면 더 있다고 하지 않는다", () => {
    expect(boardOf([later("a"), later("b")], { places: [silent("a"), silent("b")] }).again).toEqual({ day: NEXT_WORKDAY, more: false });
  });

  it("한 고객의 앞날 줄이 여럿이면 가장 빠른 날만 센다", () => {
    const lines = [later("a", { dueOn: "2026-12-30" }), later("a2", { customerKey: "a" })];
    expect(boardOf(lines, { places: [silent("a")] }).again).toEqual({ day: NEXT_WORKDAY, more: false });
  });

  it("앞날 줄이 없거나, 끊긴 고객이 아니거나, 오늘 줄이 있으면 없다", () => {
    expect(boardOf([], { places: [silent("a")] }).again).toBeNull();
    expect(boardOf([later("a")], { places: [dated("a", NEXT_WORKDAY)] }).again).toBeNull();
    expect(boardOf([line("a", { section: "quiet" }), later("a2", { customerKey: "a" })], { places: [silent("a")] }).again).toBeNull();
  });
});

describe("일을 끝낸 뒤 열 일", () => {
  const CARDS = { a: "talk", b: "docs", c: "talk", d: "docs" } as const;
  const rest = (...left: (keyof typeof CARDS)[]): DayBoard => boardOf(left.map((id) => line(id, { card: CARDS[id] })));
  const before = rest("a", "b", "c", "d").rows;

  it("이어진 일이 있으면 그 줄을 열고 거른 종류와 다르면 거르기를 푼다 (card-28)", () => {
    const board = boardOf([line("a", { card: "talk" }), line("c", { card: "talk" }), line("이어진", { card: "docs", follows: "b" })]);
    expect(openAfter(before, "b", board, null)).toEqual({ id: "이어진", kind: null });
    expect(openAfter(before, "b", board, "docs")).toEqual({ id: "이어진", kind: "docs" });
    expect(openAfter(before, "b", board, "talk")).toEqual({ id: "이어진", kind: null });
  });

  it("「지금 인터뷰하기로 함」은 같은 줄이 인터뷰로 이어진다", () => {
    const board = boardOf([line("a"), line("b", { reason: "agreed_now", card: "meet" }), line("c")]);
    expect(followOf("b", board)).toMatchObject({ id: "b" });
    expect(openAfter(before, "b", board, null)).toEqual({ id: "b", kind: null });
    // 같은 줄이 다른 까닭으로 남았으면 이어진 일이 아니다.
    const stayed = boardOf([line("a"), line("b", { reason: "blank_left" }), line("c")]);
    expect(followOf("b", stayed)).toBeNull();
    expect(openAfter(before, "b", stayed, null)).toEqual({ id: "c", kind: null });
  });

  it("이어진 일이 없으면 같은 자리의 다음 줄을 열고 마지막이었으면 앞 줄을 연다 (card-28)", () => {
    expect(openAfter(before, "b", rest("a", "c", "d"), null)).toEqual({ id: "c", kind: null });
    expect(openAfter(before, "d", rest("a", "b", "c"), null)).toEqual({ id: "c", kind: null });
  });

  it("접힌 줄의 일을 끝내면 다른 고객으로 넘어가지 않고, 남아 있는 위 줄에 머문다", () => {
    // b 줄 아래 접혀 있던 일(b-접힘)을 끝냈고 b 는 그대로 남았다.
    expect(openAfter(before, "b-접힘", rest("a", "b", "c", "d"), null, "b", "b")).toEqual({ id: "b", kind: null });
    expect(openAfter(before, "b-접힘", rest("a", "b", "c", "d"), "docs", "b", "b")).toEqual({ id: "b", kind: "docs" });
    // 위 줄까지 사라졌으면 같은 자리의 다음 줄이다.
    expect(openAfter(before, "b-접힘", rest("a", "c", "d"), null, "b", "b")).toEqual({ id: "c", kind: null });
    // 이어진 일이 있으면 그 일이 먼저다.
    const follow = boardOf([line("b", { card: "docs" }), line("이어진", { card: "talk", follows: "b-접힘" })]);
    expect(openAfter(before, "b-접힘", follow, null, "b", "b")).toEqual({ id: "이어진", kind: null });
  });

  it("종류를 거른 때에는 그 종류 안의 같은 자리를 연다 (summary-26)", () => {
    expect(openAfter(before, "a", rest("b", "c", "d"), "talk")).toEqual({ id: "c", kind: "talk" });
    expect(openAfter(before, "c", rest("a", "b", "d"), "talk")).toEqual({ id: "a", kind: "talk" });
  });

  it("거른 종류에 남은 일이 없으면 거르기를 풀고 남은 전체의 같은 자리에서 고른다 (summary-26)", () => {
    expect(openAfter(before, "c", rest("b", "d"), "talk")).toEqual({ id: "d", kind: null });
  });

  it("남은 일이 하나도 없으면 아무 줄도 열지 않는다 (list-10)", () => {
    expect(openAfter(before, "a", rest(), null)).toEqual({ id: null, kind: null });
    expect(openAfter(before, "a", rest(), "talk")).toEqual({ id: null, kind: null });
  });
});

describe("이어진 일의 자리 (state-06)", () => {
  const seated = (before: DayBoard, doneId: string, after: DayBoard) => {
    const seat = seatOf(before.rows, doneId, after);
    return takeSeats(after.rows, seat ? [seat] : []);
  };
  const shape = (rows: DayBoard["rows"]) => rows.map((row) => `${row.id}:${row.section}`);

  it("끝낸 일의 자리에 들어가고 「가장 먼저」를 이어받는다", () => {
    const before = boardOf([line("a", { section: "first" }), line("b", { section: "first" }), line("c")]);
    const after = boardOf([line("b", { section: "first" }), line("c"), line("a2", { follows: "a" })]);
    expect(shape(seated(before, "a", after))).toEqual(["a2:first", "b:first", "c:today"]);
  });

  it("끝낸 일의 번호가 보던 줄과 달라도 그 줄의 자리를 찾는다 — 서류 받기는 신청 줄에서 끝난다", () => {
    const before = boardOf([line("z", { section: "first" }), line("apply", { section: "first" }), line("c")]);
    const after = boardOf([line("z", { section: "first" }), line("c"), line("apply", { follows: "docs" })]);
    const seat = seatOf(before.rows, "docs", after, "apply")!;
    expect(shape(takeSeats(after.rows, [seat]))).toEqual(["z:first", "apply:first", "c:today"]);
    expect(openAfter(before.rows, "docs", boardOf([line("z"), line("c")]), null, "apply")).toEqual({ id: "c", kind: null });
  });

  it("앞 일이 「가장 먼저」가 아니었으면 자리만 이어받고 서버가 정한 묶음에 둔다", () => {
    const before = boardOf([line("a"), line("b"), line("c")]);
    const after = boardOf([line("b2", { follows: "b" }), line("a"), line("c")]);
    expect(shape(seated(before, "b", after))).toEqual(["a:today", "b2:today", "c:today"]);
    // 끊긴 고객과 통화하고 나면 더는 끊긴 고객이 아니다.
    const quiet = boardOf([line("a", { section: "quiet" }), line("c")]);
    expect(shape(seated(quiet, "a", boardOf([line("c"), line("a2", { follows: "a" })])))).toEqual(["a2:today", "c:today"]);
  });

  it("빈자리에 서버가 새로 올린 일이 있어도 「가장 먼저」는 정한 수를 넘지 않는다", () => {
    const keys = Array.from({ length: DUTY_LIMITS.firstMax }, (_, i) => `f${i}`);
    const before = boardOf([...keys.map((id) => line(id, { section: "first" })), line("over"), line("z")]);
    const after = boardOf([...keys.slice(1).map((id) => line(id, { section: "first" })), line("over", { section: "first" }), line("z"), line("new", { follows: "f0" })]);
    expect(shape(seated(before, "f0", after))).toEqual(["new:first", ...keys.slice(1).map((id) => `${id}:first`), "over:today", "z:today"]);
  });

  it("이어진 일이 없거나 이미 끝났으면 서버가 준 차례 그대로다", () => {
    const before = boardOf([line("a", { section: "first" }), line("b")]);
    const after = boardOf([line("b"), line("c")]);
    expect(seatOf(before.rows, "a", after)).toBeNull();
    const seat = { doneId: "a", id: "gone", ahead: [], first: true };
    expect(takeSeats(after.rows, [seat])).toEqual(after.rows);
  });

  it("다른 고객의 일을 이어서 끝내도 앞서 이어진 일은 제자리에 남는다", () => {
    const before = boardOf([line("a", { section: "first" }), line("b"), line("c")]);
    const once = boardOf([line("b"), line("c"), line("a2", { follows: "a" })]);
    const first = seatOf(before.rows, "a", once)!;
    const rows = takeSeats(once.rows, [first]);
    const twice = boardOf([line("b"), line("a2", { follows: "a" }), line("c2", { follows: "c" })]);
    const second = seatOf(rows, "c", twice)!;
    expect(shape(takeSeats(twice.rows, [first, second]))).toEqual(["a2:first", "b:today", "c2:today"]);
  });
});
