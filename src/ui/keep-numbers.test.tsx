import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KEEP_NUMBER_CLASS, keepNumbers, splitNumberRuns } from "./keep-numbers";

function runsOf(text: string): string[] {
  return splitNumberRuns(text).filter((p) => p.number).map((p) => p.text);
}

describe("keepNumbers — 공용 화면 숫자 덩어리 한 줄 묶기", () => {
  it("쉼표·점·쌍점·붙임표가 든 숫자와 붙은 단위 전체를 한 덩어리로 묶는다", () => {
    expect(runsOf("계약 업체 1,234곳 × 모집 중 공고 2,680건")).toEqual(["1,234곳", "2,680건"]);
    expect(runsOf("정책자금·보증 5,000만원 · 고용지원금 19,014,840원")).toEqual(["5,000만원", "19,014,840원"]);
    expect(runsOf("확인 필요 1건(5,000만원)은 확인 전 · 2026-12-19 08:00")).toEqual([
      "5,000만원",
      "2026-12-19",
      "08:00",
    ]);
  });

  it("조각을 이어 붙이면 원래 글과 완전히 같다", () => {
    const sample = "정책자금·보증 5,000만원 · 확인 필요 1건(1,636,364원)은 확인 전";
    expect(splitNumberRuns(sample).map((p) => p.text).join("")).toBe(sample);
  });

  it("구분자가 없는 숫자는 그대로 둔다", () => {
    expect(keepNumbers("확인 필요 3건 · 2026년")).toBe("확인 필요 3건 · 2026년");
  });

  it("숫자 덩어리만 keep-number span 으로 감싼다", () => {
    const html = renderToStaticMarkup(<p>{keepNumbers("정책자금·보증 5,000만원")}</p>);
    expect(html).toBe(`<p>정책자금·보증 <span class="${KEEP_NUMBER_CLASS}">5,000만원</span></p>`);
  });
});
