/** 정책 단계 읽기(NO.1092). */
import { describe, expect, it, vi } from "vitest";
import type { GuideLoaded } from "../policy-deadline/guide-load";
import { ownKeysOf } from "../policy-deadline/guide-load";
import type { GuideStageRow } from "../policy-deadline/guide-types";
import type { DeadlineBucket } from "../policy-deadline/types";
import { BLOCK_WHYS } from "../policy-journey/codes";
import type { JudgedFits, LoadFits } from "../policy-work/no-fits";
import { CLOCK, TODAY, customerFacts, isDayOff } from "./every-state.fixture";
import type { DutyCompany, LoadContext } from "./load-context";
import type { MarkReader, StoredMarkRow } from "./read-contact";
import { type JourneyReadDb, journeyReader } from "./read-journeys";
import { type MoneyReadDb, outcomeRows } from "./read-money";
import { buildDuties } from "./rules";

type Row = Record<string, unknown>;

/** 조건을 실제로 거르고, 고른 칸만 돌려주는 메모리 표. */
function table(rows: Row[]) {
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([column, wanted]) => {
      if (wanted === null) return (row[column] ?? null) === null;
      if (typeof wanted !== "object") return row[column] === wanted;
      const { in: list } = wanted as { in?: unknown[] };
      if (!list) throw new Error(`모르는 조건: ${column}`);
      return list.includes(row[column]);
    });
  return {
    findMany: vi.fn(async ({ where, select }: { where: Row; select: Row }) =>
      rows.filter((row) => matches(row, where)).map((row) => Object.fromEntries(Object.keys(select).map((c) => [c, row[c] ?? null]))),
    ),
  };
}

const KEY = "b:1234567890";
const PHONE = "p:01012345678";
const at = (day: string) => new Date(`${day}T01:00:00.000Z`);

const stage = (over: Partial<GuideStageRow> = {}): GuideStageRow => ({
  id: "j1",
  customerKey: KEY,
  ownerName: "",
  bucketKey: "b1",
  title: "청년 창업 자금",
  stage: "found",
  decision: null,
  decisionReason: "",
  decidedAt: null,
  decidedBy: "",
  retriedAt: null,
  followUpAt: null,
  version: 2,
  result: null,
  attempt: 1,
  applyEnd: "2026-12-31",
  firstSeenAt: at("2026-12-01"),
  guidedAt: null,
  appliedAt: null,
  closedAt: null,
  dutySince: null,
  dueAt: null,
  urgentSince: null,
  goneAt: null,
  ...over,
});

const bucket = (over: Partial<DeadlineBucket> = {}): DeadlineBucket => ({
  bucketKey: "b1",
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  title: "묶음 이름",
  agency: "",
  category: "",
  url: "",
  applyEnd: new Date("2027-01-09T15:00:00.000Z"),
  ...over,
});

function company({
  key = KEY,
  aliases = [] as string[],
  name = "가나상사",
  stages = [stage()],
  buckets = [] as DeadlineBucket[],
  nextContact = null as string | null,
  /** 통화에서 읽은 약속까지 합친 다음 연락일. 안 적으면 저장된 날과 같다. */
  mergedNext = undefined as string | undefined,
  lastContact = null as string | null,
  /** 연달아 전화를 안 받은 횟수. */
  missed = 0,
} = {}): DutyCompany {
  const row = { customerKey: key, aliases, companyName: name, owner: "", ownerHasAccount: true, region: "", industry: "" };
  const matches = stages.map((s) => ({
    bucket: bucket({ bucketKey: s.bucketKey }),
    tier: "high",
    unstructured: false,
    amountMaxWon: null,
    stage: s,
    inProgress: false,
    dismissed: false,
  }));
  const loaded = {
    company: { matches },
    stateRow: { state: { nextContact: mergedNext ?? nextContact }, stored: { nextContact, lastContact, missed } },
    stages: new Map(stages.map((s) => [s.bucketKey, s])),
    buckets: new Map(buckets.map((b) => [b.bucketKey, b])),
  } as unknown as GuideLoaded;
  return { key, name, keys: ownKeysOf(row), row, loaded, signal: null };
}

const context = (companies: DutyCompany[]): LoadContext => ({ companies, now: CLOCK.now, today: TODAY, isDayOff });

const review = (over: Row = {}): Row => ({ customerKey: KEY, ownerName: "", bucketKey: "b1", attempt: 1, ...over });

const outcomeRow = (over: Row = {}): Row => ({
  id: "o1",
  customerKey: KEY,
  companyName: "가나상사",
  kind: "fund",
  policyName: "청년창업 자금",
  stage: "applied",
  appliedAt: "2026-12-01",
  selectedAt: null,
  guaranteedAt: null,
  receivedAt: null,
  failedAt: null,
  amount: null,
  needsReview: false,
  version: 1,
  deletedAt: null,
  bucketKey: null,
  bucketAttempt: null,
  createdAt: at("2026-12-10"),
  updatedAt: at("2026-12-10"),
  files: [],
  ...over,
});

