import { describe, expect, it } from "vitest";
import { conditionGroups, contactLines, dialOf, figureTokens, mergeLines, richLines, sameKey, type RichLine } from "./rich-text";

const line = (text: string, label = "", note = ""): RichLine => ({ label, text, note });
const texts = (raw: string): string[] => richLines(raw).map((row) => row.text);
/** 나누고 합쳐도 원문의 글자가 남아 있는가 — 글머리표·쉼표·마침표만 빠질 수 있다. */
const kept = (raw: string): string => sameKey(richLines(raw).map((row) => `${row.label}${row.text}${row.note}`).join(""));

describe("설명글을 줄로 나누기", () => {
  it("빈 글은 빈 목록이다", () => {
    expect(richLines("")).toEqual([]);
    expect(richLines("  \n || ")).toEqual([]);
  });

  it("문장·세로줄·줄바꿈·글머리표마다 나눈다", () => {
    expect(texts("신청 기업을 심사합니다. 결과는 문자로 알립니다.")).toEqual(["신청 기업을 심사합니다", "결과는 문자로 알립니다"]);
    expect(texts("○ 소상공인||○ 예비 창업자\n- 재창업자")).toEqual(["소상공인", "예비 창업자", "재창업자"]);
    expect(texts("① 온라인 신청 ② 방문 접수")).toEqual(["온라인 신청", "방문 접수"]);
  });

  it("숫자 사이의 점과 괄호 안에서는 자르지 않는다", () => {
    expect(texts("금리 3.5% 고정")).toEqual(["금리 3.5% 고정"]);
    expect(texts("소상공인(음식점; 숙박업)")).toEqual(["소상공인(음식점; 숙박업)"]);
    expect(texts("1,000만원 한도")).toEqual(["1,000만원 한도"]);
  });

  it("앞의 이름을 따로 떼고, 주소의 쌍점은 이름으로 보지 않는다", () => {
    expect(richLines("지원 한도: 최대 5천만원")).toEqual([line("최대 5천만원", "지원 한도")]);
    expect(richLines("(신청기간) 12월 31일까지")).toEqual([line("12월 31일까지", "신청기간")]);
    expect(richLines("https://example.com/a")[0]!.label).toBe("");
  });

  it("긴 괄호와 줄표 뒤는 덧말로 내리고, 짧은 괄호는 그대로 둔다", () => {
    expect(richLines("시제품 제작비 지원(기업당 한 번만 신청할 수 있음)")).toEqual([line("시제품 제작비 지원", "", "기업당 한 번만 신청할 수 있음")]);
    expect(richLines("사업자등록증 — 최근 3개월 안에 발급")).toEqual([line("사업자등록증", "", "최근 3개월 안에 발급")]);
    expect(richLines("소상공인 확인서(필수)")).toEqual([line("소상공인 확인서(필수)")]);
  });

  it("지원 내용이 이어질 때만 쉼표에서 나눈다", () => {
    expect(texts("시제품 제작비 지원, 해외 전시회 참가, 전문가 무료 상담")).toHaveLength(3);
    expect(texts("음식점, 숙박업, 도매업")).toEqual(["음식점, 숙박업, 도매업"]);
  });

  it("나눈 뒤에도 원문 글자가 빠지지 않는다", () => {
    const raw = "지원 대상: 매출 1억 400만 원 이하 소상공인. 단, 유흥업은 제외(지방세 체납 기업도 신청할 수 없음); 창업 3년 이내 우대";
    expect(kept(raw)).toBe(sameKey(raw));
  });
});

describe("숫자 강조", () => {
  const strong = (text: string): string[] => figureTokens(text).filter((token) => token.strong).map((token) => token.text);

  it("금액·비율·기한을 통째로 굵게 한다", () => {
    expect(strong("매출 1억 400만 원 이하")).toEqual(["1억 400만 원 이하"]);
    expect(strong("자부담 30% 이상, 최대 2억원")).toEqual(["30% 이상", "최대 2억원"]);
    expect(strong("창업 3년 이내")).toEqual(["3년 이내"]);
  });

  it("글자는 하나도 바꾸지 않는다", () => {
    const raw = "  상시근로자 5인 미만, 연 매출 10억~50억 원  ";
    expect(figureTokens(raw).map((token) => token.text).join("")).toBe(raw);
    expect(figureTokens("숫자 없는 글")).toEqual([{ text: "숫자 없는 글", strong: false }]);
  });
});

describe("되풀이된 줄 합치기", () => {
  it("띄어쓰기·부호만 다르거나 다른 줄에 들어 있으면 긴 쪽만 남기고 이름을 물려준다", () => {
    expect(mergeLines([line("소상공인", "대상"), line("서울에 있는 소 상 공 인")])).toEqual([line("서울에 있는 소 상 공 인", "대상")]);
  });

  it("숫자나 이상·이하·제외가 다르면 비슷해도 합치지 않는다", () => {
    expect(mergeLines([line("상시근로자 수가 5명 이상인 제조업 기업"), line("상시근로자 수가 9명 이상인 제조업 기업")])).toHaveLength(2);
    expect(mergeLines([line("상시근로자 수가 5명 이상인 제조업 기업"), line("상시근로자 수가 5명 이하인 제조업 기업")])).toHaveLength(2);
  });

  it("앞 묶음에 이미 나온 줄은 다시 싣지 않는다", () => {
    expect(mergeLines([line("지방세 체납이 없을 것"), line("창업 7년 이내")], [line("지방세 체납이 없을 것")])).toEqual([line("창업 7년 이내")]);
  });
});

describe("신청 자격 묶기", () => {
  it("물어야 하는 줄이 먼저이고 두 묶음에 겹치지 않는다", () => {
    const got = conditionGroups({
      target: "서울 소상공인",
      conditions: [{ label: "세금", text: "지방세 체납이 없을 것" }, { label: "업력", text: "창업 7년 이내" }],
      humanCheck: ["지방세 체납이 없을 것"],
    });
    expect(got.ask).toEqual([line("지방세 체납이 없을 것")]);
    expect(got.who).toEqual([line("서울 소상공인"), line("창업 7년 이내", "업력")]);
    expect(got.unread).toBe(false);
  });

  it("머리만 있는 줄은 다음 줄의 이름이 된다", () => {
    expect(conditionGroups({ target: "[선정 기준]\n매출이 줄어든 기업", conditions: [], humanCheck: [] }).who).toEqual([line("매출이 줄어든 기업", "선정 기준")]);
  });

  it("공고에서 못 찾았다는 줄은 목록에 싣지 않고 표시만 남긴다", () => {
    const got = conditionGroups({ target: "", conditions: [], humanCheck: ["신청 자격을 본문에서 못 찾음"] });
    expect(got).toEqual({ ask: [], who: [], unread: true });
  });
});

describe("문의처", () => {
  it("기관마다 한 줄로, 이름과 번호를 나눈다", () => {
    expect(contactLines("경남테크노파크/055-211-5274~6||콜센터 1357")).toEqual([
      { name: "경남테크노파크", phone: "055-211-5274~6" },
      { name: "콜센터", phone: "1357" },
    ]);
    expect(contactLines("누리집에서 문의")).toEqual([{ name: "누리집에서 문의", phone: "" }]);
  });

  it("줄여 적은 번호에서는 첫 번호로만 건다", () => {
    expect(dialOf("055-211-5274~6")).toBe("0552115274");
    expect(dialOf("(02) 1234-5678, 5679")).toBe("0212345678");
    expect(dialOf("1588-1234")).toBe("15881234");
    expect(dialOf("1357")).toBe("1357");
    expect(dialOf("누리집")).toBe("");
  });
});
