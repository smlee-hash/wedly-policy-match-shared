// 탈락 분류와 묶음. 있던 열셋의 글자·이름은 저장된 자료가 기대고 있어 바꾸지 않는다.
import { describe, expect, it } from "vitest";
import {
  CustomerOutcomeError,
  FAILURE_CATEGORIES,
  FAILURE_GROUPS,
  FAILURE_SUMMARY_LIMIT,
  canAppeal,
  categoryLabel,
  detailsOf,
  failureGroupOf,
  failureSummary,
  isFailureCategory,
  reasonName,
  requireReason,
  type FailureCategory,
} from "./failure";

const BEFORE = [
  ["revenue", "매출 조건"],
  ["credit", "신용점수"],
  ["debt", "기존 대출이 많음"],
  ["years", "업력"],
  ["industry", "안 되는 업종"],
  ["docs", "서류 부족"],
  ["budget", "예산이 끝남"],
  ["overlap", "다른 지원과 겹침"],
  ["score", "심사 점수"],
  ["unknown", "이유를 안 알려 줌"],
  ["priority", "정책우선도평가"],
  ["gaveup", "포기 (신청한 뒤 그만둠)"],
  ["other", "그 밖"],
];

const MEMBERS = {
  requirement: ["requirement", "revenue", "credit", "debt", "years", "industry", "overlap"],
  score: ["score", "priority"],
  docs: ["docs"],
  budget: ["budget"],
  other: ["other", "unknown"],
  gaveup: ["gaveup"],
};

const KEYS: FailureCategory[] = FAILURE_CATEGORIES.map((row) => row.key);

describe("탈락 분류", () => {
  it("있던 열셋의 글자·이름·차례가 그대로이고 「요건이 안 맞음」 하나가 더해졌다", () => {
    expect(FAILURE_CATEGORIES.map((row) => [row.key, row.label])).toStrictEqual([...BEFORE, ["requirement", "요건이 안 맞음"]]);
  });

  it("requirement 는 아는 값이고 「그 밖」으로 읽히지 않는다", () => {
    expect(isFailureCategory("requirement")).toBe(true);
    expect(categoryLabel("requirement")).toBe("요건이 안 맞음");
    expect(isFailureCategory("nope")).toBe(false);
    expect(categoryLabel("nope")).toBe("그 밖");
  });
});

describe("탈락 묶음", () => {
  it("다섯 묶음의 글자·이름", () => {
    expect(FAILURE_GROUPS.map((row) => [row.key, row.label])).toStrictEqual([
      ["requirement", "요건이 안 맞음"],
      ["score", "점수가 모자람"],
      ["docs", "서류가 모자람"],
      ["budget", "예산이 먼저 끝남"],
      ["other", "기타"],
    ]);
  });

  it("열네 값이 다섯 묶음이나 포기 가운데 한 곳에만 든다", () => {
    expect(Object.values(MEMBERS).flat().sort()).toStrictEqual([...KEYS].sort());
    for (const [group, keys] of Object.entries(MEMBERS)) {
      for (const key of keys) expect(failureGroupOf(key), key).toBe(group);
    }
  });

  it("모르는 글자는 기타", () => {
    for (const unknown of ["nope", "", "toString"]) expect(failureGroupOf(unknown)).toBe("other");
  });

  it("이어 고를 수 있는 자세한 이유 — priority 는 어디에도 없다", () => {
    expect(detailsOf("requirement")).toStrictEqual(["revenue", "credit", "debt", "years", "industry", "overlap"]);
    expect(detailsOf("other")).toStrictEqual(["unknown"]);
    for (const group of ["score", "docs", "budget", "gaveup"] as const) expect(detailsOf(group)).toStrictEqual([]);
  });
});

describe("이유와 근거 요청", () => {
  it("이유만 있으면 통과한다", () => {
    for (const key of KEYS) expect(requireReason(key)).toBe(key);
  });

  it("이유가 없으면 400", () => {
    let caught: unknown;
    try {
      requireReason(undefined);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CustomerOutcomeError);
    expect(caught).toMatchObject({ status: 400, code: "VALIDATION", message: "떨어진 이유를 골라 주세요." });
  });

  it("따져 물을 수 없는 것은 포기와 예산뿐", () => {
    expect(canAppeal("requirement")).toBe(true);
    expect(KEYS.filter((key) => !canAppeal(key))).toStrictEqual(["budget", "gaveup"]);
  });
});

describe("reasonName", () => {
  it("묶음 단추로 고른 이유는 단추 이름으로, 이어 고른 이유는 그 이름으로 부른다", () => {
    for (const { key, label } of FAILURE_GROUPS) expect(reasonName(key)).toBe(label);
    expect(["credit", "unknown", "gaveup"].map(reasonName)).toEqual(["신용점수", "이유를 안 알려 줌", "포기 (신청한 뒤 그만둠)"]);
    expect(failureSummary("score", "점수가 낮습니다. 다음에 오세요.", reasonName)).toBe("점수가 모자람 · 점수가 낮습니다.");
  });
});

describe("failureSummary", () => {
  it("분류 이름과 기관이 한 말의 첫 문장", () => {
    expect(failureSummary("revenue", "매출이 모자랍니다. 내년에 다시 오세요.")).toBe("매출 조건 · 매출이 모자랍니다.");
    expect(failureSummary("debt", "금리가 3.5% 넘는 대출이 많습니다\n둘째 줄")).toBe("기존 대출이 많음 · 금리가 3.5% 넘는 대출이 많습니다");
  });

  it("문장 부호가 없으면 첫 줄 전체", () => {
    expect(failureSummary("years", "업력이 1년이 안 됨")).toBe("업력 · 업력이 1년이 안 됨");
  });

  it("말이 비면 분류 이름만", () => {
    expect(failureSummary("unknown", "   ")).toBe("이유를 안 알려 줌");
    expect(failureSummary("gaveup", "")).toBe("포기 (신청한 뒤 그만둠)");
  });

  it("500자를 넘으면 줄이고 글자를 반으로 자르지 않는다", () => {
    const long = failureSummary("other", "가".repeat(900));
    expect(FAILURE_SUMMARY_LIMIT).toBe(500);
    expect(long).toHaveLength(FAILURE_SUMMARY_LIMIT);
    expect(long.endsWith("…")).toBe(true);
    const emoji = failureSummary("other", `${"가".repeat(492)}${"\u{1F600}".repeat(20)}`);
    expect(emoji.length).toBeLessThanOrEqual(FAILURE_SUMMARY_LIMIT);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji)).toBe(false);
  });
});
