// 대표님이 직접 하실 일 — 무엇을 언제 하는지 이름까지 적고, 지나간 단계의 일은 다시 말하지 않는다.
import { describe, expect, it } from "vitest";
import { isSigned, ownerActsOf } from "./owner-acts";
import { POLICY_STEPS, type PolicyBrief, type PolicyStep } from "./today-types";

const SIGNS = ["개인정보 수집·이용 동의서", "중복 지원 방지 확약서"];
const acts = (from: PolicyStep, over: Partial<Pick<PolicyBrief, "pays" | "signs">> = {}) => ownerActsOf({ pays: "grant", ...over }, from).map(({ when, name }) => `${when}: ${name}`);

describe("대표님이 직접 하실 일", () => {
  it("신청하기 전부터 돈이 들어오는 날까지 하는 차례대로 적고, 서명할 서류는 이름마다 한 줄이다", () => {
    expect(acts("lacks", { signs: SIGNS })).toEqual([
      "신청하기 전: 신청 사이트에 로그인할 회사 인증서 준비하기",
      "신청하기 전: 개인정보 수집·이용 동의서에 서명하기",
      "신청하기 전: 중복 지원 방지 확약서에 서명하기",
      "신청서를 내는 날: 휴대폰으로 온 본인 확인 누르기",
      "심사하는 동안: 기관 전화를 받고, 서류를 더 달라고 하면 바로 알리기",
      "선정된 뒤: 기관 화면에서 협약서에 서명하기(지원금은 서명한 뒤에 쓰기)",
      "돈이 들어오는 날: 회사 통장에서 들어온 금액 확인하기",
    ]);
  });

  it("선정된 뒤에 할 일은 받는 돈에 따라 다르다", () => {
    expect(acts("promise", { pays: "loan" })[0]).toBe("선정된 뒤: 신분증과 회사 도장을 들고 은행에 가서 약정서에 서명하기");
    expect(acts("promise", { pays: "hire" })[0]).toBe("선정된 뒤: 뽑은 직원의 월급을 달마다 정해진 날에 회사 통장에서 보내기");
    expect(acts("promise")[0]).toContain("협약서에 서명하기");
  });

  it("지나간 단계의 일은 빠지고, 성공보수만 남으면 할 일이 없다", () => {
    const left = POLICY_STEPS.map((step) => [step, acts(step, { signs: SIGNS }).length]);
    expect(left).toEqual([["rules", 7], ["lacks", 7], ["form", 7], ["send", 4], ["wait", 3], ["promise", 2], ["cash", 1], ["fee", 0]]);
  });

  it("같은 때에 하는 일도 열쇠가 겹치지 않는다", () => {
    const keys = ownerActsOf({ pays: "loan", signs: SIGNS }, "rules").map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each([
    ["개인정보 수집·이용 동의서", true],
    ["고용보험 정보 조회 동의 서", true],
    ["청렴 서약서", true],
    ["위임장", true],
    ["사업자등록증", false],
    ["임대차 계약서", false],
  ])("%s 은(는) 서명할 서류인가: %s", (name, expected) => {
    expect(isSigned(name)).toBe(expected);
  });
});