function fake({ reviews = [] as Row[], outcomes = [] as Row[], events = [] as Row[], journeys = [] as Row[], uploads = [] as Row[] } = {}) {
  const tables = {
    consultingPolicyReview: table(reviews),
    customerOutcome: table(outcomes),
    consultingPolicyJourneyEvent: table(events),
    consultingPolicyJourney: table(journeys),
    upload: table(uploads),
  };
  return { tables, db: tables as unknown as JourneyReadDb & MoneyReadDb };
}

/** 고객과 정한 시각은 표시에서 읽는다. 여기서는 표시가 없다. */
const noMarks: MarkReader = async () => new Map();
/** 판정을 받은 적이 없는 고객. */
const noFits: LoadFits = async () => new Map();

async function read(data: Parameters<typeof fake>[0] = {}, companies = [company()], marks = noMarks, fits = noFits) {
  const journeys = companies.flatMap(({ loaded }) => [...loaded.stages.values()].map(({ id }) => ({ id, appliedRef: "", suggestDismissed: "" })));
  const { db, tables } = fake({ journeys, ...data });
  const got = await journeyReader(db, outcomeRows(db), marks, fits)(context(companies));
  return { tables, got, rows: got.get(companies[0]!.key)! };
}

describe("단계 줄", () => {
  it("정책 묶음이 있으면 묶음의 이름과 마감을 쓴다", async () => {
    const [row] = (await read({}, [company({ buckets: [bucket()] })])).rows;
    expect(row).toEqual({
      id: "j1",
      bucketKey: "b1",
      title: "묶음 이름",
      attempt: 1,
      version: 2,
      applyEnd: "2027-01-10",
      fit: "reading",
      gone: false,
      guideDue: null,
      followUpOn: null,
      wait: null,
      firstSeenOn: "2026-12-01",
      closedOn: null,
      linkHint: null,
      newFileOn: null,
      stage: "found",
      decision: null,
      result: null,
      guidedAt: null,
      decidedAt: null,
      retriedAt: null,
      appliedAt: null,
      reviewed: false,
      pays: "grant",
      amount: null,
    });
  });

  it.each([
    ["정책자금", "청년 창업 자금", "loan"],
    ["고용·인력", "청년일자리도약장려금", "hire"],
    ["고용·인력", "고용촉진장려금", "hire"],
    ["고용·인력", "일터 안전 컨설팅", "grant"],
    ["기술개발", "채용 연계 연구개발", "grant"],
  ])("분야 %s 의 「%s」 은 받는 돈이 %s 이다", async (category, title, pays) => {
    const buckets = [bucket({ category, title, amountText: "최대 1억 원" })];
    expect((await read({}, [company({ buckets })])).rows[0]).toMatchObject({ pays, amount: "최대 1억 원" });
  });

  it("묶음이 없으면 돈의 종류를 비워 둔다", async () => {
    const row = (await read()).rows[0]!;
    expect([row.pays, row.amount]).toEqual([undefined, undefined]);
  });

  it("상시 묶음은 마감이 없고, 묶음이 없으면 저장된 이름과 마감이다", async () => {
    const always = (await read({}, [company({ buckets: [bucket({ applyEnd: null })] })])).rows[0]!;
    const stored = (await read()).rows[0]!;
    expect([always.applyEnd, stored.title, stored.applyEnd]).toEqual([null, "청년 창업 자금", "2026-12-31"]);
  });

  it("단계 칸 · 사라짐 · 날짜를 옮긴다", async () => {
    const times = {
      guidedAt: at("2026-12-02"),
      decidedAt: at("2026-12-03"),
      retriedAt: at("2026-12-04"),
      appliedAt: at("2026-12-05"),
    };
    const saved = stage({
      ...times,
      stage: "closed",
      decision: "go",
      result: "approved",
      followUpAt: new Date("2026-12-06T16:00:00.000Z"),
      firstSeenAt: new Date("2026-11-30T16:00:00.000Z"),
      closedAt: new Date("2026-12-07T16:00:00.000Z"),
      goneAt: at("2026-12-08"),
    });
    expect((await read({}, [company({ stages: [saved] })])).rows[0]).toMatchObject({
      ...times,
      stage: "closed",
      decision: "go",
      result: "approved",
      followUpOn: "2026-12-07",
      firstSeenOn: "2026-12-01",
      closedOn: "2026-12-08",
      gone: true,
    });
  });

  it("안내 기한은 차례가 된 때와 기한이 모두 있을 때만, 시각은 24시간 기한일 때만", async () => {
    const dueAt = new Date("2026-12-22T16:00:00.000Z");
    const dueOf = async (over: Partial<GuideStageRow>) => (await read({}, [company({ stages: [stage(over)] })])).rows[0]!.guideDue;
    expect(await dueOf({ dutySince: at("2026-12-21"), dueAt })).toEqual({ on: "2026-12-23", at: null });
    expect(await dueOf({ dutySince: at("2026-12-21"), dueAt, urgentSince: at("2026-12-22") })).toEqual({
      on: "2026-12-23",
      at: dueAt.toISOString(),
    });
    expect(await dueOf({ dutySince: at("2026-12-21") })).toBeNull();
    expect(await dueOf({ dueAt })).toBeNull();
  });

  it("단계 줄이 없는 고객도 빈 목록을 받는다", async () => {
    expect((await read({}, [company({ stages: [] })])).got).toEqual(new Map([[KEY, []]]));
  });
});

