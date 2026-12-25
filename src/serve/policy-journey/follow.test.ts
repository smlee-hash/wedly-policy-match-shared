// 성과 줄을 보고 단계 줄의 자리를 맞추는 따라가기(NO.1092).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { JourneyCaseRow } from "./action-types";
import { lockCompany, settleCompany } from "./company-after";
import type { LoggedEvent } from "./event-log";
import { NEW_FIELDS, snapshotOf, type JourneyFields } from "./fields";
import { followOutcome, followPlan, type FollowDb, type FollowFailure, type FollowInput, type FollowPlan } from "./follow";
import type { ProofFunding } from "./proof";
import type { JourneyEvent } from "./write";

vi.mock("./company-after", () => ({ lockCompany: vi.fn(async () => ({})), settleCompany: vi.fn() }));

const NOW = new Date("2026-03-20T03:00:00.000Z");
const SAVED = "2026-03-10T02:00:00.000Z";
const KEY = "b:1234567890";
const day = (date: string) => new Date(`${date}T00:00:00+09:00`);
const file = (id: string) => ({ id, name: `${id}.pdf` });
const log = (action: string, byName = "이담당", at = SAVED) => ({ at, byId: "u7", byName, app: "erp", action });

const outcome = (over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id: "o1",
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "policy_fund",
  policyName: "수출바우처",
  stage: "applied",
  appliedAt: "2026-03-05",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [file("f1")],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: new Date(SAVED),
  updatedAt: new Date(SAVED),
  createdByName: "이담당",
  createdApp: "erp",
  updatedByName: "이담당",
  updatedApp: "erp",
  version: 1,
  deletedAt: null,
  history: [log("create")],
  bucketKey: "B1",
  bucketAttempt: 1,
  ...over,
});
const selected = (over: Partial<OutcomeStoredRow> = {}) => outcome({ stage: "selected", selectedAt: "2026-03-15", ...over });
const failed = (over: Partial<OutcomeStoredRow> = {}) => outcome({ stage: "failed", failedAt: "2026-03-15", ...over });
const deleted = (over: Partial<OutcomeStoredRow> = {}) => outcome({ deletedAt: NOW, ...over });

const row = (over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: "j1",
  customerKey: KEY,
  bucketKey: "B1",
  version: 3,
  ownerName: "",
  title: "수출바우처",
  agency: "중소벤처기업부",
  applyEnd: null,
  firstSeenAt: day("2026-03-01"),
  goneAt: null,
  suggestDismissed: "",
  ...over,
});
const GO: Partial<JourneyFields> = { stage: "decided", decision: "go", guidedAt: day("2026-03-02"), decidedAt: day("2026-03-03") };
const APPLIED: Partial<JourneyFields> = { ...GO, stage: "applied", appliedAt: day("2026-03-05"), appliedRef: "f1", appliedBy: "이담당" };
const WON: Partial<JourneyFields> = { ...APPLIED, stage: "closed", result: "approved", closedAt: day("2026-03-15") };
const LOST: Partial<JourneyFields> = { ...APPLIED, stage: "closed", result: "rejected", closedAt: day("2026-03-15"), closedNote: "서류 부족" };

const plan = (over: Partial<JourneyFields> | null, outcomes: OutcomeStoredRow[], more: Partial<FollowInput> = {}): FollowPlan | null => {
  const current = over && row(over);
  return followPlan({
    found: { row: current, journey: current ?? row() },
    outcomes,
    fundings: [],
    failures: [],
    outcomeId: outcomes[0]?.id ?? "o1",
    now: NOW,
    ...more,
  });
};

const REF = { kind: "outcome", id: "o1" } as const;
const move = (action: string, from: string, to: string, more: Record<string, unknown> = {}) => ({ action, from, to, ref: REF, ...more });
const APPLY_CHANGE = { appliedAt: day("2026-03-05"), appliedRef: "f1", appliedBy: "이담당", followUpAt: null };
const NO_RESULT = { result: null, closedAt: null, closedNote: "" };
const receipt: ProofFunding = { id: "fu1", outcomeId: "o1", receiptNo: "2026-0001" };

