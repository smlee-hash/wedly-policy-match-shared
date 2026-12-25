import { describe, expect, it } from "vitest";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import type { JourneyCaseRow, ReviewRow } from "./action-types";
import { NEW_FIELDS } from "./fields";
import { readJourneyHistory, type JourneyHistoryDb, type JourneyHistoryRequest, type ReadingRow } from "./history";

const KEY = "b:1234567890";
const at = (day: number, minute = 0) => new Date(Date.UTC(2026, 2, day, 0, minute));
const VIEWER = { erpUserId: "u1", name: "김담당" };

const journey = (bucketKey: string, over: Partial<JourneyCaseRow> = {}): JourneyCaseRow => ({
  ...NEW_FIELDS,
  id: `j-${bucketKey}`,
  customerKey: KEY,
  ownerName: "",
  bucketKey,
  version: 3,
  title: `${bucketKey} 지원`,
  agency: "진흥원",
  applyEnd: null,
  firstSeenAt: at(1),
  goneAt: null,
  suggestDismissed: "",
  ...over,
});

type EventRow = Awaited<ReturnType<JourneyHistoryDb["consultingPolicyJourneyEvent"]["findMany"]>>[number];

const event = (id: string, action: string, version: number | null, over: Partial<EventRow> = {}): EventRow => ({
  id,
  journeyId: "j-one",
  bucketKey: "one",
  attempt: 1,
  at: at(5),
  seq: 0,
  action,
  fromStage: "found",
  toStage: "guided",
  decision: null,
  result: null,
  before: version === null ? null : { saved: { version, company: 1, sides: [] } },
  via: "screen",
  byUserId: "u1",
  byName: "김담당",
  refKind: null,
  refId: null,
  note: action,
  memo: "",
  ...over,
});

const link = (id: string, action: "link" | "unlink", readingId: string, when: Date, over: Partial<EventRow> = {}) =>
  event(id, action, null, { at: when, refKind: "reading", refId: readingId, ...over });

const reading = (id: string, over: Partial<ReadingRow> = {}): ReadingRow => ({
  id,
  sourceKind: "tiro",
  sourceId: `src-${id}`,
  customerKey: KEY,
  calledOn: "2026-03-04",
  calledAt: at(4),
  status: "done",
  names: [],
  stages: [],
  ...over,
});

const outcome = (over: Partial<OutcomeStoredRow> = {}): OutcomeStoredRow => ({
  id: "o1",
  customerKey: KEY,
  companyName: "한빛테크",
  kind: "policy",
  policyName: "one 지원",
  stage: "applied",
  appliedAt: "2026-03-02",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  files: [],
  memo: "",
  needsReview: false,
  source: "manual",
  createdAt: at(2),
  updatedAt: at(2),
  createdByName: "박담당",
  createdApp: "erp",
  updatedByName: "박담당",
  updatedApp: "erp",
  version: 2,
  deletedAt: null,
  history: [],
  bucketKey: "one",
  bucketAttempt: 1,
  ...over,
});

interface Tables {
  journeys?: JourneyCaseRow[];
  events?: EventRow[];
  reviews?: ReviewRow[];
  outcomes?: OutcomeStoredRow[];
  uploads?: { id: string; createdAt: Date }[];
  docs?: Awaited<ReturnType<JourneyHistoryDb["policyGuideDoc"]["findMany"]>>;
  progress?: { customerKey: string; trackId: string }[];
  work?: Awaited<ReturnType<JourneyHistoryDb["policyTrackStepRecord"]["findMany"]>>;
  readings?: ReadingRow[];
}

function memory(tables: Tables): JourneyHistoryDb {
  type ByKey = { where: { customerKey: { in: string[] } } };
  const byKey = <Row extends { customerKey: string }>(rows: Row[] = []) => ({
    findMany: async (args: ByKey) => rows.filter((row) => args.where.customerKey.in.includes(row.customerKey)),
  });
  return {
    consultingPolicyJourney: byKey(tables.journeys),
    consultingPolicyJourneyEvent: {
      findMany: async ({ where }) => (tables.events ?? []).filter((row) => where.journeyId.in.includes(row.journeyId)),
    },
    consultingPolicyReview: byKey(tables.reviews),
    customerOutcome: byKey(tables.outcomes),
    upload: { findMany: async ({ where }) => (tables.uploads ?? []).filter((row) => where.id.in.includes(row.id)) },
    policyGuideDoc: byKey(tables.docs),
    policyDeadlineProgress: byKey(tables.progress),
    policyTrackStepRecord: { findMany: async ({ where }) => (tables.work ?? []).filter((row) => where.trackId.in.includes(row.trackId)) },
    consultingCallReading: byKey(tables.readings),
  };
}

