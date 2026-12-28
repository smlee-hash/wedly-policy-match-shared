import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import type { DutyDone, DutyLine } from "../../../serve/policy-work/duty";
import { todayGroups, workIndex } from "../work-rows";
import { duties, duty, state, TODAY, work } from "../work.fixture";
import { bucketOf, hotOf, KIND_BUCKETS, placeOf, seoulTime, TODAY_KINDS, todayPlan, viewPlan, type TodayPlan } from "./today-plan";

const YESTERDAY = "2026-12-23";
const NOW = "10:30";

function planOf(lines: DutyLine[], doneToday: DutyDone[] = [], now = NOW): TodayPlan {
  const groups = todayGroups(workIndex(work({ duties: duties(lines, { doneToday }) }), true), state(), TODAY);
  if (!groups) throw new Error("할 일을 읽지 못함");
  return todayPlan(groups, TODAY, now);
}
const names = (plan: TodayPlan): string[] => viewPlan(plan, null).queue.map((entry) => entry.lines[0].id);
const finished = (id: string, over: Partial<DutyDone> = {}): DutyDone => ({
  id,
  kind: "promise",
  customerKey: "c9",
  companyName: "끝낸 회사",
  ownerName: "김담당",
  bucketKey: null,
  againOn: null,
  at: "2026-12-24T01:00:00.000Z",
  undo: null,
  ...over,
});

describe("종류 묶기", () => {
  it("서버가 만드는 할 일 종류가 빠짐없이 묶인다 — 새 종류가 생기면 여기서 멈춘다", () => {
    const made = DUTY_KINDS.map((kind) => kind.kind).sort();
    expect(Object.keys(KIND_BUCKETS).sort()).toEqual(made);
    expect(made).toHaveLength(28);
  });

  it("지시서대로 묶는다", () => {
    const of = (bucket: string) =>
      Object.entries(KIND_BUCKETS)
        .filter(([, value]) => value === bucket)
        .map(([kind]) => kind)
        .sort();
    expect(of("call")).toEqual(["answer", "check_in", "first_contact", "first_guide", "guide", "interview", "next_chance", "promise", "set_date"]);
    expect(of("docs")).toEqual(["basics", "contract", "docs", "proof"]);
    expect(of("apply")).toEqual(["apply"]);
    expect(of("result")).toEqual(["review"]);
    expect(of("recv")).toEqual(["received"]);
    expect(of("fee")).toEqual(["invoice", "paid"]);
    expect(of("owner")).toEqual(["owner"]);
    expect(of("rec")).toEqual(["ai_feedback", "call_note", "coach_feedback", "deal", "fill", "link", "look_back", "merge_feedback", "plan"]);
  });

  it("승인 문서의 금액만 비었으면 정리할 기록이다", () => {
    expect(bucketOf({ kind: "proof", reason: "proof_amount" })).toBe("rec");
    expect(bucketOf({ kind: "proof", reason: "proof_redo" })).toBe("docs");
  });

  it("화면이 모르는 종류가 와도 숨기지 않고 전화할 곳에 둔다", () => {
    expect(bucketOf({ kind: "brand_new", reason: "" })).toBe("call");
    expect(bucketOf({ kind: "toString", reason: "" })).toBe("call");
  });
});

describe("우리가 정한 차례로 오늘 남긴 일", () => {
  const kept = duty("kept", { kind: "check_in", customerKey: "c1", group: "contact", dueOn: "2026-12-10", backlog: true });
  const late = (over: Partial<DutyLine> = {}) => duty("late", { kind: "promise", customerKey: "c2", dueOn: YESTERDAY, ...over });

  it("기한이 지났어도 늦은 일이 아니라 오늘 일로 센다", () => {
    const plan = planOf([kept, late()]);
    expect(plan.sections.map((section) => `${section.when}:${section.kind}`)).toEqual(["late:call", "today:call"]);
    expect(plan.kinds.call).toMatchObject({ late: 1, today: 1, left: 2 });
    expect([plan.late, plan.left]).toEqual([1, 2]);
    expect(viewPlan(plan, "late").queue.map((entry) => entry.lines[0].id)).toEqual(["late"]);
  });

  it("같은 고객에게 늦은 약속이 있으면 그 전화에 묶이고, 늦은 건수에는 약속만 든다", () => {
    const plan = planOf([kept, late({ customerKey: "c1" })]);
    expect(viewPlan(plan, null).queue.map((entry) => [entry.late, entry.lines.map((line) => line.id)])).toEqual([[true, ["late", "kept"]]]);
    expect(plan.late).toBe(1);
  });

  it("오늘 일 사이의 차례를 앞지르지 않는다", () => {
    expect(names(planOf([kept, duty("first", { customerKey: "c3", reason: "newly_assigned" })]))).toEqual(["first", "kept"]);
  });

  it("같은 묶음에서는 고객과 정한 오늘 일이 먼저고, 그다음 오래 밀린 차례다", () => {
    const newer = { ...kept, id: "newer", customerKey: "c4", companyName: "가나", dueOn: "2026-12-11" };
    const promised = duty("promised", { kind: "promise", customerKey: "c3", companyName: "하하", group: "contact" });
    expect(names(planOf([newer, kept, promised]))).toEqual(["promised", "kept", "newer"]);
  });
});

