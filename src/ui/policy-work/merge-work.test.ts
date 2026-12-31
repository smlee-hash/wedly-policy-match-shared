// 한 고객만 다시 읽은 답을 앞 답에 끼우는 셈 — 그 고객 것만 갈아 끼우고, 정책 번호는 새 자리로 옮긴다.
import { describe, expect, it } from "vitest";
import { CLOCK, everyState, journey, outcome, TODAY } from "../../serve/policy-duty/every-state.fixture";
import { DUTY_LIMITS } from "../../serve/policy-duty/limits";
import { buildDuties } from "../../serve/policy-duty/rules";
import type { DutyDone } from "../../serve/policy-work/duty";
import { mergeWork, partialKeys } from "./merge-work";
import { company, duties, duty, policy, work, workCase } from "./work.fixture";

const done = (id: string, customerKey: string): DutyDone => ({
  id,
  kind: "first_contact",
  customerKey,
  companyName: customerKey,
  ownerName: "김담당",
  bucketKey: null,
  againOn: null,
  at: "2026-12-24T00:00:00.000Z",
  undo: null,
});
const failure = (customerKey: string, part = "case") => ({ customerKey, companyName: customerKey, part });
const merged = (...args: Parameters<typeof mergeWork>) => {
  const result = mergeWork(...args);
  if (!result) throw new Error("합칠 수 있어야 합니다.");
  return result;
};

describe("mergeWork — 바꿀 고객", () => {
  it("그 고객만 제자리에서 바꾸고, 다른 고객은 part 에 무엇이 있어도 앞의 것을 둔다", () => {
    const prev = work();
    const part = work({ companies: [company("c1", "가나다식품", "박담당", { version: 2 }), company("c2", "딴이름", "딴담당")] });

    const result = merged(prev, part, ["c1"]);

    expect(result.companies.map((c) => [c.customerKey, c.companyName, c.owner])).toEqual([
      ["c1", "가나다식품", "박담당"],
      ["c2", "라마바테크", "이담당"],
    ]);
  });

  it("part 에 없으면 빼고(담당이 바뀌어 내 목록에서 나감), 새로 생겼으면 뒤에 붙인다", () => {
    const gone = merged(work(), work({ companies: [] }), ["c1"]);
    expect(gone.companies.map((c) => c.customerKey)).toEqual(["c2"]);

    const added = merged(work(), work({ companies: [company("c3", "새상사", "김담당")] }), ["c3"]);
    expect(added.companies.map((c) => c.customerKey)).toEqual(["c1", "c2", "c3"]);
  });

  it("다른 열쇠(별칭)로 불러도 그 고객이고, 줄은 본 열쇠로 갈아 끼운다", () => {
    const prev = work({
      companies: [company("b:1", "가나다식품", "김담당", { aliases: ["m:1"] })],
      duties: duties([duty("old", { customerKey: "b:1" })]),
    });
    const part = work({
      companies: [company("b:1", "가나다식품", "김담당", { aliases: ["m:1"], version: 2 })],
      duties: duties([duty("new", { customerKey: "b:1" })]),
    });

    const result = merged(prev, part, ["m:1"]);

    expect(result.companies[0]!.version).toBe(2);
    expect(result.duties!.duties.map((line) => line.id)).toEqual(["new"]);
  });
});

