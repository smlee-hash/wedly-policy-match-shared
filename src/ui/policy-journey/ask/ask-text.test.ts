import { describe, expect, it } from "vitest";
import { unlinked } from "../case.fixture";
import { fileWhen, linkText, sourceText } from "./ask-text";

describe("적은 곳과 적은 사람", () => {
  it.each([
    ["김담당", true, "김담당이 「AI 피드백」에 적"],
    ["박영수", true, "박영수가 「AI 피드백」에 적"],
    ["Vera", false, "Vera가 고객사 상세의 「성과」 탭에 적"],
    ["", false, "고객사 상세의 「성과」 탭에 적"],
  ])("적은 사람 「%s」", (byName, card, start) => {
    expect(sourceText(unlinked({ byName, card }))).toEqual({ short: `${start}음`, long: `${start}은 신청입니다` });
  });

  it("다른 자료에서 옮겨 온 기록은 옮겨 온 곳을 적는다", () => {
    expect(sourceText(unlinked({ byName: "정산정보에서 가져옴", card: false }))).toEqual({
      short: "정산정보에서 가져옴",
      long: "정산정보에서 가져온 신청입니다",
    });
  });
});

describe("잇기 물음의 글", () => {
  it("접수 번호가 있고 심사 중이면 「신청함」으로 바뀐다고 적는다", () => {
    expect(linkText(unlinked())).toEqual({
      who: "김담당이 「AI 피드백」에 적은 신청입니다: 12/18 신청 · 심사 중",
      effect: "정책 이름이 똑같습니다. 맞으면 이 건이 「신청함」으로 바뀌고, 아니면 그대로입니다.",
    });
  });

  it("「성과」 탭에 파일을 붙여 적은 신청도 같은 꼴이다", () => {
    expect(linkText(unlinked({ card: false, proof: "file" }))).toEqual({
      who: "김담당이 고객사 상세의 「성과」 탭에 적은 신청입니다: 12/18 신청 · 심사 중",
      effect: "정책 이름이 똑같습니다. 맞으면 이 건이 「신청함」으로 바뀌고, 아니면 그대로입니다.",
    });
  });

  it("접수증도 접수 번호도 없으면 그렇게 붙이고 「신청함」을 말하지 않는다", () => {
    expect(linkText(unlinked({ card: false, proof: null }))).toEqual({
      who: "김담당이 고객사 상세의 「성과」 탭에 적은 신청입니다: 12/18 신청 · 심사 중 · 접수증도 접수 번호도 없음",
      effect: "정책 이름이 똑같습니다. 맞으면 이 건에 잇고, 아니면 그대로입니다.",
    });
  });

  it.each([
    ["rejected", "12/18 신청 · 1/15 탈락", "「탈락」으로"],
    ["approved", "12/18 신청 · 1/15 선정", "「선정」으로"],
    ["dropped", "12/18 신청 · 1/15 포기", "「포기」로"],
  ] as const)("이미 %s 로 적힌 신청은 그 결과로 끝난다고 적는다", (result, facts, as) => {
    expect(linkText(unlinked({ ended: { result, on: "2027-01-15" } }))).toEqual({
      who: `김담당이 「AI 피드백」에 적은 신청입니다: ${facts}`,
      effect: `정책 이름이 똑같습니다. 맞으면 이 건이 ${as} 끝나고, 아니면 그대로입니다.`,
    });
  });

  it("결과가 적힌 신청은 근거가 없어도 그 결과만 적는다", () => {
    expect(linkText(unlinked({ card: false, proof: null, ended: { result: "rejected", on: "2027-01-15" } })).who).toBe(
      "김담당이 고객사 상세의 「성과」 탭에 적은 신청입니다: 12/18 신청 · 1/15 탈락",
    );
  });

  it("날짜가 비어 있으면 날짜를 빼고 적는다", () => {
    expect(linkText(unlinked({ appliedAt: null })).who).toBe("김담당이 「AI 피드백」에 적은 신청입니다: 심사 중");
    expect(linkText(unlinked({ appliedAt: null, ended: { result: "approved", on: null } })).who).toBe("김담당이 「AI 피드백」에 적은 신청입니다: 선정");
  });
});

describe("파일 줄", () => {
  it("오늘 올린 파일", () => {
    expect(fileWhen("2026-12-18", "2026-12-18")).toBe("오늘 올림 · 신청한 뒤에 올라온 파일입니다");
  });

  it("그 전에 올린 파일은 날짜로", () => {
    expect(fileWhen("2026-12-09", "2026-12-18")).toBe("12/9 올림 · 신청한 뒤에 올라온 파일입니다");
  });
});
