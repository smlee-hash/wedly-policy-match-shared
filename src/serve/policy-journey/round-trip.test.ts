/** 신청 · 결과 · 신청 기록 잇기를 저장하고 되돌리면 표마다 저장 전과 같은지, 저장 통로를 끝까지 거쳐 본다. */
import { describe, expect, it } from "vitest";
import type { FailureStoredRow } from "../customer-outcome/failure";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { EMPTY_GUIDE_STATE } from "../policy-deadline/guide-day";
import type { GuideStateRecord } from "../policy-deadline/guide-db";
import type { GuideStateKey } from "../policy-deadline/guide-types";
import type { BriefAnnouncementRow, DeadlineBucket, StoredDocMark } from "../policy-deadline/types";
import { runJourneyAction, type JourneyActionDb } from "./actions";
import type { JourneyAction, JourneyCaseRow, JourneyContext, ReviewRow } from "./action-types";
import { liveEvents, savedAlongOf, type OfJourney } from "./event-log";
import { NEW_FIELDS } from "./fields";
import type { FundingRow } from "./funding";
import type { JourneyEvent } from "./write";

const NOW = new Date("2026-12-24T03:00:00.000Z");
const EARLIER = new Date("2026-12-01T03:00:00.000Z");
const KEY = "b:1234567890";
const FOLLOW_UP = "2026-12-28";
const RECEIPT = { id: "up-00000001", name: "접수증.pdf" };
const NOTICE_FILE = { id: "up-00000002", name: "결과 통지.pdf" };

const ctx: JourneyContext = {
  customer: { customerKey: KEY, aliases: [], companyName: "한빛테크" },
  actor: { via: "track", name: "김담당", erpUserId: "u-kim" },
  accountId: "u-kim",
  app: "erp",
  now: NOW,
  isDayOff: () => false,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
};

const BUCKET: DeadlineBucket = {
  bucketKey: "B1",
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: "수출바우처",
  agency: "중소벤처기업부",
  category: "무상지원금",
  url: "",
  applyEnd: null,
  amountText: "",
};

