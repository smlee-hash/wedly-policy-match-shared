// 「오늘 안내할 고객사」(NO.1061) 통화 결과 → 정책 단계·해당 없음.
import { describe, expect, it, vi } from "vitest";
import type { GuideAnswer } from "./daily-plan";
import type { GuideStage } from "./guide-day";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import { guideStageActions, guideStageSource, writeGuideCommit, writeGuideStages, type GuideStageReadDb, type GuideStageWriteDb } from "./guide-stage";
import type { GuideCommit, GuideStageRow } from "./guide-types";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const KEY = "b:1234567890";
const actor = { id: "u1", name: "김담당", email: "a@example.test", role: "SALES_REP" };

type Answered = GuideCommit["answers"][number];
const stageRow = (over: Partial<GuideStageRow> = {}): GuideStageRow => ({
  id: "j1", customerKey: KEY, ownerName: "", bucketKey: "B1", title: "수출바우처", version: 3, stage: "found", decision: null, ...over,
});
const answered = (over: Partial<Answered> = {}): Answered => ({
  bucketKey: "B1", answer: "go", reason: null, version: over.stage?.version ?? 0, stage: null, ...over,
});
const commitOf = (...answers: Answered[]): GuideCommit => ({
  customerKey: KEY, companyName: "㈜한빛 테크", staleKeys: [], version: 0, answers, actor, now: NOW,
  state: { nextContact: null, lastContact: "2026-03-02", guidedOn: "2026-03-02", openSince: null, missed: 0 },
});

function fakeTx(over: { created?: { id: string }[]; updated?: number; buckets?: { bucketKey: string; title: string; agency: string; applyEnd: Date | null }[] } = {}) {
  const buckets = over.buckets ?? [{ bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", applyEnd: new Date("2026-03-10T14:59:59.000Z") }];
  const tx = {
    policyDeadlineBucket: { findMany: vi.fn(async () => buckets) },
    consultingPolicyJourney: {
      createManyAndReturn: vi.fn<(args: unknown) => Promise<{ id: string }[]>>(async () => over.created ?? [{ id: "new1" }]),
      updateMany: vi.fn<(args: unknown) => Promise<{ count: number }>>(async () => ({ count: over.updated ?? 1 })),
    },
    policyDeadlineDismiss: { upsert: vi.fn<(args: unknown) => Promise<void>>(async () => undefined) },
  };
  return { tx, write: (commit: GuideCommit) => writeGuideStages(tx as unknown as GuideStageWriteDb, commit) };
}

describe("guideStageActions", () => {
  const decided = (decision: string): GuideStage => ({ stage: "decided", decision });
  const cases: [string, GuideStage | null, GuideAnswer, string[]][] = [
    ["줄이 없음", null, "go", ["guide", "decide"]],
    ["찾음", { stage: "found", decision: null }, "hold", ["guide", "decide"]],
    ["안내함", { stage: "guided", decision: null }, "no", ["decide"]],
    ["생각해 봄 → 그대로", decided("hold"), "hold", []],
    ["생각해 봄 → 신청", decided("hold"), "go", ["reopen", "decide"]],
    ["생각해 봄 → 안 함", decided("hold"), "no", ["reopen", "decide"]],
    ["신청하기로 함 → 그대로", decided("go"), "go", []],
    ["신청하기로 함 → 생각해 봄은 옮기지 않음", decided("go"), "hold", []],
    ["신청하기로 함 → 안 함", decided("go"), "no", ["close"]],
  ];
  it.each(cases)("%s", (_name, stage, answer, expected) => {
    expect(guideStageActions(stage, answer)).toEqual(expected);
  });
});

describe("guideStageSource", () => {
  it("열쇠가 없으면 DB 를 부르지 않는다", async () => {
    const findMany = vi.fn(async () => [stageRow()]);
    const stages = guideStageSource({ consultingPolicyJourney: { findMany } } as unknown as GuideStageReadDb);
    expect(await stages([])).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    expect(await stages([KEY, "p:010"])).toEqual([stageRow()]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { customerKey: { in: [KEY, "p:010"] } } }));
  });
});

