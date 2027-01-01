// 「오늘 할 일」 새 화면의 일 이름 · 까닭 · 끝내기 단추(2026-12-28 승인). 승인 계약의 문장을 글자 그대로 견준다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLOCK, everyState } from "./every-state.fixture";
import { DUTY_KINDS } from "./kinds";
import { buildDuties } from "./rules";
import { quietSay, todayWork, workName } from "./today-work";
import { commonAskKey, type DutyBrief, type NeedDoc, type PolicyBrief } from "./today-types";
import type { DutyAsk, DutyLine } from "./types";

// 2026-12-28 은 월요일이다.
const TODAY = "2026-12-28";
const THURSDAY = "2026-12-24";

const policy = (over: Partial<PolicyBrief> = {}): PolicyBrief => ({
  bucketKey: "b1",
  name: "수출 바우처",
  pays: "grant",
  amount: null,
  closeOn: null,
  closeNote: null,
  answers: [],
  docs: [],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
  ...over,
});
const brief = (over: Partial<DutyBrief> = {}): DutyBrief => ({
  today: TODAY,
  askBy: "2026-12-30",
  tomorrow: "2026-12-29",
  againOn: "2027-01-04",
  careOn: "2027-01-28",
  policy: null,
  others: [],
  interview: null,
  feedback: null,
  promise: null,
  ...over,
});
const withPolicy = (over: Partial<PolicyBrief> = {}) => ({ brief: brief({ policy: policy(over) }) });

const line = (kind: string, over: Partial<DutyLine> = {}): DutyLine => ({
  id: "d1",
  kind,
  group: "contact",
  customerKey: "c1",
  companyName: "가나상사",
  ownerName: "김담당",
  ownerRole: "consultant",
  bucketKey: "b1",
  policyTitle: "수출 바우처",
  journeyId: null,
  attempt: 1,
  ref: null,
  markKey: "m1",
  reason: "",
  facts: {},
  dueOn: TODAY,
  dueAt: null,
  movedFrom: null,
  applyEnd: null,
  asks: [],
  doneWhen: "",
  contact: DUTY_KINDS.find((one) => one.kind === kind)?.contact ?? null,
  fields: [],
  version: 0,
  ...over,
});
const ask = (label: string, got = false): DutyAsk => ({ factKey: label, label, doc: "", ask: "", policyCount: 1, got });
const work = (kind: string, over: Partial<DutyLine> = {}) => todayWork(line(kind, over), TODAY)!;
const why = (kind: string, over: Partial<DutyLine> = {}) => work(kind, over).why;
const title = (kind: string, over: Partial<DutyLine> = {}) => work(kind, over).title;
const quiet = (days: number, over: Partial<DutyLine> = {}): Partial<DutyLine> => ({
  silent: true,
  pill: { tone: "late", kind: "days", days },
  card: "quiet",
  ...over,
});

