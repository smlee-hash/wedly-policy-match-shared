import { describe, expect, it } from "vitest";
import { dutyText } from "./duty-text";
import { duty } from "./work.fixture";

const GUIDE_CODES = [["guide_due"], ["guide_closing", "applyEnd"], ["turn"], ["asked_later"]];
const MATERIAL_CODES = [["materials_closing", "closesOn"], ["materials_stale"], ["materials_missing"], ["call_docs", "calledOn"]];

/** 종류 · 까닭 코드 표. 둘째 칸은 까닭 글에 보여야 하는 날짜 값의 이름. */
const TABLE: Record<string, string[][]> = {
  owner: [["no_owner"], ["no_account"], ["no_reviewer"]],
  first_contact: [["newly_assigned"], ["never_linked", "startedOn"]],
  basics: MATERIAL_CODES,
  first_guide: GUIDE_CODES,
  apply: [["apply_before_close", "applyEnd"], ["apply_open_ended", "decidedOn"], ["apply_closed", "applyEnd"], ["asked_later", "applyEnd"]],
  answer: [["no_answer", "guidedOn"], ["thinking", "answeredOn"], ["asked_later"]],
  guide: GUIDE_CODES,
  promise: [["promised_contact", "dueOn"], ["promised_work", "madeOn"]],
  set_date: [["no_date", "madeOn"]],
  check_in: [["silent", "lastOn"], ["long_time", "lastOn"]],
  review: [["applied_waiting", "appliedOn"]],
  contract: [["selected_waiting", "selectedOn"]],
  received: [["guaranteed_waiting", "guaranteedOn"], ["selected_waiting", "selectedOn"]],
  invoice: [["not_claimed", "receivedOn"]],
  paid: [["not_paid", "claimedOn"]],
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

const FACT_NAMES = [...new Set(PAIRS.flatMap(({ date }) => (date && date !== "dueOn" && date !== "applyEnd" ? [date] : [])))];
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
  it("24종의 모든 (종류, 까닭) 짝에 이름 · 까닭 · 단추 글 · 짧은 이름이 있다", () => {
    expect(Object.keys(TABLE)).toHaveLength(24);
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

  it("컨설턴트에게 읽고 따지라는 말, 이름, 금액, 빈 값이 없다", () => {
    for (const { at, text } of texts) {
      for (const value of Object.values(text)) {
        expect(value, at).not.toMatch(/공고|원문|따져|임박/);
        expect(value, at).not.toMatch(/라마바테크|이담당|수출 바우처|\d원|undefined|null|NaN|\(\)|「」| {2}|^ |^에 /);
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
      const over = date === "dueOn" ? { dueOn: day } : date === "applyEnd" ? { applyEnd: day } : { facts: { [date]: day } };
      expect(dutyText(line(kind, { reason, ...over })).why, `${kind}/${reason}`).toContain("12/8");
    }
  });

  it("날짜가 아닌 값은 넣지 않고 날짜 없는 문장을 쓴다", () => {
    expect(dutyText(line("invoice", { facts: { receivedOn: "2026-12-08" } })).why).toBe("12/8에 자금이 들어왔습니다. 아직 청구하지 않았습니다");
    expect(dutyText(line("invoice", { facts: { receivedOn: "어제" } })).why).toBe("자금이 들어왔습니다. 아직 청구하지 않았습니다");
  });

  it("약속한 날은 뒤로 민 줄이면 원래 기한이고 시간이 있으면 함께 쓴다", () => {
    const moved = line("promise", { reason: "promised_contact", dueOn: "2026-12-28", movedFrom: "2026-12-21", facts: { dueTime: "14:00" } });
    expect(dutyText(moved).why).toBe("12/21 14:00에 다시 연락하기로 했습니다");
  });

  it("약속한 내용이 있으면 함께 보인다", () => {
    const facts = { what: "서류 목록 보내기", madeOn: "2026-12-17" };
    expect(dutyText(line("promise", { reason: "promised_work", facts })).why).toBe("12/17에 하기로 한 일입니다: 서류 목록 보내기");
    expect(dutyText(line("set_date", { reason: "no_date", facts })).why).toBe("12/17에 「서류 목록 보내기」라고 했습니다. 정한 날짜가 없습니다");
  });

  it("무연락 날수가 있으면 함께 보인다", () => {
    const silent = line("check_in", { reason: "silent", facts: { days: 14, lastOn: "2026-12-01" } });
    expect(dutyText(silent).why).toBe("마지막 연락이 12/1입니다. 14일 이상 연락이 없었습니다");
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
