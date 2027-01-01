import { describe, expect, it } from "vitest";
import { fallbackDocGuide } from "./doc-source";

const MUST_HAVE_DOCS = [
  "홈택스 업종 코드 화면",
  "폐업사실증명",
  "폐업사실증명원",
  "휴업사실증명",
  "사업자등록 상태 조회",
  "사업자등록사실여부증명원",
  "사업자등록증명원",
  "법인등기사항증명서",
  "부가가치세 과세표준증명원",
  "신용점수 조회 화면",
  "신용정보조회서",
  "기업신용평가등급확인서",
  "금융거래확인서",
  "보증보험증권",
  "감사보고서",
  "체불 사업주 명단 조회 화면",
  "산업재해 발생 확인서",
  "고용24 우선지원대상기업 확인",
  "고용보험 피보험자격 이력내역서",
  "이직확인서",
  "직업훈련이력확인서",
  "재직증명서",
  "경력증명서",
  "취업규칙",
  "육아휴직 확인서",
  "재해 중소기업 확인증",
  "재해 확인 서류",
  "법원 결정문(해당하는 경우)",
  "개인회생 면책결정문",
  "범죄경력회보서",
  "장애인증명서",
  "외국인등록증",
  "국가기술자격증",
  "졸업증명서",
  "재학증명서",
  "NTIS 제재정보조회",
  "참여 제한 여부 확인서",
  "중복성검토 증빙서류(NTIS)",
  "조달청 경쟁입찰참가자격 등록증",
  "부정당업자 제재 사실 없음 증명서류",
  "산업단지 입주계약 확인서",
  "토지이음 확인 결과",
  "관세납세증명서",
  "징수유예 확인 서류",
  "기술자료 임치계약서",
  "중소기업지원사업 통합관리시스템 쏠림검증 결과",
  "국세·지방세 납세증명서",
  "국세·지방세·4대보험완납증명서",
  "사업계획서",
  "참가신청서",
  "신청자격 적정성 확인서",
  "부정당업자 제재처분 관련 서약서",
  "기업 소개자료",
  "처음 보는 특이한 공고 증빙자료",
];

describe("fallbackDocGuide — 전 서류 받는 방법·받는 곳·확인 글자·쓰는 까닭 0건 누락 보장", () => {
  it.each(MUST_HAVE_DOCS)("「%s」는 받는 곳·방법(2단계 이상)·확인 글자·카톡 안내·쓰는 까닭이 모두 채워진다", (name) => {
    const g = fallbackDocGuide(name);
    expect(g.from.trim().length).toBeGreaterThan(0);
    expect(g.how.length).toBeGreaterThanOrEqual(2);
    expect(g.look.length).toBeGreaterThanOrEqual(2);
    expect(g.tell.trim().length).toBeGreaterThan(0);
    expect(g.why.trim().length).toBeGreaterThan(0);
    expect(g.from).not.toContain("자료에 없음");
    expect(g.why).not.toContain("자료에 없음");
    expect(g.how.join(" ")).not.toContain("자료에 없음");
  });

  it("홈택스 업종 코드 화면은 My홈택스 실제 공식 경로를 안내한다", () => {
    const g = fallbackDocGuide("홈택스 업종 코드 화면");
    expect(g.from).toBe("홈택스");
    expect(g.how.join(" ")).toContain("My홈택스");
    expect(g.how.join(" ")).toContain("사업자등록사항 및 담당자 안내");
    expect(g.look).toContain("주업종 6자리 코드");
  });

  it("4대보험 완납·부동산 등기부등본·부정당업자 서약서는 국세·법인등기·나라장터 등록증과 섞이지 않는다", () => {
    const ins = fallbackDocGuide("4대보험 완납증명서");
    expect(ins.from).toBe("4대사회보험 정보연계센터");
    expect(ins.tell).toContain("4대보험 완납증명서");
    expect(ins.tell).not.toContain("홈택스");

    const real = fallbackDocGuide("부동산 등기부등본");
    expect(real.from).toBe("인터넷등기소");
    expect(real.how.join(" ")).toContain("부동산 열람/발급");
    expect(real.how.join(" ")).not.toContain("법인열람/발급");

    const pledge = fallbackDocGuide("부정당업자 제재처분 관련 서약서");
    expect(pledge.from).not.toContain("나라장터");
    expect(pledge.how.join(" ")).not.toContain("경쟁입찰참가자격등록증");
  });
});