describe("승인 계약의 문장", () => {
  it.each<[string, string, Partial<DutyLine>, string, string, string]>([
    [
      "card-46",
      "promise",
      { reason: "promised_contact", time: "14:00", facts: { madeOn: THURSDAY, dueTime: "14:00" } },
      "약속한 전화 하기",
      "목요일 통화에서 오늘 14시에 다시 통화하기로 했습니다.",
      "통화 결과 저장",
    ],
    [
      "card-47",
      "docs",
      { asks: [ask("재무제표"), ask("주주명부", true)], ...withPolicy({ owedOn: "2026-12-27", closeOn: "2027-01-05" }) },
      "수출 바우처, 모자란 것 1가지 받기",
      "어제까지 받기로 한 재무제표가 아직 오지 않았습니다. 신청 마감은 1월 5일입니다.",
      "모두 받았어요",
    ],
    [
      "card-47 두 가지",
      "docs",
      { asks: [ask("견적서"), ask("설비 목록")], ...withPolicy({ owedOn: "2026-12-27", closeOn: "2027-01-09" }) },
      "수출 바우처, 모자란 것 2가지 받기",
      "어제까지 받기로 한 견적서와 설비 목록이 아직 오지 않았습니다. 신청 마감은 1월 9일입니다.",
      "모두 받았어요",
    ],
    [
      "list-27",
      "apply",
      { card: "docs", applyEnd: "2027-01-05", asks: [ask("재무제표"), ask("사업자등록증명")] },
      "수출 바우처, 모자란 것 2가지 받기",
      "받을 것은 재무제표, 사업자등록증명입니다. 신청 마감은 1월 5일입니다.",
      "신청했어요",
    ],
    [
      "card-48",
      "apply",
      { card: "apply", applyEnd: "2027-01-05", facts: { docsLeft: 0, docsAll: 4 } },
      "수출 바우처 신청하기",
      "서류 4개를 모두 받았습니다. 마감은 1월 5일입니다.",
      "신청했어요",
    ],
    [
      "list-29",
      "apply",
      { card: "apply", applyEnd: "2027-01-05", follows: "c1|docs|b1|1", facts: { docsLeft: 0, docsAll: 4 } },
      "수출 바우처 신청하기",
      "모든 조건이 맞습니다. 마감은 1월 5일입니다.",
      "신청했어요",
    ],
    [
      "card-49",
      "interview",
      { reason: "assigned", facts: { startedOn: TODAY } },
      "기업상태표 인터뷰 하기",
      "오늘 해피콜이 끝나고 내 고객으로 배정되었습니다.",
      "인터뷰 마쳤어요",
    ],
    ["quiet-18", "interview", { reason: "agreed_now" }, "기업상태표 인터뷰 하기", "방금 통화에서 바로 인터뷰하기로 했습니다.", "인터뷰 마쳤어요"],
    [
      "card-50",
      "ai_feedback",
      { reason: "interviewed", facts: { interviewedOn: THURSDAY } },
      "AI 피드백 받기",
      "목요일에 기업상태표 인터뷰를 마쳤습니다.",
      "확인했어요",
    ],
    [
      "card-51",
      "coach_feedback",
      { reason: "ai_checked" },
      "강사 피드백 받기",
      "AI 피드백을 확인했습니다. 이제 강사에게 물어볼 차례입니다.",
      "강사에게 보내기",
    ],
    [
      "card-52",
      "merge_feedback",
      { reason: "coach_answered", brief: brief({ feedback: { ai: { state: "ready", readyOn: TODAY }, coach: { state: "answered", askedOn: null, answeredOn: TODAY, coachName: null, question: null }, points: [] } }) },
      "강사 의견 보고 할 일 정하기",
      "강사 피드백이 도착했습니다. AI 피드백과 함께 정리했습니다.",
      "고른 것을 할 일로 넣기",
    ],
    ["card-52 AI 피드백 없이 강사 피드백만 올라온 고객", "merge_feedback", { reason: "coach_answered" }, "강사 의견 보고 할 일 정하기", "강사 피드백이 도착했습니다.", "고른 것을 할 일로 넣기"],
    [
      "card-50 인터뷰를 마친 날이 안 적힌 고객",
      "ai_feedback",
      { reason: "interviewed", facts: { interviewedOn: null, filled: 41, total: 66 } },
      "AI 피드백 받기",
      "기업상태표 66칸 가운데 41칸이 채워져 있습니다.",
      "확인했어요",
    ],
    [
      "card-53",
      "guide",
      { reason: "turn", bucketKey: null, policyTitle: null, facts: { found: 3, closesOn: "2027-01-05", startOn: TODAY } },
      "맞는 정책 안내하기",
      "맞는 정책이 3건입니다. 가장 빠른 마감이 1월 5일이라 오늘 준비를 시작해야 합니다.",
      "통화 결과 저장",
    ],
    [
      "card-58",
      "guide",
      { reason: "turn", bucketKey: null, policyTitle: null, follows: "c1|merge_feedback||1", facts: { found: 3, closesOn: "2027-01-05", startOn: TODAY } },
      "맞는 정책 안내하기",
      "강사 의견까지 정리했습니다. 맞는 정책이 3건이고 가장 빠른 마감이 1월 5일입니다.",
      "통화 결과 저장",
    ],
    ["card-54", "review", { reason: "result_day", facts: { resultOn: TODAY } }, "심사 결과 확인하기", "수출 바우처 발표일이 오늘입니다.", "결과 저장"],
    [
      "card-55",
      "received",
      { reason: "cash_day", facts: { cashOn: TODAY, selectedOn: "2026-12-10" }, ...withPolicy({ fee: { rate: null, amount: null, received: 40_000_000 } }) },
      "지원금이 들어왔는지 확인하기",
      "수출 바우처 4,000만 원이 오늘 들어올 예정입니다.",
      "확인 결과 저장",
    ],
    [
      "list-28",
      "contract",
      { reason: "selected_tell", facts: { selectedOn: TODAY }, ...withPolicy() },
      "수출 바우처, 협약하고 쓰기",
      "선정되었습니다. 협약(기관과 하는 약속)을 문서로 적은 뒤에 돈을 씁니다.",
      "대표님께 알렸어요",
    ],
    [
      "quiet-05",
      "answer",
      quiet(9, { reason: "no_answer", facts: { guidedOn: "2026-12-19" } }),
      "신청할지 전화로 묻기",
      "정책을 안내한 뒤 9일 동안 나눈 이야기가 없습니다. 다음 일정도 없습니다.",
      "통화 결과 저장",
    ],
    [
      "quiet-09",
      "answer",
      quiet(12, { reason: "not_answered", missedCount: 3, facts: { missedOn: "2026-12-24" } }),
      "다시 전화하고, 안 받으면 카톡 남기기",
      "전화를 3번 걸었지만 받지 않았습니다. 12일 동안 나눈 이야기가 없습니다.",
      "통화 결과 저장",
    ],
    [
      "quiet-12",
      "first_contact",
      quiet(8, { reason: "newly_assigned" }),
      "첫 인사 전화 하기",
      "배정되고 8일 동안 한 번도 이야기하지 못했습니다. 다음 일정도 없습니다.",
      "통화 결과 저장",
    ],
  ])("%s", (_, kind, over, wantTitle, wantWhy, main) => {
    expect(todayWork(line(kind, over), TODAY)).toEqual({ title: wantTitle, why: wantWhy, main });
  });

  it("이야기가 끊긴 고객의 인터뷰는 전화부터라 「통화 결과 저장」으로 끝낸다", () => {
    const meet = (left: number, over: Partial<DutyLine> = {}) =>
      work("interview", quiet(11, { reason: "blank_left", brief: brief({ interview: { filled: 0, total: 2, left, greet: false } }), ...over })).main;
    expect(meet(2)).toBe("통화 결과 저장");
    expect(meet(1)).toBe("통화 결과 저장");
    // 남은 칸이 없거나 방금 이야기했으면 인터뷰를 마치는 일이다.
    expect(meet(0)).toBe("인터뷰 마쳤어요");
    expect(meet(2, { silent: undefined, reason: "agreed_now" })).toBe("인터뷰 마쳤어요");
  });
});

