import { describe, expect, it } from "vitest";
import type { NeedAnswer, NeedDoc, PolicyAt } from "../../../serve/policy-duty/today-types";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkData } from "../../../serve/policy-work/types";
import { ownsCompany, workIndex } from "../work-rows";
import { company, duties, duty, policy, state, TODAY, work } from "../work.fixture";
import { calendarItems, customerLines, customerPage, guidePolicy, policyCustomers, policyLines, soonPolicies } from "./from-work";

const policyAt = (customerKey: string, bucketKey: string, over: Partial<PolicyAt> = {}): PolicyAt => ({
  customerKey, bucketKey, name: `정책 ${bucketKey}`, pays: "grant", amount: null, closeOn: null, answers: [], docs: [], owedOn: null,
  resultOn: null, reviewText: null, payText: null, fee: null, attempt: 1, step: "rules", ended: null, conds: 2, papers: 1, dutyId: null, prep: null,
  ...over,
});

const answer = (key: string): NeedAnswer => ({ key, name: `답 ${key}`, ask: "어느 나라에 파실 건가요?", more: null, why: "금액이 정해집니다" });

const doc = (key: string, got: boolean): NeedDoc => ({ key, name: `서류 ${key}`, got, source: "홈택스", how: ["로그인"], look: ["발급일"], tell: null, why: null, workdays: null });

const place = (customerKey: string, over: Partial<DutyPlace> = {}): DutyPlace => ({
  customerKey, companyName: customerKey === "c1" ? "가나다식품" : "라마바테크", ownerName: "김담당", place: "dated", why: null, since: null, days: null, nextOn: null, dutyId: null,
  ...over,
});

const indexOf = (over: Partial<WorkData> = {}) => workIndex(work(over));
const stepsOf = (steps: PolicyAt[]) => indexOf({ duties: duties([], { steps }) });
const failure = (customerKey: string) => ({ customerKey, companyName: "", part: "calls" });

describe("guidePolicy", () => {
  it("customers-18 정책 줄 값: 모자란 것은 물어볼 답이 앞, 못 받은 서류가 뒤다", () => {
    const at = policyAt("c1", "b1", {
      name: "수출바우처", pays: "hire", amount: "최대 720만 원", closeOn: "2026-12-31", step: "lacks", conds: 3, papers: 2, dutyId: "d1",
      prep: { startOn: "2026-12-26", docsWorkdays: 2, reviewWorkdays: 1, guessed: false, late: false },
      answers: [answer("a1")],
      docs: [doc("p1", true), doc("p2", false)],
    });
    expect(guidePolicy(at, "가나다식품")).toEqual({
      customerKey: "c1", customerName: "가나다식품", bucketKey: "b1", name: "수출바우처", amount: "최대 720만 원",
      close: "2026-12-31", closeNote: null, start: "2026-12-26", total: 5, allRead: true, step: 2, stepName: "모자란 것 받기", blocked: null, jobId: "d1",
      lacks: [
        { kind: "ask", id: "a1", short: "답 a1", name: "답 a1", why: "금액이 정해집니다", ask: { q: "어느 나라에 파실 건가요?", more: null, good: "답 들음", bad: null } },
        { kind: "paper", id: "p2", short: "서류 p2", name: "서류 p2", why: null, paper: { from: "홈택스", how: ["로그인"], look: ["발급일"] } },
      ],
    });
  });

  it("customers-18 조건이나 서류 수를 못 읽었으면 전체 수가 null 이고, 0개인 것과 다르다", () => {
    const unread = guidePolicy(policyAt("c1", "b1", { conds: null }), "가나다식품");
    expect([unread.total, unread.allRead, unread.amount, unread.start]).toEqual([null, false, null, null]);
    expect(guidePolicy(policyAt("c1", "b1", { papers: null }), "가나다식품").total).toBeNull();
    const none = guidePolicy(policyAt("c1", "b1", { conds: 0, papers: 0 }), "가나다식품");
    expect([none.total, none.allRead]).toEqual([0, true]);
  });

  it("policies-09 조건이 안 맞거나 접수가 끝난 건만 막힌 까닭을 적는다", () => {
    const blocked = (ended: PolicyAt["ended"]) => guidePolicy(policyAt("c1", "b1", { ended }), "가나다식품").blocked;
    expect([blocked("not_fit"), blocked("closed"), blocked("lost"), blocked(null)]).toEqual(["신청 조건이 맞지 않습니다.", "접수가 끝났습니다.", null, null]);
  });
});

