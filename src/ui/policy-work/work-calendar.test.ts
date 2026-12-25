import { describe, expect, it } from "vitest";
import { calendarRows, calendarSideCounts, cellLines, dayRows, kindCounts, monthCells, weekStrip } from "./work-calendar";
import { todayGroups, workIndex } from "./work-rows";
import { TODAY, company, duties, duty, policy, state, work, workCase } from "./work.fixture";

const rowsOf = (data: Parameters<typeof workIndex>[0], over = {}) => calendarRows(workIndex(data), state(over), TODAY)!;
const brief = (rows: ReturnType<typeof rowsOf>) => rows.map((r) => [r.day, r.kind, r.customerKey, r.title]);

describe("달력 줄", () => {
  const data = work({
    companies: [company("c1", "가나다식품", "김담당", { nextContactOn: "2026-12-29" }), company("c2", "라마바테크", "이담당")],
    policies: [policy("p1", { applyEnd: "2026-12-28" }), policy("p2", { applyEnd: "2026-12-30" }), policy("p3", { applyEnd: "2026-12-31" })],
    cases: [workCase("c1", "p1", 3, "guided", { followUpOn: "2026-12-29" }), workCase("c2", "p2", 5, "applied")],
    waiting: { c1: { ready: [2], materials: [] } },
    duties: duties([
      duty("call", { kind: "promise", group: "contact", dueOn: "2026-12-26" }),
      duty("job", { kind: "answer", group: "policy", dueOn: "2026-12-23", bucketKey: "p1" }),
    ]),
  });

  it("마감 · 통화 · 내부 기한을 싣고 손대지 않은 건은 넣지 않는다", () => {
    expect(brief(rowsOf(data))).toEqual([
      ["2026-12-23", "call", "c1", "다시 연락"],
      ["2026-12-26", "call", "c1", "통화 약속"],
      ["2026-12-28", "deadline", "c1", "신청 마감"],
      ["2026-12-29", "call", "c1", "다시 연락"],
      ["2026-12-30", "deadline", "c2", "신청 마감"],
    ]);
  });

  it("지난 줄은 지남, 신청한 건의 마감은 끝남이고 칸과 건수에서 빠진다", () => {
    const rows = rowsOf(data);
    expect(rows[0]).toMatchObject({ overdue: true, done: false });
    expect(rows[4]).toMatchObject({ overdue: false, done: true });
    expect(dayRows(rows, "2026-12-30")).toEqual([]);
    expect(kindCounts(rows)).toEqual({ all: 4, deadline: 1, call: 3, due: 0 });
  });

  it("종류와 담당으로 거른다", () => {
    expect(rowsOf(data, { calendarKind: "call" }).map((r) => r.kind)).toEqual(["call", "call", "call"]);
    expect(brief(rowsOf(data, { owner: "이담당" }))).toEqual([["2026-12-30", "deadline", "c2", "신청 마감"]]);
  });

  it("할 일이 선 날과 뒤로 민 원래 날에는 약속을 다시 싣지 않고, 지난 약속도 싣지 않는다", () => {
    const calls = (dueOn: string, movedFrom: string | null, nextContactOn: string) =>
      rowsOf(
        work({
          companies: [company("c1", "가나다식품", "김담당", { nextContactOn })],
          duties: duties([duty("call", { kind: "promise", group: "contact", dueOn, movedFrom })]),
        }),
      ).map((r) => r.day);
    expect(calls("2026-12-29", null, "2026-12-29")).toEqual(["2026-12-29"]);
    expect(calls("2026-12-30", "2026-12-29", "2026-12-29")).toEqual(["2026-12-30"]);
    expect(calls("2026-12-30", null, "2026-12-20")).toEqual(["2026-12-30"]);
  });

  it("한 날 같은 종류에서는 고객 할 일 · 서류와 신청 · 급한 안내 · 안내 · 결과 · 돌아보기 차례다", () => {
    const line = (id: string, kind: string, over = {}) => duty(id, { kind, group: "policy", bucketKey: id, ...over });
    const data = work({
      companies: [company("c1", "가나다식품", "김담당")],
      duties: duties([
        line("look", "look_back", { group: "fill" }),
        line("review", "review", { group: "money" }),
        line("guide", "guide"),
        line("urgent", "guide", { reason: "guide_closing" }),
        line("apply", "apply"),
        line("invoice", "invoice", { group: "money" }),
      ]),
    });
    expect(rowsOf(data).map((r) => r.dutyId)).toEqual(["invoice", "apply", "urgent", "guide", "review", "look"]);
  });

  it("일 이름은 승인한 이름이다", () => {
    const named = (kind: string, over = {}) =>
      rowsOf(work({ companies: [company("c1", "가나다식품", "김담당")], duties: duties([duty("d", { kind, group: "policy", bucketKey: "p1", ...over })]) })).map((r) => [r.kind, r.title])[0];
    expect(named("guide")).toEqual(["due", "안내 기한"]);
    expect(named("first_guide", { movedFrom: "2026-12-22" })).toEqual(["due", "다시 볼 날"]);
    expect(named("guide", { reason: "asked_later" })).toEqual(["due", "다시 볼 날"]);
    expect(named("answer", { movedFrom: "2026-12-22" })).toEqual(["call", "다시 연락"]);
    expect(named("apply")).toEqual(["due", "서류와 신청"]);
    expect(named("review")).toEqual(["due", "결과 확인"]);
    expect(named("look_back", { group: "fill" })).toEqual(["due", "돌아보기 남기기"]);
    expect(named("invoice", { group: "money" })).toEqual(["due", "성공보수 청구"]);
  });

  it("할 일을 읽지 못하면 null 이다", () => {
    const index = workIndex(work({ duties: null }));
    expect(calendarRows(index, state(), TODAY)).toBeNull();
    expect(calendarSideCounts(index, state(), TODAY)).toBeNull();
  });
});

