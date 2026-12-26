import { describe, expect, it } from "vitest";
import {
  domainOfPolicyCategory,
  domainOfPolicyTitle,
  pickPolicyCards,
  policyNameLetters,
  productCategory,
  type LibraryCard,
} from "./pick";

function card(id: string, over: Partial<LibraryCard> = {}): LibraryCard {
  return { id, title: "", section: "", tags: [], ...over };
}

describe("policyNameLetters — 공고 이름에서 사업 이름만 남긴다", () => {
  it.each([
    ["[서울] 2026년 스마트공장 구축 지원사업 참여기업 모집 공고", "스마트공장구축지원사업"],
    ["2026년도 제2차 수출바우처사업 추가 모집 공고", "수출바우처사업"],
    ["'26년 상반기 소공인 특화자금 시행계획 공고", "소공인특화자금"],
    ["【중기부】 탄소중립 전환지원 사업 (수정) 공고", "탄소중립전환지원사업"],
    ["청년창업사관학교 16기 신청 안내", "청년창업사관학교16기"],
    ["2026년 글로벌 강소기업 선정공고", "글로벌강소기업"],
    ["2026년 예비창업패키지 통합모집공고", "예비창업패키지"],
    ["2026년 예비창업패키지통합모집공고", "예비창업패키지"],
    ["2026년 예비창업패키지통합공고", "예비창업패키지"],
  ])("%s", (title, want) => {
    expect(policyNameLetters(title)).toBe(want);
  });

  it("끝이 아닌 자리의 낱말은 이름의 일부라 그대로 둔다", () => {
    expect(policyNameLetters("모집 대행 서비스 지원사업")).toBe("모집대행서비스지원사업");
    expect(policyNameLetters("사회통합 프로그램 운영기관")).toBe("사회통합프로그램운영기관");
  });

  it.each([
    ["2026년 6차산업 지원사업 공고", "6차산업지원사업"],
    ["초격차 2차전지 지원사업 공고", "초격차2차전지지원사업"],
    ["소상공인 2차보전 자금", "소상공인2차보전자금"],
    ["2026년 제2차 수출바우처사업 공고", "수출바우처사업"],
    ["2026년 제 2차 수출바우처사업 공고", "수출바우처사업"],
    ["2026년 제 2 차 수출바우처사업 공고", "수출바우처사업"],
    ["수출바우처사업 2차모집공고", "수출바우처사업"],
    ["2026년 (하반기) 수출바우처사업 (2차) 공고", "수출바우처사업"],
  ])("차수는 낱말이 통째로 차수일 때만 뺀다 — %s", (title, want) => {
    expect(policyNameLetters(title)).toBe(want);
  });

  it.each([
    ["2026 서울시 육성자금 변경공고", "서울시육성자금"],
    ["2026년 수출바우처사업 참여기업 모집공고", "수출바우처사업"],
    ["수출바우처사업모집공고", "수출바우처사업"],
    ["소공인 특화자금 수정공고", "소공인특화자금"],
    ["소공인 특화자금 연장공고", "소공인특화자금"],
    ["소공인 특화자금 추가모집", "소공인특화자금"],
    ["소공인 특화자금 시행계획공고", "소공인특화자금"],
    ["탄소중립 전환지원 사업(수정)", "탄소중립전환지원사업"],
    ["2026년 중소기업 혁신바우처 통합 공고", "중소기업혁신바우처"],
    ["2026년 중소기업 혁신바우처 통합공고", "중소기업혁신바우처"],
    ["2026년 중소기업 혁신바우처 통합 모집 공고", "중소기업혁신바우처"],
  ])("붙여 쓴 공고 말도 뗀다 — %s", (title, want) => {
    expect(policyNameLetters(title)).toBe(want);
  });

  it.each([
    ["(서울) 2026년 스마트공장 구축 지원사업 공고", "스마트공장구축지원사업"],
    ["<중기부> 탄소중립 전환지원 사업 공고", "탄소중립전환지원사업"],
    ["[서울 강남구] 소공인 특화자금", "소공인특화자금"],
    ["(경기·수원시) 소공인 특화자금", "소공인특화자금"],
    ["〈서울산업진흥원〉 소공인 특화자금", "소공인특화자금"],
    ["2026년 [재공고] 소공인 특화자금", "소공인특화자금"],
  ])("앞 괄호가 지역·기관 이름이거나 공고 말이면 뗀다 — %s", (title, want) => {
    expect(policyNameLetters(title)).toBe(want);
  });

  it("지역·기관 이름이 아닌 앞 괄호는 사업 이름의 일부다", () => {
    expect(policyNameLetters("(예비)창업패키지 모집공고")).toBe("예비창업패키지");
    expect(policyNameLetters("[예비] 창업패키지")).toBe("예비창업패키지");
  });

  it.each([
    "2026년 지원사업 모집 공고",
    "운전자금",
    "시설자금",
    "특례보증",
    "창업자금",
    "중소기업지원사업",
    "2026년 중소기업 지원사업 시행계획 공고",
    "소상공인 정책자금",
    "운전 및 시설자금",
    "6차 산업 지원사업",
  ])("일반 낱말뿐인 이름은 쓰지 않는다 — %s", (title) => {
    expect(policyNameLetters(title)).toBeNull();
  });

  it("분야 이름이거나 너무 짧은 이름은 쓰지 않는다 — 아무 카드나 맞아 버린다", () => {
    expect(policyNameLetters("정책자금")).toBeNull();
    expect(policyNameLetters("2026년 기업인증 안내")).toBeNull();
    expect(policyNameLetters("R&D 공고")).toBeNull();
    expect(policyNameLetters("2026년 우수기업 선정 공고")).toBeNull();
    expect(policyNameLetters("2026년 모집 공고")).toBeNull();
    expect(policyNameLetters("")).toBeNull();
  });
});

