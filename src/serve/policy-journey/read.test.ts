import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { JourneyCaseRow, ReviewRow } from "./action-types";
import { NEW_FIELDS } from "./fields";
import { readJourneys, type JourneyViewDb, type JourneyViewRequest } from "./read";

const KEY = "b:1234567890";
const NOW = new Date("2026-03-10T03:00:00Z");
const TODAY = new Date("2026-03-10T01:00:00Z");
const BEFORE = new Date("2026-03-02T01:00:00Z");

const journey = (bucketKey: string, over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: `j-${bucketKey}`,
  customerKey: KEY,
  ownerName: "",
  bucketKey,
  version: 1,
  title: `${bucketKey} 지원`,
  agency: "진흥원",
  applyEnd: null,
  firstSeenAt: BEFORE,
  goneAt: null,
  suggestDismissed: "",
  ...over,
});

const outcome = (id: string, over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id,
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "policy",
  policyName: "가 지원",
  stage: "applied",
  appliedAt: "2026-03-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: BEFORE,
  updatedAt: BEFORE,
  createdByName: "김담당",
  createdApp: "erp",
  updatedByName: "김담당",
  updatedApp: "erp",
  version: 1,
  deletedAt: null,
  history: [],
  bucketKey: null,
  bucketAttempt: null,
  ...over,
});

type EventRow = Awaited<ReturnType<JourneyViewDb["consultingPolicyJourneyEvent"]["findMany"]>>[number];

let eventNo = 0;
function event(journeyId: string, action: string, version: number, over: Partial<EventRow> = {}): EventRow {
  eventNo += 1;
  return {
    id: `e${eventNo}`,
    journeyId,
    bucketKey: journeyId.slice(2),
    attempt: 1,
    at: TODAY,
    seq: 0,
    action,
    fromStage: "found",
    toStage: "guided",
    decision: null,
    before: { saved: { version, company: 1, sides: [] } },
    via: "screen",
    byUserId: "u1",
    byName: "김담당",
    refKind: null,
    refId: null,
    memo: "",
    ...over,
  };
}

interface Tables {
  journeys?: JourneyCaseRow[];
  events?: EventRow[];
  reviews?: ReviewRow[];
  outcomes?: OutcomeStoredRow[];
  fundings?: { id: string; outcomeId: string | null; receiptNo: string }[];
  uploads?: { id: string; createdAt: Date }[];
  buckets?: { bucketKey: string; url: string }[];
  companies?: { customerKey: string; ownerName: string; version: number }[];
  audits?: Awaited<ReturnType<JourneyViewDb["auditLog"]["findMany"]>>;
}

function memory(tables: Tables) {
  const calls: string[] = [];
  const table = <Row, Args>(name: string, rows: Row[], keep: (row: Row, args: Args) => boolean) => ({
    findMany: async (args: Args) => {
      calls.push(name);
      return rows.filter((row) => keep(row, args));
    },
  });
  type ByKey = { where: { customerKey: { in: string[] } } };
  const byKey = (row: { customerKey: string }, args: ByKey) => args.where.customerKey.in.includes(row.customerKey);
  const db: JourneyViewDb = {
    consultingPolicyJourney: table("journey", tables.journeys ?? [], byKey),
    consultingPolicyJourneyEvent: table("event", tables.events ?? [], (row, args: { where: { journeyId: { in: string[] } } }) =>
      args.where.journeyId.in.includes(row.journeyId),
    ),
    consultingPolicyReview: table("review", tables.reviews ?? [], byKey),
    customerOutcome: table("outcome", tables.outcomes ?? [], (row, args: ByKey) => byKey(row, args) && row.deletedAt === null),
    consultingFunding: table("funding", tables.fundings ?? [], (row, args: { where: { outcomeId: { in: string[] } } }) =>
      args.where.outcomeId.in.includes(row.outcomeId ?? ""),
    ),
    upload: table("upload", tables.uploads ?? [], (row, args: { where: { id: { in: string[] } } }) => args.where.id.in.includes(row.id)),
    policyDeadlineBucket: table("bucket", tables.buckets ?? [], (row, args: { where: { bucketKey: { in: string[] } } }) =>
      args.where.bucketKey.in.includes(row.bucketKey),
    ),
    policyGuideCompany: table("company", tables.companies ?? [], byKey),
    auditLog: table("audit", tables.audits ?? [], () => true),
  };
  return { db, calls };
}

