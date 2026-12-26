import { describe, expect, it } from "vitest";
import { DUTY_KINDS } from "../../../serve/policy-duty/kinds";
import { duty, TODAY } from "../work.fixture";
import { clockText, dueLabel, jobSentence, jobWhy, longDayWeek, pendingAsks, shortTitle, TEXT_KINDS, whyCodes, wonText } from "./today-text";

const whyText = (...args: Parameters<typeof jobWhy>) => jobWhy(...args).map((part) => part.text).join("");
const ask = (label: string, doc: string, got = false) => ({ factKey: label, label, doc, ask: "", policyCount: 1, got });

describe("오늘 할 일의 글", () => {
  it("24종 모두 제 글이 있다 — 새 종류가 생기면 실패한다", () => {
    expect([...TEXT_KINDS].sort()).toEqual(DUTY_KINDS.map((item) => item.kind).sort());
  });

  it("종류와 까닭마다 빈 글 · undefined · 「공고를 확인」 부류가 없다", () => {
    for (const kind of TEXT_KINDS)
      for (const reason of whyCodes(kind)) {
        const line = duty("a", { kind: kind as never, reason: reason as never });
        for (const text of [shortTitle(line, TODAY), jobSentence(line, TODAY), whyText(line, TODAY), dueLabel(line, TODAY).text]) {
          expect(text.trim(), `${kind}/${reason}`).not.toBe("");
          expect(text, `${kind}/${reason}`).not.toMatch(/undefined|null|NaN|원문|공고문?을? 확인/);
        }
      }
  });

  it("모르는 종류도 고객 이름과 함께 보인다", () => {
    const line = duty("a", { kind: "brand_new" as never });
    expect(shortTitle(line, TODAY)).toBe("할 일");
    expect(jobSentence(line, TODAY)).toContain(line.companyName);
    expect(jobWhy(line, TODAY)).toEqual([]);
  });

  it("늦은 일은 며칠 지났는지를 빨갛게 말한다", () => {
    const line = duty("a", { kind: "docs", reason: "materials_missing", dueOn: "2026-12-21", asks: [ask("명부", "4대보험 명부")] });
    expect(dueLabel(line, TODAY)).toEqual({ text: "3일 지남", late: true });
    expect(jobWhy(line, TODAY).at(-1)).toEqual({ text: "3일 지났어요.", tone: "bad" });
    expect(jobSentence(line, TODAY)).toMatch(/에 전화해서 4대보험 명부를 오늘 받으세요\.$/);
  });

  it("서류와 말로 물을 것을 나눠 말하고 받은 것은 뺀다", () => {
    const asks = [ask("명부", "4대보험 명부", true), ask("매출", "작년 매출 자료"), ask("직원 수", "")];
    const line = duty("a", { kind: "docs", reason: "materials_missing", dueOn: TODAY, asks });
    expect(pendingAsks(line)).toEqual({ docs: ["작년 매출 자료"], words: ["직원 수"] });
    expect(jobSentence(line, TODAY)).toMatch(/에서 작년 매출 자료를 받고 직원 수를 물어보세요\.$/);
  });

  it("금액은 받은 값이 있을 때만 말한다", () => {
    const line = duty("a", { kind: "invoice", reason: "not_claimed" });
    expect(jobSentence(line, TODAY)).toMatch(/에 성공보수 청구서를 보내세요\.$/);
    expect(jobSentence(line, TODAY, { grant: null, fee: 2_400_000 })).toMatch(/에 성공보수 240만 원 청구서를 보내세요\.$/);
    expect(wonText(1_234_567)).toBe("1,234,567원");
  });

  it("날짜와 시각을 쉬운 말로 적는다", () => {
    expect(longDayWeek("2026-12-28")).toBe("12월 28일(월)");
    expect([clockText("10:30"), clockText("13:00"), clockText("00:05"), clockText("12:00")]).toEqual(["오전 10시 30분", "오후 1시", "오전 12시 5분", "오후 12시"]);
  });
});
