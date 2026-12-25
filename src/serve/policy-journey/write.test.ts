// 단계 줄 · 기록 · 감사 기록을 한 번에 쓰는 한 벌(NO.1092).
import { describe, expect, it, vi } from "vitest";
import { NEW_FIELDS, snapshotOf } from "./fields";
import { writeGoneEvents, writeStageMoves, type JourneyActor, type JourneyRow, type JourneyWriteDb, type NewJourney, type StageSave } from "./write";

const AT = new Date("2026-03-02T01:00:00.000Z");
const KEY = "b:1234567890";
const actor: JourneyActor = { via: "guide", name: "김담당", erpUserId: "u1" };
class Stale extends Error {}

const row = (over: Partial<JourneyRow> = {}): JourneyRow => ({ ...NEW_FIELDS, id: "j1", customerKey: KEY, bucketKey: "B1", version: 3, ...over });
const fresh: NewJourney = { customerKey: KEY, ownerName: "", bucketKey: "B2", title: "수출바우처", agency: "중소벤처기업부", applyEnd: "2026-03-10", firstSeenAt: AT };
const GUIDE = { action: "guide", from: "found", to: "guided" } as const;
const DECIDE = { action: "decide", from: "guided", to: "decided", decision: "go" } as const;

function fake(over: { updated?: number; created?: { id: string }[] } = {}) {
  const calls: string[] = [];
  const spy = <T>(name: string, answer: T) =>
    vi.fn<(args: { data: unknown }) => Promise<T>>(async () => {
      calls.push(name);
      return answer;
    });
  const tx = {
    consultingPolicyJourney: { updateMany: spy("update", { count: over.updated ?? 1 }), createManyAndReturn: spy("create", over.created ?? [{ id: "new1" }]) },
    consultingPolicyJourneyEvent: { createMany: spy("event", undefined) },
    auditLog: { createMany: spy("audit", undefined) },
  };
  const write = (saves: StageSave[], by = actor) =>
    writeStageMoves(tx as unknown as JourneyWriteDb, saves, { actor: by, at: AT, stale: () => new Stale() });
  const rows = (table: "consultingPolicyJourneyEvent" | "auditLog") => (tx[table].createMany.mock.calls[0]?.[0].data ?? []) as Record<string, unknown>[];
  return { tx, write, calls, events: () => rows("consultingPolicyJourneyEvent"), audits: () => rows("auditLog") };
}

