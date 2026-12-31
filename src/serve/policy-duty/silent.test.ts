// 연락이 끊긴 고객(2026-12-28 대표 결정) — 다음 일정이 없고, 주고받은 지 7일이 지난 고객은 하나도 빠지지 않는다.
import { describe, expect, it } from "vitest";
import { addDays } from "../policy-deadline/business-days";
import { CLOCK, customerFacts, everyState, isDayOff, journey, mark, material, promise, TODAY, type Over } from "./every-state.fixture";
import type { CustomerFacts } from "./facts";
import { DUTY_KINDS } from "./kinds";
import { DUTY_LIMITS } from "./limits";
import { buildDuties } from "./rules";
import { TALK_MARK_KINDS } from "./silent";
import type { DutyPlace } from "./types";

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const ago = (days: number) => addDays(TODAY, -days);
const buildAll = (customers: readonly CustomerFacts[], today = TODAY) =>
  buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, { ...CLOCK, today, now: at(today) });
/** 고객 한 곳의 자리와 줄. */
const one = (over: Over, today = TODAY) => {
  const { duties, places } = buildAll([customerFacts(over)], today);
  return { place: places![0], duties, first: duties.find((line) => line.id === places![0]?.dutyId) };
};
const talked = (days: number): Over => ({ contacts: { firstOn: "2026-10-01", lastOn: ago(days) } });
const docs = (over = {}) => ({ materials: { state: "ready" as const, rows: [material(over)], judgedOn: ago(1) } });
const guided = (day: string, over = {}) => journey({ stage: "guided", guidedAt: at(day), ...over });