describe("followPlan — 신청", () => {
  it("접수증 파일이 있으면 「신청」으로 올린다", () => {
    expect(plan(GO, [outcome()])).toEqual({ moves: [move("apply", "decided", "applied")], change: APPLY_CHANGE, note: "" });
  });

  it("접수 번호만 있으면 신청 줄을 근거로 적는다", () => {
    expect(plan(GO, [outcome({ files: [] })], { fundings: [receipt] })?.change).toEqual({ ...APPLY_CHANGE, appliedRef: "funding:fu1" });
  });

  it("근거가 없는 신청은 단계를 올리지 않고 기록도 남기지 않는다", () => {
    expect(plan(GO, [outcome({ files: [] })])).toBe(null);
    expect(plan(APPLIED, [outcome({ files: [] })])).toBe(null);
  });

  it("단계 줄이 없는 정책도 「신청」으로 만든다", () => {
    expect(plan(null, [outcome()])).toEqual({ moves: [move("apply", "found", "applied")], change: APPLY_CHANGE, note: "" });
  });

  it("이미 적힌 근거는 덮지 않고, 비었으면 채우고, 가리키던 신청 줄이 없어지면 다시 찾는다", () => {
    expect(plan(APPLIED, [outcome({ files: [file("f2")] })])).toBe(null);
    const linked = { moves: [move("link", "applied", "applied")], change: { appliedRef: "f1" }, note: "" };
    expect(plan({ ...APPLIED, appliedRef: "" }, [outcome()])).toEqual(linked);
    expect(plan({ ...APPLIED, appliedRef: "funding:fu9" }, [outcome()])).toEqual(linked);
  });

  it("가리키던 파일의 성과 줄이 지워지면 남은 줄의 근거로 바꾼다", () => {
    const rows = [outcome({ id: "o2", files: [file("f2")] }), deleted()];
    expect(plan(APPLIED, rows)?.change).toEqual({ appliedRef: "f2" });
  });
});

describe("followPlan — 결과", () => {
  it("하나라도 선정이면 「끝 · 선정」이고, 나눠 받는 다음 신청이 있어도 뒤로 가지 않는다", () => {
    expect(plan(APPLIED, [selected()])).toEqual({
      moves: [move("result", "applied", "closed", { result: "approved" })],
      change: { result: "approved", closedAt: day("2026-03-15"), closedNote: "", followUpAt: null },
      note: "",
    });
    expect(plan(WON, [outcome({ id: "o2" }), selected()])).toBe(null);
  });

  it("보증 완료와 수령도 선정으로 본다", () => {
    const guaranteed = outcome({ stage: "guaranteed", guaranteedAt: "2026-03-16" });
    expect(plan(APPLIED, [guaranteed])?.change).toEqual({ result: "approved", closedAt: day("2026-03-16"), closedNote: "", followUpAt: null });
    expect(plan(APPLIED, [outcome({ stage: "received", receivedAt: "2026-03-17" })])?.change.result).toBe("approved");
  });

  it("신청을 지나지 않았고 신청일이 있으면 두 줄이며, 처음 본 선정은 파일이 있어도 근거를 비운다", () => {
    expect(plan(GO, [selected()])).toEqual({
      moves: [move("apply", "decided", "applied"), move("result", "applied", "closed", { result: "approved" })],
      change: { ...APPLY_CHANGE, appliedRef: "", result: "approved", closedAt: day("2026-03-15"), closedNote: "" },
      note: "",
    });
    expect(plan(GO, [selected()], { fundings: [receipt] })?.change.appliedRef).toBe("funding:fu1");
  });

  it("신청일이 없으면 결과 한 줄만 남긴다", () => {
    expect(plan(GO, [selected({ appliedAt: null })])).toEqual({
      moves: [move("result", "decided", "closed", { result: "approved" })],
      change: { result: "approved", closedAt: day("2026-03-15"), closedNote: "", followUpAt: null },
      note: "",
    });
  });

  it("모두 안 되면 가장 늦게 끝난 줄의 이유가 포기인지로 가른다", () => {
    const rows = [failed(), failed({ id: "o2", failedAt: "2026-03-18" })];
    const failures: FollowFailure[] = [
      { outcomeId: "o1", category: "docs", said: "서류가 모자랍니다. 다음에 다시 내세요" },
      { outcomeId: "o2", category: "gaveup", said: "" },
    ];
    expect(plan(APPLIED, rows, { failures })?.change).toEqual({
      result: "dropped",
      closedAt: day("2026-03-18"),
      closedNote: "포기 (신청한 뒤 그만둠)",
      followUpAt: null,
    });
    expect(plan(APPLIED, [failed()], { failures })?.change).toEqual({
      result: "rejected",
      closedAt: day("2026-03-15"),
      closedNote: "서류 부족 · 서류가 모자랍니다.",
      followUpAt: null,
    });
    expect(plan(APPLIED, [failed()])?.change.closedNote).toBe("");
  });

  it("하나는 안 되고 하나는 심사 중이면 「신청」이다", () => {
    expect(plan(APPLIED, [failed(), outcome({ id: "o2" })])).toBe(null);
  });

  it("재심사로 선정되면 탈락 한 줄만 비우고 도전 번호는 그대로다", () => {
    expect(plan(LOST, [selected()])).toEqual({
      moves: [move("result", "closed", "closed", { result: "approved" })],
      change: { result: "approved", closedAt: day("2026-03-15"), closedNote: "", followUpAt: null },
      note: "",
    });
  });

  it("잘못 적은 선정을 신청으로 고치면 뒤로 따라간다 — 근거가 없어도 결과는 남기지 않는다", () => {
    const back = { moves: [move("settle", "closed", "applied")], change: { ...NO_RESULT, followUpAt: null }, note: "" };
    expect(plan(WON, [outcome()])).toEqual(back);
    expect(plan(LOST, [outcome({ files: [] })])).toEqual(back);
  });

  it("결과를 모르는 옛 끝난 줄은 성과 줄을 따른다", () => {
    const old = { ...APPLIED, stage: "closed", result: null };
    expect(plan(old, [selected()])?.moves).toEqual([move("result", "closed", "closed", { result: "approved" })]);
    expect(plan(old, [outcome()])?.moves).toEqual([move("settle", "closed", "applied")]);
    expect(plan(old, [deleted()])).toBe(null);
  });

  it("자리가 이미 맞으면 아무것도 정하지 않는다", () => {
    expect(plan(APPLIED, [outcome()])).toBe(null);
    expect(plan(WON, [selected()])).toBe(null);
    expect(plan(LOST, [failed()])).toBe(null);
  });
});

