import { describe, expect, expectTypeOf, it } from "vitest";
import { writeFailure, type FailureStoredRow } from "../../customer-outcome/failure";
import { createOutcome, updateOutcome, type OutcomeStoredRow } from "../../customer-outcome/store";
import { EMPTY_GUIDE_STATE } from "../../policy-deadline/guide-day";
import type { StoredDocMark } from "../../policy-deadline/types";
import type { ActionOf, ActionStep, JourneyCaseRow, JourneyContext, ReviewRow, SideEffect } from "../action-types";
import { NEW_FIELDS, snapshotOf, type StageFill } from "../fields";
import { saveReceipt, type FundingRow } from "../funding";
import { loadCase } from "../load-case";
import { productDb } from "../product.fixture";
import type { JourneyRequest } from "../rules";
import { writeStageMoves, type JourneyActor, type JourneyEvent } from "../write";
import { backStep, type BackDb } from "./back";
import { setDismissal } from "./dismissal";
import { changeFor, planned } from "./plan";

const NOW = new Date("2026-12-24T03:00:00.000Z");
const EARLIER = new Date("2026-12-01T03:00:00.000Z");
const KEY = "b:1234567890";
const CUSTOMER = { customerKey: KEY, aliases: [], companyName: "한빛테크" };
const ACTOR: JourneyActor = { via: "track", name: "김담당", erpUserId: "u-kim" };
const OUTCOME_ACTOR = { id: "u-kim", name: "김담당", app: "erp" as const };
const CHANGED = "그 뒤에 바뀐 내용이 있어 되돌릴 수 없습니다.";
const CONSULTANT: JourneyActor = { via: "consultant-app", name: "이컨설", erpUserId: null };

const context = (over: Partial<JourneyContext> = {}): JourneyContext => ({
  customer: CUSTOMER,
  actor: ACTOR,
  accountId: "u-kim",
  app: "erp",
  now: NOW,
  isDayOff: () => false,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
  ...over,
});
const noOutcomeRight = () => context({ may: { ...context().may, saveOutcome: false } });
/** 인증 종류를 다루지 못하는 계정. */
const noCertRight = () => context({ may: { ...context().may, useKind: (kind) => kind !== "cert" } });

const copy = <Value>(value: Value): Value => structuredClone(value);

function matches(row: object, where: object): boolean {
  return Object.entries(where).every(([key, want]) => {
    const value: unknown = Reflect.get(row, key);
    if (typeof want !== "object" || want === null) return value === want;
    return "in" in want ? (want.in as unknown[]).includes(value) : value !== Reflect.get(want, "not");
  });
}

function table<Row extends object>(blank: (count: number) => Row) {
  const rows: Row[] = [];
  const find = (where: object) => rows.filter((row) => matches(row, where));
  const insert = (data: object): Row => {
    const row = Object.assign(blank(rows.length + 1), data);
    rows.push(row);
    return row;
  };
  return {
    rows,
    insert,
    async findMany({ where }: { where: object }) {
      return copy(find(where));
    },
    async findUnique({ where }: { where: object }) {
      return copy(find(where)[0] ?? null);
    },
    async findUniqueOrThrow({ where }: { where: object }) {
      return copy(find(where)[0]);
    },
    async create({ data }: { data: object }) {
      return copy(insert(data));
    },
    async createMany({ data }: { data: object[] }) {
      data.forEach(insert);
    },
    async createManyAndReturn({ data }: { data: object[] }) {
      return data.map((one) => ({ id: String(Reflect.get(insert(one), "id")) }));
    },
    async updateMany({ where, data }: { where: object; data: object }) {
      const hit = find(where);
      for (const row of hit) {
        // Prisma 의 `{ increment: 1 }`
        const counted = typeof Reflect.get(data, "version") === "object" ? { version: Number(Reflect.get(row, "version")) + 1 } : {};
        Object.assign(row, data, counted);
      }
      return { count: hit.length };
    },
    async deleteMany({ where }: { where: object }) {
      const hit = find(where);
      for (const row of hit) rows.splice(rows.indexOf(row), 1);
      return { count: hit.length };
    },
  };
}

const journeyRow = (over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "B1",
  version: 3,
  title: "수출바우처",
  agency: "중소벤처기업부",
  applyEnd: "2026-12-31",
  firstSeenAt: EARLIER,
  goneAt: null,
  suggestDismissed: "",
  ...over,
});

const ANSWERED = { stage: "decided", guidedAt: EARLIER, guidedKind: "manual", guidedBy: "김담당", decision: "go", decidedAt: EARLIER, decidedBy: "김담당" };
const APPLIED = { ...ANSWERED, stage: "applied", appliedAt: EARLIER, appliedRef: "up-00000001", appliedBy: "김담당" };
const LOST = { ...APPLIED, stage: "closed", result: "rejected", closedAt: EARLIER, closedNote: "안 됨" };