describe("customerLines", () => {
  it("customers-04 줄마다 이름 · 업종 · 지금 단계 자리와 이름이 있고, 단계를 모르면 둘 다 null 이다", () => {
    const companies = [company("c1", "가나다식품", "김담당", { industry: "식품 제조" }), company("c2", "라마바테크", "이담당")];
    const lines = customerLines(indexOf({ companies, duties: duties([], { stages: { c1: "guide" } }) }), state(), TODAY);
    expect(lines.map((line) => [line.key, line.name, line.field, line.stage, line.stageName])).toEqual([
      ["c1", "가나다식품", "식품 제조", 4, "정책 안내"],
      ["c2", "라마바테크", null, null, null],
    ]);
  });

  it("customers-04 볼 수 있는 고객이 하나도 빠지지 않는다 — 찾는 말로는 거르지 않는다", () => {
    const companies = [company("c1", "가나다식품", "김담당"), company("c2", "라마바테크", "이담당"), company("c3", "사아자상사", "김담당"), company("c4", "차카타", "김담당", { checking: true })];
    const index = indexOf({ companies, duties: duties([duty("d1")], { failed: [failure("c3")] }) });
    const chosen = state({ owner: "김담당", q: "없는 말" });
    const seen = companies.filter((one) => ownsCompany(index, chosen, one.customerKey));
    const lines = customerLines(index, chosen, TODAY);
    expect(lines).toHaveLength(seen.length);
    expect(lines.map((line) => line.key)).toEqual(["c1", "c3", "c4"]);
    expect(customerLines(index, state(), TODAY)).toHaveLength(companies.length);
  });

  it("customers-07 오늘까지의 일이 있으면 그 일이고, places 가 가리키는 오늘 줄이 먼저다", () => {
    const lines = [duty("d1", { dueOn: "2026-12-23" }), duty("d2", { kind: "docs" }), duty("d3", { kind: "apply", dueOn: "2026-12-28" })];
    const first = (dutyId: string | null) => customerLines(indexOf({ duties: duties(lines, { places: [place("c1", { dutyId })] }) }), state(), TODAY)[0]!;
    expect(first("d2").today).toEqual({ jobId: "d2", title: "자료 받기" });
    expect(first("d2").next).toBeNull();
    expect(first(null).today).toEqual({ jobId: "d1", title: "첫 연락 하기" });
    expect(first("d3").today).toEqual({ jobId: "d1", title: "첫 연락 하기" });
  });

  it("customers-08 오늘 일이 없으면 가장 이른 앞날 일, 할 일이 없으면 places 의 다음 날이다", () => {
    const lines = [duty("d1", { kind: "apply", dueOn: "2026-12-31" }), duty("d2", { kind: "check_in", dueOn: "2026-12-28" })];
    const places = [place("c1", { nextOn: "2026-12-26" }), place("c2", { nextOn: "2027-01-04" })];
    const [a, b] = customerLines(indexOf({ duties: duties(lines, { places }) }), state(), TODAY);
    expect([a!.today, a!.next]).toEqual([null, { day: "2026-12-28", text: "안부 연락 하기" }]);
    expect([b!.today, b!.next]).toEqual([null, { day: "2027-01-04", text: "다시 연락하기" }]);
  });

  it("customers-09 아무 일도 없는 것과 할 일을 못 읽은 것을 가른다", () => {
    const read = (over: Partial<WorkData>) => customerLines(indexOf(over), state(), TODAY);
    expect(read({}).map((line) => [line.today, line.next, line.unread])).toEqual([
      [null, null, false],
      [null, null, false],
    ]);
    expect(read({ duties: null }).map((line) => line.unread)).toEqual([true, true]);
    expect(read({ failed: [failure("c2")] }).map((line) => line.unread)).toEqual([false, true]);
    expect(read({ duties: duties([], { failed: [failure("c1")] }) }).map((line) => line.unread)).toEqual([true, false]);
  });
});