describe("writeGuideStages", () => {
  it("단계 줄이 없던 정책은 안내와 결정을 마친 줄을 새로 만든다", async () => {
    const { tx, write } = fakeTx();
    expect(await write(commitOf(answered()))).toEqual([
      { id: "new1", customerKey: KEY, bucketKey: "B1", action: "guide", from: "found", to: "guided" },
      { id: "new1", customerKey: KEY, bucketKey: "B1", action: "decide", from: "guided", to: "decided" },
    ]);
    expect(tx.consultingPolicyJourney.createManyAndReturn).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        customerKey: KEY, ownerName: "", bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", applyEnd: "2026-03-10", firstSeenAt: NOW,
        stage: "decided", decision: "go", decidedBy: "김담당", decidedAuto: false, guidedAt: NOW, guidedKind: "manual", guidedRef: "전화",
      })],
      skipDuplicates: true,
      select: { id: true },
    });
    expect(tx.consultingPolicyJourney.updateMany).not.toHaveBeenCalled();
    expect(tx.policyDeadlineDismiss.upsert).not.toHaveBeenCalled();
  });

  it("전화번호로 묶인 업체의 새 줄에는 정리한 상호를 적는다", async () => {
    const { tx, write } = fakeTx();
    await write({ ...commitOf(answered()), customerKey: "p:01011112222" });
    const [args] = tx.consultingPolicyJourney.createManyAndReturn.mock.calls[0] as [{ data: Record<string, unknown>[] }];
    expect(args.data[0]).toMatchObject({ customerKey: "p:01011112222", ownerName: "한빛테크" });
  });

  it("읽는 사이 줄이 생겼거나 묶음이 사라졌으면 409", async () => {
    const error = { status: 409, code: "CONFLICT", message: GUIDE_CONFLICT_MESSAGE };
    await expect(fakeTx({ created: [] }).write(commitOf(answered()))).rejects.toMatchObject(error);
    await expect(fakeTx({ buckets: [] }).write(commitOf(answered()))).rejects.toMatchObject(error);
  });

  it("있던 줄은 읽은 줄 번호와 판 번호로 고친다", async () => {
    const stage = stageRow({ customerKey: "p:01011112222", ownerName: "한빛테크", stage: "guided" });
    const { tx, write } = fakeTx();
    expect(await write(commitOf(answered({ answer: "hold", stage })))).toEqual([
      { id: "j1", customerKey: "p:01011112222", bucketKey: "B1", action: "decide", from: "guided", to: "decided" },
    ]);
    const [args] = tx.consultingPolicyJourney.updateMany.mock.calls[0] as [{ where: unknown; data: Record<string, unknown> }];
    expect(args.where).toEqual({ id: "j1", version: 3 });
    expect(args.data).toMatchObject({ stage: "decided", decision: "hold", version: { increment: 1 } });
    // 이미 안내한 기록(날짜·방법)은 덮어쓰지 않는다.
    expect(args.data).not.toHaveProperty("guidedAt");
    expect(args.data).not.toHaveProperty("dutySince");
    expect(tx.policyDeadlineBucket.findMany).not.toHaveBeenCalled();
  });

  it("그사이 단계가 바뀌었으면 409", async () => {
    await expect(fakeTx({ updated: 0 }).write(commitOf(answered({ stage: stageRow() })))).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("생각해 본다던 정책을 다시 물어도 안내 기한은 그대로 둔다 — 「정책 안내 실행률」이 읽는다", async () => {
    const { tx, write } = fakeTx();
    await write(commitOf(answered({ answer: "go", stage: stageRow({ stage: "decided", decision: "hold" }) })));
    const [args] = tx.consultingPolicyJourney.updateMany.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(args.data).toMatchObject({ stage: "decided", decision: "go" });
    for (const field of ["dutySince", "dueAt", "urgentSince"]) expect(args.data).not.toHaveProperty(field);
  });

  it("신청 안 함은 제외로 정하고 같은 까닭으로 해당 없음에 내린다", async () => {
    const stage = stageRow({ customerKey: "p:01011112222" });
    const { tx, write } = fakeTx();
    await write(commitOf(answered({ answer: "no", reason: "자격이 안 됨", stage })));
    expect(tx.consultingPolicyJourney.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ decision: "exclude", decisionReason: "자격이 안 됨: 전화로 확인" }) }),
    );
    const by = { reason: "자격이 안 됨", byUserId: "u1", byName: "김담당", createdAt: NOW };
    expect(tx.policyDeadlineDismiss.upsert).toHaveBeenCalledWith({
      where: { customerKey_bucketKey: { customerKey: KEY, bucketKey: "B1" } },
      create: { customerKey: KEY, bucketKey: "B1", ...by },
      update: by,
    });
  });

  it("신청하기로 했다가 그만두면 결정은 남기고 끝낸다", async () => {
    const { tx, write } = fakeTx();
    const moves = await write(commitOf(answered({ answer: "no", reason: "고객이 원하지 않음", stage: stageRow({ stage: "decided", decision: "go" }) })));
    expect(moves).toEqual([{ id: "j1", customerKey: KEY, bucketKey: "B1", action: "close", from: "decided", to: "closed" }]);
    const [args] = tx.consultingPolicyJourney.updateMany.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(args.data).toMatchObject({ stage: "closed", result: "dropped", closedAt: NOW });
    expect(args.data).not.toHaveProperty("decision");
    expect(tx.policyDeadlineDismiss.upsert).toHaveBeenCalledTimes(1);
  });

  it("이미 같은 뜻이면 아무것도 쓰지 않는다", async () => {
    const { tx, write } = fakeTx();
    expect(await write(commitOf(answered({ stage: stageRow({ stage: "decided", decision: "go" }) })))).toEqual([]);
    expect(tx.consultingPolicyJourney.updateMany).not.toHaveBeenCalled();
    expect(tx.policyDeadlineDismiss.upsert).not.toHaveBeenCalled();
  });
});