describe("policyNameLetters — 같은 말이 길게 이어져도 바로 끝난다", () => {
  it.each(["시행계획", "중소기업", "통합공고", "통합모집", "선정"])("「%s」가 60번 이어진 제목", (word) => {
    const began = performance.now();
    policyNameLetters(`${word.repeat(60)}끝`);
    expect(performance.now() - began).toBeLessThan(200);
  });
});

describe("pickPolicyCards — 그 정책의 자료만 고른다", () => {
  const NAME = "2026년 수출바우처사업 참여기업 모집 공고";

  it("이어 둔 카드가 먼저 오고, 이름이 든 카드가 뒤를 잇는다", () => {
    const cards = [
      card("title", { title: "수출바우처사업 신청 순서" }),
      card("linked", { title: "처음 통화할 때 물을 것" }),
      card("other", { title: "노무 상담 순서" }),
    ];
    expect(pickPolicyCards(cards, NAME, ["linked"])).toEqual(["linked", "title"]);
  });

  it("제목 · 장 이름 · 꼬리표 가운데 하나에 이름 전체가 들면 고른다", () => {
    const cards = [
      card("title", { title: "「수출 바우처 사업」 신청 순서" }),
      card("tag", { title: "서류 다섯 가지", tags: ["서류", "수출바우처사업"] }),
      card("section", { title: "금액", section: "수출바우처사업" }),
    ];
    expect(pickPolicyCards(cards, NAME, [])).toEqual(["title", "tag", "section"]);
  });

  it.each([
    ["[수원시] 2026년 육성자금 지원 공고", "소상공인 육성자금 자격"],
    ["[강원] 경영안정자금 지원 공고", "경영안정자금지원 절차"],
    ["2026년 바우처사업 참여기업 모집", "바우처사업 신청"],
    ["2026년 창업패키지 모집 공고", "창업패키지 준비"],
    ["2026년 고용 지원금 안내", "지원금 신청"],
  ])("흔한 말뿐인 이름은 다른 사업 카드를 잡지 않는다: %s", (title, cardTitle) => {
    expect(pickPolicyCards([card("other", { title: cardTitle })], title, [])).toEqual([]);
  });

  it.each([
    ["2026년 수출바우처사업 모집", "수출바우처사업 신청"],
    ["2026년 예비창업패키지 모집 공고", "예비창업패키지 자격"],
    ["2026년 서울시육성자금 공고", "서울시 육성자금 자격"],
    ["2026년 일반경영안정자금 공고", "일반 경영안정자금 자격"],
  ])("그 사업만의 말이 하나라도 든 이름은 그대로 찾는다: %s", (title, cardTitle) => {
    expect(pickPolicyCards([card("mine", { title: cardTitle })], title, [])).toEqual(["mine"]);
  });

  it("이름이 다른 낱말의 가운데에서 시작하면 다른 사업이다", () => {
    const cards = [
      card("longer", { title: "글로벌청년창업사관학교 절차" }),
      card("mine", { title: "2026청년창업사관학교 절차" }),
      card("spaced", { title: "절차 — 청년 창업 사관학교" }),
    ];
    expect(pickPolicyCards(cards, "청년창업사관학교 모집 공고", [])).toEqual(["mine", "spaced"]);
  });

  it("앞 괄호의 지역과 다른 지역 카드는 빼고, 지역을 안 적은 카드와 이어 둔 카드는 남긴다", () => {
    const cards = [
      card("busan", { title: "부산 스마트공장 구축 지원사업" }),
      card("busanTag", { title: "스마트공장 구축 지원사업 절차", tags: ["부산광역시"] }),
      card("seoul", { title: "스마트공장 구축 지원사업 서류", tags: ["서울시"] }),
      card("both", { title: "서울 · 부산 스마트공장 구축 지원사업" }),
      card("none", { title: "스마트공장 구축 지원사업" }),
      card("linked", { title: "부산 스마트공장 구축 지원사업 안내" }),
    ];
    expect(pickPolicyCards(cards, "[서울] 2026년 스마트공장 구축 지원사업 모집 공고", ["linked"])).toEqual(["linked", "seoul", "both", "none"]);
    expect(pickPolicyCards(cards, "[제 2 차][서울] 2026년 스마트공장 구축 지원사업 모집 공고", [])).toEqual(["seoul", "both", "none"]);
    expect(pickPolicyCards(cards.slice(0, 1), "2026년 스마트공장 구축 지원사업 모집 공고", [])).toEqual(["busan"]);
    const south = [card("a", { title: "경상남도 스마트공장 구축 지원사업" }), card("b", { title: "경북 스마트공장 구축 지원사업" })];
    expect(pickPolicyCards(south, "(경남) 스마트공장 구축 지원사업 공고", [])).toEqual(["a"]);
  });

  it("이름의 일부만 맞는 카드는 그 정책 자료로 세지 않는다", () => {
    const cards = [
      card("part", { title: "수출바우처 정산 방법" }),
      card("split", { title: "수출바우처", tags: ["사업"] }),
    ];
    expect(pickPolicyCards(cards, NAME, [])).toEqual([]);
  });

  it("이름을 못 쓰는 정책은 이어 둔 카드만 고른다", () => {
    const cards = [card("a", { title: "정책자금 첫 상담" }), card("b", { title: "정책자금 서류" })];
    expect(pickPolicyCards(cards, "정책자금", ["b"])).toEqual(["b"]);
  });

  it("일반 낱말뿐인 정책은 다른 사업 카드를 잡지 않는다", () => {
    const cards = [card("a", { title: "중진공 운전자금" }), card("b", { title: "스마트공장 지원사업" })];
    expect(pickPolicyCards(cards, "2026년 운전자금 공고", [])).toEqual([]);
    expect(pickPolicyCards(cards, "지원사업 모집 공고", [])).toEqual([]);
  });

  it("두 사업을 묶은 제목은 나눠 읽지 않는다 — 분야 자료로 떨어진다", () => {
    const cards = [card("a", { title: "수출바우처 지원사업" }), card("b", { title: "혁신바우처 지원사업" })];
    expect(pickPolicyCards(cards, "수출바우처 및 혁신바우처 지원사업 공고", [])).toEqual([]);
  });

  it("목록에 없는 카드가 이어져 있으면 세지 않는다 — 내린 카드다", () => {
    expect(pickPolicyCards([card("a")], NAME, ["gone"])).toEqual([]);
  });

  it("이어 둔 카드의 이름도 맞으면 한 번만 담는다", () => {
    const cards = [card("a", { title: "수출바우처사업 신청 순서" })];
    expect(pickPolicyCards(cards, NAME, ["a", "a"])).toEqual(["a"]);
  });
});