describe("정한 시각 · 안 받은 날 수 · 막힘", () => {
  const event = (action: string, day: string, over: Row = {}): Row => ({
    id: `e-${action}-${day}`,
    journeyId: "j1",
    customerKey: KEY,
    bucketKey: "b1",
    attempt: 1,
    at: at(day),
    seq: 0,
    action,
    fromStage: "guided",
    toStage: "guided",
    decision: null,
    before: null,
    via: "track",
    byUserId: "u1",
    byName: "김담당",
    refKind: null,
    refId: null,
    memo: "",
    ...over,
  });
  const guided = (over: Partial<GuideStageRow> = {}) => stage({ stage: "guided", guidedAt: at("2026-12-10"), ...over });
  const extrasOf = async (events: Row[], over: Partial<GuideStageRow> = {}, marks?: MarkReader, target: Partial<Parameters<typeof company>[0]> = {}) => {
    const { followUpTime, missedCount, blocked } = (await read({ events }, [company({ stages: [guided(over)], ...target })], marks)).rows[0]!;
    return { followUpTime, missedCount, blocked };
  };
  const none = { followUpTime: undefined, missedCount: undefined, blocked: undefined };

  it("사람이 고른 시각만 읽고, 옛 저장의 오전 9시와 오후 1시는 시각으로 보지 않는다", async () => {
    expect(await extrasOf([], { followUpAt: new Date("2026-12-29T14:30:01+09:00") })).toEqual({ ...none, followUpTime: "14:30" });
    for (const time of ["09:00", "13:00"]) expect(await extrasOf([], { followUpAt: new Date(`2026-12-29T${time}:00+09:00`) })).toEqual(none);
  });

  it("고객과 잡은 날이면 표시에서 읽고, 표시를 못 읽어도 줄은 낸다", async () => {
    const mark = { nextAt: "2026-12-29 14:30", updatedAt: at("2026-12-20") } as unknown as StoredMarkRow;
    const target = { nextContact: "2026-12-29" };
    const marks: MarkReader = async () => new Map([[KEY, [mark]]]);
    expect(await extrasOf([], {}, marks, target)).toEqual({ ...none, followUpTime: "14:30" });
    expect(await extrasOf([], { followUpAt: at("2026-12-29") }, marks, target)).toEqual(none);
    const broken: MarkReader = async () => Promise.reject(new Error("표를 못 읽음"));
    expect(await extrasOf([], {}, broken, target)).toEqual(none);
  });

  // 다시 볼 날이 있는 줄만 단계 기록을 읽는다.
  const waiting = { followUpAt: at("2026-12-29") };

  it("이어서 안 받은 날을 세고, 고객의 말을 적은 뒤로 다시 센다", async () => {
    const missed = [event("missed", "2026-12-18"), event("missed", "2026-12-21"), event("missed", "2026-12-21", { id: "e-again", seq: 1 })];
    expect(await extrasOf(missed, waiting)).toEqual({ ...none, missedCount: 2 });
    expect(await extrasOf([...missed, event("delay", "2026-12-22")], waiting)).toEqual({ ...none, missedCount: 2 });
    expect(await extrasOf([...missed, event("guide", "2026-12-22")], waiting)).toEqual(none);
    expect(await extrasOf([missed[0]!, event("guide", "2026-12-19"), missed[1]!], waiting)).toEqual({ ...none, missedCount: 1 });
  });

  it("막힘은 미뤄도 남고, 안 받음이나 고객의 말을 적으면 풀린다", async () => {
    const stuck = event("stuck", "2026-12-21", { memo: `${BLOCK_WHYS.no_docs}\n세무서가 쉬는 날` });
    const blocked = { reason: "no_docs", memo: "세무서가 쉬는 날" };
    expect(await extrasOf([stuck], waiting)).toEqual({ ...none, blocked });
    expect(await extrasOf([stuck, event("delay", "2026-12-22")], waiting)).toEqual({ ...none, blocked });
    expect(await extrasOf([stuck, event("missed", "2026-12-22")], waiting)).toEqual({ ...none, missedCount: 1 });
    expect(await extrasOf([stuck, event("guide", "2026-12-22")], waiting)).toEqual(none);
    expect(await extrasOf([event("stuck", "2026-12-21", { memo: "예전 막힘" })], waiting)).toEqual(none);
  });
});

