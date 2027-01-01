// 컨설턴트마다 — 맡은 고객이 관리되고 있는지, 지금 어느 단계에 있는지, 이번 달 성과가 어떤지.
import { isRankable, KPI_MIN_RANK_DENOMINATOR, rankOf } from "../../../serve/consulting-kpi/defs";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import { companyKeyOf, type WorkIndex } from "../work-rows";
import { dayTally } from "./day-build";
import { STEP_NAMES } from "./today-look";
import { bucketOf, isLate } from "./today-plan";
import { looseIndex, openCompanies, type TeamInput, type TeamPlan } from "./team-plan";
import type { TeamMoney } from "./use-team";

/** `kept + lost + unknown` 이 맡은 고객 수다. */
export interface Care {
  /** 7일 안에 연락이 오갔거나 다음에 연락할 날을 정해 두었다. */
  kept: number;
  /** 둘 다 없다. `silent + never` 와 같다. */
  lost: number;
  /** 통화 · 문자 기록이 없거나 읽지 못했거나, 아직 연락이 오간 적이 없어 알 수 없다. */
  unknown: number;
  silent: number;
  never: number;
  /** `unknown` 가운데 기록을 읽지 못한 고객. */
  unread: number;
  /** `unknown` 가운데 아직 연락이 오가기 전인 고객. */
  fresh: number;
}

export interface TeamPerson {
  /** 빈 글은 「담당 없음」. */
  name: string;
  customers: number;
  /** 서버가 고객 묶음을 알리지 않으면 null. */
  care: Care | null;
  /** 기한 지난 일이 있는 고객 수. 할 일을 읽지 못했으면 null. */
  overdue: number | null;
  /** 연락부터 성공보수까지 일곱 칸. `count - lost - unknown` 이 관리되고 있는 고객 수다. */
  steps: { count: number; lost: number; unknown: number }[];
  finished: number;
  total: number;
  /** 이번 달 받은 성공보수. 그달 기록이 없으면 null. */
  paid: number | null;
}

interface Row {
  key: string;
  owner: string;
  care: Care | null;
}

const NONE: Care = { kept: 0, lost: 0, unknown: 0, silent: 0, never: 0, unread: 0, fresh: 0 };
function careOf({ place, why, unsure }: DutyPlace): Care {
  const quiet = place === "silent";
  const doubt = quiet ? why : unsure;
  if (doubt === "unread") return { ...NONE, unknown: 1, unread: 1 };
  if (doubt === "no_record") return { ...NONE, unknown: 1 };
  if (!quiet) return unsure ? { ...NONE, unknown: 1, fresh: 1 } : { ...NONE, kept: 1 };
  return why === "never" ? { ...NONE, lost: 1, never: 1 } : { ...NONE, lost: 1, silent: 1 };
}
const add = (a: Care, b: Care | null): Care =>
  b ? { kept: a.kept + b.kept, lost: a.lost + b.lost, unknown: a.unknown + b.unknown, silent: a.silent + b.silent, never: a.never + b.never, unread: a.unread + b.unread, fresh: a.fresh + b.fresh } : a;

/** 담당을 정한 일은 할 일 건수에 없으므로 끝낸 수에도 넣지 않는다. */
function withoutAssigned(index: WorkIndex): WorkIndex {
  const { duties: result } = index.data;
  if (!result) return index;
  return { ...index, data: { ...index.data, duties: { ...result, doneToday: result.doneToday.filter(({ kind }) => kind !== "owner") } } };
}