const request = (over: Partial<JourneyViewRequest> = {}): JourneyViewRequest => ({
  customer: { customerKey: KEY, aliases: [], companyName: "한빛테크" },
  now: NOW,
  seesMemo: true,
  savesOutcome: true,
  mayUseKind: () => true,
  calls: [],
  ...over,
});

const read = (tables: Tables, over: Partial<JourneyViewRequest> = {}) => readJourneys(memory(tables).db, request(over));
const rowsOf = async (tables: Tables, over: Partial<JourneyViewRequest> = {}) =>
  new Map((await read(tables, over)).rows.map((row) => [row.bucketKey, row]));

describe("정책 줄", () => {
  it("빠진 정책은 진행한 것만 남기고, 지연 · 급함 · 안내할 것 차례로 놓는다", async () => {
    const duty = { dutySince: BEFORE, dueAt: new Date("2026-03-20T00:00:00Z") };
    const view = await read({
      journeys: [
        journey("plain"),
        journey("duty", duty),
        journey("urgent", { ...duty, urgentSince: BEFORE }),
        journey("late", { dutySince: BEFORE, dueAt: BEFORE }),
        journey("gone", { goneAt: BEFORE }),
        journey("goneGo", { goneAt: BEFORE, stage: "decided", decision: "go", decidedAt: BEFORE }),
        journey("excluded", { stage: "decided", decision: "exclude", decidedAt: BEFORE }),
      ],
      buckets: [{ bucketKey: "plain", url: "https://example.com/plain" }],
    });

    expect(view.rows.map((row) => row.bucketKey)).toEqual(["late", "urgent", "duty", "excluded", "goneGo", "plain"]);
    expect(view.counts).toEqual({ fit: 4, duty: 3, overdue: 1 });
    expect(view.rows.map((row) => row.url)).toEqual(["", "", "", "", "", "https://example.com/plain"]);
  });

  it("안내 기한과 다시 확인할 날을 따로 싣는다", async () => {
    const followUpAt = new Date("2026-03-15T00:00:00Z");
    const rows = await rowsOf({
      journeys: [journey("both", { dutySince: BEFORE, dueAt: BEFORE, followUpAt }), journey("none")],
    });

    expect(rows.get("both")).toMatchObject({ dueAt: BEFORE, followUpAt, overdue: true });
    expect(rows.get("none")).toMatchObject({ dueAt: null, followUpAt: null });
  });

  it("전화번호 열쇠의 남의 상호 줄은 빼고, 옛 열쇠와 겹치면 본 열쇠 줄을 쓴다", async () => {
    const rows = await rowsOf(
      {
        journeys: [
          journey("shared", { customerKey: "p:01000000000", ownerName: "한빛테크", title: "옛 열쇠" }),
          journey("shared", { title: "본 열쇠" }),
          journey("other", { customerKey: "p:01000000000", ownerName: "다른상사" }),
        ],
      },
      { customer: { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" } },
    );

    expect([...rows.values()].map((row) => row.title)).toEqual(["본 열쇠"]);
  });
});

describe("오늘 끝 · 막힌 까닭", () => {
  it("오늘 이동을 저장한 건만 마쳤다", async () => {
    const before = { saved: { version: 3, company: 1, sides: [] } };
    const undone = event("j-undone", "guide", 2, { id: "made" });
    const rows = await rowsOf({
      journeys: ["moved", "delay", "stuck", "old", "undone", "rewound", "linked"].map((key) => journey(key)),
      events: [
        event("j-moved", "guide", 2),
        event("j-moved", "link", 2, { before: null }),
        event("j-delay", "delay", 2),
        event("j-stuck", "stuck", 2),
        event("j-old", "guide", 2, { at: BEFORE }),
        undone,
        event("j-undone", "undo", 3, { refKind: "event", refId: "made" }),
        event("j-rewound", "rewind", 3, { before }),
        event("j-rewound", "guide", 2),
        event("j-linked", "link", 2, { before: null }),
      ],
    });

    expect([...rows.values()].filter((row) => row.doneToday).map((row) => row.bucketKey)).toEqual(["moved"]);
  });

  it("마지막 이동이 막힘이면 막힌 날과 까닭을 싣고, 덧붙인 글은 볼 수 있는 사람에게만 준다", async () => {
    const tables: Tables = {
      journeys: [journey("stuck"), journey("bare"), journey("moved")],
      events: [
        event("j-stuck", "stuck", 2, { at: BEFORE, memo: "서류를 기다리는 중\n사업계획서를 받기로 함\n다음 주에 확인" }),
        event("j-bare", "stuck", 2, { at: BEFORE, memo: "기관 답을 기다리는 중" }),
        event("j-moved", "stuck", 2, { at: BEFORE, memo: "방법을 모르겠음" }),
        event("j-moved", "guide", 3),
      ],
    };

    const seen = await rowsOf(tables);
    expect(seen.get("stuck")?.stuck).toEqual({ on: "2026-03-02", why: "서류를 기다리는 중", memo: "사업계획서를 받기로 함\n다음 주에 확인" });
    expect(seen.get("bare")?.stuck).toEqual({ on: "2026-03-02", why: "기관 답을 기다리는 중", memo: "" });
    expect(seen.get("moved")?.stuck).toBeNull();
    expect((await rowsOf(tables, { seesMemo: false })).get("stuck")?.stuck).toStrictEqual({ on: "2026-03-02", why: "서류를 기다리는 중" });
  });

  it("덧붙인 글을 볼 수 없는 사람에게는 고객 말과 까닭 칸을 아예 싣지 않는다", async () => {
    const tables = { journeys: [journey("one", { guidedQuote: "사정이 어렵다고 함", decisionReason: "대출이 많음", closedNote: "기관이 한 말" })] };
    expect((await rowsOf(tables)).get("one")).toMatchObject({ guidedQuote: "사정이 어렵다고 함", decisionReason: "대출이 많음", closedNote: "기관이 한 말" });
    const row = (await rowsOf(tables, { seesMemo: false })).get("one")!;
    for (const field of ["guidedQuote", "decisionReason", "closedNote"]) expect(row).not.toHaveProperty(field);
  });

  it("볼 수 없는 종류의 신청 기록은 줄에도, 이을 신청에도 없다", async () => {
    const tables = {
      journeys: [journey("one", { stage: "applied", appliedAt: BEFORE })],
      outcomes: [outcome("o-cert", { bucketKey: "one", bucketAttempt: 1, kind: "cert" }), outcome("o-loose", { kind: "cert" })],
    };
    const all = await read(tables);
    expect([all.rows[0]?.outcome?.id, all.unlinked.map((one) => one.id)]).toEqual(["o-cert", ["o-loose"]]);
    const hidden = await read(tables, { mayUseKind: (kind) => kind !== "cert" });
    expect([hidden.rows[0]?.outcome, hidden.unlinked]).toEqual([null, []]);
  });

  it("도전 번호가 빈 옛 신청 기록은 첫 도전의 것이다", async () => {
    const seen = await rowsOf({
      journeys: [journey("one", { stage: "applied", appliedAt: BEFORE })],
      outcomes: [outcome("o-old", { bucketKey: "one", bucketAttempt: null })],
    });
    expect(seen.get("one")?.outcome?.id).toBe("o-old");
  });

  it("마지막 이동이 전화를 안 받음이면 그 날을 싣는다", async () => {
    const rows = await rowsOf({
      journeys: [journey("missed"), journey("moved")],
      events: [event("j-missed", "missed", 2, { at: BEFORE }), event("j-moved", "missed", 2, { at: BEFORE }), event("j-moved", "guide", 3)],
    });
    expect([rows.get("missed")?.missedOn, rows.get("moved")?.missedOn]).toEqual(["2026-03-02", null]);
  });
});

describe("성과 줄 · 돌아보기", () => {
  it("이번 도전의 성과 줄과 근거를 싣는다", async () => {
    const applied = { stage: "applied", appliedAt: BEFORE };
    const rows = await rowsOf({
      journeys: [
        journey("file", { ...applied, appliedRef: "upload-0001" }),
        journey("bare", applied),
        journey("again", { attempt: 2 }),
        journey("funded", { ...applied, appliedRef: "funding:f1" }),
      ],
      outcomes: [
        outcome("o-file", { bucketKey: "file", bucketAttempt: 1, files: [{ id: "upload-0001", name: "접수증.pdf" }] }),
        outcome("o-bare", { bucketKey: "bare", bucketAttempt: 1 }),
        outcome("o-first", { bucketKey: "again", bucketAttempt: 1 }),
        outcome("o-funded", { bucketKey: "funded", bucketAttempt: 1 }),
      ],
      fundings: [{ id: "f1", outcomeId: "o-funded", receiptNo: "2026-001" }],
    });

    expect(rows.get("file")?.outcome).toMatchObject({ id: "o-file", fileCount: 1, proof: "접수증.pdf", needsProof: false });
    expect(rows.get("bare")?.outcome).toMatchObject({ id: "o-bare", fileCount: 0, proof: null, needsProof: true });
    expect(rows.get("again")?.outcome).toBeNull();
    expect(rows.get("funded")?.outcome).toMatchObject({ fileCount: 0, proof: "2026-001", needsProof: false });
  });

  it("이번 도전의 돌아보기만 적었다고 본다", async () => {
    const review = (bucketKey: string, attempt: number): ReviewRow => ({
      id: `r-${bucketKey}`,
      customerKey: KEY,
      ownerName: "",
      bucketKey,
      attempt,
      outcomeId: null,
      blockerKinds: [],
      blockerNote: "",
      solvedNote: "",
      tip: "요령",
      authorId: "u1",
      authorName: "김담당",
      version: 4,
      updatedAt: BEFORE,
    });
    const rows = await rowsOf({
      journeys: [journey("done"), journey("again", { attempt: 2 })],
      reviews: [review("done", 1), review("again", 1)],
    });

    expect(rows.get("done")?.review).toEqual({ has: true, version: 4 });
    expect(rows.get("again")?.review).toBeNull();
  });
});

describe("잇기 물음", () => {
  const journeys = [journey("one", { title: "가 지원" }), journey("twinA", { title: "나 지원" }), journey("twinB", { title: "나지원" })];
  const outcomes = [
    outcome("o-late", { appliedAt: "2026-03-05" }),
    outcome("o-early", { policyName: "가지원", appliedAt: "2026-03-01" }),
    outcome("o-twin", { policyName: "나 지원" }),
    outcome("o-none", { policyName: "다 지원", appliedAt: null }),
  ];

  it("이름이 한 정책과만 맞으면 신청일이 빠른 것부터 묻고, 나머지는 안 이은 목록에 둔다", async () => {
    const view = await read({ journeys, outcomes });

    expect(view.rows.map((row) => [row.bucketKey, row.suggestion?.key ?? null])).toEqual([
      ["one", "outcome:o-early"],
      ["twinA", null],
      ["twinB", null],
    ]);
    expect(view.rows[0].suggestion).toEqual({
      kind: "link",
      key: "outcome:o-early",
      outcomeId: "o-early",
      appliedAt: "2026-03-01",
      stage: "applied",
      byName: "김담당",
      app: "erp",
      source: "manual",
    });
    expect(view.unlinked.map((one) => one.id)).toEqual(["o-late", "o-twin", "o-early", "o-none"]);
  });

  it("닫은 물음은 건너뛰고, 성과를 저장할 수 없는 사람에게는 묻지 않는다", async () => {
    const closed = { journeys: [journey("one", { title: "가 지원", suggestDismissed: "outcome:o-early" })], outcomes };
    expect((await rowsOf(closed)).get("one")?.suggestion).toMatchObject({ key: "outcome:o-late" });
    expect((await rowsOf({ journeys, outcomes }, { savesOutcome: false })).get("one")?.suggestion).toBeNull();
  });

  it("안 이은 목록은 이 고객의 살아 있는 신청을 20줄까지 준다", async () => {
    const many = Array.from({ length: 22 }, (_, index) => outcome(`o${index}`, { appliedAt: `2026-02-${String(index + 1).padStart(2, "0")}` }));
    const view = await read(
      {
        outcomes: [
          ...many,
          outcome("deleted", { deletedAt: BEFORE }),
          outcome("linked", { bucketKey: "one", bucketAttempt: 1 }),
          outcome("other", { customerKey: "p:01000000000", companyName: "다른상사" }),
        ],
      },
      { customer: { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" } },
    );

    expect(view.unlinked).toHaveLength(20);
    expect(view.unlinked[0]).toEqual({
      id: "o21",
      policyName: "가 지원",
      appliedAt: "2026-02-22",
      stage: "applied",
      byName: "김담당",
      app: "erp",
      source: "manual",
      hasProof: false,
    });
  });
});

describe("선정 통보서 물음", () => {
  const files = [
    { id: "upload-0001", name: "접수증.pdf" },
    { id: "upload-0002", name: "통보서.pdf" },
  ];
  const hash = createHash("sha1").update("upload-0001|upload-0002").digest("hex");
  const tables = (over: Partial<JourneyCaseRow> = {}, secondAt = TODAY): Tables => ({
    journeys: [journey("one", { stage: "applied", appliedAt: BEFORE, appliedRef: "upload-0001", ...over })],
    outcomes: [outcome("o1", { bucketKey: "one", bucketAttempt: 1, files })],
    uploads: [
      { id: "upload-0001", createdAt: BEFORE },
      { id: "upload-0002", createdAt: secondAt },
    ],
  });
  const asked = async (input: Tables) => (await rowsOf(input)).get("one")?.suggestion;

  it("접수증보다 나중에 올린 파일이 있으면 묻는다", async () => {
    expect(await asked(tables())).toEqual({ kind: "evidence", key: `files:${hash}`, fileName: "통보서.pdf", uploadedOn: "2026-03-10" });
  });

  it("나중에 올린 파일이 없거나 물음을 닫았으면 묻지 않는다", async () => {
    expect(await asked(tables({}, BEFORE))).toBeNull();
    expect(await asked(tables({ suggestDismissed: `files:${hash}` }))).toBeNull();
    expect(await asked(tables({ stage: "closed", result: "approved", closedAt: TODAY }))).toBeNull();
  });
});

describe("고객 단위 값", () => {
  it("본 열쇠의 판 번호와 통화 네 건까지를 싣는다", async () => {
    const calls = [5, 4, 3, 2, 1].map((n) => ({ on: `2026-03-0${n}`, result: "통화함", line: `${n}` }));
    const view = await read({ companies: [{ customerKey: KEY, ownerName: "", version: 7 }] }, { calls });

    expect(view.companyVersion).toBe(7);
    expect(view.lastCalls).toEqual(calls.slice(0, 4));
    expect((await read({})).companyVersion).toBe(0);
  });

  it("지난 통화는 할 일에서 적은 연락과 합쳐 새것부터 네 건이고, 같은 날은 할 일의 연락이 앞이다", async () => {
    const audit = (id: string, day: string, said: string) => ({
      id,
      action: "consulting-duty-save",
      createdAt: new Date(`${day}T01:00:00Z`),
      metadata: { customerKey: KEY, ownerName: "", said },
    });
    const call = (day: number) => ({ on: `2026-03-0${day}`, result: "통화함", line: `통화 ${day}일` });
    const calls = [call(8), call(6), call(4), call(2)];
    const audits = [audit("a1", "2026-03-06", "할 일 6일"), audit("a2", "2026-03-09", "할 일 9일")];
    const shown = async (seesMemo: boolean) => (await read({ audits }, { calls, seesMemo })).lastCalls.map((one) => one.line);

    expect(await shown(true)).toEqual(["할 일 9일", "통화 8일", "할 일 6일", "통화 6일"]);
    expect(await shown(false)).toEqual(["", "통화 8일", "", "통화 6일"]);
  });

  it("정책이 늘어도 질의 수는 같다", async () => {
    const countOf = async (size: number) => {
      const keys = Array.from({ length: size }, (_, index) => `p${index}`);
      const { db, calls } = memory({
        journeys: keys.map((key) => journey(key, { stage: "applied", appliedAt: BEFORE })),
        events: keys.map((key) => event(`j-${key}`, "apply", 2)),
        outcomes: keys.map((key) => outcome(`o-${key}`, { bucketKey: key, bucketAttempt: 1 })),
      });
      await readJourneys(db, request());
      return calls.length;
    };

    expect(await countOf(12)).toBe(await countOf(1));
  });
});