describe("다시 볼 날을 누가 정했나", () => {
  const event = (action: string, day: string): Row => ({
    id: `e-${action}`,
    journeyId: "j1",
    customerKey: KEY,
    bucketKey: "b1",
    attempt: 1,
    at: at(day),
    seq: 0,
    action,
    fromStage: "guided",
    toStage: "guided",
    decision: null,
    before: null,
    via: "track",
    byUserId: "u1",
    byName: "김담당",
    refKind: null,
    refId: null,
    memo: "",
  });
  const byOf = async (events: Row[], over: Partial<GuideStageRow>, target: Partial<Parameters<typeof company>[0]> = {}) =>
    (await read({ events }, [company({ stages: [stage({ stage: "guided", guidedAt: at("2026-12-10"), ...over })], ...target })])).rows[0]!.followUpBy;
  const waiting = { followUpAt: at("2026-12-29") };

  it("우리가 미룬 날만 미룬 날이다", async () => {
    expect(await byOf([event("guide", "2026-12-10"), event("delay", "2026-12-21")], waiting)).toBe("delayed");
    expect(await byOf([event("delay", "2026-12-21"), event("decide", "2026-12-22")], waiting)).toBeUndefined();
    expect(await byOf([], waiting)).toBeUndefined();
    expect(await byOf([], {})).toBeUndefined();
  });

  it("고객이 다시 걸어 달라고 한 날은 미룬 날이 아니고, 그 전에 안 받은 횟수와 막힘은 끝난다", async () => {
    const again = { ...event("delay", "2026-12-22"), memo: "다시 걸어 달라고 함" };
    const before = [event("missed", "2026-12-20"), { ...event("stuck", "2026-12-21"), memo: BLOCK_WHYS.ask_lead }];
    const target = [company({ stages: [stage({ stage: "guided", guidedAt: at("2026-12-10"), ...waiting })] })];
    const row = async (...events: Row[]) => (await read({ events }, target)).rows[0]!;
    expect(await row(...before)).toMatchObject({ missedCount: 1, blocked: { reason: "ask_lead" } });
    const called = await row(...before, again);
    for (const key of ["followUpBy", "missedCount", "blocked"]) expect(called[key as "followUpBy"]).toBeUndefined();
    // 그 뒤에 우리가 미루면 다시 미룬 날이다.
    expect((await row(again, { ...event("delay", "2026-12-23"), id: "e-later" })).followUpBy).toBe("delayed");
  });

  it("답과 서류를 다시 부탁한 날은 그것이 마지막 이동이고 받기로 한 날이 있을 때만 싣는다", async () => {
    const asked = { ...event("delay", "2026-12-22"), memo: "답과 서류를 다시 부탁함" };
    const askedBy = async (events: Row[], over: Partial<GuideStageRow> = waiting) =>
      (await read({ events }, [company({ stages: [stage({ stage: "guided", guidedAt: at("2026-12-10"), ...over })] })])).rows[0]!.askedBy;
    expect(await askedBy([asked])).toBe("2026-12-29");
    expect(await askedBy([event("delay", "2026-12-22")])).toBeUndefined();
    expect(await askedBy([asked, { ...event("delay", "2026-12-23"), id: "e-later" }])).toBeUndefined();
    expect(await askedBy([asked], {})).toBeUndefined();
  });

  it("고객사의 다음 연락일에서 온 날은, 안 받아서 잡은 날인지 가린다", async () => {
    const called = (missed: number) => ({ nextContact: "2026-12-23", lastContact: "2026-12-22", missed });
    expect(await byOf([], {}, called(1))).toBe("retry");
    expect(await byOf([], {}, called(0))).toBeUndefined();
    expect(await byOf([], {}, { ...called(1), nextContact: "2026-12-29" })).toBeUndefined();
  });

  it("안 받아서 잡은 날이면 전화를 건 날도 싣는다", async () => {
    const calledOn = async (missed: number) =>
      (await read({}, [company({ stages: [stage({ stage: "guided", guidedAt: at("2026-12-10") })], nextContact: "2026-12-23", lastContact: "2026-12-22", missed })])).rows[0]!.calledOn;
    expect(await calledOn(1)).toBe("2026-12-22");
    expect(await calledOn(0)).toBeUndefined();
  });
});

