// 「오늘 안내할 고객사」(NO.1061) 통화 결과 → 정책 단계·해당 없음.
import { describe, expect, it, vi } from "vitest";
import type { GuideAnswer } from "./daily-plan";
import type { GuideStage } from "./guide-day";
import { NEW_FIELDS, snapshotOf } from "../policy-journey/fields";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import { guideMovesFor, guideStageSource, writeGuideCommit, type GuideStageReadDb, type StoredJourney } from "./guide-stage";
import type { GuideCommit, GuideStageRow } from "./guide-types";

const NOW = new Date("2026-03-02T01:00:00.000Z");
const DAY_BEFORE = new Date("2026-03-01T01:00:00.000Z");
const KEY = "b:1234567890";
const actor = { id: "u1", name: "김담당", email: "a@example.test", role: "SALES_REP" };

type Answered = GuideCommit["answers"][number];
const stageRow = (over: Partial<GuideStageRow> = {}): GuideStageRow => ({
  id: "j1", customerKey: KEY, ownerName: "", bucketKey: "B1", title: "수출바우처", version: 3,
  ...NEW_FIELDS, applyEnd: null, firstSeenAt: NOW, goneAt: null, ...over,
});
const answered = (over: Partial<Answered> = {}): Answered => ({
  bucketKey: "B1", answer: "go", reason: null, version: over.stage?.version ?? 0, stage: null, ...over,
});
const BEFORE = { nextContact: "2026-03-02", lastContact: "2026-02-20", guidedOn: null, openSince: "2026-02-27", missed: 1 };
const commitOf = (...answers: Answered[]): GuideCommit => ({
  customerKey: KEY, companyName: "㈜한빛 테크", staleKeys: [], version: 0, answers, actor, now: NOW,
  state: { nextContact: null, lastContact: "2026-03-02", guidedOn: "2026-03-02", openSince: null, missed: 0 },
  before: BEFORE, aliases: [],
});

