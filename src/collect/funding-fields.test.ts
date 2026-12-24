import { describe, expect, it } from "vitest";
import { fundingFieldsOf } from "./funding-fields";

const base = { agency: "고용노동부 고용24", targetText: "", wedlyCategory: "" };

// NO.1075 — 고용24는 요약에 본문을 통째로 담는다. 본문 낱말로 갈래를 정하면
// 「긴급생계지원」 한 마디에 구직자 상담 서비스가 「급할 때」 자금이 된다(실제 78건 중 10건 넘게 어긋났다).
describe("fundingFieldsOf — 고용24 자금 갈래", () => {
  const body = "\n지원형태: 지원금\n○ 긴급생계지원·신용보증·융자·폐업 안내는 다른 기관 소개다.";

  it("본문이 아니라 제목과 첫 줄로 갈래를 정한다", () => {
    const a = { ...base, title: "구직자 도약보장 패키지", summary: `AI 진단과 1:1 상담을 통한 맞춤형 서비스 추천${body}` };
    expect(fundingFieldsOf({ ...a, source: "work24" }).fundingGroup).toBe("grant");
    // 다른 출처는 예전 규칙 그대로다.
    expect(fundingFieldsOf(a).fundingGroup).toBe("urgent");
    expect(fundingFieldsOf({ ...a, source: "bizinfo" }).fundingGroup).toBe("urgent");
  });

  it("갚아야 하는 돈은 「안 갚아도 되는 돈」으로 보내지 않는다", () => {
    expect(fundingFieldsOf({ ...base, source: "work24", title: "직업훈련 생계비 대부", summary: `직업훈련으로 인한 생계 부담을 덜어드립니다.${body}` }).fundingGroup).toBe("policy");
    expect(fundingFieldsOf({ ...base, source: "work24", title: "장애인고용시설자금 융자", summary: `은행 대출금의 이자 비용 일부 지원${body}` }).fundingGroup).toBe("policy");
  });

  it("한도와 금리는 고용24도 본문 전체에서 읽는다", () => {
    const f = fundingFieldsOf({ ...base, source: "work24", title: "장애인 보조공학기기 지원", summary: "보조공학기기 구입 비용 지원\n장애인 1인당 1천5백만원 한도" });
    expect(f.amountMaxWon).toBe(BigInt(15_000_000));
  });
});

// NO.1075 — 보조금24·K-스타트업은 한도·금리를 「지원내용」 칸에만 적는다.
describe("fundingFieldsOf — 지원내용으로 빈칸 채우기", () => {
  const a = { ...base, source: "bojo24", title: "소상공인 육성자금", summary: "소상공인의 경영 안정을 돕습니다" };
  const benefitText = "○ 융자한도 : 업체당 5천만원 이내\n○ 대출금리 : 연 2.0%";

  it("제목·요약에 없는 한도와 금리를 지원내용에서 채운다", () => {
    expect(fundingFieldsOf(a)).toMatchObject({ amountText: "", amountMaxWon: null, rateText: "", rateMin: null });
    const f = fundingFieldsOf({ ...a, benefitText });
    expect(f.amountMaxWon).toBe(BigInt(50_000_000));
    expect(f.amountText).toContain("5천만원");
    expect(f).toMatchObject({ rateText: "연 2.0%", rateMin: 2 });
  });

  it("이미 읽힌 한도·금리는 지원내용으로 바꾸지 않는다", () => {
    const read = { ...a, summary: "업체당 최대 3천만원, 연 1.5% 융자" };
    expect(fundingFieldsOf({ ...read, benefitText })).toEqual(fundingFieldsOf(read));
  });

  it("지원내용의 금리·낱말로 갈래를 바꾸지 않는다", () => {
    const grant = { ...base, source: "bojo24", title: "전통시장 시설 개선 지원", summary: "시설 개선 비용을 보조합니다" };
    const withBenefit = fundingFieldsOf({ ...grant, benefitText: "○ 신용보증·긴급자금 안내\n○ 대출금리 : 연 2.0%" });
    expect(withBenefit.fundingGroup).toBe(fundingFieldsOf(grant).fundingGroup);
    expect(withBenefit.rateText).toBe("연 2.0%");
  });
});
