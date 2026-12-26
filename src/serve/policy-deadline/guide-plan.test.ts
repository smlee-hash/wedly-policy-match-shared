// 실행 계획 요청(NO.1061) — 담당 확인, 없거나 실패한 계획만 청하기, 볼 권한, 본문 검사.
import { describe, expect, it, vi } from "vitest";
import type { StoredActionPlan } from "../../engine/action-plan";
import { GUIDE_PLAN_BAD_BODY_MESSAGE, GUIDE_PLAN_HIDDEN_MESSAGE, isGuidePlanBody, readGuidePlanBody, requestGuidePlan } from "./guide-plan";
import { EMPTY_GUIDE_STATE } from "./guide-day";
import type { GuidePlanDeps, WantedActionPlan } from "./guide-types";
import { NOT_ASSIGNED_MESSAGE, type ProgressActor } from "./progress";
import type { DeadlineBucket, ReadMatch } from "./types";

const NOW = new Date("2026-03-02T01:00:00Z");
const ACTOR: ProgressActor = { id: "u1", name: "김컨설", email: "kim@example.com", role: "SALES_REP" };
const OTHER: ProgressActor = { ...ACTOR, id: "u9" };
const PHONE = "p:01011112222";
const COMPANY = { customerKey: PHONE, aliases: [PHONE], companyName: "가나상사", readConsultantIds: ["u1"] };
const BUCKET: DeadlineBucket = {
  bucketKey: "soon",
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: "공고",
  agency: "중진공",
  category: "정책자금",
  url: "https://example.com",
  applyEnd: null,
  amountText: "",
};
const MATCH: ReadMatch = {
  customerKey: PHONE,
  bucketKey: "soon",
  repAnnouncementId: "a1",
  verdict: "fit",
  fitLabels: [],
  toCheck: [],
  gaps: [],
  tier: "high",
  amountMaxWon: null,
};
const stored = (over: Partial<StoredActionPlan> = {}): StoredActionPlan => ({
  customerKey: PHONE,
  bucketKey: "soon",
  status: "ready",
  plan: { client: [], consultant: [] },
  writtenAt: NOW,
  ...over,
});

function fake(first: StoredActionPlan | "hidden" | null, over: { actionPlan?: false } = {}) {
  let plan = first;
  const wantPlan = vi.fn<(row: WantedActionPlan) => Promise<void>>(async () => {
    plan = stored({ status: "wanted", plan: null, writtenAt: null });
  });
  const deps: GuidePlanDeps = {
    src: {
      read: {
        companies: async () => [],
        buckets: async (keys) => (!keys || keys.includes("soon") ? [BUCKET] : []),
        matchCounts: async () => [],
        matches: async () => [MATCH],
        matchKeys: async () => [MATCH],
        progress: async () => [],
        dismissals: async () => [],
        lastRun: async () => null,
        ...(over.actionPlan === false ? {} : { actionPlan: async () => plan }),
      },
      companies: async () => [{ customerKey: PHONE, aliases: [], companyName: "가나상사", owner: "김담당", ownerHasAccount: true, region: "", industry: "" }],
      states: async () => [{ customerKey: PHONE, state: EMPTY_GUIDE_STATE, version: 0, staleKeys: [] }],
      stages: async () => [],
      days: async () => [],
      lastRounds: async () => [],
    },
    readCompany: async (key) => (key === PHONE ? COMPANY : null),
    isAssigned: (actor, company) => company !== null && company.readConsultantIds.includes(actor.id),
    wantPlan,
  };
  const ask = (actor = ACTOR, bucketKey = "soon") => requestGuidePlan({ customerKey: PHONE, bucketKey }, actor, NOW, deps);
  return { ask, wantPlan };
}

describe("requestGuidePlan — 실행 계획 청하기", () => {
  it.each([
    ["아직 없는", null],
    ["만들지 못한", stored({ status: "failed", plan: null, writtenAt: null })],
  ])("%s 계획만 만들 차례로 올린다 — 전화 열쇠 업체는 상호를 함께 적는다", async (_name, first) => {
    const f = fake(first);
    expect(await f.ask()).toEqual({ bucketKey: "soon", plan: { state: "making", client: [], consultant: [], writtenAt: null } });
    expect(f.wantPlan).toHaveBeenCalledExactlyOnceWith({
      customerKey: PHONE,
      ownerName: "가나상사",
      bucketKey: "soon",
      requestedBy: "김컨설",
      requestedAt: NOW,
    });
  });

  it.each([
    ["ready", stored()],
    ["making", stored({ status: "queued", plan: null, writtenAt: null })],
    ["ready", stored({ status: "wanted" })],
  ])("이미 있거나 만드는 중이면 다시 청하지 않는다 — %s", async (state, first) => {
    const f = fake(first);
    expect((await f.ask()).plan.state).toBe(state);
    expect(f.wantPlan).not.toHaveBeenCalled();
  });

  it("담당이 아니면 403, 맞지 않는 공고는 404", async () => {
    const f = fake(null);
    await expect(f.ask(OTHER)).rejects.toMatchObject({ status: 403, message: NOT_ASSIGNED_MESSAGE });
    await expect(f.ask(ACTOR, "nope")).rejects.toMatchObject({ status: 404 });
    expect(f.wantPlan).not.toHaveBeenCalled();
  });

  it("상담 자료를 볼 수 없거나 계획 자리가 없는 앱이면 403", async () => {
    for (const f of [fake("hidden"), fake(null, { actionPlan: false })]) {
      await expect(f.ask()).rejects.toMatchObject({ status: 403, message: GUIDE_PLAN_HIDDEN_MESSAGE });
      expect(f.wantPlan).not.toHaveBeenCalled();
    }
  });
});

describe("readGuidePlanBody", () => {
  const body = { customerKey: "b:1234567891", bucketKey: "soon", makePlan: true };

  it("makePlan 이 든 본문만 실행 계획 요청이다", () => {
    expect(isGuidePlanBody(body)).toBe(true);
    expect([null, "x", { customerKey: "b:1234567891", docKeys: ["a"] }].map(isGuidePlanBody)).toEqual([false, false, false]);
    expect(readGuidePlanBody({ ...body, bucketKey: " soon " })).toEqual({ customerKey: "b:1234567891", bucketKey: "soon" });
  });

  it.each([
    ["본문 없음", null],
    ["거짓", { ...body, makePlan: false }],
    ["업체 열쇠", { ...body, customerKey: "x" }],
    ["빈 공고 열쇠", { ...body, bucketKey: " " }],
    ["긴 공고 열쇠", { ...body, bucketKey: "a".repeat(301) }],
  ])("틀린 본문은 400 — %s", (_name, wrong) => {
    expect(() => readGuidePlanBody(wrong)).toThrow(expect.objectContaining({ status: 400, message: GUIDE_PLAN_BAD_BODY_MESSAGE }));
  });
});
