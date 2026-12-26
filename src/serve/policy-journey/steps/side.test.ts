// 단계를 옮기지 않는 저장: 돌아보기 · 통화 · 메일 붙이기 · 확인 띠 물음 닫기.
import { describe, expect, it } from "vitest";
import type { OutcomeStoredRow } from "../../customer-outcome/store";
import type { ActionOf, JourneyCase, JourneyCaseRow, JourneyContext, ReviewRow } from "../action-types";
import { NEW_FIELDS } from "../fields";
import type { ReadingRow } from "../readings";
import type { JourneyEvent } from "../write";
import { sideStep, type SideDb } from "./side";

const AT = new Date("2026-03-02T01:00:00.000Z");
const KEY = "b:1234567890";

const stageRow = (over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "B1",
  title: "수출바우처",
  agency: "중소벤처기업부",
  applyEnd: null,
  firstSeenAt: AT,
  goneAt: null,
  suggestDismissed: "",
  version: 5,
  stage: "closed",
  result: "rejected",
  appliedAt: AT,
  closedAt: AT,
  ...over,
});

const outcomeRow = (over: Partial<OutcomeStoredRow>): OutcomeStoredRow => ({
  id: "o1",
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "grant",
  policyName: "수출바우처",
  stage: "failed",
  appliedAt: "2026-02-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: "2026-03-01",
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: AT,
  updatedAt: AT,
  createdByName: "김담당",
  createdApp: "erp",
  updatedByName: "김담당",
  updatedApp: "erp",
  version: 2,
  deletedAt: null,
  history: [],
  bucketKey: "B1",
  bucketAttempt: 1,
  ...over,
});

const caseOf = (row: JourneyCaseRow | null, over: Partial<JourneyCase> = {}): JourneyCase => ({
  row,
  journey: row ?? { customerKey: KEY, ownerName: "", bucketKey: "B1", title: "수출바우처", agency: "", applyEnd: null, firstSeenAt: AT },
  state: row && { ...row, reviewed: over.review != null },
  bucket: null,
  outcomes: [],
  review: null,
  ...over,
});

const context = (): JourneyContext => ({
  customer: { customerKey: KEY, aliases: [KEY], companyName: "한빛테크" },
  actor: { via: "track", name: "박상담", erpUserId: "u2" },
  accountId: "u2",
  app: "erp",
  now: AT,
  isDayOff: () => false,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
});

type StoredReview = Record<string, unknown> & { id: string; version: number };
type CaseKey = { customerKey: string; ownerName: string; bucketKey: string; attempt: number };

function memory(reviews: StoredReview[] = [], readings: ReadingRow[] = [], rows: JourneyCaseRow[] = []) {
  const events: JourneyEvent[] = [];
  const db = {
    consultingPolicyJourney: {
      async updateMany({ where, data }: { where: { id: string }; data: Partial<JourneyCaseRow> }) {
        const row = rows.find((one) => one.id === where.id);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
    },
    consultingPolicyJourneyEvent: {
      async findMany({ where }: { where: { journeyId: string } }) {
        return events.filter((one) => one.journeyId === where.journeyId);
      },
      async createMany({ data }: { data: JourneyEvent[] }) {
        events.push(...data);
      },
    },
    auditLog: { async createMany() {} },
    consultingCallReading: {
      async findMany({ where }: { where: { sourceKind: string; sourceId: string } }) {
        return readings.filter((one) => one.sourceKind === where.sourceKind && one.sourceId === where.sourceId);
      },
    },
    consultingPolicyReview: {
      async updateMany({ where, data }: { where: { id: string; version: number }; data: object }) {
        const row = reviews.find((one) => one.id === where.id && one.version === where.version);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
      async createManyAndReturn({ data }: { data: CaseKey[] }) {
        const key = (row: Record<string, unknown>) => [row.customerKey, row.ownerName, row.bucketKey, row.attempt].join("|");
        const fresh = data.filter((row) => !reviews.some((one) => key(one) === key(row)));
        return fresh.map((row) => {
          const id = `r${reviews.length + 1}`;
          reviews.push({ ...row, id, version: 1 });
          return { id };
        });
      },
    },
  };
  return { db: db as SideDb, reviews, events };
}

const review = (over: Partial<ActionOf<"review">> = {}): ActionOf<"review"> => ({
  action: "review",
  blockerKinds: ["docs", "deadline"],
  blockerNote: "재무제표가 늦게 왔음",
  solvedNote: "",
  tip: "마감 두 주 전에 서류를 먼저 받는다",
  reviewVersion: null,
  ...over,
});

const stored: ReviewRow & Record<string, unknown> = {
  id: "r9",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "B1",
  attempt: 1,
  outcomeId: "o1",
  blockerKinds: ["agency"],
  blockerNote: "심사가 늦음",
  solvedNote: "전화로 확인",
  tip: "접수 뒤 한 주마다 확인",
  authorId: "u1",
  authorName: "김담당",
  version: 3,
  updatedAt: AT,
};

const failureOf = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (thrown: { status: number; message: string }) => thrown,
  );
  return error && { status: error.status, message: error.message };
};