function outcomeBlank(count: number): OutcomeStoredRow {
  return {
    id: `o${count}`,
    customerKey: KEY,
    companyName: "한빛테크",
    kind: "fund",
    policyName: "수출바우처",
    stage: "applied",
    appliedAt: null,
    selectedAt: null,
    guaranteedAt: null,
    receivedAt: null,
    failedAt: null,
    amount: null,
    files: [],
    memo: "",
    needsReview: false,
    source: "manual",
    createdAt: EARLIER,
    updatedAt: EARLIER,
    createdByName: "",
    createdApp: "erp",
    updatedByName: "",
    updatedApp: "erp",
    version: 1,
    deletedAt: null,
    history: [],
    bucketKey: null,
    bucketAttempt: null,
  };
}

function world(start: JourneyCaseRow | null) {
  const docs = table<StoredDocMark>(() => ({ customerKey: KEY, ownerName: "", bucketKey: "B1", docKey: "", state: "none", updatedBy: "", updatedAt: EARLIER }));
  const db = {
    ...productDb(),
    consultingPolicyJourney: table<JourneyCaseRow>(() => journeyRow({ id: "j-new", version: 1 })),
    consultingPolicyJourneyEvent: table<JourneyEvent>(() => ({}) as JourneyEvent),
    auditLog: { async createMany() {} },
    policyDeadlineBucket: {
      async findUnique() {
        return { bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", category: "무상지원금", applyEnd: null };
      },
    },
    customerOutcome: table<OutcomeStoredRow>(outcomeBlank),
    upload: { async count() { return 0; } },
    consultingFunding: table<FundingRow & { closedAt: Date | null; closedReason: string | null }>((count) => ({
      id: `f${count}`,
      customerKey: KEY,
      name: "",
      outcomeId: null,
      receiptNo: "",
      version: 1,
      history: [],
      closedAt: null,
      closedReason: null,
    })),
    customerOutcomeFailure: table<FailureStoredRow>((count) => ({
      id: `x${count}`,
      outcomeId: "",
      category: "other",
      said: "",
      channel: null,
      files: [],
      notifiedAt: "",
      recordedByName: "",
      whySentAt: null,
      replyText: "",
      replyFiles: [],
      replyAt: null,
      againSentAt: null,
      version: 1,
      history: [],
    })),
    consultingPolicyReview: table<ReviewRow>((count) => ({
      id: `r${count}`,
      customerKey: KEY,
      ownerName: "",
      bucketKey: "B1",
      attempt: 1,
      outcomeId: null,
      blockerKinds: [],
      blockerNote: "",
      solvedNote: "",
      tip: "",
      authorId: "",
      authorName: "",
      version: 1,
      updatedAt: EARLIER,
    })),
    policyDeadlineDismiss: table<{ customerKey: string; bucketKey: string; reason: string; byUserId: string | null; byName: string; createdAt: Date }>(
      () => ({ customerKey: KEY, bucketKey: "B1", reason: "자격이 안 됨", byUserId: null, byName: "", createdAt: EARLIER }),
    ),
    policyGuideDoc: {
      ...docs,
      async createMany({ data }: { data: StoredDocMark[] }) {
        for (const one of data) if (!docs.rows.some((row) => row.docKey === one.docKey)) docs.insert(one);
      },
    },
    consultingCard: table<{ id: string; answer: string; archivedAt: Date | null }>((count) => ({ id: `q${count}`, answer: "", archivedAt: null })),
  };
  if (start) db.consultingPolicyJourney.insert(start);

  const found = () => loadCase(db, CUSTOMER, "B1", NOW);
  const row = () => copy(db.consultingPolicyJourney.rows[0]);
  /** 통로처럼 단계 줄과 기록을 함께 남기고 마지막 기록 번호를 돌려준다. */
  const commit = async (step: Pick<ActionStep, "moves" | "change" | "sides">, actor = ACTOR, screen = true) => {
    const { journey } = await found();
    const along = screen ? { company: EMPTY_GUIDE_STATE, sides: step.sides } : undefined;
    const [saved] = await writeStageMoves(db, [{ journey, moves: step.moves, change: step.change, along }], { actor, at: NOW, stale: () => new Error("stale") });
    return saved.eventIds.at(-1)!;
  };
  const run = async (action: ActionOf<"retry" | "rewind" | "undo">, ctx = context()) => backStep(db, await found(), action, ctx);
  /** 다른 일꾼의 동작이 저장한 것처럼 규칙이 정한 이동과 칸을 남긴다. */
  const forward = async (request: JourneyRequest, sides: SideEffect[] = [], fill: Omit<StageFill, "at" | "by"> = {}, actor = ACTOR) => {
    const at = await found();
    const moves = planned(at, request);
    return commit({ moves, change: changeFor(at, moves, context({ actor }), fill), sides }, actor);
  };
  const undo = async (eventId: string, ctx = context()) => {
    const step = await run({ action: "undo", eventId }, ctx);
    await commit(step, ctx.actor);
    return step;
  };
  /** 판 번호만 빼고 견줄 줄. */
  const bare = () => ({ ...row(), version: 0 });

  /** 이 통로의 신청이 만든 성과 줄과 신청 줄. */
  const applyByScreen = async () => {
    const made = await createOutcome(db, {
      customerKey: KEY,
      companyName: "한빛테크",
      body: { kind: "fund", stage: "applied", policyName: "수출바우처", appliedAt: "2026-12-24" },
      actor: OUTCOME_ACTOR,
      link: { bucketKey: "B1", bucketAttempt: 1 },
    });
    const receipt = await saveReceipt(db, { outcomeId: made.id, receiptNo: "R-100", title: "수출바우처", agency: "중소벤처기업부" }, context());
    const sides: SideEffect[] = [{ on: "outcome", id: made.id, version: made.version, did: "create" }, ...receipt.sides];
    return forward({ action: "apply" }, sides, { applied: { at: NOW, ref: `funding:${receipt.fundingId}` } });
  };

  return { db, found, row, bare, commit, run, forward, undo, applyByScreen };
}

describe("다시 도전", () => {
  const retry = { action: "retry", reason: "서류를 보강해 다시 넣기" } as const;

  it("탈락으로 끝난 건을 「신청하기로 함」으로 열고 「해당 없음」 표시를 거둔다", async () => {
    const { db, run } = world(journeyRow(LOST));
    db.policyDeadlineDismiss.insert({ byName: "김담당" });

    const step = await run(retry);

    expect(step.moves).toEqual([
      { action: "retry", from: "closed", to: "decided", decision: "go", note: "다시 도전하기로 함", memo: "서류를 보강해 다시 넣기" },
    ]);
    expect(step.change).toMatchObject({ decision: "go", decisionReason: "서류를 보강해 다시 넣기", decidedAt: NOW, retriedAt: NOW, attempt: 2, appliedAt: null, result: null });
    expect(step.progress).toEqual({ to: "start" });
    expect(step.sides).toEqual([{ on: "dismiss", before: { reason: "자격이 안 됨", byUserId: null, byName: "김담당", createdAt: EARLIER.toISOString() } }]);
    expect(db.policyDeadlineDismiss.rows).toEqual([]);
  });

  it("결과가 아직 나오지 않은 건은 다시 도전할 수 없다", async () => {
    const { run } = world(journeyRow(APPLIED));
    await expect(run(retry)).rejects.toMatchObject({ status: 400, message: "아직 결과가 나오지 않은 정책입니다" });
  });
});

describe("이 단계로 되돌리기", () => {
  it("「고객 답」으로 되돌리면 답을 비우고 그 답이 만든 진행 표시를 거둔다", async () => {
    const { run } = world(journeyRow(ANSWERED));

    const step = await run({ action: "rewind", to: "guided" });

    expect(step.moves).toEqual([{ action: "rewind", from: "decided", to: "guided", note: "「고객 답」 단계로 되돌림" }]);
    expect(step.change).toMatchObject({ stage: "guided", decision: null, decidedAt: null });
    expect(step.progress).toEqual({ to: "cancel", since: EARLIER });
  });

  it("고객 답 없이 신청했던 건을 「신청」으로 되돌리면 답을 지어내지 않는다", async () => {
    const { run } = world(journeyRow({ stage: "applied", appliedAt: EARLIER }));

    const step = await run({ action: "rewind", to: "decided" });

    expect(step.moves).toEqual([{ action: "rewind", from: "applied", to: "found", note: "「신청」 단계로 되돌림" }]);
    expect(step.progress).toBeUndefined();
  });

  it("이 통로가 만든 그대로인 성과 줄은 지우고 함께 만든 신청 줄을 닫는다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    await applyByScreen();

    const step = await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: expect.any(Date), version: 2 });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: null, closedReason: "결과를 되돌려 닫음", version: 2 });
    expect(step.sides).toEqual([
      { on: "outcome", id: "o1", version: 2, did: "delete" },
      { on: "funding", id: "f1", version: 2, before: null, closedFrom: "o1" },
    ]);
    expect(step.outcomeIds).toEqual(["o1"]);
    expect(step.progress).toBeUndefined();
  });

  it("카드에서 기다리던 신청 줄을 이었으면 그 줄은 닫지 않고 기다리던 때로 돌린다", async () => {
    const { db, run, undo, commit, applyByScreen } = world(journeyRow(ANSWERED));
    db.consultingFunding.insert({ name: "수출바우처" });
    await applyByScreen();
    expect(db.consultingFunding.rows).toMatchObject([{ outcomeId: "o1", receiptNo: "R-100", version: 2 }]);

    const step = await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: expect.any(Date) });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: null, receiptNo: "", closedAt: null, closedReason: null, version: 3 });
    expect(step.sides).toContainEqual({ on: "funding", id: "f1", version: 3, before: { receiptNo: "R-100", outcomeId: "o1" } });

    await undo(await commit(step));
    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: "o1", receiptNo: "R-100", closedAt: null });
  });

  it("고친 줄과 이어서 붙은 줄은 잇기만 풀고 그 물음을 닫아 둔다", async () => {
    const { db, run, applyByScreen } = world(journeyRow({ ...ANSWERED, suggestDismissed: "outcome:old" }));
    await applyByScreen();
    await updateOutcome(db, "o1", { version: 1, memo: "성과 탭에서 고침" }, OUTCOME_ACTOR);
    db.customerOutcome.insert({ id: "o-linked", bucketKey: "B1", bucketAttempt: 1 });

    const step = await run({ action: "rewind", to: "found" });

    expect(db.customerOutcome.rows.map((one) => [one.id, one.deletedAt, one.bucketKey, one.bucketAttempt])).toEqual([
      ["o1", null, null, null],
      ["o-linked", null, null, null],
    ]);
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: "o1", closedAt: null });
    expect(db.consultingPolicyJourney.rows[0].suggestDismissed).toBe("outcome:old outcome:o1 outcome:o-linked");
    expect(step.sides).toEqual([
      { on: "outcome", id: "o1", version: 3, did: "link", before: { bucketKey: "B1", bucketAttempt: 1 } },
      { on: "outcome", id: "o-linked", version: 2, did: "link", before: { bucketKey: "B1", bucketAttempt: 1 } },
      { on: "suggest", before: "outcome:old" },
    ]);
    expect(step.progress).toEqual({ to: "cancel", since: EARLIER });
    expect(step.outcomeIds).toEqual(["o1", "o-linked"]);
  });

  it("신청 뒤에 다른 화면에서 고친 신청 줄이 있으면 지우지 않고 잇기만 푼다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    await applyByScreen();
    await db.consultingFunding.updateMany({ where: { id: "f1" }, data: { receiptNo: "R-200", version: 2 } });
    const funding = copy(db.consultingFunding.rows[0]);

    const step = await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, bucketKey: null, version: 2 });
    expect(db.consultingFunding.rows[0]).toEqual(funding);
    expect(step.sides.map((side) => side.on)).toEqual(["outcome", "suggest"]);
    expect(step.sides[0]).toMatchObject({ id: "o1", did: "link" });
  });

  it("그 신청이 만들지 않은 신청 줄이 이어져 있으면 잇기만 푼다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    await forward({ action: "apply" }, [{ on: "outcome", id: "o1", version: 1, did: "create" }], { applied: { at: NOW, ref: "up-00000001" } });
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-9" });

    await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, bucketKey: null });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: "o1", closedAt: null, version: 1 });
  });

  it("신청이 번호만 고친 신청 줄은 그 신청이 만든 줄로 치지 않는다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-9", version: 2 });
    const sides: SideEffect[] = [
      { on: "outcome", id: "o1", version: 1, did: "create" },
      { on: "funding", id: "f1", version: 2, before: { receiptNo: "R-1" } },
    ];
    await forward({ action: "apply" }, sides, { applied: { at: NOW, ref: "funding:f1" } });

    await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, bucketKey: null });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: "o1", closedAt: null, version: 2 });
  });

  it("신청 줄이 없으면 만든 그대로인 성과 줄을 지운다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    await forward({ action: "apply" }, [{ on: "outcome", id: "o1", version: 1, did: "create" }], { applied: { at: NOW, ref: "up-00000001" } });

    await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: expect.any(Date) });
  });

  it("다루지 못하는 종류의 성과 줄이 걸려 있으면 아무것도 쓰지 않고 막는다", async () => {
    const { db, run } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1, kind: "cert" });
    const before = copy(db.customerOutcome.rows);

    await expect(run({ action: "rewind", to: "decided" }, noCertRight())).rejects.toMatchObject({
      status: 403,
      message: "이 종류는 지정된 계정만 저장할 수 있습니다.",
    });
    expect(db.customerOutcome.rows).toEqual(before);
  });

  it("앞 도전의 성과 줄은 건드리지 않는다", async () => {
    const { db, run } = world(journeyRow({ ...APPLIED, attempt: 2 }));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1, stage: "failed" });

    const step = await run({ action: "rewind", to: "decided" });

    expect(db.customerOutcome.rows[0]).toMatchObject({ bucketKey: "B1", bucketAttempt: 1, deletedAt: null, version: 1 });
    expect(step.sides).toEqual([]);
  });

  it("성과를 저장할 수 없는 사람은 신청에서 되돌리지 못한다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    await applyByScreen();

    await expect(run({ action: "rewind", to: "decided" }, noOutcomeRight())).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, version: 1 });
  });

  it("끝난 건은 되돌리지 못한다", async () => {
    const { run } = world(journeyRow(LOST));
    await expect(run({ action: "rewind", to: "found" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("되돌리기: 동작마다 저장 전 단계 줄로 돌아간다", () => {
  it("안내 — 새로 만든 줄은 지우지 않고 「찾음」으로 돌아간다", async () => {
    const { db, row, forward, undo } = world(null);
    const eventId = await forward({ action: "guide" });

    const step = await undo(eventId);

    expect(snapshotOf(row())).toEqual(snapshotOf(NEW_FIELDS));
    expect(db.consultingPolicyJourney.rows).toHaveLength(1);
    expect(step.moves).toEqual([{ action: "undo", from: "guided", to: "found", ref: { kind: "event", id: eventId }, note: "저장한 것을 되돌림" }]);
    expect(step.sides).toEqual([]);
    expect(step.outcomeIds).toEqual([]);
    expect(step.progress).toBeUndefined();
  });

  it("고객 답 — 안내까지 한 번에 적은 것은 어느 줄로 눌러도 함께 돌아가고 진행 표시를 거둔다", async () => {
    const { db, bare, forward, undo } = world(journeyRow());
    const before = bare();
    await forward({ action: "decide", decision: "go" });
    const [first] = db.consultingPolicyJourneyEvent.rows;

    const step = await undo(first.id);

    expect(bare()).toEqual(before);
    expect(step.progress).toEqual({ to: "cancel", since: NOW });
  });

  it("신청 안 함 — 「해당 없음」 표시를 거두고 지운 진행 표시는 다시 남긴다", async () => {
    const { db, found, bare, forward, undo } = world(journeyRow(ANSWERED));
    const before = bare();
    const sides = await setDismissal(db, await found(), "자격이 안 됨", context());
    const eventId = await forward({ action: "decide", decision: "exclude" }, sides);

    const step = await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.policyDeadlineDismiss.rows).toEqual([]);
    expect(step.progress).toEqual({ to: "start" });
  });

  it("다시 열기 — 거둔 「해당 없음」 표시도 돌아온다", async () => {
    const { db, found, bare, forward, undo } = world(journeyRow({ ...ANSWERED, decision: "exclude" }));
    db.policyDeadlineDismiss.insert({ byName: "김담당" });
    const before = bare();
    const sides = await setDismissal(db, await found(), null, context());
    const eventId = await forward({ action: "reopen" }, sides);

    await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.policyDeadlineDismiss.rows).toMatchObject([{ reason: "자격이 안 됨", byName: "김담당", createdAt: EARLIER }]);
  });

  it("미루기 — 다시 볼 날이 돌아오고 함께 남긴 강사 질문을 내린다", async () => {
    const { db, bare, forward, undo } = world(journeyRow({ ...ANSWERED, followUpAt: EARLIER }));
    const before = bare();
    db.consultingCard.insert({});
    const eventId = await forward({ action: "later", kind: "stuck" }, [{ on: "question", id: "q1" }], { followUpAt: NOW });

    await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.consultingCard.rows[0].archivedAt).toEqual(NOW);
  });

  it("신청 — 만든 성과 줄은 지우고 신청 줄은 닫는다", async () => {
    const { db, bare, undo, applyByScreen } = world(journeyRow(ANSWERED));
    const before = bare();
    const eventId = await applyByScreen();

    const step = await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: expect.any(Date) });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: null, closedReason: "결과를 되돌려 닫음" });
    expect(step.outcomeIds).toEqual(["o1"]);
    expect(step.progress).toBeUndefined();
  });

  it("결과 — 성과 줄은 앞 값으로, 처음 적은 탈락 이유는 거둔다", async () => {
    const { db, row, bare, forward, undo, applyByScreen } = world(journeyRow(ANSWERED));
    await applyByScreen();
    const before = bare();
    await updateOutcome(db, "o1", { version: 1, stage: "failed", failedAt: "2026-12-24" }, OUTCOME_ACTOR);
    await writeFailure(db, {
      outcomeId: "o1",
      reason: { category: "other", said: "예산 소진", channel: "phone" },
      notified: { date: "2026-12-24", renew: true },
      files: [],
      actor: OUTCOME_ACTOR,
      at: NOW,
      requestId: "",
    });
    const sides: SideEffect[] = [
      { on: "outcome", id: "o1", version: 2, did: "update", before: { stage: "applied", failedAt: null } },
      { on: "failure", outcomeId: "o1", version: 1, before: null },
    ];
    const eventId = await forward({ action: "result", result: "rejected" }, sides);
    expect(row().stage).toBe("closed");

    const step = await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.customerOutcome.rows[0]).toMatchObject({ stage: "applied", failedAt: null, deletedAt: null });
    expect(db.customerOutcomeFailure.rows).toEqual([]);
    expect(step.outcomeIds).toEqual(["o1"]);
  });

  it("돌아보기 — 처음 남긴 것은 거둔다", async () => {
    const { db, bare, forward, undo } = world(journeyRow(LOST));
    const before = bare();
    db.consultingPolicyReview.insert({ tip: "서류를 먼저 모은다" });
    const eventId = await forward({ action: "review" }, [{ on: "review", id: "r1", version: 1, before: null }]);

    await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.consultingPolicyReview.rows).toEqual([]);
  });

  it("돌아보기 — 고친 것은 앞 글로 돌린다", async () => {
    const { db, forward, undo } = world(journeyRow(LOST));
    db.consultingPolicyReview.insert({ tip: "새 글", version: 2 });
    const text = { blockerKinds: ["docs"], blockerNote: "", solvedNote: "", tip: "앞 글", authorId: "u-kim", authorName: "김담당" };
    const eventId = await forward({ action: "review" }, [{ on: "review", id: "r1", version: 2, before: text }]);

    await undo(eventId);

    expect(db.consultingPolicyReview.rows[0]).toMatchObject({ tip: "앞 글", blockerKinds: ["docs"], version: 3 });
  });

  it("다시 도전 — 도전 번호와 앞 답이 돌아오고 진행 표시를 거둔다", async () => {
    const { db, bare, run, commit, undo } = world(journeyRow(LOST));
    db.policyDeadlineDismiss.insert({ byName: "김담당" });
    const before = bare();
    const eventId = await commit(await run({ action: "retry", reason: "" }));

    const step = await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.policyDeadlineDismiss.rows).toHaveLength(1);
    expect(step.progress).toEqual({ to: "cancel", since: NOW });
  });

  it("신청 기록 잇기 — 두 칸을 비우고 옮긴 서류 표시는 표시 전으로 돌린다", async () => {
    const { db, bare, forward, undo } = world(journeyRow(ANSWERED));
    const before = bare();
    db.customerOutcome.insert({ version: 2, bucketKey: "B1", bucketAttempt: 1 });
    db.policyGuideDoc.insert({ docKey: "d-new", state: "ready" });
    db.policyGuideDoc.insert({ docKey: "d-asked", state: "ready" });
    const sides: SideEffect[] = [
      { on: "outcome", id: "o1", version: 2, did: "link", before: { bucketKey: null, bucketAttempt: null } },
      {
        on: "docs",
        before: [
          { docKey: "d-new", state: null, updatedBy: "", updatedAt: "" },
          { docKey: "d-asked", state: "asked", updatedBy: "박담당", updatedAt: EARLIER.toISOString() },
        ],
      },
    ];
    const eventId = await forward({ action: "apply" }, sides);

    await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.customerOutcome.rows[0]).toMatchObject({ bucketKey: null, bucketAttempt: null, deletedAt: null });
    expect(db.policyGuideDoc.rows).toMatchObject([
      { docKey: "d-new", state: "none", updatedBy: "김담당", updatedAt: NOW },
      { docKey: "d-asked", state: "asked", updatedBy: "박담당", updatedAt: EARLIER },
    ]);
  });

  it("이 단계로 되돌리기 — 지운 성과 줄이 살아나고 닫은 신청 줄이 다시 이어진다", async () => {
    const { db, bare, run, commit, undo, applyByScreen } = world(journeyRow(ANSWERED));
    await applyByScreen();
    const before = bare();
    const eventId = await commit(await run({ action: "rewind", to: "found" }));

    const step = await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, bucketKey: "B1" });
    expect(db.consultingFunding.rows[0]).toMatchObject({ outcomeId: "o1", closedAt: null, closedReason: null, version: 3 });
    expect(step.outcomeIds).toEqual(["o1"]);
    expect(step.progress).toEqual({ to: "start" });
  });

  it("이 단계로 되돌리기 — 푼 잇기와 닫은 물음이 돌아온다", async () => {
    const { db, bare, run, commit, undo } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    const before = bare();
    const eventId = await commit(await run({ action: "rewind", to: "decided" }));

    await undo(eventId);

    expect(bare()).toEqual(before);
    expect(db.customerOutcome.rows[0]).toMatchObject({ bucketKey: "B1", bucketAttempt: 1 });
  });
});

