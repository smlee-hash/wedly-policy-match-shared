import { describe, expect, it } from "vitest";
import {
  afterSaved,
  askDuty,
  companyRows,
  dutyBefore,
  managerGaps,
  nextDuty,
  policyRows,
  tabCounts,
  todayGroups,
  workIndex,
  type TodayGroups,
} from "./work-rows";
import { signalCounts, type WorkSignal, type WorkSignals } from "./work-signals";
import { TODAY, company, duties, duty, policy, state, work, workCase } from "./work.fixture";

const groupsOf = (lines: ReturnType<typeof duty>[], over = {}): TodayGroups => todayGroups(workIndex(work({ duties: duties(lines) })), state(over), TODAY)!;
const ids = (lines: { id: string }[]) => lines.map((line) => line.id);
const todayIds = (groups: TodayGroups) => groups.today.flatMap((g) => ids(g.lines));

describe("오늘 할 일 묶음", () => {
  it("기한만 보고 밀림 · 오늘 · 다음 7일로 나누고, 7일보다 뒤는 미룬 일만 아직 차례 아님에 둔다", () => {
    const groups = groupsOf([
      duty("late", { dueOn: "2026-12-23" }),
      duty("today"),
      duty("soon1", { dueOn: "2026-12-25" }),
      duty("soon7", { dueOn: "2026-12-31" }),
      duty("later", { dueOn: "2027-01-01" }),
      duty("moved", { dueOn: "2027-01-02", movedFrom: "2026-12-20" }),
    ]);
    expect(ids(groups.late)).toEqual(["late"]);
    expect(todayIds(groups)).toEqual(["today"]);
    expect(ids(groups.soon)).toEqual(["soon1", "soon7"]);
    expect(ids(groups.later)).toEqual(["moved"]);
  });

  it("밀림은 접수 마감이 3일 안인 줄이 마감 빠른 순으로 먼저, 그다음 오래 지난 순이다", () => {
    const groups = groupsOf([
      duty("old", { dueOn: "2026-12-01" }),
      duty("four-days", { dueOn: "2026-12-10", applyEnd: "2026-12-28" }),
      duty("closed", { dueOn: "2026-12-05", applyEnd: "2026-12-23" }),
      duty("in-three", { dueOn: "2026-12-22", applyEnd: "2026-12-27" }),
      duty("closes-today", { dueOn: "2026-12-23", applyEnd: TODAY }),
    ]);
    expect(ids(groups.late)).toEqual(["closes-today", "in-three", "old", "closed", "four-days"]);
  });

  it("돌아보기는 가장 오래 지났어도 밀림의 맨 뒤다", () => {
    const groups = groupsOf([duty("look", { kind: "look_back", group: "fill", dueOn: "2026-12-01" }), duty("call", { dueOn: "2026-12-23" })]);
    expect(ids(groups.late)).toEqual(["call", "look"]);
  });

  it("같은 날 밀린 일은 다섯 묶음 차례다", () => {
    const at = { dueOn: "2026-12-20" };
    expect(ids(groupsOf([duty("a", { ...at, group: "fill" }), duty("b", { ...at, group: "policy" })]).late)).toEqual(["b", "a"]);
  });

  it("오늘은 다섯 묶음 차례이고 빈 묶음은 없다", () => {
    const groups = groupsOf([
      duty("fill", { group: "fill" }),
      duty("contact", { group: "contact" }),
      duty("start", { group: "start" }),
      duty("policy", { group: "policy" }),
    ]);
    expect(groups.today.map((g) => g.group)).toEqual(["start", "policy", "contact", "fill"]);
  });

  it("묶음 안은 접수 마감 · 고객사 이름 · 열쇠 차례이고 받은 순서에 흔들리지 않는다", () => {
    const lines = [
      duty("b", { companyName: "라마바테크" }),
      duty("a2", { companyName: "가나다식품" }),
      duty("a1", { companyName: "가나다식품" }),
      duty("closing", { companyName: "하늘상사", applyEnd: "2026-12-30" }),
    ];
    expect(todayIds(groupsOf(lines))).toEqual(["closing", "a1", "a2", "b"]);
    expect(todayIds(groupsOf([...lines].reverse()))).toEqual(["closing", "a1", "a2", "b"]);
  });

  it("담당은 할 사람으로 거르고 찾는 말은 빈칸 · 대소문자를 보지 않고 고객사와 정책 이름을 본다", () => {
    const lines = [
      duty("mine"),
      duty("theirs", { ownerName: "이담당", companyName: "라마바 Tech" }),
      duty("by-policy", { ownerName: null, policyTitle: "수출 바우처" }),
    ];
    expect(todayIds(groupsOf(lines, { owner: "이담당" }))).toEqual(["theirs"]);
    expect(todayIds(groupsOf(lines, { q: "라마바tech" }))).toEqual(["theirs"]);
    expect(todayIds(groupsOf(lines, { q: "수출바우처" }))).toEqual(["by-policy"]);
  });

  it("오늘 끝낸 것에는 아직 오늘 할 일에 남은 줄을 넣지 않고 담당을 따라 거른다", () => {
    const done = (id: string, ownerName: string | null) => ({ id, kind: "docs", customerKey: "c1", companyName: "가나다식품", ownerName, bucketKey: null, at: `${TODAY}T01:00:00.000Z` });
    const index = workIndex(
      work({
        duties: duties([duty("still"), duty("moved", { dueOn: "2026-12-28" })], {
          doneToday: [done("still", "김담당"), done("moved", "김담당"), done("gone", "이담당"), done("admin", null)],
        }),
      }),
    );
    expect(ids(todayGroups(index, state(), TODAY)!.done)).toEqual(["moved", "gone", "admin"]);
    expect(ids(todayGroups(index, state({ owner: "이담당" }), TODAY)!.done)).toEqual(["gone"]);
  });

  it("지금 할 일은 밀림의 첫 줄, 없으면 오늘의 첫 줄이고 저장하면 다음 줄로 넘어간다", () => {
    const groups = groupsOf([duty("l", { dueOn: "2026-12-20" }), duty("t1"), duty("t2"), duty("s", { dueOn: "2026-12-26" })]);
    expect(nextDuty(groups)?.id).toBe("l");
    expect(nextDuty(groupsOf([duty("t1")]))?.id).toBe("t1");
    expect(nextDuty(groupsOf([]))).toBeNull();
    expect(afterSaved(groups, "t1")).toMatchObject({ next: { id: "t2" }, left: 2 });
    expect(afterSaved(groups, "t2")).toMatchObject({ next: { id: "l" }, left: 2 });
    expect(afterSaved(groups, "s")).toMatchObject({ next: { id: "l" }, left: 3 });
    expect(afterSaved(groupsOf([duty("t1")]), "t1")).toEqual({ next: null, left: 0 });
  });
});