describe("customerPage", () => {
  it("customers-13 직원 수는 모르면 null 이고, 담당 배정 · 인터뷰 단계는 인터뷰 전이다", () => {
    const companies = [company("c1", "가나다식품", "김담당", { employees: 0 }), company("c2", "라마바테크", "이담당")];
    const page = (key: string, stages: Record<string, "assigned" | "interview" | "guide">) =>
      customerPage(indexOf({ companies, duties: duties([], { stages }) }), key, TODAY, [])!;
    expect([page("c1", { c1: "interview" }).people, page("c1", { c1: "interview" }).beforeInterview]).toEqual([0, true]);
    expect(page("c1", { c1: "assigned" }).beforeInterview).toBe(true);
    expect([page("c2", { c2: "guide" }).people, page("c2", { c2: "guide" }).beforeInterview]).toEqual([null, false]);
    expect(page("c2", {}).beforeInterview).toBe(false);
  });

  it("customers-18 그 고객의 진행 중 정책만 마감이 가까운 차례이고, 마감 없는 것은 맨 뒤다", () => {
    const index = stepsOf([
      policyAt("c1", "b1"),
      policyAt("c1", "b2", { closeOn: "2027-01-10" }),
      policyAt("c1", "b3", { closeOn: "2026-12-28" }),
      policyAt("c1", "b4", { closeOn: "2026-12-26", ended: "lost" }),
      policyAt("c2", "b5", { closeOn: "2026-12-25" }),
    ]);
    const page = customerPage(index, "c1", TODAY, null)!;
    expect(page.policies!.map((one) => [one.bucketKey, one.customerName])).toEqual([["b3", "가나다식품"], ["b2", "가나다식품"], ["b1", "가나다식품"]]);
    expect(page.line.key).toBe("c1");
  });

  it("customers-19 AI 확인 중을 알리고, 정책과 맞지 않는 정책은 없음과 못 읽음을 가른다", () => {
    const companies = [company("c1", "가나다식품", "김담당", { checking: true })];
    const read = (over: Partial<WorkData>, noFits: { name: string; why: string | null }[] | null = []) => customerPage(indexOf({ companies, ...over }), "c1", TODAY, noFits)!;
    expect(read({ duties: duties([], { steps: [] }) }).checking).toBe(true);
    expect(read({ duties: duties([], { steps: [] }) }).policies).toEqual([]);
    expect(read({ duties: duties() }).policies).toBeNull();
    expect(read({ duties: null }).policies).toBeNull();
    // 이 고객을 못 읽었으면 0건이 「없음」이 아니다. 읽힌 건이 있으면 그것은 보인다.
    const missed = (steps: PolicyAt[]) => read({ duties: duties([], { steps, failed: [failure("c1")] }) }).policies;
    expect(missed([])).toBeNull();
    expect(missed([policyAt("c1", "b1")])).toHaveLength(1);
    expect(read({}, []).noFits).toEqual([]);
    expect(read({}, null).noFits).toBeNull();
    expect(customerPage(indexOf({ companies }), "모름", TODAY, [])).toBeNull();
  });
});

describe("policyLines", () => {
  const policies = [policy("b1"), policy("b2", { applyEnd: "2027-01-10" }), policy("b3", { applyEnd: TODAY }), policy("b4", { applyEnd: "2026-12-23" }), policy("b5", { gone: true })];
  const read = (steps: PolicyAt[], owner = "") => policyLines(indexOf({ policies, duties: duties([], { steps }) }), state({ owner }), TODAY);

  it("policies-01 접수 중인 정책만 마감이 가까운 차례로, 마감 없는 것은 뒤에 선다", () => {
    const lines = read(policies.map((one) => policyAt("c1", one.bucketKey)));
    expect(lines.map((line) => [line.bucketKey, line.name, line.close, line.closeNote])).toEqual([
      ["b3", "정책 b3", TODAY, null],
      ["b2", "정책 b2", "2027-01-10", null],
      ["b1", "정책 b1", null, null],
    ]);
  });

  it("policies-02 맞는 고객 수는 볼 수 있는 고객의 진행 중 건만 세고, 같은 고객의 차수는 한 번이다", () => {
    const steps = [policyAt("c1", "b1"), policyAt("c1", "b1", { attempt: 2 }), policyAt("c2", "b1"), policyAt("c2", "b2", { ended: "lost" })];
    expect(read(steps).map((line) => [line.bucketKey, line.customers])).toEqual([["b1", 2]]);
    expect(read(steps, "김담당").map((line) => [line.bucketKey, line.customers])).toEqual([["b1", 1]]);
  });

  it("policies-02 0곳인 정책은 빼고, 건을 못 읽었으면 빼지 않고 고객 수를 null 로 둔다", () => {
    expect(read([])).toEqual([]);
    for (const over of [{ duties: duties() }, { duties: null }]) {
      const lines = policyLines(indexOf({ policies, ...over }), state(), TODAY);
      expect(lines.map((line) => [line.bucketKey, line.customers])).toEqual([["b3", null], ["b2", null], ["b1", null]]);
    }
  });
});

