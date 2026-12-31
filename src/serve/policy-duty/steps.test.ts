// 고객 단계 · 정책 단계와 말 · 글 재료(2026-12-28 새 시안). 달력: 오늘은 수요일 12/23, 쉬는 날은 주말 · 12/25 · 1/1.
import { describe, expect, it } from "vitest";
import { CLOCK, customerFacts, everyState, journey, mark, material, outcome, promise, TODAY, type Over } from "./every-state.fixture";
import type { ClaimFact, DoneFact, FeedbackFact, InterviewFact, JourneyFact, OutcomeFact, PolicyTermsFact } from "./facts";
import { buildDuties } from "./rules";
import { wordDays } from "./steps";
import { CUSTOMER_STAGES, POLICY_STEPS } from "./today-types";

const at = (day: string) => new Date(`${day}T01:00:00.000Z`);
const NOBODY = { calls: [], promises: [], doneToday: [], marks: [] };
const talked = { firstOn: "2026-12-02", lastOn: "2026-12-21" };

function build(over: Over = {}) {
  const result = buildDuties({ customers: [customerFacts({ contacts: talked, ...over })], loose: NOBODY }, CLOCK);
  return { ...result, policies: result.steps!, stage: result.stages!.c1 ?? null, line: (kind: string) => result.duties.find((one) => one.kind === kind) };
}

const guided = { stage: "guided", guidedAt: at("2026-12-21") } satisfies Partial<JourneyFact>;
const go = { ...guided, stage: "decided", decision: "go", decidedAt: at("2026-12-21") } satisfies Partial<JourneyFact>;
const applied = { ...go, stage: "applied", appliedAt: at("2026-12-22") } satisfies Partial<JourneyFact>;
const docs = (got: boolean, bucketKey = "b1") => ({ bucketKey, left: got ? 0 : 1, docs: [{ name: "재무제표", got }] });
const terms = (over: Partial<PolicyTermsFact> = {}): PolicyTermsFact => ({ bucketKey: "b1", resultOn: null, reviewText: null, payText: null, ...over });
/** 단계 줄 `b1` 에 이어진 성과. */
const linked = (over: Partial<OutcomeFact> = {}): OutcomeFact => outcome({ bucketKey: "b1", attempt: 1, ...over });
const claim = (over: Partial<ClaimFact> = {}): ClaimFact => ({ id: "cl1", name: "성장 자금", claimedOn: "2026-12-14", since: "2026-12-14", dueOn: null, paidOn: null, version: 1, ...over });
const done = (kind: string, over: Partial<DoneFact> = {}): DoneFact => ({
  id: `c1|${kind}|b1|1`,
  kind,
  customerKey: "c1",
  companyName: "가나상사",
  bucketKey: "b1",
  againOn: null,
  at: `${TODAY}T01:00:00.000Z`,
  undo: null,
  ...over,
});
const interview = (over: Partial<InterviewFact> = {}): InterviewFact => ({ filled: 2, total: 5, asks: [], doneOn: null, version: 1, ...over });
const feedback = (over: Partial<FeedbackFact> = {}): FeedbackFact => ({
  ai: { state: "none", readyOn: null },
  coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
  points: [],
  settledOn: null,
  version: 1,
  ...over,
});

describe("말과 글에 넣을 날짜", () => {
  it("쉬는 날을 빼고 센다", () => {
    expect(wordDays(CLOCK)).toEqual({
      today: TODAY,
      tomorrow: "2026-12-24",
      askBy: "2026-12-28",
      againOn: "2026-12-30",
      careOn: "2027-01-25",
      paidCheckOn: "2026-12-30",
    });
    expect(buildDuties({ customers: [], loose: NOBODY }, CLOCK).days).toEqual(wordDays(CLOCK));
  });

  it.each([
    ["2026-12-29", "2026-12-28"],
    ["2026-12-24", "2026-12-24"],
    ["2027-03-31", "2026-12-30"],
    ["2026-12-20", "2026-12-30"],
  ])("접수 마감이 %s 이면 다시 연락할 날은 %s 이다", (applyEnd, againOn) => {
    expect(wordDays(CLOCK, applyEnd).againOn).toBe(againOn);
  });

  it.each([
    ["2027-01-20", "2026-12-28"], // 2주 전이 아직 멀다 — 근무일로 이틀 뒤
    ["2027-01-07", "2026-12-24"], // 2주 전이 내일이다 — 그날까지
    ["2027-01-05", "2026-12-28"], // 2주 전이 이미 지났다 — 지난 날을 약속하지 않는다
  ])("접수 마감이 %s 이면 부탁한 것을 받을 날은 %s 이다", (applyEnd, askBy) => {
    expect(wordDays(CLOCK, applyEnd).askBy).toBe(askBy);
  });

  it("다음 달에 없는 날이면 그달 마지막 날 뒤의 근무일이다", () => {
    expect(wordDays({ ...CLOCK, today: "2027-01-29" }).careOn).toBe("2027-03-01");
  });
});