describe("어느 고객의 통화인지 모르는 줄", () => {
  const data = work({
    policies: [policy("p1")],
    duties: duties([duty("call", { kind: "call_note", group: "fill", customerKey: "", companyName: "" })], {
      noDuty: [""],
      noOwner: [""],
      notJudged: [""],
    }),
  });
  const index = workIndex(data);

  it("오늘 할 일에는 나오고 고객사 · 정책 목록과 고객 수에는 들어가지 않는다", () => {
    expect(todayIds(todayGroups(index, state(), TODAY)!)).toEqual(["call"]);
    expect(companyRows(index, state()).map((r) => [r.company.customerKey, r.dutyCount, r.next])).toEqual([
      ["c1", 0, null],
      ["c2", 0, null],
    ]);
    expect(policyRows(index, state(), TODAY)[0]!.rows[0]!.reach.all).toBe(0);
    expect(managerGaps(data)).toEqual({ noDuty: 0, noOwner: 0, notJudged: 0, reading: 0 });
  });
});

describe("고객사 줄", () => {
  const data = work({
    policies: [policy("p1"), policy("p2", { title: "수출 바우처" }), policy("p3"), policy("p4")],
    cases: [
      workCase("c1", "p1", 2, "found", { fit: "need-materials" }),
      workCase("c1", "p2", 3, "guided", { fit: "need-materials" }),
      workCase("c1", "p3", 6, "declined"),
    ],
    waiting: { c1: { ready: [3], materials: [] } },
    duties: duties([duty("far", { dueOn: "2027-01-10" }), duty("near", { dueOn: "2026-12-26" })]),
  });
  const index = workIndex(data);
  const [first, second] = companyRows(index, state());

  it("할 일 수 · 가장 급한 할 일 · 단계별 건수를 낸다", () => {
    expect(first).toMatchObject({ unread: false, dutyCount: 2, next: { id: "near" } });
    expect(first!.stageCounts).toEqual({ 1: 1, 2: 1, 3: 1, 4: 0, 5: 0, 6: 1 });
    expect(second).toMatchObject({ dutyCount: 0, next: null, openCaseId: null });
  });

  it("자료를 받아야 정해지는 건은 안내 전까지만 맞는 수에서 뺀다", () => {
    expect(first).toMatchObject({ fits: 3, toGuide: 1, materials: 1 });
  });

  it("처음 열 건은 끝나지 않은 건 가운데 가장 뒤 단계, 모두 끝났으면 첫 건이다", () => {
    expect(first!.openCaseId).toBe("c1|p2");
    const ended = workIndex(work({ cases: [workCase("c1", "p1", 6, "declined"), workCase("c1", "p2", 6, "unknown")] }));
    expect(companyRows(ended, state())[0]!.openCaseId).toBe("c1|p1");
  });

  it("정책 이름으로 찾으면 그 정책에 맞는 고객사가 남는다", () => {
    expect(companyRows(index, state({ q: "바우처" })).map((r) => r.company.customerKey)).toEqual(["c1"]);
  });

  it("읽지 못한 고객은 표시한다", () => {
    const failed = workIndex(work({ failed: [{ customerKey: "c2", companyName: "라마바테크", part: "contacts" }] }));
    expect(companyRows(failed, state()).map((r) => r.unread)).toEqual([false, true]);
  });
});