describe("다시 볼 날의 까닭", () => {
  const event = (action: string, over: Row = {}): Row => ({
    id: `e-${action}`,
    journeyId: "j1",
    customerKey: KEY,
    bucketKey: "b1",
    attempt: 1,
    at: at("2026-12-21"),
    seq: 0,
    action,
    fromStage: "guided",
    toStage: "guided",
    decision: null,
    before: null,
    via: "track",
    byUserId: "u1",
    byName: "김담당",
    refKind: null,
    refId: null,
    memo: "",
    ...over,
  });
  const later = stage({ stage: "guided", guidedAt: at("2026-12-10"), followUpAt: at("2026-12-29") });
  const waitOf = async (events: Row[], stages = [later]) => (await read({ events }, [company({ stages })])).rows[0]!.wait;

  it("마지막 이동이 전화를 안 받음 · 막힘이면 그 날과 까닭이다", async () => {
    expect(await waitOf([event("guide", { at: at("2026-12-10") }), event("missed")])).toEqual({ kind: "missed", on: "2026-12-21", why: "" });
    const stuck = event("stuck", { memo: "서류를 기다리는 중\n세금 서류" });
    expect(await waitOf([stuck])).toEqual({ kind: "stuck", on: "2026-12-21", why: "서류를 기다리는 중" });
  });

  it("뒤에 미뤘거나 그 저장을 되돌렸으면 까닭이 아니다", async () => {
    expect(await waitOf([event("missed"), event("delay", { at: at("2026-12-22") })])).toBeNull();
    expect(await waitOf([event("stuck"), event("undo", { at: at("2026-12-22"), refKind: "event", refId: "e-stuck" })])).toBeNull();
    expect(await waitOf([event("missed", { journeyId: "j9" })])).toBeNull();
  });

  it("전화번호 별칭에 남은 기록도 읽고, 번호를 함께 쓰는 업체의 기록은 줄 번호로 가른다", async () => {
    const companies = [
      company({ aliases: [PHONE], stages: [later] }),
      company({ key: "b:2222222222", name: "다라상사", aliases: [PHONE], stages: [{ ...later, id: "j2", customerKey: "b:2222222222" }] }),
    ];
    const events = [event("missed", { customerKey: PHONE }), event("stuck", { id: "e-other", journeyId: "j2", customerKey: PHONE, memo: "서류" })];
    const { got } = await read({ events }, companies);
    expect([...got.values()].map((rows) => rows[0]!.wait?.kind)).toEqual(["missed", "stuck"]);
  });

  it("담당자가 날을 정한 줄이 없으면 기록을 읽지 않는다", async () => {
    const { tables, rows } = await read({ events: [event("missed")] }, [company({ stages: [stage({ stage: "guided", guidedAt: at("2026-12-10") })] })]);
    expect(rows[0]!.wait).toBeNull();
    expect(tables.consultingPolicyJourneyEvent.findMany).not.toHaveBeenCalled();
  });

  it("고객 · 정책 열쇠로 좁혀 읽는다", async () => {
    const { tables } = await read({}, [company({ stages: [later, stage({ id: "j2", bucketKey: "b2" })] })]);
    expect(tables.consultingPolicyJourneyEvent.findMany.mock.calls[0]![0].where).toEqual({
      customerKey: { in: [KEY] },
      bucketKey: { in: ["b1"] },
      journeyId: { in: ["j1"] },
    });
  });
});

describe("심사 중에 올라온 새 파일", () => {
  const applied = stage({ stage: "applied", guidedAt: at("2026-12-03"), appliedAt: at("2026-12-09") });
  const files = [{ id: "f1", name: "접수증.pdf" }, { id: "f2", name: "통보서.pdf" }];
  const linked = outcomeRow({ bucketKey: "b1", bucketAttempt: 1, files });
  const data = {
    journeys: [{ id: "j1", appliedRef: "f1", suggestDismissed: "" }],
    outcomes: [linked],
    uploads: [{ id: "f1", createdAt: at("2026-12-09") }, { id: "f2", createdAt: at("2026-12-19") }],
  };
  const newFileOn = async (over: Partial<typeof data> & { events?: Row[] } = {}, row = applied) =>
    (await read({ ...data, ...over }, [company({ stages: [row] })])).rows[0]!.newFileOn;

  it("접수증보다 나중에 올린 파일이 있으면 그날이다", async () => {
    expect(await newFileOn()).toBe("2026-12-19");
    expect(await newFileOn({ uploads: [] })).toBeNull();
  });

  it("이번 도전의 「신청」 기록에 붙은 파일만 본다", async () => {
    expect(await newFileOn({ outcomes: [{ ...linked, bucketAttempt: 2 }] })).toBeNull();
    expect(await newFileOn({ outcomes: [{ ...linked, stage: "selected" }] })).toBeNull();
    expect(await newFileOn({}, { ...applied, stage: "closed", result: "approved" })).toBeNull();
  });

  it("파일이 올라온 뒤에 다시 볼 날을 정했으면 그날을 따른다", async () => {
    const later = { ...applied, followUpAt: at("2026-12-29") };
    const event = (on: string): Row => ({
      id: "e1", journeyId: "j1", customerKey: KEY, bucketKey: "b1", attempt: 1, at: at(on), seq: 0, action: "delay",
      fromStage: "applied", toStage: "applied", decision: null, before: null, via: "track", byUserId: "u1", byName: "김담당", memo: "",
    });
    expect(await newFileOn({ events: [event("2026-12-21")] }, later)).toBeNull();
    expect(await newFileOn({ events: [event("2026-12-18")] }, later)).toBe("2026-12-19");
  });

  it("신청한 정책이 없으면 묻지 않고, 여럿이어도 표마다 한 번만 묻는다", async () => {
    const none = (await read(data, [company()])).tables;
    expect(none.consultingPolicyJourney.findMany).not.toHaveBeenCalled();
    expect(none.upload.findMany).not.toHaveBeenCalled();
    const stages = [applied, { ...applied, id: "j2", bucketKey: "b2" }];
    const both = (await read({ ...data, outcomes: [linked, { ...linked, id: "o2", bucketKey: "b2" }] }, [company({ stages })])).tables;
    expect(both.consultingPolicyJourney.findMany).toHaveBeenCalledTimes(1);
    expect(both.upload.findMany).toHaveBeenCalledTimes(1);
  });
});