const NOTICE: BriefAnnouncementRow = {
  id: "a1",
  summary: "",
  targetText: "",
  applyPeriodText: "",
  amountText: "",
  attachments: [],
  raw: {},
  structure: { documents: ["사업자등록증", "근로계약서 사본", "통장 사본"] },
  structureStatus: "done",
};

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
      return structuredClone(find(where));
    },
    async findUnique({ where }: { where: object }) {
      return structuredClone(find(where)[0] ?? null);
    },
    async findUniqueOrThrow({ where }: { where: object }) {
      return structuredClone(find(where)[0]);
    },
    async create({ data }: { data: object }) {
      return structuredClone(insert(data));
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

const journeyRow = (over: Partial<JourneyCaseRow>): JourneyCaseRow => ({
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

const GUIDED = { stage: "guided", guidedAt: EARLIER, guidedKind: "manual", guidedBy: "김담당" };
const ANSWERED = {
  ...GUIDED,
  stage: "decided",
  decision: "go",
  decidedAt: EARLIER,
  decidedBy: "김담당",
  followUpAt: new Date(`${FOLLOW_UP}T00:00:00+09:00`),
};
const APPLIED = { ...ANSWERED, stage: "applied", appliedAt: EARLIER, appliedRef: RECEIPT.id, appliedBy: "김담당", followUpAt: null };

const outcomeRow = (over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id: "o1",
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "grant",
  policyName: "수출바우처",
  stage: "applied",
  appliedAt: "2026-12-01",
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
  bucketKey: "B1",
  bucketAttempt: 1,
  ...over,
});

const sameCompany = (a: GuideStateKey, b: GuideStateKey) => a.customerKey === b.customerKey && a.ownerName === b.ownerName;

function world(journey: Partial<JourneyCaseRow>) {
  const nextContact = journey.followUpAt ? FOLLOW_UP : null;
  const company: GuideStateRecord = { customerKey: KEY, ownerName: "", version: 1, ...EMPTY_GUIDE_STATE, lastContact: "2026-12-01", guidedOn: "2026-12-01", nextContact };
  const companies = [company];
  const events: JourneyEvent[] = [];

  const uploads = table<{ id: string; fileName: string }>(() => ({ id: "", fileName: "" }));
  for (const file of [RECEIPT, NOTICE_FILE]) uploads.insert({ id: file.id, fileName: file.name });
  const docs = table<StoredDocMark>(() => ({ customerKey: KEY, ownerName: "", bucketKey: "B1", docKey: "", state: "none", updatedBy: "", updatedAt: EARLIER }));

  const db = {
    policyGuideCompany: {
      findMany: async () => companies.map((row) => ({ ...row })),
      createMany: async ({ data }: { data: Array<GuideStateKey & Partial<GuideStateRecord>> }) => {
        for (const row of data) if (!companies.some((one) => sameCompany(one, row))) companies.push({ ...company, ...row });
      },
      updateMany: async ({ where, data }: { where: GuideStateKey & { version?: number }; data: Partial<GuideStateRecord> | { version: { increment: number } } }) => {
        const found = companies.filter((row) => sameCompany(row, where) && (where.version === undefined || row.version === where.version));
        for (const row of found) Object.assign(row, data, data.version && typeof data.version === "object" ? { version: row.version + data.version.increment } : {});
        return { count: found.length };
      },
      create: async ({ data }: { data: GuideStateRecord }) => companies.push({ ...data }),
      deleteMany: async () => {},
    },
    policyGuideDay: { findMany: async () => [] },
    consultingPromise: { findMany: async () => [] },
    policyDeadlineCompany: { findMany: async () => [] },
    policyDeadlineBucket: { findMany: async () => [BUCKET], findUnique: async () => BUCKET },
    policyDeadlineMatch: {
      findMany: async () => [{ customerKey: KEY, bucketKey: "B1", repAnnouncementId: "a1", verdict: "fit", fitLabels: [], toCheck: [], gaps: [], tier: "mid" }],
      groupBy: async () => [],
    },
    policyDeadlineProgress: { findMany: async () => [] },
    jsonCache: { findUnique: async () => null },
    policyAnnouncement: { findMany: async () => [NOTICE] },
    policyDeadlineDismiss: table<{ customerKey: string; bucketKey: string; reason: string; byUserId: string | null; byName: string; createdAt: Date }>(
      () => ({ customerKey: KEY, bucketKey: "B1", reason: "자격이 안 됨", byUserId: null, byName: "김담당", createdAt: EARLIER }),
    ),
    policyGuideDoc: {
      ...docs,
      async createMany({ data }: { data: StoredDocMark[] }) {
        for (const one of data) if (!docs.rows.some((row) => row.docKey === one.docKey)) docs.insert(one);
      },
    },
    consultingPolicyJourney: table<JourneyCaseRow>(() => journeyRow({})),
    consultingPolicyJourneyEvent: {
      createMany: async ({ data }: { data: JourneyEvent[] }) => {
        // Json 칸은 글자로 되돌아온다.
        events.push(...data.map((event) => ({ ...event, before: JSON.parse(JSON.stringify(event.before)) })));
      },
      findMany: async ({ where }: { where: OfJourney | { customerKey: { in: string[] }; at: { gte: Date } } }) =>
        events
          .filter((event) => where.customerKey.in.includes(event.customerKey))
          .filter((event) => ("journeyId" in where ? event.journeyId === where.journeyId && event.bucketKey === where.bucketKey : event.at >= where.at.gte))
          .sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq),
    },
    auditLog: { createMany: async () => {} },
    consultingPolicyReview: table<ReviewRow>(() => {
      throw new Error("이 통로는 돌아보기를 만들지 않는다.");
    }),
    consultingCard: { create: async () => ({ id: "q1" }) },
    customerOutcome: table<OutcomeStoredRow>((count) => outcomeRow({ id: `o${count}` })),
    upload: {
      findMany: uploads.findMany,
      async count({ where }: { where: object }) {
        return (await uploads.findMany({ where })).length;
      },
    },
    consultingFunding: table<FundingRow>((count) => ({ id: `f${count}`, customerKey: KEY, name: "", outcomeId: null, receiptNo: "", docs: [], version: 1, history: [] })),
    customerOutcomeFailure: table<FailureStoredRow & { recordedById: string }>((count) => ({
      id: `x${count}`,
      outcomeId: "o1",
      category: "docs",
      said: "",
      channel: null,
      files: [],
      notifiedAt: "",
      recordedById: "u-old",
      recordedByName: "박컨설",
      whySentAt: null,
      replyText: "",
      replyFiles: [],
      replyAt: null,
      againSentAt: null,
      version: 1,
      history: [],
    })),
  };
  db.consultingPolicyJourney.insert(journeyRow(journey));
  const tx = db as typeof db & JourneyActionDb;

  const save = (action: JourneyAction, may: Partial<JourneyContext["may"]> = {}) =>
    runJourneyAction(
      tx,
      { bucketKey: "B1", version: db.consultingPolicyJourney.rows[0].version, action },
      // 뒤에 저장한 것일수록 늦은 때다.
      { ...ctx, now: new Date(NOW.getTime() + events.length * 1000), may: { ...ctx.may, ...may } },
    );

  return { db, companies, save };
}

type World = ReturnType<typeof world>;

/** 저장할 때마다 늘어나는 칸. 되돌려도 앞 값이 되지 않는다. */
const BOOKKEEPING = new Set(["version", "history", "updatedAt", "updatedById", "updatedByName", "updatedApp"]);
const columns = (row: object) => Object.fromEntries(Object.entries(row).filter(([key]) => !BOOKKEEPING.has(key)));

/** 되돌리기는 줄을 지우지 않아, 지운 성과 줄 · 이은 데를 비운 신청 줄 · 「없음」 표시는 없는 것으로 센다. */
const snapshot = ({ db, companies }: World) =>
  structuredClone({
    journeys: db.consultingPolicyJourney.rows.map(columns),
    outcomes: db.customerOutcome.rows.filter((row) => row.deletedAt === null).map(columns),
    fundings: db.consultingFunding.rows.filter((row) => row.outcomeId !== null).map(columns),
    failures: db.customerOutcomeFailure.rows.map(columns),
    reviews: db.consultingPolicyReview.rows,
    docs: db.policyGuideDoc.rows.filter((row) => row.state !== "none"),
    companies: companies.map(({ nextContact, lastContact, guidedOn, openSince, missed }) => ({ nextContact, lastContact, guidedOn, openSince, missed })),
  });

async function roundTrip(seeded: World, action: JourneyAction) {
  seeded.db.consultingPolicyReview.rows.push({
    id: "r1",
    customerKey: KEY,
    ownerName: "",
    bucketKey: "B1",
    attempt: 1,
    outcomeId: null,
    blockerKinds: [],
    blockerNote: "",
    solvedNote: "서류를 일찍 받음",
    tip: "",
    authorId: "u-kim",
    authorName: "김담당",
    version: 1,
    updatedAt: EARLIER,
  });
  const before = snapshot(seeded);
  const saved = await seeded.save(action);
  const after = snapshot(seeded);
  const undone = await seeded.save({ action: "undo", eventId: saved.eventIds[0] });
  return { before, after, restored: snapshot(seeded), saved, undone };
}

const apply: JourneyAction = { action: "apply", uploadId: RECEIPT.id, receiptNo: "A-100", appliedOn: null, kind: null };
const result = (over: Partial<Extract<JourneyAction, { action: "result" }>>): JourneyAction => ({
  action: "result",
  result: "approved",
  on: null,
  amount: null,
  uploadIds: [],
  reason: null,
  note: "",
  ...over,
});

const applied = () => {
  const seeded = world(APPLIED);
  seeded.db.customerOutcome.insert({ files: [RECEIPT] });
  return seeded;
};

/** 마지막 값은 저장으로 반드시 바뀌는 표. 바뀌지 않으면 되돌리기를 본 것이 아니다. */
const CASES: Array<[string, () => World, JourneyAction, Array<keyof ReturnType<typeof snapshot>>]> = [
  ["신청함(성과 줄과 신청 줄을 새로 만든다)", () => world(ANSWERED), apply, ["journeys", "outcomes", "fundings", "companies"]],
  [
    "신청함(이어 둔 성과 줄과 신청 줄을 채운다)",
    () => {
      const seeded = world(ANSWERED);
      seeded.db.customerOutcome.insert({});
      seeded.db.consultingFunding.insert({ outcomeId: "o1" });
      return seeded;
    },
    apply,
    ["journeys", "outcomes", "fundings", "companies"],
  ],
  [
    "신청함(카드에서 기다리던 신청 줄을 잇는다)",
    () => {
      const seeded = world(ANSWERED);
      seeded.db.consultingFunding.insert({ name: "수출 바우처", closedAt: null } as Partial<FundingRow>);
      return seeded;
    },
    apply,
    ["journeys", "outcomes", "fundings", "companies"],
  ],
  ["결과 선정", applied, result({ amount: "3000000", uploadIds: [NOTICE_FILE.id] }), ["journeys", "outcomes"]],
  ["결과 탈락", applied, result({ result: "rejected", reason: { category: "docs", said: "서류 부족", channel: null } }), ["journeys", "outcomes", "failures"]],
  ["결과 포기", applied, result({ result: "dropped", reason: { category: "gaveup", said: "일정이 안 맞음", channel: null } }), ["journeys", "outcomes", "failures"]],
  [
    "신청 기록 잇기(서류 표시가 함께 바뀐다)",
    () => {
      const seeded = world(ANSWERED);
      seeded.db.customerOutcome.insert({ files: [RECEIPT], bucketKey: null, bucketAttempt: null });
      seeded.db.consultingFunding.insert({
        outcomeId: "o1",
        docs: [
          { name: "사업자등록증", have: true },
          { name: "통장 사본", have: true },
        ],
      });
      seeded.db.policyGuideDoc.insert({ docKey: "bizReg", state: "asked", updatedBy: "박컨설" });
      return seeded;
    },
    { action: "link-outcome", outcomeId: "o1" },
    ["journeys", "outcomes", "docs", "companies"],
  ],
];

describe("저장한 것을 되돌리면 저장 전과 같다", () => {
  it.each(CASES)("%s", async (_name, seed, action, moved) => {
    const { before, after, restored, saved, undone } = await roundTrip(seed(), action);

    for (const name of moved) expect(after[name]).not.toEqual(before[name]);
    expect(restored).toEqual(before);
    expect(saved.outcomeIds).toEqual(["o1"]);
    expect(undone.outcomeIds).toEqual(["o1"]);
  });
});

describe("「정책별 고객사」 화면에도 남는 표시", () => {
  const answer = (over: Partial<Extract<JourneyAction, { action: "decide" }>>): JourneyAction => ({
    action: "decide",
    decision: "go",
    dismissReason: null,
    followUpAt: null,
    memo: "",
    ...over,
  });
  const exclude = answer({ decision: "exclude", dismissReason: "자격이 안 됨" });
  const lost = result({ result: "rejected", reason: { category: "docs", said: "", channel: null } });
  const refused = { status: 403, code: "EDIT_FORBIDDEN" };

  type Mark = Parameters<JourneyContext["may"]["mark"]>[0];
  const without = (...marks: Mark[]) => ({ mark: (mark: Mark) => !marks.includes(mark) });

  const CHANGES: Array<[string, Mark, () => World, JourneyAction[], JourneyAction]> = [
    ["신청하기로 함", "progress", () => world(GUIDED), [], answer({})],
    ["신청하기로 했다가 신청 안 함", "progress", () => world(ANSWERED), [], exclude],
    ["신청 안 함", "dismiss", () => world(GUIDED), [], exclude],
    ["신청 안 함으로 끝낸 건 다시 열기", "dismiss", () => world(GUIDED), [exclude], { action: "reopen" }],
    ["앞 단계로 되돌리기", "progress", () => world(ANSWERED), [], { action: "rewind", to: "guided" }],
    ["다시 도전", "progress", applied, [lost], { action: "retry", reason: "서류를 갖췄다" }],
  ];

  it.each(CHANGES)("%s — 그 화면을 고칠 권한이 없으면 저장하지 않는다", async (_name, mark, seed, first, action) => {
    const seeded = seed();
    for (const one of first) await seeded.save(one);
    const journeys = structuredClone(seeded.db.consultingPolicyJourney.rows);

    await expect(seeded.save(action, without(mark))).rejects.toMatchObject(refused);
    expect(seeded.db.consultingPolicyJourney.rows).toEqual(journeys);
  });

  it.each([
    ["신청하기로 함", "progress", answer({})],
    ["신청 안 함", "dismiss", exclude],
  ] as const)("「%s」을 되돌리는 것도 같다", async (_name, mark, action) => {
    const seeded = world(GUIDED);
    const { eventIds } = await seeded.save(action);

    await expect(seeded.save({ action: "undo", eventId: eventIds[0] }, without(mark))).rejects.toMatchObject(refused);
  });

  it.each<[string, (seeded: World) => void, JourneyAction]>([
    ["성과 줄 잇기", (seeded) => void seeded.db.customerOutcome.insert({ bucketKey: null, bucketAttempt: null }), { action: "link-outcome", outcomeId: "o1" }],
    ["다시 열기", () => {}, { action: "reopen" }],
  ])("신청 안 함으로 끝낸 건을 %s로 연 것을 되돌리려면 목록 빼기 표시를 바꿀 수 있어야 한다", async (_name, prepare, action) => {
    // 가짜 DB 는 거절해도 쓴 것을 물리지 않아, 거절과 성공을 따로 만든다.
    const undoing = async (may: Partial<JourneyContext["may"]>) => {
      const seeded = world(GUIDED);
      await seeded.save(exclude);
      prepare(seeded);
      const { eventIds } = await seeded.save(action);
      const journeys = structuredClone(seeded.db.consultingPolicyJourney.rows);
      return { seeded, journeys, undo: () => seeded.save({ action: "undo", eventId: eventIds[0] }, may) };
    };

    const locked = await undoing(without("dismiss"));
    await expect(locked.undo()).rejects.toMatchObject(refused);
    expect(locked.seeded.db.consultingPolicyJourney.rows).toEqual(locked.journeys);

    const open = await undoing(without("progress"));
    await open.undo();
    expect(open.seeded.db.policyDeadlineDismiss.rows).toHaveLength(1);
  });

  it("되돌린 저장은 함께 고친 줄이 없고 다음 되돌리기 후보로 새지 않는다", async () => {
    const seeded = world(GUIDED);
    const { eventIds } = await seeded.save(exclude);
    const undone = await seeded.save({ action: "undo", eventId: eventIds[0] });
    const log = await seeded.db.consultingPolicyJourneyEvent.findMany({ where: { customerKey: { in: [KEY] }, journeyId: "j1", bucketKey: "B1" } });

    expect(savedAlongOf(log.find((event) => event.id === undone.eventIds[0])!)?.sides).toEqual([]);
    expect(liveEvents(log)).toEqual([]);
    for (const eventId of [eventIds[0], undone.eventIds[0]]) {
      await expect(seeded.save({ action: "undo", eventId })).rejects.toMatchObject({ status: 409 });
    }
    expect(seeded.db.policyDeadlineDismiss.rows).toEqual([]);
  });

  it("그 화면의 표시를 바꾸지 않는 저장은 권한을 묻지 않는다", async () => {
    const seeded = world(GUIDED);
    const locked = without("progress", "dismiss");
    const { eventIds } = await seeded.save(answer({ decision: "hold" }), locked);
    await seeded.save({ action: "undo", eventId: eventIds[0] }, locked);
    await seeded.save({ action: "later", kind: "delay", followUpAt: new Date("2026-12-29T00:00:00.000Z"), why: null, memo: "" }, locked);

    expect(seeded.db.policyDeadlineDismiss.rows).toEqual([]);
  });
});

describe("기록 줄에 남는 근거", () => {
  it("신청함은 붙인 파일 번호와 접수 번호를 그 저장에 함께 적는다", async () => {
    const seeded = world(ANSWERED);

    await seeded.save(apply);
    const log = await seeded.db.consultingPolicyJourneyEvent.findMany({ where: { customerKey: { in: [KEY] }, journeyId: "j1", bucketKey: "B1" } });

    expect(log.map((row) => savedAlongOf(row)?.basis)).toEqual([{ files: [RECEIPT.id], receiptNo: "A-100" }]);
  });
});
