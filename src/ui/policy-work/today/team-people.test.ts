import { describe, expect, it } from "vitest";
import type { KpiPeerMetric } from "../../../serve/consulting-kpi/types";
import type { DutyDone, DutyLine, DutyResult } from "../../../serve/policy-work/duty";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkCase } from "../../../serve/policy-work/types";
import { company, duties, duty, TODAY, work, workCase } from "../work.fixture";
import { workIndex } from "../work-rows";
import { teamBest, teamPeople, type TeamPerson } from "./team-people";
import { teamPlan, type TeamInput } from "./team-plan";

const four = [company("c1", "c1", "김담당"), company("c2", "c2", "김담당"), company("c3", "c3", "이담당"), company("c4", "c4", "")];
const line = (id: string, customerKey: string, over: Partial<DutyLine> = {}): DutyLine => duty(id, { customerKey, companyName: customerKey, ownerName: "김담당", dueOn: TODAY, ...over });
const place = (customerKey: string, ownerName: string | null, at: DutyPlace["place"], why: DutyPlace["why"] = null, over: Partial<DutyPlace> = {}): DutyPlace =>
  ({ customerKey, companyName: customerKey, ownerName, place: at, why, since: null, days: null, nextOn: null, dutyId: null, ...over });

interface Given {
  companies?: ReturnType<typeof company>[];
  cases?: WorkCase[];
  lines?: DutyLine[];
  result?: Partial<DutyResult> | null;
  fees?: TeamInput["fees"];
}
function people({ companies = four, cases = [], lines = [], result = {}, fees = null }: Given = {}) {
  const index = workIndex(work({ companies, cases, duties: result && duties(lines, result) }), true);
  const input: TeamInput = { index, today: TODAY, signals: undefined, stakes: null, fees };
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

  it("관리되고 있음 · 관리 안 됨 · 알 수 없음의 합이 맡은 고객 수다", () => {
    const team = people({ result: { places } });
    expect(of(team, "김담당")).toMatchObject({ customers: 5, care: { kept: 3, lost: 2, unknown: 0, silent: 1, never: 1 } });
    // 기록이 없거나 못 읽은 고객을 「관리 안 됨」이라고 단정하지 않는다.
    expect(of(team, "이담당")).toMatchObject({ customers: 2, care: { kept: 0, lost: 0, unknown: 2, silent: 0, never: 0 } });
    expect(team.all).toMatchObject({ customers: 8, care: { kept: 3, lost: 3, unknown: 2, silent: 2, never: 1 } });
  });

  it("할 일이 있어도 연락 기록을 못 읽었거나 아직 연락한 적이 없으면 관리되고 있다고 세지 않는다", () => {
    const doubt = [
      place("c1", "김담당", "today", null, { unsure: "unread" }),
      place("c2", "김담당", "dated", null, { unsure: "none" }),
      place("c5", "김담당", "checking", null, { unsure: "no_record" }),
      place("c6", "김담당", "today"),
    ];
    const team = people({ result: { places: doubt } });
    expect(of(team, "김담당").care).toEqual({ kept: 1, lost: 0, unknown: 3, unread: 1, fresh: 1, silent: 0, never: 0 });
    expect(of(team, "김담당").steps[0]).toEqual({ count: 4, lost: 0, unknown: 3 });
    expect(team.all.care).toMatchObject({ kept: 1, unknown: 3, fresh: 1 });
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

  it("오늘 할 일은 그 사람 화면의 줄 수와 같다 — 다른 줄에 딸린 일과 앞날의 일은 세지 않는다", () => {
    const lines = [
      line("a", "c1", { section: "today" }),
      line("b", "c1", { under: "a" }),
      line("c", "c2", { dueOn: "2026-12-29" }),
      line("d", "c3", { ownerName: "이담당", section: "today" }),
      line("e", "c4", { ownerName: null, ownerRole: "admin", kind: "owner", reason: "no_owner", section: "today" }),
    ];
    const done: DutyDone = { id: "z", kind: "docs", customerKey: "c2", companyName: "c2", ownerName: "김담당", bucketKey: null, againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: null };
    const team = people({ lines, result: { doneToday: [done] } });
    expect(of(team, "김담당")).toMatchObject({ finished: 1, total: 2 });
    expect(of(team, "이담당")).toMatchObject({ finished: 0, total: 1 });
    // 「담당 정하기」는 아래 구역에서 따로 하므로 팀의 수에도 넣지 않는다.
    expect(team.all).toMatchObject({ finished: 1, total: 3 });
  });

  it("담당을 정한 일은 끝낸 수에 넣지 않되, 되돌리러 갈 수 있게 담당 없는 줄은 남긴다", () => {
    const given: DutyDone = { id: "o", kind: "owner", customerKey: "c4", companyName: "c4", ownerName: null, bucketKey: null, againOn: null, at: `${TODAY}T01:00:00.000Z`, undo: { by: "duty", version: 1 } };
    const at = (...doneToday: DutyDone[]) => people({ companies: four.slice(0, 3), lines: [line("a", "c1", { section: "today" })], result: { doneToday } });
    expect(of(at(given), "")).toMatchObject({ customers: 0, finished: 0, total: 0 });
    expect(at(given).all).toMatchObject({ finished: 0, total: 1 });
    expect(of(at(given, { ...given, id: "p", kind: "promise" }), "")).toMatchObject({ finished: 1, total: 1 });
    expect(names(at().people)).toEqual(["김담당", "이담당"]);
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
    const vow = (dueOn: string, over: Partial<DutyLine> = {}) => line("w", "", { ownerName: null, ownerRole: "admin", kind: "promise", reason: "promised_work", dueOn, ...over });
    const companies = four.slice(0, 3);
    expect(names(people({ companies, lines: [vow("2026-12-22", { section: "today" })] }).people)).toEqual(["김담당", "이담당", ""]);
    expect(names(people({ companies, lines: [vow("2026-12-29")] }).people)).toEqual(["김담당", "이담당"]);
  });
});

describe("가장 잘하는 사람과 가장 낮은 사람", () => {
  const person = (name: string, kept: number, lost: number, paid: number | null = null, unknown = 0, fresh = 0, unread = 0): TeamPerson => ({
    name, customers: kept + lost + unknown, care: { kept, lost, unknown, unread, fresh, silent: lost, never: 0 }, overdue: 0, steps: [], finished: 0, total: 0, paid,
  });
  const rate = (n: number, d: number, over: Partial<KpiPeerMetric> = {}): KpiPeerMetric => ({ rate: d ? (n / d) * 100 : null, n, d, late: 0, uncollected: false, ...over });
  /** 입금 기록을 읽었을 때. 합계를 적지 않으면 사람마다 받은 돈의 합이다. */
  const best = (team: TeamPerson[], rates: ReadonlyMap<string, KpiPeerMetric> | null = null, total?: number) => {
    const rows = team.flatMap(({ name, paid }) => (paid === null ? [] : [{ name, amount: paid }]));
    return teamBest(team, { fees: { rows, total: total ?? rows.reduce((sum, { amount }) => sum + amount, 0), undated: 0 }, rates });
  };
  const low = (made: ReturnType<typeof best>) => names(made.low?.who ?? []);

  it("관리는 관리되고 있는 비율로, 성과는 이번 달 받은 성공보수로 고른다", () => {
    const made = best([person("가", 28, 26, 9_000_000), person("나", 24, 24, 1_000_000), person("다", 9, 1, 3_000_000)]);
    expect(names(made.care?.first ?? [])).toEqual(["다"]);
    expect(names(made.care?.last ?? [])).toEqual(["나"]);
    expect(made.care?.rank.get("가")).toBe(2);
    expect(made.care?.of).toBe(3);
    expect(made.result?.by).toBe("paid");
    expect(names(made.result?.first ?? [])).toEqual(["가"]);
    expect(low(made)).toEqual(["나"]);
  });

  it("기록이 더 많이 빠진 사람과 고객이 다섯 곳이 안 되는 사람은 관리 순위에서 빼고 이름을 알린다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("외부", 0, 0, null, 70), person("새사람", 3, 1), person("", 0, 6)]);
    expect([...(made.care?.rank.keys() ?? [])]).toEqual(["가", "나"]);
    expect(made.noRecord).toEqual(["외부"]);
    expect(made.few).toEqual(["새사람"]);
  });

  it("막 맡아 아직 연락 전인 고객이 더 많은 사람은 순위에서 빼되, 기록이 안 모인다고 하지 않는다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("새로맡음", 5, 0, null, 20, 20), person("외부", 0, 0, null, 30, 2)]);
    expect([...(made.care?.rank.keys() ?? [])]).toEqual(["가", "나"]);
    expect(made.few).toEqual(["새로맡음"]);
    expect(made.noRecord).toEqual(["외부"]);
  });

  it("기록을 읽지 못한 고객이 더 많은 사람은 기록이 안 모인다고 하지 않는다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("못읽음", 0, 0, null, 30, 0, 20), person("외부", 0, 0, null, 30, 0, 5)]);
    expect(made.unread).toEqual(["못읽음"]);
    expect(made.noRecord).toEqual(["외부"]);
    expect(made.few).toEqual([]);
  });

  it("고객이 다섯 곳이 넘는데 기록이 없어 견줄 수 없는 사람은 고객이 적다고 하지 않는다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("셋모름", 3, 1, null, 3), person("못읽음", 4, 0, null, 2, 0, 2), person("적음", 2, 0, null, 2)]);
    expect([made.noRecord, made.unread, made.few]).toEqual([["셋모름"], ["못읽음"], ["적음"]]);
  });

  it("아는 고객이 다섯 곳이어도, 기록이 있었으면 견줄 수 있었을 사람은 고객이 적다고 하지 않는다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("넷모름", 3, 2, null, 6, 2), person("새고객많음", 3, 1, null, 12, 10)]);
    expect([made.noRecord, made.few]).toEqual([["넷모름"], ["새고객많음"]]);
  });

  it("모르는 고객이 아는 고객보다 많아도, 새 고객이 더 많아 견줄 수 없는 사람은 기록이 없다고 하지 않는다", () => {
    const made = best([person("가", 28, 26), person("나", 24, 24), person("하나앎", 1, 0, null, 12, 10), person("셋앎", 3, 0, null, 14, 10)]);
    expect([made.noRecord, made.unread, made.few]).toEqual([[], [], ["하나앎", "셋앎"]]);
  });

  it("견줄 사람이 한 명뿐이면 1등을 정하지 않는다", () => {
    const made = best([person("가", 28, 26, 100), person("외부", 0, 0, null, 70)]);
    expect(made).toMatchObject({ care: null, result: null, low: null });
  });

  it("비율이 모두 같으면 같다고 알리고, 가장 낮은 사람을 만들지 않는다", () => {
    const made = best([person("가", 10, 10, 100), person("나", 5, 5, 100)]);
    expect(made.care?.same).toBe(true);
    expect(made.result?.same).toBe(true);
    expect(made.low?.who).toEqual([]);
  });

  it("동점이면 함께 보인다", () => {
    const made = best([person("가", 9, 1), person("나", 18, 2), person("다", 5, 5)]);
    expect(names(made.care?.first ?? [])).toEqual(["가", "나"]);
    expect(made.care?.rank.get("다")).toBe(3);
  });

  it("이번 달 받은 돈이 모두 0원이면 지금까지의 성공보수 비율로 고른다", () => {
    const team = [person("가", 9, 1, 0), person("나", 5, 5, 0), person("다", 5, 5)];
    const rates = new Map([["가", rate(1, 9)], ["나", rate(0, 11)], ["다", rate(0, 3)]]);
    const made = best(team, rates);
    expect(made.result?.by).toBe("rate");
    expect(made.result?.of).toBe(2);
    expect(names(made.result?.first ?? [])).toEqual(["가"]);
    expect(best(team).result).toBeNull();
  });

  it("입금 기록을 못 읽었으면 비율을 알아도 성과를 견주지 않는다", () => {
    const rates = new Map([["가", rate(1, 9)], ["나", rate(0, 11)]]);
    expect(teamBest([person("가", 9, 1), person("나", 5, 5)], { fees: null, rates })).toMatchObject({ result: null, low: null });
  });

  it("담당이 없는 입금만 있어도 「받은 돈이 없다」며 비율로 견주지 않는다", () => {
    const rates = new Map([["가", rate(1, 9)], ["나", rate(0, 11)]]);
    expect(best([person("가", 9, 1, 0), person("나", 5, 5, 0)], rates, 3_000_000).result).toMatchObject({ by: "paid", same: true });
  });

  it("한쪽이라도 1등이면 「모두 낮은 사람」이 아니다", () => {
    const made = best([person("가", 9, 1, 100), person("나", 1, 9, 900)]);
    expect(low(made)).toEqual([]);
    expect(names(made.low?.care.last ?? [])).toEqual(["나"]);
    expect(names(made.low?.result.last ?? [])).toEqual(["가"]);
  });

  it("두 순위에 모두 있는 사람끼리 다시 견주고, 같으면 관리 안 되는 고객이 많은 사람이다", () => {
    // 외부 사람의 성과가 가장 낮아도 관리 순위가 없으니 「모두 낮은 사람」으로 부르지 않는다.
    const made = best([person("가", 9, 1, 900), person("나", 5, 5, 500), person("외부", 0, 0, 100, 70)]);
    expect(low(made)).toEqual(["나"]);
    // 등수도 그 둘끼리의 것이다. 외부 사람을 넣은 성과 순위에서는 세 명 가운데 2위다.
    expect(made.result?.of).toBe(3);
    expect(made.low?.result).toMatchObject({ of: 2 });
    expect(made.low?.result.rank.get("나")).toBe(2);
    const tie = best([person("가", 9, 1, 900), person("나", 5, 5, 100), person("다", 10, 10, 100)]);
    expect(low(tie)).toEqual(["다"]);
  });

  it("두 순위에 함께 있는 사람이 한 명뿐이면 함께 낮은 사람을 견줄 수 없다", () => {
    const made = best([person("가", 9, 1, 900), person("나", 5, 5), person("외부", 0, 0, 100, 70)]);
    expect(made.care?.of).toBe(2);
    expect(made.result?.of).toBe(2);
    expect(made.low).toBeNull();
  });
});