describe("통화에서 함께 부탁할 공통 서류", () => {
  const paper = (key: string, got = false) => ({ key, name: key, got, source: null, how: [], look: [], tell: null, why: null, workdays: null });
  const commonDocs = [paper("bizReg", true), paper("taxNat"), paper("insList")];
  const keysOf = (one: { brief?: { papers?: readonly { key: string }[] } } | undefined) => one?.brief?.papers?.map(({ key }) => key);

  it("아직 이야기하지 못한 고객의 첫 전화에는 받지 않은 것만 붙는다", () => {
    expect(keysOf(build({ contacts: { firstOn: null, lastOn: null }, commonDocs }).line("first_contact"))).toEqual(["taxNat", "insList"]);
  });

  it("사업자번호를 모르는 고객에게는 받았다고 표시했어도 사업자등록증을 함께 부탁한다", () => {
    const over = { customer: { needsBizCert: true }, commonDocs, materials: { state: "not-judged" as const } };
    expect(keysOf(build({ ...over, contacts: { firstOn: null, lastOn: null } }).line("first_contact"))).toEqual(["bizReg", "taxNat", "insList"]);
    expect(keysOf(build(over).line("basics"))).toEqual(["bizReg", "taxNat", "insList"]);
  });

  it("이미 이야기한 고객은 자료를 받는 일에서 부탁하고, 다른 일에는 붙지 않는다", () => {
    const { duties, line } = build({ commonDocs, materials: { state: "not-judged" } });
    expect(keysOf(line("basics"))).toEqual(["taxNat", "insList"]);
    expect(duties.filter(({ kind, brief }) => kind !== "basics" && brief?.papers)).toEqual([]);
  });
});