describe("policyCustomers", () => {
  const companies = ["c1", "c2", "c3", "c4"].map((key) => company(key, `회사 ${key}`, key === "c1" ? "이담당" : "김담당", { industry: `업종 ${key}` }));
  const read = (steps: PolicyAt[], owner = "") => policyCustomers(indexOf({ companies, duties: duties([], { steps }) }), state({ owner }), "b1");

  it("policies-07 신청 전 → 신청한 뒤 → 막힘 차례이고, 그 안에서는 모자란 것이 적은 차례다", () => {
    const steps = [
      policyAt("c4", "b1", { ended: "closed" }),
      policyAt("c3", "b1", { step: "wait" }),
      policyAt("c1", "b1", { step: "send", answers: [answer("a1"), answer("a2")] }),
      policyAt("c2", "b1"),
      policyAt("c2", "b2"),
    ];
    expect(read(steps)!.map((row) => [row.customerKey, row.customerName, row.field])).toEqual([
      ["c2", "회사 c2", "업종 c2"],
      ["c1", "회사 c1", "업종 c1"],
      ["c3", "회사 c3", "업종 c3"],
      ["c4", "회사 c4", "업종 c4"],
    ]);
    expect(read(steps, "김담당")!.map((row) => row.customerKey)).toEqual(["c2", "c3", "c4"]);
  });

  it("policies-07 같은 고객의 여러 차수는 가장 큰 것만 두고, 그만둔 건과 끝난 건은 뺀다", () => {
    const gone = (["declined", "lost", "done"] as const).map((ended, i) => policyAt(`c${i + 2}`, "b1", { ended }));
    const rows = read([policyAt("c1", "b1", { attempt: 2 }), policyAt("c1", "b1", { ended: "not_fit" }), ...gone])!;
    expect(rows.map((row) => [row.customerKey, row.blocked])).toEqual([["c1", null]]);
  });

  it("policies-07 나중 차수를 그만둔 고객은 옛 차수로 되살아나지 않는다", () => {
    for (const ended of ["declined", "lost", "done"] as const) {
      expect(read([policyAt("c1", "b1", { ended: "not_fit" }), policyAt("c1", "b1", { attempt: 2, ended })])).toEqual([]);
      expect(read([policyAt("c1", "b1", { attempt: 2, ended }), policyAt("c1", "b1")])).toEqual([]);
    }
  });

  it("policies-09 조건이 안 맞는 고객은 빼지 않고 까닭을 붙인다", () => {
    expect(read([policyAt("c1", "b1", { ended: "not_fit" })])!.map((row) => row.blocked)).toEqual(["신청 조건이 맞지 않습니다."]);
  });

  it("policies-07 맞는 고객이 없으면 빈 목록이고, 건을 못 읽었으면 null 이다", () => {
    expect(read([])).toEqual([]);
    expect(policyCustomers(indexOf({ duties: duties() }), state(), "b1")).toBeNull();
    expect(policyCustomers(indexOf({ duties: null }), state(), "b1")).toBeNull();
  });
});

describe("같은 고객 · 정책의 차수", () => {
  const old = policyAt("c1", "b1", { closeOn: "2026-12-31" });
  const shown = (later: Partial<PolicyAt>, flip = false) => {
    const steps = [old, policyAt("c1", "b1", { closeOn: "2026-12-31", attempt: 2, ...later })];
    const index = indexOf({ policies: [policy("b1")], duties: duties([], { steps: flip ? steps.reverse() : steps }) });
    return {
      page: customerPage(index, "c1", TODAY, [])!.policies!.map((row) => row.step),
      lines: policyLines(index, state(), TODAY).map((line) => line.customers),
      calendar: calendarItems(index, state(), TODAY)!.map((item) => item.text),
      soon: soonPolicies(index, state(), TODAY)!.map((row) => row.step),
    };
  };

  it("customers-17 policies-02 calendar-02 score-06 나중 차수가 끝났으면 옛 차수로 되살아나지 않는다", () => {
    for (const ended of ["declined", "lost", "done", "not_fit", "closed"] as const)
      for (const flip of [false, true]) expect(shown({ ended }, flip)).toEqual({ page: [], lines: [], calendar: [], soon: [] });
  });

  it("customers-17 policies-02 calendar-02 score-06 두 차수가 모두 진행 중이면 나중 것 하나만 보인다", () => {
    for (const flip of [false, true]) expect(shown({ step: "send" }, flip)).toEqual({ page: [4], lines: [1], calendar: ["신청 마감, 고객 1곳"], soon: [4] });
  });

  it("calendar-02 score-06 나중 차수를 이미 신청했으면 마감 줄이 없고, 정책 줄은 신청한 것으로 남는다", () => {
    expect(shown({ step: "wait" })).toEqual({ page: [5], lines: [1], calendar: [], soon: [] });
  });
});