describe("고객과 잡은 날", () => {
  const PROMISED = "2027-01-04";
  const asked = (over: Partial<GuideStageRow> = {}) => stage({ stage: "guided", guidedAt: at("2026-12-10"), ...over });
  const held = (over: Partial<GuideStageRow> = {}) => asked({ stage: "decided", decision: "hold", decidedAt: at("2026-12-11"), ...over });
  const followUps = async (stages: GuideStageRow[], over: { mergedNext?: string } = {}) =>
    (await read({}, [company({ stages, nextContact: PROMISED, ...over })])).rows.map((row) => row.followUpOn);

  it("답을 기다리는 줄에 따로 정한 날이 없으면 고객과 잡은 날이 「다시 볼 날」이다", async () => {
    const stages = [
      asked(),
      held({ bucketKey: "b2" }),
      held({ bucketKey: "b3", followUpAt: at("2027-02-01") }),
      stage({ bucketKey: "b4" }),
      held({ bucketKey: "b5", decision: "go" }),
    ];
    expect(await followUps(stages)).toEqual([PROMISED, PROMISED, "2027-02-01", null, null]);
  });

  it("다음 연락일이 미룬 정책의 날이면 고객과 잡은 날이 아니다", async () => {
    expect(await followUps([asked(), held({ bucketKey: "b2", followUpAt: at(PROMISED) })])).toEqual([null, PROMISED]);
  });

  it("잡은 날 뒤에 안내했거나 답을 들은 줄에는 지난 약속을 쓰지 않는다", async () => {
    const stages = [
      asked({ guidedAt: at(PROMISED) }),
      asked({ bucketKey: "b2", guidedAt: at("2027-01-05") }),
      held({ bucketKey: "b3", decidedAt: at("2027-01-05") }),
    ];
    expect(await followUps(stages)).toEqual([PROMISED, null, null]);
  });

  it("통화에서 읽은 약속을 합치기 전의 저장된 날을 쓴다", async () => {
    expect(await followUps([asked()], { mergedNext: "2026-12-30" })).toEqual([PROMISED]);
  });

  it("답 받기 줄이 5근무일 뒤가 아니라 고객과 잡은 날에 뜬다", async () => {
    const { rows } = await read({}, [company({ stages: [held({ applyEnd: "2027-01-29" })], nextContact: PROMISED })]);
    const { duties } = buildDuties({ customers: [customerFacts({ journeys: rows })], loose: null }, CLOCK);
    expect(duties.filter((d) => d.kind === "answer").map((d) => d.dueOn)).toEqual([PROMISED]);
  });
});

describe("돌아보기", () => {
  it("같은 정책의 같은 회차를 적었을 때만 true", async () => {
    const reviewedBy = async (row: Row) => (await read({ reviews: [row] })).rows[0]!.reviewed;
    expect(await reviewedBy(review())).toBe(true);
    expect(await reviewedBy(review({ attempt: 2 }))).toBe(false);
    expect(await reviewedBy(review({ bucketKey: "b2" }))).toBe(false);
    expect(await reviewedBy(review({ customerKey: "b:2222222222" }))).toBe(false);
  });

  it("별칭 열쇠에 적은 것도 센다. 전화번호 줄은 상호가 같아야 한다", async () => {
    const companies = [company({ aliases: [PHONE] })];
    const reviewedBy = async (ownerName: string) =>
      (await read({ reviews: [review({ customerKey: PHONE, ownerName })] }, companies)).rows[0]!.reviewed;
    expect(await reviewedBy("가나상사")).toBe(true);
    expect(await reviewedBy("다라상회")).toBe(false);
  });

  it("업체가 늘어도 한 번만, 별칭까지 묻는다", async () => {
    const companies = [company({ aliases: [PHONE] }), company({ key: "b:2222222222" })];
    const { tables } = await read({}, companies);
    expect(tables.consultingPolicyReview.findMany).toHaveBeenCalledTimes(1);
    expect(tables.consultingPolicyReview.findMany.mock.calls[0]![0].where).toEqual({
      customerKey: { in: [KEY, PHONE, "b:2222222222"] },
    });
  });
});

