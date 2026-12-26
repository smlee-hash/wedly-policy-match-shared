import { describe, expect, it } from "vitest";
import { hasPrivateMark, knownCustomers } from "./private-marks";

const known = knownCustomers([
  { companyName: "㈜한빛정밀공업", keys: ["b:1234567890", "p:0311234567"] },
  { companyName: "주식회사 누리솔", keys: ["p:01099998888"] },
  { companyName: "(주)우리", keys: [] },
  { companyName: "ABC", keys: [] },
  { companyName: "Smart Lab", keys: [] },
  // 이름으로 보지 않을 말
  { companyName: "고객사", keys: [] },
  { companyName: "소상공인 지원사업", keys: [] },
  { companyName: "정책자금", keys: [] },
  { companyName: "", keys: ["b:없음"] },
]);
const marked = (...texts: string[]) => hasPrivateMark(texts, known);

describe("고객 흔적 — 상호", () => {
  it.each([
    ["네 글자 이상은 띄어 쓰거나 뒤에 말이 붙어도 잡는다", "한빛정밀공업은 작년에 선정됐습니다"],
    ["띄어 쓴 이름", "작년에 한빛 정밀 공업이 받았습니다"],
    ["굵게 표시가 이름 가운데 든 글", "**한빛**정밀공업 사례"],
    ["안 보이는 글자를 낀 이름", "한빛\u200b정밀공업"],
    ["특수 덩어리 안의 줄바꿈 표시 뒤", '{"설명":"예\\n한빛정밀공업"}'],
    ["글자 번호로 적은 이름", '{"설명":"\\ud55c\\ube5b\\uc815\\ubc00\\uacf5\\uc5c5"}'],
    ["세 글자 이름 뒤 조사", "누리솔은 서류를 늦게 냈습니다"],
    ["세 글자 이름이 홀로", "예: 누리솔"],
    ["두 글자 이름에 회사 표시", "(주)우리에서 받은 서류"],
    ["두 글자 이름 뒤 회사 표시", "우리㈜ 접수"],
    ["두 글자 이름 뒤 대표", "우리 대표님이 물었습니다"],
    ["영문 세 글자에 회사 표시", "주식회사 ABC"],
    ["영문 네 글자 이상", "Smart Lab 접수 사례"],
  ])("%s", (_name, text) => {
    expect(marked(text)).toBe(true);
  });

  it.each([
    ["흔한 말과 같은 두 글자", "우리 회사에 맞는지 봅니다"],
    ["세 글자로 시작하는 다른 낱말", "누리솔루션이 아니라 다른 말"],
    ["낱말 가운데에 든 이름", "신한빛정밀공업단지"],
    ["영문 약자", "ABC 분석으로 나눕니다"],
    ["영문 이름으로 시작하는 다른 낱말", "smart laboratory"],
    ["자리만 채운 말", "고객사에 확인합니다"],
    ["사업 이름에 쓰는 말만으로 된 이름", "소상공인 지원사업을 봅니다"],
    ["분야 이름", "정책자금 신청"],
    ["아무 이름도 없는 글", "신청서와 사업계획서를 냅니다"],
  ])("%s 은 세지 않는다", (_name, text) => {
    expect(marked(text)).toBe(false);
  });

  it("여러 글 가운데 하나만 걸려도 잡는다", () => {
    expect(marked("신청 절차", "", "출처: 누리솔 상담")).toBe(true);
  });
});

describe("고객 흔적 — 사람 · 번호 · 메일", () => {
  it.each([
    ["사람 이름과 대표", "김민수 대표가 직접 냈습니다"],
    ["붙여 쓴 사장님", "박서준사장님 통화"],
    ["휴대전화", "010-1234-5678 로 연락"],
    ["붙여 쓴 휴대전화", "01012345678"],
    ["나라 번호를 붙인 휴대전화", "+82 10-1234-5678"],
    ["점으로 나눈 휴대전화", "010.1234.5678"],
    ["우리 고객의 일반 전화", "031-123-4567"],
    ["우리 고객의 사업자번호", "1234567890"],
    ["사업자번호 꼴", "220-81-62517"],
    ["주민번호 꼴", "900101-1234567"],
    ["개인 메일", "hong@gmail.com"],
    ["주소처럼 꾸민 메일", "hong@go.kr.example.com"],
  ])("%s", (_name, text) => {
    expect(marked(text)).toBe(true);
  });

  it.each([
    ["기관 대표 전화", "국번 없이 1357, 대표 번호 02-1234-5678"],
    ["기관 메일", "문의 help@semas.or.kr · desk@mss.go.kr"],
    ["금액과 날짜", "최대 1억 원, 2026-12-31 까지, 연 2.5%, 3,000만원"],
    ["업무 낱말과 대표", "고객사 대표 또는 신청자 대표가 서명합니다"],
    ["공동 대표", "공동대표는 모두 서명합니다"],
    ["기관장", "공단 이사장 명의의 확인서"],
    ["법령 번호", "제2026-123호, 제12조제3항"],
  ])("%s 은 세지 않는다", (_name, text) => {
    expect(marked(text)).toBe(false);
  });
});

describe("고객 흔적 — 빠르기", () => {
  it("고객 2만 곳, 긴 글 100장도 오래 걸리지 않는다", () => {
    const many = knownCustomers(
      Array.from({ length: 20_000 }, (_, i) => ({ companyName: `가나상사${i}호점`, keys: [`b:${1_000_000_000 + i}`] })),
    );
    const text = "가나다라 신청 절차를 차례로 봅니다. 가나상사는 없습니다. ".repeat(200);
    const started = performance.now();
    for (let i = 0; i < 100; i++) expect(hasPrivateMark([text], many)).toBe(false);
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});
