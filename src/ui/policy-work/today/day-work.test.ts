// 고른 일이 어느 카드로 열리고 그 카드에 무엇이 들어가는지 본다.
import { describe, expect, it } from "vitest";

import { customerFacts } from "../../../serve/policy-duty/every-state.fixture";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import { ownerActsOf } from "../../../serve/policy-duty/owner-acts";
import { briefOf } from "../../../serve/policy-duty/steps";
import { commonAskKey, type DutyBrief, type FeedbackPoint, type NeedAnswer, type NeedDoc, type PolicyBrief } from "../../../serve/policy-duty/today-types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCompany } from "../../../serve/policy-work/types";
import type { TalkNote } from "../kit/kit-types";
import type { DutyMoney } from "../work-api";
import { duty } from "../work.fixture";
import { APPLIED, dayPlan, NOT_APPLIED } from "./day-outs";
import type { DayWork } from "./day-types";
import { dayHead, dayWork, firstMarks, lastCall, marksAfter, type DayLook, type DayTools } from "./day-work";
import type { OutPlace } from "./today-outs";

// 2026-12-28 은 월요일이다. 1월 1일(금)과 주말은 쉬는 날이다.
const TODAY = "2026-12-28";
const isDayOff = (day: string) => day === "2027-01-01" || [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

const answer = (key: string, over: Partial<NeedAnswer> = {}): NeedAnswer => ({ key, name: key, ask: `${key} 있으세요?`, more: null, why: null, good: null, bad: null, ...over });
const paper = (key: string, over: Partial<NeedDoc> = {}): NeedDoc => ({ key, name: key, got: false, source: null, how: [], look: [], tell: null, why: null, workdays: null, ...over });
const POLICY: PolicyBrief = {
  bucketKey: "b1",
  name: "디지털 전환 지원",
  pays: "grant",
  amount: "최대 3,000만 원",
  closeOn: "2027-01-23",
  closeNote: null,
  answers: [answer("회사가 낼 돈", { good: "네, 있습니다", bad: "아니요" }), answer("밀린 세금")],
  docs: [paper("재무제표"), paper("사업자등록증", { got: true })],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
};
const BRIEF: DutyBrief = {
  today: TODAY,
  askBy: "2026-12-30",
  tomorrow: "2026-12-29",
  againOn: "2027-01-05",
  careOn: "2027-01-28",
  policy: POLICY,
  others: [],
  interview: null,
  feedback: null,
  promise: "12월 30일(수)까지 답과 서류 보내기",
};
const INTERVIEW: NonNullable<DutyBrief["interview"]> = { filled: 20, total: 23, left: 3, greet: false };
const point = (id: string, over: Partial<FeedbackPoint> = {}): FeedbackPoint => ({ id, from: "ai", title: `의견 ${id}`, why: "", todo: null, bucketKey: null, ...over });
const feedback = (points: FeedbackPoint[]): DutyBrief["feedback"] => ({
  ai: { state: "ready", readyOn: TODAY },
  coach: { state: "none", askedOn: null, answeredOn: null, coachName: null, question: null },
  points,
});

const line = (kind: string, over: Partial<DutyLine> = {}): DutyLine =>
  duty(`c1|${kind}||1`, {
    kind,
    bucketKey: "b1",
    policyTitle: POLICY.name,
    reason: DUTY_KINDS.find((one) => one.kind === kind)?.reasons[0] ?? "",
    fields: DUTY_KINDS.find((one) => one.kind === kind)?.fields ?? [],
    brief: BRIEF,
    ...over,
  });
const place = (kind: string, over: Partial<DutyLine> = {}, staged = true): OutPlace => ({ line: line(kind, over), staged, today: TODAY, isDayOff });
/** 날짜가 빠진 약속. */
const PROMISED = { what: "견적서 보내기", madeOn: "2026-12-21" };
const LOOK: DayLook = { stage: null, marks: {}, feedback: null, money: null, wrote: false, applyUrl: null, category: "정책자금" };
const TOOLS: DayTools = { onMark: null, runFeedback: null, onWrote: null };

type Pick1<W, T> = W extends { type: infer U } ? (T extends U ? W : never) : never;
type Of<T extends DayWork["type"]> = Pick1<DayWork, T>;
function work<T extends DayWork["type"]>(type: T, at: OutPlace, look: Partial<DayLook> = {}, tools: Partial<DayTools> = {}): Of<T> {
  const made = dayWork(at, { ...LOOK, ...look }, { ...TOOLS, ...tools });
  if (made.type !== type) throw new Error(`${type} 카드가 아니라 ${made.type} 카드다`);
  return made as Of<T>;
}
const typeOf = (at: OutPlace): string => dayWork(at, LOOK, TOOLS).type;

describe("어느 카드로 여나", () => {
  it("할 일 종류마다 여는 카드가 정해져 있다", () => {
    const brief = { ...BRIEF, interview: INTERVIEW, feedback: feedback([]) };
    const made = Object.fromEntries(DUTY_KINDS.map(({ kind }) => [kind, typeOf(place(kind, { brief, facts: PROMISED }))]));
    expect(made).toEqual({
      owner: "bench", link: "bench", look_back: "bench", deal: "bench", plan: "bench", proof: "bench", call_note: "bench",
      first_contact: "call", first_guide: "call", guide: "call", answer: "call", promise: "call", set_date: "call", check_in: "call", next_chance: "call",
      interview: "interview", ai_feedback: "ai", coach_feedback: "coach", merge_feedback: "merge",
      basics: "docs", docs: "docs", apply: "apply", contract: "step",
      review: "pick", received: "pick", invoice: "pick", paid: "pick",
      fill: made.fill,
    });
    expect([typeOf(place("fill", { reason: "no_date" })), typeOf(place("fill", { reason: "no_stage" }))]).toEqual(["fill", "bench"]);
  });

  it("말과 글의 재료가 없거나 신청 단계를 저장할 수 없으면 지금 쓰는 작업판을 연다", () => {
    expect(typeOf(place("guide", { brief: undefined }))).toBe("bench");
    expect(typeOf(place("apply", {}, false))).toBe("bench");
    expect(typeOf(place("interview", { brief: BRIEF }))).toBe("bench");
  });

  it("이야기가 끊긴 고객의 인터뷰는 질문이 아니라 통화부터 연다", () => {
    const brief = { ...BRIEF, policy: null, interview: INTERVIEW };
    expect(typeOf(place("interview", { silent: true, card: "quiet", bucketKey: null, brief }))).toBe("call");
    expect(typeOf(place("interview", { bucketKey: null, brief }))).toBe("interview");
  });

  it("받을 것이 남은 신청은 서류 받기로 열고, 다 받은 뒤에도 그 카드에 머문다", () => {
    const ask = { factKey: "tax", label: "납세증명서", doc: "납세증명서", ask: "", policyCount: 1, got: false };
    expect(typeOf(place("apply", { asks: [ask] }))).toBe("docs");
    expect(typeOf(place("apply", { card: "docs", asks: [{ ...ask, got: true }] }))).toBe("docs");
    expect(typeOf(place("apply", { card: "apply", asks: [{ ...ask, got: true }] }))).toBe("apply");
    // 접수가 끝났으면 서류를 더 받아도 신청할 수 없다.
    expect(typeOf(place("apply", { reason: "apply_closed", applyEnd: "2026-12-24", asks: [ask] }))).toBe("pick");
  });
});

describe("연락 끊긴 고객의 차례", () => {
  it("정책을 안내한 뒤 끊겼으면 마감 · 물을 것 · 받을 서류를 적는다", () => {
    expect(work("call", place("answer", { silent: true })).plan).toEqual([
      { name: "신청할지 전화로 묻기", text: "디지털 전환 지원 마감이 26일 남았습니다." },
      { name: "답과 서류 받기", text: "회사가 낼 돈, 밀린 세금을 묻고, 재무제표를 받습니다." },
      { name: "신청하기", text: "서류를 다 받으면 이어집니다." },
    ]);
    expect(work("call", place("answer")).plan).toEqual([]);
  });

  it("마감 날짜와 받을 것이 자료에 없으면 지어내지 않는다", () => {
    const plan = (over: Partial<PolicyBrief>) => work("call", place("answer", { silent: true, brief: { ...BRIEF, policy: { ...POLICY, ...over } } })).plan.map(({ text }) => text);
    expect(plan({ closeOn: null, answers: [], docs: [] })).toEqual(["신청 마감 날짜가 자료에 없습니다.", "더 묻거나 받을 것이 없습니다.", "신청하기로 하면 바로 이어집니다."]);
    expect(plan({ closeOn: null, closeNote: "예산이 다 쓰이면 끝남" })[0]).toBe("신청은 예산이 다 쓰이면 끝납니다.");
    expect(plan({ closeOn: TODAY, answers: [] }).slice(0, 2)).toEqual(["오늘이 디지털 전환 지원 마감입니다.", "재무제표를 받습니다."]);
    expect(plan({ docs: ["가", "나", "다", "라", "마"].map((key) => paper(key)), answers: [] })[1]).toBe("가, 나, 다, 라, 마를 받습니다.");
  });

  it("한 번도 이야기하지 못한 고객은 첫 인사부터, 안 받은 고객은 다시 전화하기부터다", () => {
    const brief = { ...BRIEF, policy: null, interview: { ...INTERVIEW, greet: true } };
    const plan = (over: Partial<DutyLine>) => work("call", place("first_contact", { silent: true, bucketKey: null, brief, ...over })).plan;
    expect(plan({})).toEqual([
      { name: "첫 인사하고 인터뷰 날짜 잡기", text: "고객이 아직 담당자를 모릅니다." },
      { name: "기업상태표 인터뷰 하기", text: "전화로 기업상태표의 빈칸을 채웁니다." },
      { name: "AI·강사 피드백 받기", text: "인터뷰를 마치면 바로 이어집니다." },
    ]);
    expect(plan({ missedCount: 2 })[0]).toEqual({ name: "다시 전화하기", text: "안 받으면 통화할 시각을 묻는 카톡을 남깁니다." });
    // 남은 칸이 몇 개든 칸 이름을 늘어놓지 않는다.
    for (const left of [0, 4, 5, 66]) {
      expect(plan({ brief: { ...brief, interview: { ...INTERVIEW, greet: true, left } } })[1]).toEqual({ name: "기업상태표 인터뷰 하기", text: "전화로 기업상태표의 빈칸을 채웁니다." });
    }
  });

  it("인터뷰를 이미 마친 고객에게 인터뷰를 다시 하라고 하지 않는다", () => {
    const names = (stage: DayLook["stage"]) => work("call", place("set_date", { silent: true, bucketKey: null, facts: PROMISED, brief: { ...BRIEF, policy: null } }), { stage }).plan.map(({ name }) => name);
    expect(names("interview")).toEqual(["다시 전화하기", "기업상태표 인터뷰 하기", "AI·강사 피드백 받기"]);
    expect(names("feedback")).toEqual(["다시 전화하기", "AI·강사 피드백 받기", "맞는 정책 안내하기"]);
    expect(names("guide")).toEqual(["다시 전화하기", "맞는 정책 안내하기", "답과 서류 받기"]);
  });
});

describe("지난 통화에서 들은 말", () => {
  const note = (text: string, over: Partial<TalkNote> = {}): TalkNote => ({ id: text, day: "2026-12-18", how: "phone", text, ...over });
  const last = (...talks: TalkNote[]) => lastCall({ talks, promise: null });

  it("받지 않은 전화를 빼고 마지막으로 통화한 것을 고른다", () => {
    expect(last(note("부재", { missed: true }), note("바쁘다고 했습니다."), note("옛 통화"))).toEqual({ on: "2026-12-18", text: "바쁘다고 했습니다." });
    // 통화 뒤에 카톡을 나눴으면 그 통화가 마지막 이야기가 아니다.
    expect(last(note("카톡", { how: "talk" }), note("바쁘다고 했습니다."))).toBeNull();
    expect([last(), lastCall("loading"), lastCall("failed")]).toEqual([null, null, null]);
  });

  it("다시 거는 전화의 첫마디가 그 말로 시작한다", () => {
    const at = place("interview", { silent: true, bucketKey: null, facts: { talkedOn: "2026-12-18" }, brief: { ...BRIEF, policy: null, interview: INTERVIEW } });
    const first = (said: DayLook["said"]) => work("call", at, { said }).words(null, {}).say[0];
    expect(first({ on: "2026-12-18", text: "연말에 바쁘다고 했습니다." })).toBe("대표님, 안녕하세요. WEDLY 담당자입니다. 지난 12월 18일에 연말에 바쁘다고 하셔서 오늘 다시 전화드렸습니다.");
    expect(first(null)).toBe("대표님, 안녕하세요. WEDLY 담당자입니다. 12월 18일에 말씀 나눈 뒤 오늘 다시 전화드렸습니다.");
  });
});

describe("전화하는 일", () => {
  it("고른 결과와 적은 날에 따라 글이 바뀌고, 저장할 수 없는 까닭을 미리 말한다", () => {
    const made = work("call", place("guide"));
    expect(made.choices.map(({ id }) => id)).toEqual(["go", "think", "missed", "no", "callback"]);
    expect(made.choices.map(({ id }) => id)).toContain(made.missedId);
    const talk = (date: string, time: string) => made.words("callback", { date, time }).talk.after;
    expect(talk("2027-01-04", "10:30")).not.toBe(talk("2027-01-05", "14:00"));
    expect(made.miss?.("callback", { date: "2027-01-01", time: "10:00" })).toMatch(/쉬는|근무/);
    expect(made.label).toBe("통화 결과 저장");
  });

  it("바로 인터뷰하기로 하면 보낼 글이 없는 까닭을 적는다", () => {
    const made = work("call", place("first_contact", { bucketKey: null, brief: { ...BRIEF, policy: null, interview: INTERVIEW } }));
    expect(made.choices.filter(({ none }) => none).map(({ id }) => id)).toEqual(["interview_now"]);
    expect(made.words("interview_now", {}).talk.after).toBeNull();
  });
});

describe("답과 서류", () => {
  it("정책의 답과 서류를 받은 것까지 한 목록으로 보인다", () => {
    const made = work("docs", place("apply", { card: "docs" }));
    expect(made).toMatchObject({ now: 2, told: false, label: "모두 받았어요" });
    expect(made.items.map(({ kind, id }) => `${kind}:${id}`)).toEqual(["ask:회사가 낼 돈", "ask:밀린 세금", "paper:재무제표", "paper:사업자등록증"]);
    // 어느 답이 맞는지 자료가 아는 줄에만 안 되는 답이 있다.
    expect(made.items.flatMap((item) => (item.kind === "ask" ? [[item.ask.good, item.ask.bad]] : []))).toEqual([["네, 있습니다", "아니요"], ["답 들음", null]]);
  });

  it("표시할 때마다 부탁하는 말과 글에서 빠지고, 다 받아도 카드가 깨지지 않는다", () => {
    const talk = (marks: DayLook["marks"]) => work("docs", place("apply", { card: "docs" }), { marks }).words?.talk.after ?? "";
    expect(talk({ 사업자등록증: "받음" })).toContain("재무제표");
    expect(talk({ 사업자등록증: "받음", 재무제표: "받음" })).not.toContain("재무제표");
    const all = Object.fromEntries([...POLICY.answers, ...POLICY.docs].map(({ key }) => [key, "받음"]));
    expect(typeOf(place("apply", { card: "docs" }))).toBe("docs");
    expect(work("docs", place("apply", { card: "docs" }), { marks: all }).items).toHaveLength(4);
  });

  it("처음 표시는 자료에 적힌 받은 서류이고, 저장한 표시가 그 위에 얹힌다", () => {
    expect(firstMarks(line("docs"), null)).toEqual({ 사업자등록증: "받음" });
    expect(firstMarks(line("docs"), { "밀린 세금": "아니요" })).toEqual({ 사업자등록증: "받음", "밀린 세금": "아니요" });
    const ask = { factKey: "tax", label: "납세증명서", doc: "납세증명서", ask: "", policyCount: 1, got: true };
    expect(firstMarks(line("basics", { brief: { ...BRIEF, policy: null }, asks: [ask] }), null)).toEqual({ tax: "받음" });
  });

  it("방금 끈 표시는 저장 답이 와도 되살아나지 않는다", () => {
    // 이미 받은 서류를 끄면 저장된 표시에는 그 서류가 없고, 자료에는 받은 것으로 남아 있다.
    expect(marksAfter(line("docs"), { 재무제표: "받음" }, { 재무제표: "받음" })).toEqual({ 재무제표: "받음" });
    // 화면에 켜 둔 것과 다른 사람이 저장한 것은 그대로 둔다.
    expect(marksAfter(line("docs"), { "밀린 세금": "아니요" }, { 사업자등록증: "받음" })).toEqual({ 사업자등록증: "받음", "밀린 세금": "아니요" });
  });

  it("공통 서류는 이름만이 아니라 받는 곳 · 차례 · 볼 글자까지 있는 서류 줄이 된다", () => {
    const papers = [paper("taxNat", { name: "국세 완납증명서", source: "홈택스", how: ["로그인하기", "완납증명서 누르기"], look: ["뗀 날짜"], why: "밀린 세금이 없는지 봐요." })];
    const asks = [{ factKey: commonAskKey("taxNat"), label: "", doc: "국세 완납증명서", ask: "", policyCount: 1, got: false }];
    const { items } = work("docs", place("basics", { bucketKey: null, policyTitle: null, asks, brief: { ...BRIEF, policy: null, papers } }));
    expect(items).toEqual([
      expect.objectContaining({ kind: "paper", id: "common:taxNat", name: "국세 완납증명서", paper: { from: "홈택스", how: ["로그인하기", "완납증명서 누르기"], look: ["뗀 날짜"] } }),
    ]);
  });

  it("정책 없는 기본 자료는 길을 그리지 않고, 말로 답할 것과 서류를 가른다", () => {
    const base = { policyCount: 1, got: false };
    const asks = [
      { ...base, factKey: "a", label: "직원 수", doc: "", ask: "" },
      { ...base, factKey: "b", label: "납세증명서", doc: "국세 납세증명서", ask: "", source: "홈택스" },
      { ...base, factKey: "c", label: "밀린 세금", doc: "", ask: "밀린 세금이 있나요?", held: "국세 완납증명서" },
    ];
    const made = work("docs", place("basics", { bucketKey: null, brief: { ...BRIEF, policy: null }, asks }));
    expect(made.now).toBeNull();
    expect(made.items).toMatchObject([
      { kind: "ask", id: "a", why: null, ask: { q: "직원 수를 알려 주세요.", good: "답 들음", bad: null } },
      { kind: "paper", id: "b", name: "국세 납세증명서", paper: { from: "홈택스" } },
      { kind: "ask", id: "c", why: "받아 둔 국세 완납증명서에 적혀 있으면 여쭤보지 않아도 됩니다.", ask: { q: "밀린 세금이 있나요?" } },
    ]);
  });

  it("오늘 통화에서 이어진 일이면 말과 글을 접어 둔다", () => {
    expect(work("docs", place("apply", { card: "docs", follows: "c1|guide||1" })).told).toBe(true);
  });
});

describe("신청과 그 뒤", () => {
  it("다 적은 신청서는 내는 단계에서 시작하고, 신청 화면 주소는 웹 주소만 연다", () => {
    const at = place("apply");
    expect([work("apply", at).start, work("apply", at, { wrote: true }).start]).toEqual([3, 4]);
    const url = (applyUrl: string | null) => work("apply", at, { applyUrl }).url;
    expect([url("https://example.go.kr/apply"), url("javascript:alert(1)"), url("신청은 방문 접수"), url(null)]).toEqual(["https://example.go.kr/apply", null, null, null]);
  });

  it("정책 종류를 모르는 신청만 종류를 묻는다", () => {
    const ids = (category: string | null) => work("apply", place("apply"), { category }).fields.map(({ id }) => id);
    expect([ids("정책자금"), ids("기타"), ids(null)]).toEqual([["receipt"], ["receipt", "kind"], ["receipt", "kind"]]);
  });

  it("접수가 끝난 신청은 신청했는지만 고르고, 고른 것은 모두 저장할 수 있다", () => {
    const at = place("apply", { reason: "apply_closed", applyEnd: "2026-12-24" });
    const made = work("pick", at);
    expect(made.choices.map(({ id }) => id)).toEqual([APPLIED, NOT_APPLIED]);
    expect(made.words(null, {})).toBeNull();
    const plans = [
      dayPlan(at, { how: "result", id: APPLIED, values: { receipt: "2026-1", on: "2026-12-24" }, sent: null }),
      dayPlan(at, { how: "result", id: NOT_APPLIED, values: { reason: "기타" }, sent: null }),
    ];
    expect(plans.map((plan) => typeof plan)).toEqual(["object", "object"]);
  });

  it("심사 결과는 떨어졌을 때만 말이 있고, 입금 확인은 고르기 전부터 말이 있다", () => {
    const review = work("pick", place("review"));
    expect([review.words(null, {}), review.words("won", {}), review.now]).toEqual([null, null, 5]);
    expect(review.words("lost", {})?.say.length).toBeGreaterThan(0);
    expect(work("pick", place("received")).words(null, {})?.say.length).toBeGreaterThan(0);
  });

  it("성공보수는 이미 들어온 돈을 빼고 채운다", () => {
    const at = place("paid");
    const amount = (money: DayLook["money"]) => work("pick", at, { money }).choices.find(({ id }) => id === "paid")?.fields?.find(({ id }) => id === "amount")?.value;
    expect(amount({ grant: 30_000_000, rate: 10, fee: 3_000_000, paid: 1_000_000 })).toBe("2000000");
    expect(amount(null)).toBe("");
  });

  it("선정된 뒤에는 약정 단계의 그림을 보며 알린다", () => {
    expect(work("step", place("contract"))).toMatchObject({ now: 6, label: "대표님께 알렸어요" });
  });
});

describe("인터뷰와 피드백", () => {
  it("인터뷰 카드는 채운 칸의 수와 말 · 글만 담는다 — 질문 목록도 답 표시도 없다", () => {
    const at = place("interview", { bucketKey: null, brief: { ...BRIEF, policy: null, interview: INTERVIEW } });
    const made = work("interview", at);
    expect(Object.keys(made).sort()).toEqual(["filled", "label", "papers", "total", "type", "words"]);
    expect(made).toMatchObject({ filled: 20, total: 23, label: "인터뷰 마쳤어요" });
    expect(made.words.needs).toEqual([]);
    expect(made.words.talk.after).toContain("회사 이야기를 자세히 들려주셔서 감사해요.");
    expect(made.words.talk.after).not.toContain("답해 주실 것");
  });

  it("질문 66개가 있는 고객이어도 차례(planOf) · 통화 카드 · 인터뷰 카드에 질문이 하나도 없다", () => {
    const asks = Array.from({ length: 66 }, (_, i) => {
      const no = String(i + 1).padStart(2, "0");
      return { key: `q${no}`, name: `질문이름${no}`, ask: `질문말${no}`, why: `질문까닭${no}` };
    });
    const facts = customerFacts({ interview: { filled: 0, total: 66, asks, doneOn: null, version: 1 } });
    /** 서버가 만드는 것과 같은 길 — 빈칸 66개가 있는 자료에서 `brief` 를 만든다. */
    const served = (kind: string, over: Partial<DutyLine> = {}): OutPlace => {
      const at = place(kind, { bucketKey: null, policyTitle: null, ...over });
      return { ...at, line: { ...at.line, brief: briefOf(at.line, facts, { today: TODAY, isDayOff }) } };
    };
    const calls = [
      work("call", served("first_contact", { silent: true })),
      work("call", served("interview", { silent: true })),
      work("call", served("promise", { silent: true, reason: "promised_care" })),
    ];
    // 살펴볼 차례와 카드가 실제로 만들어지는지부터 본다.
    for (const card of calls) expect(card.plan.map(({ name }) => name)).toContain("기업상태표 인터뷰 하기");
    const interview = work("interview", served("interview"));
    expect(interview).toMatchObject({ filled: 0, total: 66 });
    // 글을 만드는 것은 함수라 글자로 바꾸면 빠진다. 결과마다 불러서 함께 본다.
    const spoken = calls.flatMap((card) => [null, ...card.choices.map(({ id }) => id)].map((id) => card.words(id, { date: "2027-01-07" })));
    const made = JSON.stringify([calls, spoken, interview]);
    expect(asks.flatMap(({ name, ask, why }) => [name, ask, why]).filter((word) => made.includes(word))).toEqual([]);
  });

  it("AI 피드백은 방금 읽은 것이 앞서고, 없으면 자료의 AI 의견을 보인다", () => {
    const at = place("ai_feedback", { brief: { ...BRIEF, feedback: feedback([point("1"), point("2", { from: "coach" })]) } });
    expect(work("ai", at)).toMatchObject({ state: "ready", items: ["의견 1"], run: null });
    expect(work("ai", at, { feedback: { state: "failed", runId: null, items: [], failure: "통화 기록이 없습니다." } })).toMatchObject({ state: "failed", failure: "통화 기록이 없습니다." });
  });

  it("강사에게는 AI 의견을 물어보고, 답을 기다리는 날에는 확인만 한다", () => {
    const brief = { ...BRIEF, feedback: feedback([point("1", { why: "금액이 큽니다." }), point("2", { from: "coach" })]) };
    expect(work("coach", place("coach_feedback", { brief })).items).toEqual([{ id: "1", name: "의견 1", text: "금액이 큽니다." }]);
    const read = { state: "ready" as const, runId: "r1", items: ["견적서는 몇 장 필요한가요?"], failure: null };
    expect(work("coach", place("coach_feedback", { brief: { ...BRIEF, feedback: feedback([]) } }), { feedback: read }).items).toEqual([{ id: "ai:0", name: "견적서는 몇 장 필요한가요?" }]);
    const waiting = place("coach_feedback", { reason: "coach_waiting", brief });
    expect(work("coach", waiting)).toMatchObject({ items: [], pass: work("coach", waiting).label });
    expect(dayPlan(waiting, { how: "done", sent: null })).toMatchObject({ label: "강사 답 확인함" });
  });

  it("할 일로 넣을 의견에는 누구의 의견인지 붙는다", () => {
    const points = [point("1", { from: "both", todo: "의견 1" }), point("2", { from: "coach", todo: "견적서 두 곳에서 받기" }), point("3", { todo: null })];
    expect(work("merge", place("merge_feedback", { brief: { ...BRIEF, feedback: feedback(points) } })).items).toEqual([
      { id: "1", name: "의견 1", text: "AI·강사 같은 의견" },
      { id: "2", name: "의견 2", text: "강사 의견 · 넣을 일: 견적서 두 곳에서 받기" },
    ]);
  });

  it("강사 피드백만 있고 추린 의견이 없으면 「넣을 것이 없다」가 아니라 그 피드백을 읽으라고 한다", () => {
    const bare = { ...feedback([])!, ai: { state: "none" as const, readyOn: null } };
    for (const brief of [{ ...BRIEF, feedback: bare }, { ...BRIEF, feedback: null }]) {
      const merge = work("merge", place("merge_feedback", { brief }));
      expect(merge).toMatchObject({ items: [], read: "강사 피드백 열기", pass: "확인했어요" });
      expect(merge.none).toBe("올라온 강사 피드백을 읽고, 이 고객에게 할 일을 정하세요.");
    }
    // 추린 의견이 있는데 넣을 일이 없는 것은 읽은 뒤의 답이다.
    const none = work("merge", place("merge_feedback", { brief: { ...BRIEF, feedback: feedback([point("1", { todo: null })]) } }));
    expect(none.none).toBe("의견 가운데 할 일로 넣을 것이 없습니다.");
    expect(none.read).toBeUndefined();
  });
});

describe("성공보수 청구하기", () => {
  it("「이미 입금됨」만 카톡 없이 끝낼 수 있다", () => {
    const { choices } = work("pick", place("invoice", { reason: "not_claimed", facts: { receivedOn: "2026-12-24" } }));
    expect(choices.map(({ id, noTalk }) => [id, noTalk])).toEqual([["invoiced", undefined], ["paid", true]]);
    // 입금 확인은 먼저 여쭙는 전화라 그대로 보낸 뒤에 끝낸다.
    const paid = work("pick", place("paid", { reason: "not_paid", facts: { claimedOn: "2026-12-18" } }));
    expect(paid.choices.filter(({ noTalk }) => noTalk)).toEqual([]);
  });
});

describe("함께 부탁할 서류와 대표님 할 일", () => {
  const papers = [paper("국세 완납증명서")];

  it("전화와 인터뷰 카드에 함께 부탁할 서류가 실린다", () => {
    const brief = { ...BRIEF, policy: null, interview: INTERVIEW, papers };
    expect(work("call", place("first_contact", { bucketKey: null, brief })).papers).toEqual(papers);
    expect(work("interview", place("interview", { bucketKey: null, brief })).papers).toEqual(papers);
    expect(work("call", place("first_contact", { bucketKey: null, brief: { ...brief, papers: undefined } })).papers).toBeUndefined();
  });

  it("카드 머리의 대표님 할 일은 지금 단계부터이고, 단계나 정책을 모르거나 남은 일이 없으면 없다", () => {
    const owner = (step: DayLook["step"], over: Partial<DutyLine> = {}) => dayHead(line("docs", over), TODAY, null, { ...LOOK, step }, "loading").owner;
    expect(owner("send")).toEqual({ policy: POLICY.name, acts: ownerActsOf(POLICY, "send") });
    expect([owner("fee"), owner(null), owner(undefined), owner("send", { brief: { ...BRIEF, policy: null } })]).toEqual([null, null, null, null]);
  });
});

describe("카드 머리", () => {
  const COMPANY = { customerKey: "c1", companyName: "가나다식품", industry: " 식품 제조 ", employees: 12, phone: " " } as WorkCompany;

  it("빈 전화번호와 업종은 없는 것으로 본다", () => {
    expect(dayHead(line("guide"), TODAY, COMPANY, { stage: "guide", money: null }, "loading")).toMatchObject({ field: "식품 제조", people: 12, phone: null, stage: "guide", talks: [], talksState: "loading" });
    expect(dayHead(line("guide"), TODAY, null, { stage: null, money: null }, "failed")).toMatchObject({ field: null, people: null, phone: null, talksState: "failed" });
  });

  it("까닭은 계약과 입금 기록의 금액 · 비율까지 말한다 (card-55, card-56)", () => {
    const money = { grant: 10_000_000, rate: 10, fee: 1_000_000, paid: null };
    const why = (kind: string, over: Partial<DutyLine>, seen: DutyMoney | null) => dayHead(line(kind, over), TODAY, COMPANY, { stage: null, money: seen }, "loading").why;
    const came = { reason: "not_claimed", facts: { receivedOn: "2026-12-24" } };
    expect(why("invoice", came, money)).toBe("목요일에 지원금 1,000만 원이 들어왔습니다. 계약서의 성공보수는 10%입니다. 보낼 카톡 글은 아래에 있습니다. 청구서는 담당자가 붙여 보냅니다.");
    // 금액을 볼 수 없는 사람에게는 말하지 않는다.
    expect(why("invoice", came, null)).toBe("목요일에 지원금이 들어왔습니다. 보낼 카톡 글은 아래에 있습니다. 청구서는 담당자가 붙여 보냅니다.");
    expect(why("received", { reason: "cash_day", facts: { cashOn: TODAY } }, money)).toBe("디지털 전환 지원 1,000만 원이 오늘 들어올 예정입니다.");
  });

  it("어느 고객인지 모르면 이야기가 없다고 하지 않고, 줄이 아는 약속은 보여 준다", () => {
    expect(dayHead(line("promise", { customerKey: "" }), TODAY, null, { stage: null, money: null }, "nobody")).toMatchObject({ talks: [], talksState: "nobody", promise: BRIEF.promise });
  });

  it("약속은 다시 읽은 이야기를 따른다", () => {
    const talks = [{ id: "t1", day: TODAY, how: "phone" as const, text: "신청하기로 함" }];
    expect(dayHead(line("guide"), TODAY, COMPANY, { stage: null, money: null }, "loading").promise).toBe(BRIEF.promise);
    expect(dayHead(line("guide"), TODAY, COMPANY, { stage: null, money: null }, { talks, promise: null })).toMatchObject({ promise: null, talks, talksState: "ready" });
  });
});
