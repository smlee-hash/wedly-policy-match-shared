import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../serve/policy-duty/kinds";
import { CUSTOMER_STAGES, DUTY_CARDS, POLICY_STEPS, type DutyPill, type PolicyPays } from "../../serve/policy-duty/today-types";
import { CARD_LABEL, CUSTOMER_STAGE_LABEL, dutyNames, dutyText, dutyWhyCodes, pillText, policyStepLabel, todayName, todayText } from "./duty-text";
import { duty } from "./work.fixture";

const GUIDE_CODES = [["guide_due"], ["turn"], ["asked_later"], ["not_answered"]];
const MATERIAL_CODES = [["materials_closing", "closesOn"], ["materials_stale"], ["materials_missing"], ["call_docs", "calledOn"]];

/** 종류 · 까닭 코드 표. 둘째 칸은 까닭 글에 보여야 하는 날짜 값의 이름. */
const TABLE: Record<string, string[][]> = {
  owner: [["no_owner"], ["no_account"], ["no_reviewer"]],
  first_contact: [["newly_assigned"], ["never_linked", "startedOn"], ["not_answered", "missedOn"]],
  interview: [["assigned", "assignedOn"], ["agreed_now"], ["day_set"], ["blank_left"], ["answers_asked"], ["not_answered", "missedOn"]],
  ai_feedback: [["interviewed", "interviewedOn"]],
  coach_feedback: [["ai_checked"], ["coach_waiting", "coachAskedOn"]],
  merge_feedback: [["coach_answered"]],
  basics: MATERIAL_CODES,
  first_guide: GUIDE_CODES,
  apply: [["apply_before_close", "applyEnd"], ["apply_open_ended", "decidedOn"], ["apply_closed", "applyEnd"], ["asked_later", "applyEnd"]],
  answer: [["no_answer"], ["thinking"], ["asked_later"], ["not_answered"]],
  guide: GUIDE_CODES,
  promise: [["promised_contact"], ["promised_work", "madeOn"], ["promised_care", "madeOn"]],
  set_date: [["no_date", "madeOn"]],
  check_in: [["long_time", "lastOn"]],
  review: [["applied_waiting"], ["new_file"], ["result_day", "resultOn"]],
  contract: [["selected_waiting", "selectedOn"], ["selected_tell", "selectedOn"], ["not_answered", "missedOn"]],
  received: [["guaranteed_waiting", "guaranteedOn"], ["selected_waiting", "selectedOn"], ["cash_day", "cashOn"], ["not_answered", "missedOn"]],
  invoice: [["not_claimed", "receivedOn"], ["not_answered", "missedOn"]],
  paid: [["not_paid", "claimedOn"], ["settle_unpaid", "receivedOn"], ["not_answered", "missedOn"]],
  docs: MATERIAL_CODES,
  fill: [["no_date", "changedOn"], ["no_stage", "changedOn"]],
  deal: [["no_contract_basis"]],
  plan: [["plan_open", "madeOn"]],
  link: [["record_elsewhere"]],
  proof: [["proof_redo", "readOn"], ["proof_amount", "readOn"]],
  look_back: [["not_reviewed", "closedOn"]],
  call_note: [["no_text", "calledOn"], ["read_failed", "calledOn"], ["no_customer", "calledOn"]],
  next_chance: [["finished"], ["all_closed"]],
};
const PAIRS = Object.entries(TABLE).flatMap(([kind, codes]) => codes.map(([reason, date]) => ({ kind, reason: reason!, date })));

const FACT_NAMES = [...new Set(PAIRS.flatMap(({ date }) => (date && date !== "applyEnd" ? [date] : [])))];
const dates = (value: string | null) => Object.fromEntries(FACT_NAMES.map((name) => [name, value]));
const FILLED = {
  facts: { ...dates("2026-12-08"), what: "서류 목록 보내기", dueTime: "14:00", days: 14, policy: "수출 바우처", name: "수출 바우처" },
  applyEnd: "2026-12-30",
};
const EMPTY = { facts: { ...dates(null), what: "", dueTime: "", days: null, policy: null, name: null }, applyEnd: null };

const line = (kind: string, over = {}) => duty("d", { kind, companyName: "라마바테크", ownerName: "이담당", policyTitle: "수출 바우처", ...over });
const texts = PAIRS.flatMap(({ kind, reason }) =>
  [{}, FILLED, EMPTY].map((over) => ({ at: `${kind}/${reason}`, text: dutyText(line(kind, { reason, ...over })) })),
);