describe("돌아보기", () => {
  it("처음 적으면 단계 줄의 열쇠와 이번 도전의 살아 있는 성과 줄을 담아 새 줄을 만든다", async () => {
    const { db, reviews } = memory();
    const outcomes = [outcomeRow({ id: "old", bucketAttempt: 1 }), outcomeRow({ id: "gone", bucketAttempt: 2, deletedAt: AT }), outcomeRow({ id: "live", bucketAttempt: 2 })];
    const step = await sideStep(db, caseOf(stageRow({ attempt: 2 }), { outcomes }), review(), context());

    expect(reviews).toEqual([
      {
        id: "r1",
        version: 1,
        customerKey: KEY,
        ownerName: "",
        bucketKey: "B1",
        attempt: 2,
        outcomeId: "live",
        blockerKinds: ["docs", "deadline"],
        blockerNote: "재무제표가 늦게 왔음",
        solvedNote: "",
        tip: "마감 두 주 전에 서류를 먼저 받는다",
        authorId: "u2",
        authorName: "박상담",
      },
    ]);
    expect(step).toEqual({
      moves: [{ action: "review", from: "closed", to: "closed", note: "돌아보기 남김" }],
      change: { stage: "closed" },
      sides: [{ on: "review", id: "r1", version: 1, before: null }],
      outcomeIds: [],
    });
  });

  it("「신청 안 함」으로 끝난 건은 성과 줄 없이 적는다", async () => {
    const { db, reviews } = memory();
    const declined = stageRow({ stage: "decided", decision: "exclude", result: null, appliedAt: null, closedAt: null });
    const step = await sideStep(db, caseOf(declined), review(), context());
    expect(reviews.map((row) => row.outcomeId)).toEqual([null]);
    expect(step.moves).toEqual([{ action: "review", from: "decided", to: "decided", note: "돌아보기 남김" }]);
  });

  it("있던 줄은 읽은 판 번호로 고치고, 되돌릴 때 쓸 앞 글을 남긴다", async () => {
    const reviews = [{ ...stored }];
    const { db } = memory(reviews);
    const step = await sideStep(db, caseOf(stageRow(), { review: stored }), review({ reviewVersion: 3, solvedNote: "서류를 먼저 받음" }), context());

    expect(reviews).toEqual([
      {
        ...stored,
        version: 4,
        blockerKinds: ["docs", "deadline"],
        blockerNote: "재무제표가 늦게 왔음",
        solvedNote: "서류를 먼저 받음",
        tip: "마감 두 주 전에 서류를 먼저 받는다",
        authorId: "u2",
        authorName: "박상담",
      },
    ]);
    expect(step.moves).toEqual([{ action: "review", from: "closed", to: "closed", note: "돌아보기 고침" }]);
    expect(step.sides).toEqual([
      {
        on: "review",
        id: "r9",
        version: 4,
        before: { blockerKinds: ["agency"], blockerNote: "심사가 늦음", solvedNote: "전화로 확인", tip: "접수 뒤 한 주마다 확인", authorId: "u1", authorName: "김담당" },
      },
    ]);
  });

  it("그사이 다른 사람이 적었거나 고쳤거나 없어졌으면 409 이고 아무것도 바꾸지 않는다", async () => {
    const conflict = { status: 409, message: "다른 사람이 먼저 저장했습니다. 지금 내용을 보고 다시 적어 주세요." };
    const reviews = [{ ...stored }];
    const { db } = memory(reviews);
    const edit = (found: JourneyCase, reviewVersion: number | null) => failureOf(sideStep(db, found, review({ reviewVersion }), context()));

    expect(await edit(caseOf(stageRow(), { review: stored }), null)).toEqual(conflict);
    expect(await edit(caseOf(stageRow(), { review: stored }), 2)).toEqual(conflict);
    expect(await edit(caseOf(stageRow({ attempt: 2 })), 3)).toEqual(conflict);
    // 읽은 뒤에 같은 건의 돌아보기가 먼저 생겼거나 판이 올랐다.
    expect(await edit(caseOf(stageRow()), null)).toEqual(conflict);
    expect(await edit(caseOf(stageRow(), { review: { ...stored, version: 2 } }), 2)).toEqual(conflict);
    expect(reviews).toEqual([stored]);
  });

  it("끝나지 않은 정책에는 적을 수 없다", async () => {
    const { db, reviews } = memory();
    const refused = { status: 400, message: "끝난 정책에만 돌아보기를 적을 수 있습니다" };
    const open = [
      null,
      stageRow({ stage: "applied", result: null, closedAt: null }),
      stageRow({ stage: "decided", decision: "go", result: null, appliedAt: null, closedAt: null }),
    ];
    for (const row of open) expect(await failureOf(sideStep(db, caseOf(row), review(), context()))).toEqual(refused);
    expect(reviews).toEqual([]);
  });
});