describe("followPlan — 도전 번호", () => {
  const retried: Partial<JourneyFields> = { ...GO, attempt: 2, retriedAt: day("2026-03-03") };

  it("다시 도전한 직후에는 앞 도전의 탈락을 보지 않는다", () => {
    expect(plan(retried, [failed()])).toBe(null);
  });

  it("앞 도전이 선정되고 지금 도전에 성과 줄이 없으면 도전 번호를 돌린다", () => {
    expect(plan(retried, [selected()])).toEqual({
      moves: [move("apply", "decided", "applied"), move("result", "applied", "closed", { result: "approved" })],
      change: { ...APPLY_CHANGE, appliedRef: "", result: "approved", closedAt: day("2026-03-15"), closedNote: "", attempt: 1 },
      note: "",
    });
  });

  it("앞 도전이 안 됨에서 신청으로 돌아가도 도전 번호를 돌린다", () => {
    const back = outcome({ history: [log("create"), { ...log("update"), changes: { stage: { from: "failed", to: "applied" } } }] });
    expect(plan(retried, [back])).toEqual({ moves: [move("apply", "decided", "applied")], change: { ...APPLY_CHANGE, attempt: 1 }, note: "" });
  });

  it("앞 도전의 탈락 줄을 고치기만 하면 아무것도 하지 않는다", () => {
    const edited = failed({ history: [log("create"), { ...log("update"), changes: { memo: { from: "", to: "메모" } } }] });
    expect(plan(retried, [edited])).toBe(null);
    expect(plan(retried, [selected({ deletedAt: NOW })])).toBe(null);
  });

  it("지금 도전에 신청 줄이 있으면 단계는 두고 기록 글만 정한다", () => {
    const rows = [selected(), outcome({ id: "o2", bucketAttempt: 2 })];
    const current = { ...retried, ...APPLIED, attempt: 2 };
    expect(plan(current, rows)).toEqual({ moves: [], change: {}, note: "1번째 도전의 기록이 「선정」으로 바뀜" });
    const noted = { action: "link", refId: "o1", note: "1번째 도전의 기록이 「선정」으로 바뀜" } as LoggedEvent & { note: string };
    expect(plan(current, rows, { events: [noted] })).toBe(null);
  });

  it("새로 접수한 것으로 이은 줄은 도전 번호를 올려 「신청」이 된다", () => {
    const next = outcome({ bucketAttempt: 2, appliedAt: "2026-03-18", files: [file("f9")] });
    expect(plan(LOST, [next])).toEqual({
      moves: [move("apply", "closed", "applied")],
      change: { ...NO_RESULT, attempt: 2, appliedAt: day("2026-03-18"), appliedRef: "f9", appliedBy: "이담당", followUpAt: null },
      note: "",
    });
    expect(plan(LOST, [{ ...next, files: [] }])).toBe(null);
  });
});

