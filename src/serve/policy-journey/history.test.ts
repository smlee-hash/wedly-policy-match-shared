import { describe, expect, it, vi } from "vitest";
import type { OutcomeKind } from "../../customer-outcome/judgment";
import type { OutcomeStoredRow } from "../customer-outcome/store";
import { ensureStepIds, type StepGroup } from "../policy-deadline/step-ids";
import type { BriefAnnouncementRow, DeadlineBucket, ReadSource } from "../policy-deadline/types";
import type { JourneyCaseRow, ReviewRow } from "./action-types";
import { NEW_FIELDS } from "./fields";
import { readJourneyHistory, type HistoryLine, type JourneyHistoryDb, type JourneyHistoryRequest, type Source } from "./history";
import type { ReadingRow } from "./readings";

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
  failures?: { outcomeId: string; version: number; files?: unknown }[];
  fundings?: { id: string; version: number }[];
  uploads?: { id: string; createdAt: Date }[];
  docs?: Awaited<ReturnType<JourneyHistoryDb["policyGuideDoc"]["findMany"]>>;
  progress?: { customerKey: string; trackId: string }[];
  work?: Awaited<ReturnType<JourneyHistoryDb["policyTrackStepRecord"]["findMany"]>>;
  tracks?: Awaited<ReturnType<JourneyHistoryDb["policyTrack"]["findMany"]>>;
  readings?: ReadingRow[];
  promises?: PromiseRow[];
}

type PromiseRow = Awaited<ReturnType<JourneyHistoryDb["consultingPromise"]["findMany"]>>[number];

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
    customerOutcomeFailure: {
      findMany: async ({ where }) =>
        (tables.failures ?? []).filter((row) => where.outcomeId.in.includes(row.outcomeId)).map((row) => ({ files: [], ...row })),
    },
    consultingFunding: { findMany: async ({ where }) => (tables.fundings ?? []).filter((row) => where.id.in.includes(row.id)) },
    upload: { findMany: async ({ where }) => (tables.uploads ?? []).filter((row) => where.id.in.includes(row.id)) },
    policyGuideDoc: byKey(tables.docs),
    policyDeadlineProgress: byKey(tables.progress),
    policyTrackStepRecord: { findMany: async ({ where }) => (tables.work ?? []).filter((row) => where.trackId.in.includes(row.trackId)) },
    policyTrack: { findMany: async ({ where }) => (tables.tracks ?? []).filter((row) => where.id.in.includes(row.id)) },
    consultingCallReading: byKey(tables.readings),
    consultingPromise: byKey(tables.promises),
  };
}