describe("writeStageMoves", () => {
  it("있던 줄은 읽은 판 번호로만 고치고, 이동마다 기록 한 줄을 남긴다", async () => {
    const before = row();
    const { tx, write, events, audits } = fake();
    const saved = await write([{ journey: before, moves: [GUIDE, { ...DECIDE, note: "전화로 신청하기로 함", memo: "다음 주 서류" }], change: { guidedAt: AT, decision: "go", decidedAt: AT } }]);

    expect(tx.consultingPolicyJourney.updateMany).toHaveBeenCalledWith({
      where: { id: "j1", version: 3 },
      data: { guidedAt: AT, decision: "go", decidedAt: AT, stage: "decided", version: 4 },
    });
    const common = { journeyId: "j1", customerKey: KEY, bucketKey: "B1", attempt: 1, at: AT, before: { ...snapshotOf(before), saved: { version: 4, sides: [] } }, via: "guide", byUserId: "u1", byName: "김담당", byAgent: "", refKind: null, refId: null };
    expect(events()).toEqual([
      { ...common, id: expect.any(String), seq: 0, action: "guide", fromStage: "found", toStage: "guided", decision: null, result: null, note: "", memo: "" },
      { ...common, id: expect.any(String), seq: 1, action: "decide", fromStage: "guided", toStage: "decided", decision: "go", result: null, note: "전화로 신청하기로 함", memo: "다음 주 서류" },
    ]);
    // 감사 기록에 기록 줄 번호를 함께 적어, 옛 기록 채우기가 같은 일을 다시 옮기지 않게 한다.
    const ids = events().map((event) => event.id);
    expect(new Set(ids).size).toBe(2);
    expect(audits()).toEqual([
      { userId: "u1", action: "consulting-policy-guide", entity: "ConsultingPolicyJourney", entityId: "j1", metadata: { customerKey: KEY, bucketKey: "B1", from: { stage: "found" }, to: { stage: "guided" }, event: ids[0] } },
      { userId: "u1", action: "consulting-policy-decide", entity: "ConsultingPolicyJourney", entityId: "j1", metadata: { customerKey: KEY, bucketKey: "B1", from: { stage: "guided" }, to: { stage: "decided" }, event: ids[1] } },
    ]);
    expect(saved).toEqual([{ id: "j1", version: 4, eventIds: ids }]);
  });

  it("없던 줄은 만들고, 되돌리면 「찾음」이 되게 적는다", async () => {
    const { tx, write, events } = fake();
    expect(await write([{ journey: fresh, moves: [GUIDE], change: { guidedAt: AT } }])).toEqual([{ id: "new1", version: 1, eventIds: [events()[0].id] }]);
    expect(tx.consultingPolicyJourney.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ ...fresh, guidedAt: AT, stage: "guided" }],
      skipDuplicates: true,
      select: { id: true },
    });
    expect(events()[0]).toMatchObject({ journeyId: "new1", bucketKey: "B2", before: snapshotOf(NEW_FIELDS) });
  });

  it("여러 건을 한 번에 저장해도 기록은 한 번에 쓴다", async () => {
    const { write, calls, events } = fake();
    await write([
      { journey: row(), moves: [GUIDE], change: {} },
      { journey: row({ id: "j2", stage: "guided" }), moves: [DECIDE], change: {} },
    ]);
    expect(calls).toEqual(["update", "update", "event", "audit"]);
    expect(events().map(({ journeyId, seq }) => [journeyId, seq])).toEqual([["j1", 0], ["j2", 0]]);
  });

  it("그사이 바뀐 줄이면 부른 쪽의 오류를 던지고 기록을 남기지 않는다", async () => {
    const save = (journey: JourneyRow | NewJourney): StageSave[] => [{ journey, moves: [GUIDE], change: {} }];
    const [changed, taken] = [fake({ updated: 0 }), fake({ created: [] })];
    await expect(changed.write(save(row()))).rejects.toBeInstanceOf(Stale);
    await expect(taken.write(save(fresh))).rejects.toBeInstanceOf(Stale);
    expect([changed.calls, taken.calls]).toEqual([["update"], ["create"]]);
  });

  it("옮긴 것이 없으면 아무것도 쓰지 않는다", async () => {
    const { write, calls } = fake();
    expect(await write([])).toEqual([]);
    expect(await write([{ journey: row(), moves: [], change: { decisionReason: "x" } }])).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("ERP 계정이 없는 사람은 이름만, 자동으로 옮긴 것은 「자동」으로 감사 기록에 남긴다", async () => {
    const save: StageSave[] = [{ journey: row(), moves: [GUIDE], change: {} }];
    const outside = fake();
    await outside.write(save, { via: "consultant-app", name: "이상담", erpUserId: null });
    expect(outside.events()[0]).toMatchObject({ byUserId: null, byName: "이상담", via: "consultant-app" });
    expect(outside.audits()[0]).toMatchObject({ userId: null, metadata: { by: "이상담" } });

    const auto = fake();
    await auto.write(save, { via: "auto-call", name: "", erpUserId: null });
    expect(auto.events()[0]).toMatchObject({ byUserId: null, byName: "", via: "auto-call" });
    expect(auto.audits()[0]).toMatchObject({ userId: null, metadata: { by: "자동" } });
  });

  it("에이전트가 대신 실행하면 에이전트 이름과 권한을 준 직원을 함께 남긴다", async () => {
    const { write, events, audits } = fake();
    await write([{ journey: row(), moves: [GUIDE], change: {} }], { via: "track", name: "김담당", erpUserId: "u1", agent: "vera" });
    expect(events()[0]).toMatchObject({ byUserId: "u1", byName: "김담당", byAgent: "vera" });
    expect(audits()[0]).toMatchObject({ userId: "u1", metadata: { agent: "vera" } });
  });

  it("근거가 생긴 때와 근거 번호를 이동마다 따로 적을 수 있다", async () => {
    const calledAt = new Date("2026-03-01T05:00:00.000Z");
    const { write, events } = fake();
    await write([{ journey: row(), moves: [{ ...GUIDE, at: calledAt, ref: { kind: "reading", id: "r1" } }], change: {} }]);
    expect(events()[0]).toMatchObject({ at: calledAt, refKind: "reading", refId: "r1" });
  });

  it("다시 도전한 기록은 새 도전 번호로 남는다", async () => {
    const { write, events } = fake();
    const retry = { action: "retry", from: "closed", to: "decided", decision: "go" } as const;
    await write([{ journey: row({ stage: "closed", attempt: 1 }), moves: [retry], change: { attempt: 2 } }]);
    expect(events()[0]).toMatchObject({ action: "retry", attempt: 2, before: expect.objectContaining({ attempt: 1 }) });
  });

  it("새벽 맞춤이 고객 열쇠도 함께 옮기면 기록은 새 열쇠로 남는다", async () => {
    const { tx, write, events, audits } = fake();
    await write([{ journey: row({ customerKey: "p:01012345678" }), moves: [GUIDE], change: { customerKey: KEY, title: "바뀐 이름", goneAt: null } }]);
    expect(tx.consultingPolicyJourney.updateMany).toHaveBeenCalledWith({
      where: { id: "j1", version: 3 },
      data: { customerKey: KEY, title: "바뀐 이름", goneAt: null, stage: "guided", version: 4 },
    });
    expect(events()[0]).toMatchObject({ customerKey: KEY });
    expect(audits()[0]).toMatchObject({ metadata: { customerKey: KEY } });
  });

  it("한 저장에 까닭이 다른 이동이 섞이면 이동마다 저장한 곳을 따로 적는다", async () => {
    const { write, events } = fake();
    const reopen = { action: "reopen", from: "decided", to: "found" } as const;
    await write([{ journey: row({ stage: "decided" }), moves: [reopen, { ...GUIDE, via: "auto-call" }], change: {} }], { via: "auto-mark", name: "", erpUserId: null });
    expect(events().map(({ action, via }) => [action, via])).toEqual([["reopen", "auto-mark"], ["guide", "auto-call"]]);
  });

  it("화면에 보일 한 줄은 200자까지만 남긴다", async () => {
    const { write, events } = fake();
    await write([{ journey: row(), moves: [{ ...GUIDE, note: "가".repeat(300) }], change: {} }]);
    expect(events()[0].note).toBe("가".repeat(200));
  });
});