describe("followPlan — 지워진 줄", () => {
  const applyEvent = (before: Partial<JourneyFields>, over: Partial<LoggedEvent> = {}): LoggedEvent & { note: string } => ({
    id: "e1",
    journeyId: "j1",
    bucketKey: "B1",
    attempt: 1,
    at: day("2026-03-05"),
    seq: 0,
    action: "apply",
    fromStage: "decided",
    toStage: "applied",
    decision: null,
    before: { ...snapshotOf({ ...NEW_FIELDS, ...before }), saved: { version: 2, sides: [] } },
    via: "feedback-card",
    byUserId: "u7",
    byName: "이담당",
    refKind: "outcome",
    refId: "o1",
    note: "",
    ...over,
  });
  const PAUSED = { ...GO, decisionReason: "서류 준비", followUpAt: day("2026-03-09") };

  it("그 줄 때문에 처음 움직이기 전의 칸으로 돌아간다", () => {
    const made = plan(APPLIED, [deleted()], { events: [applyEvent(PAUSED)] });
    const restored: Partial<JourneyFields> = { ...NEW_FIELDS, ...PAUSED };
    delete restored.stage;
    delete restored.attempt;
    expect(made).toEqual({ moves: [move("settle", "applied", "decided")], change: restored, note: "" });
  });

  it("되돌린 저장의 기록은 쓰지 않는다", () => {
    const events = [
      applyEvent(PAUSED),
      applyEvent(APPLIED, { id: "e2", action: "undo", refKind: "event", refId: "e1", before: null }),
    ];
    expect(plan(APPLIED, [deleted()], { events })?.change).toEqual({ appliedAt: null, appliedRef: "", appliedBy: "", ...NO_RESULT, followUpAt: null });
  });

  it("기록이 없으면 답이 「신청하기로 함」일 때만 「고객 답」, 아니면 안내 기록에 따른다", () => {
    const cleared = { appliedAt: null, appliedRef: "", appliedBy: "", ...NO_RESULT, followUpAt: null };
    const noAnswer = { decision: null, decisionReason: "", decidedAt: null, decidedBy: "", decidedAuto: false };
    expect(plan(APPLIED, [deleted()])).toEqual({ moves: [move("settle", "applied", "decided")], change: cleared, note: "" });
    expect(plan({ ...APPLIED, decision: "hold" }, [deleted()])).toEqual({
      moves: [move("settle", "applied", "guided")],
      change: { ...cleared, ...noAnswer },
      note: "",
    });
    expect(plan({ ...WON, decision: null, guidedAt: null }, [deleted()])?.moves).toEqual([move("settle", "closed", "found")]);
  });

  it("같은 도전에 다른 줄이 남아 있으면 남은 줄을 따른다", () => {
    expect(plan(APPLIED, [deleted(), outcome({ id: "o2" })])).toBe(null);
    expect(plan(WON, [deleted(), outcome({ id: "o2" })])?.moves).toEqual([move("settle", "closed", "applied")]);
  });

  it("사람이 되돌려 신청 전인 줄은 다시 올리지 않는다", () => {
    expect(plan(GO, [])).toBe(null);
    expect(plan(GO, [deleted()], { events: [applyEvent(PAUSED)] })).toBe(null);
    expect(plan({ ...GO, decision: "exclude" }, [deleted()])).toBe(null);
  });

  it("한 번 이어진 적이 없으면 건드리지 않는다", () => {
    expect(plan(APPLIED, [])).toBe(null);
  });
});