describe("지난 날을 부르는 말", () => {
  it.each([
    [TODAY, "오늘 "],
    ["2026-12-27", "어제 "],
    ["2026-12-26", "토요일에 "],
    ["2026-12-22", "화요일에 "],
    ["2026-12-21", "12월 21일에 "],
    ["어제쯤", ""],
    ["", ""],
  ])("%s 은 「%s」이다", (interviewedOn, said) => {
    expect(why("ai_feedback", { facts: { interviewedOn } })).toBe(`${said}기업상태표 인터뷰를 마쳤습니다.`);
  });

  it("앞날의 줄은 그 줄의 날을 기준으로 말한다", () => {
    const later = line("review", { reason: "result_day", dueOn: "2027-01-08", facts: { resultOn: "2027-01-08" } });
    expect(todayWork(later, TODAY)!.why).toBe("수출 바우처 발표일이 1월 8일입니다.");
    expect(todayWork(later, "2027-01-08")!.why).toBe("수출 바우처 발표일이 오늘입니다.");
  });
});

describe("고객 연락", () => {
  it("첫 인사 — 언제 배정되었는지, 오래 지난 고객이면 언제 시작했는지 말한다", () => {
    expect(why("first_contact", { reason: "newly_assigned", facts: { assignedOn: THURSDAY, startedOn: "2026-12-01" } })).toBe(
      "목요일에 내 고객으로 배정되었습니다. 아직 이야기하지 못했습니다.",
    );
    expect(why("first_contact", { reason: "never_linked", facts: { startedOn: "2026-10-01" } })).toBe("10월 1일에 시작한 고객입니다. 아직 한 번도 이야기하지 못했습니다.");
  });

  it("인터뷰 — 정한 날 · 남은 빈칸 · 부탁한 답이 저마다 다르다", () => {
    expect(why("interview", { reason: "day_set", time: "10:30", facts: { madeOn: THURSDAY } })).toBe("목요일 통화에서 오늘 10시 30분에 통화하기로 했습니다.");
    expect(why("interview", { reason: "blank_left", facts: { left: 3 } })).toBe("기업상태표에 답 3개가 비어 있습니다.");
    const asked = { reason: "answers_asked", facts: { left: 2, askedOn: THURSDAY } };
    expect(work("interview", asked)).toMatchObject({ title: "못 들은 답 확인하기", why: "목요일에 부탁한 답 2개가 남았습니다." });
  });

  it("인터뷰에서 바로 이어진 AI 피드백은 「방금」이다", () => {
    expect(why("ai_feedback", { follows: "c1|interview||1", facts: { interviewedOn: TODAY } })).toBe("방금 기업상태표 인터뷰를 마쳤습니다.");
  });

  it("강사에게 물은 뒤에는 답을 확인하는 일이다", () => {
    expect(work("coach_feedback", { reason: "coach_waiting", facts: { coachAskedOn: THURSDAY } })).toMatchObject({
      title: "강사 답 확인하기",
      why: "목요일에 강사에게 물었습니다. 아직 답이 없습니다.",
    });
  });

  it("안내 — 정책 한 건이면 그 이름을 부르고, 차례만 온 줄은 건수를 말한다", () => {
    const one = { reason: "guide_due", applyEnd: "2027-01-05", facts: { foundOn: TODAY } };
    expect(work("guide", one)).toMatchObject({ title: "수출 바우처 안내하기", why: "오늘 새로 맞는 정책을 찾았습니다. 신청 마감은 1월 5일입니다." });
    expect(why("guide", { ...one, facts: { foundOn: "2026-12-10" } })).toBe("12월 10일에 찾은 맞는 정책입니다. 아직 안내하지 않았습니다. 신청 마감은 1월 5일입니다.");
    const turn = { reason: "turn", bucketKey: null, policyTitle: null };
    // 준비를 시작할 날이 아직이면 그렇게 말하지 않는다.
    expect(why("guide", { ...turn, facts: { found: 2, closesOn: "2027-02-05", startOn: "2027-01-20" } })).toBe("맞는 정책이 2건입니다. 가장 빠른 마감이 2월 5일입니다.");
    expect(why("guide", { ...turn, facts: { found: 2, closesOn: null } })).toBe("맞는 정책이 2건입니다.");
    // 앞의 정책이 끝난 뒤의 차례다.
    expect(title("guide", { ...turn, facts: { found: 2, next: 1 } })).toBe("다음 정책 안내하기");
  });

  it("답 듣기 — 생각해 보겠다고 한 고객과 아직 답이 없는 고객은 다르다", () => {
    expect(work("answer", { reason: "no_answer", facts: { guidedOn: THURSDAY } })).toMatchObject({
      title: "신청할지 전화로 묻기",
      why: "목요일에 「수출 바우처」를 안내했습니다. 신청할지 아직 듣지 못했습니다.",
    });
    expect(work("answer", { reason: "asked_later", time: "11:00", facts: { answeredOn: THURSDAY } })).toMatchObject({
      title: "생각해 봤는지 전화하기",
      why: "목요일 통화에서 「수출 바우처」를 더 생각해 보겠다고 했습니다.",
    });
  });

  it("약속 — 옮긴 약속은 원래 정한 날을 말하고, 한 일과 안부는 이름이 다르다", () => {
    expect(why("promise", { reason: "promised_contact", movedFrom: THURSDAY, facts: { madeOn: "2026-12-18", dueTime: "14:00" } })).toBe(
      "12월 18일 통화에서 목요일 14시에 다시 통화하기로 했습니다.",
    );
    expect(why("promise", { reason: "promised_contact", time: "16:00", facts: { madeOn: TODAY } })).toBe("앞선 통화에서 오늘 16시에 다시 통화하기로 했습니다.");
    expect(work("promise", { reason: "promised_care", facts: { madeOn: "2026-11-27" } })).toMatchObject({
      title: "안부 전화하기",
      why: "11월 27일 통화에서 지금은 인터뷰를 안 하기로 했습니다. 안부를 물을 날입니다.",
    });
    expect(work("promise", { reason: "promised_work", facts: { madeOn: THURSDAY, what: "견적 다시 보내기" } })).toMatchObject({
      title: "견적 다시 보내기",
      why: "목요일에 하기로 한 일입니다.",
    });
    const long = "견적서와 비교표를 새로 만들고 지난번에 이야기한 세 가지 안을 모두 적어 보내기";
    expect(work("promise", { reason: "promised_work", facts: { madeOn: THURSDAY, what: `${long}.` } })).toMatchObject({
      title: "하기로 한 일 하기",
      why: `목요일에 하기로 했습니다: ${long}.`,
    });
  });

  it("시각이 「14:00」 꼴이 아니면 적힌 그대로 말한다", () => {
    const agreed = (dueTime: string) => why("promise", { reason: "promised_contact", facts: { madeOn: "2026-12-18", dueTime } });
    expect(agreed("오후 2시")).toBe("12월 18일 통화에서 오늘 오후 2시에 다시 통화하기로 했습니다.");
    // 시각 하나가 아니면 뒤를 잘라 내지 않고 적힌 그대로 둔다.
    expect(agreed("14:00~15:00")).toBe("12월 18일 통화에서 오늘 14:00~15:00에 다시 통화하기로 했습니다.");
    expect(agreed("14:00:00")).toBe("12월 18일 통화에서 오늘 14시에 다시 통화하기로 했습니다.");
    expect(agreed("오전")).toBe("12월 18일 통화에서 오늘 오전에 다시 통화하기로 했습니다.");
    expect(agreed("09:30")).toBe("12월 18일 통화에서 오늘 9시 30분에 다시 통화하기로 했습니다.");
  });

  it("고객을 모르는 약속은 정한 적 없는 날을 말하지 않는다", () => {
    const stray = (facts: DutyLine["facts"]) => why("promise", { reason: "promised_contact", customerKey: "", facts });
    expect(stray({ madeOn: THURSDAY, what: "다시 전화" })).toBe("목요일에 한 약속입니다: 다시 전화.");
    expect(stray({})).toBe("다시 통화하기로 한 약속입니다.");
  });

  it("안부 전화와 다음 정책 안내", () => {
    expect(work("check_in", { reason: "silent", facts: { lastOn: "2026-12-14" } })).toEqual({
      title: "안부 전화하기",
      why: "마지막으로 이야기한 날은 12월 14일입니다. 안부를 물을 차례입니다.",
      main: "통화 결과 저장",
    });
    expect(work("next_chance", { reason: "all_closed" })).toMatchObject({ title: "다음 정책 안내하기", why: "진행하던 정책이 모두 끝났습니다. 다음 정책을 준비할 때입니다." });
    expect(why("next_chance", { reason: "finished" })).toBe("계약이 끝난 고객입니다. 다시 도울 것이 있는지 볼 때입니다.");
  });
});