describe("연락이 끊긴 고객", () => {
  it("주고받은 지 6일이면 아직 아니고 7일이면 끊긴 고객이다", () => {
    const six = one(talked(6));
    expect(six.place).toMatchObject({ place: "dated", nextOn: addDays(TODAY, 1) });
    expect(six.duties).toMatchObject([{ kind: "check_in", dueOn: addDays(TODAY, 1) }]);

    const seven = one(talked(7));
    expect(seven.place).toMatchObject({ place: "silent", why: "silent", since: ago(7), days: 7 });
    expect(seven.duties).toMatchObject([{ kind: "check_in", reason: "silent", dueOn: TODAY, silent: true, facts: { days: 7, lastOn: ago(7) } }]);
  });

  it("7일은 쉬는 날도 센다", () => {
    // 2026-12-26(토)에 7일이 된다.
    const over = { contacts: { firstOn: "2026-12-19", lastOn: "2026-12-19" } };
    expect(isDayOff("2026-12-26")).toBe(true);
    expect(one(over, "2026-12-25").place).toMatchObject({ place: "dated", nextOn: "2026-12-26" });
    expect(one(over, "2026-12-26").place).toMatchObject({ place: "silent", days: 7 });
  });

  it("받지 않은 전화만 있으면 마지막으로 주고받은 날부터 그대로 센다", () => {
    const missed = mark({ key: "check_in||1", state: "later", until: "2026-12-24", on: TODAY, missed: true, missedCount: 3 });
    const { place, first, duties } = one({ ...talked(10), marks: [missed] });
    expect(place).toMatchObject({ place: "silent", days: 10 });
    // 오늘 이미 걸었으므로 다음 근무일에 다시 건다. 같은 고객의 일을 또 만들지 않는다.
    expect(duties).toHaveLength(1);
    expect(first).toMatchObject({ kind: "check_in", dueOn: "2026-12-24", missedCount: 3 });
  });

  it("우리가 보낸 글만 있으면 주고받은 것이 아니다", () => {
    const oursOnly = { contacts: { firstOn: ago(1), lastOn: ago(1), talkedOn: null } };
    const { place, duties } = one(oursOnly);
    expect(place).toMatchObject({ place: "silent", why: "never", since: "2026-12-01", days: 22 });
    expect(duties).toMatchObject([{ kind: "first_contact", silent: true }]);

    const answeredBefore = { contacts: { firstOn: "2026-10-01", lastOn: ago(1), talkedOn: ago(9) } };
    expect(one(answeredBefore)).toMatchObject({ place: { place: "silent", why: "silent", days: 9 }, first: { kind: "check_in", facts: { lastOn: ago(9) } } });
  });

  it("맡은 지 7일이 안 된 고객은 우리 글만 있어도 아직 끊긴 것이 아니다", () => {
    const customer = { startedOn: ago(3), assignedAt: null };
    const { place, duties } = one({ customer, contacts: { firstOn: ago(1), lastOn: ago(1), talkedOn: null } });
    expect(place).toMatchObject({ place: "dated", nextOn: addDays(TODAY, 4) });
    expect(duties).toMatchObject([{ kind: "check_in", dueOn: addDays(TODAY, 4) }]);
  });

  it.each<[string, Over]>([
    ["고객 상태의 다음 연락일", { promises: [promise({ id: "next:2026-12-29", madeOn: ago(1), dueOn: "2026-12-29", retry: true })] }],
    ["정책의 다시 볼 날", { journeys: [guided("2026-12-07", { followUpOn: "2026-12-29", wait: { kind: "missed", on: ago(1), why: "" } })] }],
    ["정책에 옮겨 적힌 다음 연락일", { journeys: [guided("2026-12-07", { followUpOn: "2026-12-29", followUpBy: "retry" })] }],
    ["안부 전화의 다시 걸 날", { marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-29", on: ago(1), missed: true, missedCount: 1 })] }],
    ["막혀서 넘긴 날", { marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-23", on: ago(1), blocked: { reason: "wrong_number", memo: "" } })] }],
  ])("전화를 안 받아 잡은 날만 있으면 다음 일정이 아니다 — %s", (_, over) => {
    const { place, first, duties } = one({ ...talked(12), ...over });
    expect(place).toMatchObject({ place: "silent", days: 12 });
    expect(first).toMatchObject({ dueOn: TODAY, silent: true });
    expect(duties).toHaveLength(1);
  });

  it.each<[string, Over]>([
    ["다시 연락하기로 한 약속", { promises: [promise({ madeOn: ago(12), dueOn: "2026-12-29" })] }],
    ["정책의 다시 볼 날", { journeys: [guided("2026-12-07", { followUpOn: "2026-12-29" })] }],
    ["안부 전화를 옮긴 날", { ...talked(8), marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-29", on: ago(1) })] }],
    ["서류를 받기로 한 날", { ...talked(8), ...docs(), journeys: [journey()], marks: [mark({ key: "docs||1", state: "later", until: "2026-12-29", on: ago(1) })] }],
  ])("다음 일정이 있으면 끊긴 고객이 아니다 — %s", (_, over) => {
    expect(one({ ...talked(12), ...over }).place).toMatchObject({ place: "dated", nextOn: "2026-12-29" });
  });

  it("30일 뒤로 잡은 약속은 고객과 정한 날이라 그대로 믿는다", () => {
    const { place, duties } = one({ ...talked(12), promises: [promise({ madeOn: ago(12), dueOn: addDays(TODAY, 30) })] });
    expect(place).toMatchObject({ place: "dated", nextOn: addDays(TODAY, 30) });
    expect(duties.map((line) => line.kind)).toEqual(["promise"]);
  });

  it("고객이 말한 날로 약속을 옮겨 적은 것은 미룬 것이 아니다", () => {
    const until = addDays(TODAY, 30);
    const moved = (wrote: "save" | "delay" | "callback" | undefined, delayedOn: string[] = []) => ({
      contacts: { firstOn: "2026-10-01", lastOn: ago(12), talkedOn: ago(1), delayedOn },
      promises: [promise({ madeOn: ago(12), dueOn: ago(1) })],
      marks: [mark({ key: "promise|m:p1|1", state: "later", until, on: ago(1), ...(wrote && { wrote }) })],
    });
    expect(one(moved("save")).place).toMatchObject({ place: "dated", nextOn: until });
    // 같은 날 먼저 미뤘다가 통화한 뒤 약속을 다시 잡았다.
    expect(one(moved("save", [ago(1)])).place).toMatchObject({ place: "dated", nextOn: until });
    expect(one(moved("callback", [ago(1)])).place).toMatchObject({ place: "dated", nextOn: until });
    // 미뤘거나, 어떻게 남긴 표시인지 모르면 14일까지만 믿는다.
    expect(one(moved("delay", [ago(1)])).place).toMatchObject({ place: "dated", nextOn: addDays(ago(1), 14) });
    expect(one(moved(undefined)).place).toMatchObject({ place: "dated", nextOn: addDays(ago(1), 14) });
  });

  it.each<[string, Over]>([
    ["첫 연락", { customer: { startedOn: ago(12), assignedAt: null }, marks: [mark({ key: "first_contact||1", state: "later", until: addDays(TODAY, 30), wrote: "callback" })] }],
    ["안부 전화", { ...talked(12), marks: [mark({ key: "check_in||1", state: "later", until: addDays(TODAY, 30), wrote: "callback" })] }],
    ["서류", { ...talked(12), ...docs(), journeys: [journey()], marks: [mark({ key: "docs||1", state: "later", until: addDays(TODAY, 30), wrote: "callback" })] }],
  ])("고객이 다시 걸어 달라고 한 날은 30일 뒤라도 그대로 믿는다 — %s", (_, over) => {
    const again = one({ ...over, contacts: { firstOn: null, lastOn: null, ...over.contacts, talkedOn: TODAY, delayedOn: [ago(3), ago(2)] } });
    expect(again).toMatchObject({ place: { place: "dated", nextOn: addDays(TODAY, 30) }, duties: [{ dueOn: addDays(TODAY, 30) }] });
  });

  it("다시 걸 날을 적은 줄이 남아 있으면 같은 날의 다음 연락일을 또 세우지 않는다", () => {
    const until = addDays(TODAY, 30);
    const next = promise({ id: `next:${until}`, madeOn: TODAY, dueOn: until });
    const again = (key: string, wrote: "save" | "callback" = "callback") => mark({ key, state: "later", until, wrote });
    const kinds = (over: Over) => one(over).duties.map((line) => [line.kind, line.dueOn]);
    const talkedNow = { firstOn: null, lastOn: null, talkedOn: TODAY };
    // 통화가 아직 연결되지 않아 첫 연락 줄이 남았다.
    expect(kinds({ contacts: talkedNow, promises: [next], marks: [again("first_contact||1")] })).toEqual([["first_contact", until]]);
    expect(kinds({ contacts: { ...talkedNow, lastOn: ago(12) }, promises: [promise({ madeOn: ago(12), dueOn: TODAY }), next], marks: [again("promise|m:p1|1", "save")] })).toEqual([["promise", until]]);
    // 통화가 연결돼 줄이 사라져도 고객이 정한 날은 남는다.
    expect(kinds({ contacts: { ...talkedNow, firstOn: TODAY, lastOn: TODAY }, promises: [next], marks: [again("first_contact||1")] })).toEqual([["promise", until]]);
    expect(kinds({ contacts: { ...talkedNow, lastOn: TODAY }, promises: [promise({ madeOn: ago(12), dueOn: TODAY }), next], marks: [again("promise|m:p1|1", "save")] })).toEqual([["promise", until]]);
    // 우리가 미룬 줄이면 고객이 정한 날을 가리지 않는다.
    expect(kinds({ contacts: { ...talkedNow, lastOn: ago(12) }, promises: [promise({ madeOn: ago(12), dueOn: TODAY }), next], marks: [mark({ key: "promise|m:p1|1", state: "later", until, wrote: "delay" })] })).toHaveLength(2);
  });

  it("통화가 연결돼 앞 약속이 지켜진 뒤에도 고객이 약속 줄에서 새로 정한 날은 남는다", () => {
    const until = "2027-01-22";
    const over = (p: Over["promises"], wrote: "save" | "callback" | "delay" = "callback", lastOn = TODAY): Over => ({
      contacts: { firstOn: "2026-10-01", lastOn, talkedOn: lastOn },
      promises: [...p!, promise({ id: "next:2026-12-28", madeOn: TODAY, dueOn: "2026-12-28" })],
      marks: [mark({ key: "promise|m:p1|1", state: "later", until, wrote, time: "14:30" })],
    });
    const lines = (o: Over, today = TODAY) => one(o, today).duties.map((line) => [line.kind, line.ref?.id, line.dueOn, line.time]);
    const kept = promise({ madeOn: ago(12), dueOn: TODAY, state: "kept" });
    const other = ["promise", "next:2026-12-28", "2026-12-28", undefined];
    // 다시 걸 날과, 따로 잡아 둔 다음 연락일이 함께 남는다.
    expect(lines(over([kept]))).toEqual([other, ["promise", "p1", until, "14:30"]]);
    expect(lines(over([{ ...kept, state: "open" }], "save"))).toEqual([other, ["promise", "p1", until, "14:30"]]);
    expect(lines(over([promise({ kind: "work", madeOn: ago(12), dueOn: TODAY })]))).toEqual([other, ["promise", "p1", until, "14:30"]]);
    // 우리가 미루기만 했거나 사람이 닫은 약속은 되살리지 않는다.
    expect(lines(over([kept], "delay"))).toEqual([other]);
    expect(lines(over([{ ...kept, state: "closed" }]))).toEqual([other]);
    // 새로 정한 날에 통화가 연결되면 끝난다.
    expect(lines(over([kept], "callback", until), until).map(([, id]) => id)).not.toContain("p1");
    // 그날까지 연결되지 않으면 늦은 약속으로 남는다.
    expect(lines(over([kept]), "2027-01-25")).toContainEqual(["promise", "p1", until, "14:30"]);
    // 통화에서 같은 날의 약속이 다시 읽혔으면 한 줄만 선다.
    const again = promise({ id: "p2", madeOn: TODAY, dueOn: until });
    expect(lines(over([kept, again])).map(([, id]) => id)).toEqual(["next:2026-12-28", "p2"]);
  });

  it("약속을 미룬 날에 통화가 있었어도 고객과 정한 날이 되지 않는다", () => {
    const over = {
      contacts: { firstOn: "2026-10-01", lastOn: "2026-12-05", talkedOn: "2026-12-05", delayedOn: [] },
      promises: [promise({ madeOn: "2026-12-01", dueOn: "2026-12-10" })],
      marks: [mark({ key: "promise|m:p1|1", state: "later", until: "2027-01-20", on: "2026-12-05", wrote: "delay" })],
    };
    expect(one(over, "2026-12-18").place).toMatchObject({ place: "dated", nextOn: "2026-12-19" });
    for (const today of ["2026-12-19", "2026-12-20", "2026-12-21"]) {
      expect(one(over, today)).toMatchObject({ place: { place: "silent" }, first: { kind: "promise", dueOn: today, silent: true } });
    }
  });

  it.each<[string, (until: string, on: string) => Over]>([
    ["안부 전화", (until, on) => ({ marks: [mark({ key: "check_in||1", state: "later", until, on })] })],
    ["정책의 다시 볼 날", (until) => ({ journeys: [guided("2026-12-07", { followUpOn: until, followUpBy: "delayed" })] })],
  ])("30일 뒤로 한 번 미룬 고객은 마지막으로 주고받은 지 14일째에 다시 나온다 — %s", (_, delay) => {
    const on = ago(5);
    const over = { ...delay(addDays(on, 30), on), contacts: { firstOn: "2026-10-01", lastOn: ago(12), delayedOn: [on] } };
    expect(one(over).place).toMatchObject({ place: "dated", nextOn: addDays(TODAY, 2) });
    expect(one(over, addDays(TODAY, 1)).place).toMatchObject({ place: "dated" });
    const { place, first } = one(over, addDays(TODAY, 2));
    expect(place).toMatchObject({ place: "silent", days: 14 });
    expect(first).toMatchObject({ dueOn: addDays(TODAY, 2), silent: true });
  });

  it("주고받은 것 없이 두 번 미룬 고객은 정한 날을 기다리지 않고 나온다", () => {
    const over = (delayedOn: string[]) => ({
      contacts: { firstOn: "2026-10-01", lastOn: ago(9), delayedOn },
      marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-28", on: ago(1) })],
    });
    expect(one(over([ago(1)])).place).toMatchObject({ place: "dated", nextOn: addDays(ago(9), 14) });
    expect(one(over([ago(1), ago(1)])).place).toMatchObject({ place: "dated" });
    // 주고받기 전에 미룬 것은 세지 않는다.
    expect(one(over([ago(10), ago(9), ago(1)])).place).toMatchObject({ place: "dated" });
    expect(one(over([ago(4), ago(1)]))).toMatchObject({ place: { place: "silent", days: 9 }, first: { kind: "check_in", dueOn: TODAY, silent: true } });
  });

  // quiet-19 — 화면이 「다음 일정도 없습니다」 대신 왜 그날까지 기다리지 않는지 말한다.
  it("정한 날이 앞에 있는데도 나온 고객은 몇 번 미뤘는지 함께 나온다", () => {
    const over = (last: number, delayedOn: string[]) => ({
      contacts: { firstOn: "2026-10-01", lastOn: ago(last), delayedOn },
      marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-28", on: ago(1), wrote: "delay" })],
    });
    expect(one(over(9, [ago(4), ago(1)])).first!.facts).toMatchObject({ delays: 2 });
    expect(one(over(14, [ago(1)])).first!.facts).toMatchObject({ delays: 1 });
    // 미룬 날이 앞에 없으면 다음 일정이 없는 고객이다.
    expect(one(talked(9)).first!.facts).not.toHaveProperty("delays");
    expect(one({ ...over(12, [ago(4)]), marks: [mark({ key: "check_in||1", state: "later", until: ago(1), on: ago(4), wrote: "delay" })] }).first!.facts).not.toHaveProperty("delays");
  });

  it("안 받아서 적어 둔 다시 연락할 날은 언제 안 받았는지 말한다", () => {
    const again = one({ ...talked(12), promises: [promise({ id: "next:2026-12-23", madeOn: ago(1), dueOn: TODAY, retry: true })] });
    expect(again.first!.facts).toMatchObject({ missedOn: ago(1) });
    expect(one({ ...talked(3), promises: [promise({ madeOn: ago(3), dueOn: TODAY })] }).duties[0]!.facts).not.toHaveProperty("missedOn");
  });

  it.each<[string, Over]>([
    [
      "오늘 두 번째로 미룬 안부 전화",
      { contacts: { firstOn: "2026-10-01", lastOn: ago(9), delayedOn: [ago(4), TODAY] }, marks: [mark({ key: "check_in||1", state: "later", until: "2027-01-20", wrote: "delay" })] },
    ],
    [
      "오늘 두 번째로 미룬 정책",
      {
        contacts: { firstOn: "2026-10-01", lastOn: ago(9), delayedOn: [ago(4), TODAY] },
        journeys: [guided("2026-12-07", { followUpOn: "2027-01-20", followUpBy: "delayed", laterAt: at(TODAY).getTime() })],
      },
    ],
    [
      "14일이 된 날 처음 미룬 안부 전화",
      { contacts: { firstOn: "2026-10-01", lastOn: ago(14), delayedOn: [TODAY] }, marks: [mark({ key: "check_in||1", state: "later", until: "2027-01-20", wrote: "delay" })] },
    ],
    [
      "어떻게 남긴 표시인지 모르는 안부 전화",
      { contacts: { firstOn: "2026-10-01", lastOn: ago(14) }, marks: [mark({ key: "check_in||1", state: "later", until: "2027-01-20" })] },
    ],
  ])("미루기만 한 것은 해 본 것이 아니라서 오늘에 그대로 남는다 — %s", (_, over) => {
    const { place, first, duties } = one(over);
    expect(place).toMatchObject({ place: "silent" });
    expect(first).toMatchObject({ dueOn: TODAY, silent: true });
    expect(duties).toHaveLength(1);
  });

  it("오늘 걸었는데 안 받은 정책은 내일로 넘어간 날을 지킨다", () => {
    const row = guided(TODAY, { followUpOn: "2026-12-24", followUpBy: "retry", calledOn: TODAY });
    expect(one({ ...talked(9), journeys: [row] })).toMatchObject({ place: { place: "silent" }, first: { kind: "answer", dueOn: "2026-12-24", silent: true } });
    expect(one({ ...talked(9), journeys: [{ ...row, calledOn: ago(1) }] }).first).toMatchObject({ kind: "answer", dueOn: TODAY });
  });

  it("막힌 뒤에 미룬 날은 한 번 봐주지만, 미룬 뒤에 막힌 날은 다음 일정이 아니다", () => {
    const blocked = { reason: "wrong_number" as const, memo: "" };
    const over = (more = {}) => ({
      contacts: { firstOn: "2026-10-01", lastOn: ago(9), delayedOn: [ago(1)] },
      marks: [mark({ key: "check_in||1", state: "later", until: "2026-12-29", on: ago(1), blocked, ...more })],
    });
    expect(one(over({ wrote: "delay" })).place).toMatchObject({ place: "dated" });
    expect(one(over())).toMatchObject({ place: { place: "silent" }, first: { dueOn: TODAY } });
  });

  it("신청한 정책의 다시 볼 날을 미룬 것도 14일까지 다음 일정이다", () => {
    const row = journey({ stage: "applied", appliedAt: at("2026-12-07"), followUpOn: "2027-01-20", followUpBy: "delayed", laterAt: at(ago(5)).getTime() });
    const over = { contacts: { firstOn: "2026-10-01", lastOn: ago(9), delayedOn: [ago(5)] }, journeys: [row] };
    expect(one(over).place).toMatchObject({ place: "dated", nextOn: addDays(ago(9), 14) });
    expect(one(over, addDays(ago(9), 14))).toMatchObject({ place: { place: "silent" }, first: { kind: "check_in" } });
  });

  it("연락하지 않는 일을 미룬 날은 다음 일정이 아니다", () => {
    const plans = [{ id: "n1", name: "계획", madeOn: ago(9), version: 1 }];
    const marks = [mark({ key: "plan|n1|1", state: "later", until: "2026-12-29", on: ago(1) })];
    expect(one({ ...talked(9), plans, marks })).toMatchObject({ place: { place: "silent" }, first: { kind: "check_in" } });
  });

  it("다음 일정이 오늘이면 오늘 할 일이고, 그날을 넘기면 끊긴 고객이다", () => {
    const over = { ...talked(12), promises: [promise({ madeOn: ago(12), dueOn: TODAY })] };
    expect(one(over)).toMatchObject({ place: { place: "today" }, first: { kind: "promise" } });
    expect(one(over, "2026-12-24")).toMatchObject({ place: { place: "silent", days: 13 }, first: { kind: "promise", silent: true, dueOn: TODAY } });
  });

  it("한 번도 연락하지 않은 고객은 맡은 날부터 센다", () => {
    const from = (startedOn: string) => one({ customer: { startedOn, assignedAt: null } });
    expect(from(ago(6)).place).toMatchObject({ place: "today" });
    expect(from(ago(7))).toMatchObject({ place: { place: "silent", why: "never", since: ago(7), days: 7 }, first: { kind: "first_contact", silent: true } });
  });

  it("맡은 날도 모르는 고객은 숨기지 않고 오늘 할 일에 둔다", () => {
    const { place, duties } = one({ customer: { startedOn: null, assignedAt: null }, contacts: { firstOn: ago(1), lastOn: ago(1), talkedOn: null } });
    expect(place).toMatchObject({ place: "today", since: null });
    expect(duties).toMatchObject([{ kind: "first_contact", dueOn: TODAY }]);
  });

  it("AI 가 정책을 확인하는 중인 고객도 똑같이 센다", () => {
    const reading = { journeys: [journey({ fit: "reading" })] };
    expect(one({ ...talked(7), ...reading }).place).toMatchObject({ place: "silent" });
    expect(one({ ...talked(6), ...reading }).place).toMatchObject({ place: "checking" });
  });

  it("먼 날짜의 할 일만 있어도 끊긴 고객이다", () => {
    // 모든 정책이 끝난 고객의 「다음 기회」는 60일 뒤다.
    const closed = { journeys: [journey({ stage: "closed", result: "rejected", closedOn: ago(8), appliedAt: at("2026-12-01"), reviewed: true })] };
    const { place, duties, first } = one({ ...talked(8), ...closed });
    expect(duties.some((line) => line.dueOn > addDays(TODAY, 30))).toBe(true);
    expect(place).toMatchObject({ place: "silent", days: 8 });
    expect(first).toMatchObject({ kind: "check_in", dueOn: ago(1), backlog: true });
  });

  it("끝난 고객만 뺀다", () => {
    const { place, duties } = one({ ...talked(40), customer: { finished: true, finishedOn: ago(30) } });
    expect(place).toBeUndefined();
    expect(duties.some((line) => line.kind === "check_in")).toBe(false);
  });

  it("통화 기록이 모이지 않는 고객은 「확인할 기록이 없음」으로 나온다", () => {
    const { place, first } = one({ contacts: { firstOn: null, lastOn: null, talkedOn: null, noRecord: true } });
    expect(place).toMatchObject({ place: "silent", why: "no_record" });
    expect(first).toMatchObject({ kind: "first_contact" });
    // 저장으로만 아는 옛 연락이 있어도 그 뒤의 통화는 확인할 수 없다.
    expect(one({ contacts: { firstOn: "2026-10-01", lastOn: ago(20), talkedOn: ago(20), noRecord: true } })).toMatchObject({
      place: { place: "silent", why: "no_record", days: 20 },
      first: { kind: "check_in" },
    });
  });

  it("연락 기록을 못 읽은 고객도 끊긴 고객에 넣는다", () => {
    const { place } = one({ contacts: null });
    expect(place).toMatchObject({ place: "silent", why: "unread", days: null });
  });

  it("관제실 경보를 못 읽어도 끊긴 고객의 전화는 나온다", () => {
    expect(one({ ...talked(8), alarm: null }).first).toMatchObject({ kind: "check_in", silent: true });
  });
});

describe("관리되고 있다고 할 수 없는 까닭", () => {
  const fresh = { customer: { startedOn: ago(3), assignedAt: null }, contacts: { firstOn: ago(1), lastOn: ago(1), talkedOn: null } };
  const vowed = (over = {}) => ({ promises: [promise({ madeOn: ago(3), dueOn: "2026-12-29", ...over })] });

  it("맡은 지 7일이 안 됐어도 주고받은 적이 없으면 그렇다고 알린다", () => {
    expect(one(fresh).place).toMatchObject({ place: "dated", why: null, unsure: "none" });
    expect(one({ ...fresh, contacts: { ...fresh.contacts, noRecord: true } }).place).toMatchObject({ place: "dated", unsure: "no_record" });
  });

  it("연락 기록을 못 읽었는데 오늘 할 일이 있으면 못 읽었다고 알린다", () => {
    const { place } = one({ contacts: null, journeys: [guided("2026-12-07")] });
    expect(place).toMatchObject({ place: "today", unsure: "unread" });
  });

  it.each<[string, Over]>([
    ["7일 안에 주고받음", talked(6)],
    ["고객과 정한 날", { ...fresh, ...vowed() }],
    ["못 읽었지만 고객과 정한 날", { contacts: null, journeys: [guided("2026-12-07")], marks: [mark({ key: "answer|b1|1", state: "later", until: addDays(TODAY, 4), on: ago(1), wrote: "callback" })] }],
    ["우리가 미룬 날", { ...fresh, marks: [mark({ key: "check_in||1", state: "later", until: addDays(TODAY, 2), on: ago(1), wrote: "delay" })] }],
  ])("다음 날짜가 있거나 주고받았으면 까닭을 적지 않는다 — %s", (_, over) => {
    const { place } = one(over);
    expect(place!.place).not.toBe("silent");
    expect(place).not.toHaveProperty("unsure");
  });

  it("끊긴 고객의 까닭은 그대로 `why` 하나다", () => {
    expect(one(talked(8)).place).not.toHaveProperty("unsure");
    expect(one({ contacts: null }).place).toMatchObject({ place: "silent", why: "unread" });
  });
});

describe("다음에 할 일", () => {
  it("그날로 정해진 일이면 그 일과 정책 이름이 나온다", () => {
    const { place } = one({ ...talked(12), journeys: [guided("2026-12-07", { followUpOn: "2026-12-29" })] });
    expect(place).toMatchObject({ place: "dated", nextOn: "2026-12-29", next: { kind: "answer", policyTitle: "청년 창업 자금", on: "2026-12-29", exact: true } });
  });

  it("그날의 일이 없으면 끊긴 고객이 되는 날까지 안부 전화다", () => {
    const { place } = one({ ...talked(12), journeys: [guided("2026-12-07", { followUpOn: "2027-01-20", followUpBy: "delayed" })] });
    expect(place!.next).toEqual({ kind: "check_in", policyTitle: null, on: place!.nextOn, exact: false });
  });

  it("AI 가 정책을 확인하는 중이면 「늦어도」 그날이다", () => {
    expect(one({ ...talked(6), journeys: [journey({ fit: "reading" })] }).place).toMatchObject({ place: "checking", next: { exact: false } });
  });

  it("오늘 일이 하루 몫으로 미뤄질 수 있으면, 그 일이 없을 때 안부 전화를 걸 날도 함께 온다", () => {
    const states = everyState().filter((_, index) => index % 97 === 0);
    const alone = states.flatMap((facts) => buildAll([facts]).places ?? []).filter((place) => place.quietOn !== undefined);
    expect(alone.length).toBeGreaterThan(5);
    for (const { place, since, quietOn } of alone) {
      expect(place).toBe("today");
      expect([DUTY_LIMITS.silentDays, DUTY_LIMITS.delayMaxDays].map((days) => addDays(since!, days))).toContain(quietOn);
    }
    // 고객과 정한 날의 일은 미뤄지지 않으니 오지 않는다.
    expect(one({ ...talked(12), promises: [promise({ madeOn: ago(12), dueOn: TODAY })] }).place!.quietOn).toBeUndefined();
  });

  it("끊긴 고객과 오늘 할 일이 있는 고객에게는 없다", () => {
    expect(one(talked(9)).place).toMatchObject({ place: "silent", next: null });
    expect(one({ ...talked(12), promises: [promise({ madeOn: ago(12), dueOn: TODAY })] }).place).toMatchObject({ place: "today", next: null });
  });
});

describe("먼저 할 일 하나", () => {
  it.each<[string, Over, string]>([
    ["첫 연락 전이면 첫 전화", {}, "first_contact"],
    [
      "서류를 기다리던 중이면 서류 다시 부탁",
      { ...talked(9), ...docs(), journeys: [journey({ firstSeenOn: ago(1) })] },
      "basics",
    ],
    ["정책을 안내한 뒤면 신청할지 묻기", { ...talked(9), journeys: [guided(TODAY, { guidedAt: at("2026-12-22") })] }, "answer"],
    ["그 밖이면 안부 전화", talked(9), "check_in"],
  ])("%s", (_, over, kind) => {
    const { place, first, duties } = one(over);
    expect(place).toMatchObject({ place: "silent" });
    expect(first).toMatchObject({ kind, silent: true });
    expect(first!.dueOn <= TODAY).toBe(true);
    expect(duties.filter((line) => line.silent)).toHaveLength(1);
    if (kind !== "check_in") expect(duties.some((line) => line.kind === "check_in")).toBe(false);
  });

  it("이미 오늘 할 일이 있으면 새로 만들지 않고 그 일을 올린다", () => {
    const { duties, first } = one({ ...talked(9), journeys: [guided("2026-12-07")] });
    expect(duties).toHaveLength(1);
    expect(first).toMatchObject({ kind: "answer", silent: true });
  });

  it("고객에게 연락하지 않는 일만 있으면 안부 전화를 더한다", () => {
    const { duties, first } = one({ ...talked(9), plans: [{ id: "n1", name: "계획", madeOn: ago(9), version: 1 }] });
    expect(duties.map((line) => line.kind).sort()).toEqual(["check_in", "plan"]);
    expect(first).toMatchObject({ kind: "check_in" });
  });

  it("담당이 없는 고객은 담당 정하기를 올린다", () => {
    const { place, first, duties } = one({ customer: { ownerName: null, ownerHasAccount: false } });
    expect(place).toMatchObject({ place: "silent", ownerName: null });
    expect(first).toMatchObject({ kind: "owner", silent: true });
    expect(duties.some((line) => line.kind === "check_in")).toBe(false);
  });

  it.each(["later", "dropped"])("담당 정하기를 뒤로 넘겨도(%s) 끊긴 고객이면 오늘 나온다", (state) => {
    const marks = [mark({ key: "owner||1", state, until: state === "later" ? "2027-01-20" : null, on: ago(1) })];
    expect(one({ customer: { ownerName: null, ownerHasAccount: false }, marks }).first).toMatchObject({ kind: "owner", dueOn: TODAY, silent: true });
  });

  it("앞당긴 줄은 고객 한 곳만 다시 읽어도 번호 · 판 · 날짜가 같다", () => {
    const over: Over = { ...talked(9), journeys: [guided("2026-12-22")] };
    const many = buildAll([customerFacts({ customer: { key: "c0" } }), customerFacts(over)]).duties.find((line) => line.customerKey === "c1");
    // 목록의 자리(담당의 첫 일인지)는 함께 있는 고객에 따라 달라진다.
    expect({ ...many, first: undefined }).toEqual({ ...one(over).first, first: undefined });
  });
});

describe("미루지 않는다", () => {
  const many = (over: Over, count: number) =>
    Array.from({ length: count }, (_, n) => customerFacts({ ...over, customer: { key: `m${String(n).padStart(2, "0")}`, ...over.customer } }));

  it.each<[string, Over]>([
    ["안부 전화", talked(40)],
    ["한 번도 연락하지 않은 고객의 첫 전화", { customer: { startedOn: "2026-10-01", assignedAt: null } }],
    ["서류 부탁", { ...talked(40), callDocs: [{ key: "docs:a", name: "등본", calledOn: ago(40), got: false }] }],
  ])("한 담당에게 30곳이 끊겨도 하나도 뒤로 미루지 않는다 — %s", (_, over) => {
    const { duties, places } = buildAll(many(over, 30));
    expect(places!.filter((row) => row.place === "silent")).toHaveLength(30);
    const raised = duties.filter((line) => line.silent);
    expect(new Set(raised.map((line) => line.customerKey)).size).toBe(30);
    expect(raised.every((line) => line.dueOn <= TODAY)).toBe(true);
    // 고객과 정한 날이 아니라 늦은 일로 세지 않는다.
    expect(raised.every((line) => line.backlog === true)).toBe(true);
  });

  it("경보가 켜진 고객은 고객과 정한 날이 있어도 전화가 뒤로 밀리지 않는다", () => {
    const alarm = { days: 14, on: "2026-12-19" };
    const far = [promise({ madeOn: "2026-12-05", dueOn: "2027-01-20" })];
    // 우리 글만 있는 고객 — 첫 전화를 뒤로 넘겨도 경보 전화가 나온다.
    const wroteOnly = one({
      contacts: { firstOn: "2026-12-05", lastOn: "2026-12-05", talkedOn: null },
      alarm,
      promises: far,
      marks: [mark({ key: "first_contact||1", state: "later", until: "2026-12-30", on: ago(1), wrote: "delay" })],
    });
    expect(wroteOnly.duties.find((line) => line.kind === "check_in")).toMatchObject({ dueOn: "2026-12-19", facts: { days: 14, lastOn: null } });

    const { duties } = buildAll(many({ customer: { startedOn: "2026-10-01", assignedAt: null }, alarm, promises: far }, 12));
    const calls = duties.filter((line) => line.kind === "first_contact");
    expect(calls).toHaveLength(12);
    expect(calls.every((line) => line.dueOn <= TODAY)).toBe(true);
  });

  it("끊긴 고객의 할 일은 늦은 약속 바로 뒤에 온다", () => {
    const late = customerFacts({
      customer: { key: "a1" },
      contacts: { firstOn: ago(20), lastOn: ago(20), talkedOn: ago(2) },
      promises: [promise({ madeOn: ago(20), dueOn: ago(15) })],
    });
    const { duties } = buildAll([late, customerFacts(talked(8))]);
    expect(duties).toHaveLength(2);
    expect(duties[0]).toMatchObject({ customerKey: "a1", section: "first" });
    expect(duties[1]).toMatchObject({ customerKey: "c1", silent: true, section: "quiet" });
  });
});

describe("결과를 저장한 뒤", () => {
  it("다음 할 일도 날짜도 없이 끝내면 7일 뒤 안부 전화가 생긴다", () => {
    const saved = { ...talked(20), contacts: { firstOn: "2026-10-01", lastOn: ago(20), talkedOn: TODAY }, marks: [mark({ key: "check_in||1", on: TODAY })] };
    expect(one(saved)).toMatchObject({
      place: { place: "dated", nextOn: addDays(TODAY, 7) },
      duties: [{ kind: "check_in", dueOn: addDays(TODAY, 7) }],
    });
    expect(one(saved, addDays(TODAY, 7)).place).toMatchObject({ place: "silent", days: 7 });
  });

  it.each(["check_in||1", "promise|m:p9|1", "promise:p9", "first_contact||1"])("고객과 이야기한 일을 끝냈다고 적은 날도 센다 — %s", (key) => {
    expect(one({ ...talked(20), marks: [mark({ key, on: ago(2) })] }).place).toMatchObject({ place: "dated", nextOn: addDays(TODAY, 5) });
    // 전화를 안 받았다고 적은 것과 「안 함」은 이야기한 것이 아니다.
    expect(one({ ...talked(20), marks: [mark({ key, on: ago(2), missed: true })] }).place).toMatchObject({ place: "silent", days: 20 });
    expect(one({ ...talked(20), marks: [mark({ key, on: ago(2), state: "dropped" })] }).place).toMatchObject({ place: "silent", days: 20 });
  });

  it("서류를 부탁만 한 날은 주고받은 날이 아니다", () => {
    expect(one({ ...talked(20), marks: [mark({ key: "docs||1", on: ago(2) })] }).place).toMatchObject({ place: "silent", days: 20 });
  });

  it("이야기했다고 보는 표시는 모두 실제로 쓰는 이름이다", () => {
    const names = new Set(DUTY_KINDS.map((kind) => kind.markAs ?? kind.kind));
    expect([...TALK_MARK_KINDS].filter((name) => !names.has(name))).toEqual([]);
  });
});

describe("빠짐 대조", () => {
  const LAST: CustomerFacts["contacts"][] = [
    { firstOn: null, lastOn: null },
    { firstOn: "2026-12-02", lastOn: "2026-12-18" },
    { firstOn: "2026-12-02", lastOn: "2026-12-16" },
    { firstOn: "2026-12-02", lastOn: "2026-12-22", talkedOn: null },
    { firstOn: null, lastOn: null, talkedOn: null, noRecord: true },
    null,
  ];
  const PROMISES = [[], [promise({ dueOn: addDays(TODAY, 30) })], [promise({ dueOn: addDays(TODAY, 1), retry: true })]];
  const mixed = everyState().map((facts, n) => ({ ...facts, contacts: LAST[Math.floor(n / 7) % LAST.length]!, promises: PROMISES[n % 3]! }));
  /** 다른 일 없이 AI 가 정책을 확인하고 있는 고객. */
  const checking = [6, 7].map((days) => customerFacts({ customer: { key: `checking-${days}` }, ...talked(days), journeys: [journey({ fit: "reading" })] }));
  const all: CustomerFacts[] = [...mixed, ...checking];
  const { duties, places = [] } = buildAll(all);
  const open = all.filter(({ customer }) => !customer.finished);
  const byKey = new Map(places.map((row) => [row.customerKey, row]));

  it("맡은 고객은 모두 한 묶음에만 들어가고, 담당마다 합이 맡은 고객 수와 같다", () => {
    expect(places).toHaveLength(open.length);
    expect(byKey.size).toBe(open.length);
    const count = (rows: readonly { ownerName: string | null }[]) => {
      const by = new Map<string, number>();
      for (const { ownerName } of rows) by.set(ownerName ?? "", (by.get(ownerName ?? "") ?? 0) + 1);
      return Object.fromEntries([...by].sort());
    };
    const held = open.map(({ customer }) => ({
      ownerName: customer.external ? customer.external.reviewerName : customer.ownerHasAccount ? customer.ownerName : null,
    }));
    const groups: DutyPlace["place"][] = ["silent", "today", "dated", "checking"];
    expect(count(groups.flatMap((place) => places.filter((row) => row.place === place)))).toEqual(count(held));
  });

  it("끊긴 고객에게는 오늘 할 일이 꼭 하나 있다", () => {
    const lines = new Map(duties.map((line) => [line.id, line]));
    const wrong = places.filter((row) => {
      if (row.place !== "silent" || row.why === "unread") return false;
      const line = row.dutyId === null ? undefined : lines.get(row.dutyId);
      return !line?.silent || line.dueOn > TODAY || line.customerKey !== row.customerKey;
    });
    expect(wrong).toEqual([]);
  });

  it("7일이 지난 고객은 고객과 정한 앞날이 있을 때만 다른 묶음에 든다", () => {
    const wrong = open.filter(({ customer, contacts, promises, journeys }) => {
      if (contacts === null) return false;
      const since = contacts.talkedOn === undefined ? contacts.lastOn : contacts.talkedOn;
      const quiet = addDays(since ?? "2026-12-01", 7) <= TODAY;
      const agreed = promises!.some((one) => !one.retry) || journeys!.some((row) => row.followUpOn !== null && row.wait === null);
      return (byKey.get(customer.key)!.place === "silent") !== (quiet && !agreed);
    });
    expect(wrong.map(({ customer }) => byKey.get(customer.key))).toEqual([]);
  });

  it("시험 자료에 네 묶음이 모두 들어 있다", () => {
    expect([...new Set(places.map((row) => row.place))].sort()).toEqual(["checking", "dated", "silent", "today"]);
  });
});