interface State {
  journey: JourneyCaseRow | null;
  outcomes: OutcomeStoredRow[];
  events: JourneyEvent[];
  companies: { customerKey: string; aliases: string[]; companyName: string }[];
}

function fake(state: Partial<State>) {
  const store: State = { journey: row(GO), outcomes: [outcome()], events: [], companies: [{ customerKey: KEY, aliases: [], companyName: "한빛테크" }], ...state };
  type Keys = { where: { customerKey: { in: string[] } } };
  const tables = {
    consultingPolicyJourney: {
      findMany: vi.fn(async ({ where }: Keys) => (store.journey && where.customerKey.in.includes(store.journey.customerKey) ? [{ ...store.journey }] : [])),
      updateMany: vi.fn(async ({ where, data }: { where: { version: number }; data: Partial<JourneyCaseRow> }) => {
        if (store.journey?.version !== where.version) return { count: 0 };
        Object.assign(store.journey, data);
        return { count: 1 };
      }),
      createManyAndReturn: vi.fn(async ({ data }: { data: Partial<JourneyCaseRow>[] }) => {
        store.journey = { ...row(), ...data[0], id: "new1", version: 1 };
        return [{ id: "new1" }];
      }),
    },
    consultingPolicyJourneyEvent: {
      createMany: vi.fn(async ({ data }: { data: JourneyEvent[] }) => store.events.push(...data)),
      findMany: vi.fn(async () => store.events),
    },
    auditLog: { createMany: vi.fn(async () => undefined) },
    policyDeadlineBucket: {
      findUnique: vi.fn(async () => ({ bucketKey: "B1", title: "수출바우처", agency: "중소벤처기업부", category: "", applyEnd: null })),
    },
    customerOutcome: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => store.outcomes.find((one) => one.id === where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: Keys["where"] & { bucketKey: string } }) =>
        store.outcomes.filter((one) => one.bucketKey === where.bucketKey && where.customerKey.in.includes(one.customerKey)),
      ),
    },
    consultingPolicyReview: { findMany: vi.fn(async () => []) },
    policyDeadlineCompany: { findMany: vi.fn(async () => store.companies) },
    customerOutcomeFailure: { findMany: vi.fn(async () => []) },
    consultingFunding: { findMany: vi.fn(async () => []) },
  };
  // 고객사 잠금은 바꿔치기해서 그 표들은 두지 않는다.
  return { db: tables as typeof tables & FollowDb, store };
}

const actor = { via: "outcome-tab" as const, name: "박부른", erpUserId: "u9" };
const follow = (db: FollowDb, id = "o1") => followOutcome(db, id, { actor, now: NOW });