describe("서류와 신청", () => {
  it("부탁한 날이 오늘이면 받았는지 확인하는 일이다", () => {
    const over = { asks: [ask("재무제표")], ...withPolicy({ owedOn: TODAY }) };
    expect(work("docs", over)).toMatchObject({ title: "부탁한 것을 받았는지 확인하기", why: "오늘까지 받기로 했습니다. 받을 것은 재무제표입니다." });
  });

  it("이름을 줄이지 않고 모두 적고, 이미 받은 것은 세지 않는다", () => {
    const asks = [..."가나다라마바"].map((name) => ask(`${name} 서류`)).concat(ask("받은 서류", true));
    expect(title("docs", { asks })).toBe("수출 바우처, 모자란 것 6가지 받기");
    expect(why("docs", { asks })).toBe("받을 것은 가 서류, 나 서류, 다 서류, 라 서류, 마 서류, 바 서류입니다.");
    expect(why("docs", { asks: asks.slice(0, 5) })).toBe("받을 것은 가 서류, 나 서류, 다 서류, 라 서류, 마 서류입니다.");
  });

  it("정책을 모르면 정책 이름을 빼고, 왜 필요한지 덧붙인다", () => {
    const over = { bucketKey: null, policyTitle: null, asks: [ask("지난해 매출")] };
    expect(work("basics", over)).toMatchObject({ title: "모자란 것 1가지 받기", why: "받을 것은 지난해 매출입니다. 맞는 정책을 찾는 데 필요합니다." });
    expect(why("docs", { ...over, reason: "materials_stale" })).toBe("받을 것은 지난해 매출입니다. 받아 둔 것이 오래되어 다시 필요합니다.");
    expect(why("docs", { ...over, reason: "call_docs", facts: { calledOn: THURSDAY } })).toBe("받을 것은 지난해 매출입니다. 목요일 통화에서 받기로 했습니다.");
  });

  it("마감은 날짜가 없으면 예산이 떨어지면 끝난다는 말을 쓰고, 지난 마감은 말하지 않는다", () => {
    const over = { asks: [ask("재무제표")] };
    expect(why("docs", { ...over, ...withPolicy({ closeNote: "예산이 떨어지면 끝남" }) })).toBe("받을 것은 재무제표입니다. 신청은 예산이 떨어지면 끝납니다.");
    expect(why("docs", { ...over, facts: { closesOn: "2026-12-20" } })).toBe("받을 것은 재무제표입니다.");
  });

  it("서류를 다 받았는지 모르면 다 받았다고 하지 않는다", () => {
    const over = { card: "apply" as const, applyEnd: "2027-01-05" };
    for (const facts of [{ docsLeft: null, docsAll: null }, { docsLeft: 0, docsAll: 0 }]) {
      expect(why("apply", { ...over, facts: { decidedOn: THURSDAY, ...facts } })).toBe("목요일에 신청하기로 했습니다. 마감은 1월 5일입니다.");
    }
  });

  it("마감이 지난 신청은 서류가 남았어도 신청했는지부터 묻는다", () => {
    expect(work("apply", { card: "docs", applyEnd: "2026-12-20", asks: [ask("재무제표")] })).toMatchObject({
      title: "수출 바우처, 신청했는지 확인하기",
      why: "신청 마감이 12월 20일이었습니다. 신청했는지 확인하세요.",
    });
  });
});