const request = (over: Partial<JourneyHistoryRequest> = {}): JourneyHistoryRequest => ({
  customer: { customerKey: KEY, aliases: [], companyName: "한빛테크" },
  bucketKey: "one",
  viewer: VIEWER,
  seesMemo: true,
  savesOutcome: true,
  ...over,
});

const history = (tables: Tables, over: Partial<JourneyHistoryRequest> = {}) =>
  readJourneyHistory(memory({ journeys: [journey("one")], ...tables }), request(over));
const undoable = async (tables: Tables, over: Partial<JourneyHistoryRequest> = {}) =>
  (await history(tables, over)).lines.filter((line) => line.canUndo).map((line) => line.id);

const review: ReviewRow = {
  id: "r1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "one",
  attempt: 1,
  outcomeId: "o1",
  blockerKinds: ["docs"],
  blockerNote: "서류가 늦음",
  solvedNote: "다시 요청",
  tip: "미리 받기",
  authorId: "u1",
  authorName: "김담당",
  version: 1,
  updatedAt: at(9),
};

const everything: Tables = {
  events: [event("e-guide", "guide", 2, { memo: "덧붙인 글" })],
  outcomes: [
    outcome({
      files: [
        { id: "upload-0001", name: "접수증.pdf" },
        { id: "upload-0002", name: "통보서.pdf" },
      ],
      history: [
        { at: at(2).toISOString(), byName: "박담당", action: "create" },
        {
          at: at(7).toISOString(),
          byName: "김담당",
          action: "update",
          changes: {
            files: { from: [], to: [{ id: "upload-0002", name: "통보서.pdf" }] },
            memo: { from: "", to: "속 사정" },
            bucketKey: { from: null, to: "one" },
          },
        },
      ],
    }),
  ],
  uploads: [
    { id: "upload-0001", createdAt: at(3) },
    { id: "upload-0002", createdAt: at(7) },
  ],
  docs: [{ customerKey: KEY, ownerName: "", bucketKey: "one", docKey: "사업자등록증", state: "ready", updatedBy: "김담당", updatedAt: at(4) }],
  progress: [{ customerKey: KEY, trackId: "t1" }],
  work: [{ id: "w1", trackId: "t1", stepId: "s1", kind: "note", noteKind: "memo", body: "기관에 문의함", authorName: "김담당", createdAt: at(8) }],
  reviews: [review],
};

