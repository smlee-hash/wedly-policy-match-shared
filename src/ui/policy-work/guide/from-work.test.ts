import { describe, expect, it } from "vitest";
import type { NeedAnswer, NeedDoc, PolicyAt } from "../../../serve/policy-duty/today-types";
import type { DutyPlace } from "../../../serve/policy-duty/types";
import type { WorkData } from "../../../serve/policy-work/types";
import { todayText } from "../duty-text";
import { CHECKING_TEXT, ownsCompany, workIndex } from "../work-rows";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "../work.fixture";
import { calendarItems, customerLines, customerPage, guidePolicy, lacksOf, openStep, policyCustomers, policyLines, soonPolicies } from "./from-work";

const policyAt = (customerKey: string, bucketKey: string, over: Partial<PolicyAt> = {}): PolicyAt => ({
  customerKey, bucketKey, name: `정책 ${bucketKey}`, pays: "grant", amount: null, closeOn: null, answers: [], docs: [], owedOn: null,
  resultOn: null, reviewText: null, payText: null, fee: null, attempt: 1, step: "rules", ended: null, conds: 2, papers: 1, dutyId: null, prep: null, notFit: null, allRead: true, closeNote: null, promiseText: null,
  ...over,
});

const answer = (key: string): NeedAnswer => ({ key, name: `답 ${key}`, ask: "어느 나라에 파실 건가요?", more: null, why: "금액이 정해집니다", good: null, bad: null });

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

  it("lacks-02 「오늘 할 일」의 서류 카드는 받은 서류까지 줄로 받고, 답의 좋고 나쁨을 자료 그대로 쓴다", () => {
    const items = lacksOf([{ ...answer("a1"), good: "네", bad: "아니요" }, answer("a2")], [doc("p1", true), doc("p2", false)]);
    expect(items.map(({ kind, id }) => `${kind}:${id}`)).toEqual(["ask:a1", "ask:a2", "paper:p1", "paper:p2"]);
    expect(items.flatMap((item) => (item.kind === "ask" ? [[item.ask.good, item.ask.bad]] : []))).toEqual([["네", "아니요"], ["답 들음", null]]);
  });

  it("path-03 신청하기로 정하기 전에도 「지금 여기」는 할 차례를 가리킨다 — 모자란 것이 있으면 2단계, 다 맞으면 3단계", () => {
    const here = (over: Partial<PolicyAt>) => {
      const { step, stepName } = guidePolicy(policyAt("c1", "b1", over), "가나다식품");
      return [step, stepName];
    };
    expect(here({ answers: [answer("a1")] })).toEqual([2, "모자란 것 받기"]);
    expect(here({ docs: [doc("p1", false)] })).toEqual([2, "모자란 것 받기"]);
    expect(here({ docs: [doc("p1", true)] })).toEqual([3, "신청서 쓰기"]);
    // 공고를 다 못 읽었거나 막힌 정책은 다음 단계로 보내지 않는다.
    expect(here({ allRead: false })).toEqual([1, "조건 확인"]);
    expect(here({ allRead: false, docs: [doc("p1", false)] })).toEqual([1, "조건 확인"]);
    expect(here({ conds: null })).toEqual([1, "조건 확인"]);
    expect(here({ conds: 0, papers: 0 })).toEqual([1, "조건 확인"]);
    expect(here({ ended: "not_fit", answers: [answer("a1")] })).toEqual([1, "조건 확인"]);
    // 이미 정한 단계는 그대로다.
    expect(here({ step: "send", docs: [doc("p1", false)] })).toEqual([4, "신청서 내기"]);
  });

  it("path-42 채용 지원금의 단계 이름은 달 수를 지어내지 않는다", () => {
    const name = (pays: PolicyAt["pays"]) => guidePolicy(policyAt("c1", "b1", { step: "promise", pays }), "가나다식품").stepName;
    expect([name("hire"), name("loan"), name("grant")]).toEqual(["계속 일하기", "약정 맺기", "협약하고 쓰기"]);
  });

  it("customers-18 조건이나 서류 수를 못 읽었으면 전체 수가 null 이고, 0개인 것과 다르다", () => {
    const unread = guidePolicy(policyAt("c1", "b1", { conds: null, allRead: false }), "가나다식품");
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
    expect(first("d2").today).toEqual({ jobId: "d2", title: "모자란 것 받기" });
    expect(first("d2").next).toBeNull();
    expect(first(null).today).toEqual({ jobId: "d1", title: "첫 인사 전화 하기" });
    expect(first("d3").today).toEqual({ jobId: "d1", title: "첫 인사 전화 하기" });
  });

  it("customers-08 오늘 일이 없으면 잡힌 일과 places 의 다음 날 가운데 이른 것이다", () => {
    const lines = [duty("d1", { kind: "apply", dueOn: "2026-12-31" }), duty("d2", { kind: "check_in", dueOn: "2026-12-28" })];
    const places = [place("c1", { nextOn: "2026-12-26" }), place("c2", { nextOn: "2027-01-04" })];
    const [a, b] = customerLines(indexOf({ duties: duties(lines, { places }) }), state(), TODAY);
    expect([a!.today, a!.next]).toEqual([null, { day: "2026-12-26", text: "다시 연락하기" }]);
    expect([b!.today, b!.next]).toEqual([null, { day: "2027-01-04", text: "다시 연락하기" }]);
  });

  it("customers-08 다음 연락은 서버가 정한 일의 이름을 쓰고, 같은 날이면 그날 잡힌 일이 먼저다", () => {
    const next = (nextOn: string, kind: string | null, dueOn = "2026-12-28") =>
      customerLines(
        indexOf({ duties: duties([duty("d1", { kind: "apply", dueOn })], { places: [place("c1", { nextOn, next: kind ? { kind, policyTitle: null, on: nextOn, exact: false } : null })] }) }),
        state(),
        TODAY,
      )[0]!.next;
    expect(next("2026-12-26", "check_in")).toEqual({ day: "2026-12-26", text: "안부 전화하기" });
    expect(next("2026-12-28", "check_in")).toEqual({ day: "2026-12-28", text: "신청하기" });
    expect(next("2026-12-30", "check_in")).toEqual({ day: "2026-12-28", text: "신청하기" });
    // 지난 날은 다음 할 일이 아니다.
    expect(next(TODAY, "check_in")).toEqual({ day: "2026-12-28", text: "신청하기" });
  });

  it("customers-08 docs-10 calendar-01 앞날의 일은 그날 「오늘 할 일」에 올라올 제목으로 적는다", () => {
    const docs = duty("d1", {
      kind: "apply", card: "docs", policyTitle: "스마트공장 구축 지원", dueOn: "2026-12-28",
      asks: [{ factKey: "f1", label: "견적서", doc: "견적서", ask: "", policyCount: 1, got: false }],
      brief: {
        today: TODAY, askBy: "2026-12-28", tomorrow: "2026-12-25", againOn: "2026-12-29", careOn: "2027-01-23", others: [], interview: null, feedback: null, promise: null,
        policy: {
          bucketKey: "b1", name: "스마트공장 구축 지원", pays: "grant", amount: null, closeOn: null, closeNote: null, answers: [], docs: [doc("p1", false)],
          owedOn: "2026-12-28", resultOn: null, reviewText: null, payText: null, promiseText: null, fee: null,
        },
      },
    });
    const index = indexOf({ duties: duties([docs]) });
    const that = todayText(docs, "2026-12-28").title;
    expect(that).not.toBe(todayText(docs, TODAY).title);
    expect(customerLines(index, state(), TODAY)[0]!.next).toEqual({ day: "2026-12-28", text: that });
    expect(calendarItems(index, state(), TODAY)!.map((item) => item.text)).toEqual([that]);
  });

  it("calendar-01 어느 고객인지 모르는 일도 「오늘 할 일」과 같은 이름으로 적어 이름 없는 줄을 만들지 않는다", () => {
    const index = indexOf({ duties: duties([duty("d-none", { customerKey: "", companyName: "" }), duty("d-blank", { customerKey: "c1", companyName: " " })]) });
    expect(calendarItems(index, state(), TODAY)!.map((item) => item.name)).toEqual(["고객사 모름", "이름 모르는 고객"]);
    const next = { duties: duties([], { places: [place("c2", { companyName: "", nextOn: "2026-12-29" })] }) };
    expect(calendarItems(indexOf(next), state(), TODAY)!.filter((item) => item.id === "next:c2").map((item) => item.name)).toEqual(["이름 모르는 고객"]);
  });

  it("customers-08 calendar-01 AI가 맞는 정책을 확인하는 고객은 날짜를 지어내지 않고 그렇게 적는다", () => {
    const next = { kind: "check_in", policyTitle: null, on: "2027-01-07", exact: false };
    const index = indexOf({ duties: duties([], { places: [place("c1", { place: "checking", nextOn: "2027-01-07", next })] }) });
    expect(customerLines(index, state(), TODAY)[0]!.next).toEqual({ day: null, text: CHECKING_TEXT });
    expect(calendarItems(index, state(), TODAY)).toEqual([]);
  });

  it("customers-04 customers-07 customers-16 calendar-14 calendar-15 고객사와 달력의 일 제목이 오늘 할 일 탭과 같다", () => {
    const docsLine = duty("d-docs", {
      kind: "apply",
      card: "docs",
      policyTitle: "스마트공장 구축 지원",
      asks: [
        { factKey: "f1", label: "견적서", doc: "견적서", ask: "", policyCount: 1, got: false },
        { factKey: "f2", label: "설비 목록", doc: "설비 목록", ask: "", policyCount: 1, got: false },
      ],
    });
    const applyLine = duty("d-apply", { customerKey: "c2", companyName: "라마바테크", kind: "apply", card: "apply", policyTitle: "운전자금 융자" });
    const index = indexOf({ duties: duties([docsLine, applyLine]) });
    expect(customerLines(index, state(), TODAY).map((row) => [row.key, row.today?.title])).toEqual([
      ["c1", "스마트공장 구축 지원, 모자란 것 2가지 받기"],
      ["c2", "운전자금 융자 신청하기"],
    ]);
    expect(calendarItems(index, state(), TODAY)!.map((item) => [item.name, item.text])).toEqual([
      ["가나다식품", "스마트공장 구축 지원, 모자란 것 2가지 받기"],
      ["라마바테크", "운전자금 융자 신청하기"],
    ]);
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
    const read = (over: Partial<WorkData>, noFits: { bucketKey: string; name: string; why: string | null }[] | null = []) => customerPage(indexOf({ companies, ...over }), "c1", TODAY, noFits)!;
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

  it("policies-01 접수가 끝난 정책은 이미 신청한 고객이 있을 때만 맨 뒤에 남는다", () => {
    const rows = (steps: PolicyAt[]) => read(steps).map((line) => line.bucketKey);
    expect(rows([policyAt("c1", "b4", { step: "wait" }), policyAt("c1", "b5", { step: "cash" }), policyAt("c1", "b1"), policyAt("c1", "b2")])).toEqual(["b2", "b1", "b4", "b5"]);
    expect(rows([policyAt("c1", "b4", { step: "send" }), policyAt("c1", "b5", { step: "wait", ended: "done" })])).toEqual([]);
  });

  it("policies-02 policies-07 왼쪽 「맞는 고객」 수는 오른쪽 고객 줄 수와 같다", () => {
    const companies = ["c1", "c2", "c3", "c4", "c5"].map((key) => company(key, `회사 ${key}`, "김담당"));
    const steps = [
      policyAt("c1", "b1"),
      policyAt("c2", "b1", { step: "wait" }),
      policyAt("c3", "b1", { ended: "not_fit", notFit: "받았다고 함" }),
      policyAt("c4", "b1", { ended: "not_fit" }),
      policyAt("c5", "b1", { ended: "closed" }),
    ];
    const index = indexOf({ companies, policies, duties: duties([], { steps }) });
    expect(policyLines(index, state(), TODAY).map((line) => line.customers)).toEqual([3]);
    expect(policyCustomers(index, state(), "b1")!.map((row) => row.customerKey)).toEqual(["c1", "c2", "c3"]);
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
      policyAt("c4", "b1", { ended: "not_fit", notFit: "받았다고 함" }),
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

  it("policies-07 준비가 얼마나 됐는지 모르는 고객은 아는 고객 뒤, 신청한 고객 앞에 선다", () => {
    const steps = [policyAt("c1", "b1", { conds: null }), policyAt("c2", "b1", { step: "wait" }), policyAt("c3", "b1", { answers: [answer("a1")] })];
    expect(read(steps)!.map((row) => row.customerKey)).toEqual(["c3", "c1", "c2"]);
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

  it("policies-09 답으로 막힌 고객은 빼지 않고 까닭을 붙인다", () => {
    expect(read([policyAt("c1", "b1", { ended: "not_fit", notFit: "받았다고 함" })])!.map((row) => row.blocked)).toEqual([BLOCKED]);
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

describe("목록에서 내려간 공고", () => {
  const shown = (step: PolicyAt["step"], gone: boolean) => {
    const index = indexOf({ policies: [policy("b1", { gone, applyEnd: "2026-12-31" })], duties: duties([], { steps: [policyAt("c1", "b1", { closeOn: "2026-12-31", step })] }) });
    return {
      page: customerPage(index, "c1", TODAY, [])!.policies!.map((row) => row.step),
      lines: policyLines(index, state(), TODAY).map((line) => line.customers),
      calendar: calendarItems(index, state(), TODAY)!.map((item) => item.text),
      soon: soonPolicies(index, state(), TODAY)!.map((row) => row.step),
      blocked: guidePolicy(openStep(index, "c1", "b1")!, "가나다식품").blocked,
    };
  };

  it("customers-17 policies-02 calendar-02 score-06 신청 전이면 어디에도 신청할 정책으로 나오지 않고, 길잡이는 까닭을 적는다", () => {
    expect(shown("send", false)).toEqual({ page: [4], lines: [1], calendar: ["신청 마감, 고객 1곳"], soon: [4], blocked: null });
    for (const step of ["rules", "lacks", "form", "send"] as const)
      expect(shown(step, true)).toEqual({ page: [], lines: [], calendar: [], soon: [], blocked: "접수가 끝났습니다." });
  });

  it("customers-17 policies-02 이미 신청한 정책은 그대로 이어 간다", () => {
    expect(shown("wait", true)).toEqual({ page: [5], lines: [1], calendar: [], soon: [], blocked: null });
  });
});

describe("아직 손대지 않은 맞는 정책", () => {
  const POLICIES = [policy("b1", { title: "수출 바우처", amountText: "최대 720만 원", applyEnd: "2026-12-31", category: "창업·벤처" }), policy("b2", { applyEnd: "2027-03-01" }), policy("b3")];
  const ready = (...at: number[]) => ({ ready: at, materials: [] });
  const shown = (over: Partial<WorkData>, steps: PolicyAt[] | undefined = []) => {
    const { duties: given, ...rest } = over;
    const index = indexOf({ policies: POLICIES, duties: given === undefined ? duties([], { steps }) : given, ...rest });
    return {
      index,
      page: customerPage(index, "c1", TODAY, [])!.policies?.map((row) => [row.bucketKey, row.step]) ?? null,
      lines: policyLines(index, state(), TODAY).map((line) => [line.bucketKey, line.customers]),
      closing: (calendarItems(index, state(), TODAY) ?? []).filter((item) => item.id.startsWith("close:")).map((item) => [item.name, item.text]),
      soon: soonPolicies(index, state(), TODAY)?.map((row) => row.bucketKey) ?? null,
    };
  };
  const NONE = { page: [], lines: [], closing: [], soon: [] };

  it("customers-17 customers-20 policies-02 calendar-02 score-07 신청할 수 있는 것과 자료가 더 필요한 것 모두 네 탭에 나온다", () => {
    const { index, ...rest } = shown({ waiting: { c1: { ready: [0], materials: [1] }, c2: ready(0) } });
    expect(rest).toEqual({ page: [["b1", 1], ["b2", 1]], lines: [["b1", 2], ["b2", 1]], closing: [["수출 바우처", "신청 마감, 고객 2곳"], ["정책 b2", "신청 마감, 고객 1곳"]], soon: ["b1", "b1"] });
    expect(policyCustomers(index, state(), "b1")!.map((row) => row.customerKey)).toEqual(["c1", "c2"]);
    expect(policyLines(index, state({ owner: "이담당" }), TODAY).map((line) => [line.bucketKey, line.customers])).toEqual([["b1", 1]]);
  });

  it("customers-18 공고에 적힌 값만 싣고, 조건 · 서류 수와 모자란 것은 모른다고 둔다", () => {
    const { index } = shown({ waiting: { c1: ready(0) } });
    expect(customerPage(index, "c1", TODAY, [])!.policies).toEqual([
      { customerKey: "c1", customerName: "가나다식품", bucketKey: "b1", name: "수출 바우처", amount: "최대 720만 원", close: "2026-12-31", closeNote: null, start: null, total: null, lacks: [], allRead: false, step: 1, stepName: "조건 확인", blocked: null, jobId: null, group: "그 밖의 지원" },
    ]);
  });

  it("customers-17 다른 화면에서 진행하던 건도 넣고, 안 맞거나 아직 확인하는 건은 넣지 않는다", () => {
    const cases = [workCase("c1", "b1", 1, "found", { elsewhere: true }), workCase("c1", "b2", 1, "found", { fit: "not-fit" }), workCase("c1", "b3", 1, "found", { fit: "reading" })];
    expect(shown({ cases }).page).toEqual([["b1", 1]]);
  });

  it("customers-17 policies-02 서버가 준 단계가 있으면 그것이 먼저이고, 그만둔 건은 되살아나지 않는다", () => {
    const waiting = { c1: ready(0) };
    expect(shown({ waiting }, [policyAt("c1", "b1", { step: "wait", closeOn: "2026-12-31" })]).page).toEqual([["b1", 5]]);
    expect(shown({ waiting }, [policyAt("c1", "b1", { ended: "declined" })])).toMatchObject(NONE);
    // 단계 줄이 있는데 서버가 단계를 주지 않은 건은 끝난 건이다.
    expect(shown({ cases: [workCase("c1", "b1", 3, "go", { journeyId: "j1" })] })).toMatchObject(NONE);
  });

  it("customers-17 신청한 뒤의 일이 걸려 있으면 「신청 전」이라고 하지 않고, 신청하는 일이 있으면 그 일을 잇는다", () => {
    const cases = [workCase("c1", "b1", 1, "found")];
    const withDuty = (kind: string) => shown({ cases, duties: duties([duty("d1", { kind, bucketKey: "b1" })], { steps: [] }) });
    for (const kind of ["review", "contract", "received", "invoice", "paid"]) expect(withDuty(kind).page).toEqual([]);
    const jobOf = (kind: string) => customerPage(withDuty(kind).index, "c1", TODAY, [])!.policies!.map((row) => row.jobId);
    expect(jobOf("apply")).toEqual(["d1"]);
    // 안내 전화는 이 정책의 일로 세지 않는다.
    expect(jobOf("guide")).toEqual([null]);
    // 접힌 딸린 일(under)이면 대표 줄 번호를 잇는다(untouched + calendarItems).
    const folded = shown({ cases, duties: duties([duty("d-apply", { kind: "apply", bucketKey: "b1", under: "d-lead" })], { steps: [] }) });
    expect(customerPage(folded.index, "c1", TODAY, [])!.policies!.map((row) => row.jobId)).toEqual(["d-lead"]);
    const cal = calendarItems(folded.index, state(), TODAY)!.find((item) => item.id === "duty:d-apply");
    expect(cal?.open).toEqual({ to: "today", jobId: "d-lead" });
  });

  it("policies-01 calendar-02 score-06 접수가 끝났거나 목록에서 내려간 정책은 나오지 않고, 길잡이는 까닭을 적는다", () => {
    for (const over of [{ applyEnd: "2026-12-23" }, { gone: true }]) {
      const { index, ...rest } = shown({ policies: [policy("b1", over)], waiting: { c1: ready(0) } });
      expect(rest).toEqual(NONE);
      expect(guidePolicy(openStep(index, "c1", "b1")!, "가나다식품").blocked).toBe("접수가 끝났습니다.");
    }
    expect(shown({ policies: [policy("b1", { applyEnd: TODAY })], waiting: { c1: ready(0) } }).page).toEqual([["b1", 1]]);
  });

  it("customers-20 단계를 못 읽은 고객만 「못 읽음」이고, 단계 줄이 없는 고객은 다른 자료를 못 읽었어도 보인다", () => {
    const waiting = { c1: ready(0) };
    const failed = [failure("c1")];
    expect(shown({ waiting, failed }).page).toEqual([["b1", 1]]);
    const started = workCase("c1", "b2", 3, "go", { journeyId: "j1" });
    expect(shown({ waiting, failed, cases: [started] }).page).toBeNull();
    expect(shown({ waiting, failed, cases: [started] }, [policyAt("c1", "b2")]).page).toEqual([["b1", 1], ["b2", 3]]);
    expect(shown({ waiting, duties: duties() }).page).toBeNull();
    expect(shown({ waiting, duties: null })).toMatchObject({ page: null, soon: null });
  });

  it("path-42 돈의 종류는 서버와 같은 규칙으로 가른다", () => {
    const pays = (over: Parameters<typeof policy>[1]) => openStep(shown({ policies: [policy("b1", over)], waiting: { c1: ready(0) } }).index, "c1", "b1")!.pays;
    expect(pays({ category: "정책자금" })).toBe("loan");
    expect(pays({ category: "고용·인력", title: "청년 일자리 도약 장려금" })).toBe("hire");
    expect(pays({ category: "고용·인력", title: "고용 촉진 지원" })).toBe("hire");
    expect(pays({ category: "고용·인력", title: "근로자 휴가 지원" })).toBe("grant");
    expect(pays({ category: "창업·벤처", title: "일자리 창업 지원" })).toBe("grant");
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

  it("calendar-03 연락 끊김 · 카드 종류 · 묶음으로 색을 정하고, 같은 날은 「오늘 할 일」과 같은 차례다", () => {
    const lines = [
      ...(["money", "fill", "policy", "start", "contact"] as const).map((group) => duty(group, { group })),
      duty("meet", { group: "policy", card: "meet" }),
      duty("silent", { group: "money", card: "talk", silent: true }),
    ];
    expect(read({ duties: duties(lines) })!.map((item) => `${item.id} ${item.kind}`)).toEqual([
      "duty:money money", "duty:fill docs", "duty:policy apply", "duty:start talk", "duty:contact talk", "duty:meet meet", "duty:silent quiet",
    ]);
  });

  it("calendar-15 오늘까지의 줄은 오늘 할 일의 그 일이 열리고, 고객을 모르는 앞날 줄도 그렇다", () => {
    const lines = [duty("d1", { dueOn: "2026-12-20" }), duty("d2"), duty("d3", { kind: "call_note", customerKey: "", companyName: "", dueOn: "2026-12-28" })];
    expect(read({ duties: duties(lines) })!.map((item) => [item.day, item.name, item.text, item.open])).toEqual([
      [TODAY, "가나다식품", "첫 인사 전화 하기", { to: "today", jobId: "d1" }],
      [TODAY, "가나다식품", "첫 인사 전화 하기", { to: "today", jobId: "d2" }],
      ["2026-12-28", "고객사 모름", "통화 내용 적기", { to: "today", jobId: "d3" }],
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
    const known = { kind: "check_in", policyTitle: null, on: "2026-12-29", exact: false };
    expect(next([place("c2", { nextOn: "2026-12-29", next: known })]).map((item) => item.text)).toEqual(["안부 전화하기"]);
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

const BLOCKED = "「받았다고 함」이라서 조건이 맞지 않습니다. 다음 정책을 준비하세요.";

describe("목록에서 오는 답 · 까닭 · 막힌 정책", () => {
  it("customers-18 답의 두 갈래 글, 마감 없는 까닭, 다 읽음 표시는 목록 값 그대로다", () => {
    const at = policyAt("c1", "b1", { answers: [{ ...answer("a1"), good: "없다고 함", bad: "받았다고 함" }], closeNote: "예산이 떨어지면 끝남", allRead: false });
    const got = guidePolicy(at, "가나다식품");
    expect(got.lacks[0]).toMatchObject({ ask: { good: "없다고 함", bad: "받았다고 함" } });
    expect([got.closeNote, got.allRead, got.total]).toEqual(["예산이 떨어지면 끝남", false, 3]);
  });

  it("policies-09 답으로 막힌 건은 그 답을 까닭에 넣는다", () => {
    expect(guidePolicy(policyAt("c1", "b1", { ended: "not_fit", notFit: "받았다고 함" }), "가나다식품").blocked).toBe(BLOCKED);
  });

  it("policies-01 마감 날짜가 없는 정책만 건에 적힌 까닭을 쓴다", () => {
    const steps = [policyAt("c1", "b1"), policyAt("c2", "b1", { closeNote: "예산이 떨어지면 끝남" }), policyAt("c1", "b2", { closeNote: "날짜가 있으면 쓰지 않음" })];
    const lines = policyLines(indexOf({ policies: [policy("b1"), policy("b2", { applyEnd: "2027-01-10" })], duties: duties([], { steps }) }), state(), TODAY);
    expect(lines.map((line) => [line.bucketKey, line.closeNote])).toEqual([["b2", null], ["b1", "예산이 떨어지면 끝남"]]);
  });

  it("customers-18 customers-19 답으로 막힌 정책은 정책 줄에 남고 「맞지 않는 정책」에서는 빠진다", () => {
    const index = stepsOf([policyAt("c1", "b1", { ended: "not_fit", notFit: "받았다고 함" }), policyAt("c1", "b2", { ended: "not_fit" }), policyAt("c1", "b3", { ended: "closed" })]);
    const rows = ["b1", "b2"].map((bucketKey) => ({ bucketKey, name: `정책 ${bucketKey}`, why: null }));
    const page = customerPage(index, "c1", TODAY, rows)!;
    expect(page.policies!.map((row) => [row.bucketKey, row.blocked])).toEqual([["b1", BLOCKED]]);
    expect(page.noFits!.map((row) => row.bucketKey)).toEqual(["b2"]);
    expect([customerPage(index, "c1", TODAY, null)!.noFits, customerPage(index, "c1", TODAY, undefined)!.noFits]).toEqual([null, undefined]);
  });

  it("customers-17 policies-13 길잡이는 가장 나중 차수가 진행 중이거나 막힌 것만 열고, 그만뒀으면 옛 차수로 되살아나지 않는다", () => {
    const index = stepsOf([
      policyAt("c1", "b1", { ended: "not_fit" }),
      policyAt("c1", "b2", { ended: "closed" }),
      policyAt("c1", "b3", { ended: "not_fit" }),
      policyAt("c1", "b3", { attempt: 2, ended: "declined" }),
      policyAt("c1", "b4"),
      policyAt("c1", "b4", { attempt: 2, step: "send" }),
    ]);
    const opened = ["b1", "b2", "b3", "b4", "b9"].map((bucketKey) => {
      const at = openStep(index, "c1", bucketKey);
      return at ? [at.attempt, at.ended] : null;
    });
    expect(opened).toEqual([[1, "not_fit"], [1, "closed"], null, [2, null], null]);
    expect(openStep(indexOf({ duties: null }), "c1", "b1")).toBeUndefined();
  });
});