describe("공통 서류와 마감 2주 전(2026-12-29 대표님 요청)", () => {
  const paper = (key: string, name: string): NeedDoc => ({ key, name, got: false, source: null, how: [], look: [], tell: null, why: null, workdays: null });
  const common = (key: string, name: string): DutyAsk => ({ ...ask(name), factKey: commonAskKey(key) });

  it("공통 서류만 남으면 「모자란 것」이 아니라 「공통 서류」라고 부르고 이름을 모두 적는다", () => {
    const one = { bucketKey: null, policyTitle: null, reason: "common_docs", asks: [common("taxNat", "국세 완납증명서"), common("insList", "4대보험 가입자 명부")] };
    expect(work("basics", one).title).toBe("공통 서류 2가지 받기");
    expect(work("basics", one).why).toBe("받을 것은 국세 완납증명서, 4대보험 가입자 명부입니다. 어느 지원을 신청해도 내는 서류라 미리 받아 둡니다.");
    // 정책을 찾는 데 필요한 물음이 섞이면 공통 서류만 받는 일이 아니다.
    expect(work("basics", { ...one, asks: [...one.asks, ask("직원 수")] }).title).toBe("모자란 것 3가지 받기");
  });

  it("처음 이야기하는 전화에서는 부탁할 서류를 까닭에 적는다", () => {
    const over = { bucketKey: null, policyTitle: null, brief: brief({ papers: [paper("taxNat", "국세 완납증명서"), paper("fin", "재무제표(최근 3년)")] }) };
    expect(work("first_contact", over).why).toContain("이 통화에서 부탁할 서류는 국세 완납증명서, 재무제표(최근 3년)입니다.");
    expect(work("first_contact", { ...over, brief: brief() }).why).not.toContain("서류");
  });

  it.each([
    ["2026-12-31", "2027-01-15", "서류는 마감 2주 전인 12월 31일까지 모두 받아야 합니다."],
    ["2026-12-24", "2027-01-07", "마감 2주 전인 12월 24일이 지났으니 오늘 바로 받아야 합니다."],
  ])("서류를 다 받을 날이 %s 이면 날짜로 말한다", (docsDue, applyEnd, said) => {
    expect(work("docs", { applyEnd, facts: { docsDue }, asks: [ask("근로자 명부")] }).why).toContain(said);
  });

  it("신청 마감이 지났거나 받을 날을 모르면 2주 전 날짜를 말하지 않는다", () => {
    const asks = [ask("근로자 명부")];
    expect(work("docs", { applyEnd: "2026-12-24", facts: { docsDue: "2026-12-10" }, asks }).why).not.toContain("2주 전");
    expect(work("docs", { asks }).why).not.toContain("2주 전");
  });
});