describe("할 일 글", () => {
  it("28종의 모든 (종류, 까닭) 짝에 이름 · 까닭 · 단추 글 · 짧은 이름이 있다", () => {
    expect(Object.keys(TABLE)).toHaveLength(28);
    for (const { at, text } of texts) {
      for (const value of Object.values(text)) expect(value, at).not.toBe("");
      expect(text.title, at).not.toBe("할 일");
    }
  });

  it("같은 종류 안에서는 까닭 코드마다 글이 다르다", () => {
    for (const [kind, codes] of Object.entries(TABLE)) {
      for (const over of [FILLED, EMPTY]) {
        const said = codes.map(([reason]) => dutyText(line(kind, { reason, ...over })).why);
        expect(new Set(said).size, kind).toBe(codes.length);
      }
    }
  });

  it("컨설턴트에게 읽고 따지라는 말, 고객사 · 담당 이름, 금액, 빈 값이 없다", () => {
    // 승인 시안의 까닭이 정책 이름을 부르는 두 자리.
    const namesPolicy = ["contract/selected_waiting", "contract/selected_tell", "docs/materials_missing"];
    for (const { at, text } of texts) {
      for (const value of Object.values(text)) {
        expect(value, at).not.toMatch(/공고|원문|따져|임박/);
        expect(value, at).not.toMatch(/라마바테크|이담당|\d원|undefined|null|NaN|\(\)|「」| {2}|^ |^에 /);
        if (!namesPolicy.includes(at)) expect(value, at).not.toContain("수출 바우처");
      }
    }
  });

  it("단추 글은 15자 안이다", () => {
    for (const { at, text } of texts) expect(text.main.length, at).toBeLessThanOrEqual(15);
  });

  it("저장 단추 글은 승인 시안 그대로다", () => {
    const approved = {
      owner: "담당 정하기",
      first_contact: "저장하고 기본 자료로",
      basics: "저장하고 그날 다시 보기",
      first_guide: "안내한 것으로 저장",
      promise: "저장하기",
      set_date: "저장하고 그날 다시 보기",
      check_in: "저장하고 그날 다시 보기",
      contract: "저장하고 수령 확인으로",
      received: "저장하고 성공보수 청구로",
      invoice: "저장하고 입금 확인으로",
      paid: "입금된 것으로 저장",
      docs: "저장하고 그날 다시 보기",
    };
    for (const [kind, main] of Object.entries(approved)) expect(dutyText(line(kind)).main, kind).toBe(main);
  });

  it("표의 날짜 값이 있으면 까닭에 넣는다", () => {
    for (const { kind, reason, date } of PAIRS) {
      if (!date) continue;
      const day = "2026-12-08";
      const over = date === "applyEnd" ? { applyEnd: day } : { facts: { [date]: day } };
      expect(dutyText(line(kind, { reason, ...over })).why, `${kind}/${reason}`).toContain("12/8");
    }
  });

  it("날짜가 아닌 값은 넣지 않고 날짜 없는 문장을 쓴다", () => {
    expect(dutyText(line("invoice", { facts: { receivedOn: "2026-12-08" } })).why).toBe("12/8에 자금이 들어왔습니다");
    expect(dutyText(line("invoice", { facts: { receivedOn: "어제" } })).why).toBe("자금이 들어왔습니다");
  });

  it("약속한 날은 뒤로 민 줄이면 원래 기한이고 시간이 있으면 함께 쓴다", () => {
    const moved = line("promise", { reason: "promised_contact", dueOn: "2026-12-28", movedFrom: "2026-12-21", facts: { dueTime: "14:00" } });
    expect(dutyText(moved).why).toBe("12/21 14:00에 다시 연락하기로 했습니다");
  });

  it("오늘이나 앞날의 약속은 「이날」이고 지난 약속은 날짜로 말한다", () => {
    const promise = (dueOn: string, facts = {}) => line("promise", { reason: "promised_contact", dueOn, facts });
    expect(dutyText(promise("2026-12-24"), "2026-12-24").why).toBe("이날 다시 연락하기로 했습니다");
    // 고객사와 이어지지 않은 약속은 정한 적 없는 날짜 대신 약속한 날과 내용을 적는다.
    const stray = (facts: Record<string, string>) => dutyText(line("promise", { reason: "promised_contact", customerKey: "", companyName: "", dueOn: "2026-12-21", facts }), "2026-12-24").why;
    expect(stray({ madeOn: "2026-12-18", what: "견적 다시 보내기" })).toBe("12/18에 한 약속입니다: 견적 다시 보내기");
    expect(stray({})).toBe("다시 연락하기로 한 약속입니다");
    expect(dutyText(promise("2026-12-28", { dueTime: "14:00" }), "2026-12-24").why).toBe("이날 14:00에 다시 연락하기로 했습니다");
    expect(dutyText(promise("2026-12-21"), "2026-12-24").why).toBe("12/21에 다시 연락하기로 했습니다");
  });

  it("승인 시안의 까닭 글 그대로다", () => {
    const why = (kind: string, reason: string, facts = {}) => dutyText(line(kind, { reason, facts })).why;
    expect(why("guide", "guide_due")).toBe("아직 안내하지 않았습니다");
    expect(why("first_guide", "guide_due")).toBe("맞는 정책이 정해졌습니다. 아직 안내하지 않았습니다");
    expect(why("answer", "no_answer")).toBe("안내했고 고객 답을 못 들었습니다");
    expect(why("answer", "thinking")).toBe("고객이 생각해 본다고 했습니다");
    expect(why("link", "record_elsewhere")).toBe("다른 화면에 신청 기록이 있습니다. 맞는지 봐 주세요");
    expect(why("check_in", "long_time", { lastOn: "2026-11-25" })).toBe("마지막 연락이 11/25입니다. 한 달 가까이 연락이 없었습니다");
    expect(why("contract", "selected_waiting", { selectedOn: "2026-12-08" })).toBe("「수출 바우처」에 12/8 선정됐습니다");
    expect(why("paid", "not_paid", { claimedOn: "2026-12-08" })).toBe("12/8에 성공보수를 청구했습니다");
    expect(why("paid", "not_paid", { claimedOn: null, partial: 1 })).toBe("일부만 입금되었습니다. 남은 금액을 확인해 주세요");
    // 이미 받았는데 날짜만 빠졌을 수 있다. 다시 청구하라고 하지 않는다.
    expect(why("paid", "settle_unpaid", { receivedOn: "2026-12-08" })).toMatch(/^성공보수가 들어왔는지 먼저 확인하세요/);
    expect(why("paid", "settle_unpaid", { receivedOn: "2026-12-08" })).not.toContain("청구");
    expect(why("docs", "materials_missing")).toBe("이 자료를 받으면 「수출 바우처」를 신청할 수 있는지 정해집니다");
    expect(dutyText(line("docs", { reason: "materials_missing", policyTitle: null, facts: {} })).why).toBe("이 자료를 받으면 신청할 수 있는지 정해집니다");
  });

  it("심사는 신청한 지 2주가 되면 결과를 확인하라고 한다", () => {
    const review = line("review", { reason: "applied_waiting", facts: { appliedOn: "2026-12-10" } });
    expect(dutyText(review, "2026-12-23").why).toBe("심사 결과를 기다립니다");
    expect(dutyText(review, "2026-12-24").why).toBe("신청한 지 2주가 됐습니다. 결과를 확인해 주세요");
    expect(dutyText(review).why).toBe("심사 결과를 기다립니다");
  });

  it("「오늘」이라는 말은 그 날이 값으로 왔고 오늘일 때만 쓴다", () => {
    const owner = (facts: Record<string, string>) => dutyText(line("owner", { reason: "no_owner", dueOn: "2026-12-24", facts }), "2026-12-24").why;
    expect(owner({})).toBe("맡은 사람이 없습니다");
    expect(owner({ startedOn: "2026-12-23" })).toBe("맡은 사람이 없습니다");
    expect(owner({ startedOn: "2026-12-24" })).toBe("오늘 새로 들어왔습니다. 맡은 사람이 없습니다");
    const first = line("first_contact", { reason: "newly_assigned", facts: { assignedOn: "2026-12-24" } });
    expect(dutyText(first, "2026-12-24").why).toBe("오늘 담당이 됐습니다. 아직 연락하지 않았습니다");
    expect(dutyText(first, "2026-12-28").why).toBe("새로 맡은 고객입니다. 아직 연락하지 않았습니다");
  });

  it("약속한 내용이 있으면 함께 보인다", () => {
    const facts = { what: "서류 목록 보내기", madeOn: "2026-12-17" };
    expect(dutyText(line("promise", { reason: "promised_work", facts })).why).toBe("12/17에 하기로 한 일입니다: 서류 목록 보내기");
    expect(dutyText(line("set_date", { reason: "no_date", facts })).why).toBe("12/17에 「서류 목록 보내기」라고 했습니다. 정한 날짜가 없습니다");
  });

  it("날짜를 안 정한 약속이 여럿이면 모두 보인다", () => {
    const promises = [
      { id: "p1", what: "견적 보내기", madeOn: "2026-12-10" },
      { id: "p2", what: "", madeOn: "2026-12-17" },
    ];
    const both = { ...line("set_date", { reason: "no_date", facts: { what: "견적 보내기", madeOn: "2026-12-10" } }), promises };
    expect(dutyText(both).why).toBe("약속 2가지에 정한 날짜가 없습니다: 12/10 「견적 보내기」, 12/17 약속");
    expect(dutyText({ ...both, promises: promises.slice(0, 1) }).why).toBe("12/10에 「견적 보내기」라고 했습니다. 정한 날짜가 없습니다");
  });

  const why = (kind: string, reason: string, over = {}) => dutyText(line(kind, { reason, ...over })).why;

  it("인터뷰를 마친 날을 모르면 채운 칸 수로, AI 피드백은 준비됐을 때만 말한다", () => {
    expect(why("ai_feedback", "interviewed", { facts: { interviewedOn: null, filled: 41, total: 66 } })).toBe("기업상태표 66칸 가운데 41칸이 채워져 있습니다");
    const merged = (state: string) => why("merge_feedback", "coach_answered", { brief: { feedback: { ai: { state } } } });
    expect(merged("ready")).toBe("강사 피드백이 도착했습니다. AI 피드백과 함께 정리했습니다");
    expect(merged("none")).toBe("강사 피드백이 도착했습니다");
  });

  it("마감이 가까워도 안내 까닭은 승인 글 그대로다", () => {
    const over = { applyEnd: "2026-12-30" };
    expect(why("guide", "guide_closing", over)).toBe("아직 안내하지 않았습니다");
    expect(why("first_guide", "guide_closing", over)).toBe("맞는 정책이 정해졌습니다. 아직 안내하지 않았습니다");
  });

  it("안부 연락은 한 달이 안 됐으면 한 달이라고 하지 않는다", () => {
    const silent = (days: number) => why("check_in", "silent", { facts: { days, lastOn: "2026-12-01" } });
    expect(silent(7)).toBe("마지막 연락이 12/1입니다. 7일 이상 연락이 없었습니다");
    expect(silent(14)).toBe("마지막 연락이 12/1입니다. 14일 이상 연락이 없었습니다");
    expect(silent(21)).toBe("마지막 연락이 12/1입니다. 한 달 가까이 연락이 없었습니다");
  });

  it("전화를 안 받은 줄은 처음 거는 전화처럼 보이지 않는다", () => {
    expect(why("first_contact", "not_answered", { facts: { missedOn: "2026-12-23" } })).toBe("12/23에 전화를 받지 않았습니다. 다시 걸어 주세요");
    for (const kind of ["guide", "first_guide", "answer"]) expect(why(kind, "not_answered"), kind).toBe("고객이 전화를 안 받았습니다");
  });

  it("고객이 생각해 본 건은 다시 볼 날을 정해도 그 글이다", () => {
    expect(why("answer", "asked_later", { facts: { answeredOn: "2026-12-22" } })).toBe("고객이 생각해 본다고 했습니다");
    expect(why("answer", "asked_later", { facts: { guidedOn: "2026-12-22" } })).toBe("다시 연락하기로 한 건입니다. 아직 답이 없습니다");
  });

  it("신청 줄은 남은 서류 수를 말하고, 못 읽었으면 마감 글이다", () => {
    const apply = (docsLeft: number | null, reason = "apply_before_close") => why("apply", reason, { applyEnd: "2026-12-30", facts: { docsLeft } });
    expect(apply(2)).toBe("서류 2개가 남았습니다");
    expect(apply(0)).toBe("서류가 다 모였습니다. 신청할 차례입니다");
    expect(apply(null)).toBe("접수 마감이 12/30입니다. 아직 신청하지 않았습니다");
    expect(apply(null, "not_answered")).toBe("접수 마감이 12/30입니다. 아직 신청하지 않았습니다");
    expect(apply(0, "apply_closed")).toContain("접수가 마감됐습니다");
  });

  it("막힌 일은 어느 단계든 막힌 까닭이 먼저고, 까닭이 없으면 단계 글이다", () => {
    const facts = { stuckWhy: "강사 답을 기다리는 중", docsLeft: 1 };
    for (const kind of ["guide", "answer", "apply", "review", "look_back"]) expect(why(kind, "stuck", { facts }), kind).toBe("막힘: 강사 답을 기다리는 중");
    expect(why("review", "stuck", { facts: {} })).toBe("심사 결과를 기다립니다");
  });

  it("새 파일이 올라온 심사 건은 결과를 확인하라고 한다", () => {
    expect(why("review", "new_file")).toBe("새 파일이 올라왔습니다. 결과를 확인해 주세요");
  });

  it("첫 연락에서 정한 약속은 그렇게 말하고, 첫 연락 날이 없거나 다르면 지금 글이다", () => {
    const promise = (facts: Record<string, string | null>, over = {}) =>
      dutyText(line("promise", { reason: "promised_contact", dueOn: "2026-12-28", facts, ...over }), "2026-12-24").why;
    const first = { madeOn: "2026-12-18", firstOn: "2026-12-18" };
    expect(promise(first)).toBe("첫 연락에서 이날 다시 연락하기로 했습니다");
    expect(promise({ ...first, dueTime: "14:00" })).toBe("첫 연락에서 이날 14:00에 다시 연락하기로 했습니다");
    expect(promise(first, { movedFrom: "2026-12-21" })).toBe("첫 연락에서 12/21에 다시 연락하기로 했습니다");
    const others: Record<string, string | null>[] = [{ madeOn: "2026-12-18", firstOn: null }, { madeOn: "2026-12-18", firstOn: "2026-12-01" }, {}];
    for (const facts of others) expect(promise(facts)).toBe("이날 다시 연락하기로 했습니다");
  });

  it("오늘 찾은 정책의 안내 줄은 새로 찾았다고 말한다", () => {
    const guide = (reason: string, foundOn: string | null, kind = "guide") =>
      dutyText(line(kind, { reason, facts: { foundOn } }), "2026-12-24").why;
    for (const reason of ["guide_due", "guide_closing", "turn"]) expect(guide(reason, "2026-12-24"), reason).toBe("새로 맞는 정책을 찾았습니다");
    expect(guide("guide_due", "2026-12-23")).toBe("아직 안내하지 않았습니다");
    expect(guide("guide_due", null)).toBe("아직 안내하지 않았습니다");
    expect(guide("turn", "2026-12-23")).toBe("안내할 차례가 됐습니다");
    // 전화를 안 받은 사정이 먼저고, 첫 안내는 따로 승인된 글이 있다.
    expect(guide("not_answered", "2026-12-24")).toBe("고객이 전화를 안 받았습니다");
    expect(guide("guide_due", "2026-12-24", "first_guide")).toBe("맞는 정책이 정해졌습니다. 아직 안내하지 않았습니다");
    expect(guide("turn", "2026-12-24", "first_guide")).toBe("안내할 차례가 됐습니다");
  });

  it("할 일 규칙의 모든 (종류, 까닭)에 따로 적은 까닭 글이 있다", () => {
    // 「막힘」은 단계와 상관없이 적힌 까닭을 그대로 보인다.
    for (const { kind, reasons } of DUTY_KINDS) {
      expect(dutyWhyCodes(kind), kind).toEqual(expect.arrayContaining(reasons.filter((reason) => reason !== "stuck")));
    }
    expect(why("review", "stuck", { facts: { stuckWhy: "답을 기다림" } })).toBe("막힘: 답을 기다림");
  });

  it("돌아보기는 결과를 알면 결과로 말한다", () => {
    for (const [result, word] of [["approved", "선정"], ["rejected", "탈락"], ["dropped", "포기"]]) {
      expect(why("look_back", "not_reviewed", { facts: { result: result!, closedOn: "2026-12-08" } })).toBe(`${word} 뒤 돌아보기가 비어 있습니다`);
    }
  });

  it("모르는 까닭 코드면 종류의 첫 글을 쓴다", () => {
    for (const reason of ["", "something_new", "constructor"]) {
      expect(dutyText(line("owner", { reason })).why).toBe("맡은 사람이 없습니다");
    }
  });

  it("모르는 종류는 「할 일」이고 까닭이 비어 있다", () => {
    for (const kind of ["something_new", "toString"]) {
      expect(dutyText(line(kind, { reason: "no_account" }))).toEqual({ title: "할 일", why: "", main: "저장하기", doing: "할 일" });
    }
  });
});