describe("calendarItems", () => {
  const read = (over: Partial<WorkData>, owner = "") => calendarItems(indexOf(over), state({ owner }), TODAY);

  it("calendar-01 오늘 할 일 · 날짜가 잡힌 다음 일 · 다음 연락 · 신청 전 정책의 마감일이 날짜 차례로 올라간다", () => {
    const lines = [duty("d2", { dueOn: "2026-12-28" }), duty("d1", { dueOn: "2026-12-23" })];
    const items = read({ duties: duties(lines, { steps: [policyAt("c1", "b1", { closeOn: "2026-12-31" })], places: [place("c2", { nextOn: "2027-01-04" })] }) })!;
    expect(items.map((item) => [item.id, item.day])).toEqual([["duty:d1", TODAY], ["duty:d2", "2026-12-28"], ["close:b1:2026-12-31", "2026-12-31"], ["next:c2", "2027-01-04"]]);
  });

  it("calendar-01 할 일을 못 읽었으면 null 이고, 일이 없으면 빈 목록이다", () => {
    expect(read({ duties: null })).toBeNull();
    expect(read({})).toEqual([]);
  });

  it("calendar-02 마감 줄은 정책 이름과 「신청 마감, 고객 N곳」이고, 신청 전 건만 정책 · 날마다 한 줄이다", () => {
    const steps = [
      policyAt("c1", "b1", { closeOn: "2026-12-31" }),
      policyAt("c1", "b1", { closeOn: "2026-12-31", attempt: 2 }),
      policyAt("c2", "b1", { closeOn: "2026-12-31", step: "send" }),
      policyAt("c2", "b2", { closeOn: "2026-12-31", step: "wait" }),
      policyAt("c1", "b3", { closeOn: "2026-12-31", ended: "declined" }),
      policyAt("c1", "b4", { closeOn: "2026-12-23" }),
      policyAt("c1", "b5"),
    ];
    const close = { id: "close:b1:2026-12-31", day: "2026-12-31", kind: "apply", name: "정책 b1", open: { to: "policy", bucketKey: "b1" } };
    expect(read({ duties: duties([], { steps }) })).toEqual([{ ...close, text: "신청 마감, 고객 2곳" }]);
    expect(read({ duties: duties([], { steps }) }, "김담당")).toEqual([{ ...close, text: "신청 마감, 고객 1곳" }]);
  });

  it("calendar-02 찾는 말은 마감 줄의 정책 · 고객 이름과 「다시 연락하기」 줄에도 듣는다", () => {
    const steps = [policyAt("c1", "b1", { closeOn: "2026-12-31" }), policyAt("c2", "b1", { closeOn: "2026-12-31" }), policyAt("c2", "b2", { closeOn: "2026-12-31" })];
    const places = [place("c1", { nextOn: "2027-01-04" }), place("c2", { nextOn: "2027-01-05" })];
    const found = (q: string) => calendarItems(indexOf({ duties: duties([], { steps, places }) }), state({ q }), TODAY)!.map((item) => `${item.id} ${item.text}`);
    expect(found("가나다")).toEqual(["close:b1:2026-12-31 신청 마감, 고객 1곳", "next:c1 다시 연락하기"]);
    expect(found("정책 b2")).toEqual(["close:b2:2026-12-31 신청 마감, 고객 1곳"]);
    expect(found("없는 말")).toEqual([]);
    expect(found("")).toHaveLength(4);
  });

  it("calendar-03 연락 끊김 · 카드 종류 · 묶음으로 색을 정하고, 같은 날은 종류 차례다", () => {
    const lines = [
      ...(["money", "fill", "policy", "start", "contact"] as const).map((group) => duty(group, { group })),
      duty("meet", { group: "policy", card: "meet" }),
      duty("silent", { group: "money", card: "talk", silent: true }),
    ];
    expect(read({ duties: duties(lines) })!.map((item) => `${item.id} ${item.kind}`)).toEqual([
      "duty:silent quiet", "duty:meet meet", "duty:start talk", "duty:contact talk", "duty:fill docs", "duty:policy apply", "duty:money money",
    ]);
  });

  it("calendar-15 오늘까지의 줄은 오늘 할 일의 그 일이 열리고, 고객을 모르는 앞날 줄도 그렇다", () => {
    const lines = [duty("d1", { dueOn: "2026-12-20" }), duty("d2"), duty("d3", { kind: "call_note", customerKey: "", companyName: "", dueOn: "2026-12-28" })];
    expect(read({ duties: duties(lines) })!.map((item) => [item.day, item.name, item.text, item.open])).toEqual([
      [TODAY, "가나다식품", "첫 연락 하기", { to: "today", jobId: "d1" }],
      [TODAY, "가나다식품", "첫 연락 하기", { to: "today", jobId: "d2" }],
      ["2026-12-28", "", "통화 내용 적기", { to: "today", jobId: "d3" }],
    ]);
  });

  it("calendar-16 앞날 줄은 그 고객이 열리고, 다음 연락 줄은 그날 일이 없는 뒷날에만 생긴다", () => {
    const lines = [duty("d1", { dueOn: "2026-12-28" })];
    const next = (places: DutyPlace[], owner = "") => read({ duties: duties(lines, { places }) }, owner)!.filter((item) => item.id.startsWith("next:"));
    expect(read({ duties: duties(lines) })![0]!.open).toEqual({ to: "customer", customerKey: "c1" });
    expect(next([place("c1", { nextOn: "2026-12-28" })])).toEqual([]);
    expect(next([place("c2", { nextOn: TODAY })])).toEqual([]);
    expect(next([place("c2", { nextOn: "2026-12-29" })])).toEqual([
      { id: "next:c2", day: "2026-12-29", kind: "talk", name: "라마바테크", text: "다시 연락하기", open: { to: "customer", customerKey: "c2" } },
    ]);
    expect(next([place("c2", { nextOn: "2026-12-29" })], "김담당")).toEqual([]);
  });
});