describe("심사와 돈", () => {
  it("발표일이 지났으면 결과를 적지 않았다고 말한다", () => {
    const past = (resultOn: string) => why("review", { reason: "result_day", facts: { resultOn } });
    expect(past("2026-12-27")).toBe("수출 바우처 발표일이 어제였습니다. 아직 결과를 적지 않았습니다.");
    expect(past(THURSDAY)).toBe("수출 바우처 발표일이 목요일이었습니다. 아직 결과를 적지 않았습니다.");
    expect(why("review", { reason: "applied_waiting", facts: { appliedOn: "2026-12-10" } })).toBe("12월 10일에 「수출 바우처」를 신청했습니다. 아직 결과를 적지 않았습니다.");
    expect(why("review", { reason: "new_file", facts: { fileOn: TODAY } })).toBe("오늘 새 파일이 올라왔습니다. 심사 결과인지 확인하세요.");
  });

  it("선정된 뒤의 이름은 정책이 주는 돈에 따라 다르고, 일하는 달수는 적혀 있을 때만 말한다", () => {
    const told = (over: Partial<PolicyBrief>, facts = {}) => work("contract", { reason: "selected_waiting", facts: { selectedOn: THURSDAY, ...facts }, ...withPolicy(over) });
    expect(told({ pays: "loan" })).toMatchObject({
      title: "수출 바우처, 약정 맺기",
      why: "목요일에 선정되었습니다. 돈을 빌리고 갚는 약속을 은행과 문서로 적습니다.",
    });
    expect(told({ pays: "hire", promiseText: "채용한 뒤 6개월 유지" }).why).toContain("뽑은 직원이 6개월 동안 계속 일해야 지원금이 나옵니다.");
    expect(told({ pays: "hire" }).why).toContain("뽑은 직원이 계속 일해야 지원금이 나옵니다.");
    // 알린 뒤 다시 올라온 줄이다.
    expect(told({ pays: "loan" }, { toldOn: "2026-12-26" })).toMatchObject({
      title: "약정 맺기, 잘 되고 있는지 묻기",
      why: "목요일에 「수출 바우처」에 선정되었습니다. 돈을 빌리고 갚는 약속을 은행과 문서로 적습니다.",
    });
  });

  it("돈의 종류를 모르면 지어내지 않는다", () => {
    const over = { bucketKey: null, policyTitle: null, facts: { policy: "성장 자금", selectedOn: THURSDAY } };
    expect(work("contract", over)).toMatchObject({ title: "성장 자금, 선정된 것 알리기", why: "목요일에 선정되었습니다." });
    expect(title("contract", { ...over, facts: { ...over.facts, toldOn: TODAY } })).toBe("잘 되고 있는지 묻기");
    expect(work("received", over)).toMatchObject({
      title: "돈이 들어왔는지 확인하기",
      why: "목요일에 「성장 자금」에 선정되었습니다. 아직 돈이 들어온 날이 적혀 있지 않습니다.",
    });
  });

  it("입금 확인 · 청구 · 성공보수", () => {
    expect(work("received", { reason: "guaranteed_waiting", facts: { guaranteedOn: THURSDAY }, ...withPolicy({ pays: "loan" }) })).toEqual({
      title: "융자금이 들어왔는지 확인하기",
      why: "목요일에 「수출 바우처」 자금을 약정했습니다. 아직 돈이 들어온 날이 적혀 있지 않습니다.",
      main: "확인 결과 저장",
    });
    // 아직 안 들어왔다고 적어 다음 날로 넘긴 일은 다시 확인하는 일이다.
    expect(title("received", { reason: "cash_day", movedFrom: THURSDAY, ...withPolicy() })).toBe("지원금 입금 확인하기");
    expect(title("received", { reason: "cash_day", movedFrom: THURSDAY, ...withPolicy({ pays: "loan" }) })).toBe("융자금 입금 확인하기");
    // 돈이 들어오기로 한 날 — 금액을 모르면 돈의 종류만 말하고, 지난 날이면 아직 적히지 않았다고 말한다.
    const cash = (cashOn: string, over = withPolicy()) => why("received", { reason: "cash_day", facts: { cashOn, selectedOn: "2026-12-10" }, ...over });
    expect(cash(TODAY)).toBe("수출 바우처 지원금이 오늘 들어올 예정입니다.");
    expect(cash(TODAY, withPolicy({ pays: "loan" }))).toBe("수출 바우처 융자금이 오늘 들어올 예정입니다.");
    expect(cash("2026-12-30")).toBe("수출 바우처 지원금이 12월 30일에 들어올 예정입니다.");
    expect(cash(THURSDAY)).toBe("수출 바우처 지원금이 목요일에 들어올 예정이었습니다. 아직 돈이 들어온 날이 적혀 있지 않습니다.");
    const billing = { reason: "not_claimed", facts: { receivedOn: THURSDAY } };
    expect(work("invoice", { ...billing, ...withPolicy() })).toEqual({ title: "성공보수 청구하기", why: "목요일에 지원금이 들어왔습니다. 보낼 카톡 글은 아래에 있습니다. 청구서는 담당자가 붙여 보냅니다.", main: "청구 결과 저장" });
    // 금액과 비율은 계약과 입금 기록에서 온 값이 있을 때만 말한다.
    expect(why("invoice", { ...billing, ...withPolicy({ fee: { rate: 5, amount: null, received: 30_000_000 } }) })).toMatch(
      /^목요일에 지원금 .*원이 들어왔습니다\. 계약서의 성공보수는 5%입니다\. 보낼 카톡 글은 아래에 있습니다\. 청구서는 담당자가 붙여 보냅니다\.$/,
    );
    expect(why("paid", { reason: "not_paid", policyTitle: null, facts: { claimedOn: THURSDAY, policy: "성장 자금" } })).toBe(
      "목요일에 「성장 자금」 성공보수를 청구했습니다. 아직 들어왔다는 기록이 없습니다.",
    );
    expect(why("paid", { reason: "not_paid", policyTitle: null, facts: { claimedOn: null, policy: "성장 자금", partial: 1 } })).toBe(
      "「성장 자금」 성공보수 일부만 입금되었습니다. 남은 금액이 들어왔는지 확인해 주세요.",
    );
    expect(why("paid", { reason: "settle_unpaid", policyTitle: null, facts: { receivedOn: THURSDAY, policy: "성장 자금" } })).toBe(
      "목요일에 「성장 자금」 돈이 들어왔는데 성공보수를 받았다는 기록이 없습니다.",
    );
  });
});

