import { describe, expect, it } from "vitest";
import type { KpiPeerMetric } from "../../../serve/consulting-kpi/types";
import type { DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkCase } from "../../../serve/policy-work/types";
import { company, duties, duty, state, TODAY, work, workCase } from "../work.fixture";
import { workIndex } from "../work-rows";
import { teamBest, teamPeople, type TeamPerson } from "./team-people";
import { teamPlan, type TeamInput } from "./team-plan";

const NOW = "10:00";
const four = [company("c1", "c1", "김담당"), company("c2", "c2", "김담당"), company("c3", "c3", "이담당"), company("c4", "c4", "")];
const line = (id: string, customerKey: string, over: Partial<DutyLine> = {}): DutyLine => duty(id, { customerKey, companyName: customerKey, ownerName: "김담당", dueOn: TODAY, ...over });
const place = (customerKey: string, ownerName: string | null, at: DutyPlace["place"], why: DutyPlace["why"] = null): DutyPlace =>
  ({ customerKey, companyName: customerKey, ownerName, place: at, why, since: null, days: null, nextOn: null, dutyId: null });

interface Given {
  companies?: ReturnType<typeof company>[];
  cases?: WorkCase[];
  lines?: DutyLine[];
  result?: Partial<DutyResult> | null;
  fees?: TeamInput["fees"];
}
function people({ companies = four, cases = [], lines = [], result = {}, fees = null }: Given = {}) {
  const index = workIndex(work({ companies, cases, duties: result && duties(lines, result) }), true);
  const input: TeamInput = { index, state: state(), today: TODAY, now: NOW, signals: undefined, stakes: null, fees };
  return teamPeople(input, teamPlan(input));
}
const names = (list: readonly TeamPerson[]): string[] => list.map((one) => one.name);
const of = (team: ReturnType<typeof people>, name: string): TeamPerson => {
  const found = team.people.find((one) => one.name === name);
  if (!found) throw new Error(`${name} 줄이 없다`);
  return found;
};

describe("컨설턴트마다 관리되는 고객과 안 되는 고객", () => {
  const places = [
    place("c1", "김담당", "silent", "silent"),
    place("c2", "김담당", "today"),
    place("c5", "김담당", "silent", "never"),
    place("c6", "김담당", "dated"),
    place("c7", "김담당", "checking"),
    place("c3", "이담당", "silent", "no_record"),
    place("c8", "이담당", "silent", "unread"),
    place("c4", null, "silent", "silent"),
  ];

  it("관리되고 있음 · 관리 안 됨 · 기록 없음의 합이 맡은 고객 수다", () => {
    const team = people({ result: { places } });
    expect(of(team, "김담당")).toMatchObject({ customers: 5, care: { kept: 3, lost: 2, unknown: 0, silent: 1, never: 1 } });
    // 기록이 없거나 못 읽은 고객을 「관리 안 됨」이라고 단정하지 않는다.
    expect(of(team, "이담당")).toMatchObject({ customers: 2, care: { kept: 0, lost: 0, unknown: 2, silent: 0, never: 0 } });
    expect(team.all).toMatchObject({ customers: 8, care: { kept: 3, lost: 3, unknown: 2, silent: 2, never: 1 } });
  });

  it("관리 안 되는 고객이 많은 사람부터 보이고, 담당 없는 고객은 맨 끝에 온다", () => {
    expect(names(people({ result: { places } }).people)).toEqual(["김담당", "이담당", ""]);
    const more = [place("c1", "김담당", "silent", "silent"), place("c3", "이담당", "silent", "silent"), place("c8", "이담당", "silent", "never"), ...["a", "b", "c"].map((key) => place(key, null, "silent", "silent"))];
    expect(names(people({ result: { places: more } }).people)).toEqual(["이담당", "김담당", ""]);
  });

  it("고객이 지금 있는 단계마다 나누고, 칸마다 관리 안 되는 고객을 센다", () => {
    const cases = [workCase("c2", "p1", 4, "go"), workCase("c5", "p1", 4, "go")];
    const team = people({ result: { places }, cases });
    const { steps } = of(team, "김담당");
    expect(steps).toHaveLength(7);
    expect(steps.reduce((sum, step) => sum + step.count, 0)).toBe(5);
    expect(steps.reduce((sum, step) => sum + step.lost, 0)).toBe(2);
    expect(steps[0]).toEqual({ count: 3, lost: 1, unknown: 0 });
    expect(steps.filter((step) => step.count === 2)).toEqual([{ count: 2, lost: 1, unknown: 0 }]);
    // 기록을 모으지 못한 고객을 관리되고 있는 고객에 섞지 않는다.
    expect(of(team, "이담당").steps[0]).toEqual({ count: 2, lost: 0, unknown: 2 });
  });

  it("고객 열쇠가 바뀐 고객도 한 곳으로 센다", () => {
    const companies = [company("b:1", "c1", "김담당", { aliases: ["p:1"] })];
    const team = people({ companies, result: { places: [place("p:1", "김담당", "today")] }, lines: [line("a", "b:1", { kind: "docs", dueOn: "2026-12-20" })] });
    expect(of(team, "김담당")).toMatchObject({ customers: 1, overdue: 1 });
  });

  it("고객 묶음이 없는 옛 답이면 맡은 고객 수만 알고 관리 여부는 모른다", () => {
    const team = people();
    expect(team.people.map((one) => [one.name, one.customers, one.care])).toEqual([["김담당", 2, null], ["이담당", 1, null], ["", 1, null]]);
    expect(team.all).toMatchObject({ customers: 4, care: null });
    // 끝난 고객은 뺀다.
    expect(of(people({ result: { finished: ["c1"] } }), "김담당").customers).toBe(1);
  });
});