describe("soonPolicies", () => {
  const read = (steps: PolicyAt[], owner = "") => soonPolicies(stepsOf(steps), state({ owner }), TODAY);

  it("score-06 오늘부터 14일 안에 마감하는 신청 전 건만 담는다", () => {
    const steps = [
      policyAt("c1", "today", { closeOn: TODAY }),
      policyAt("c1", "last", { closeOn: "2027-01-07" }),
      policyAt("c1", "far", { closeOn: "2027-01-08" }),
      policyAt("c1", "past", { closeOn: "2026-12-23" }),
      policyAt("c1", "sent", { closeOn: "2026-12-28", step: "wait" }),
      policyAt("c1", "ended", { closeOn: "2026-12-28", ended: "declined" }),
      policyAt("c1", "open"),
      policyAt("c2", "other", { closeOn: "2026-12-28" }),
    ];
    expect(read(steps, "김담당")!.map((one) => one.bucketKey)).toEqual(["today", "last"]);
  });

  it("score-07 마감이 가까운 차례이고 줄마다 회사 이름이 붙는다", () => {
    const rows = read([policyAt("c1", "b1", { closeOn: "2026-12-31" }), policyAt("c2", "b2", { closeOn: "2026-12-26" })])!;
    expect(rows.map((one) => [one.customerName, one.name, one.close])).toEqual([
      ["라마바테크", "정책 b2", "2026-12-26"],
      ["가나다식품", "정책 b1", "2026-12-31"],
    ]);
  });

  it("score-06 임박한 건이 없으면 빈 목록이고, 건을 못 읽었으면 null 이다", () => {
    expect(read([])).toEqual([]);
    expect(soonPolicies(indexOf({ duties: duties() }), state(), TODAY)).toBeNull();
    expect(soonPolicies(indexOf({ duties: null }), state(), TODAY)).toBeNull();
  });
});
