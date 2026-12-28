import { expect, it } from "vitest";
import { fullText, webUrl } from "./guide-format";

it("근거를 확인한 날은 해까지 적는다", () => {
  expect(fullText("2026-01-01")).toBe("2026년 1월 1일");
});

it("웹 주소만 연다", () => {
  expect([webUrl("https://example.com/a"), webUrl("javascript:alert(1)"), webUrl("/a"), webUrl(null)]).toEqual(["https://example.com/a", null, null, null]);
});