describe("mergeWork — 목록", () => {
  const prev = work({
    cases: [workCase("c1", "p1", 2, "guided"), workCase("c2", "p1", 2, "guided")],
    duties: duties([duty("a1"), duty("b1", { customerKey: "c2" }), duty("call", { customerKey: "" })], {
      doneToday: [done("d-old", "c1"), done("d-c2", "c2")],
      failed: [failure("c1"), failure("c2"), failure("")],
      noDuty: ["c1", "c2"],
      noOwner: ["c1"],
      notJudged: ["c2"],
      finished: ["c1"],
      checking: [{ customerKey: "c1", ownerName: "김담당" }],
      places: [
        { customerKey: "c1", companyName: "가나다식품", ownerName: "김담당", place: "today", why: null, since: null, days: null, nextOn: null, dutyId: "a1" },
        { customerKey: "c2", companyName: "라마바테크", ownerName: "이담당", place: "dated", why: null, since: null, days: null, nextOn: "2026-12-28", dutyId: "b1" },
      ],
      stages: { c1: "assigned", c2: "docs" },
    }),
    failed: [failure("c1"), failure("c2"), failure("")],
  });
  const part = work({
    companies: [company("c1", "가나다식품", "김담당")],
    cases: [workCase("c1", "p1", 3, "applied")],
    duties: duties([duty("a2"), duty("딴 통화", { customerKey: "" })], {
      doneToday: [done("d-new", "c1")],
      noDuty: [],
      notJudged: ["c1"],
      finished: [],
      stages: { c1: "review" },
    }),
  });
  const result = merged(prev, part, ["c1"]);

  it("건 · 할 일 · 끝낸 일은 그 고객 것만 갈아 끼우고, 어느 고객인지 모르는 줄은 앞의 것을 둔다", () => {
    expect(result.cases.map((c) => [c.id, c.stage])).toEqual([
      ["c1|p1", 3],
      ["c2|p1", 2],
    ]);
    expect(result.duties!.duties.map((line) => line.id)).toEqual(["a2", "b1", "call"]);
    expect(result.duties!.doneToday.map((row) => row.id)).toEqual(["d-new", "d-c2"]);
  });

  it("못 읽은 곳 · 열쇠 목록 · 묶음 · 단계도 그 고객 것만 바꾼다", () => {
    expect(result.failed.map((row) => row.customerKey)).toEqual(["c2", ""]);
    expect(result.duties!.failed.map((row) => row.customerKey)).toEqual(["c2", ""]);
    expect(result.duties!.noDuty).toEqual(["c2"]);
    expect(result.duties!.noOwner).toEqual([]);
    expect(result.duties!.notJudged).toEqual(["c2", "c1"]);
    expect(result.duties!.finished).toEqual([]);
    expect(result.duties!.checking).toEqual([]);
    expect(result.duties!.places!.map((row) => row.customerKey)).toEqual(["c2"]);
    expect(result.duties!.stages).toEqual({ c1: "review", c2: "docs" });
  });

  it("없던 칸은 없는 채로 둔다", () => {
    const plain = merged(work(), work(), ["c1"]).duties!;
    for (const key of ["finished", "places", "stages", "steps", "days"]) expect(Object.keys(plain)).not.toContain(key);
  });
});