describe("다시 거는 전화와 막힌 일", () => {
  it("안 받은 전화는 어느 일이든 「다시 전화하기」이고, 무엇 때문에 거는지 말한다", () => {
    const missed = { reason: "not_answered", missedCount: 1, facts: { missedOn: "2026-12-27" } };
    expect(work("received", { ...missed, ...withPolicy() })).toEqual({
      title: "다시 전화하기",
      why: "어제 전화했지만 받지 않았습니다. 이번 전화로 할 일은 「지원금이 들어왔는지 확인하기」입니다.",
      main: "확인 결과 저장",
    });
    // 전화하기로 한 약속은 다시 거는 것이 곧 할 일이다.
    expect(why("promise", missed)).toBe("어제 전화했지만 받지 않았습니다.");
  });

  it("전화가 안 돼 카톡으로 부탁한 뒤에는 부탁한 것을 확인한다", () => {
    const over = { missedCount: 2, asks: [ask("재무제표")], ...withPolicy({ owedOn: TODAY }) };
    expect(title("docs", over)).toBe("부탁한 것을 받았는지 확인하기");
    expect(title("docs", { ...over, reason: "not_answered", facts: { missedOn: "2026-12-27" } })).toBe("다시 전화하기");
  });

  it("고객이 다시 걸어 달라고 한 시각의 줄은 「약속한 전화 하기」다", () => {
    expect(work("docs", { time: "14:00", movedFrom: THURSDAY, asks: [ask("재무제표")] })).toEqual({
      title: "약속한 전화 하기",
      why: "오늘 14시에 다시 통화하기로 했습니다. 이번 전화로 할 일은 「수출 바우처, 모자란 것 1가지 받기」입니다.",
      main: "모두 받았어요",
    });
  });

  it("막힌 일은 적어 둔 까닭을 그대로 말한다", () => {
    const stuck = { reason: "stuck", facts: { stuckWhy: "기관 답을 기다리는 중." } };
    expect(work("apply", { ...stuck, card: "apply" })).toMatchObject({ title: "수출 바우처 신청하기", why: "막힘: 기관 답을 기다리는 중." });
    expect(why("apply", { ...stuck, ...quiet(8), card: "quiet" })).toBe("막힘: 기관 답을 기다리는 중. 8일 동안 나눈 이야기가 없습니다. 다음 일정도 없습니다.");
  });
});