describe("기한 지난 일 · 오늘 할 일 · 받은 돈", () => {
  it("기한 지난 일은 줄이 아니라 고객 수로 센다", () => {
    const lines = [
      line("a", "c1", { kind: "docs", dueOn: "2026-12-20" }),
      line("b", "c1", { kind: "fill", dueOn: "2026-12-20" }),
      line("c", "c2"),
      line("d", "c3", { ownerName: "이담당", kind: "docs", dueOn: "2026-12-20" }),
      line("e", "c4", { ownerName: null, ownerRole: "admin", kind: "owner", reason: "no_owner", dueOn: "2026-12-01" }),
      line("f", "", { ownerName: null, ownerRole: "admin", kind: "promise", reason: "promised_work", dueOn: "2026-12-15" }),
    ];
    const team = people({ lines });
    expect(team.people.map((one) => [one.name, one.overdue])).toEqual([["김담당", 1], ["이담당", 1], ["", 0]]);
    expect(team.all.overdue).toBe(2);
  });

  it("오늘 할 일은 그 사람 화면과 같은 셈이다", () => {
    const team = people({ lines: [line("a", "c1"), line("b", "c2"), line("c", "c3", { ownerName: "이담당" })] });
    expect(of(team, "김담당")).toMatchObject({ finished: 0, total: 2 });
    expect(of(team, "이담당")).toMatchObject({ finished: 0, total: 1 });
    expect(team.all).toMatchObject({ finished: 0, total: 3 });
  });

  it("할 일을 읽지 못했으면 0건이 아니라 모름이다", () => {
    const team = people({ result: null });
    expect(team.people.map((one) => one.overdue)).toEqual([null, null, null]);
    expect(team.all.overdue).toBeNull();
  });

  it("그달 기록이 있으면 0원, 기록이 없으면 모름이다", () => {
    const fees = { rows: [{ name: "김담당", amount: 0 }, { name: "박담당", amount: 1_000_000 }, { name: "최담당", amount: 0 }] };
    const team = people({ fees });
    expect(team.people.map((one) => [one.name, one.paid])).toEqual([["김담당", 0], ["이담당", null], ["박담당", 1_000_000], ["", null]]);
    expect(people().people.map((one) => one.paid)).toEqual([null, null, null]);
  });

  it("고객이 없어도 오늘까지 할 일이 있으면 담당 없는 줄을 만들고, 나중 일뿐이면 만들지 않는다", () => {
    const vow = (dueOn: string) => line("w", "", { ownerName: null, ownerRole: "admin", kind: "promise", reason: "promised_work", dueOn });
    const companies = four.slice(0, 3);
    expect(names(people({ companies, lines: [vow("2026-12-22")] }).people)).toEqual(["김담당", "이담당", ""]);
    expect(names(people({ companies, lines: [vow("2026-12-29")] }).people)).toEqual(["김담당", "이담당"]);
  });
});