describe("domainOfPolicyCategory — 정책 분야와 자료실 분야를 잇는다", () => {
  it.each([
    ["정책자금", "policy-fund"],
    ["채무조정", "policy-fund"],
    ["인증제도", "cert"],
    ["고용·인력", "hr"],
    ["R&D·기술", "patent"],
    ["무상지원금", "voucher"],
    ["수출", "voucher"],
  ])("%s → %s", (category, domain) => {
    expect(domainOfPolicyCategory(category)).toBe(domain);
  });

  it("맞는 분야가 없으면 null — 아무 분야나 고르지 않는다", () => {
    expect(domainOfPolicyCategory("기타")).toBeNull();
    expect(domainOfPolicyCategory("")).toBeNull();
    expect(domainOfPolicyCategory("모르는 분야")).toBeNull();
  });
});

describe("domainOfPolicyTitle — 제목이 자료실 분야 이름이면 그 분야다", () => {
  it.each([
    ["2026년 S-OJT 모집 공고", "sojt"],
    ["[서울] S-OJT 참여기업 모집공고", "sojt"],
    ["정책자금", "policy-fund"],
    ["특허·연구소 안내", "patent"],
  ])("%s → %s", (title, domain) => {
    expect(domainOfPolicyTitle(title)).toBe(domain);
  });

  it("분야 이름이 아니면 null — 분야는 정책의 갈래로 정한다", () => {
    expect(domainOfPolicyTitle("수출바우처사업 공고")).toBeNull();
    expect(domainOfPolicyTitle("S-OJT 지원사업")).toBeNull();
    expect(domainOfPolicyTitle("")).toBeNull();
  });
});

describe("productCategory — 상품 종류를 정책 분야로 옮긴다", () => {
  it("보조금과 인증만 따로 두고 나머지 돈 상품은 정책자금이다", () => {
    expect(productCategory({ kind: "grant" })).toBe("무상지원금");
    expect(productCategory({ kind: "cert" })).toBe("인증제도");
    expect(productCategory({ kind: "loan" })).toBe("정책자금");
    expect(productCategory({ kind: "guarantee" })).toBe("정책자금");
    expect(productCategory({ kind: "card" })).toBe("정책자금");
  });

  it("종류를 못 읽으면 빈칸이다 — 정책자금이라고 짐작하지 않는다", () => {
    expect(productCategory(null)).toBe("");
    expect(productCategory({ kind: "새 종류" })).toBe("");
    expect(productCategory("loan")).toBe("");
  });
});
