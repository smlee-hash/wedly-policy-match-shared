import { describe, expect, it } from "vitest";
import { ATTACHMENT_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../funding/funding-map";
import { UNREADABLE_STRUCTURE_NOTE } from "./match-engine";
import { asksToReadNotice, plainCheckText } from "./plain-check";

describe("asksToReadNotice", () => {
  it.each([
    "최종 자격은 공고 원문에서 확인하세요.",
    "원문 확인 필요",
    "원문과 대조해 주세요",
    "아래 원문을 읽어 주세요",
    "접수 일정은 공고에서 직접 확인하세요.",
    "공고를 먼저 살펴 주세요",
    "이 조건은 직접 확인이 필요합니다",
    "업종 제한 공고 — 사람이 확인",
    "원문\n      확인 필요",
    "원문 없는 조건이 있음 — 공고문에서 자격 확인 필요",
  ])("걸린다: %s", (text) => {
    expect(asksToReadNotice(text)).toBe(true);
  });

  it.each([
    "공고 대조 결과를 불러오지 못했습니다",
    "원문 열기",
    "원문 링크",
    "원공고 탭에서 원문·첨부를 볼 수 있습니다",
    "AI가 자격 조건을 다시 읽는 중",
    "AI가 공고를 읽어 정리한 내용입니다",
    "첨부를 받아오지 못했습니다. 잠시 뒤 다시 눌러 주세요.",
    "사업장 주소를 받으면 정해짐",
    "공고에 서류 목록이 없음 — 기본 서류부터 준비",
    "공고 조건 확인 필요",
  ])("안 걸린다: %s", (text) => {
    expect(asksToReadNotice(text)).toBe(false);
  });
});

describe("plainCheckText", () => {
  it.each([
    [PRE_STRUCTURE_TO_CHECK, "AI가 자격 조건을 다시 읽는 중"],
    ["자격 조건 원문 확인", "AI가 자격 조건을 다시 읽는 중"],
    [ATTACHMENT_TO_CHECK, "첨부 속 조건을 AI가 다시 읽는 중"],
    [UNREADABLE_STRUCTURE_NOTE, "정리한 내용을 읽지 못했습니다 — AI가 다시 읽는 중입니다"],
    ["첨부 원문 확인 필요: 공고문.hwp", "아직 못 읽은 첨부: 공고문.hwp"],
    ["첨부를 다 읽지 못함 — 조건이 빠졌을 수 있습니다", "첨부를 다 읽지 못함 — AI가 다시 읽는 중입니다"],
    ["지원대상 원문을 읽지 못했습니다 — 기관 안내에서 직접 확인하세요", "지원대상 글을 아직 모으지 못했습니다"],
    ["자격조건을 본문에서 못 찾음 — 원문·첨부 확인", "자격조건을 본문에서 못 찾음 — AI가 다시 읽는 중"],
    ["공고가 길어 AI 가 끝까지 읽지 못했습니다 — 원문을 직접 확인하세요", "공고가 길어 AI 가 끝까지 읽지 못했습니다 — 이어서 다시 읽는 중"],
    ["원문 없는 조건이 있음 — 공고문에서 자격 확인 필요", "원문 없는 조건이 있음 — AI가 다시 읽는 중"],
    ["공고 원문에서 자격 조건 확인", "AI가 자격 조건을 다시 읽는 중"],
    ["공고 원문에서 제출 서류 확인", "기본 서류 준비"],
    ["공고 원문에서 필요한 서류 확인", "공고에 서류 목록이 없음 — 기본 서류부터 준비"],
  ])("저장 글 「%s」은 「%s」로 보인다", (stored, shown) => {
    expect(plainCheckText(stored)).toBe(shown);
    expect(asksToReadNotice(shown)).toBe(false);
  });

  it("표에 없는 글은 그대로 돌려준다", () => {
    expect(plainCheckText("직원 수 확인")).toBe("직원 수 확인");
    expect(plainCheckText("")).toBe("");
  });
});