describe("잇지 않은 신청 기록", () => {
  const hintOf = async (outcomes: Row[], stages = [stage()]) => (await read({ outcomes }, [company({ stages })])).rows[0]!.linkHint;

  it("띄어쓰기만 다른 같은 이름이면 그 기록이다", async () => {
    expect(await hintOf([outcomeRow()])).toBe("o1");
  });

  it("이름이 다르면 짐작하지 않는다", async () => {
    expect(await hintOf([outcomeRow({ policyName: "청년 창업 자금 2차" })])).toBeNull();
    expect(await hintOf([outcomeRow({ policyName: "" })], [stage({ title: " " })])).toBeNull();
  });

  it("이미 다른 정책에 이은 기록은 고르지 않는다", async () => {
    expect(await hintOf([outcomeRow({ bucketKey: "b2", bucketAttempt: 1 })])).toBeNull();
  });

  it("이번 도전에 이어진 기록이 있으면 더 잇지 않는다", async () => {
    const linked = outcomeRow({ id: "linked", bucketKey: "b1", bucketAttempt: 1 });
    expect(await hintOf([outcomeRow(), linked])).toBeNull();
    expect(await hintOf([outcomeRow(), linked], [stage({ attempt: 2 })])).toBe("o1");
  });

  it("도전 번호가 비어 있는 옛 기록은 첫 도전이다", async () => {
    const linked = outcomeRow({ id: "linked", bucketKey: "b1", bucketAttempt: null });
    expect(await hintOf([outcomeRow(), linked])).toBeNull();
    expect(await hintOf([outcomeRow(), linked], [stage({ attempt: 2 })])).toBe("o1");
  });

  it("「아니요」로 닫은 기록은 건너뛰고 다음 것을 고른다", async () => {
    const outcomes = [outcomeRow({ id: "old", appliedAt: "2026-12-02" }), outcomeRow({ id: "new", appliedAt: "2026-12-20" })];
    const hint = async (suggestDismissed: string) =>
      (await read({ outcomes, journeys: [{ id: "j1", appliedRef: "", suggestDismissed }] })).rows[0]!.linkHint;

    expect(await hint("outcome:new")).toBe("old");
    expect(await hint("outcome:old")).toBe("new");
    expect(await hint("outcome:old outcome:new")).toBeNull();
  });

  it("끝난 건은 끝난 날보다 뒤에, 다시 도전한 건은 그날부터 신청한 기록만 고른다", async () => {
    const lost = stage({ stage: "closed", result: "rejected", appliedAt: at("2026-11-01"), closedAt: at("2026-12-01") });
    const again = stage({ stage: "decided", decision: "go", attempt: 2, retriedAt: at("2026-12-02") });

    expect(await hintOf([outcomeRow()], [lost])).toBeNull();
    expect(await hintOf([outcomeRow({ appliedAt: "2026-12-02" })], [lost])).toBe("o1");
    expect(await hintOf([outcomeRow({ appliedAt: "2026-12-02" })], [{ ...lost, result: "approved" }])).toBeNull();
    expect(await hintOf([outcomeRow()], [again])).toBeNull();
    expect(await hintOf([outcomeRow({ appliedAt: "2026-12-02" })], [again])).toBe("o1");
  });

  it("닫은 물음은 고를 기록이 있는 줄만, 새 파일과 함께 한 번에 묻는다", async () => {
    const applied = stage({ id: "j2", bucketKey: "b2", title: "다른 자금", stage: "applied", appliedAt: at("2026-12-09") });
    const linked = outcomeRow({ id: "o2", bucketKey: "b2", bucketAttempt: 1, files: [{ id: "f1", name: "접수증.pdf" }] });
    const stages = [stage(), applied, stage({ id: "j3", bucketKey: "b3", title: "또 다른 자금" })];
    const { tables } = await read({ outcomes: [outcomeRow(), linked] }, [company({ stages })]);

    expect(tables.consultingPolicyJourney.findMany).toHaveBeenCalledTimes(1);
    expect(tables.consultingPolicyJourney.findMany.mock.calls[0]![0].where).toEqual({ id: { in: ["j1", "j2"] } });
  });

  it("둘 이상이면 작업판의 확인 물음처럼 신청일이 빠른 것, 같은 날이면 먼저 적은 것", async () => {
    const early = outcomeRow({ id: "early", appliedAt: "2026-12-02", updatedAt: at("2026-12-02") });
    const late = outcomeRow({ id: "late", appliedAt: "2026-12-09", updatedAt: at("2026-12-20") });
    const undated = outcomeRow({ id: "undated", appliedAt: null });
    const first = outcomeRow({ id: "first", createdAt: at("2026-12-01") });
    const second = outcomeRow({ id: "second", createdAt: at("2026-12-03") });
    const twins = [outcomeRow({ id: "twin-b" }), outcomeRow({ id: "twin-a" })];

    for (const [rows, hint] of [
      [[undated, late, early], "early"],
      [[undated, late], "late"],
      [[second, first], "first"],
      [twins, "twin-a"],
    ] as const) {
      expect(await hintOf([...rows])).toBe(hint);
      expect(await hintOf([...rows].reverse())).toBe(hint);
    }
  });

  it("같은 이름의 정책이 둘이면 하나가 목록에서 빠졌어도 어느 쪽인지 몰라 고르지 않는다", async () => {
    const hints = async (over: Partial<GuideStageRow>) =>
      (await read({ outcomes: [outcomeRow()] }, [company({ stages: [stage(), stage({ id: "j2", bucketKey: "b2", ...over })] })])).rows.map((row) => row.linkHint);

    expect(await hints({})).toEqual([null, null]);
    expect(await hints({ goneAt: at("2026-12-03") })).toEqual([null, null]);
    expect(await hints({ title: "다른 자금" })).toEqual(["o1", null]);
  });

  it("목록에서 빠진 정책에는 진행하던 것일 때만 고른다", async () => {
    const gone = { goneAt: at("2026-12-03") };
    expect(await hintOf([outcomeRow()], [stage(gone)])).toBeNull();
    expect(await hintOf([outcomeRow()], [stage({ ...gone, stage: "decided", decision: "go" })])).toBe("o1");
  });
});