describe("건 하나의 기록", () => {
  it("단계 · 파일 · 고친 이력 · 서류 · 업무 현황 · 돌아보기를 시간 순으로 싣는다", async () => {
    const { lines, truncated } = await history(everything);

    expect(lines.map((line) => [line.kind, line.at.getUTCDate(), line.byName])).toEqual([
      ["found", 1, ""],
      ["outcome", 2, "박담당"],
      ["file", 3, "박담당"],
      ["doc", 4, "김담당"],
      ["event", 5, "김담당"],
      ["file", 7, "김담당"],
      ["outcome", 7, "김담당"],
      ["work", 8, "김담당"],
      ["review", 9, "김담당"],
    ]);
    expect(truncated).toBe(false);
    expect(lines.some((line) => "before" in line)).toBe(false);
  });

  it("막힘 줄의 까닭은 누구에게나, 덧붙인 글은 볼 수 있는 사람에게만 간다", async () => {
    const tables = { events: [event("e-stuck", "stuck", 2, { memo: "서류를 기다리는 중\n사업계획서를 받기로 함\n다음 주에 확인" })] };
    const line = async (seesMemo: boolean) => (await history(tables, { seesMemo })).lines.find((one) => one.id === "e-stuck");

    expect(await line(true)).toMatchObject({ why: "서류를 기다리는 중", memo: "사업계획서를 받기로 함\n다음 주에 확인" });
    const hidden = await line(false);
    expect(hidden).toMatchObject({ why: "서류를 기다리는 중" });
    expect(hidden).not.toHaveProperty("memo");
  });

  it("덧붙인 글은 볼 수 있는 사람의 답에만 칸이 있다", async () => {
    const seen = await history(everything);
    const hidden = await history(everything, { seesMemo: false });
    const textFields = ["memo", "body", "blockerNote", "solvedNote", "tip"];
    const fieldsIn = (lines: typeof seen.lines) => textFields.filter((field) => lines.some((line) => field in line));

    expect(fieldsIn(seen.lines)).toEqual(textFields);
    expect(fieldsIn(hidden.lines)).toEqual([]);
    const edits = hidden.lines.flatMap((line) => (line.kind === "outcome" && line.action === "update" ? [Object.keys(line.changes)] : []));
    expect(edits).toEqual([["files"]]);
  });

  it("다른 정책과 남의 상호 줄의 기록은 싣지 않는다", async () => {
    const { lines } = await readJourneyHistory(
      memory({
        journeys: [journey("one"), journey("two"), journey("one", { id: "j-other", customerKey: "p:01000000000", ownerName: "다른상사" })],
        events: [event("mine", "guide", 2), event("two", "guide", 2, { journeyId: "j-two" }), event("other", "guide", 2, { journeyId: "j-other" })],
      }),
      request({ customer: { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" } }),
    );

    expect(lines.map((line) => line.id)).toEqual(["found:j-one", "mine"]);
  });

  it("한 저장의 두 줄은 차례대로, 같은 차례면 사라짐이 뒤에 온다", async () => {
    const { lines } = await history({
      events: [event("gone", "gone", null), event("second", "decide", 3, { seq: 1 }), event("first", "guide", 3)],
    });

    expect(lines.slice(1).map((line) => line.id)).toEqual(["first", "gone", "second"]);
  });

  it("200줄을 넘으면 새 것 200줄만 주고 잘렸다고 알린다", async () => {
    const events = Array.from({ length: 200 }, (_, index) => event(`e${index}`, "delay", null, { at: at(5, index) }));
    const full = await history({ events: events.slice(1) });
    const over = await history({ events });

    expect([full.lines.length, full.truncated]).toEqual([200, false]);
    expect([over.lines.length, over.truncated, over.lines[0].id]).toEqual([200, true, "e0"]);
  });
});

describe("되돌리기를 누를 수 있는 줄", () => {
  it("본인의 마지막 저장 한 줄에만 붙는다", async () => {
    const events = [event("old", "guide", 2), event("first", "guide", 3, { at: at(6) }), event("last", "decide", 3, { at: at(6), seq: 1 })];

    expect(await undoable({ events })).toEqual(["last"]);
    expect(await undoable({ events }, { viewer: { erpUserId: "u2", name: "이담당" } })).toEqual([]);
  });

  it("ERP 계정 번호가 없는 앱은 이름으로 본인을 가린다", async () => {
    const events = [event("mine", "guide", 3, { byUserId: null })];

    expect(await undoable({ events }, { viewer: { erpUserId: null, name: "김담당" } })).toEqual(["mine"]);
    expect(await undoable({ events }, { viewer: { erpUserId: null, name: "이담당" } })).toEqual([]);
  });

  it("다른 화면에서 저장한 줄에는 없다", async () => {
    expect(await undoable({ events: [event("card", "result", 3, { before: { saved: { version: 3, sides: [] } } })] })).toEqual([]);
  });

  it("성과를 저장할 수 없으면 성과 줄을 바꾼 저장에는 없다", async () => {
    const before = { saved: { version: 3, company: 1, sides: [{ on: "outcome", id: "o1", version: 2, did: "create" }] } };
    const tables = { events: [event("apply", "apply", 3, { before })], outcomes: [outcome()] };

    expect(await undoable(tables, { savesOutcome: false })).toEqual([]);
  });

  it("단계 줄이나 함께 고친 줄이 그 뒤에 바뀌면 없다", async () => {
    const saved = (version: number) => ({ saved: { version: 3, company: 1, sides: [{ on: "outcome", id: "o1", version, did: "create" }] } });

    expect(await undoable({ events: [event("stale", "guide", 2)] })).toEqual([]);
    expect(await undoable({ events: [event("apply", "apply", 3, { before: saved(2) })], outcomes: [outcome()] })).toEqual(["apply"]);
    expect(await undoable({ events: [event("apply", "apply", 3, { before: saved(1) })], outcomes: [outcome()] })).toEqual([]);
    const unlinked = outcome({ bucketKey: null, bucketAttempt: null });
    expect(await undoable({ events: [event("rewind", "rewind", 3, { before: saved(2) })], outcomes: [unlinked] })).toEqual(["rewind"]);
  });

  it("통화를 붙인 것은 저장으로 세지 않고, 되돌린 저장에는 없다", async () => {
    const saved = event("guide", "guide", 3);

    expect(await undoable({ events: [saved, link("l", "link", "c1", at(6))] })).toEqual(["guide"]);
    expect(await undoable({ events: [saved, event("undo", "undo", 4, { refKind: "event", refId: "guide", at: at(6) })] })).toEqual([]);
  });
});

describe("통화 · 메일", () => {
  const named = (name: string) => ({ names: [{ name, quote: "말" }] });

  it("붙인 것만 기록에 있고, 떼었거나 다른 고객사로 옮긴 것은 뺀다", async () => {
    const { lines } = await history({
      readings: [reading("kept"), reading("removed"), reading("moved", { customerKey: "b:9999999999" })],
      events: [
        link("l1", "link", "kept", at(6)),
        link("l2", "link", "removed", at(6)),
        link("l3", "unlink", "removed", at(7)),
        link("l4", "link", "moved", at(6)),
      ],
    });

    expect(lines.filter((line) => line.kind !== "found")).toEqual([
      {
        kind: "reading",
        id: "kept",
        at: at(4),
        byName: "김담당",
        sourceKind: "tiro",
        sourceId: "src-kept",
        calledOn: "2026-03-04",
        shows: { sourceKind: "tiro", sourceId: "src-kept" },
        canUndo: false,
      },
    ]);
  });

  it("이름이 이 정책 하나와만 맞고 아직 안 붙인 읽기를 제안한다", async () => {
    const twins = [journey("one"), journey("two", { title: "쌍둥이 지원" }), journey("three", { title: "쌍둥이지원" })];
    const { suggested } = await history({
      journeys: twins,
      readings: [
        reading("hit", named("one지원")),
        reading("stage", { stages: [{ policyName: "one 지원", quote: "말" }] }),
        reading("both", { names: [{ name: "one 지원" }, { name: "쌍둥이 지원" }] }),
        reading("none", named("모르는 지원")),
        reading("failed", { ...named("one 지원"), status: "failed" }),
        reading("mail", { ...named("one 지원"), sourceKind: "email", customerKey: "p:01000000000" }),
        reading("linked", named("one 지원")),
        reading("elsewhere", named("one 지원")),
      ],
      events: [link("l1", "link", "linked", at(6)), link("l2", "link", "elsewhere", at(6), { journeyId: "j-two" })],
    });

    expect(suggested).toEqual([
      { sourceKind: "tiro", sourceId: "src-hit", at: at(4), calledOn: "2026-03-04" },
      { sourceKind: "tiro", sourceId: "src-stage", at: at(4), calledOn: "2026-03-04" },
    ]);
  });

  it("붙인 채널톡 통화에 10분 안의 티로 받아쓰기가 오면 내용을 티로로 보이고 다시 제안하지 않는다", async () => {
    const { lines, suggested } = await history({
      readings: [
        reading("call", { sourceKind: "channeltalk", status: "skipped" }),
        reading("memo", { ...named("one 지원"), calledAt: at(4, 3) }),
        reading("later", { ...named("one 지원"), calledAt: at(4, 30) }),
      ],
      events: [link("l1", "link", "call", at(6))],
    });

    const shown = lines.flatMap((line) => (line.kind === "reading" ? [[line.sourceId, line.shows.sourceId]] : []));
    expect(shown).toEqual([["src-call", "src-memo"]]);
    expect(suggested.map((one) => one.sourceId)).toEqual(["src-later"]);
  });
});