describe("정책 건마다의 단계", () => {
  const where = (over: Over) => build(over).policies.map(({ step, ended }) => [step, ended]);
  const row = (over: Partial<JourneyFact>, more: Over = {}): Over => ({ journeys: [journey(over)], ...more });

  it.each<[string, Over, string, string | null]>([
    ["찾은 정책", row({}), "rules", null],
    ["안내한 정책", row(guided), "rules", null],
    ["안내했는데 목록에서 빠진 정책", row({ ...guided, gone: true }), "rules", "not_fit"],
    ["조건이 안 맞는 정책", row({ fit: "not-fit" }), "rules", "not_fit"],
    ["들은 답 때문에 안 되는 정책", row(guided, { terms: [terms({ notFit: "받았다고 함" })] }), "rules", "not_fit"],
    ["마감이 지난 정책", row({ applyEnd: "2026-12-22" }), "rules", "closed"],
    ["안 하기로 한 정책", row({ ...go, decision: "exclude" }), "rules", "declined"],
    ["답을 못 들은 정책", row(go, { materials: { state: "ready", judgedOn: TODAY, rows: [material()] }, policyDocs: [docs(true)] }), "lacks", null],
    ["서류가 남은 정책", row(go, { policyDocs: [docs(false)] }), "lacks", null],
    ["서류 목록을 못 읽은 정책", row(go, { policyDocs: null }), "lacks", null],
    ["다 받은 정책", row(go, { policyDocs: [docs(true)] }), "form", null],
    ["신청하기로 한 뒤 목록에서 빠진 정책", row({ ...go, gone: true }, { policyDocs: [docs(true)] }), "form", null],
    ["신청서를 다 쓴 정책", row({ ...go, wroteOn: TODAY }, { policyDocs: [docs(true)] }), "send", null],
    ["공고 terms 에 신청서 작성일이 있는 정책", row(go, { policyDocs: [docs(true)], terms: [terms({ wroteOn: TODAY })] }), "send", null],
    ["할 일로 만들기(addedOn) 비-go 정책에서 다 적은 정책", row({ stage: "found", addedOn: TODAY }, { policyDocs: [docs(true)], terms: [terms({ wroteOn: TODAY })] }), "send", null],
    ["신청한 정책", row(applied), "wait", null],
    ["떨어진 정책", row({ ...applied, stage: "closed", result: "rejected" }), "wait", "lost"],
    ["선정됐고 성과 기록이 없는 정책", row({ ...applied, stage: "closed", result: "approved", closedOn: TODAY }), "promise", null],
  ])("%s 은 정해진 자리에 선다", (_, over, step, ended) => {
    expect(where(over)).toEqual([[step, ended]]);
  });

  const selected = { stage: "selected", selectedOn: "2026-12-21" } satisfies Partial<OutcomeFact>;
  const got = { stage: "received", selectedOn: "2026-12-10", receivedOn: "2026-12-21" } satisfies Partial<OutcomeFact>;
  const told = mark({ key: "contract|b1|1", state: "done", on: "2026-12-22" });
  it.each<[string, Partial<OutcomeFact>, Over, string, string | null]>([
    ["심사 중", {}, {}, "wait", null],
    ["탈락", { stage: "failed", failedOn: "2026-12-21" }, {}, "wait", "lost"],
    ["선정된 정책자금", selected, {}, "promise", null],
    ["보증까지 받은 정책자금", { ...selected, stage: "guaranteed", guaranteedOn: "2026-12-22" }, {}, "cash", null],
    ["방금 선정된 지원금", { ...selected, kind: "grant" }, {}, "promise", null],
    ["선정을 알린 지원금", { ...selected, kind: "grant" }, { marks: [told] }, "cash", null],
    ["선정되고 두 주가 지난 지원금", { ...selected, kind: "grant", selectedOn: "2026-12-04" }, {}, "cash", null],
    ["돈이 없는 선정", { ...selected, kind: "cert", noMoney: true }, {}, "promise", "done"],
    ["돈을 받았고 청구할 것이 남음", { ...got, needsClaim: true }, {}, "fee", null],
    ["청구하고 입금을 기다림", got, { claims: [claim({ outcomeId: "o1" })] }, "fee", null],
    ["날짜로 짝지은 미입금 계산서", { ...got, feeOpen: true }, { claims: [claim({ id: "clobe:i1", pairedOutcomeId: "o1" })] }, "fee", null],
    ["수령일이 빈 수령 성과", { ...got, receivedOn: null }, {}, "fee", null],
    ["미검토 수령 성과", { ...got, feeOpen: true }, {}, "fee", null],
    ["성공보수까지 받음", got, { claims: [claim({ outcomeId: "o1", paidOn: TODAY })] }, "fee", "done"],
    ["다른 성과의 청구만 남음", got, { claims: [claim({ outcomeId: "o9" })] }, "fee", "done"],
    ["청구 기록을 못 읽음", got, { claims: null }, "fee", null],
  ])("성과가 %s 이면 정해진 자리에 선다", (_, over, more, step, ended) => {
    expect(where({ journeys: [journey(applied)], outcomes: [linked(over)], ...more })).toEqual([[step, ended]]);
  });

  it("날짜로 짝지은 미입금 계산서는 고객 단계가 paid 이고 dutyId 도 이어진다", () => {
    const res = build({
      journeys: [journey(applied)],
      outcomes: [linked({ ...got, feeOpen: true })],
      claims: [claim({ id: "clobe:i1", pairedOutcomeId: "o1", dueOn: TODAY })],
    });
    expect(res.policies).toMatchObject([{ step: "fee", ended: null, dutyId: "c1|paid|claim:clobe:i1|1" }]);
    expect(res.stage).toBe("paid");
  });

  it("분할 입금(같은 도전 다중 성과)과 옛 연결 성과(attempt: null)를 빠뜨리지 않는다", () => {
    const split = build({
      journeys: [journey(applied)],
      outcomes: [
        linked({ id: "o1", ...got }),
        linked({ id: "o2", stage: "guaranteed", guaranteedOn: "2026-12-22" }),
      ],
      claims: [claim({ outcomeId: "o1", paidOn: TODAY })],
    });
    expect(split.policies).toMatchObject([{ step: "cash", ended: null }]);
    expect(split.stage).toBe("paid");

    const legacy = build({
      journeys: [journey(applied)],
      outcomes: [outcome({ id: "o1", bucketKey: "b1", attempt: null, ...selected })],
    });
    expect(legacy.policies).toMatchObject([{ step: "promise", ended: null }]);
    expect(legacy.stage).toBe("paid");
  });

  it("찾은 뒤 목록에서 빠진 정책은 싣지 않고, 단계나 성과를 못 읽었으면 모두 비운다", () => {
    expect(where(row({ gone: true }))).toEqual([]);
    expect(where({ journeys: null })).toEqual([]);
    expect(where(row({}, { outcomes: null }))).toEqual([]);
  });

  it("막은 답과 조건 수를 싣고, 공고를 다 읽었는지 모르면 다 읽었다고 하지 않는다", () => {
    const [blocked] = build(row(guided, { terms: [terms({ notFit: "받았다고 함", conds: 7, papers: 3, allRead: true })] })).policies;
    expect(blocked).toMatchObject({ notFit: "받았다고 함", conds: 7, papers: 3, allRead: true });
    const [plain] = build(row(guided)).policies;
    expect(plain).toMatchObject({ notFit: null, conds: null, papers: null, allRead: false });
  });

  it("전체 읽기에는 답과 서류의 이름만 싣는다", () => {
    const rows = [material({ more: "덧붙일 말", why: "까닭" })];
    const [policy] = build(row(go, { materials: { state: "ready", judgedOn: TODAY, rows }, policyDocs: [docs(false)] })).policies;
    expect(policy!.answers).toEqual([{ key: "flag:taxDelinquent", name: "세금 체납 여부", ask: "", more: null, why: null, good: null, bad: null }]);
    expect(policy!.docs).toEqual([{ key: "doc:재무제표", name: "재무제표", got: false, source: null, how: [], look: [], tell: null, why: null, workdays: null }]);
  });

  it("준비 시작일은 신청하기 전의 정책에만 있다", () => {
    const prep = (over: Over) => build(over).policies[0]!.prep;
    expect(prep(row({ ...go, applyEnd: "2027-01-29" }))).toMatchObject({ startOn: expect.any(String), late: false });
    expect(prep(row(go))).toBeNull();
    expect(prep(row({ ...applied, applyEnd: "2027-01-29" }))).toBeNull();
    expect(prep(row({ ...go, decision: "exclude", applyEnd: "2027-01-29" }))).toBeNull();
  });

  describe("오늘 할 일의 번호", () => {
    const dutyOf = (over: Over) => build(over).policies[0]!.dutyId;

    it("준비 · 신청 · 심사 · 입금을 보는 일만 싣는다", () => {
      expect(dutyOf(row(go, { policyDocs: [docs(true)] }))).toBe("c1|apply|b1|1");
      expect(dutyOf({ journeys: [journey(applied)], outcomes: [linked({ appliedOn: "2026-12-01" })] })).toBe("c1|review|b1|1");
    });

    it("안내 전화만 있거나 그 일이 앞날이면 비운다", () => {
      const calling = build(row({ guideDue: { on: TODAY, at: null } }));
      expect([calling.duties[0]?.bucketKey, calling.policies[0]!.dutyId]).toEqual(["b1", null]);
      expect(dutyOf(row(applied))).toBeNull();
    });

    it("청구 번호로 선 입금 일도 짝지은 성과의 정책에 싣는다", () => {
      const paid = { journeys: [journey(applied)], outcomes: [linked({ stage: "received", receivedOn: "2026-12-10" })] };
      expect(dutyOf({ ...paid, claims: [claim({ outcomeId: "o1" })] })).toBe("c1|paid|claim:cl1|1");
      expect(dutyOf({ ...paid, claims: [claim()] })).toBeNull();
    });
  });
});