describe("followOutcome", () => {
  beforeEach(() => {
    vi.mocked(lockCompany).mockClear();
    vi.mocked(settleCompany).mockClear();
  });

  it("성과 줄을 고친 사람과 때로 남기고, 두 번 불러도 같다", async () => {
    const { db, store } = fake({});
    await follow(db);
    await follow(db);

    expect(store.journey).toMatchObject({ stage: "applied", version: 4, ...APPLY_CHANGE });
    expect(store.events.map(({ action, at, byName, byUserId, via, refKind, refId }) => ({ action, at, byName, byUserId, via, refKind, refId }))).toEqual([
      { action: "apply", at: new Date(SAVED), byName: "이담당", byUserId: "u7", via: "outcome-tab", refKind: "outcome", refId: "o1" },
    ]);
  });

  it("고객사 줄을 먼저 잠그고 건을 읽는다", async () => {
    const { db } = fake({});
    await follow(db);

    expect(vi.mocked(lockCompany).mock.calls[0]?.[1].customer).toEqual({ customerKey: KEY, aliases: [], companyName: "한빛테크" });
    expect(vi.mocked(lockCompany).mock.invocationCallOrder[0]).toBeLessThan(db.consultingPolicyJourney.findMany.mock.invocationCallOrder[0]!);
  });

  it("단계가 바뀌면 앞 단계 줄로 고객사 날짜를 다시 정하고, 바뀐 것이 없으면 그대로 둔다", async () => {
    const { db, store } = fake({});
    const before = { ...store.journey };
    await follow(db);

    expect(settleCompany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(settleCompany).mock.calls[0]?.[2]).toMatchObject({ stage: before.stage, version: before.version });
    expect(vi.mocked(settleCompany).mock.invocationCallOrder[0]).toBeGreaterThan(
      db.consultingPolicyJourneyEvent.createMany.mock.invocationCallOrder[0]!,
    );
    await follow(db);
    expect(settleCompany).toHaveBeenCalledTimes(1);
  });

  it("이력이 없으면 부른 사람과 지금으로 남긴다", async () => {
    const { db, store } = fake({ outcomes: [outcome({ history: [] })] });
    await follow(db);

    expect(store.events[0]).toMatchObject({ at: NOW, byName: "박부른", byUserId: "u9" });
  });

  it("컨설턴트 앱에서 고친 줄은 계정 번호 없이 이름만 남는다", async () => {
    const { db, store } = fake({ outcomes: [outcome({ history: [{ ...log("create"), app: "illua" }] })] });
    await follow(db);

    expect(store.events[0]).toMatchObject({ byName: "이담당", byUserId: null });
  });

  it("정책 열쇠가 빈 줄이거나 없는 줄이면 조용히 끝난다", async () => {
    const { db, store } = fake({ outcomes: [outcome({ bucketKey: null, bucketAttempt: null })] });
    await follow(db);
    await follow(db, "o9");

    expect(store.journey).toEqual(row(GO));
    expect(store.events).toEqual([]);
    expect(lockCompany).not.toHaveBeenCalled();
  });

  it("카드에서 신청한 뒤 되돌리면 처음과 칸마다 같고 되돌린 사람이 남는다", async () => {
    const start = row({ ...GO, decisionReason: "서류 준비", followUpAt: day("2026-03-09") });
    const { db, store } = fake({ journey: { ...start } });
    await follow(db);
    store.outcomes = [deleted({ history: [log("create"), log("delete", "김되돌", "2026-03-11T02:00:00.000Z")] })];
    await follow(db);
    await follow(db);

    expect(store.journey).toEqual({ ...start, version: 5 });
    expect(store.events.map(({ action, byName }) => [action, byName])).toEqual([["apply", "이담당"], ["settle", "김되돌"]]);
  });

  it("단계 줄이 없으면 만들어서 남긴다", async () => {
    const { db, store } = fake({ journey: null });
    await follow(db);

    expect(store.journey).toMatchObject({ id: "new1", stage: "applied", bucketKey: "B1", customerKey: KEY });
  });

  it("전화번호를 함께 쓰는 두 업체는 상호가 같은 쪽을 고른다", async () => {
    const phone = "p:01011112222";
    const companies = [
      { customerKey: "b:9999999999", aliases: [phone], companyName: "다른상회" },
      { customerKey: KEY, aliases: [phone], companyName: "한빛테크" },
    ];
    const { db, store } = fake({ companies, outcomes: [outcome({ customerKey: phone })] });
    await follow(db);

    expect(store.journey).toMatchObject({ customerKey: KEY, stage: "applied" });
    expect(db.policyDeadlineCompany.findMany).toHaveBeenCalledWith({
      where: { OR: [{ customerKey: phone }, { aliases: { has: phone } }] },
      select: { customerKey: true, aliases: true, companyName: true },
    });
  });

  it("앞 도전의 기록 한 줄은 판 번호를 올리지 않고 한 번만 남긴다", async () => {
    const journey = row({ ...APPLIED, attempt: 2 });
    const { db, store } = fake({ journey: { ...journey }, outcomes: [selected(), outcome({ id: "o2", bucketAttempt: 2 })] });
    await follow(db);
    await follow(db);

    expect(store.journey).toEqual(journey);
    expect(store.events.map(({ action, refId, note }) => [action, refId, note])).toEqual([["link", "o1", "1번째 도전의 기록이 「선정」으로 바뀜"]]);
  });

  it("그사이 단계 줄이 바뀌면 던진다", async () => {
    const { db } = fake({});
    db.consultingPolicyJourney.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(follow(db)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
