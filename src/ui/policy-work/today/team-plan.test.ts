import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import type { DutyDone, DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import type { WorkCase, WorkCompany } from "../../../serve/policy-work/types";
import type { WorkSignals } from "../work-signals";
import { workIndex } from "../work-rows";
import { company, duties, duty, state, TODAY, work, workCase } from "../work.fixture";
import type { TodayLine } from "./today-line";
import { bucketOf } from "./today-plan";
import { looseIndex, teamPlan, type TeamPlan, type TeamStep } from "./team-plan";
import { STOP_KINDS, stopDays, stopWhy } from "./team-text";

const NOW = "10:00";
const line = (id: string, customerKey: string, over: Partial<TodayLine> = {}): DutyLine => duty(id, { customerKey, companyName: customerKey, ...over } as Partial<DutyLine>);
const done = (id: string, over: Partial<DutyDone> = {}): DutyDone =>
  ({ id, kind: "docs", customerKey: "c1", companyName: "c1", ownerName: "김담당", bucketKey: null, againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: null, ...over }) as DutyDone;

interface Given {
  companies?: WorkCompany[];
  cases?: WorkCase[];
  lines?: DutyLine[];
  result?: Partial<DutyResult> | null;
  signals?: WorkSignals | null;
  stakes?: Parameters<typeof teamPlan>[0]["stakes"];
  fees?: Parameters<typeof teamPlan>[0]["fees"];
}
const four = [company("c1", "c1", "김담당"), company("c2", "c2", "김담당"), company("c3", "c3", "이담당"), company("c4", "c4", "")];
function plan({ companies = four, cases = [], lines = [], result = {}, signals = null, stakes = null, fees = null }: Given = {}): TeamPlan {
  const index = workIndex(work({ companies, cases, duties: result === null ? null : duties(lines, result) }), true);
  return teamPlan({ index, state: state(), today: TODAY, now: NOW, signals, stakes, fees });
}
const step = (team: TeamPlan, name: string): TeamStep => team.steps.find((one) => one.name === name)!;
const placed = (team: TeamPlan): Record<string, number> => Object.fromEntries(team.steps.filter((one) => one.count > 0).map((one) => [one.name, one.count]));

describe("고객이 지금 있는 단계", () => {
  it("고객 한 곳은 가장 급한 일이 있는 단계 한 곳에만 들어간다", () => {
    const team = plan({
      lines: [
        line("a", "c1", { kind: "check_in", dueOn: "2026-12-28" }),
        line("b", "c1", { kind: "docs", dueOn: "2026-12-20" }),
        line("c", "c2", { kind: "paid" }),
        line("d", "c3", { kind: "apply", dueOn: "2026-12-23", bucketKey: "p1" }),
      ],
    });
    expect(placed(team)).toEqual({ 연락: 1, 서류: 1, 신청: 1, 성공보수: 1 });
    expect(team.steps.reduce((sum, one) => sum + one.count, 0)).toBe(4);
  });

  it("오늘 마감하는 신청은 더 오래 밀린 전화보다 먼저다", () => {
    const team = plan({
      lines: [line("a", "c1", { kind: "check_in", dueOn: "2026-12-01" }), line("b", "c1", { kind: "apply", bucketKey: "p1", applyEnd: TODAY })],
    });
    expect(step(team, "신청").count).toBe(1);
    expect(team.stops.map((stop) => stop.line.id)).toEqual(["b"]);
    expect(team.stops[0]).toMatchObject({ closing: true, days: 0, more: 1 });
  });

  it("계약 기록이 없는 고객은 첫 전화를 마친 뒤에만 「계약」에 들어간다", () => {
    const deal = (id: string, key: string) => line(id, key, { kind: "deal", group: "fill" });
    const team = plan({ lines: [deal("a", "c1"), line("b", "c1", { kind: "check_in" }), deal("c", "c2"), line("d", "c2"), deal("e", "c3"), line("f", "c3", { kind: "docs" })] });
    expect(placed(team)).toEqual({ 연락: 2, 계약: 1, 서류: 1 });
  });

  it("할 일이 없는 고객은 안 끝난 정책 가운데 가장 앞선 단계에 둔다", () => {
    const cases = [
      workCase("c1", "p1", 2, "found"),
      workCase("c1", "p2", 5, "applied"),
      workCase("c2", "p1", 6, "lost", { finished: true }),
      workCase("c3", "p1", 6, "won"),
      workCase("c4", "p1", 4, "go"),
    ];
    expect(placed(plan({ cases }))).toEqual({ 연락: 1, 신청: 1, 결과: 1, 입금: 1 });
  });

  it("끝난 고객은 빼고, 할 일을 못 읽었으면 단계도 세지 않는다", () => {
    const signals = { byCustomer: { c1: { done: true } } } as unknown as WorkSignals;
    expect(plan({ signals }).steps[0].count).toBe(3);
    // 끝난 고객이라도 늦은 일이 남아 있으면 표에서 볼 수 있다.
    expect(plan({ signals, lines: [line("a", "c1", { kind: "docs", dueOn: "2026-12-16" })] }).stops.map((stop) => stop.line.id)).toEqual(["a"]);
    // 신호를 넘기지 않는 앱도 서버가 알린 끝난 고객을 빼서 두 앱의 수가 같다.
    expect(plan({ result: { finished: ["c1"] } })).toEqual(plan({ signals }));
    const told = plan({ result: { finished: ["c1"] }, lines: [line("a", "c1", { kind: "docs", dueOn: "2026-12-16" })] });
    expect(told.stops.map((stop) => stop.line.id)).toEqual(["a"]);
    expect(told.owners.find(({ name }) => name === "김담당")).toMatchObject({ customers: 1, total: 1 });
    const alias = [company("b:1", "c1", "김담당", { aliases: ["p:1"] }), company("c2", "c2", "김담당")];
    expect(plan({ companies: alias, result: { finished: ["p:1"] } }).steps[0].count).toBe(1);
    // 옛 서버 답에는 이 목록이 없다.
    expect(plan({ result: { finished: undefined } }).steps[0].count).toBe(4);
    const blind = plan({ result: null });
    expect([blind.steps, blind.stops, blind.missed, blind.today, blind.owners.map((one) => one.late)]).toEqual([[], [], null, null, [null, null]]);
  });
});

describe("단계의 상태 한 줄", () => {
  const status = (name: string, lines: DutyLine[]) => {
    const { status: text, stop } = step(plan({ lines }), name);
    return [text, stop];
  };
  it("고객이 없는 단계는 잘 가고 있다고 하지 않고, 늦은 일이 있는 단계는 따로 표시한다", () => {
    const team = plan({ lines: [line("a", "c1", { kind: "docs", dueOn: "2026-12-20" }), line("b", "c2", { kind: "invoice" })] });
    const shown = (name: string) => {
      const { count, status: text, stop, late } = step(team, name);
      return [count, text, stop, late];
    };
    expect(shown("결과")).toEqual([0, "지금은 없어요", false, false]);
    expect(shown("서류")).toEqual([1, "1곳이 늦었어요", false, true]);
    expect(shown("성공보수")).toEqual([1, "잘 가고 있어요", false, false]);
  });
  it("7일까지는 늦은 일, 그보다 오래면 멈춘 단계다", () => {
    expect(status("서류", [line("a", "c1", { kind: "docs" })])).toEqual(["잘 가고 있어요", false]);
    expect(status("서류", [line("a", "c1", { kind: "docs", dueOn: "2026-12-17" })])).toEqual(["1곳이 늦었어요", false]);
    expect(status("서류", [line("a", "c1", { kind: "docs", dueOn: "2026-12-16" })])).toEqual(["1곳이 7일 넘게 멈춤", true]);
  });
  it("우리가 정한 차례로 오늘 남긴 일은 표에 남기되 늦었다거나 멈췄다고 하지 않는다", () => {
    const kept = line("a", "c1", { kind: "first_contact", reason: "never_linked", dueOn: "2026-10-01", backlog: true });
    expect(status("연락", [kept])).toEqual(["1곳이 오늘 할 차례", false]);
    const team = plan({ lines: [kept, line("b", "c2", { kind: "promise", dueOn: "2026-12-23" })] });
    expect(step(team, "연락")).toMatchObject({ status: "1곳이 늦었어요", stop: false, late: true });
    expect(team.stops.map((stop) => [stop.line.id, stop.days])).toEqual([["b", 1], ["a", 0]]);
    expect([team.today?.late, team.owners.find((one) => one.name === "김담당")?.late]).toEqual([1, 1]);
  });
  it("성공보수는 청구한 날부터 세고 14일이 넘으면 안 들어온 것이다", () => {
    const paid = (claimedOn: string) => [line("a", "c1", { kind: "paid", dueOn: "2026-12-28", facts: { claimedOn } })];
    expect(status("성공보수", paid("2026-12-10"))).toEqual(["잘 가고 있어요", false]);
    expect(status("성공보수", paid("2026-12-09"))).toEqual(["1곳이 14일 넘게 안 들어옴", true]);
    expect(plan({ lines: paid("2026-12-09") }).stops[0].days).toBe(15);
    expect(status("성공보수", [line("a", "c1", { kind: "invoice", dueOn: "2026-12-01" })])).toEqual(["1곳이 14일 넘게 멈춤", true]);
    expect(status("입금", [line("a", "c1", { kind: "received", dueOn: "2026-12-12" })])).toEqual(["1곳이 늦었어요", false]);
  });
  it("오늘 마감과 오늘 볼 결과는 멈춤이 아니다", () => {
    expect(status("신청", [line("a", "c1", { kind: "apply", bucketKey: "p1", applyEnd: TODAY })])).toEqual(["1곳이 오늘 마감", false]);
    expect(status("결과", [line("a", "c1", { kind: "review", bucketKey: "p1" }), line("b", "c2", { kind: "review", bucketKey: "p1" })])).toEqual(["오늘 2곳 결과 확인", false]);
  });
  it("팀장에게 물어봐 둔 일은 기한이 남아도 멈춘 단계다", () => {
    const lines = [line("a", "c1", { kind: "docs", dueOn: "2026-12-29", blocked: { reason: "no_docs" } } as Partial<TodayLine>)];
    expect(status("서류", lines)).toEqual(["1곳이 답을 기다려요", true]);
    expect(plan({ lines }).stops[0]).toMatchObject({ days: 0, blocked: true, closing: false });
  });
});

describe("걸린 성공보수", () => {
  it("금액을 아는 고객만 더하고 몇 곳인지 함께 준다", () => {
    const stakes = { c1: { sum: 3_000_000, known: 1, total: 2 }, c2: { sum: 1_000_000, known: 1, total: 1 }, c3: { sum: 0, known: 0, total: 1 } };
    const team = plan({ lines: [line("a", "c1", { kind: "docs" }), line("b", "c2", { kind: "docs" }), line("c", "c3", { kind: "docs", dueOn: "2026-12-01" })], stakes });
    expect(step(team, "서류").stake).toEqual({ sum: 4_000_000, known: 2 });
    expect(step(team, "연락").stake).toBeNull();
    expect(team.stops[0].stake).toBeNull();
  });
  it("금액을 받지 못했으면 0원이라고 하지 않는다", () => {
    expect(step(plan({ lines: [line("a", "c1", { kind: "docs" })] }), "서류").stake).toBeNull();
  });
});

describe("지금 손대야 할 곳", () => {
  it("늦었거나 막혔거나 오늘 마감인 고객을 오래 멈춘 순서로 한 줄씩 보인다", () => {
    const team = plan({
      lines: [
        line("a", "c1", { kind: "docs", dueOn: "2026-12-19" }),
        line("b", "c1", { kind: "check_in", dueOn: "2026-12-22" }),
        line("c", "c2", { kind: "apply", bucketKey: "p1", applyEnd: TODAY }),
        line("d", "c3", { kind: "paid", dueOn: "2026-12-22", facts: { claimedOn: "2026-12-06" } }),
        line("e", "c4"),
      ],
    });
    expect(team.stops.map((stop) => [stop.line.id, stop.step, stop.days, stop.more])).toEqual([
      ["d", 7, 18, 0],
      ["a", 3, 5, 1],
      ["c", 4, 0, 0],
    ]);
  });
  it("정리할 기록과 담당 정하기는 멈춘 곳이 아니다", () => {
    const lines = [line("a", "c1", { kind: "fill", dueOn: "2026-12-01" }), line("b", "c4", { kind: "owner", reason: "no_owner", ownerName: null, dueOn: "2026-12-01" } as Partial<DutyLine>)];
    const team = plan({ lines });
    expect(team.stops).toEqual([]);
    expect(team.ownerless.map((one) => one.id)).toEqual(["b"]);
  });
});

describe("담당 이름이 없는 일", () => {
  const none = { ownerName: null, ownerRole: "admin" } as const;
  /** 고객사를 모르는 약속. 통화만 있고 고객사와 이어지지 않았다. */
  const vow = (id: string, dueOn: string) => line(id, "", { ...none, kind: "promise", reason: "promised_work", dueOn });
  const lines = [line("a", "c1", { kind: "docs", dueOn: "2026-12-20" }), vow("x", "2026-12-15"), vow("y", "2026-12-22"), vow("w", "2026-12-29"), line("n", "c4", { ...none, kind: "owner", reason: "no_owner" })];

  it("고객사를 모르는 늦은 약속도 줄마다 보이고, 단계의 고객 수에는 넣지 않는다", () => {
    const team = plan({ lines });
    expect(team.stops.map((stop) => [stop.line.id, stop.more, stop.stake])).toEqual([["x", 0, null], ["a", 0, null], ["y", 0, null]]);
    expect(team.steps.reduce((sum, step) => sum + step.count, 0)).toBe(4);
  });

  it("고객사를 모르는 지난 약속은 한 곳으로 뭉치지 않고 따로 센다", () => {
    expect(plan({ lines }).missed).toBe(2);
  });

  it("컨설턴트 줄 맨 끝에 한 줄로 두고, 담당 정하기는 여기서 빼서 센다", () => {
    const { owners } = plan({ lines });
    expect(owners.at(-1)).toEqual({ name: "", finished: 0, total: 2, late: 2, missed: 2, customers: 0, paid: null });
    expect(owners.map((one) => one.name)).toEqual(["김담당", "이담당", ""]);
  });

  it("받은 성공보수는 사람에게만 0원이라고 적는다", () => {
    const { owners } = plan({ lines, fees: { rows: [] } });
    expect(owners.map((one) => [one.name, one.paid])).toEqual([["김담당", 0], ["이담당", 0], ["", null]]);
  });

  it("오늘까지 할 일이 없으면 그 줄을 만들지 않는다", () => {
    expect(plan({ lines: [vow("w", "2026-12-29"), line("n", "c4", { ...none, kind: "owner", reason: "no_owner" })] }).owners.map((one) => one.name)).not.toContain("");
  });

  it("담당 없는 일만 남긴 목록에는 다른 사람의 일과 끝낸 일이 없다", () => {
    const only = looseIndex(workIndex(work({ companies: four, duties: duties(lines, { doneToday: [done("z"), done("v", { ownerName: null })] }) }), true));
    expect(only.data.duties?.duties.map((one) => one.id).sort()).toEqual(["w", "x", "y"]);
    expect(only.data.duties?.doneToday.map((one) => one.id)).toEqual(["v"]);
  });
});

describe("숫자 카드와 컨설턴트별 오늘", () => {
  it("팀의 끝낸 일 · 늦은 일은 컨설턴트 화면과 같은 셈이고, 놓친 고객은 두 까닭을 합쳐 한 번만 센다", () => {
    const team = plan({
      lines: [line("a", "c1", { kind: "promise", reason: "promised_contact", dueOn: "2026-12-22" }), line("b", "c2"), line("f", "c2", { kind: "fill", dueOn: "2026-12-01" }), line("c", "c3", { ownerName: "이담당" })],
      result: { doneToday: [done("z")], noDuty: ["c4", "", "c1"] },
    });
    expect(team.today).toEqual({ finished: 1, total: 4, late: 1 });
    expect(team.missed).toBe(2);
  });

  it("늦은 일이 많은 사람부터, 담당 고객이 없어도 받은 돈이 있으면 보인다", () => {
    const team = plan({
      companies: [...four, company("c5", "c5", "이담당")],
      lines: [
        line("a", "c3", { ownerName: "이담당", kind: "docs", dueOn: "2026-12-20" }),
        line("b", "c5", { ownerName: "이담당", kind: "promise", reason: "promised_contact", dueOn: "2026-12-21" }),
        line("c", "c1"),
      ],
      result: { doneToday: [done("z")], noDuty: ["c2"] },
      fees: { rows: [{ name: "이담당", amount: 2_000_000 }, { name: "박담당", amount: 1_000_000 }, { name: "최담당", amount: 0 }] },
    });
    expect(team.owners).toEqual([
      { name: "이담당", finished: 0, total: 2, late: 2, missed: 1, customers: 2, paid: 2_000_000 },
      { name: "김담당", finished: 1, total: 2, late: 0, missed: 1, customers: 2, paid: 0 },
      { name: "박담당", finished: 0, total: 0, late: 0, missed: 0, customers: 0, paid: 1_000_000 },
    ]);
  });

  it("받은 돈을 못 읽었으면 0원이 아니라 모름이다", () => {
    expect(plan().owners.map((one) => one.paid)).toEqual([null, null]);
  });
});

describe("며칠째인가", () => {
  const old = (facts: DutyLine["facts"], over: Partial<TodayLine> = {}) => line("a", "c1", { reason: "never_linked", facts, dueOn: "2026-10-01", ...over });
  const days = (one: DutyLine, count = 0) => stopDays({ line: one, days: count }, TODAY);
  it("연락한 기록이 없는 고객은 멈춘 날이 아니라 맡거나 시작한 날부터 센다", () => {
    expect(days(old({ assignedOn: "2026-12-14", startedOn: "2026-09-01" }))).toBe("맡은 지 10일");
    expect(days(old({ assignedOn: null, startedOn: "2026-09-01" }))).toBe("시작한 지 114일");
    expect(days(old({ startedOn: "2026-09-01", was: "never_linked" }, { reason: "not_answered" }), 3)).toBe("시작한 지 114일");
  });
  it("그 밖의 늦은 일은 멈춘 날을, 우리가 정한 차례는 아무 말도 하지 않는다", () => {
    expect(days(line("a", "c1", { kind: "docs", dueOn: "2026-12-21" }), 3)).toBe("3일째 멈춤");
    expect(days(line("a", "c1", { reason: "newly_assigned", facts: { assignedOn: "2026-12-20" }, dueOn: "2026-12-21" }), 3)).toBe("3일째 멈춤");
    expect(days(line("a", "c1", { kind: "check_in", dueOn: "2026-12-10", backlog: true }))).toBe("");
  });
});

describe("왜 멈췄나요", () => {
  it("새로 맡은 고객만 새 고객이라고 하고, 기록이 없는 고객은 기록이 없다고만 한다", () => {
    const say = (reason: string, facts: DutyLine["facts"] = {}) => stopWhy(line("a", "c1", { reason: reason as never, facts }), TODAY);
    expect(say("newly_assigned")).toBe("새 고객에게 아직 첫 전화를 안 했어요");
    expect(say("never_linked")).toBe("연락한 기록이 아직 한 번도 없어요");
    expect(say("not_answered", { was: "newly_assigned" })).toBe("첫 전화를 안 받아서 아직 이야기를 못 했어요");
    expect(say("not_answered", { was: "never_linked" })).toBe("전화를 안 받아서 통화한 기록이 아직 없어요");
    expect(say("not_answered")).toBe("전화를 안 받아서 통화한 기록이 아직 없어요");
  });
  it("고객에게 하는 일 종류마다 까닭 글이 있다", () => {
    const kinds = DUTY_KINDS.map(({ kind }) => kind).filter((kind) => !["rec", "owner"].includes(bucketOf({ kind, reason: "" })));
    expect([...STOP_KINDS].sort()).toEqual([...kinds].sort());
  });
  it("안 온 서류 이름과 횟수, 막힌 까닭을 말한다", () => {
    const docs = line("a", "c1", { kind: "docs", asks: [{ label: "4대보험 가입자 명부", doc: "4대보험 가입자 명부", got: false }] as unknown as DutyLine["asks"] });
    expect(stopWhy(docs, TODAY)).toBe("4대보험 가입자 명부가 아직 안 왔어요");
    expect(stopWhy({ ...docs, missedCount: 2 } as DutyLine, TODAY)).toBe("4대보험 가입자 명부가 아직 안 왔어요. 전화를 2번 안 받았어요");
    expect(stopWhy({ ...docs, blocked: { reason: "wrong_number", memo: " 010 아님 " } } as unknown as DutyLine, TODAY)).toBe("번호가 틀려서 맞는 번호를 물어봤어요");
    expect(stopWhy(line("b", "c1", { kind: "apply", applyEnd: TODAY }), TODAY)).toBe("오늘이 마감인데 아직 신청 전이에요");
    expect(stopWhy(line("c", "c1", { kind: "paid", reason: "settle_unpaid" }), TODAY)).toBe("성공보수가 들어왔는지 아직 확인하지 않았어요");
  });
});