describe("새 화면의 이름과 꼬리표", () => {
  it("카드 여섯과 고객 일곱 단계의 이름은 승인본의 차례 그대로다", () => {
    expect(DUTY_CARDS.map((card) => CARD_LABEL[card])).toEqual(["연락 끊긴 고객", "인터뷰·피드백", "고객 연락", "서류 받기", "정책 신청", "심사·입금"]);
    expect(CUSTOMER_STAGES.map((stage) => CUSTOMER_STAGE_LABEL[stage])).toEqual([
      "담당 배정", "기업상태표 인터뷰", "AI·강사 피드백", "정책 안내", "서류·신청", "심사", "입금·성공보수",
    ]);
  });

  it.each<[PolicyPays, string, string]>([
    ["loan", "약정 맺기", "융자금 받기"],
    ["hire", "6개월 일하기", "지원금 받기"],
    ["grant", "협약하고 쓰기", "지원금 받기"],
  ])("%s 정책은 여섯째와 일곱째 단계의 이름이 다르다", (pays, promise, cash) => {
    expect(POLICY_STEPS.map((step) => policyStepLabel(step, pays))).toEqual([
      "조건 확인", "모자란 것 받기", "신청서 쓰기", "신청서 내기", "심사 기다리기", promise, cash, "성공보수 받기",
    ]);
  });

  it("새 글이 있는 일은 그 글을, 없는 일은 옛 글에 마침표를 붙여 쓴다", () => {
    const review = line("review", { reason: "result_day", facts: { resultOn: "2026-12-28" } });
    expect(todayText(review, "2026-12-28")).toEqual({ title: "심사 결과 확인하기", why: "수출 바우처 발표일이 오늘입니다.", main: "결과 저장" });

    const owner = line("owner", { reason: "no_owner" });
    const old = dutyText(owner, "2026-12-28");
    expect(todayText(owner, "2026-12-28")).toEqual({ title: old.title, why: "맡은 사람이 없습니다.", main: old.main });
    const silent = line("owner", { reason: "no_owner", silent: true, pill: { tone: "late", kind: "days", days: 9 } });
    expect(todayText(silent, "2026-12-28").why).toBe("맡은 사람이 없습니다. 9일 동안 나눈 이야기가 없습니다. 다음 일정도 없습니다.");
    // 모르는 종류는 까닭이 없다.
    expect(todayText(line("something_new"), "2026-12-28")).toEqual({ title: "할 일", why: "", main: "저장하기" });
  });

  it("모든 종류에 새 화면에서 부를 이름이 있다", () => {
    for (const { kind } of DUTY_KINDS) expect(["", "할 일"], kind).not.toContain(todayName(kind));
    expect(todayName("received")).toBe("지원금 입금 확인하기");
    expect(todayName("owner")).toBe(dutyNames("owner").title);
  });

  it("꼬리표는 값으로 짧은 글을 만든다", () => {
    const pills: [DutyPill, string][] = [
      [{ tone: "now", kind: "time", at: "10:30" }, "10:30 약속"],
      [{ tone: "late", kind: "late", days: 1 }, "1일 늦음"],
      [{ tone: "soon", kind: "left", days: 8 }, "8일 남음"],
      [{ tone: "plain", kind: "days", days: 10 }, "10일째 이야기 없음"],
      [{ tone: "now", kind: "result" }, "오늘 발표"],
      [{ tone: "new", kind: "opinion" }, "의견 도착"],
      [{ tone: "new", kind: "next" }, "이어서"],
      [{ tone: "new", kind: "added" }, "새로 생김"],
      [{ tone: "new", kind: "made" }, "새로 만듦"],
      [{ tone: "new", kind: "new" }, "새 고객"],
      [{ tone: "plain", kind: "today" }, "오늘"],
    ];
    for (const [pill, text] of pills) expect(pillText(pill)).toBe(text);
  });
});