describe("할 차례", () => {
  it("늦은 일은 종류 차례로 맨 위, 그다음 오늘 일이다", () => {
    const plan = planOf([
      duty("t-fee", { kind: "invoice", customerKey: "c1" }),
      duty("t-call", { kind: "promise", customerKey: "c2" }),
      duty("t-docs", { kind: "docs", customerKey: "c3" }),
      duty("t-apply", { kind: "apply", customerKey: "c4", applyEnd: "2026-12-30" }),
      duty("l-fee", { kind: "paid", customerKey: "c5", dueOn: YESTERDAY }),
      duty("l-call", { kind: "promise", customerKey: "c6", dueOn: YESTERDAY }),
      duty("l-docs", { kind: "docs", customerKey: "c7", dueOn: YESTERDAY }),
    ]);
    expect(names(plan)).toEqual(["l-docs", "l-call", "l-fee", "t-apply", "t-call", "t-docs", "t-fee"]);
    expect(plan.sections.map((section) => `${section.when}:${section.kind}`)).toEqual([
      "late:docs",
      "late:call",
      "late:fee",
      "today:apply",
      "today:call",
      "today:docs",
      "today:fee",
    ]);
  });

  it("늦은 묶음 안에서는 오래 늦은 일이 먼저다", () => {
    const plan = planOf([
      duty("a", { kind: "promise", customerKey: "c1", dueOn: YESTERDAY }),
      duty("b", { kind: "promise", customerKey: "c2", dueOn: "2026-12-10" }),
    ]);
    expect(names(plan)).toEqual(["b", "a"]);
  });

  it("늦은 묶음에 다른 종류가 섞여도 오래 늦은 일이 먼저고, 정리할 기록의 차례는 바꾸지 않는다", () => {
    const lines = [
      duty("near", { kind: "promise", customerKey: "c1", dueOn: YESTERDAY }),
      duty("old", { kind: "guide", reason: "turn", customerKey: "c2", dueOn: "2026-12-10" }),
      duty("mid", { kind: "answer", customerKey: "c3", dueOn: "2026-12-18" }),
      duty("rec", { kind: "fill", customerKey: "c4", dueOn: YESTERDAY }),
      duty("recOld", { kind: "call_note", customerKey: "c5", dueOn: "2026-12-10" }),
    ];
    const groups = todayGroups(workIndex(work({ duties: duties(lines) }), true), state(), TODAY)!;
    const plan = todayPlan(groups, TODAY, NOW);
    expect(names(plan)).toEqual(["old", "mid", "near"]);
    const given = groups.late.filter((line) => bucketOf(line) === "rec").map(({ id }) => id);
    expect(plan.records.map(({ id }) => id)).toEqual(given);
  });

  it("약속한 시각이 되면 늦은 일보다 위로 올라온다", () => {
    const lines = [
      duty("late", { kind: "docs", customerKey: "c1", dueOn: YESTERDAY }),
      duty("at", { kind: "promise", customerKey: "c2", facts: { dueTime: "10:30" } }),
    ];
    expect(names(planOf(lines, [], "10:29"))).toEqual(["late", "at"]);
    const plan = planOf(lines, [], "10:30");
    expect(names(plan)).toEqual(["at", "late"]);
    expect(plan.now.map((entry) => [entry.lines[0].id, entry.when])).toEqual([["at", "now"]]);
  });

  it("오늘 마감하는 신청이 시각이 된 전화보다도 먼저다", () => {
    const plan = planOf([
      duty("at", { kind: "promise", customerKey: "c2", facts: { dueTime: "09:00" } }),
      duty("closing", { kind: "apply", customerKey: "c1", applyEnd: TODAY, dueOn: YESTERDAY }),
    ]);
    expect(names(plan)).toEqual(["closing", "at"]);
    // 띠는 고객과 약속한 시각을 먼저 알린다. 마감은 온종일 그대로라 약속을 가리면 안 된다.
    expect(hotOf(plan.now, TODAY)?.lines[0].id).toBe("at");
    expect(hotOf(plan.now.slice(0, 1), TODAY)?.lines[0].id).toBe("closing");
    expect(hotOf([], TODAY)).toBeUndefined();
  });

  it("시각 글이 비었거나 모양이 다르면 시각이 된 일로 보지 않는다", () => {
    // 서버가 줄에 실어 준 시각이 옛 자리의 시각보다 먼저다.
    const timed = { ...duty("t", { kind: "promise", facts: { dueTime: "09:00" } }), time: "23:30" };
    expect(planOf([timed]).now).toEqual([]);
    for (const dueTime of ["", null, "오전", "9:00", "99:99"]) {
      expect(planOf([duty("a", { kind: "promise", facts: { dueTime } })]).now).toEqual([]);
    }
  });

  it("시각까지 정해진 안내는 그 시각이 지나면 위로 온다", () => {
    const line = duty("a", { kind: "first_guide", dueAt: "2026-12-24T01:30:00.000Z" }); // 서울 10:30
    expect(planOf([line], [], "10:29").now).toEqual([]);
    expect(planOf([line], [], "10:30").now).toHaveLength(1);
  });

  it("같은 고객에게 걸 전화는 한 줄로 묶고 곳과 건을 따로 센다", () => {
    const plan = planOf([
      duty("a", { kind: "promise", customerKey: "c1" }),
      duty("b", { kind: "answer", customerKey: "c1", bucketKey: "p1" }),
      duty("c", { kind: "promise", customerKey: "c2", companyName: "다른 회사" }),
      duty("d", { kind: "docs", customerKey: "c1" }),
    ]);
    const call = plan.sections.find((section) => section.kind === "call");
    expect(call?.entries.map((entry) => entry.lines.map((line) => line.id).sort())).toContainEqual(["a", "b"]);
    expect(plan.kinds.call).toMatchObject({ today: 2, late: 0, left: 3 });
    expect(plan.left).toBe(4);
  });

  it("같은 고객의 늦은 전화 · 시각이 된 약속 · 오늘 전화는 한 줄이다 — 첫 일을 저장해도 나머지가 같은 줄에 남는다", () => {
    const late = duty("late", { kind: "check_in", dueOn: YESTERDAY });
    const now = duty("now", { kind: "promise", facts: { dueTime: "10:00" } });
    const today = duty("today", { kind: "guide", bucketKey: "b1" });
    const plan = planOf([today, late, now]);
    const calls = viewPlan(plan, "call").queue;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ when: "now", late: true });
    expect(calls[0].lines.map((line) => line.id)).toEqual(["now", "late", "today"]);
    expect(plan.kinds.call).toEqual({ late: 1, today: 0, left: 3, finished: 0 });
    expect([plan.left, plan.late]).toEqual([3, 1]);
    // 위쪽 늦은 건수가 있으면 「늦은 일만」 목록에도 그 고객이 있다.
    expect(viewPlan(plan, "late").queue.map((entry) => entry.lines[0].id)).toEqual(["now"]);

    const [rest] = viewPlan(planOf([today, late]), null).queue;
    expect(rest).toMatchObject({ when: "late", late: true });
    expect(rest.lines.map((line) => line.id)).toEqual(["late", "today"]);
  });

  it("서류 · 신청 · 입금은 같은 고객이어도 한 줄에 할 일 하나다", () => {
    const plan = planOf([
      duty("docs-late", { kind: "docs", dueOn: YESTERDAY }),
      duty("docs-today", { kind: "docs", bucketKey: "b2" }),
      duty("recv", { kind: "received" }),
      duty("apply", { kind: "apply" }),
    ]);
    expect(viewPlan(plan, null).queue.map((entry) => entry.lines.length)).toEqual([1, 1, 1, 1]);
  });

  it("주인을 모르는 줄끼리는 묶지 않는다", () => {
    const plan = planOf([duty("a", { kind: "promise", customerKey: "" }), duty("b", { kind: "promise", customerKey: "" })]);
    expect(viewPlan(plan, null).queue).toHaveLength(2);
  });
});

