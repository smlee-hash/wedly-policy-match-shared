// 접힌 줄 글 — 조각 C1 · C3 의 말 그대로.
import { describe, expect, it } from "vitest";
import { KNOWHOW_ROW_NAME, policySummary, workSummary } from "./summary";
import { caseView, policyData, stages, tip, warning, workData } from "./test-data";
import type { KnowhowForPolicy, KnowhowForWork } from "../../serve/policy-case/answer";
import type { ReadState } from "./use-knowhow";

const ready = <T,>(data: T): ReadState<T> => ({ status: "ready", data });
const work = (over: Partial<KnowhowForWork>) => ready(workData(over));
const policy = (over: Partial<KnowhowForPolicy>) => ready(policyData({ blockers: null, ...over }));
const blocked = (count: number) =>
  stages({ applied: Array.from({ length: count }, (_, i) => warning(`막힘${i}`, 3, "")) });

describe("now-05 접힌 줄 이름", () => {
  it("now-05 「비슷한 사례와 자주 막히는 곳」", () => {
    expect(KNOWHOW_ROW_NAME).toBe("비슷한 사례와 자주 막히는 곳");
  });
});

describe("c1-01 작업판 접힌 줄", () => {
  const three = [caseView("a"), caseView("b"), caseView("c")];
  it("c1-01 사례 수와 지금 단계의 막히는 곳 수", () => {
    expect(workSummary(work({ cases: three, warningsByStage: blocked(2) }), 4)).toBe("비슷한 사례 3건 · 자주 막히는 곳 2가지");
  });
  it("c1-01 사례 수는 다른 사례와 남은 것까지 센다", () => {
    expect(workSummary(work({ cases: [caseView("a")], others: [caseView("b")], more: 4 }), 4)).toBe("비슷한 사례 6건");
  });
  it("c1-01 지금 단계에 막히는 곳이 없으면 뒷말이 빠진다", () => {
    expect(workSummary(work({ cases: three, warningsByStage: blocked(2) }), 2)).toBe("비슷한 사례 3건");
    expect(workSummary(work({ cases: three, warningsByStage: blocked(2) }), 6)).toBe("비슷한 사례 3건");
  });
  it("c1-01 사례가 없거나 다른 정책 것뿐이어도 지금 단계의 막히는 곳은 말한다", () => {
    expect(workSummary(work({ level: "empty", warningsByStage: blocked(2) }), 4)).toBe("자주 막히는 곳 2가지");
    expect(workSummary(work({ level: "seed", warningsByStage: blocked(1) }), 4)).toBe("자주 막히는 곳 1가지");
    expect(workSummary(work({ level: "near", others: [caseView("n")], warningsByStage: blocked(2) }), 4)).toBe("다른 정책 사례 1건 · 자주 막히는 곳 2가지");
    expect(workSummary(work({ level: "empty", warningsByStage: blocked(2) }), 2)).toBe("비슷한 사례 · 아직 없음");
  });
  it("c1-01 사례 없음 · 다른 정책만 · 읽는 중 · 오류 · 권한 없음", () => {
    expect(workSummary(work({ level: "empty" }), 4)).toBe("비슷한 사례 · 아직 없음");
    expect(workSummary(work({ level: "seed" }), 4)).toBe("비슷한 사례 · 아직 없음");
    expect(workSummary(work({ level: "near", others: [caseView("n")] }), 4)).toBe("다른 정책 사례 1건");
    expect(workSummary(work({ level: "near", others: [caseView("n")], more: 2 }), 4)).toBe("다른 정책 사례 3건");
    expect(workSummary({ status: "loading" }, 4)).toBe("비슷한 사례 · 불러오는 중");
    expect(workSummary({ status: "error" }, 4)).toBe("비슷한 사례 · 불러오지 못함");
    expect(workSummary({ status: "denied" }, 4)).toBe("비슷한 사례 · 볼 권한 없음");
  });
});

describe("pol-14 정책 노하우 접힌 줄", () => {
  const blocker = { kind: "docs" as const, label: "서류", stages: [], solutions: [] };
  const two = [blocker, { ...blocker, kind: "agency" as const }];
  const tips = [tip("t1"), tip("t2")];
  it("pol-14 3건 이상이면 있는 것만 잇고 사례 말은 뺀다", () => {
    expect(policySummary(policy({ total: 6, blockers: two, tips }))).toBe("자주 막히는 곳 2가지 · 요령 2개");
    expect(policySummary(policy({ total: 6, tips }))).toBe("요령 2개");
  });
  it("pol-14 셋 다 없으면 사례 말", () => {
    expect(policySummary(policy({ total: 6 }))).toBe("비슷한 사례 6건");
  });
  it("pol-14 0건 · 1~2건 · 다른 정책만", () => {
    expect(policySummary(policy({ total: 0, tips }))).toBe("요령 2개 · 사례 아직 없음");
    expect(policySummary(policy({ total: 0 }))).toBe("사례 아직 없음");
    expect(policySummary(policy({ total: 1 }))).toBe("비슷한 사례 1건");
    expect(policySummary(policy({ total: 2, blockers: two }))).toBe("자주 막히는 곳 2가지 · 비슷한 사례 2건");
    expect(policySummary(policy({ total: 0, others: [caseView("n")] }))).toBe("다른 정책 사례 1건");
    expect(policySummary(policy({ total: 0, others: [caseView("n")], othersMore: 2 }))).toBe("다른 정책 사례 3건");
  });
  it("pol-14 읽는 중 · 오류 · 권한 없음은 작업판과 같은 글", () => {
    expect(policySummary({ status: "loading" })).toBe("비슷한 사례 · 불러오는 중");
    expect(policySummary({ status: "error" })).toBe("비슷한 사례 · 불러오지 못함");
    expect(policySummary({ status: "denied" })).toBe("비슷한 사례 · 볼 권한 없음");
  });
});