describe("달력 한 칸", () => {
  const names = ["가", "나", "다", "라"];
  const data = work({
    companies: names.map((n, i) => company(`k${i}`, `${n}상사`, "김담당")),
    policies: [policy("p1", { applyEnd: TODAY })],
    cases: [workCase("k3", "p1", 3, "guided")],
    duties: duties([
      duty("d0", { customerKey: "k0", companyName: "가상사" }),
      duty("d0b", { customerKey: "k0", companyName: "가상사", group: "fill", kind: "fill" }),
      duty("d1", { customerKey: "k1", companyName: "나상사" }),
      duty("c2", { customerKey: "k2", companyName: "다상사", group: "contact", kind: "promise" }),
      duty("x1", { customerKey: "", companyName: "", group: "fill", kind: "call_note" }),
      duty("x2", { customerKey: "", companyName: "", group: "fill", kind: "call_note" }),
    ]),
  });

  it("마감 → 통화 → 내부 기한 차례로 고객마다 한 줄, 세 줄까지이고 남은 수를 낸다", () => {
    const { lines, rest } = cellLines(rowsOf(data), TODAY);
    expect(lines.map((l) => [l.first.customerKey, l.first.kind, l.more])).toEqual([
      ["k3", "deadline", 0],
      ["k2", "call", 0],
      ["k0", "due", 1],
    ]);
    // 나상사와 고객을 모르는 통화 둘 — 모르는 통화끼리는 묶지 않는다.
    expect(rest).toBe(3);
  });
});

describe("「오늘 할 일」과 같은 일", () => {
  const lines = [
    duty("a", { group: "contact", kind: "promise" }),
    duty("b", { group: "contact", kind: "check_in" }),
    duty("c", { group: "policy", kind: "apply", bucketKey: "p1" }),
    duty("d", { ownerName: "이담당", customerKey: "c2", companyName: "라마바테크" }),
    duty("e", { dueOn: "2026-12-28" }),
  ];
  const same = (current: typeof lines) => {
    const index = workIndex(
      work({
        companies: [company("c1", "가나다식품", "김담당", { nextContactOn: TODAY }), company("c2", "라마바테크", "이담당")],
        policies: [policy("p1", { applyEnd: "2026-12-30" })],
        cases: [workCase("c1", "p1", 4, "go", { followUpOn: TODAY })],
        duties: duties(current),
      }),
    );
    for (const owner of ["", "김담당", "이담당"]) {
      const todays = todayGroups(index, state({ owner }), TODAY)!.today.flatMap((g) => g.lines.map((l) => l.id));
      const calendar = dayRows(calendarRows(index, state({ owner }), TODAY)!, TODAY).flatMap((r) => (r.dutyId ? [r.dutyId] : []));
      expect(calendar.sort()).toEqual(todays.sort());
    }
  };

  it("같은 담당 · 같은 날이면 할 일 열쇠가 같다", () => same(lines));

  it("미룬 뒤에도 같다", () => {
    same(lines.map((l) => (l.id === "a" || l.id === "c" ? { ...l, dueOn: "2026-12-28", movedFrom: TODAY } : l)));
  });
});

describe("달과 주", () => {
  it("일요일부터 토요일까지이고 앞뒤 달의 날로 채운다", () => {
    const cells = monthCells("2026-12");
    expect(cells).toHaveLength(35);
    expect(cells[0]).toEqual({ day: "2026-11-29", inMonth: false });
    expect(cells[2]).toEqual({ day: "2026-12-01", inMonth: true });
    expect(cells[34]).toEqual({ day: "2027-01-02", inMonth: false });
    expect(monthCells("2026-02")).toHaveLength(28);
  });

  it("주 띠는 그 날이 든 주의 일곱 날이다", () => {
    expect(weekStrip(TODAY)).toEqual(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
  });
});

describe("달력 옆 건수", () => {
  it("밀린 일 · 날짜 없는 건 · 상시 접수 정책을 센다", () => {
    const index = workIndex(
      work({
        policies: [policy("p1"), policy("p2"), policy("p3", { applyEnd: "2026-12-30" })],
        cases: [workCase("c1", "p1", 2, "found"), workCase("c1", "p2", 6, "declined"), workCase("c2", "p3", 3, "guided")],
        duties: duties([duty("late", { dueOn: "2026-12-20" })]),
      }),
    );
    expect(calendarSideCounts(index, state(), TODAY)).toEqual({ late: 1, undated: 1, alwaysOpen: 2 });
    expect(calendarSideCounts(index, state({ owner: "이담당" }), TODAY)).toEqual({ late: 0, undated: 0, alwaysOpen: 0 });
  });
});