const stored = (over: Partial<StoredJourney> = {}): StoredJourney => ({ ...NEW_FIELDS, id: "j1", customerKey: KEY, bucketKey: "B1", version: 3, goneAt: null, ...over });
const BUCKET = { bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", applyEnd: new Date("2026-03-10T14:59:59.000Z") };

/** `stored` 는 저장하는 순간의 단계 줄. 넣지 않으면 읽은 줄 그대로다. */
type Mark = { customerKey: string; bucketKey: string; reason: string; byUserId: string | null; byName: string; createdAt: Date };

function fakeTx(over: { stored?: StoredJourney[]; created?: { id: string }[]; updated?: number; buckets?: (typeof BUCKET)[]; state?: number; marks?: Mark[] } = {}) {
  const tx = {
    policyDeadlineBucket: { findMany: vi.fn(async () => over.buckets ?? [BUCKET]) },
    consultingPolicyJourney: {
      findMany: vi.fn<(args: unknown) => Promise<StoredJourney[]>>(async () => over.stored ?? [stored()]),
      createManyAndReturn: vi.fn<(args: unknown) => Promise<{ id: string }[]>>(async () => over.created ?? [{ id: "new1" }]),
      updateMany: vi.fn<(args: unknown) => Promise<{ count: number }>>(async () => ({ count: over.updated ?? 1 })),
    },
    consultingPolicyJourneyEvent: { createMany: vi.fn<(args: { data: Record<string, unknown>[] }) => Promise<void>>(async () => undefined) },
    policyDeadlineDismiss: {
      findMany: vi.fn<(args: unknown) => Promise<Mark[]>>(async () => over.marks ?? []),
      deleteMany: vi.fn<(args: unknown) => Promise<void>>(async () => undefined),
      create: vi.fn<(args: { data: Mark }) => Promise<void>>(async () => undefined),
    },
    policyGuideCompany: {
      create: vi.fn(async () => undefined),
      createMany: vi.fn(async () => undefined),
      updateMany: vi.fn(async () => ({ count: over.state ?? 1 })),
      deleteMany: vi.fn(async () => undefined),
    },
    auditLog: { createMany: vi.fn<(args: { data: Record<string, unknown>[] }) => Promise<void>>(async () => undefined) },
  };
  const write = (commit: GuideCommit, erpUserId: string | null = "u1") =>
    writeGuideCommit(tx as unknown as Parameters<typeof writeGuideCommit>[0], commit, erpUserId);
  const events = () => tx.consultingPolicyJourneyEvent.createMany.mock.calls.flatMap(([args]) => args.data);
  const steps = () => events().map(({ journeyId, customerKey, action, fromStage, toStage }) => [journeyId, customerKey, action, fromStage, toStage].join(" "));
  const changed = () => (tx.consultingPolicyJourney.updateMany.mock.calls[0] as [{ where: unknown; data: Record<string, unknown> }])[0];
  return { tx, write, events, steps, changed };
}

describe("guideMovesFor", () => {
  const decided = (decision: string): GuideStage => ({ stage: "decided", decision });
  const cases: [string, GuideStage | null, GuideAnswer, string][] = [
    ["줄이 없음", null, "go", "guide decide:go"],
    ["찾음", { stage: "found", decision: null }, "hold", "guide decide:hold"],
    ["안내함", { stage: "guided", decision: null }, "no", "decide:exclude"],
    ["생각해 봄 → 그대로", decided("hold"), "hold", ""],
    ["안내 기록이 없는 생각해 봄 → 신청", decided("hold"), "go", "reopen guide decide:go"],
    ["신청하기로 함 → 그대로", decided("go"), "go", ""],
    ["신청하기로 함 → 생각해 봄은 옮기지 않음", decided("go"), "hold", ""],
    ["신청하기로 함 → 안 함", decided("go"), "no", "decide:exclude"],
  ];
  it.each(cases)("%s", (_name, stage, answer, expected) => {
    const moves = guideMovesFor(stage && stored(stage), answer);
    expect(moves?.map(({ action, decision }) => (decision ? `${action}:${decision}` : action)).join(" ")).toBe(expected);
  });

  it("안내한 「생각해 봄」은 다시 안내한 것으로 적지 않는다", () => {
    const actions = (answer: GuideAnswer) => guideMovesFor(stored({ ...decided("hold"), guidedAt: NOW }), answer)?.map((m) => m.action);
    expect(actions("go")).toEqual(["reopen", "decide"]);
    expect(actions("no")).toEqual(["reopen", "decide"]);
  });

  it("미룬 「생각해 봄」을 다시 물어 같은 답을 들으면 오늘 답으로 새로 적는다", () => {
    const delayed = stored({ ...decided("hold"), guidedAt: NOW, followUpAt: NOW });
    expect(guideMovesFor(delayed, "hold")).toEqual([{ action: "decide", from: "decided", to: "decided", decision: "hold" }]);
  });

  it("미룬 「신청하기로 함」은 같은 답을 오늘 답으로 새로 적고, 「생각해 봄」은 옮기지 않는다", () => {
    const delayed = stored({ ...decided("go"), followUpAt: NOW });
    expect(guideMovesFor(delayed, "go")).toEqual([{ action: "decide", from: "decided", to: "decided", decision: "go" }]);
    expect(guideMovesFor(delayed, "hold")).toEqual([]);
  });

  it.each([["go", "go"], ["hold", "hold"], ["no", "exclude"]] as const)("담당자가 다시 도전하기로 한 정책은 고객 답 %s 를 새로 적는다", (answer, decision) => {
    const retried = stored({ ...decided("go"), decidedAt: NOW, retriedAt: new Date(NOW) });
    expect(guideMovesFor(retried, answer)).toEqual([{ action: "decide", from: "decided", to: "decided", decision }]);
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

describe("writeGuideCommit", () => {
  const conflict = { status: 409, code: "CONFLICT", message: GUIDE_CONFLICT_MESSAGE };

  it("단계 줄이 없던 정책은 안내와 결정을 마친 줄을 새로 만든다", async () => {
    const { tx, write, steps } = fakeTx();
    await write(commitOf(answered()));
    expect(steps()).toEqual([`new1 ${KEY} guide found guided`, `new1 ${KEY} decide guided decided`]);
    expect(tx.consultingPolicyJourney.createManyAndReturn).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        customerKey: KEY, ownerName: "", bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", applyEnd: "2026-03-10", firstSeenAt: NOW,
        stage: "decided", decision: "go", decisionReason: "전화로 신청하기로 함", decidedAt: NOW, decidedBy: "김담당", decidedAuto: false,
        guidedAt: NOW, guidedKind: "manual", guidedRef: "전화", guidedBy: "김담당", followUpAt: null,
      })],
      skipDuplicates: true,
      select: { id: true },
    });
    expect(tx.consultingPolicyJourney.findMany).not.toHaveBeenCalled();
    expect(tx.consultingPolicyJourney.updateMany).not.toHaveBeenCalled();
    expect(tx.policyDeadlineDismiss.create).not.toHaveBeenCalled();
  });

  it("기록 글·안내 근거·고객 답에 저장되는 글", async () => {
    const { tx, write, events } = fakeTx();
    await write(commitOf(answered()));
    const [args] = tx.consultingPolicyJourney.createManyAndReturn.mock.calls[0] as [{ data: Record<string, unknown>[] }];
    expect([events().map((event) => event.note), args.data[0]!.guidedQuote]).toEqual([
      ["전화로 알려 줌", "전화로 신청하기로 함"],
      "「오늘 연락할 고객사」에서 전화로 알려 줌",
    ]);
  });

  it("전화번호로 묶인 업체의 새 줄에는 정리한 상호를 적는다", async () => {
    const { tx, write } = fakeTx();
    await write({ ...commitOf(answered()), customerKey: "p:01011112222" });
    const [args] = tx.consultingPolicyJourney.createManyAndReturn.mock.calls[0] as [{ data: Record<string, unknown>[] }];
    expect(args.data[0]).toMatchObject({ customerKey: "p:01011112222", ownerName: "한빛테크" });
  });

  it("있던 줄은 읽은 줄 번호와 판 번호로 고치고, 기록에는 저장된 열쇠와 앞 값을 적는다", async () => {
    const old = { customerKey: "p:01011112222", stage: "guided", guidedAt: new Date("2026-02-20T01:00:00.000Z") };
    const { tx, write, steps, events, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "hold", stage: stageRow({ ...old, ownerName: "한빛테크" }) })));
    expect(steps()).toEqual(["j1 p:01011112222 decide guided decided"]);
    expect(events()[0]).toMatchObject({ via: "guide", byUserId: "u1", byName: "김담당", before: snapshotOf(stored(old)) });
    expect(changed().where).toEqual({ id: "j1", version: 3 });
    expect(changed().data).toMatchObject({ stage: "decided", decision: "hold", version: 4 });
    // 이미 안내한 기록(날짜·방법)은 덮어쓰지 않는다.
    expect(changed().data).not.toHaveProperty("guidedAt");
    expect(changed().data).not.toHaveProperty("dueAt");
    expect(tx.policyDeadlineBucket.findMany).not.toHaveBeenCalled();
  });

  it("생각해 본다던 정책을 다시 물어도 안내한 기한은 지우지 않는다", async () => {
    const old = { stage: "decided", decision: "hold", guidedAt: NOW, decidedAt: NOW, dutySince: NOW, dueAt: NOW };
    const { write, steps, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "go", stage: stageRow({ stage: "decided", decision: "hold" }) })));
    expect(steps()).toEqual([`j1 ${KEY} reopen decided guided`, `j1 ${KEY} decide guided decided`]);
    expect(changed().data).toMatchObject({ stage: "decided", decision: "go" });
    expect(changed().data).not.toHaveProperty("dueAt");
  });

  it("안내 기록이 없던 「생각해 봄」은 오늘 안내한 것으로 채운다. 기한 안에 받은 답이면 의무에서 빠진 채로 둔다", async () => {
    const old = { stage: "decided", decision: "hold", decidedAt: NOW, dutySince: NOW, dueAt: NOW };
    const { write, steps, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "go", stage: stageRow({ stage: "decided", decision: "hold" }) })));
    expect(steps()).toEqual([`j1 ${KEY} reopen decided found`, `j1 ${KEY} guide found guided`, `j1 ${KEY} decide guided decided`]);
    expect(changed().data).toMatchObject({ stage: "decided", decision: "go", guidedAt: NOW, guidedBy: "김담당", dutySince: null, dueAt: null });
  });

  it("안내 기록이 없던 「생각해 봄」의 답이 기한 뒤였으면 못 지킨 기한을 남긴다", async () => {
    const old = { stage: "decided", decision: "hold", decidedAt: NOW, dutySince: DAY_BEFORE, dueAt: DAY_BEFORE };
    const { write, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "go", stage: stageRow({ stage: "decided", decision: "hold" }) })));
    expect(changed().data).toMatchObject({ decision: "go", guidedAt: NOW });
    for (const field of ["dutySince", "dueAt", "urgentSince"]) expect(changed().data).not.toHaveProperty(field);
  });

  it("미룬 정책의 답을 받으면 정해 둔 「다시 볼 때」를 비운다", async () => {
    const old = { stage: "decided", decision: "hold", guidedAt: NOW, decidedAt: NOW, followUpAt: new Date("2026-03-16T00:00:00.000Z") };
    const { write, steps, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "hold", stage: stageRow({ stage: "decided", decision: "hold" }) })));
    expect(steps()).toEqual([`j1 ${KEY} decide decided decided`]);
    expect(changed().data).toMatchObject({ decision: "hold", followUpAt: null });
  });

  it("미룬 「신청하기로 함」에 같은 답을 저장하면 정해 둔 「다시 볼 때」를 비운다", async () => {
    const old = { stage: "decided", decision: "go", guidedAt: NOW, decidedAt: NOW, followUpAt: new Date("2026-03-16T00:00:00.000Z") };
    const { write, steps, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "go", stage: stageRow({ stage: "decided", decision: "go" }) })));
    expect(steps()).toEqual([`j1 ${KEY} decide decided decided`]);
    expect(changed().data).toMatchObject({ decision: "go", followUpAt: null });
  });

  it("기록에는 저장하기 전 고객사 연락 상태와 이번에 잡은 날, 저장한 뒤의 판 번호를 남긴다", async () => {
    const { write, events } = fakeTx();
    const commit = commitOf(answered({ stage: stageRow() }));
    await write({ ...commit, state: { ...commit.state, nextContact: "2026-03-09" } });
    const saved = events().map((event) => (event.before as { saved: unknown }).saved);
    const expected = { version: 4, company: BEFORE, agreed: "2026-03-09", sides: [] };
    expect(saved).toEqual([expected, expected]);
  });

  const declined = () => commitOf(answered({ answer: "no", reason: "자격이 안 됨", stage: stageRow() }));
  const sidesOf = (events: Record<string, unknown>[]) => events.map((event) => (event.before as { saved: { sides: unknown } }).saved.sides);

  it("신청 안 함은 제외로 정하고 같은 까닭으로 해당 없음에 내린다", async () => {
    const { tx, write, changed, events } = fakeTx();
    await write(declined());
    expect(changed().data).toMatchObject({ stage: "decided", decision: "exclude", decisionReason: "자격이 안 됨: 전화로 확인" });
    expect(tx.policyDeadlineDismiss.create.mock.calls).toEqual([
      [{ data: { customerKey: KEY, bucketKey: "B1", reason: "자격이 안 됨", byUserId: "u1", byName: "김담당", createdAt: NOW } }],
    ]);
    const side = [{ on: "dismiss", before: null }];
    expect(sidesOf(events())).toEqual([side, side]);
  });

  it("옛 열쇠에 있던 「해당 없음」은 본 열쇠로 다시 쓰고 앞 값을 기록에 남긴다", async () => {
    const alias = "n:한빛테크";
    const mark = { customerKey: alias, bucketKey: "B1", reason: "기타", byUserId: null, byName: "이담당", createdAt: DAY_BEFORE };
    const { tx, write, events } = fakeTx({ marks: [mark] });
    await write({ ...declined(), aliases: [alias] });
    expect(tx.policyDeadlineDismiss.deleteMany).toHaveBeenCalledWith({ where: { customerKey: { in: [KEY, alias] }, bucketKey: "B1" } });
    expect(sidesOf(events())[0]).toEqual([
      { on: "dismiss", before: { reason: "기타", byUserId: null, byName: "이담당", createdAt: DAY_BEFORE.toISOString() } },
    ]);
  });

  it.each<[string, Parameters<typeof fakeTx>[0], string]>([
    ["전화번호 열쇠 고객", {}, "p:01011112222"],
    ["맞는 정책 목록에서 빠진 정책", { stored: [stored({ goneAt: DAY_BEFORE })] }, KEY],
  ])("%s에게는 「해당 없음」 표시를 남기지 않고 단계만 옮긴다", async (_name, over, customerKey) => {
    const { tx, write, changed, events } = fakeTx(over);
    await write({ ...declined(), customerKey });
    expect(changed().data).toMatchObject({ decision: "exclude" });
    expect(tx.policyDeadlineDismiss.create).not.toHaveBeenCalled();
    expect(sidesOf(events())).toEqual([[], []]);
  });

  it("신청하기로 했다가 그만두면 앞 답은 기록에 남고 「신청 안 함」이 된다", async () => {
    const old = { stage: "decided", decision: "go", decisionReason: "전화로 신청하기로 함", guidedAt: NOW, decidedAt: NOW };
    const { tx, write, steps, events, changed } = fakeTx({ stored: [stored(old)] });
    await write(commitOf(answered({ answer: "no", reason: "고객이 원하지 않음", stage: stageRow({ stage: "decided", decision: "go" }) })));
    expect(steps()).toEqual([`j1 ${KEY} decide decided decided`]);
    expect(events()[0]).toMatchObject({ decision: "exclude", before: { decision: "go", decisionReason: "전화로 신청하기로 함" } });
    expect(changed().data).toMatchObject({ stage: "decided", decision: "exclude", decisionReason: "고객이 원하지 않음: 전화로 확인" });
    expect(changed().data).not.toHaveProperty("result");
    expect(tx.policyDeadlineDismiss.create).toHaveBeenCalledTimes(1);
  });

  it("이미 같은 뜻이면 단계도 기록도 쓰지 않는다", async () => {
    const same = { stage: "decided", decision: "go" };
    const { tx, write } = fakeTx({ stored: [stored(same)] });
    await write(commitOf(answered({ stage: stageRow(same) })));
    expect(tx.consultingPolicyJourney.updateMany).not.toHaveBeenCalled();
    expect(tx.policyDeadlineDismiss.create).not.toHaveBeenCalled();
    expect(tx.auditLog.createMany).not.toHaveBeenCalled();
  });

  it("연락 상태를 먼저 쓰고 단계를 옮긴 뒤 옮긴 만큼 기록과 이력을 남긴다", async () => {
    const { tx, write, events } = fakeTx();
    await write({ ...commitOf(answered({ stage: stageRow() })), version: 2 });
    const at = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
    expect(at(tx.policyGuideCompany.updateMany)).toBeLessThan(at(tx.consultingPolicyJourney.updateMany));
    expect(at(tx.consultingPolicyJourney.updateMany)).toBeLessThan(at(tx.auditLog.createMany));
    const [args] = tx.auditLog.createMany.mock.calls[0];
    expect(args.data.map(({ userId, action }) => [userId, action])).toEqual([["u1", "consulting-policy-guide"], ["u1", "consulting-policy-decide"]]);
    expect(args.data[1]).toMatchObject({ metadata: { event: events()[1].id } });
  });

  it("연락 상태는 주인 이름까지 맞는 줄에만 쓴다 — 전화번호 열쇠면 상호, 아니면 빈칸", async () => {
    const { tx, write } = fakeTx();
    await write({ ...commitOf(), version: 2, customerKey: "p:01011112222" });
    await write({ ...commitOf(), version: 2, customerKey: "b:1234567890" });
    const wheres = (tx.policyGuideCompany.updateMany.mock.calls as unknown as [{ where: unknown }][]).map(([args]) => args.where);
    expect(wheres).toEqual([
      { customerKey: "p:01011112222", ownerName: "한빛테크", version: 2 },
      { customerKey: "b:1234567890", ownerName: "", version: 2 },
    ]);
    // 전화를 안 받아 답이 없으면 단계도 기록도 그대로다.
    expect(tx.consultingPolicyJourneyEvent.createMany).not.toHaveBeenCalled();
    expect(tx.auditLog.createMany).not.toHaveBeenCalled();
  });

  it("ERP 계정이 아니면 컨설턴트 앱에서 저장한 것으로 이름을 남긴다", async () => {
    const { tx, write, events } = fakeTx();
    await write(commitOf(answered({ stage: stageRow() })), null);
    expect(events()[0]).toMatchObject({ via: "consultant-app", byUserId: null, byName: "김담당" });
    const [args] = tx.auditLog.createMany.mock.calls[0];
    expect(args.data[0]).toMatchObject({ userId: null, metadata: { by: "김담당" } });
  });

  describe("그사이 바뀌었으면 409 이고 기록을 남기지 않는다", () => {
    const seen = commitOf(answered({ stage: stageRow() }));
    it.each<[string, Parameters<typeof fakeTx>[0], GuideCommit]>([
      ["연락 상태를 다른 사람이 저장함", { state: 0 }, { ...seen, version: 2 }],
      ["단계 줄의 판 번호가 오름", { stored: [stored({ version: 4 })] }, seen],
      ["단계 줄이 없어짐", { stored: [] }, seen],
      ["쓰는 순간 판 번호가 오름", { updated: 0 }, seen],
      ["없던 줄이 먼저 생김", { created: [] }, commitOf(answered())],
      ["정책 묶음이 사라짐", { buckets: [] }, commitOf(answered())],
      ["이미 신청한 정책", { stored: [stored({ stage: "applied", appliedAt: NOW })] }, seen],
    ])("%s", async (_name, over, commit) => {
      const { tx, write } = fakeTx(over);
      await expect(write(commit)).rejects.toMatchObject(conflict);
      expect(tx.consultingPolicyJourneyEvent.createMany).not.toHaveBeenCalled();
      expect(tx.auditLog.createMany).not.toHaveBeenCalled();
    });
  });
});
