import { describe, expect, it } from "vitest";
import { findPrivate } from "./text-mask";

const NAMES = ["(주)가나다식품", "홍길동", "주식회사 하늘 상사", "김"];
const kinds = (text: string, names: readonly string[] = NAMES) => findPrivate(text, names).map((f) => f.kind);

describe("findPrivate", () => {
  it.each(["가나다식품에 물었다", "가나다 식품 대표가 답했다", "㈜가나다식품 자료", "하늘상사는 늦었다", "홍길동 대표"])(
    "이름은 빈칸·법인 표시를 뺀 꼴로도 찾는다: %s",
    (text) => expect(kinds(text)).toEqual(["name"]),
  );

  it("두 글자 미만 이름은 견주지 않는다", () => {
    expect(kinds("김 서방이 서류를 냈다")).toEqual([]);
  });

  it.each(["010-1234-5678", "01012345678", "010 1234 5678", "02-123-4567", "031)1234-5678", "0701234567 8".replace(" ", "")])(
    "전화번호를 찾는다: %s",
    (phone) => expect(kinds(`전화 ${phone} 로 확인`)).toEqual(["phone"]),
  );

  it("이메일 주소를 찾는다", () => {
    expect(kinds("보낼 곳 hong.gd+1@example.co.kr")).toEqual(["email"]);
  });

  it.each(["123-45-67890", "1234567890", "110111-1234567", "계좌 110-123-456789", "1,234,567"])("긴 번호를 찾는다: %s", (text) =>
    expect(kinds(text)).toEqual(["number"]),
  );

  it.each([
    "3,000만원",
    "500만 원",
    "1억 5천만원",
    "한도 5억",
    "수수료 300원",
    "천만원",
    "수억 원",
    "₩5000",
    "5천 원",
    "3만원인 경우",
    "300원인 수수료",
    "2조원 규모",
  ])("금액을 찾는다: %s", (text) => expect(kinds(text)).toEqual(["money"]));

  it.each([
    "3개월 이상 매출 자료",
    "업력 7년 이상",
    "2025년 확정 재무제표",
    "벤처기업확인서",
    "직원 10명 이상이면 된다",
    "1단계 원인을 먼저 본다",
    "마감 3일 전까지 2차 서류를 낸다",
    "1357 콜센터에 물었다",
    "2025 원본을 다시 받았다",
    "제2조 원칙을 따른다",
    "접수일만 원본으로 낸다",
    "해야 할 일만 원하는 대로 한다",
    "신청서 1원칙을 지킨다",
  ])("정상 글은 막지 않는다: %s", (text) => {
    expect(findPrivate(text, NAMES)).toEqual([]);
  });

  it("같은 갈래는 한 번만, 걸린 글자는 담지 않는다", () => {
    const found = findPrivate("010-1111-2222 또는 010-3333-4444, 가나다식품", NAMES);
    expect(found).toEqual([{ kind: "name" }, { kind: "phone" }]);
  });
});