export function teamPeople(input: TeamInput, { seats }: Pick<TeamPlan, "seats">): { people: TeamPerson[]; all: TeamPerson } {
  const { index, today, fees } = input;
  const { duties: result } = index.data;
  const places = result?.places;
  const rows: Row[] = places
    ? places.map((place) => ({ key: companyKeyOf(index, place.customerKey), owner: place.ownerName ?? "", care: careOf(place) }))
    : openCompanies(input).map(({ customerKey, owner }) => ({ key: customerKey, owner, care: null }));
  const lines = (result?.duties ?? []).filter((line) => bucketOf(line) !== "owner");
  const lateKeys = new Set(lines.filter((line) => isLate(line, today) && bucketOf(line) !== "rec").map((line) => companyKeyOf(index, line.customerKey)));

  const tally = (own: readonly Row[]): Pick<TeamPerson, "customers" | "care" | "overdue" | "steps"> => ({
    customers: own.length,
    care: places ? own.reduce((sum, row) => add(sum, row.care), NONE) : null,
    overdue: result && own.filter((row) => lateKeys.has(row.key)).length,
    steps: STEP_NAMES.map((_, at) => {
      const here = own.filter((row) => (seats.get(row.key) ?? 1) === at + 1);
      return { count: here.length, lost: here.filter((row) => row.care?.lost).length, unknown: here.filter((row) => !row.care || row.care.unknown > 0).length };
    }),
  });

  const loose = looseIndex(index);
  const nobody = dayTally(withoutAssigned(loose), "", today);
  // 담당을 정한 일을 되돌리는 단추는 「담당 없는 할 일」 화면에 있다. 그 일만 끝냈어도 그리로 가는 줄을 남긴다.
  const hasLoose = !!nobody && (nobody.left + nobody.done > 0 || !!loose.data.duties?.doneToday.length);
  const paid = new Map(fees?.rows.map((row) => [row.name, row.amount]));
  const names = new Set([
    ...rows.map((row) => row.owner),
    ...lines.flatMap((line) => line.ownerName || []),
    ...(result?.doneToday ?? []).flatMap((done) => done.ownerName || []),
    ...[...paid].flatMap(([name, amount]) => (amount > 0 ? name : [])),
    ...(hasLoose ? [""] : []),
  ]);
  const people = [...names].map((name): TeamPerson => {
    const day = name ? dayTally(index, name, today) : nobody;
    return { name, ...tally(rows.filter((row) => row.owner === name)), finished: day?.done ?? 0, total: day ? day.left + day.done : 0, paid: name ? (paid.get(name) ?? null) : null };
  });
  people.sort(
    (a, b) =>
      Number(!a.name) - Number(!b.name) ||
      (b.care?.lost ?? 0) - (a.care?.lost ?? 0) ||
      (b.overdue ?? 0) - (a.overdue ?? 0) ||
      b.customers - a.customers ||
      a.name.localeCompare(b.name, "ko"),
  );
  const sum = (key: "finished" | "total"): number => people.reduce((all, person) => all + person[key], 0);
  return { people, all: { name: "", ...tally(rows), finished: sum("finished"), total: sum("total"), paid: null } };
}

export interface Top {
  first: TeamPerson[];
  last: TeamPerson[];
  /** 모두 같다. 이때는 1등도 꼴찌도 없다. */
  same: boolean;
  /** 이름 → 등수. 같은 값은 같은 등수다. */
  rank: ReadonlyMap<string, number>;
  of: number;
}
export interface TeamBest {
  /** 견줄 사람이 둘이 안 되면 null. */
  care: Top | null;
  /** `rate` 는 이번 달 받은 돈이 아직 없어 성공보수 수령 비율로 견줬다는 뜻이다. */
  result: (Top & { by: "paid" | "rate" }) | null;
  /** 두 순위에 모두 있는 사람끼리 다시 견준 것. `who` 는 관리와 성과가 함께 낮은 사람이고, 그런 사람이 둘이 안 되면 null. */
  low: { who: TeamPerson[]; care: Top; result: Top } | null;
  /** 기록이 모이지 않아 관리 순위에서 뺀 사람. */
  noRecord: string[];
  /** 연락 기록을 읽지 못해 관리 순위에서 뺀 사람. */
  unread: string[];
  /** 비교할 고객이 적어 관리 순위에서 뺀 사람. */
  few: string[];
}

type Score = readonly [TeamPerson, number];

