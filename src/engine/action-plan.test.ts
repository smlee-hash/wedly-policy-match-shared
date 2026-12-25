import { describe, expect, it } from "vitest";
import { ACTION_PLAN_RULES, actionPlanView, checkedActionPlan, keepDoneTodos, storedActionPlan, todoDocKey, todoIdOf, type ActionEvidence, type StoredActionPlan } from "./action-plan";

const evidence: ActionEvidence = {
  texts: {
    interview: "대표가 내년 3월에 직원 두 명을 더 뽑을 계획이라고 말했다.",
    coach: "작년 매출이 줄어든 까닭을 숫자로 설명할 자료를 먼저 만들 것.",
    company: "기업부설연구소 없음. 특허 1건 출원 중.",
    policy: "신청일 기준 상시근로자 5인 이상 기업. 국세·지방세 체납이 없어야 한다.",
  },
  docLabels: ["국세 납세증명서", "사업자등록증"],
};
const row = (over: Record<string, unknown> = {}) => ({
  text: "작년 매출이 줄어든 까닭 정리하기",
  why: "강사가 먼저 만들라고 한 자료입니다",
  source: "coach",
  quote: "작년 매출이 줄어든 까닭을 숫자로 설명할 자료",
  ...over,
});
const texts = (raw: unknown) => {
  const plan = checkedActionPlan(raw, evidence);
  return { client: plan.client.map((t) => t.text), consultant: plan.consultant.map((t) => t.text) };
};

describe("AI 가 쓴 할 일 검증", () => {
  it("근거가 그 출처 자료에 있으면 남긴다(띄어쓰기·문장부호가 달라도)", () => {
    expect(texts({ client: [row({ quote: "작년 매출이 줄어든, 까닭을 숫자로 설명할  자료" })], consultant: [] }).client).toHaveLength(1);
  });

  it("자료에 없는 근거·다른 출처의 근거·너무 짧은 근거는 버린다", () => {
    expect(texts({ client: [row({ quote: "내년에 공장을 새로 짓는다고 말했다" })] }).client).toEqual([]);
    expect(texts({ client: [row({ source: "interview" })] }).client).toEqual([]);
    expect(texts({ client: [row({ quote: "작년 매출" })] }).client).toEqual([]);
    expect(texts({ client: [row({ source: "memory" })] }).client).toEqual([]);
  });

  it("확인된 요령을 그대로 옮긴 할 일은 남기고, 요령을 주지 않았으면 버린다", () => {
    const tip = row({ text: "대표자 면담을 접수 전에 잡기", source: "knowhow", quote: "접수 전에 대표자 면담부터 잡는다" });
    const withTip: ActionEvidence = { ...evidence, texts: { ...evidence.texts, knowhow: "- 접수 전에 대표자 면담부터 잡는다" } };
    expect(checkedActionPlan({ consultant: [tip] }, withTip).consultant.map((t) => [t.text, t.source])).toEqual([["대표자 면담을 접수 전에 잡기", "knowhow"]]);
    expect(checkedActionPlan({ consultant: [{ ...tip, quote: "면담은 접수한 뒤에 잡아도 된다" }] }, withTip).consultant).toEqual([]);
    expect(texts({ consultant: [tip] }).consultant).toEqual([]);
  });

  it("개인정보가 든 줄은 버린다", () => {
    for (const text of ["010-1234-5678로 연락하기", "[가림] 확인하기", "a@b.co 로 보내기", "1234567890 조회하기"]) {
      expect(texts({ consultant: [row({ text })] }).consultant).toEqual([]);
    }
    expect(texts({ consultant: [row({ why: "담당자 010 1234 5678" })] }).consultant).toEqual([]);
  });

  it("서류 이름만 말하는 고객 할 일은 버리고, 컨설턴트 할 일은 둔다", () => {
    expect(texts({ client: [row({ text: "국세 납세증명서 발급받기" }), row({ text: "사업자등록증" })] }).client).toEqual([]);
    expect(texts({ client: [row({ text: "국세 체납액 먼저 내기" })] }).client).toEqual(["국세 체납액 먼저 내기"]);
    expect(texts({ consultant: [row({ text: "국세 납세증명서 확인하기" })] }).consultant).toHaveLength(1);
  });

  it("같은 일은 한 번만, 한쪽에 정한 수까지만 남긴다", () => {
    expect(texts({ client: [row(), row()], consultant: [row({ text: "작년 매출이 줄어든 까닭 정리하기." })] })).toEqual({ client: ["작년 매출이 줄어든 까닭 정리하기"], consultant: [] });
    const many = Array.from({ length: 9 }, (_, i) => row({ text: `할 일 ${i} 정리하기` }));
    expect(texts({ client: many }).client).toHaveLength(ACTION_PLAN_RULES.perSide);
  });

  it("너무 긴 할 일은 버리고, 너무 긴 까닭은 비운다", () => {
    expect(texts({ client: [row({ text: "가".repeat(ACTION_PLAN_RULES.textMax + 1) })] }).client).toEqual([]);
    expect(checkedActionPlan({ client: [row({ why: "가".repeat(ACTION_PLAN_RULES.whyMax + 1) })] }, evidence).client[0].why).toBe("");
  });

  it("모양이 다른 답은 빈 계획이다", () => {
    for (const raw of [null, "글", 3, [], { client: "글", consultant: [null, 1, "글"] }]) {
      expect(checkedActionPlan(raw, evidence)).toEqual({ client: [], consultant: [] });
    }
  });
});

