import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dayText, fullText, josa, leftText, webUrl, weekText } from "./guide-format";
import { CloseChip, KIND_LOOK, KIND_ORDER, Save, Stages } from "./parts";

const TODAY = "2026-12-28";

describe("길잡이 말투", () => {
  it("날짜와 남은 날", () => {
    expect([dayText("2027-01-05"), weekText("2026-12-30"), fullText("2026-01-01")]).toEqual(["1월 5일", "12월 30일(수)", "2026년 1월 1일"]);
    expect([leftText(TODAY, TODAY), leftText("2027-01-05", TODAY), leftText("2026-12-26", TODAY)]).toEqual(["오늘", "8일 남음", "2일 지남"]);
  });
  it("받침을 모르는 글자로 끝나면 하나로 정하지 않는다", () => {
    expect([josa("지원금", "을", "를"), josa("융자", "을", "를"), josa("ISO", "을", "를")]).toEqual(["을", "를", "을(를)"]);
  });
  it("웹 주소만 연다", () => {
    expect([webUrl("https://example.com/a"), webUrl("javascript:alert(1)"), webUrl("/a"), webUrl(null)]).toEqual(["https://example.com/a", null, null, null]);
  });
});

describe("공용 조각", () => {
  it("남은 날은 색과 글자를 함께 바꾼다", () => {
    const [near, soon, far] = ["2026-12-31", "2027-01-07", "2027-01-08"].map((day) => renderToStaticMarkup(<CloseChip day={day} today={TODAY} />));
    expect(near).toContain("3일 남음");
    expect(soon).toContain("10일 남음");
    expect(far).toContain("11일 남음");
    expect(new Set([near, soon, far].map((x) => x.replace(/\d+일 남음/, ""))).size).toBe(3);
  });
  it("고객 단계는 일곱 칸이고 지금 단계는 하나다", () => {
    const html = renderToStaticMarkup(<Stages now={5} />);
    expect(html.match(/<li/g)).toHaveLength(7);
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain("5/7단계");
    expect(html.match(/<svg[^>]*role="img"[^>]*>/g)).toHaveLength(4);
  });
  it("누를 수 없으면 까닭을 적는다", () => {
    const html = renderToStaticMarkup(<Save label="모두 받았어요" why="카톡을 먼저 보내세요." onClick={() => {}} />);
    expect(html).toContain("disabled");
    expect(html).toContain("카톡을 먼저 보내세요.");
  });
  it("일의 종류는 여섯 가지고 색이 모두 다르다", () => {
    expect(new Set(KIND_ORDER.map((k) => KIND_LOOK[k].tile)).size).toBe(6);
  });
});