describe("되돌림 줄의 글", () => {
  /** 한 저장에 남긴 기록 글들을 되돌려 「되돌림」 줄의 글을 돌려준다. */
  const undoneNotes = async (saved: [note: string, memo?: string][], action: "guide" | "delay" | "stuck" | "missed" = "guide") => {
    const { db, found, commit, run } = world(journeyRow());
    const [move] = planned(await found(), { action: "guide" });
    await commit({ moves: saved.map(([note, memo]) => ({ ...move, action, note, memo })), change: {}, sides: [] });
    const step = await run({ action: "undo", eventId: db.consultingPolicyJourneyEvent.rows[0].id });
    return step.moves.map((one) => one.note);
  };

  it.each<[[string, string?][], string]>([
    [[["신청 기록 이음"]], "신청 기록 이음 되돌림"],
    [[["신청 기록 이음 · 접수증이나 접수 번호를 기다림"]], "신청 기록 이음 되돌림"],
    [[["신청 기록 이음 · 「AI 피드백」에 적힌 신청 기록을 이 건에 이었습니다"]], "신청 기록 이음 되돌림"],
    [[["다시 도전하기로 함", "서류를 보강해 다시 넣기"]], "다시 도전하기로 함 되돌림"],
    [[["다시 열기"]], "다시 열기 되돌림"],
    [[["안내함"], ["신청하기로 함", "속 사정"]], "신청하기로 함 되돌림"],
    [[["신청 안 함 · 자격이 안 됨", "자격이 안 됨: 속 사정"]], "신청 안 함 되돌림"],
    [[["", "속 사정"]], "저장한 것을 되돌림"],
    // 마지막 이동에 글이 없으면 앞 줄의 글을 빌리지 않는다.
    [[["다시 열기"], [""]], "저장한 것을 되돌림"],
  ])("%j 을 되돌리면 %s", async (saved, expected) => {
    expect(await undoneNotes(saved)).toEqual([expected]);
  });

  it.each([
    ["delay", "3/10 오전에 다시 봅니다", "미룸 되돌림"],
    ["stuck", "서류를 기다리는 중 · 3/5에 다시 봅니다", "막힘 되돌림"],
    ["missed", "전화를 안 받음 · 다시 걸 날 3/3", "전화를 안 받음 되돌림"],
    ["guide", "생각해 봄 · 다시 연락할 날 3/10", "생각해 봄 되돌림"],
  ] as const)("%s 「%s」을 되돌리면 %s", async (action, note, expected) => {
    expect(await undoneNotes([[note]], action)).toEqual([expected]);
  });

  it("뺀 성과 줄이 둘인 저장을 되돌리면 두 번호를 모두 싣는다", async () => {
    const { db, run, commit, undo } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1 });
    const rewound = await run({ action: "rewind", to: "decided" });

    const step = await undo(await commit(rewound));

    expect(rewound.outcomeIds).toEqual(["o1", "o2"]);
    expect(step.outcomeIds).toEqual(["o1", "o2"]);
  });
});