describe("맞는 정책인가", () => {
  const judged = (rows: Record<string, JudgedFits>): LoadFits => async () => new Map(Object.entries(rows));
  const fitOf = async (fits: LoadFits, target = company()) => (await read({}, [target], noMarks, fits)).rows[0]!.fit;

  it.each([
    ["판정을 받은 적이 없으면", {}, "reading"],
    ["AI 가 아직 확인하면", { [KEY]: new Map([["b1", "reading" as const]]) }, "reading"],
    ["판정이 끝났고 맞는 정책이 없으면", { [KEY]: new Map() }, "not-fit"],
    ["판정이 끝났고 맞으면", { [KEY]: new Map([["b1", "can-apply" as const]]) }, "can-apply"],
    ["자료를 받아야 정해지면", { [KEY]: new Map([["b1", "need-materials" as const]]) }, "need-materials"],
  ])("%s %o → %s", async (_, rows, want) => {
    expect(await fitOf(judged(rows as Record<string, JudgedFits>))).toBe(want);
  });

  it("화면이 함께 읽은 판정이 있으면 그것을 쓰고 다시 읽지 않는다", async () => {
    const { db } = fake();
    const loadFits = vi.fn(noFits);
    const fits = new Map([[KEY, new Map([["b1", "can-apply" as const]])]]);
    const got = await journeyReader(db, outcomeRows(db), noMarks, loadFits)({ ...context([company()]), fits });
    expect([...got.values()][0]![0]!.fit).toBe("can-apply");
    expect(loadFits).not.toHaveBeenCalled();
  });

  it("판정을 못 읽으면 던진다. 모르는 채로 안내할 정책을 내지 않는다", async () => {
    await expect(read({}, [company()], noMarks, async () => Promise.reject(new Error("끊김")))).rejects.toThrow("끊김");
  });
});

describe("읽기 실패", () => {
  it.each(["consultingPolicyReview", "customerOutcome"] as const)("%s 를 못 읽으면 던진다", async (name) => {
    const { db, tables } = fake();
    tables[name].findMany.mockRejectedValue(new Error("끊김"));
    await expect(journeyReader(db, outcomeRows(db), noMarks, noFits)(context([company()]))).rejects.toThrow("끊김");
  });

  it("할 일로 만들기 날짜(addedOn)가 있으면 해당 정책 줄에 싣고, 읽기 실패 시 던진다", async () => {
    const { db } = fake();
    const target = company({ stages: [stage({ id: "j1", bucketKey: "b1" }), stage({ id: "j2", bucketKey: "b2" })] });
    const got = await journeyReader(
      db,
      outcomeRows(db),
      noMarks,
      noFits,
      async () => new Map([[KEY, new Map([["b1", "2026-12-23"]])]]),
    )(context([target]));
    const rows = got.get(KEY)!;
    expect(rows.find((r) => r.bucketKey === "b1")!.addedOn).toBe("2026-12-23");
    expect(rows.find((r) => r.bucketKey === "b2")!.addedOn).toBeUndefined();
    await expect(
      journeyReader(db, outcomeRows(db), noMarks, noFits, async () => Promise.reject(new Error("끊김")))(context([target])),
    ).rejects.toThrow("끊김");
  });

  it("고객이 없으면 묻지 않는다", async () => {
    const { db, tables } = fake();
    expect(await journeyReader(db, outcomeRows(db), noMarks, noFits)(context([]))).toEqual(new Map());
    for (const one of Object.values(tables)) expect(one.findMany).not.toHaveBeenCalled();
  });
});

describe("할 일까지", () => {
  it("잇지 않은 기록이 있으면 「기록 잇기」 줄", async () => {
    const { rows } = await read({ outcomes: [outcomeRow()] });
    const { duties } = buildDuties({ customers: [customerFacts({ journeys: rows })], loose: null }, CLOCK);
    expect(duties.filter((d) => d.kind === "link")).toMatchObject([{ ref: { kind: "outcome", id: "o1" }, bucketKey: "b1" }]);
  });
});