describe("연락 끊긴 고객", () => {
  it("인터뷰 줄이라도 한 번도 이야기하지 못했으면 첫 인사가 먼저다", () => {
    const greet = brief({ interview: { filled: 0, total: 6, left: 0, greet: true } });
    expect(work("interview", quiet(8, { reason: "assigned", brief: greet })).title).toBe("첫 인사 전화 하기");
    const met = brief({ interview: { filled: 0, total: 6, left: 0, greet: false } });
    expect(work("interview", quiet(8, { reason: "assigned", facts: { assignedOn: "2026-12-01" }, brief: met }))).toMatchObject({
      title: "기업상태표 인터뷰 하기",
      why: "12월 1일에 내 고객으로 배정되었습니다. 8일 동안 나눈 이야기가 없습니다. 다음 일정도 없습니다.",
    });
  });

  it("안내한 정책이 있으면 안부가 아니라 신청할지 묻는다", () => {
    expect(title("check_in", quiet(9, withPolicy()))).toBe("신청할지 전화로 묻기");
    expect(work("check_in", quiet(9, { facts: { lastOn: "2026-12-19" } }))).toMatchObject({
      title: "안부 전화하기",
      why: "9일 동안 나눈 이야기가 없습니다. 다음 일정도 없습니다.",
    });
  });

  // quiet-19 — 미룬 날이 앞에 있어도 오늘에 남은 고객이다. 「다음 일정도 없습니다」는 사실이 아니다.
  it("미룬 날이 있는데도 남은 고객은 왜 남았는지 말한다", () => {
    const over = (delays: number) => quiet(14, { facts: { delays } });
    expect(quietSay(line("check_in", over(2)))).toBe("14일 동안 나눈 이야기가 없습니다. 이야기하지 못한 채 2번 미뤘습니다.");
    expect(quietSay(line("check_in", over(1)))).toBe("14일 동안 나눈 이야기가 없습니다. 14일이 넘어 더 미룰 수 없습니다.");
    expect(quietSay(line("check_in"))).toBe("");
  });

  it("내일 다시 걸 끊긴 고객은 「다시 전화하기」다", () => {
    const over = { reason: "not_answered", missedCount: 1, silent: true as const, dueOn: "2026-12-29", facts: { missedOn: TODAY } };
    expect(work("check_in", over).title).toBe("다시 전화하기");
  });
});

describe("이름과 빈 값", () => {
  it("새 글이 없는 종류와 모르는 종류는 null 이라 옛 글을 쓴다", () => {
    const old = DUTY_KINDS.map(({ kind }) => kind).filter((kind) => todayWork(line(kind), TODAY) === null);
    expect(old.sort()).toEqual(["call_note", "deal", "fill", "link", "look_back", "owner", "plan", "proof", "set_date"]);
    for (const kind of [...old, "something_new", "toString"]) {
      expect(todayWork(line(kind), TODAY), kind).toBeNull();
      expect(workName(kind), kind).toBeNull();
    }
  });

  it("화면이 결과를 고를 때 미리 알리는 다음 일의 이름과 같다", () => {
    expect(workName("received")).toBe("지원금 입금 확인하기");
    expect(workName("paid")).toBe("성공보수 입금 확인하기");
    expect(workName("review")).toBe("심사 결과 확인하기");
    expect(workName("next_chance")).toBe("다음 정책 안내하기");
    expect(workName("interview")).toBe("기업상태표 인터뷰 하기");
  });

  it("값이 하나도 없어도 이름과 까닭이 온전한 문장이다", () => {
    for (const { kind, reasons } of DUTY_KINDS) {
      for (const reason of reasons) {
        const made = todayWork(line(kind, { reason, bucketKey: null, policyTitle: null }), TODAY);
        if (!made) continue;
        expect(made.title, `${kind}/${reason}`).toMatch(/기$/);
        expect(made.why, `${kind}/${reason}`).toMatch(/^[^\s,].*[.]$/);
      }
    }
  });

  it("모든 상태의 줄에 이름과 까닭이 있고, 빈 값 · 담당 이름 · 어긋난 띄어쓰기가 없다", () => {
    const loose = { calls: [], promises: [], doneToday: [], marks: [] };
    const seen = new Set<string>();
    for (const facts of everyState()) {
      for (const one of buildDuties({ customers: [facts], loose }, CLOCK).duties) {
        const made = todayWork(one, one.dueOn > CLOCK.today ? one.dueOn : CLOCK.today);
        if (!made) continue;
        seen.add(one.kind);
        const said = `${made.title} / ${made.why} / ${made.main}`;
        expect(said, one.id).not.toMatch(/undefined|null|NaN|「」|\(\)| {2}|\.\.|공고|김담당|가나상사/);
        expect(made.why, one.id).toMatch(/[.]$/);
      }
    }
    // 약속 · 입금 · 인터뷰 · 피드백은 이 자료에 없어 위의 시험들이 지킨다.
    expect([...seen].sort()).toEqual(
      expect.arrayContaining(["answer", "apply", "basics", "check_in", "contract", "docs", "first_contact", "first_guide", "guide", "invoice", "next_chance", "received", "review"]),
    );
  }, 30_000);
});

describe("순수성", () => {
  it("today-work.ts 는 화면이 바로 부를 수 있다 — node 모듈 · 서버 규칙을 가져오지 않는다", () => {
    const source = readFileSync(new URL("./today-work.ts", import.meta.url), "utf8");
    expect(source).not.toContain("node:");
    expect([...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(
      ["../../customer-outcome/judgment", "../policy-deadline/business-days", "./limits", "./today-types", "./types", "./words"].sort(),
    );
  });
});