describe("고객 한 곳의 단계", () => {
  const stageOf = (over: Over) => build(over).stage;
  const never = { firstOn: null, lastOn: null };

  it.each<[string, Over, string | null]>([
    ["맡고 이야기한 적이 없음", { contacts: never, interview: interview() }, "assigned"],
    ["우리가 보낸 글만 있음", { contacts: { ...talked, talkedOn: null }, interview: interview() }, "assigned"],
    ["이야기했고 인터뷰 빈칸이 남음", { interview: interview() }, "interview"],
    ["마친 날은 없지만 이야기했고 표가 절반 넘게 참", { interview: interview({ filled: 3 }), feedback: feedback() }, "feedback"],
    ["이야기 기록이 없어도 강사가 답함", { contacts: never, interview: interview(), feedback: feedback({ coach: { state: "answered", askedOn: null, answeredOn: TODAY, coachName: null, question: null } }) }, "feedback"],
    ["인터뷰를 마침", { interview: interview({ filled: 5, doneOn: TODAY }), feedback: feedback() }, "feedback"],
    ["의견까지 정리함", { interview: interview({ filled: 5, doneOn: TODAY }), feedback: feedback({ settledOn: TODAY }) }, "guide"],
    [
      "의견 정리하기를 표시로 끝냄",
      {
        interview: interview({ filled: 5, doneOn: TODAY }),
        feedback: feedback({ coach: { state: "answered", askedOn: "2026-12-21", answeredOn: "2026-12-22", coachName: "강사", question: null } }),
        marks: [mark({ key: "merge_feedback||1", state: "done", on: TODAY })],
      },
      "guide",
    ],
    [
      "의견을 정리한 뒤에 새 의견이 옴",
      {
        interview: interview({ filled: 5, doneOn: TODAY }),
        feedback: feedback({
          coach: { state: "answered", askedOn: "2026-12-21", answeredOn: "2026-12-22", coachName: "강사", question: null },
          cameAt: at(TODAY).getTime() + 1,
        }),
        marks: [mark({ key: "merge_feedback||1", state: "done", on: TODAY, at: at(TODAY).getTime() })],
      },
      "feedback",
    ],
    ["안내한 정책이 있음", { interview: interview(), journeys: [journey(guided)] }, "guide"],
    ["신청하기로 한 정책이 있음", { journeys: [journey(go)] }, "docs"],
    ["신청한 정책이 있음", { journeys: [journey(applied)] }, "review"],
    ["선정된 정책이 있음", { journeys: [journey(applied)], outcomes: [linked({ stage: "selected", selectedOn: TODAY })] }, "paid"],
    ["단계 줄에 잇지 않은 성과만 있음", { outcomes: [outcome()] }, "review"],
    ["떨어진 정책만 있음", { outcomes: [outcome({ stage: "failed", failedOn: TODAY })] }, "guide"],
    ["성과 기록 없이 성공보수를 받음", { interview: interview(), contacts: never, contract: { hasBasis: true, paidBeforeOn: "2026-12-01" } }, "guide"],
    ["옛 계약에서 받고 다시 계약함", { interview: interview(), contacts: never, customer: { contractOn: "2026-12-10" }, contract: { hasBasis: true, paidBeforeOn: "2026-12-01" } }, "assigned"],
    ["성과 기록 없이 성공보수를 청구해 둠", { interview: interview(), contacts: never, claims: [claim({ paidOn: null })] }, "paid"],
    ["청구한 성공보수를 다 받음", { interview: interview(), contacts: never, claims: [claim({ paidOn: "2026-12-01" })], contract: { hasBasis: true, paidBeforeOn: "2026-12-01" } }, "guide"],
    ["인터뷰를 읽지 않는 앱에서 이야기함", {}, "guide"],
    ["인터뷰를 읽지 않는 앱에서 이야기한 적이 없음", { contacts: never }, "assigned"],
  ])("%s", (_, over, stage) => {
    expect(stageOf(over)).toBe(stage);
  });

  it("정책이 여럿이면 가장 앞선 것을 따른다", () => {
    const journeys = [journey(guided), journey({ ...go, id: "j2", bucketKey: "b2" }), journey({ ...applied, id: "j3", bucketKey: "b3" })];
    expect(stageOf({ journeys })).toBe("review");
  });

  it.each<[string, Over]>([
    ["연락 기록", { contacts: null }],
    ["단계", { journeys: null }],
    ["성과", { outcomes: null }],
    ["인터뷰", { interview: null }],
    ["피드백", { interview: interview({ filled: 5, doneOn: TODAY }), feedback: null }],
  ])("%s 를 못 읽었으면 단계를 지어내지 않는다", (_, over) => {
    expect(stageOf(over)).toBeNull();
  });

  it("끝난 고객은 단계가 없다", () => {
    expect(stageOf({ customer: { finished: true } })).toBeNull();
  });
});