const request = (over: Partial<JourneyHistoryRequest> = {}): JourneyHistoryRequest => ({
  customer: { customerKey: KEY, aliases: [], companyName: "한빛테크" },
  bucketKey: "one",
  viewer: VIEWER,
  seesMemo: true,
  saves: true,
  savesOutcome: true,
  mayUseKind: () => true,
  mayMark: () => true,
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
            amount: { from: null, to: "73000000" },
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
  work: [{ id: "w1", trackId: "t1", stepId: "s1", kind: "note", noteKind: "memo", body: "기관에 문의함", changes: null, authorName: "김담당", createdAt: at(8) }],
  tracks: [{ id: "t1", stepGroups: [{ name: "준비", steps: [{ id: "s1", label: "신청서 작성", status: "대기" }] }] }],
  reviews: [review],
};

describe("건 하나의 기록", () => {
  it("단계 · 파일 · 고친 이력 · 서류 · 업무 현황 · 돌아보기를 시간 순으로 싣는다", async () => {
    const { lines, truncated } = await history(everything);

    expect(lines.map((line) => [line.kind, line.at.getUTCDate(), line.byName])).toEqual([
      ["found", 1, ""],
      ["outcome", 2, "박담당"],
      ["file", 3, "박담당"],
      ["docs", 4, "김담당"],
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
    const textFields = ["memo", "body"];
    const fieldsIn = (lines: typeof seen.lines) => textFields.filter((field) => lines.some((line) => field in line));

    expect(fieldsIn(seen.lines)).toEqual(textFields);
    expect(fieldsIn(hidden.lines)).toEqual([]);
    const edits = hidden.lines.flatMap((line) => (line.kind === "outcome" && line.action === "update" ? [Object.keys(line.changes)] : []));
    expect(edits).toEqual([[]]);
  });

  it("파일 이름과 금액은 덧붙인 글을 볼 수 있는 사람의 답에만 있다", async () => {
    const names = ["접수증.pdf", "통보서.pdf", "73000000"];
    const seen = JSON.stringify(await history(everything));
    const hidden = JSON.stringify(await history(everything, { seesMemo: false }));

    expect(names.filter((name) => seen.includes(name))).toEqual(names);
    expect(names.filter((name) => hidden.includes(name))).toEqual([]);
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

  it("같은 때의 줄은 저장한 차례대로, 사라짐은 맨 뒤에 온다", async () => {
    const { lines } = await history({
      events: [event("gone", "gone", null), event("second", "decide", 3, { seq: 1 }), event("first", "guide", 3)],
    });

    expect(lines.slice(1).map((line) => line.id)).toEqual(["first", "second", "gone"]);
  });

  it("같은 때에 저장한 둘이 서로 섞이지 않는다", async () => {
    const save = (version: number) => [event(`${version}-guide`, "guide", version), event(`${version}-decide`, "decide", version, { seq: 1 })];
    const { lines } = await history({ events: [...save(4), ...save(3)] });

    expect(lines.slice(1).map((line) => line.id)).toEqual(["3-guide", "3-decide", "4-guide", "4-decide"]);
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

  it("볼 수만 있는 사람에게는 없다", async () => {
    const tables = { events: [event("guide", "guide", 3)] };

    expect(await undoable(tables)).toEqual(["guide"]);
    expect(await undoable(tables, { saves: false })).toEqual([]);
  });

  it("단계 줄이나 함께 고친 줄이 그 뒤에 바뀌면 없다", async () => {
    const saved = (version: number) => ({ saved: { version: 3, company: 1, sides: [{ on: "outcome", id: "o1", version, did: "create" }] } });

    expect(await undoable({ events: [event("stale", "guide", 2)] })).toEqual([]);
    expect(await undoable({ events: [event("apply", "apply", 3, { before: saved(2) })], outcomes: [outcome()] })).toEqual(["apply"]);
    expect(await undoable({ events: [event("apply", "apply", 3, { before: saved(1) })], outcomes: [outcome()] })).toEqual([]);
    const unlinked = outcome({ bucketKey: null, bucketAttempt: null });
    expect(await undoable({ events: [event("rewind", "rewind", 3, { before: saved(2) })], outcomes: [unlinked] })).toEqual(["rewind"]);
  });

  const fundingSide = (over: { version?: number; closedFrom?: string } = {}) => ({ on: "funding", id: "f1", version: 1, before: null, ...over });
  const savedWith = (...sides: object[]) => [event("apply", "apply", 3, { before: { saved: { version: 3, company: 1, sides } } })];

  it("성과를 저장할 수 없으면 신청 줄만 바꾼 저장에도 없다", async () => {
    const tables = { events: savedWith(fundingSide()), fundings: [{ id: "f1", version: 1 }] };

    expect(await undoable(tables)).toEqual(["apply"]);
    expect(await undoable(tables, { savesOutcome: false })).toEqual([]);
  });

  it("함께 고친 신청 줄이 그 뒤에 바뀌었거나 없으면 없다", async () => {
    const events = savedWith(fundingSide());

    expect(await undoable({ events, fundings: [{ id: "f1", version: 2 }] })).toEqual([]);
    expect(await undoable({ events })).toEqual([]);
  });

  it("성과 줄에서 떼며 닫은 신청 줄도 그대로면 있다", async () => {
    const events = savedWith(fundingSide({ version: 2, closedFrom: "o1" }));

    expect(await undoable({ events, outcomes: [outcome({ deletedAt: at(5) })], fundings: [{ id: "f1", version: 2 }] })).toEqual(["apply"]);
  });

  it("함께 적은 탈락 이유가 그 뒤에 바뀌었거나 없으면 없다", async () => {
    const tables = { events: savedWith({ on: "failure", outcomeId: "o1", version: 1, before: null }), outcomes: [outcome()] };

    expect(await undoable({ ...tables, failures: [{ outcomeId: "o1", version: 1 }] })).toEqual(["apply"]);
    expect(await undoable({ ...tables, failures: [{ outcomeId: "o1", version: 2 }] })).toEqual([]);
    expect(await undoable(tables)).toEqual([]);
  });

  it("별칭 열쇠에 남은 같은 정책 줄의 저장은 섞어 판정하지 않는다", async () => {
    const journeys = [journey("one"), journey("one", { id: "j-alias", customerKey: "p:01000000000", ownerName: "한빛테크" })];
    const customer = { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" };
    const alias = (version: number) => event("alias", "guide", version, { journeyId: "j-alias", at: at(6) });

    for (const version of [3, 5]) {
      const events = [event("main", "guide", 3), alias(version)];
      expect(await undoable({ journeys, events }, { customer })).toEqual(["main"]);
    }
  });

  it("통화를 붙인 것은 저장으로 세지 않고, 되돌린 저장에는 없다", async () => {
    const saved = event("guide", "guide", 3);

    expect(await undoable({ events: [saved, link("l", "link", "c1", at(6))] })).toEqual(["guide"]);
    expect(await undoable({ events: [saved, event("undo", "undo", 4, { refKind: "event", refId: "guide", at: at(6) })] })).toEqual([]);
  });
});

describe("별칭 열쇠에 남은 돌아보기", () => {
  it("같은 도전의 것이 둘이면 본 열쇠의 것만 보인다", async () => {
    const alias = (id: string, attempt: number): ReviewRow => ({ ...review, id, attempt, customerKey: "p:01000000000", ownerName: "한빛테크" });
    const { lines } = await history(
      { reviews: [alias("alias-first", 1), review, alias("alias-second", 2)] },
      { customer: { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" } },
    );

    expect(lines.flatMap((line) => (line.kind === "review" ? [line.id] : []))).toEqual(["r1", "alias-second"]);
  });
});

describe("지정된 계정만 다루는 종류", () => {
  const noCert = { mayUseKind: (kind: OutcomeKind) => kind !== "cert" };
  const cert = outcome({
    kind: "cert",
    files: [{ id: "upload-0001", name: "인증서.pdf" }],
    history: [
      { at: at(2).toISOString(), byName: "박담당", action: "create" },
      { at: at(4).toISOString(), byName: "박담당", action: "update", changes: { amount: { from: null, to: 1 } } },
    ],
  });
  const savedWith = (sides: object[], over: Partial<EventRow> = {}) => [
    event("apply", "apply", 3, { before: { saved: { version: 3, company: 1, sides } }, ...over }),
  ];
  const onOutcome = { refKind: "outcome", refId: "o1" };

  it("볼 수 없으면 성과 · 파일 줄은 없고 단계 기록은 남는다", async () => {
    const tables = { events: savedWith([], onOutcome), outcomes: [cert], uploads: [{ id: "upload-0001", createdAt: at(3) }] };
    const kinds = async (over: Partial<JourneyHistoryRequest>) => (await history(tables, over)).lines.map((line) => line.kind);

    expect(await kinds({})).toEqual(["found", "file", "outcome", "event"]);
    expect(await kinds(noCert)).toEqual(["found", "event"]);
  });

  it("볼 수 없는 성과 줄이 걸린 저장에는 되돌리기가 없다", async () => {
    const byOutcome = { events: savedWith([{ on: "outcome", id: "o1", version: 2, did: "create" }]), outcomes: [cert] };
    const byFailure = {
      events: savedWith([{ on: "failure", outcomeId: "o1", version: 1, before: null }]),
      outcomes: [cert],
      failures: [{ outcomeId: "o1", version: 1 }],
    };
    const byFunding = {
      events: savedWith([{ on: "funding", id: "f1", version: 1, before: null }], onOutcome),
      outcomes: [cert],
      fundings: [{ id: "f1", version: 1 }],
    };

    for (const tables of [byOutcome, byFailure, byFunding]) {
      expect(await undoable(tables)).toEqual(["apply"]);
      expect(await undoable(tables, noCert)).toEqual([]);
    }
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
      { sourceKind: "tiro", sourceId: "src-stage", at: at(4), calledOn: "2026-03-04", quote: "말" },
    ]);
  });

  it("볼 수만 있는 사람에게는 붙일 것을 제안하지 않는다", async () => {
    const shown = async (saves: boolean) => {
      const { suggested, unsortedCount } = await history({ readings: [reading("call", named("one 지원"))] }, { saves });
      return [suggested.length, unsortedCount];
    };

    expect([await shown(true), await shown(false)]).toEqual([[1, 0], [0, 0]]);
  });

  it("녹음과 받아쓰기로 두 번 읽은 통화는 받아쓴 것 하나만 제안한다", async () => {
    const readings = [reading("call", { ...named("one 지원"), sourceKind: "channeltalk" }), reading("memo", { ...named("one 지원"), calledAt: at(4, 3) })];
    const sources = async (rows: ReadingRow[]) => (await history({ readings: rows })).suggested.map((one) => one.sourceId);

    expect(await sources(readings)).toEqual(["src-memo"]);
    expect(await sources(readings.slice(0, 1))).toEqual(["src-call"]);
  });

  it("이 정책에서 떼었어도 다른 정책에 붙어 있으면 제안하지 않는다", async () => {
    const suggested = async (...events: EventRow[]) =>
      (await history({ journeys: [journey("one"), journey("two")], readings: [reading("call", named("one 지원"))], events })).suggested.length;
    const here = [link("l2", "link", "call", at(6)), link("l3", "unlink", "call", at(7))];

    expect(await suggested(...here)).toBe(1);
    expect(await suggested(link("l1", "link", "call", at(5), { journeyId: "j-two", bucketKey: "two" }), ...here)).toBe(0);
  });

  it("같은 정책의 별칭 줄에 붙였다 뗀 읽기는 다시 제안한다", async () => {
    const journeys = [journey("one"), journey("one", { id: "j-old", customerKey: "p:01000000000", ownerName: "한빛테크" })];
    const events = [link("l1", "link", "call", at(5), { journeyId: "j-old" }), link("l2", "unlink", "call", at(6))];
    const customer = { customerKey: KEY, aliases: ["p:01000000000"], companyName: "한빛테크" };
    const { suggested } = await history({ journeys, readings: [reading("call", named("one 지원"))], events }, { customer });

    expect(suggested).toHaveLength(1);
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

const talk = (quote: string) => ({ stages: [{ policyName: "one 지원", state: "planned", quote, speaker: "B" }] });

const promise = (id: string, over: Partial<PromiseRow> = {}): PromiseRow => ({
  id,
  customerKey: KEY,
  sourceKind: "tiro",
  sourceId: "src-kept",
  quoteHash: id,
  by: "customer",
  what: `${id} 약속`,
  madeOn: "2026-03-04",
  madeAt: at(4),
  dueDate: "2026-03-12",
  state: "planned",
  markedState: null,
  ...over,
});

describe("이 정책 이야기가 나온 대목과 통화 길이", () => {
  const lengths = (entries: [string, number][]) => vi.fn<(sources: readonly Source[]) => Promise<Map<string, number>>>(async () => new Map(entries));
  const tables: Tables = {
    readings: [
      reading("kept", {
        stages: [
          { policyName: "two 지원", quote: "남의 대목" },
          { policyName: "one 지원", quote: "첫 대목" },
          { policyName: "one지원", quote: "둘째 대목" },
        ],
      }),
      reading("new", talk("새 대목")),
      reading("mail", { names: [{ name: "one 지원" }], sourceKind: "email" }),
    ],
    events: [link("l1", "link", "kept", at(6))],
  };

  it("붙인 읽기와 제안에 첫 대목과 통화 길이를 싣고, 길이는 통화만 모아 한 번 묻는다", async () => {
    const callSeconds = lengths([
      ["tiro:src-kept", 240],
      ["tiro:src-new", 65],
    ]);
    const { lines, suggested } = await history(tables, { callSeconds });

    expect(lines.filter((line) => line.kind === "reading")).toMatchObject([{ quote: "첫 대목", seconds: 240 }]);
    expect(suggested).toStrictEqual([
      { sourceKind: "tiro", sourceId: "src-new", at: at(4), calledOn: "2026-03-04", quote: "새 대목", seconds: 65 },
      { sourceKind: "email", sourceId: "src-mail", at: at(4), calledOn: "2026-03-04" },
    ]);
    expect(callSeconds).toHaveBeenCalledTimes(1);
    expect(callSeconds.mock.calls[0][0].map((source) => source.sourceId).sort()).toEqual(["src-kept", "src-new"]);
  });

  it("볼 수 없는 사람에게는 대목이 하나도 없다", async () => {
    const shown = JSON.stringify(await history(tables, { seesMemo: false }));

    expect(["남의 대목", "첫 대목", "둘째 대목", "새 대목"].filter((text) => shown.includes(text))).toEqual([]);
  });

  it("받아쓰기가 이어진 통화는 보이는 읽기의 대목과 길이를 싣고, 그 길이가 없으면 원래 통화의 것을 싣는다", async () => {
    const paired: Tables = {
      readings: [reading("call", { sourceKind: "channeltalk", status: "skipped" }), reading("memo", { ...talk("받아쓴 대목"), calledAt: at(4, 3) })],
      events: [link("l1", "link", "call", at(6))],
    };
    const line = async (entries: [string, number][]) =>
      (await history(paired, { callSeconds: lengths(entries) })).lines.find((one) => one.kind === "reading");

    expect(await line([["channeltalk:src-call", 90]])).toMatchObject({ quote: "받아쓴 대목", seconds: 90 });
    expect(
      await line([
        ["channeltalk:src-call", 90],
        ["tiro:src-memo", 95],
      ]),
    ).toMatchObject({ seconds: 95 });
  });

  it("제안에 뜬 받아쓴 읽기를 그대로 붙여도 원래 통화의 길이가 남는다", async () => {
    const paired: Tables = {
      readings: [reading("call", { sourceKind: "channeltalk", status: "skipped" }), reading("memo", { ...talk("받아쓴 대목"), calledAt: at(4, 3) })],
      events: [link("l1", "link", "memo", at(6))],
    };
    const { lines } = await history(paired, { callSeconds: lengths([["channeltalk:src-call", 90]]) });

    expect(lines.filter((one) => one.kind === "reading")).toMatchObject([{ sourceId: "src-memo", quote: "받아쓴 대목", seconds: 90 }]);
  });

  it("아직 붙이지 않은 제안도 받아쓴 읽기의 길이가 없으면 원래 통화의 것을 싣는다", async () => {
    const paired: Tables = {
      readings: [reading("call", { sourceKind: "channeltalk", status: "skipped" }), reading("memo", { ...talk("받아쓴 대목"), calledAt: at(4, 3) })],
    };
    const callSeconds = lengths([["channeltalk:src-call", 90]]);
    const { suggested } = await history(paired, { callSeconds });

    expect(callSeconds.mock.calls[0][0].map((source) => source.sourceId).sort()).toEqual(["src-call", "src-memo"]);
    expect(suggested).toMatchObject([{ sourceId: "src-memo", quote: "받아쓴 대목", seconds: 90 }]);
  });
});

describe("아직 할 것", () => {
  const followUpAt = new Date("2026-03-19T15:00:00Z");
  const writes = (id: string, byName: string, version: number, before: string | null) =>
    event(id, "delay", version, { at: at(5, version), byName, before: { saved: { version, company: 1, sides: [] }, followUpAt: before } });

  it("아직 끝나지 않은 건의 다음 연락 날을, 그 날을 적은 사람과 함께 싣는다", async () => {
    const log = [writes("set", "박담당", 2, null), writes("same", "이담당", 3, followUpAt.toISOString())];
    const ahead = async (over: Partial<JourneyCaseRow>, events = log) =>
      (await history({ journeys: [journey("one", { followUpAt, ...over })], events })).ahead;

    expect(await ahead({ stage: "guided" })).toEqual([{ kind: "follow", id: "follow", on: "2026-03-20", byName: "박담당" }]);
    expect(await ahead({ stage: "applied", appliedAt: at(3) })).toHaveLength(1);
    expect(await ahead({ stage: "guided" }, [])).toEqual([{ kind: "follow", id: "follow", on: "2026-03-20", byName: "" }]);
    expect(await ahead({ stage: "decided", decision: "exclude" })).toEqual([]);
    expect(await ahead({ stage: "closed", result: "approved", appliedAt: at(3) })).toEqual([]);
    expect(await ahead({ stage: "guided", followUpAt: null })).toEqual([]);
  });

  const tables: Tables = {
    readings: [reading("kept"), reading("other")],
    events: [link("l1", "link", "kept", at(6))],
    promises: [
      promise("late", { dueDate: "2026-03-25", by: "staff" }),
      promise("soon", { state: "missed" }),
      promise("undated", { dueDate: null }),
      promise("done", { state: "kept" }),
      promise("shut", { markedState: "cancelled" }),
      promise("loose", { sourceId: "src-other" }),
    ],
  };
  const follow = { journeys: [journey("one", { stage: "guided", followUpAt })] };

  it("다음 연락 날과, 붙인 통화에서 한 열린 약속을 이른 날부터 싣는다", async () => {
    expect((await history({ ...tables, ...follow })).ahead).toEqual([
      { kind: "promise", id: "soon", on: "2026-03-12", what: "soon 약속", by: "customer", sourceKind: "tiro", madeOn: "2026-03-04", byName: "" },
      { kind: "follow", id: "follow", on: "2026-03-20", byName: "" },
      { kind: "promise", id: "late", on: "2026-03-25", what: "late 약속", by: "staff", sourceKind: "tiro", madeOn: "2026-03-04", byName: "" },
    ]);
  });

  it("볼 수 없는 사람에게는 약속 줄이 없다", async () => {
    const { ahead } = await history({ ...tables, ...follow }, { seesMemo: false });

    expect(ahead.map((line) => line.kind)).toEqual(["follow"]);
  });

  it("받아쓰기가 이어진 통화는 두 읽기의 약속을 보되 같은 말은 한 번만 싣고, 사람이 닫은 것은 닫힌 것이다", async () => {
    const onCall = (id: string, quoteHash: string, over: Partial<PromiseRow> = {}) =>
      promise(id, { sourceKind: "channeltalk", sourceId: "src-call", quoteHash, ...over });
    const onMemo = (id: string, quoteHash: string) => promise(id, { sourceId: "src-memo", quoteHash });
    const { ahead } = await history({
      readings: [reading("call", { sourceKind: "channeltalk", status: "skipped" }), reading("memo", { names: [{ name: "one 지원" }], calledAt: at(4, 3) })],
      events: [link("l1", "link", "call", at(6))],
      promises: [
        onCall("call-same", "same"),
        onMemo("memo-same", "same"),
        onCall("call-only", "only"),
        onCall("call-shut", "shut", { markedState: "kept" }),
        onMemo("memo-shut", "shut"),
      ],
    });

    expect(ahead.map((line) => line.id).sort()).toEqual(["call-only", "memo-same"]);
  });
});

describe("어느 정책 이야기인지 모르는 연락", () => {
  const tables: Tables = {
    journeys: [journey("one"), journey("two")],
    readings: [
      reading("loose"),
      reading("linked"),
      reading("mine", { names: [{ name: "one 지원" }] }),
      reading("theirs", { names: [{ name: "two 지원" }] }),
      reading("both", { names: [{ name: "one 지원" }, { name: "two 지원" }], calledAt: at(6) }),
      reading("failed", { status: "failed" }),
      reading("stranger", { customerKey: "b:9999999999" }),
    ],
    events: [link("l1", "link", "linked", at(7), { journeyId: "j-two", bucketKey: "two" })],
    promises: [
      promise("p1", { sourceId: "src-loose", madeAt: at(4, 30) }),
      promise("p2", { sourceId: "src-mine" }),
      promise("p3", { sourceId: "src-linked" }),
    ],
  };
  const otherContacts = [{ id: "a1", at: at(5), text: "알림톡 · 안내" }];

  it("안 붙였고 짝이 하나도 없는 통화와 그 약속, 다른 연락을 새것부터 싣는다", async () => {
    const { unsorted, unsortedCount } = await history(tables, {
      otherContacts,
      callSeconds: async () => new Map([["tiro:src-loose", 30]]),
    });

    expect(unsorted).toStrictEqual([
      { kind: "reading", id: "both", at: at(6), sourceKind: "tiro" },
      { kind: "contact", id: "a1", at: at(5), text: "알림톡 · 안내" },
      { kind: "promise", id: "p1", at: at(4, 30), what: "p1 약속" },
      { kind: "reading", id: "loose", at: at(4), sourceKind: "tiro", seconds: 30 },
    ]);
    expect(unsortedCount).toBe(4);
  });

  it("볼 수 없는 사람에게는 약속 줄이 없다", async () => {
    const { unsorted, unsortedCount } = await history(tables, { otherContacts, seesMemo: false });

    expect(unsorted.map((line) => line.id)).toEqual(["both", "a1", "loose"]);
    expect(unsortedCount).toBe(3);
  });

  it("앱이 연락을 다 읽지 못했으면 그 말을 그대로 싣고, 다 읽었으면 싣지 않는다", async () => {
    const contactsNote = "보낸 알림톡을 읽지 못했습니다.";

    expect(await history(tables, { otherContacts: [], contactsNote })).toMatchObject({ contactsNote });
    expect(await history(tables, { otherContacts })).not.toHaveProperty("contactsNote");
  });

  it("받아쓰기가 이어진 두 통화는 하나로 싣고 같은 말은 한 번만 싣는다", async () => {
    const { unsorted } = await history({
      readings: [reading("call", { sourceKind: "channeltalk" }), reading("memo", { calledAt: at(4, 3) })],
      promises: [
        promise("call-same", { sourceKind: "channeltalk", sourceId: "src-call", quoteHash: "same" }),
        promise("memo-same", { sourceId: "src-memo", quoteHash: "same" }),
      ],
    });

    expect(unsorted.map((line) => line.id)).toEqual(["memo", "memo-same"]);
  });

  it("50건까지만 주고 모두 몇 건인지 알린다", async () => {
    const readings = Array.from({ length: 51 }, (_, index) => reading(`r${index}`, { calledAt: at(4, index) }));
    const { unsorted, unsortedCount } = await history({ readings });

    expect([unsorted.length, unsortedCount, unsorted[0].id]).toEqual([50, 51, "r50"]);
  });
});

describe("「정책별 고객사」 표시를 바꿀 수 없는 사람의 되돌리기", () => {
  const only = (...marks: string[]) => ({ mayMark: (mark: "dismiss" | "progress") => marks.includes(mark) });
  const saved = (sides: object[], before: object = {}) => [
    event("last", "decide", 3, { before: { saved: { version: 3, company: 1, sides }, ...before } }),
  ];

  it("함께 고친 목록 빼기 표시가 있으면 그 표시를 바꿀 수 있어야 한다", async () => {
    const events = saved([{ on: "dismiss", before: null }]);

    expect(await undoable({ events }, only("dismiss"))).toEqual(["last"]);
    expect(await undoable({ events }, only("progress"))).toEqual([]);
  });

  it("진행 표시를 거두거나 되살리는 되돌리기는 진행 표시를 바꿀 수 있어야 한다", async () => {
    const went = {
      journeys: [journey("one", { stage: "decided", decision: "go", decidedAt: at(5) })],
      events: saved([], { stage: "guided", decision: null, decidedAt: null }),
    };
    const stopped = {
      journeys: [journey("one", { stage: "decided", decision: "hold", decidedAt: at(5) })],
      events: saved([], { stage: "decided", decision: "go", decidedAt: at(4).toISOString() }),
    };

    for (const tables of [went, stopped]) {
      expect(await undoable(tables, only("progress"))).toEqual(["last"]);
      expect(await undoable(tables, only("dismiss"))).toEqual([]);
    }
  });

  it("상품은 진행 표시가 없어 그 표시를 바꿀 수 없어도 되돌린다", async () => {
    const key = "canon:kodit-startup";
    const tables = {
      journeys: [journey("one", { bucketKey: key, stage: "decided", decision: "go", decidedAt: at(5) })],
      events: saved([], { stage: "guided", decision: null, decidedAt: null }).map((one) => ({ ...one, bucketKey: key })),
    };

    expect(await undoable(tables, { ...only("dismiss"), bucketKey: key })).toEqual(["last"]);
  });

  it("두 표시를 건드리지 않는 저장은 표시를 바꿀 수 없어도 되돌린다", async () => {
    const tables = { journeys: [journey("one", { stage: "guided" })], events: saved([], { stage: "found" }) };

    expect(await undoable(tables, only())).toEqual(["last"]);
  });
});

const lineOf = async (tables: Tables, id: string, over: Partial<JourneyHistoryRequest> = {}) =>
  (await history(tables, over)).lines.find((line) => line.id === id);
const kindsOf = (lines: readonly HistoryLine[]) => lines.map((line) => line.kind);
const editsIn = (lines: readonly HistoryLine[]) => lines.flatMap((line) => (line.kind === "outcome" ? [line.id] : []));
const created = { at: at(5).toISOString(), byName: "김담당", action: "create" };
const changed = (when: Date, changes: Record<string, { from: unknown; to: unknown }>) => ({
  at: when.toISOString(),
  byName: "김담당",
  action: "update",
  changes,
});
const staged = changed(at(5), { stage: { from: "applied", to: "selected" } });
const receipt = { id: "upload-0001", name: "접수증.pdf" };
const side = (version: number, did: string) => ({ on: "outcome", id: "o1", version, did });
const onOutcome = (action: string, sides: object[], basis?: object) =>
  event(action, action, 3, {
    refKind: "outcome",
    refId: "o1",
    before: { saved: { version: 3, company: 1, sides, ...(basis && { basis }) } },
  });

describe("기록 줄의 근거", () => {
  const basis = { files: ["upload-0001"], receiptNo: "R-100" };
  const row = (over: Partial<OutcomeStoredRow> = {}) => outcome({ version: 1, files: [receipt], history: [created], ...over });
  const applied: Tables = {
    events: [onOutcome("apply", [side(1, "create")], basis)],
    outcomes: [row()],
    uploads: [{ id: "upload-0001", createdAt: at(5) }],
  };

  it("접수증과 번호를 적은 신청은 그 줄 하나에 파일 이름 · 번호 · 신청한 날을 싣는다", async () => {
    const { lines } = await history(applied);

    expect(kindsOf(lines)).toEqual(["found", "event"]);
    expect(lines[1]).toMatchObject({ attempt: 1, files: ["접수증.pdf"], receiptNo: "R-100", appliedOn: "2026-03-02" });
    expect(lines[1]).not.toHaveProperty("confirmed");
  });

  it("덧붙인 글을 볼 수 없으면 파일 이름과 번호가 없다", async () => {
    const line = await lineOf(applied, "apply", { seesMemo: false });

    expect(line).toMatchObject({ appliedOn: "2026-03-02" });
    expect(line).not.toHaveProperty("files");
    expect(line).not.toHaveProperty("receiptNo");
  });

  it("성과 줄에서 찾지 못한 파일 번호와 빈 접수 번호는 싣지 않는다", async () => {
    const line = await lineOf({ events: [onOutcome("apply", [side(1, "create")], { files: ["upload-9999"], receiptNo: "" })], outcomes: [row()] }, "apply");

    expect(line).toMatchObject({ appliedOn: "2026-03-02" });
    expect(line).not.toHaveProperty("files");
    expect(line).not.toHaveProperty("receiptNo");
  });

  it("지워진 성과 줄에는 신청한 날이 없다", async () => {
    const line = await lineOf({ ...applied, outcomes: [row({ deletedAt: at(6) })] }, "apply");

    expect(line).toMatchObject({ receiptNo: "R-100" });
    expect(line).not.toHaveProperty("appliedOn");
  });

  it("볼 수 없는 종류의 성과 줄을 가리키는 기록에는 파일 · 번호 · 신청한 날이 없다", async () => {
    const line = await lineOf({ ...applied, outcomes: [row({ kind: "cert" })] }, "apply", { mayUseKind: (kind) => kind !== "cert" });

    expect(line).toMatchObject({ kind: "event" });
    for (const field of ["files", "receiptNo", "appliedOn"]) expect(line).not.toHaveProperty(field);
  });

  it("올라온 파일을 확인하고 남긴 결과는 그 표시와 파일 이름을 싣고, 파일 줄은 따로 없다", async () => {
    const { lines } = await history({
      events: [onOutcome("result", [side(2, "update")], { files: ["upload-0001"], confirmed: true })],
      outcomes: [outcome({ version: 2, files: [receipt], history: [{ ...created, at: at(2).toISOString() }, staged] })],
    });

    expect(kindsOf(lines)).toEqual(["found", "outcome", "event"]);
    expect(lines[2]).toMatchObject({ confirmed: true, files: ["접수증.pdf"] });
    expect(lines[2]).not.toHaveProperty("appliedOn");
  });

  it("탈락하며 붙인 통보서는 성과 줄이 아니라 실패 기록에 있어도 이름을 싣는다", async () => {
    const tables: Tables = {
      events: [onOutcome("result", [side(2, "update")], { files: ["upload-0002"] })],
      outcomes: [outcome({ version: 2, files: [receipt] })],
      failures: [{ outcomeId: "o1", version: 1, files: [{ uploadId: "upload-0002", fileName: "탈락 통보서.pdf" }] }],
    };

    expect(await lineOf(tables, "result")).toMatchObject({ files: ["탈락 통보서.pdf"] });
    expect(await lineOf(tables, "result", { seesMemo: false })).not.toHaveProperty("files");
  });

  it("되돌림 줄은 되돌린 저장의 마지막 기록 줄을 가리킨다", async () => {
    const events = [
      event("guide", "guide", 3, { at: at(6) }),
      event("decide", "decide", 3, { at: at(6), seq: 1 }),
      event("undo", "undo", 4, { at: at(7), refKind: "event", refId: "guide" }),
    ];

    expect(await lineOf({ events }, "undo")).toMatchObject({ undid: "decide" });
    expect(await lineOf({ events }, "guide")).not.toHaveProperty("undid");
  });
});

describe("겹치는 줄 빼기", () => {
  it("성과 탭에서 금액만 고친 줄은 남는다", async () => {
    const { lines } = await history({
      events: [onOutcome("result", [side(2, "update")])],
      outcomes: [
        outcome({
          version: 3,
          history: [{ ...created, at: at(2).toISOString() }, staged, changed(at(7), { amount: { from: null, to: 100 } })],
        }),
      ],
    });

    expect(editsIn(lines)).toEqual(["o1#0", "o1#2"]);
  });

  const followed = (action: string, result: string | null = null) =>
    event(action, action, 3, { via: "outcome", refKind: "outcome", refId: "o1", result, before: { saved: { version: 3, sides: [] } } });
  const toStage = (to: string) => changed(at(5), { stage: { from: "", to } });

  it.each([
    ["apply", null, "applied"],
    ["link", null, "applied"],
    ["settle", null, "applied"],
    ["result", "approved", "selected"],
    ["result", "rejected", "failed"],
    ["result", "dropped", "failed"],
  ])("다른 화면에서 저장해 따라온 %s(%s) 줄이 있으면 새로 적은 이력과 %s 이력은 뺀다", async (action, result, to) => {
    const { lines } = await history({
      events: [followed(action, result)],
      outcomes: [
        outcome({
          version: 4,
          history: [created, toStage(to), changed(at(7), { memo: { from: "", to: "메모" } }), changed(at(8), { amount: { from: null, to: 100 } })],
        }),
      ],
    });

    expect(editsIn(lines)).toEqual(["o1#2", "o1#3"]);
    expect(lines.map((line) => line.id)).toContain(action);
  });

  it("따라온 줄이 말하지 않는 단계로 바꾼 이력은 남는다", async () => {
    const stages = ["applied", "selected", "guaranteed", "received", "failed"].map(toStage);
    const kept = async (...events: EventRow[]) =>
      editsIn((await history({ events, outcomes: [outcome({ version: 5, history: stages })] })).lines);

    expect(await kept(followed("apply"), followed("result", "approved"))).toEqual(["o1#2", "o1#3", "o1#4"]);
    expect(await kept(followed("apply"))).toEqual(["o1#1", "o1#2", "o1#3", "o1#4"]);
  });

  it("결과 확인을 되돌리면 그때 확인한 파일의 줄이 다시 보인다", async () => {
    const confirmed = onOutcome("result", [side(2, "update")], { files: ["upload-0001"], confirmed: true });
    const undo = event("undo", "undo", 4, { at: at(8), refKind: "event", refId: "result" });
    const files = async (...events: EventRow[]) =>
      (await history({ events, outcomes: [outcome({ version: 3, files: [receipt] })] })).lines.flatMap((line) => (line.kind === "file" ? [line.name] : []));

    expect(await files(confirmed)).toEqual([]);
    expect(await files(confirmed, undo)).toEqual(["접수증.pdf"]);
  });

  it("신청을 되돌려 지워진 성과 줄의 접수증은 다시 보이지 않는다", async () => {
    const { lines } = await history({
      events: [
        onOutcome("apply", [side(1, "create")], { files: ["upload-0001"] }),
        event("undo", "undo", 4, { at: at(8), refKind: "event", refId: "apply" }),
      ],
      outcomes: [outcome({ version: 2, deletedAt: at(8), files: [receipt], history: [created, { ...created, action: "delete" }] })],
    });

    expect(kindsOf(lines)).toEqual(["found", "event", "event"]);
  });

  it("성과 탭에서 신청을 새로 적어 따라온 건은 신청 한 줄만 남는다", async () => {
    const followed = event("apply", "apply", 3, { refKind: "outcome", refId: "o1", before: { saved: { version: 3, sides: [] } } });
    const { lines } = await history({ events: [followed], outcomes: [outcome({ version: 1, history: [created] })] });

    expect(kindsOf(lines)).toEqual(["found", "event"]);
  });

  it("결과를 되돌리며 성과 줄에 남은 이력은 되돌림 줄과 겹쳐 뺀다", async () => {
    const restored = changed(at(8), { stage: { from: "selected", to: "applied" } });
    const { lines } = await history({
      events: [onOutcome("result", [side(2, "update")]), event("undo", "undo", 4, { at: at(8), refKind: "event", refId: "result" })],
      outcomes: [
        outcome({
          version: 4,
          history: [{ ...created, at: at(2).toISOString() }, staged, restored, changed(at(9), { amount: { from: null, to: 100 } })],
        }),
      ],
    });

    expect(editsIn(lines)).toEqual(["o1#0", "o1#3"]);
  });

  it("새로 적은 신청을 되돌려 지워진 성과 줄의 이력은 뺀다", async () => {
    const { lines } = await history({
      events: [onOutcome("apply", [side(1, "create")]), event("undo", "undo", 4, { at: at(8), refKind: "event", refId: "apply" })],
      outcomes: [outcome({ version: 2, deletedAt: at(8), history: [created, { ...created, at: at(8).toISOString(), action: "delete" }] })],
    });

    expect(editsIn(lines)).toEqual([]);
  });

  it("이력이 잘린 성과 줄도 그 저장이 남긴 판의 줄만 뺀다", async () => {
    const entries = Array.from({ length: 200 }, (_, index) => changed(at(2, index), { amount: { from: index, to: index + 1 } }));
    const { lines } = await history({
      events: [onOutcome("result", [side(202, "update")])],
      outcomes: [outcome({ version: 203, history: entries })],
    });
    const ids = editsIn(lines);

    expect(ids).toHaveLength(199);
    expect(ids.slice(-2)).toEqual(["o1#197", "o1#199"]);
  });
});

describe("서류 줄", () => {
  const BUCKET: DeadlineBucket = {
    bucketKey: "one",
    repAnnouncementId: "a1",
    announcementIds: ["a1"],
    title: "one 지원",
    agency: "진흥원",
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
  const docsWith = (over: Partial<ReadSource> = {}): JourneyHistoryRequest["docs"] => ({
    read: {
      companies: async () => [],
      buckets: async () => [BUCKET],
      matchCounts: async () => [],
      matches: async () => [],
      matchKeys: async () => [],
      progress: async () => [],
      announcements: async () => [NOTICE],
      companyFiles: async () => new Map([["1234567890", [{ url: "u", name: "통장사본.pdf" }]]]),
      lastRun: async () => null,
      ...over,
    },
    now: at(9),
    isDayOff: () => false,
  });
  const mark = (docKey: string, updatedBy: string, updatedAt: Date, state = "ready") => ({
    customerKey: KEY,
    ownerName: "",
    bucketKey: "one",
    docKey,
    state,
    updatedBy,
    updatedAt,
  });
  const docLinesOf = async (marks: NonNullable<Tables["docs"]>, over: Partial<JourneyHistoryRequest> = { docs: docsWith() }) =>
    (await history({ docs: marks }, over)).lines.filter((line) => line.kind === "docs");

  it("날이 다른 두 묶음은 그날까지 준비된 수가 쌓인다", async () => {
    const lines = await docLinesOf([mark("bizReg", "김담당", at(4)), mark("labor", "김담당", at(6), "skip")]);

    expect(lines).toStrictEqual([
      { kind: "docs", id: "docs:2026-03-04:김담당", at: at(4), byName: "김담당", total: 3, done: 2, canUndo: false },
      { kind: "docs", id: "docs:2026-03-06:김담당", at: at(6), byName: "김담당", total: 3, done: 3, canUndo: false },
    ]);
  });

  it("같은 날 두 사람은 줄이 둘이고 수는 그날의 것이다. 줄의 때는 마지막으로 누른 때다", async () => {
    const lines = await docLinesOf([mark("bizReg", "김담당", at(4)), mark("labor", "이담당", at(4, 5)), mark("bank", "김담당", at(4, 9))]);

    expect(lines).toMatchObject([
      { byName: "이담당", at: at(4, 5), total: 3, done: 3 },
      { byName: "김담당", at: at(4, 9), total: 3, done: 3 },
    ]);
  });

  it("목록에 없는 서류 표시는 세지 않고, 그 표시뿐인 묶음은 줄이 없다", async () => {
    const lines = await docLinesOf([mark("옛 서류", "이담당", at(4)), mark("bizReg", "김담당", at(6))]);

    expect(lines).toMatchObject([{ byName: "김담당", total: 3, done: 2 }]);
  });

  it("필요한 서류를 셀 수 없으면 몇 개 가운데인지 없이 그날까지 표시한 수를 싣는다", async () => {
    const marks = [mark("bizReg", "김담당", at(4)), mark("옛 서류", "김담당", at(6))];
    const counted = [
      { total: null, done: 1 },
      { total: null, done: 2 },
    ];

    expect(await docLinesOf(marks, {})).toMatchObject(counted);
    expect(await docLinesOf(marks, { docs: docsWith({ buckets: async () => [] }) })).toMatchObject(counted);
  });

  it("서류를 읽다 실패하면 그대로 알린다", async () => {
    const failing = docsWith({
      announcements: async () => {
        throw new Error("읽기 실패");
      },
    });

    await expect(docLinesOf([mark("bizReg", "김담당", at(4))], { docs: failing })).rejects.toThrow("읽기 실패");
  });
});

describe("업무 현황 줄", () => {
  const groups: StepGroup[] = [
    {
      name: "준비",
      steps: [
        { id: "s1", label: "신청서 작성", status: "대기" },
        { label: "서류 모으기", status: "대기" },
      ],
    },
  ];
  const unnamed = ensureStepIds(groups).groups[0].steps[1].id!;
  type Work = NonNullable<Tables["work"]>[number];
  const record = (id: string, minute: number, over: Partial<Work>): Work => ({
    id,
    trackId: "t1",
    stepId: "s1",
    kind: "step_changed",
    noteKind: null,
    body: "",
    changes: null,
    authorName: "김담당",
    createdAt: at(8, minute),
    ...over,
  });
  const tables: Tables = {
    progress: [{ customerKey: KEY, trackId: "t1" }],
    tracks: [{ id: "t1", stepGroups: groups }],
    work: [
      record("done", 1, { changes: { before: { status: "대기" }, after: { status: "완료" } } }),
      record("renamed", 2, { changes: { before: { label: "신청서" }, after: { label: "신청서 작성" } } }),
      record("memo", 3, { kind: "note", noteKind: "memo", stepId: unnamed, body: "기관에 문의함" }),
      record("stuck", 4, { body: "서류가 없음", changes: { after: { status: "막힘" } } }),
      record("gone", 5, { stepId: "removed", changes: { after: { status: "신청" } } }),
    ],
  };
  const workOf = async (over: Partial<JourneyHistoryRequest> = {}) =>
    (await history(tables, over)).lines.flatMap((line) =>
      line.kind === "work" ? [{ id: line.id, step: line.step, status: line.status, body: line.body }] : [],
    );

  it("단계 이름과 바꾼 상태를 싣고, 상태도 글도 없는 변경은 뺀다", async () => {
    expect(await workOf()).toStrictEqual([
      { id: "done", step: "신청서 작성", status: "완료", body: undefined },
      { id: "memo", step: "서류 모으기", status: undefined, body: "기관에 문의함" },
      { id: "stuck", step: "신청서 작성", status: "막힘", body: "서류가 없음" },
      { id: "gone", step: "", status: "신청", body: undefined },
    ]);
    expect(await lineOf(tables, "done")).not.toHaveProperty("body");
    expect(await lineOf(tables, "memo")).not.toHaveProperty("status");
  });

  it("덧붙인 글을 볼 수 없으면 메모 줄은 없고 상태를 바꾼 줄은 글 없이 남는다", async () => {
    expect((await workOf({ seesMemo: false })).map((line) => [line.id, line.body])).toEqual([
      ["done", undefined],
      ["stuck", undefined],
      ["gone", undefined],
    ]);
  });
});

describe("돌아보기의 막힌 점", () => {
  const reviews = [{ ...review, blockerKinds: ["docs", 3, "fund"] }];

  it("그 도전의 마지막 돌아보기 기록 줄에 싣고 따로 줄을 내지 않는다", async () => {
    const { lines } = await history({ reviews, events: [event("first", "review", 2), event("last", "review", 3, { at: at(6) })] });

    expect(kindsOf(lines)).toEqual(["found", "event", "event"]);
    expect(lines[1]).not.toHaveProperty("blockerKinds");
    expect(lines[2]).toMatchObject({ blockerKinds: ["docs", "fund"] });
  });

  it("돌아보기 기록을 되돌렸으면 글만 남은 돌아보기 줄을 낸다", async () => {
    const events = [event("first", "review", 2), event("undo", "undo", 3, { at: at(6), refKind: "event", refId: "first" })];
    const { lines } = await history({ reviews, events });

    expect(lines.find((line) => line.id === "first")).not.toHaveProperty("blockerKinds");
    expect(lines.at(-1)).toStrictEqual({
      kind: "review",
      id: "r1",
      at: at(9),
      byName: "김담당",
      attempt: 1,
      blockerKinds: ["docs", "fund"],
      canUndo: false,
    });
  });
});