describe("신호와 거르기", () => {
  const signal = (over: Partial<WorkSignal> = {}): WorkSignal => ({ level: "ok", reason: "", quick: [], workTypes: [], done: false, complaint: null, ...over });
  const signals: WorkSignals = {
    byCustomer: { c1: signal({ level: "risk", quick: ["cut"], workTypes: ["fund"] }), c2: signal({ quick: ["late"] }), c3: signal({ level: "check", done: true }) },
    quicks: [
      { value: "cut", label: "연락 끊김" },
      { value: "late", label: "팔로업 지연" },
      { value: "claim", label: "고객 신고" },
    ],
    workTypes: [{ value: "fund", label: "정책자금" }],
  };
  const index = workIndex(work({ companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당"), company("c3", "사아자상사", "김담당")] }));
  const shown = (over = {}) => companyRows(index, state(over), signals).map((r) => r.company.customerKey);

  it("처음에는 진행 중인 고객사만, 완료를 고르면 끝난 고객사만 남는다", () => {
    expect(shown()).toEqual(["c1", "c2"]);
    expect(shown({ closed: true })).toEqual(["c3"]);
  });

  it("신호 · 빠른 거르기 · 업무 유형으로 거르고, 신호가 없는 앱에서는 거르지 않는다", () => {
    expect(shown({ signal: "risk" })).toEqual(["c1"]);
    expect(shown({ quick: "late" })).toEqual(["c2"]);
    expect(shown({ workType: "fund" })).toEqual(["c1"]);
    expect(companyRows(index, state({ signal: "risk" })).length).toBe(3);
  });

  it("신호 칸의 수는 찾는 말과 빠른 거르기로 바뀌지 않고, 0곳인 거르기는 걸어 두었을 때만 남는다", () => {
    expect(signalCounts(index, state({ q: "라마바", quick: "claim" }), signals)).toEqual({
      all: 2,
      levels: { ok: 1, check: 0, risk: 1 },
      quicks: [
        { value: "cut", label: "연락 끊김", count: 1 },
        { value: "late", label: "팔로업 지연", count: 1 },
        { value: "claim", label: "고객 신고", count: 0 },
      ],
    });
    expect(signalCounts(index, state({ owner: "김담당" }), signals)).toMatchObject({ all: 1, quicks: [{ value: "cut" }] });
  });
});

describe("먼저 할 고객 할 일", () => {
  const ask = (got: boolean) => ({ factKey: "biz", label: "사업자등록증", doc: "사업자등록증", ask: "", policyCount: 1, got });
  const waiting = workCase("c1", "p1", 1, "found", { fit: "need-materials" });
  const ready = workCase("c1", "p1", 1, "found");
  const index = (lines: ReturnType<typeof duty>[]) => workIndex(work({ policies: [policy("p1")], cases: [ready], duties: duties(lines) }));

  it("자료를 받아야 정해지는 건은 아직 못 받은 자료가 있는 할 일 가운데 가장 급한 것", () => {
    const lines = [
      duty("late", { kind: "docs", asks: [ask(false)], dueOn: "2026-12-30" }),
      duty("first", { kind: "docs", asks: [ask(false)], dueOn: "2026-12-28" }),
      duty("got", { kind: "docs", asks: [ask(true)], dueOn: "2026-12-24" }),
      duty("other", { kind: "docs", asks: [ask(false)], bucketKey: "p2", dueOn: "2026-12-24" }),
    ];
    expect(askDuty(index(lines), waiting)?.id).toBe("first");
    expect(askDuty(index(lines), ready)).toBeNull();
    expect(dutyBefore(index(lines), state(), waiting)?.id).toBe("first");
  });

  it("가장 급한 일이 정책 일이거나 「오늘 할 일」 목록에 없으면 보내지 않는다", () => {
    expect(dutyBefore(index([duty("d1")]), state(), ready)?.id).toBe("d1");
    expect(dutyBefore(index([duty("d1", { dueOn: "2026-12-28" }), duty("p", { bucketKey: "p1" })]), state(), ready)).toBeNull();
    expect(dutyBefore(index([duty("d1", { dueOn: "2027-01-15" })]), state(), ready)).toBeNull();
    expect(dutyBefore(index([duty("d1", { dueOn: "2027-01-15", movedFrom: TODAY })]), state(), ready)?.id).toBe("d1");
    expect(dutyBefore(index([duty("d1")]), state({ owner: "이담당" }), ready)).toBeNull();
    expect(dutyBefore(index([]), state(), ready)).toBeNull();
  });
});

describe("정책 줄", () => {
  const data = work({
    companies: [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당"), company("c3", "사아자상사", "김담당")],
    policies: [
      policy("soon", { applyEnd: "2026-12-26" }),
      policy("free", { applyEnd: "2026-12-31", supportType: "cashFree" }),
      policy("edu", { applyEnd: "2026-12-25", supportType: "nonCash" }),
      policy("later", { applyEnd: "2027-01-01" }),
      policy("always"),
      policy("gone", { gone: true }),
      policy("ended", { applyEnd: "2026-12-23", category: "무상지원금", supportType: "cashShared" }),
    ],
    cases: [
      workCase("c1", "soon", 3, "guided"),
      workCase("c2", "soon", 6, "won"),
      workCase("c3", "soon", 6, "declined"),
      workCase("c1", "later", 4, "go"),
      workCase("c2", "later", 5, "applied"),
      workCase("c3", "later", 2, "found", { fit: "need-materials" }),
    ],
  });
  const index = workIndex(data);
  const keys = (over = {}) => policyRows(index, state(over), TODAY).map((g) => [g.key, g.rows.map((r) => r.policy.bucketKey)]);
  const rowOf = (key: string) => policyRows(index, state(), TODAY).flatMap((g) => g.rows).find((r) => r.policy.bucketKey === key)!;

  it("네 묶음이고 자부담 없는 현금 지원이 먼저, 현금이 아닌 지원이 뒤다", () => {
    expect(keys()).toEqual([
      ["soon", ["free", "soon", "edu"]],
      ["later", ["later"]],
      ["always", ["always"]],
      ["closed", ["ended"]],
    ]);
  });

  it("종류는 분야 이름이나 무상지원금의 지원 형태로 거른다", () => {
    expect(keys({ policyKind: "무상지원금" })).toEqual([["closed", ["ended"]]]);
    expect(keys({ policyKind: "cashShared" })).toEqual([["closed", ["ended"]]]);
    expect(keys({ policyKind: "cashFree" })).toEqual([]);
  });

  it("안내한 기록이 없는 건은 안내함에 세지 않는다", () => {
    const skipped = workIndex(work({ policies: [policy("p1")], cases: [workCase("c1", "p1", 5, "applied", { blanks: [2, 3] })] }));
    expect(policyRows(skipped, state(), TODAY)[0]!.rows[0]!.reach).toEqual({ all: 1, told: 0, yes: 1, sent: 1, result: 0 });
  });

  it("다섯 칸은 신청하지 않고 끝난 건을 뒤의 셋에서 뺀다", () => {
    expect(rowOf("soon")).toMatchObject({ dDay: 2, reach: { all: 3, told: 3, yes: 1, sent: 1, result: 1 } });
    expect(rowOf("later")).toMatchObject({ reach: { all: 2, told: 2, yes: 2, sent: 1, result: 0 }, toGuide: 0, materials: 1 });
  });

  it("돌아보기 거르기는 끝났는데 돌아보기가 빈 건이 있는 정책만 남긴다", () => {
    expect(keys({ noReview: true })).toEqual([["soon", ["soon"]]]);
  });

  it("고객사 이름으로 찾으면 그 고객사에 맞는 정책이 남는다", () => {
    expect(keys({ q: "라마바" })).toEqual([
      ["soon", ["soon"]],
      ["later", ["later"]],
    ]);
  });
});

describe("탭 숫자", () => {
  const data = work({
    policies: [policy("p1", { title: "수출 바우처", applyEnd: "2026-12-30" }), policy("p2")],
    cases: [workCase("c1", "p1", 3, "guided")],
    duties: duties([
      duty("l", { dueOn: "2026-12-20" }),
      duty("t"),
      duty("s", { dueOn: "2026-12-28" }),
      duty("other", { ownerName: "이담당", customerKey: "c2", companyName: "라마바테크" }),
    ]),
  });
  const index = workIndex(data);
  const listed = (over: object) => {
    const s = state(over);
    const groups = todayGroups(index, s, TODAY)!;
    return {
      today: groups.late.length + todayIds(groups).length,
      company: companyRows(index, s).length,
      policy: policyRows(index, s, TODAY).reduce((sum, g) => sum + g.rows.length, 0),
    };
  };

  it("목록에 보이는 수와 같다", () => {
    for (const over of [{}, { owner: "김담당" }, { owner: "이담당" }]) expect(tabCounts(index, state(over), TODAY)).toEqual(listed(over));
    expect(tabCounts(index, state(), TODAY)).toEqual({ today: 3, company: 2, policy: 2 });
  });

  it("찾는 말은 목록 수만 바꾸고 오늘 할 일 딱지는 그대로다", () => {
    expect(tabCounts(index, state({ q: "라마바" }), TODAY)).toEqual({ today: 3, company: 1, policy: 0 });
    expect(listed({ q: "라마바" }).today).toBe(1);
  });
});

describe("읽기 실패와 빠짐", () => {
  it("할 일을 읽지 못하면 빈 목록이 아니라 읽지 못함이다", () => {
    const data = work({ duties: null, reading: [{ bucketKey: "p1", title: "정책 p1" }] });
    const index = workIndex(data);
    expect(todayGroups(index, state(), TODAY)).toBeNull();
    expect(tabCounts(index, state(), TODAY).today).toBeNull();
    expect(companyRows(index, state()).every((r) => r.unread)).toBe(true);
    expect(managerGaps(data)).toEqual({ noDuty: null, noOwner: null, notJudged: null, reading: 1 });
  });

  it("할 일 없는 고객 · 담당 없는 고객 · 판정 전 고객 · 다시 읽는 정책을 센다", () => {
    const data = work({
      duties: duties([], { noDuty: ["c1"], noOwner: ["c1", "c2"], notJudged: ["c2"] }),
      reading: [{ bucketKey: "p1", title: "정책 p1" }],
    });
    expect(managerGaps(data)).toEqual({ noDuty: 1, noOwner: 2, notJudged: 1, reading: 1 });
  });
});