describe("가장 잘하는 사람과 가장 낮은 사람", () => {
  const person = (name: string, kept: number, lost: number, paid: number | null = null, unknown = 0): TeamPerson => ({
    name, customers: kept + lost + unknown, care: { kept, lost, unknown, silent: lost, never: 0 }, overdue: 0, steps: [], finished: 0, total: 0, paid,
  });
  const rate = (n: number, d: number, over: Partial<KpiPeerMetric> = {}): KpiPeerMetric => ({ rate: d ? (n / d) * 100 : null, n, d, late: 0, uncollected: false, ...over });

  it("관리는 관리되고 있는 비율로, 성과는 이번 달 받은 성공보수로 고른다", () => {
    const best = teamBest([person("가", 28, 26, 9_000_000), person("나", 24, 24, 1_000_000), person("다", 9, 1, 3_000_000)], null);
    expect(names(best.care?.first ?? [])).toEqual(["다"]);
    expect(names(best.care?.last ?? [])).toEqual(["나"]);
    expect(best.care?.rank.get("가")).toBe(2);
    expect(best.care?.of).toBe(3);
    expect(best.result?.by).toBe("paid");
    expect(names(best.result?.first ?? [])).toEqual(["가"]);
    expect(names(best.both)).toEqual(["나"]);
  });

  it("기록이 더 많이 빠진 사람과 고객이 다섯 곳이 안 되는 사람은 관리 순위에서 빼고 이름을 알린다", () => {
    const best = teamBest([person("가", 28, 26), person("나", 24, 24), person("외부", 0, 0, null, 70), person("새사람", 3, 1), person("", 0, 6)], null);
    expect([...(best.care?.rank.keys() ?? [])]).toEqual(["가", "나"]);
    expect(best.noRecord).toEqual(["외부"]);
    expect(best.few).toEqual(["새사람"]);
  });

  it("견줄 사람이 한 명뿐이면 1등을 정하지 않는다", () => {
    const best = teamBest([person("가", 28, 26, 100), person("외부", 0, 0, null, 70)], null);
    expect(best.care).toBeNull();
    expect(best.result).toBeNull();
    expect(best.both).toEqual([]);
  });

  it("비율이 모두 같으면 같다고 알리고, 가장 낮은 사람을 만들지 않는다", () => {
    const best = teamBest([person("가", 10, 10, 100), person("나", 5, 5, 100)], null);
    expect(best.care?.same).toBe(true);
    expect(best.result?.same).toBe(true);
    expect(best.both).toEqual([]);
  });

  it("동점이면 함께 보인다", () => {
    const best = teamBest([person("가", 9, 1), person("나", 18, 2), person("다", 5, 5)], null);
    expect(names(best.care?.first ?? [])).toEqual(["가", "나"]);
    expect(best.care?.rank.get("다")).toBe(3);
  });

  it("이번 달 받은 돈이 모두 0원이면 최근 90일 성공보수 비율로 고른다", () => {
    const team = [person("가", 9, 1, 0), person("나", 5, 5, 0), person("다", 5, 5)];
    const rates = new Map([["가", rate(1, 9)], ["나", rate(0, 11)], ["다", rate(0, 3)]]);
    const best = teamBest(team, rates);
    expect(best.result?.by).toBe("rate");
    expect(best.result?.of).toBe(2);
    expect(names(best.result?.first ?? [])).toEqual(["가"]);
    expect(teamBest(team, null).result).toBeNull();
  });

  it("한쪽이라도 1등이면 「모두 낮은 사람」이 아니다", () => {
    const best = teamBest([person("가", 9, 1, 100), person("나", 1, 9, 900)], null);
    expect(best.both).toEqual([]);
    expect(names(best.care?.last ?? [])).toEqual(["나"]);
    expect(names(best.result?.last ?? [])).toEqual(["가"]);
  });

  it("두 순위에 모두 있는 사람끼리 다시 견주고, 같으면 관리 안 되는 고객이 많은 사람이다", () => {
    // 외부 사람의 성과가 가장 낮아도 관리 순위가 없으니 「모두 낮은 사람」으로 부르지 않는다.
    const best = teamBest([person("가", 9, 1, 900), person("나", 5, 5, 500), person("외부", 0, 0, 100, 70)], null);
    expect(names(best.both)).toEqual(["나"]);
    const tie = teamBest([person("가", 9, 1, 900), person("나", 5, 5, 100), person("다", 10, 10, 100)], null);
    expect(names(tie.both)).toEqual(["다"]);
  });
});