describe("writeGuideCommit", () => {
  function fakeCommitTx(over: { state?: number; updated?: number } = {}) {
    const { tx } = fakeTx({ updated: over.updated });
    const full = {
      ...tx,
      policyGuideCompany: {
        create: vi.fn(async () => undefined),
        createMany: vi.fn(async () => undefined),
        updateMany: vi.fn(async () => ({ count: over.state ?? 1 })),
        deleteMany: vi.fn(async () => undefined),
      },
      auditLog: { createMany: vi.fn<(args: unknown) => Promise<void>>(async () => undefined) },
    };
    const write = (commit: GuideCommit, erpUserId: string | null = "u1") =>
      writeGuideCommit(full as unknown as Parameters<typeof writeGuideCommit>[0], commit, erpUserId);
    return { tx: full, write };
  }
  const saved = (over: Partial<GuideCommit> = {}): GuideCommit => ({ ...commitOf(answered({ stage: stageRow() })), version: 2, ...over });
  const move = (action: string, from: string, to: string) => ({
    action: `consulting-policy-${action}`, entity: "ConsultingPolicyJourney", entityId: "j1",
    metadata: { customerKey: KEY, bucketKey: "B1", from: { stage: from }, to: { stage: to } },
  });

  it("연락 상태를 먼저 쓰고 단계를 옮긴 뒤 옮긴 만큼 이력을 남긴다", async () => {
    const { tx, write } = fakeCommitTx();
    await write(saved());
    const at = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
    expect(at(tx.policyGuideCompany.updateMany)).toBeLessThan(at(tx.consultingPolicyJourney.updateMany));
    expect(at(tx.consultingPolicyJourney.updateMany)).toBeLessThan(at(tx.auditLog.createMany));
    expect(tx.auditLog.createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", ...move("guide", "found", "guided") },
        { userId: "u1", ...move("decide", "guided", "decided") },
      ],
    });
  });

  it("연락 상태는 주인 이름까지 맞는 줄에만 쓴다 — 전화번호 열쇠면 상호, 아니면 빈칸", async () => {
    const { tx, write } = fakeCommitTx();
    await write(saved({ customerKey: "p:01011112222", answers: [] }));
    await write(saved({ customerKey: "b:1234567890", answers: [] }));
    const wheres = (tx.policyGuideCompany.updateMany.mock.calls as unknown as [{ where: unknown }][]).map(([args]) => args.where);
    expect(wheres).toEqual([
      { customerKey: "p:01011112222", ownerName: "한빛테크", version: 2 },
      { customerKey: "b:1234567890", ownerName: "", version: 2 },
    ]);
  });

  it("ERP 계정이 아니면 이력에 사람 이름을 남긴다", async () => {
    const { tx, write } = fakeCommitTx();
    await write(saved({ answers: [answered({ stage: stageRow({ stage: "guided" }) })] }), null);
    const expected = move("decide", "guided", "decided");
    expect(tx.auditLog.createMany).toHaveBeenCalledWith({
      data: [{ userId: null, ...expected, metadata: { ...expected.metadata, by: "김담당" } }],
    });
  });

  it("옮긴 단계가 없으면(전화를 안 받음) 이력을 남기지 않는다", async () => {
    const { tx, write } = fakeCommitTx();
    await write(saved({ answers: [] }));
    expect(tx.policyGuideCompany.updateMany).toHaveBeenCalled();
    expect(tx.auditLog.createMany).not.toHaveBeenCalled();
  });

  it("그사이 다른 사람이 저장했으면 단계도 이력도 건드리지 않고 409", async () => {
    const { tx, write } = fakeCommitTx({ state: 0 });
    await expect(write(saved())).rejects.toMatchObject({ status: 409, message: GUIDE_CONFLICT_MESSAGE });
    expect(tx.consultingPolicyJourney.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.createMany).not.toHaveBeenCalled();
  });
});