describe("따로 두는 줄", () => {
  const plan = planOf(
    [
      duty("call", { kind: "promise", customerKey: "c1" }),
      duty("rec", { kind: "call_note", customerKey: "c2", dueOn: YESTERDAY }),
      duty("own1", { kind: "owner", customerKey: "c3", ownerRole: "admin" }),
      duty("own2", { kind: "owner", customerKey: "c4", ownerRole: "admin", dueOn: YESTERDAY }),
      duty("soon", { kind: "docs", customerKey: "c5", dueOn: "2026-12-28" }),
    ],
    [finished("x"), finished("y", { kind: "docs" }), finished("z", { kind: "fill" })],
  );

  it("정리할 기록과 담당 없는 고객은 할 차례에 섞지 않는다", () => {
    expect(names(plan)).toEqual(["call"]);
    expect(plan.records.map((line) => line.id)).toEqual(["rec"]);
    expect(plan.ownerless.map((line) => line.id)).toEqual(["own2", "own1"]);
    expect(plan.soon.map((line) => line.id)).toEqual(["soon"]);
  });

  it("어느 줄도 잃지 않는다", () => {
    const shown = [...viewPlan(plan, null).queue.flatMap((entry) => entry.lines), ...plan.records, ...plan.ownerless, ...plan.soon];
    expect(shown).toHaveLength(5);
  });

  it("정리한 기록은 「오늘 끝낸 일」에 들지 않는다", () => {
    expect(plan.done.map(({ id }) => id).sort()).toEqual(["x", "y"]);
  });

  it("오늘 센 건수에는 정리할 기록이 들지 않는다", () => {
    expect(plan).toMatchObject({ left: 1, late: 0, finished: 2, total: 3 });
    expect(plan.kinds.docs).toMatchObject({ left: 0, finished: 1 });
  });
});