describe("앱의 Prisma 객체", () => {
  it("돌아보기 앞 글을 Prisma 의 Json 칸에 그대로 넣는다", () => {
    // Prisma 의 Json 입력 값은 맨 바깥에 null 을 받지 않는다. 타입 검사가 지킨다.
    type PrismaValue = string | number | boolean | ReadonlyArray<PrismaValue | null> | { readonly [key: string]: PrismaValue | null };
    type AppReview = {
      updateMany(args: { where: { id: string; version: number }; data: { blockerKinds?: PrismaValue; version: number } }): Promise<{ count: number }>;
    };
    expectTypeOf<AppReview>().toExtend<Pick<BackDb["consultingPolicyReview"], "updateMany">>();
  });
});

describe("되돌리기를 받지 않는 때", () => {
  const changed = { status: 409, message: CHANGED };

  it("없는 기록이나 다른 건의 기록은 404", async () => {
    const { db, run, forward } = world(journeyRow());
    await forward({ action: "guide" });
    db.consultingPolicyJourneyEvent.insert({ id: "other", journeyId: "j-other" });

    await expect(run({ action: "undo", eventId: "nope" })).rejects.toMatchObject({ status: 404 });
    await expect(run({ action: "undo", eventId: "other" })).rejects.toMatchObject({ status: 404 });
  });

  it("단계 줄이 아직 없는 건은 404", async () => {
    const { run } = world(null);
    await expect(run({ action: "undo", eventId: "nope" })).rejects.toMatchObject({ status: 404 });
  });

  it("남이 저장한 것은 되돌리지 못한다", async () => {
    const { run, forward } = world(journeyRow());
    const eventId = await forward({ action: "guide" }, [], {}, { ...ACTOR, name: "박담당", erpUserId: "u-park" });

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it("컨설턴트 앱에서 내가 저장한 것은 되돌리고, 같은 앱의 다른 사람 것은 못 한다", async () => {
    const { run, forward } = world(journeyRow());
    const eventId = await forward({ action: "guide" }, [], {}, CONSULTANT);

    await expect(run({ action: "undo", eventId }, context({ actor: { ...CONSULTANT, name: "최컨설" } }))).rejects.toMatchObject(changed);
    const step = await run({ action: "undo", eventId }, context({ actor: CONSULTANT }));
    expect(step.moves).toHaveLength(1);
  });

  it("자동 기록은 대상이 아니다", async () => {
    const { run, forward } = world(journeyRow());
    const eventId = await forward({ action: "guide" }, [], {}, { via: "auto-call", name: "", erpUserId: null });

    await expect(run({ action: "undo", eventId }, context({ actor: CONSULTANT }))).rejects.toMatchObject(changed);
    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it.each([
    ["feedback-card", "AI 피드백에서 되돌려 주세요."],
    ["outcome-tab", "성과 탭에서 바꾼 기록은 성과 탭에서 고쳐 주세요."],
    ["guide", "저장한 화면에서 고쳐 주세요."],
  ] as const)("작업판 밖(%s)에서 저장한 것은 함께 바꾼 것을 몰라 받지 않는다", async (via, message) => {
    const { commit, found, run } = world(journeyRow());
    const moves = planned(await found(), { action: "guide" });
    const eventId = await commit({ moves, change: {}, sides: [] }, { ...ACTOR, via }, false);

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject({ status: 409, message });
  });

  it("그 뒤에 다른 저장이 있으면 앞 저장은 되돌리지 못한다", async () => {
    const { run, forward } = world(journeyRow());
    const eventId = await forward({ action: "guide" });
    await forward({ action: "decide", decision: "go" });

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it("「되돌림」 줄은 되돌리지 못한다", async () => {
    const { db, run, forward, undo } = world(journeyRow());
    await undo(await forward({ action: "guide" }));
    const eventId = db.consultingPolicyJourneyEvent.rows.at(-1)!.id;

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it("성과 줄을 그 뒤에 고쳤으면 받지 않는다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    const eventId = await applyByScreen();
    await updateOutcome(db, "o1", { version: 1, memo: "성과 탭에서 고침" }, OUTCOME_ACTOR);

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it("신청 줄을 그 뒤에 고쳤으면 받지 않는다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    const eventId = await applyByScreen();
    await db.consultingFunding.updateMany({ where: { id: "f1" }, data: { version: 2 } });

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
  });

  it("돌아보기를 그 뒤에 고쳤으면 받지 않는다", async () => {
    const { db, run, forward } = world(journeyRow(LOST));
    db.consultingPolicyReview.insert({ version: 2 });
    const eventId = await forward({ action: "review" }, [{ on: "review", id: "r1", version: 1, before: null }]);

    await expect(run({ action: "undo", eventId })).rejects.toMatchObject(changed);
    expect(db.consultingPolicyReview.rows).toHaveLength(1);
  });

  it("신청 줄만 든 저장도 성과를 저장할 수 있어야 되돌린다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-2", version: 2 });
    const eventId = await forward({ action: "apply" }, [{ on: "funding", id: "f1", version: 2, before: { receiptNo: "R-1" } }], {
      applied: { at: NOW, ref: "funding:f1" },
    });

    await expect(run({ action: "undo", eventId }, noOutcomeRight())).rejects.toMatchObject({ status: 403 });
    expect(db.consultingFunding.rows[0]).toMatchObject({ receiptNo: "R-2", version: 2 });
  });

  it("다루지 못하는 종류의 성과 줄이 든 저장은 되돌리지 못한다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1, kind: "cert" });
    const eventId = await forward({ action: "apply" }, [{ on: "outcome", id: "o1", version: 1, did: "create" }], {
      applied: { at: NOW, ref: "up-00000001" },
    });

    await expect(run({ action: "undo", eventId }, noCertRight())).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcome.rows[0]).toMatchObject({ deletedAt: null, version: 1 });
  });

  it("신청 줄만 든 저장은 기록이 가리키는 성과 줄의 종류를 본다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.customerOutcome.insert({ bucketKey: "B1", bucketAttempt: 1, kind: "cert" });
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-2", version: 2 });
    const eventId = await forward({ action: "apply" }, [{ on: "funding", id: "f1", version: 2, before: { receiptNo: "R-1" } }], {
      applied: { at: NOW, ref: "funding:f1" },
    });
    Object.assign(db.consultingPolicyJourneyEvent.rows.find((event) => event.id === eventId)!, { refKind: "outcome", refId: "o1" });

    await expect(run({ action: "undo", eventId }, noCertRight())).rejects.toMatchObject({ status: 403 });
    expect(db.consultingFunding.rows[0]).toMatchObject({ receiptNo: "R-2", version: 2 });
  });

  it("신청 줄만 고친 저장을 되돌리면 기록이 가리키는 성과 줄 번호를 돌려준다", async () => {
    const { db, run, forward } = world(journeyRow(ANSWERED));
    db.consultingFunding.insert({ outcomeId: "o1", receiptNo: "R-2", version: 2 });
    const eventId = await forward({ action: "apply" }, [{ on: "funding", id: "f1", version: 2, before: { receiptNo: "R-1" } }], {
      applied: { at: NOW, ref: "funding:f1" },
    });
    Object.assign(db.consultingPolicyJourneyEvent.rows.find((event) => event.id === eventId)!, { refKind: "outcome", refId: "o1" });

    expect((await run({ action: "undo", eventId })).outcomeIds).toEqual(["o1"]);
  });

  it("함께 고친 성과 줄과 기록의 근거가 같으면 번호를 한 번만 돌려준다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    const eventId = await applyByScreen();
    Object.assign(db.consultingPolicyJourneyEvent.rows.find((event) => event.id === eventId)!, { refKind: "outcome", refId: "o1" });

    expect((await run({ action: "undo", eventId })).outcomeIds).toEqual(["o1"]);
  });

  it("탈락 이유만 든 저장도 그 성과 줄의 종류를 본다", async () => {
    const { db, run, forward } = world(journeyRow(APPLIED));
    db.customerOutcome.insert({ bucketKey: null, bucketAttempt: null, kind: "cert" });
    db.customerOutcomeFailure.insert({ outcomeId: "o1" });
    const eventId = await forward({ action: "result", result: "rejected" }, [{ on: "failure", outcomeId: "o1", version: 1, before: null }]);

    await expect(run({ action: "undo", eventId }, noCertRight())).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcomeFailure.rows).toHaveLength(1);
  });

  it("성과 줄이 든 저장은 성과를 저장할 수 있어야 되돌린다", async () => {
    const { db, run, applyByScreen } = world(journeyRow(ANSWERED));
    const eventId = await applyByScreen();

    await expect(run({ action: "undo", eventId }, noOutcomeRight())).rejects.toMatchObject({ status: 403 });
    expect(db.customerOutcome.rows[0].deletedAt).toBeNull();
  });
});