describe("writeGoneEvents", () => {
  it("맞는 정책 목록에서 빠지거나 다시 들어온 것을 단계 줄은 건드리지 않고 한 줄씩 남긴다", async () => {
    const { tx, calls, events, audits } = fake();
    const guided = row({ stage: "guided" });
    await writeGoneEvents(tx as unknown as JourneyWriteDb, [{ journey: guided, gone: true }, { journey: row({ id: "j2", stage: "applied", attempt: 2 }), gone: false }], AT);
    // 단계 줄을 쓰지 않으므로 판 번호가 오르지 않는다 — 사람이 열어 둔 화면의 저장이 막히지 않는다.
    expect(calls).toEqual(["event", "audit"]);
    expect(events()).toMatchObject([
      { journeyId: "j1", action: "gone", fromStage: "guided", toStage: "guided", attempt: 1, at: AT, seq: 0, via: "auto-match", byUserId: null, byName: "", before: snapshotOf(guided), note: "맞는 정책 목록에서 빠짐" },
      { journeyId: "j2", action: "gone", fromStage: "applied", toStage: "applied", attempt: 2, note: "맞는 정책 목록에 다시 들어옴" },
    ]);
    expect(audits()).toMatchObject([
      { action: "consulting-policy-gone", entityId: "j1", metadata: { by: "자동", event: events()[0].id } },
      { action: "consulting-policy-gone", entityId: "j2" },
    ]);
  });

  it("바뀐 줄이 없으면 아무것도 쓰지 않는다", async () => {
    const { tx, calls } = fake();
    await writeGoneEvents(tx as unknown as JourneyWriteDb, [], AT);
    expect(calls).toEqual([]);
  });
});
