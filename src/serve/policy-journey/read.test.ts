import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { JourneyCaseRow, ReviewRow } from "./action-types";
import { NEW_FIELDS } from "./fields";
import type { ProductRecord } from "./product";
import { productDb, productRecord } from "./product.fixture";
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
  products?: ProductRecord[];
  companies?: { customerKey: string; ownerName: string; version: number }[];
  audits?: Awaited<ReturnType<JourneyViewDb["auditLog"]["findMany"]>>;
  failures?: Awaited<ReturnType<JourneyViewDb["customerOutcomeFailure"]["findMany"]>>;
  readings?: SaidReading[];
  promises?: SaidPromise[];
}

type SaidReading = Awaited<ReturnType<JourneyViewDb["consultingCallReading"]["findMany"]>>[number];
type SaidPromise = Awaited<ReturnType<JourneyViewDb["consultingPromise"]["findMany"]>>[number];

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
    ...productDb(tables.products),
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
    customerOutcomeFailure: table("failure", tables.failures ?? [], (row, args: { where: { outcomeId: { in: string[] } } }) =>
      args.where.outcomeId.in.includes(row.outcomeId),
    ),
    consultingCallReading: table("reading", tables.readings ?? [], byKey),
    consultingPromise: table("promise", tables.promises ?? [], byKey),
  };
  return { db, calls };
}