describe("저장과 화면", () => {
  const plan = checkedActionPlan({ client: [row()], consultant: [row({ text: "숫자 근거 자료 찾기" })] }, evidence);
  const stored = (over: Partial<StoredActionPlan> = {}): StoredActionPlan => ({
    customerKey: "b:1", bucketKey: "k", status: "ready", plan, writtenAt: new Date("2026-12-23T00:00:00Z"), ...over,
  });

  it("같은 할 일은 다시 써도 번호가 같고, 쪽이 다르면 다르다", () => {
    expect(todoIdOf("client", "매출 정리하기")).toBe(todoIdOf("client", "매출  정리하기."));
    expect(todoIdOf("client", "매출 정리하기")).not.toBe(todoIdOf("consultant", "매출 정리하기"));
  });

  it("다시 썼을 때 끝낸 일만 옮겨 남긴다", () => {
    const next = checkedActionPlan({ client: [row({ text: "직원 채용 계획 적기" })], consultant: [] }, evidence);
    const kept = keepDoneTodos(next, plan, new Set([plan.client[0].id]));
    expect(kept.client.map((t) => t.text)).toEqual(["직원 채용 계획 적기", "작년 매출이 줄어든 까닭 정리하기"]);
    expect(kept.consultant).toEqual([]);
    expect(keepDoneTodos(plan, plan, new Set([plan.client[0].id])).client).toHaveLength(1);
  });

  it("저장된 JSON 은 모양을 확인하고 읽는다", () => {
    expect(storedActionPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(storedActionPlan({ client: [{ id: 1 }], consultant: [] })).toEqual({ client: [], consultant: [] });
    for (const bad of [null, "글", { client: [] }]) expect(storedActionPlan(bad)).toBeNull();
  });

  it("상태마다 화면에 보낼 모양", () => {
    const none = () => false;
    expect(actionPlanView("hidden", none).state).toBe("hidden");
    expect(actionPlanView(null, none).state).toBe("none");
    expect(actionPlanView(stored({ status: "wanted", plan: null, writtenAt: null }), none).state).toBe("making");
    expect(actionPlanView(stored({ status: "failed", plan: null, writtenAt: null }), none).state).toBe("failed");
    const view = actionPlanView(stored({ status: "queued" }), (key) => key === todoDocKey(plan.client[0].id));
    expect(view.state).toBe("ready");
    expect(view.client[0].done).toBe(true);
    expect(view.consultant[0].done).toBe(false);
    expect(JSON.stringify(view)).not.toContain("quote");
  });
});