const reading = (over: Partial<ReadingRow> = {}): ReadingRow => ({
  id: "c1",
  sourceKind: "tiro",
  sourceId: "note-1",
  customerKey: KEY,
  calledOn: "2026-03-04",
  calledAt: AT,
  status: "done",
  names: [],
  stages: [],
  ...over,
});

const attach = (action: "link" | "unlink", over: Partial<ActionOf<"link">> = {}): ActionOf<"link"> => ({
  action,
  sourceKind: "tiro",
  sourceId: "note-1",
  ...over,
});

const UNCHANGED = { moves: [], change: {}, sides: [], outcomeIds: [] };

describe("통화 · 메일 붙이기와 떼기", () => {
  const found = caseOf(stageRow());

  it("단계와 판 번호는 그대로 두고 기록 한 줄만 남긴다", async () => {
    const { db, events } = memory([], [reading()]);

    expect(await sideStep(db, found, attach("link"), context())).toEqual(UNCHANGED);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      journeyId: "j1",
      action: "link",
      fromStage: "closed",
      toStage: "closed",
      refKind: "reading",
      refId: "c1",
      note: "통화 3월 4일",
      byName: "박상담",
    });
  });

  it("같은 것을 두 번 붙이거나 떼도 한 줄이고, 뗀 뒤에는 다시 붙일 수 있다", async () => {
    const { db, events } = memory([], [reading()]);
    for (const action of ["unlink", "link", "link", "unlink", "unlink", "link"] as const) await sideStep(db, found, attach(action), context());

    expect(events.map((one) => one.action)).toEqual(["link", "unlink", "link"]);
  });

  it("이 고객의 읽기가 아니면 404 이고 아무것도 남기지 않는다", async () => {
    const missing = { status: 404, message: "통화 · 메일 기록을 찾을 수 없습니다." };
    const { db, events } = memory(
      [],
      [
        reading({ customerKey: "b:9999999999" }),
        reading({ id: "c2", sourceKind: "email", sourceId: "mail-1", customerKey: "p:01000000000" }),
      ],
    );
    const ctx = { ...context(), customer: { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" } };
    const tries = [attach("link"), attach("link", { sourceKind: "email", sourceId: "mail-1" }), attach("link", { sourceId: "none" })];

    for (const action of tries) expect(await failureOf(sideStep(db, found, action, ctx))).toEqual(missing);
    expect(events).toEqual([]);
  });
});

describe("확인 띠 물음 닫기", () => {
  const dismiss = (key: string, off = false): ActionOf<"dismiss-suggestion"> => ({ action: "dismiss-suggestion", key, off });

  it("닫은 물음만 단계 줄에 적고, 다시 물으라면 뺀다", async () => {
    const row = stageRow({ suggestDismissed: "outcome:o1" });
    const { db, events } = memory([], [], [row]);

    expect(await sideStep(db, caseOf(row), dismiss("files:abc"), context())).toEqual(UNCHANGED);
    expect([row.suggestDismissed, row.version]).toEqual(["outcome:o1 files:abc", 5]);
    await sideStep(db, caseOf(row), dismiss("outcome:o1", true), context());
    expect(row.suggestDismissed).toBe("files:abc");
    expect(events).toEqual([]);
  });

  it("아직 단계 줄이 없는 정책에는 붙이거나 닫을 것이 없다", async () => {
    const none = { status: 400, message: "아직 기록이 없는 정책입니다. 안내나 신청을 먼저 저장해 주세요." };
    const { db } = memory([], [reading()]);

    expect(await failureOf(sideStep(db, caseOf(null), dismiss("files:abc"), context()))).toEqual(none);
    expect(await failureOf(sideStep(db, caseOf(null), attach("link"), context()))).toEqual(none);
  });
});