describe("mergeWork — 담당의 일 전체를 놓고 정하는 차례", () => {
  const NOBODY = { calls: [], promises: [], doneToday: [], marks: [] };
  const states = everyState();
  const read = (customers: typeof states) => work({ today: TODAY, companies: [], duties: buildDuties({ customers, loose: NOBODY }, CLOCK) });
  /** 여러 모양의 고객을 고르게 뽑아 한 화면만큼 모은다. */
  const picked = (from: number) => states.filter((_, at) => at % 251 === from);
  /** 같은 날 할 일이 둘이면 어느 이름이 와도 맞다 — 그날의 이름을 모두 적는다. `quietOn` 은 합칠 때만 쓴다. */
  const spotsOf = ({ places, duties: lines }: NonNullable<ReturnType<typeof read>["duties"]>) =>
    places!.map(({ next, ...row }) => {
      const kinds = lines.filter((line) => next?.exact && line.customerKey === row.customerKey && line.dueOn === next.on).map((line) => line.kind);
      if (kinds.length > 0) expect(kinds).toContain(next!.kind);
      return { ...row, quietOn: undefined, next: kinds.length > 0 ? { on: next!.on, kinds: kinds.sort() } : next };
    });

  it.each([0, 97, 180])("아무것도 안 바뀐 고객을 다시 읽어 끼우면 전체를 읽은 답과 같다 — %i", (from) => {
    const customers = picked(from);
    const prev = read(customers);
    const all = prev.duties!;
    expect(all.duties.filter((line) => line.movedFrom !== null).length).toBeGreaterThan(20);
    for (const one of customers) {
      const got = merged(prev, read([one]), [one.customer.key]).duties!;
      expect(got.duties).toEqual(all.duties);
      expect(spotsOf(got)).toEqual(spotsOf(all));
      expect(got.steps).toEqual(all.steps);
    }
  });

  it.each([
    ["나중에 하기", false],
    ["미뤘는데 못 지킴", true],
  ])("앞날로 미뤘던 일을 되돌린 고객을 끼우면 그 일이 오늘로 돌아온다 — %s", (_name, missed) => {
    let tried = 0;
    for (const from of [0, 97, 180]) {
      const customers = picked(from);
      const undone = read(customers).duties!.duties;
      for (const line of undone.filter((one) => one.section && one.backlog && !one.silent).slice(0, 10)) {
        const mark = { key: line.markKey, state: "later" as const, on: TODAY, until: "2026-12-29", missed, at: CLOCK.now.getTime(), version: 1 };
        const only = customers.filter((one) => one.customer.key === line.customerKey);
        const put = read(customers.map((one) => (only.includes(one) ? { ...one, marks: [...(one.marks ?? []), mark] } : one)));
        const moved = put.duties!.duties.find((one) => one.id === line.id);
        if (!moved || moved.dueOn <= TODAY || moved.movedFrom === null) continue;
        tried += 1;
        const back = merged(put, read(only), [line.customerKey]).duties!.duties.find((one) => one.id === line.id);
        expect({ dueOn: back?.dueOn, today: Boolean(back?.section) }).toEqual({ dueOn: line.dueOn, today: true });
      }
    }
    expect(tried).toBeGreaterThan(5);
  });

  it.each(["2026-12-22", TODAY, "2026-12-24"])("하루 몫에서 밀린 일이 있는 고객의 입금 확인 단계는 전체를 읽은 것과 같은 일을 가리킨다 — 기한 %s", (dueOn) => {
    const late = everyState().find((one) => {
      const lines = read([one]).duties!.duties;
      return lines.some((line) => line.kind === "basics" && line.backlog) && lines.filter((line) => line.dueOn <= TODAY).length === 1;
    })!;
    const named = (key: string, over = {}) => ({ ...late, ...over, customer: { ...late.customer, key, name: key } });
    const owing = named("z1", {
      journeys: [journey({ stage: "applied", appliedAt: new Date("2026-12-02T00:00:00.000Z"), decision: "go" })],
      outcomes: [outcome({ stage: "received", bucketKey: "b1", attempt: 1, selectedOn: "2026-12-05", receivedOn: "2026-12-10" })],
      claims: [{ id: "cl1", name: "성장 자금", claimedOn: "2026-12-11", since: "2026-12-11", dueOn, paidOn: null, version: 1, outcomeId: "o1" }],
    });
    const prev = read([...["a1", "a2", "a3", "a4", "a5", "a6"].map((key) => named(key)), owing]);
    expect(prev.duties!.duties.find((line) => line.customerKey === "z1" && line.kind === "basics")?.movedFrom).toBe("2026-12-09");
    const stepsOf = ({ duties: got }: typeof prev) => got!.steps!.filter((row) => row.customerKey === "z1").map((row) => [row.step, row.dutyId]);
    expect(stepsOf(merged(prev, read([owing]), ["z1"]))).toEqual(stepsOf(prev));
  });

  it("끝낸 고객이 비운 「가장 먼저」 자리는 다음 일이 채우고, 담당마다 첫 일은 하나다", () => {
    const customers = picked(0);
    const prev = read(customers);
    const top = prev.duties!.duties.find((line) => line.section === "first" && line.first)!;
    const lines = merged(prev, work({ today: TODAY, companies: [], duties: duties([]) }), [top.customerKey]).duties!.duties;

    const rest = read(customers.filter((one) => one.customer.key !== top.customerKey)).duties!.duties;
    const shown = (list: typeof lines) => list.filter((line) => line.section && line.ownerName === top.ownerName && line.ownerRole === top.ownerRole);
    expect(shown(lines).filter((line) => line.first)).toHaveLength(1);
    expect(shown(lines).filter((line) => line.section === "first").length).toBeLessThanOrEqual(DUTY_LIMITS.firstMax);
    expect(shown(lines)[0]!.id).toBe(shown(rest)[0]!.id);
  });
});