describe("말과 글의 재료", () => {
  const briefOf = (over: Over, kind: string) => {
    return build(over).line(kind)!.brief!;
  };

  it("오늘까지의 줄에만 있고, 묻는 말과 받는 법까지 모두 싣는다", () => {
    const rows = [material({ more: "덧붙일 말", why: "까닭", good: "없다고 함", bad: "있다고 함" })];
    const { duties } = build({ journeys: [journey({ ...go, applyEnd: "2027-01-08" })], materials: { state: "ready", judgedOn: TODAY, rows } });
    expect(duties.filter((line) => (line.dueOn <= TODAY) !== Boolean(line.brief))).toEqual([]);
    const brief = duties.find((line) => line.kind === "apply")!.brief!;
    expect(brief.policy).toMatchObject({
      bucketKey: "b1",
      name: "청년 창업 자금",
      closeOn: "2027-01-08",
      answers: [{ name: "세금 체납 여부", ask: "밀린 세금이 있으신가요?", more: "덧붙일 말", why: "까닭", good: "없다고 함", bad: "있다고 함" }],
      fee: null,
    });
  });

  it("공고에 적힌 심사 · 지급 글을 그대로 싣고, 없으면 비운다", () => {
    const written = terms({ resultOn: "2026-12-23", reviewText: "접수 뒤 30일 안", payText: "협약 뒤 일주일", promiseText: "6개월", closeNote: "예산이 떨어지면 끝남" });
    const over = { journeys: [journey(applied)] };
    expect(briefOf({ ...over, terms: [written] }, "review").policy).toMatchObject({
      resultOn: "2026-12-23",
      reviewText: "접수 뒤 30일 안",
      payText: "협약 뒤 일주일",
      promiseText: "6개월",
      closeNote: "예산이 떨어지면 끝남",
      // 이미 신청한 정책은 조건을 다시 묻지 않는다.
      answers: [],
    });
    const old = { journeys: [journey({ ...applied, appliedAt: at("2026-12-01") })] };
    expect(briefOf(old, "review").policy).toMatchObject({ resultOn: null, reviewText: null, payText: null, promiseText: null, closeNote: null });
  });

  it("나머지 정책은 마감이 가까운 것부터 이름과 마감만 싣는다", () => {
    const journeys = [
      journey({ guideDue: { on: TODAY, at: null }, applyEnd: "2026-12-30" }),
      journey({ id: "j2", bucketKey: "b2", title: "둘째", applyEnd: null }),
      journey({ id: "j3", bucketKey: "b3", title: "셋째", applyEnd: "2027-01-15", amount: "1억 원" }),
      journey({ id: "j4", bucketKey: "b4", title: "안 맞음", fit: "not-fit" }),
    ];
    const line = build({ journeys }).duties.find((one) => one.bucketKey === "b1")!;
    expect(line.brief!.others).toEqual([
      { bucketKey: "b3", name: "셋째", amount: "1억 원", closeOn: "2027-01-15" },
      { bucketKey: "b2", name: "둘째", amount: null, closeOn: null },
    ]);
  });

  it("인터뷰는 빈칸과 첫 연락인지를, 피드백은 의견을 싣고 정책은 비운다", () => {
    const fresh = { startedOn: "2026-12-21", assignedAt: at("2026-12-21") };
    const asks = [{ key: "sales", name: "매출", ask: "매출이 얼마인가요?", why: "조건" }];
    const meeting = { customer: fresh, contacts: { firstOn: null, lastOn: null }, interview: interview({ asks }), feedback: feedback() };
    expect(briefOf(meeting, "interview")).toMatchObject({ policy: null, feedback: null, interview: { filled: 2, total: 5, left: 1, greet: true } });
    expect(briefOf({ ...meeting, contacts: talked }, "interview").interview).toMatchObject({ greet: false });
    const read = { ...meeting, contacts: talked, interview: interview({ filled: 5, doneOn: TODAY }) };
    expect(briefOf(read, "ai_feedback")).toMatchObject({ policy: null, interview: null, feedback: { ai: { state: "none" }, points: [] } });
    // 한 달 뒤 안부 전화(promised_care)도 남은 칸 수를 싣는다.
    const care = {
      ...meeting,
      contacts: talked,
      marks: [mark({ key: "interview||1", state: "later", until: TODAY, on: "2026-12-21", outcome: "interview_no" })],
      promises: [promise({ id: `next:${TODAY}`, madeOn: "2026-12-21", dueOn: TODAY })],
    };
    expect(briefOf(care, "promise")).toMatchObject({ policy: null, interview: { filled: 2, total: 5, left: 1 } });
  });

  it("여러 정책 자료나 통화 서류가 섞인 줄은 한 정책으로 좁히지 않아 모든 서류가 남는다", () => {
    const multi = build({
      journeys: [journey({ bucketKey: "b1", title: "첫째" }), journey({ id: "j2", bucketKey: "b2", title: "둘째" })],
      materials: {
        state: "ready",
        judgedOn: TODAY,
        rows: [
          material({ factKey: "number:employees", label: "서류A", doc: "서류A", ask: "", bucketKeys: ["b1"], first: true }),
          material({ factKey: "date:opened", label: "서류B", doc: "서류B", ask: "", bucketKeys: ["b2"], first: true }),
        ],
      },
      callDocs: [{ key: "call:c", name: "등본", calledOn: "2026-12-15", got: false }],
    });
    const line = multi.line("basics")!;
    expect(line.asks.map((a) => a.doc)).toEqual(["서류A", "서류B", "등본"]);
    expect(line.brief!.policy).toBeNull();
  });

  it("PolicyTermsFact.heard 에 든 이미 들은 답은 PolicyBrief.heard 로 가고 answers 에서 빠진다", () => {
    const heard = [{ key: "flag:taxDelinquent", name: "세금 체납 여부", ask: "체납이 있나요?", more: null, why: null, good: "없음", bad: "있음", value: "없음" }];
    const res = build({
      journeys: [journey(go)],
      materials: { state: "ready", judgedOn: TODAY, rows: [material()] },
      terms: [terms({ heard, applyUrl: "https://apply.example.com" })],
    });
    const policy = res.line("apply")!.brief!.policy!;
    expect(policy.answers).toEqual([]);
    expect(policy.heard).toEqual(heard);
    expect(policy.applyUrl).toBe("https://apply.example.com");
    expect(res.policies[0]!.heard).toMatchObject([{ key: "flag:taxDelinquent", name: "세금 체납 여부", value: "없음" }]);
    expect(res.policies[0]!.applyUrl).toBe("https://apply.example.com");
  });

  it("받기로 한 날은 실제로 부탁한 기록이 있을 때만 있다", () => {
    const over = { journeys: [journey(go)], policyDocs: [docs(false)] };
    expect(briefOf(over, "apply").policy!.owedOn).toBeNull();
    expect(briefOf({ ...over, journeys: [journey({ ...go, askedBy: "2026-12-22" })] }, "apply").policy!.owedOn).toBe("2026-12-22");
  });

  it("고객과 한 약속은 가장 이른 것 한 줄이다", () => {
    const promises = [
      promise({ id: "p1", kind: "company", what: "자료 보내기", dueOn: TODAY, madeOn: "2026-12-21" }),
      promise({ id: "p2", dueOn: "2026-12-29", dueTime: "14:00", madeOn: "2026-12-21" }),
    ];
    const { duties } = build({ promises });
    expect(duties.find((line) => line.brief)!.brief!.promise).toBe("12월 23일(수) 자료 보내기");
    expect(build({ journeys: [journey(go)] }).line("apply")!.brief!.promise).toBeNull();
  });

  it("다시 연락할 날은 그 정책의 접수 마감보다 앞이다", () => {
    const journeys = [journey({ guideDue: { on: TODAY, at: null }, applyEnd: "2026-12-29" })];
    expect(build({ journeys }).duties.find((line) => line.bucketKey === "b1")!.brief!.againOn).toBe("2026-12-28");
  });
});