const request = (over: Partial<JourneyViewRequest> = {}): JourneyViewRequest => ({
  customer: { customerKey: KEY, aliases: [], companyName: "한빛테크" },
  now: NOW,
  seesMemo: true,
  saves: true,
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

  it("상품 줄의 안내 주소는 판정표에서 읽는다", async () => {
    const rows = await rowsOf({ journeys: [journey("canon:kodit-startup"), journey("canon:gone")], products: [productRecord({ customerKey: KEY })] });
    expect(rows.get("canon:kodit-startup")?.url).toBe("https://example.org/startup");
    expect(rows.get("canon:gone")?.url).toBe("");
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

  it("접수증과 접수 번호가 다 있으면 둘 다 싣고, 덧붙인 글을 볼 수 없는 사람에게는 번호를 따로 싣지 않는다", async () => {
    const tables = {
      journeys: [journey("both", { stage: "applied", appliedAt: BEFORE, appliedRef: "upload-0001" })],
      outcomes: [outcome("o-both", { bucketKey: "both", bucketAttempt: 1, files: [{ id: "upload-0001", name: "접수증.pdf" }] })],
      fundings: [{ id: "f1", outcomeId: "o-both", receiptNo: " 2026-001 " }],
    };

    expect((await rowsOf(tables)).get("both")?.outcome).toMatchObject({ proof: "접수증.pdf", receiptNo: "2026-001" });
    const hidden = (await rowsOf(tables, { seesMemo: false })).get("both")?.outcome;
    expect(hidden).toMatchObject({ proof: null, needsProof: false });
    expect(hidden).not.toHaveProperty("receiptNo");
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

    expect(rows.get("done")?.review).toEqual({ version: 4, blockerKinds: [], blockerNote: "", solvedNote: "", tip: "요령" });
    expect(rows.get("again")?.review).toBeNull();
  });

  it("돌아보기의 적은 글은 볼 수 있는 사람에게만 싣고, 걸림돌은 글자만 싣는다", async () => {
    const tables = {
      journeys: [journey("done")],
      reviews: [
        {
          id: "r1",
          customerKey: KEY,
          ownerName: "",
          bucketKey: "done",
          attempt: 1,
          outcomeId: null,
          blockerKinds: ["docs", 3, null],
          blockerNote: "서류가 늦음",
          solvedNote: "다시 요청",
          tip: "미리 받기",
          authorId: "u1",
          authorName: "김담당",
          version: 2,
          updatedAt: BEFORE,
        },
      ],
    };

    expect((await rowsOf(tables)).get("done")?.review).toStrictEqual({
      version: 2,
      blockerKinds: ["docs"],
      blockerNote: "서류가 늦음",
      solvedNote: "다시 요청",
      tip: "미리 받기",
    });
    expect((await rowsOf(tables, { seesMemo: false })).get("done")?.review).toStrictEqual({ version: 2, blockerKinds: ["docs"] });
  });

  it("성과 줄의 종류 · 정책 이름 · 파일 · 안 된 이유를 싣고, 파일 이름과 기관 말은 볼 수 있는 사람에게만 준다", async () => {
    const tables: Tables = {
      journeys: [journey("one", { stage: "closed", result: "rejected", appliedAt: BEFORE, closedAt: TODAY })],
      outcomes: [
        outcome("o1", {
          bucketKey: "one",
          bucketAttempt: 1,
          kind: "cert",
          policyName: "인증 지원",
          stage: "failed",
          failedAt: "2026-03-10",
          files: [{ id: "upload-0001", name: "접수증.pdf" }],
        }),
      ],
      failures: [
        { outcomeId: "o1", category: "docs", said: "서류가 모자랍니다" },
        { outcomeId: "other", category: "gaveup", said: "남의 말" },
      ],
    };

    expect((await rowsOf(tables)).get("one")?.outcome).toMatchObject({
      kind: "cert",
      policyName: "인증 지원",
      fileCount: 1,
      files: [{ id: "upload-0001", name: "접수증.pdf" }],
      failure: { category: "docs", said: "서류가 모자랍니다" },
    });
    const hidden = (await rowsOf(tables, { seesMemo: false })).get("one")!.outcome!;
    expect(hidden.failure).toStrictEqual({ category: "docs" });
    expect(hidden).not.toHaveProperty("files");
  });

  it("안 된 이유를 적지 않은 성과 줄은 이유가 없다", async () => {
    const rows = await rowsOf({ journeys: [journey("one", { stage: "applied", appliedAt: BEFORE })], outcomes: [outcome("o1", { bucketKey: "one", bucketAttempt: 1 })] });

    expect(rows.get("one")?.outcome?.failure).toBeNull();
  });

  it("성과를 저장할 수 있는지를 그대로 싣는다", async () => {
    expect([(await read({})).savesOutcome, (await read({}, { savesOutcome: false })).savesOutcome]).toEqual([true, false]);
  });

  it("볼 수만 있으면 성과도 저장할 수 없다", async () => {
    const { saves, savesOutcome } = await read({}, { saves: false });

    expect({ saves, savesOutcome }).toEqual({ saves: false, savesOutcome: false });
  });
});

describe("통화에서 고객이 한 말", () => {
  const GUIDE_AT = new Date("2026-03-03T00:00:00Z");
  const MINE = "서류는 제가 준비해 보겠습니다";
  const mine = (quote = MINE, speaker = "B") => ({ policyName: "one 지원", state: "planned", quote, speaker });
  const call = (over: Partial<SaidReading> = {}): SaidReading => ({
    id: "r1",
    sourceKind: "tiro",
    sourceId: "s1",
    customerKey: KEY,
    calledOn: "2026-03-05",
    calledAt: new Date("2026-03-05T01:00:00Z"),
    status: "done",
    names: [{ name: "one 지원" }],
    stages: [mine()],
    riskSpeaker: "",
    createdAt: new Date("2026-03-05T02:00:00Z"),
    ...over,
  });
  const promise = (by: string, speaker: string, quote: string, over: Partial<SaidPromise> = {}): SaidPromise => ({
    customerKey: KEY,
    sourceKind: "tiro",
    sourceId: "s1",
    by,
    speaker,
    quote,
    ...over,
  });
  const customer = promise("customer", "B", "내일까지 서류 보내드릴게요");
  const staff = promise("staff", "A", "제가 확인해서 연락드리겠습니다");
  const tables = (over: Tables = {}): Tables => ({
    journeys: [journey("one", { stage: "guided", guidedAt: GUIDE_AT }), journey("two", { stage: "guided", guidedAt: GUIDE_AT })],
    readings: [call()],
    promises: [customer, staff],
    ...over,
  });
  const said = async (input: Tables, over: Partial<JourneyViewRequest> = {}) => (await rowsOf(input, over)).get("one")?.said;

  it("안내한 뒤의 통화에서 이 정책 하나를 두고 고객이 한 말을 싣는다", async () => {
    expect(await said(tables())).toEqual({ on: "2026-03-05", quote: MINE });
    expect(await said(tables({ readings: [call({ sourceKind: "channeltalk" })], promises: [{ ...customer, sourceKind: "channeltalk" }] }))).toEqual({
      on: "2026-03-05",
      quote: MINE,
    });
  });

  it("가장 새 통화의 것을 싣고, 새 통화가 맞지 않으면 그 앞 것을 싣는다", async () => {
    const newer = (over: Partial<SaidReading> = {}) =>
      call({ id: "r2", calledOn: "2026-03-07", calledAt: new Date("2026-03-07T01:00:00Z"), stages: [mine("그다음 주에 다시 말씀드릴게요")], ...over });

    expect(await said(tables({ readings: [call(), newer()] }))).toEqual({ on: "2026-03-07", quote: "그다음 주에 다시 말씀드릴게요" });
    expect(await said(tables({ readings: [newer({ stages: [mine("담당자 말", "A")] }), call()] }))).toEqual({ on: "2026-03-05", quote: MINE });
  });

  const MISSES: Array<[string, Tables]> = [
    ["다른 정책도 나온 통화", { readings: [call({ names: [{ name: "one 지원" }, { name: "two 지원" }] })] }],
    ["담당자가 한 말", { readings: [call({ stages: [mine(MINE, "A")] })] }],
    ["이름표가 겹친다", { promises: [customer, staff, promise("staff", "B", "제가 바로 챙겨 보내드리겠습니다")] }],
    ["빈 이름표", { readings: [call({ stages: [mine(MINE, "")] })], promises: [promise("customer", "", "내일까지 서류 보내드릴게요")] }],
    ["누가 한 약속인지 흐리면 이름표로 치지 않는다", { promises: [promise("customer", "B", "서류 보내주시면 확인할게요")] }],
    ["다른 통화의 약속", { promises: [{ ...customer, sourceId: "s9" }] }],
    ["약속이 없다", { promises: [] }],
    ["메일", { readings: [call({ sourceKind: "email" })], promises: [{ ...customer, sourceKind: "email" }] }],
    ["못 읽은 통화", { readings: [call({ status: "failed" })] }],
    ["남의 고객 통화", { readings: [call({ customerKey: "b:9999999999" })], promises: [{ ...customer, customerKey: "b:9999999999" }] }],
    ["안내 전 통화", { readings: [call({ calledAt: new Date("2026-03-01T01:00:00Z") })] }],
    ["안내한 적이 없다", { journeys: [journey("one")] }],
    ["이 정책의 대목이 없다", { readings: [call({ stages: [{ policyName: "two 지원", quote: MINE, speaker: "B" }] })] }],
  ];

  it.each(MISSES)("%s — 모르면 싣지 않는다", async (_name, over) => {
    expect(await said(tables(over))).toBeNull();
  });

  it("전화번호 열쇠로만 적힌 통화는 본 열쇠여도 싣지 않는다", async () => {
    const PHONE = "p:01000000000";
    const byPhone = {
      journeys: [journey("one", { customerKey: PHONE, ownerName: "한빛테크", stage: "guided", guidedAt: GUIDE_AT })],
      readings: [call({ customerKey: PHONE })],
      promises: [{ ...customer, customerKey: PHONE }],
    };

    expect(await said(byPhone, { customer: { customerKey: PHONE, aliases: [], companyName: "한빛테크" } })).toBeNull();
  });

  it("위험한 말을 한 쪽은 12월 24일 새벽 2시 뒤에 만든 읽기만 믿는다", async () => {
    const risk = (createdAt: string) => tables({ readings: [call({ riskSpeaker: "B", createdAt: new Date(createdAt) })], promises: [] });

    expect(await said(risk("2026-12-24T02:00:01+09:00"))).toEqual({ on: "2026-03-05", quote: MINE });
    expect(await said(risk("2026-12-24T01:59:59+09:00"))).toBeNull();
  });

  it("안내 기록에 적은 인용은 쓰지 않는다", async () => {
    const guided = journey("one", { stage: "guided", guidedAt: GUIDE_AT, guidedQuote: "안내 때 적은 말" });

    expect(await said({ journeys: [guided] })).toBeNull();
  });

  it("볼 수 없는 사람에게는 고객 말 · 파일 이름 · 적은 글이 답에 하나도 없다", async () => {
    const input = tables({
      journeys: [journey("one", { stage: "guided", guidedAt: GUIDE_AT, guidedQuote: "안내 인용", decisionReason: "까닭 글", closedNote: "기관 말" })],
      outcomes: [outcome("o1", { bucketKey: "one", bucketAttempt: 1, files: [{ id: "upload-0001", name: "비밀 서류.pdf" }] })],
      failures: [{ outcomeId: "o1", category: "docs", said: "기관이 한 긴 말" }],
      reviews: [
        {
          id: "r1",
          customerKey: KEY,
          ownerName: "",
          bucketKey: "one",
          attempt: 1,
          outcomeId: null,
          blockerKinds: ["docs"],
          blockerNote: "걸림돌 글",
          solvedNote: "푼 글",
          tip: "요령 글",
          authorId: "u1",
          authorName: "김담당",
          version: 1,
          updatedAt: BEFORE,
        },
      ],
    });
    const texts = [MINE, "안내 인용", "까닭 글", "기관 말", "비밀 서류", "기관이 한 긴 말", "걸림돌 글", "푼 글", "요령 글"];
    const shown = async (seesMemo: boolean) => JSON.stringify(await read(input, { seesMemo, savesOutcome: false }));

    const open = await shown(true);
    expect(texts.filter((text) => open.includes(text))).toEqual(texts);
    const closed = await shown(false);
    expect(texts.filter((text) => closed.includes(text))).toEqual([]);
  });

  it.each([
    ["접수증 파일", "upload-0001", "비밀 접수증.pdf"],
    ["접수 번호", "funding:f1", "2026-001"],
  ])("신청 근거가 %s 여도 볼 수 없는 사람에게는 가지 않는다", async (_name, appliedRef, text) => {
    const input: Tables = {
      journeys: [journey("one", { stage: "applied", appliedAt: BEFORE, appliedRef })],
      outcomes: [
        outcome("o1", {
          bucketKey: "one",
          bucketAttempt: 1,
          files: [
            { id: "upload-0001", name: "비밀 접수증.pdf" },
            { id: "upload-0002", name: "비밀 통보서.pdf" },
          ],
        }),
      ],
      fundings: [{ id: "f1", outcomeId: "o1", receiptNo: "2026-001" }],
      uploads: [
        { id: "upload-0001", createdAt: BEFORE },
        { id: "upload-0002", createdAt: TODAY },
      ],
    };

    const seen = (await rowsOf(input)).get("one");
    expect([seen?.outcome?.proof, seen?.appliedRef]).toEqual([text, appliedRef]);
    const hidden = JSON.stringify(await read(input, { seesMemo: false }));
    expect(["비밀", "2026-001", appliedRef].filter((word) => hidden.includes(word))).toEqual([]);
  });

  it("볼 수 없는 종류의 성과 줄이면 신청 근거도 싣지 않는다", async () => {
    const input: Tables = {
      journeys: [journey("one", { stage: "applied", appliedAt: BEFORE, appliedRef: "upload-0001" })],
      outcomes: [outcome("o1", { bucketKey: "one", bucketAttempt: 1, files: [{ id: "upload-0001", name: "접수증.pdf" }] })],
    };
    expect((await rowsOf(input, { mayUseKind: () => false })).get("one")).toMatchObject({ outcome: null, appliedRef: "" });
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
      outcome: { id: "o-early", policyName: "가지원", appliedAt: "2026-03-01", byName: "김담당", app: "erp", source: "manual", card: false, proof: null, ended: null },
    });
    expect(view.unlinked.map((one) => one.id)).toEqual(["o-late", "o-twin", "o-early", "o-none"]);
  });

  it("닫은 물음은 건너뛰고, 성과를 저장할 수 없는 사람에게는 묻지 않는다", async () => {
    const closed = { journeys: [journey("one", { title: "가 지원", suggestDismissed: "outcome:o-early" })], outcomes };
    expect((await rowsOf(closed)).get("one")?.suggestion).toMatchObject({ key: "outcome:o-late" });
    expect((await rowsOf({ journeys, outcomes }, { savesOutcome: false })).get("one")?.suggestion).toBeNull();
  });

  it("신청 기록의 글을 볼 수 없는 사람에게는 물음도 안 이은 목록도 없다", async () => {
    const view = await read({ journeys, outcomes }, { seesMemo: false });
    expect([view.rows.map((row) => row.suggestion), view.unlinked]).toEqual([[null, null, null], []]);
  });

  it("정책 이름이 빈 기록은 이름이 빈 정책에 묻지 않는다", async () => {
    const rows = await rowsOf({ journeys: [journey("one", { title: " " })], outcomes: [outcome("o1", { policyName: "" })] });
    expect(rows.get("one")?.suggestion).toBeNull();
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
      byName: "김담당",
      app: "erp",
      source: "manual",
      card: false,
      proof: null,
      ended: null,
    });
  });

  const lost = { stage: "closed", result: "rejected", appliedAt: new Date("2026-02-10T00:00:00Z"), closedAt: new Date("2026-03-01T03:00:00Z") };
  it.each([
    ["신청 안 함으로 끝낸 건에는 묻는다", { stage: "decided", decision: "exclude" }, "2026-03-05", true],
    ["선정된 건에는 묻지 않는다", { ...lost, result: "approved" }, "2026-03-05", false],
    ["탈락한 날보다 뒤에 신청했으면 묻는다", lost, "2026-03-02", true],
    ["탈락한 그날 신청한 기록은 묻지 않는다", lost, "2026-03-01", false],
    ["탈락하기 전에 신청한 기록은 묻지 않는다", lost, "2026-02-10", false],
    ["신청한 날을 모르면 탈락한 건에는 묻지 않는다", lost, null, false],
  ])("%s", async (_name, over, appliedAt, asked) => {
    const rows = await rowsOf({ journeys: [journey("one", { title: "가 지원", ...over })], outcomes: [outcome("o1", { appliedAt })] });
    expect(rows.get("one")?.suggestion?.key ?? null).toBe(asked ? "outcome:o1" : null);
  });

  it("같은 이름의 정책이 둘이면 하나가 끝났어도 묻지 않는다", async () => {
    const twins = [journey("twinA", { title: "나 지원", ...lost, result: "approved" }), journey("twinB", { title: "나지원" })];
    const rows = await rowsOf({ journeys: twins, outcomes: [outcome("o1", { policyName: "나 지원", appliedAt: "2026-03-05" })] });
    expect([...rows.values()].map((row) => row.suggestion)).toEqual([null, null]);
  });

  it("같은 이름의 정책이 목록에서 빠졌어도 어느 쪽 신청인지 몰라 묻지 않는다", async () => {
    const twins = [journey("twinA", { title: "나 지원" }), journey("twinB", { title: "나지원", goneAt: BEFORE })];
    const rows = await rowsOf({ journeys: twins, outcomes: [outcome("o1", { policyName: "나 지원" })] });
    expect([...rows].map(([key, row]) => [key, row.suggestion])).toEqual([["twinA", null]]);
  });

  it("이번 도전에 이은 신청이 있으면 묻지 않는다. 탈락한 뒤에 새로 신청한 기록은 묻는다", async () => {
    const linked = outcome("o-linked", { bucketKey: "one", bucketAttempt: 1, appliedAt: "2026-02-10" });
    const asked = async (over: Partial<JourneyCaseRow>) =>
      (await rowsOf({ journeys: [journey("one", { title: "가 지원", ...over })], outcomes: [linked, outcome("o1", { appliedAt: "2026-03-05" })] })).get("one")
        ?.suggestion?.key ?? null;

    expect(await asked({ stage: "applied", appliedAt: BEFORE })).toBeNull();
    expect(await asked({ ...lost, attempt: 2 })).toBe("outcome:o1");
    expect(await asked(lost)).toBe("outcome:o1");
  });

  it.each([
    ["2026-03-01", null],
    ["2026-03-02", "outcome:o1"],
    [null, null],
  ])("다시 도전한 건에는 다시 도전한 날부터 신청한 기록만 묻는다 — %s", async (appliedAt, key) => {
    const again = journey("one", { title: "가 지원", stage: "decided", decision: "go", attempt: 2, retriedAt: new Date("2026-03-01T16:00:00Z") });
    const rows = await rowsOf({ journeys: [again], outcomes: [outcome("o1", { appliedAt })] });
    expect(rows.get("one")?.suggestion?.key ?? null).toBe(key);
  });

  it("신청 근거와 이미 적힌 결과를 함께 준다", async () => {
    const view = await read({
      outcomes: [
        outcome("o1", { appliedAt: "2026-02-09", files: [{ id: "upload-0001", name: "접수증.pdf" }] }),
        outcome("o2", { appliedAt: "2026-02-08" }),
        outcome("o3", { appliedAt: "2026-02-07", stage: "failed", failedAt: "2026-03-02" }),
        outcome("o4", { appliedAt: "2026-02-06", stage: "failed", failedAt: "2026-03-03" }),
        outcome("o5", { appliedAt: "2026-02-05", stage: "guaranteed", guaranteedAt: "2026-03-04" }),
        outcome("o6", { appliedAt: "2026-02-04", files: [{ id: "upload-0002", name: "접수증.pdf" }] }),
      ],
      fundings: [
        { id: "f2", outcomeId: "o2", receiptNo: "2026-0001" },
        { id: "f6", outcomeId: "o6", receiptNo: "" },
      ],
      failures: [
        { outcomeId: "o3", category: "credit", said: "" },
        { outcomeId: "o4", category: "gaveup", said: "" },
      ],
    });
    expect(view.unlinked.map(({ id, card, proof, ended }) => [id, card, proof, ended])).toEqual([
      ["o1", false, "file", null],
      ["o2", true, "number", null],
      ["o3", false, null, { result: "rejected", on: "2026-03-02" }],
      ["o4", false, null, { result: "dropped", on: "2026-03-03" }],
      ["o5", false, null, { result: "approved", on: "2026-03-04" }],
      ["o6", true, "file", null],
    ]);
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
    expect(await asked(tables())).toEqual({ kind: "evidence", key: `files:${hash}`, fileId: "upload-0002", fileName: "통보서.pdf", uploadedOn: "2026-03-10" });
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