describe("거르기", () => {
  const plan = planOf([
    duty("t-call", { kind: "promise", customerKey: "c1" }),
    duty("l-docs", { kind: "docs", customerKey: "c2", dueOn: YESTERDAY }),
    duty("t-docs", { kind: "docs", customerKey: "c3" }),
  ]);

  it("종류를 고르면 그 종류만, 늦은 일을 고르면 늦은 일만 보인다", () => {
    expect(viewPlan(plan, "docs").queue.map((entry) => entry.lines[0].id)).toEqual(["l-docs", "t-docs"]);
    expect(viewPlan(plan, "late").queue.map((entry) => entry.lines[0].id)).toEqual(["l-docs"]);
    expect(viewPlan(plan, "docs").sections).toHaveLength(2);
  });

  it("늦은 일 건수와 늦은 일만 본 목록이 어긋나지 않는다", () => {
    const closing = planOf([duty("a", { kind: "apply", applyEnd: TODAY, dueOn: YESTERDAY }), duty("b", { kind: "docs", customerKey: "c2", dueOn: YESTERDAY })]);
    expect(closing.late).toBe(2);
    expect(viewPlan(closing, "late").queue).toHaveLength(2);
  });

  it("고른 할 일의 자리를 알려 준다", () => {
    const { queue } = viewPlan(plan, null);
    expect(placeOf(queue, "t-docs")).toBe(2);
    expect(placeOf(queue, "없음")).toBe(-1);
  });

  it("칸은 여섯이고 차례가 정해져 있다", () => {
    expect(TODAY_KINDS).toEqual(["call", "docs", "apply", "result", "recv", "fee"]);
  });
});

it("서울 시각은 두 자리로 적는다", () => {
  expect(seoulTime(new Date("2026-12-24T00:05:00.000Z"))).toBe("09:05");
  expect(seoulTime(new Date("2026-12-23T15:00:00.000Z"))).toBe("00:00");
});