describe("오늘 끝낸 일에서 이어진 일", () => {
  const over = { journeys: [journey(go)], policyDocs: [docs(true)] };
  const applyAfter = (...doneToday: DoneFact[]) => build({ ...over, doneToday }).line("apply")!;

  it("같은 정책의 앞 일을 오늘 끝냈으면 그 번호를 싣고 「이어서」다", () => {
    expect(applyAfter(done("docs"))).toMatchObject({ follows: "c1|docs|b1|1", pill: { kind: "next" } });
    expect(applyAfter(done("answer"))).toMatchObject({ follows: "c1|answer|b1|1" });
  });

  it("서류가 남은 신청 줄은 새로 생긴 일이다", () => {
    const line = build({ ...over, policyDocs: [docs(false)], doneToday: [done("answer")] }).line("apply")!;
    expect(line).toMatchObject({ card: "docs", pill: { kind: "added" } });
  });

  it("다른 정책의 일 · 미룬 일 · 앞 일이 아닌 일에서는 이어지지 않는다", () => {
    expect(applyAfter(done("docs", { id: "c1|docs|b2|1", bucketKey: "b2" })).follows).toBeUndefined();
    expect(applyAfter(done("docs", { againOn: "2026-12-28" })).follows).toBeUndefined();
    expect(applyAfter(done("paid")).follows).toBeUndefined();
  });

  it("고객 한 곳의 통화에서 오늘 신청하기로 했으면 그 통화에서 이어진다", () => {
    const call = done("promise", { id: "c1|promise|m:p1|1", bucketKey: null });
    const at = (day: string) => build({ ...over, journeys: [journey({ ...go, decidedAt: new Date(`${day}T01:00:00.000Z`) })], doneToday: [call] }).line("apply")!;
    expect(at(TODAY).follows).toBe(call.id);
    expect(at("2026-12-21").follows).toBeUndefined();
  });

  it("안내 전화에서 한 정책을 신청하기로 했으면, 다른 정책의 안내가 오늘 남아 같은 줄이 서 있어도 신청이 이어진다", () => {
    const call = done("guide", { id: "c1|guide||1", bucketKey: null });
    const journeys = [
      journey({ ...go, guidedAt: new Date(`${TODAY}T00:30:00.000Z`), decidedAt: new Date(`${TODAY}T00:30:00.000Z`) }),
      journey({ id: "j2", bucketKey: "b2", title: "둘째 자금", applyEnd: null }),
    ];
    const { line } = build({ ...over, journeys, turn: { on: TODAY, nextOpenOn: null, ours: true }, doneToday: [call] });
    expect(line("guide")).toMatchObject({ id: call.id, dueOn: TODAY });
    expect(line("apply")!.follows).toBe(call.id);
  });

  it("약속한 안부 전화에서 바로 인터뷰하기로 했으면 그 통화에서 이어진다", () => {
    const call = done("promise", { id: "c1|promise|m:p1|1", bucketKey: null });
    const said = mark({ key: "promise|m:p1|1", on: TODAY, outcome: "interview_now" });
    const after = (over: Over) => build({ interview: interview(), doneToday: [call], ...over }).line("interview")!;
    expect(after({ marks: [said] })).toMatchObject({ reason: "agreed_now", follows: call.id });
    // 다른 까닭으로 선 인터뷰는 오늘 끝낸 약속 전화와 상관이 없다.
    const plain = after({});
    expect(plain.reason).not.toBe("agreed_now");
    expect(plain.follows).toBeUndefined();
  });

  it("입금 확인은 짝지은 성과의 청구에서 이어진다", () => {
    const outcomes = [outcome({ stage: "received", receivedOn: "2026-12-10" })];
    const billed = done("invoice", { id: "c1|invoice|o:o1|1", bucketKey: null });
    const due = { dueOn: TODAY } satisfies Partial<ClaimFact>;
    const paid = (outcomeId?: string) => build({ outcomes, claims: [claim({ ...due, ...(outcomeId && { outcomeId }) })], doneToday: [billed] }).line("paid")!;
    expect(paid("o1").follows).toBe(billed.id);
    expect(paid().follows).toBeUndefined();
  });
});

describe("모든 상태", () => {
  const { steps, stages, duties } = buildDuties({ customers: everyState(), loose: NOBODY }, CLOCK);

  it("단계는 정해진 이름만 쓰고, 끝난 일이 아니면 오늘 할 일의 번호가 실제로 있다", () => {
    expect(steps!.filter(({ step }) => !POLICY_STEPS.includes(step))).toEqual([]);
    expect(Object.values(stages!).filter((stage) => !CUSTOMER_STAGES.includes(stage))).toEqual([]);
    const ids = new Set(duties.map(({ id }) => id));
    expect(steps!.filter(({ dutyId }) => dutyId !== null && !ids.has(dutyId))).toEqual([]);
  });

  it("오늘까지의 고객 줄에는 재료가 있고, 다시 연락할 날과 부탁 기한은 늘 앞날이다", () => {
    const todays = duties.filter((line) => line.customerKey && line.dueOn <= TODAY);
    expect(todays.filter(({ brief }) => !brief)).toEqual([]);
    expect(todays.filter(({ brief }) => brief!.againOn <= TODAY || brief!.askBy <= TODAY)).toEqual([]);
  });
});