describe("mergeWork — 정책과 번호", () => {
  it("정책은 열쇠로 합쳐 마감 순으로 다시 줄 세우고, 손대지 않은 번호를 새 자리로 옮긴다", () => {
    const prev = work({
      policies: [policy("p1", { applyEnd: "2027-01-01" }), policy("p2", { applyEnd: "2027-03-01" }), policy("p3")],
      waiting: { c1: { ready: [0], materials: [] }, c2: { ready: [1], materials: [2] } },
    });
    const part = work({
      policies: [policy("p0", { applyEnd: "2026-12-30" }), policy("p2", { applyEnd: "2027-03-01", title: "새 이름" })],
      waiting: { c1: { ready: [0], materials: [1] } },
    });

    const result = merged(prev, part, ["c1"]);

    // p1 은 이제 아무도 가리키지 않아 뺀다 — 새로 읽은 전체에도 없다.
    expect(result.policies.map((p) => [p.bucketKey, p.title])).toEqual([
      ["p0", "정책 p0"],
      ["p2", "새 이름"],
      ["p3", "정책 p3"],
    ]);
    expect(result.waiting).toEqual({ c1: { ready: [0], materials: [1] }, c2: { ready: [1], materials: [2] } });
  });

  it("그 고객의 손대지 않은 정책이 없어졌으면 그 칸을 뺀다", () => {
    const prev = work({ policies: [policy("p1")], waiting: { c1: { ready: [0], materials: [] } } });

    expect(merged(prev, work(), ["c1"])).toMatchObject({ policies: [], waiting: {} });
  });

  it("안 맞는 수는 그 고객만 바꾸고 정책마다의 수는 앞의 값을 두며, 읽는 중인 정책은 합친다", () => {
    const prev = work({
      noFits: { companies: { c1: 3, c2: 1 }, policies: { p1: { 김담당: 1 } } },
      reading: [{ bucketKey: "r1", title: "하나" }],
    });
    const part = work({
      readAt: "2026-12-24T01:00:00.000Z",
      noFits: { companies: {}, policies: { p9: { 김담당: 1 } } },
      reading: [{ bucketKey: "r2", title: "둘" }],
    });

    const result = merged(prev, part, ["c1"]);

    expect(result.noFits).toEqual({ companies: { c2: 1 }, policies: { p1: { 김담당: 1 } } });
    expect(result.reading.map((p) => p.bucketKey)).toEqual(["r1", "r2"]);
    expect(result.readAt).toBe("2026-12-24T01:00:00.000Z");
  });
});

describe("mergeWork — 합치지 않는 때", () => {
  it.each([
    ["날이 바뀐 답", work(), work({ today: "2026-12-25" })],
    ["앞 답에 할 일이 없음", work({ duties: null }), work()],
    ["새 답에서 할 일을 못 읽음", work(), work({ duties: null })],
  ])("%s이면 null — 전체를 다시 읽는다", (_name, prev, part) => {
    expect(mergeWork(prev, part, ["c1"])).toBeNull();
  });
});

describe("partialKeys — reload 에 넘어온 값", () => {
  it.each([
    ["열쇠 하나", "c1", ["c1"]],
    ["열쇠 여럿(같은 것은 한 번)", ["c1", "c2", "c1"], ["c1", "c2"]],
    ["20개", Array.from({ length: 20 }, (_, at) => `c${at}`), Array.from({ length: 20 }, (_, at) => `c${at}`)],
  ])("%s는 부분만 읽는다", (_name, input, keys) => {
    expect(partialKeys(input)).toEqual(keys);
  });

  it.each([
    ["없음", undefined],
    ["빈 글자", ""],
    ["빈 목록", []],
    ["빈 글자가 섞임", ["c1", ""]],
    ["21개", Array.from({ length: 21 }, (_, at) => `c${at}`)],
    ["누른 이벤트", { type: "click", preventDefault: () => {} }],
  ])("%s이면 null — 전체를 읽는다", (_name, input) => {
    expect(partialKeys(input)).toBeNull();
  });
});