function topOf(scores: readonly Score[]): Top | null {
  if (scores.length < 2) return null;
  const values = scores.map(([, value]) => value);
  const [high, low] = [Math.max(...values), Math.min(...values)];
  const at = (target: number): TeamPerson[] => scores.filter(([, value]) => value === target).map(([person]) => person);
  return { first: at(high), last: at(low), same: high === low, rank: new Map(scores.map(([person, value]) => [person.name, rankOf(value, values, "high")])), of: scores.length };
}

const known = ({ care }: TeamPerson): number => (care ? care.kept + care.lost : 0);

/** 입금 기록을 모르면 견주지 않는다. 0원으로 읽어 「아직 없다」고 하지 않는다. */
function resultScores(people: readonly TeamPerson[], { fees, rates }: Pick<TeamMoney, "fees" | "rates">): { by: "paid" | "rate"; scores: Score[] } | null {
  if (!fees) return null;
  const paid = people.flatMap((person): Score[] => (person.paid === null ? [] : [[person, person.paid]]));
  if ((fees.total ?? 0) > 0 || paid.some(([, amount]) => amount > 0)) return { by: "paid", scores: paid };
  const byRate = people.flatMap((person): Score[] => {
    const metric = rates?.get(person.name);
    return metric && metric.rate !== null && isRankable(metric) ? [[person, metric.rate]] : [];
  });
  return { by: "rate", scores: byRate };
}

/** 두 순위에 모두 있는 사람끼리만 다시 견준다. 한쪽이라도 1등이면 「함께 낮은 사람」이 아니다. */
function lowOf(care: readonly Score[], result: readonly Score[]): TeamBest["low"] {
  const both = (scores: readonly Score[], other: readonly Score[]): Top | null => topOf(scores.filter(([person]) => other.some(([one]) => one === person)));
  const [byCare, byResult] = [both(care, result), both(result, care)];
  if (!byCare || !byResult) return null;
  const ranks = care.flatMap(([person]) => {
    const [mine, other] = [byCare.rank.get(person.name) ?? 1, byResult.rank.get(person.name) ?? 1];
    return mine > 1 && other > 1 ? [{ person, sum: mine + other, lost: person.care?.lost ?? 0 }] : [];
  });
  const worst = Math.max(...ranks.map(({ sum }) => sum));
  const low = ranks.filter(({ sum }) => sum === worst);
  const lost = Math.max(...low.map((one) => one.lost));
  return { who: low.filter((one) => one.lost === lost).map(({ person }) => person), care: byCare, result: byResult };
}

export function teamBest(people: readonly TeamPerson[], money: Pick<TeamMoney, "fees" | "rates">): TeamBest {
  const named = people.filter((person) => person.name);
  // 아는 고객이 적거나, 모르는 고객이 더 많으면 관리 순위에서 뺀다.
  const out = named.filter((person) => person.care && person.customers > 0 && (known(person) < KPI_MIN_RANK_DENOMINATOR || person.care.unknown > known(person)));
  // 기록을 알았으면 견줄 수 있었을 사람은 「비교할 고객이 적은 사람」이 아니다.
  const dark = out.filter((person) => {
    const fresh = person.care?.fresh ?? 0;
    const [seen, lost] = [known(person), (person.care?.unknown ?? 0) - fresh];
    return fresh <= seen + lost && (lost > seen || seen + lost >= KPI_MIN_RANK_DENOMINATOR);
  });
  // 까닭이 둘이면 더 많은 쪽을 적는다.
  const unread = dark.filter((person) => person.care && person.care.unread * 2 >= person.care.unknown - person.care.fresh);
  const care = named.flatMap((person): Score[] => (person.care && person.customers > 0 && !out.includes(person) ? [[person, person.care.kept / known(person)]] : []));
  const scored = resultScores(named, money);
  const result = scored && topOf(scored.scores);
  return {
    care: topOf(care),
    result: scored && result && { ...result, by: scored.by },
    low: scored && lowOf(care, scored.scores),
    noRecord: dark.filter((person) => !unread.includes(person)).map(({ name }) => name),
    unread: unread.map(({ name }) => name),
    few: out.filter((person) => !dark.includes(person)).map(({ name }) => name),
  };
}
