/** 고객 연락 저장을 `runJourneyAction` 으로 끝까지 — 단계 줄과 고객사 연락 상태가 함께 남는지 본다. */
import { describe, expect, it } from "vitest";
import { isWeekend } from "../policy-deadline/business-days";
import { EMPTY_GUIDE_STATE, type GuideState } from "../policy-deadline/guide-day";
import type { GuideStateRecord } from "../policy-deadline/guide-db";
import type { GuideStateKey } from "../policy-deadline/guide-types";
import { runJourneyAction, type JourneyActionDb } from "./actions";
import type { JourneyAction, JourneyCaseRow, JourneyContext } from "./action-types";
import type { OfJourney } from "./event-log";
import { NEW_FIELDS, snapshotOf } from "./fields";
import type { ProductRecord } from "./product";
import { productDb, productRecord } from "./product.fixture";
import type { JourneyEvent } from "./write";

const TODAY = "2026-03-02";
const at = (day: string, hour = "09") => new Date(`${day}T${hour}:00:00+09:00`);
const NOW = at(TODAY, "10");

const ctx: JourneyContext = {
  customer: { customerKey: "b:111", aliases: [], companyName: "한빛테크" },
  actor: { via: "track", name: "김담당", erpUserId: "u1" },
  accountId: "u1",
  app: "erp",
  now: NOW,
  isDayOff: isWeekend,
  may: { saveOutcome: true, useKind: () => true, attach: async () => true, startPolicy: async () => true, mark: () => true },
};

const EMPTY_COMPANY: GuideStateRecord = { customerKey: "b:111", ownerName: "", version: 1, ...EMPTY_GUIDE_STATE };
const same = (a: GuideStateKey, b: GuideStateKey) => a.customerKey === b.customerKey && a.ownerName === b.ownerName;
const among = <T extends { customerKey: string }>(rows: T[], keys: { in: string[] }) => rows.filter((row) => keys.in.includes(row.customerKey));

interface Seed {
  company?: Partial<GuideStateRecord>;
  policies?: string[];
  listed?: string[];
  journeys?: JourneyCaseRow[];
  events?: JourneyEvent[];
  products?: ProductRecord[];
}

function fake({ company, policies = ["b1", "b2"], listed, journeys = [], events = [], products = [] }: Seed = {}) {
  const companies: GuideStateRecord[] = company ? [{ ...EMPTY_COMPANY, ...company }] : [];
  const rows = structuredClone(journeys);
  const audits: unknown[] = [];
  const buckets = policies.map((bucketKey) => ({
    bucketKey,
    repAnnouncementId: `a-${bucketKey}`,
    announcementIds: [`a-${bucketKey}`],
    title: `${bucketKey} 지원금`,
    agency: "서울시",
    category: "정책자금",
    url: "",
    applyEnd: null,
  }));
  const matches = policies.map((bucketKey) => ({
    customerKey: "b:111",
    bucketKey,
    repAnnouncementId: `a-${bucketKey}`,
    verdict: "fit",
    fitLabels: [],
    toCheck: [],
    gaps: [],
    tier: "mid",
  }));
  const tables = {
    ...productDb(products),
    policyGuideCompany: {
      findMany: async ({ where }: { where: { customerKey: { in: string[] } } }) => among(companies, where.customerKey).map((row) => ({ ...row })),
      createMany: async ({ data }: { data: Array<GuideStateKey & Partial<GuideStateRecord>> }) => {
        for (const row of data) if (!companies.some((one) => same(one, row))) companies.push({ ...EMPTY_COMPANY, version: 0, ...row });
      },
      updateMany: async ({ where, data }: { where: GuideStateKey & { version?: number }; data: Partial<GuideStateRecord> | { version: { increment: number } } }) => {
        const found = companies.filter((row) => same(row, where) && (where.version === undefined || row.version === where.version));
        for (const row of found) Object.assign(row, data, data.version && typeof data.version === "object" ? { version: row.version + data.version.increment } : {});
        return { count: found.length };
      },
      create: async ({ data }: { data: GuideStateRecord }) => companies.push({ ...data }),
      deleteMany: async () => {},
    },
    policyGuideDay: {
      findMany: async () =>
        listed
          ? [{ owner: "김담당", dateKey: TODAY, rows: [{ key: "b:111", reason: "turn", bucketKeys: listed }], later: [], empty: [], roundStartedOn: TODAY, endsOn: TODAY }]
          : [],
    },
    consultingPromise: { findMany: async () => [] },
    policyDeadlineCompany: { findMany: async () => [] },
    policyDeadlineBucket: {
      findMany: async () => buckets,
      findUnique: async ({ where }: { where: { bucketKey: string } }) => buckets.find((bucket) => bucket.bucketKey === where.bucketKey) ?? null,
    },
    policyDeadlineMatch: { findMany: async () => matches, groupBy: async () => [] },
    policyDeadlineProgress: { findMany: async () => [] },
    jsonCache: { findUnique: async () => null },
    policyDeadlineDismiss: { findMany: async () => [], deleteMany: async () => {}, create: async () => {} },
    consultingPolicyJourney: {
      findMany: async ({ where }: { where: { customerKey: { in: string[] }; bucketKey?: string } }) =>
        among(rows, where.customerKey)
          .filter((row) => where.bucketKey === undefined || row.bucketKey === where.bucketKey)
          .map((row) => ({ ...row })),
      updateMany: async ({ where, data }: { where: { id: string; version?: number }; data: Partial<JourneyCaseRow> }) => {
        const found = rows.filter((row) => row.id === where.id && (where.version === undefined || row.version === where.version));
        for (const row of found) Object.assign(row, data);
        return { count: found.length };
      },
      createManyAndReturn: async ({ data }: { data: Array<Partial<JourneyCaseRow> & Pick<JourneyCaseRow, "customerKey" | "ownerName" | "bucketKey" | "title" | "agency" | "applyEnd" | "firstSeenAt">> }) =>
        data.map((made) => {
          const id = `j-${made.bucketKey}`;
          rows.push({ ...NEW_FIELDS, goneAt: null, suggestDismissed: "", ...made, id, version: 1 });
          return { id };
        }),
    },
    consultingPolicyJourneyEvent: {
      createMany: async ({ data }: { data: JourneyEvent[] }) => {
        // Json 칸은 글자로 되돌아온다.
        events.push(...data.map((event) => ({ ...event, before: JSON.parse(JSON.stringify(event.before)) })));
      },
      findMany: async ({ where }: { where: OfJourney | { customerKey: { in: string[] }; at: { gte: Date } } }) =>
        among(events, where.customerKey)
          .filter((event) => ("journeyId" in where ? event.journeyId === where.journeyId && event.bucketKey === where.bucketKey : event.at >= where.at.gte))
          .sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq),
    },
    auditLog: { createMany: async ({ data }: { data: unknown[] }) => void audits.push(...data) },
    customerOutcome: { findMany: async () => [] },
    consultingPolicyReview: { findMany: async () => [] },
    consultingCard: { create: async () => ({ id: "q1" }) },
  };
  return { tx: tables as typeof tables & JourneyActionDb, companies, rows, events, audits };
}

type Db = ReturnType<typeof fake>;

const save = (db: Db, bucketKey: string, action: JourneyAction) =>
  runJourneyAction(
    db.tx,
    { bucketKey, version: db.rows.find((row) => row.bucketKey === bucketKey)?.version ?? 0, action },
    // 뒤에 저장한 것일수록 늦은 때다.
    { ...ctx, now: new Date(NOW.getTime() + db.events.length * 1000) },
  );
const hold = (day?: string): JourneyAction => ({ action: "decide", decision: "hold", dismissReason: null, followUpAt: day ? at(day) : null, memo: "" });
const go: JourneyAction = { action: "decide", decision: "go", dismissReason: null, followUpAt: null, memo: "" };
const missed: JourneyAction = { action: "later", kind: "missed", followUpAt: null, why: null, memo: "" };
const delay = (day: string): JourneyAction => ({ action: "later", kind: "delay", followUpAt: at(day), why: null, memo: "" });
const stateOf = ({ companies }: Db) => {
  const [{ nextContact, lastContact, guidedOn, openSince, missed: count }] = companies;
  return { nextContact, lastContact, guidedOn, openSince, missed: count };
};

/** 오늘 앞서 저장한 기록 줄. `company` 는 그 저장 앞의 연락 상태. */
function seeded(over: Partial<JourneyEvent> & Pick<JourneyEvent, "id" | "action">, company?: Partial<GuideState>): JourneyEvent {
  return {
    journeyId: "j-b1",
    customerKey: "b:111",
    bucketKey: "b1",
    attempt: 1,
    at: at(TODAY, "09"),
    seq: 0,
    fromStage: "found",
    toStage: "found",
    decision: null,
    result: null,
    before: { ...snapshotOf(NEW_FIELDS), ...(company && { saved: { version: 1, sides: [], company: { ...EMPTY_GUIDE_STATE, ...company } } }) },
    via: "track",
    byUserId: "u1",
    byName: "김담당",
    byAgent: "",
    refKind: null,
    refId: null,
    note: "",
    memo: "",
    ...over,
  };
}

const journey: JourneyCaseRow = {
  ...NEW_FIELDS,
  id: "j-b1",
  customerKey: "b:111",
  ownerName: "",
  bucketKey: "b1",
  title: "b1 지원금",
  agency: "서울시",
  applyEnd: null,
  firstSeenAt: NOW,
  goneAt: null,
  suggestDismissed: "",
  version: 1,
};

describe("고객 연락 저장", () => {
  it("첫 건에 답을 저장한 뒤 둘째 건의 전화 안 받음이 저장된다", async () => {
    const db = fake();
    const first = await save(db, "b1", hold());
    expect(first).toMatchObject({ journeyId: "j-b1", version: 1, companyVersion: 2, progress: undefined });
    const second = await save(db, "b2", missed);
    expect(second).toMatchObject({ journeyId: "j-b2", version: 1, companyVersion: 3 });
    expect(db.rows.map((row) => [row.bucketKey, row.stage, row.followUpAt])).toEqual([
      ["b1", "decided", at("2026-03-05")],
      ["b2", "found", at("2026-03-03")],
    ]);
    expect(stateOf(db)).toEqual({ nextContact: "2026-03-03", lastContact: TODAY, guidedOn: TODAY, openSince: null, missed: 0 });
    expect(db.events.map((event) => event.action)).toEqual(["guide", "decide", "missed"]);
  });

  it("두 건의 날짜가 다르면 고객사 날짜는 이른 쪽이고, 그 건을 미루면 다시 셈한다", async () => {
    const db = fake();
    await save(db, "b1", hold("2026-03-10"));
    await save(db, "b2", hold("2026-03-06"));
    expect(stateOf(db).nextContact).toBe("2026-03-06");
    await save(db, "b2", delay("2026-03-20"));
    expect(stateOf(db).nextContact).toBe("2026-03-10");
  });

  it("정책 때문에 정한 날은 그 정책이 끝나면 고객과 잡은 날로 남지 않는다", async () => {
    const db = fake({ journeys: [{ ...journey, stage: "decided", decision: "hold", followUpAt: at("2026-03-10") }], company: { nextContact: "2026-03-10" } });
    await save(db, "b1", delay("2026-03-12"));
    expect(stateOf(db).nextContact).toBe("2026-03-12");
    await save(db, "b1", go);
    expect(stateOf(db).nextContact).toBeNull();
  });

  it("고객과 잡은 날은 다른 정책을 저장해도 그대로다", async () => {
    const db = fake({ company: { nextContact: "2026-03-20" } });
    await save(db, "b1", hold("2026-03-10"));
    await save(db, "b2", go);
    expect(stateOf(db).nextContact).toBe("2026-03-20");
  });

  it("작업판 저장 사이에 다른 화면에서 잡은 날도 그대로다", async () => {
    const db = fake();
    await save(db, "b1", hold("2026-03-10"));
    db.companies[0]!.nextContact = "2026-03-20";
    await save(db, "b2", go);
    expect(stateOf(db).nextContact).toBe("2026-03-20");
  });

  it("오늘 연락하기로 한 날은 연락 없이 미루기만 하면 남는다", async () => {
    const db = fake({ company: { nextContact: TODAY } });
    await save(db, "b1", delay("2026-03-10"));
    expect(stateOf(db).nextContact).toBe(TODAY);
    await save(db, "b2", go);
    expect(stateOf(db).nextContact).toBe("2026-03-10");
  });

  it("연락 저장을 되돌리면 그 저장이 지운 날이 돌아온다", async () => {
    const db = fake({ company: { nextContact: TODAY } });
    const { eventIds } = await save(db, "b1", go);
    expect(stateOf(db).nextContact).toBeNull();
    await save(db, "b2", delay("2026-03-10"));
    await save(db, "b1", { action: "undo", eventId: eventIds[0]! });
    expect(stateOf(db)).toEqual({ ...EMPTY_GUIDE_STATE, nextContact: TODAY });
  });

  it("여러 정책을 함께 저장한 아침 화면의 날은 한 정책만 되돌리면 남는다", async () => {
    const second: JourneyCaseRow = { ...journey, id: "j-b2", bucketKey: "b2" };
    const saved = { version: 1, sides: [], company: { ...EMPTY_GUIDE_STATE } };
    const event = (id: string, row: JourneyCaseRow) =>
      seeded({ id, journeyId: row.id, bucketKey: row.bucketKey, action: "guide", via: "guide", before: { ...snapshotOf(NEW_FIELDS), saved } });
    const db = fake({
      journeys: [journey, second],
      company: { nextContact: "2026-03-20", lastContact: TODAY },
      events: [event("e1", journey), event("e2", second)],
    });
    await save(db, "b2", { action: "undo", eventId: "e2" });
    expect(stateOf(db).nextContact).toBe("2026-03-20");
  });

  it.each([
    { name: "다른 정책을 저장", next: (db: Db) => save(db, "b2", delay("2026-03-10")) },
    {
      name: "같은 정책을 다시 저장하고 또 되돌림",
      next: async (db: Db) => save(db, "b1", { action: "undo", eventId: (await save(db, "b1", go)).eventIds[0]! }),
    },
  ])("되돌린 뒤 $name 해도 고객과 잡은 날이 남는다", async ({ next }) => {
    const db = fake({ company: { nextContact: TODAY } });
    const { eventIds } = await save(db, "b1", go);
    await save(db, "b1", { action: "undo", eventId: eventIds[0]! });
    expect(stateOf(db).nextContact).toBe(TODAY);
    await next(db);
    expect(stateOf(db).nextContact).toBe(TODAY);
  });

  it("저장과 되돌리기 사이에 다른 화면에서 잡은 날은 되돌려도 남는다", async () => {
    const db = fake({ company: { nextContact: TODAY } });
    const { eventIds } = await save(db, "b1", go);
    db.companies[0]!.nextContact = "2026-03-20";
    await save(db, "b1", { action: "undo", eventId: eventIds[0]! });
    expect(stateOf(db).nextContact).toBe("2026-03-20");
  });

  it("아침 화면에서 함께 저장한 정책을 모두 되돌리면 그 저장이 적은 날이 사라진다", async () => {
    const second: JourneyCaseRow = { ...journey, id: "j-b2", bucketKey: "b2" };
    const saved = { version: 1, sides: [], company: { ...EMPTY_GUIDE_STATE, nextContact: TODAY }, agreed: "2026-03-20" };
    const event = (id: string, row: JourneyCaseRow) =>
      seeded({ id, journeyId: row.id, bucketKey: row.bucketKey, action: "guide", via: "guide", before: { ...snapshotOf(NEW_FIELDS), saved } });
    const db = fake({
      journeys: [journey, second],
      company: { nextContact: "2026-03-20", lastContact: TODAY },
      events: [event("e1", journey), event("e2", second)],
    });
    await save(db, "b2", { action: "undo", eventId: "e2" });
    expect(stateOf(db).nextContact).toBe("2026-03-20");
    await save(db, "b1", { action: "undo", eventId: "e1" });
    expect(stateOf(db)).toEqual({ ...EMPTY_GUIDE_STATE, nextContact: TODAY });
  });

  describe("앞날의 저장을 되돌리면", () => {
    const YESTERDAY = "2026-03-01";
    const START = { nextContact: YESTERDAY, lastContact: "2026-02-20", guidedOn: "2026-02-20", openSince: "2026-02-25", missed: 1 };
    const saveOn = (db: Db, day: string, bucketKey: string, action: JourneyAction, hour = "10") =>
      runJourneyAction(
        db.tx,
        { bucketKey, version: db.rows.find((row) => row.bucketKey === bucketKey)?.version ?? 0, action },
        { ...ctx, now: at(day, hour) },
      );

    it("연락 상태가 그 저장 앞으로 돌아간다", async () => {
      const db = fake({ policies: ["b1"], company: START });
      const { eventIds } = await saveOn(db, YESTERDAY, "b1", go);
      expect(stateOf(db)).toEqual({ nextContact: null, lastContact: YESTERDAY, guidedOn: YESTERDAY, openSince: null, missed: 0 });
      await saveOn(db, TODAY, "b1", { action: "undo", eventId: eventIds[0]! });
      expect(stateOf(db)).toEqual(START);
    });

    it("같은 날 다른 정책을 이어서 저장해도 돌아간 값에서 셈한다", async () => {
      const db = fake({ company: START });
      const { eventIds } = await saveOn(db, YESTERDAY, "b1", go);
      await saveOn(db, TODAY, "b1", { action: "undo", eventId: eventIds[0]! });
      await saveOn(db, TODAY, "b2", missed, "11");
      expect(stateOf(db)).toMatchObject({ lastContact: TODAY, guidedOn: "2026-02-20", missed: 2 });
    });

    it("그날 다른 정책으로 한 연락은 남는다", async () => {
      const db = fake({ company: START });
      const { eventIds } = await saveOn(db, YESTERDAY, "b1", go);
      await saveOn(db, YESTERDAY, "b2", go, "11");
      expect(stateOf(db)).toEqual({ nextContact: null, lastContact: YESTERDAY, guidedOn: YESTERDAY, openSince: null, missed: 0 });
      await saveOn(db, TODAY, "b1", { action: "undo", eventId: eventIds[0]! });
      expect(stateOf(db)).toEqual({ nextContact: null, lastContact: YESTERDAY, guidedOn: "2026-02-20", openSince: "2026-02-25", missed: 0 });
    });

    it("그 뒤에 안 받은 전화는 돌아간 횟수에 더해진다", async () => {
      const db = fake({ company: START });
      const { eventIds } = await saveOn(db, "2026-02-27", "b1", go);
      await saveOn(db, YESTERDAY, "b2", missed);
      expect(stateOf(db).missed).toBe(1);
      await saveOn(db, TODAY, "b1", { action: "undo", eventId: eventIds[0]! });
      expect(stateOf(db)).toMatchObject({ lastContact: YESTERDAY, missed: 2 });
    });

    it("정책 기록 없이 다른 화면에서 적은 연락은 그대로 둔다", async () => {
      const db = fake({ policies: ["b1"], company: START });
      const { eventIds } = await saveOn(db, "2026-02-27", "b1", go);
      Object.assign(db.companies[0]!, { lastContact: YESTERDAY, nextContact: "2026-03-20" });
      await saveOn(db, TODAY, "b1", { action: "undo", eventId: eventIds[0]! });
      expect(stateOf(db)).toEqual({ nextContact: "2026-03-20", lastContact: YESTERDAY, guidedOn: "2026-02-20", openSince: null, missed: 0 });
    });
  });

  it("고객사 값이 그대로면 판 번호를 올리지 않는다", async () => {
    const db = fake();
    await save(db, "b1", delay("2026-03-10"));
    const again = await save(db, "b1", delay("2026-03-10"));
    expect(again).toMatchObject({ version: 2, companyVersion: 2 });
  });

  it("단계를 옮기지 않은 저장은 고객사 상태를 다시 셈하지 않는다", async () => {
    // 기록 없이 적힌 옛 값이라 다시 셈하면 바뀐다.
    const db = fake({ journeys: [{ ...journey, followUpAt: at("2026-03-10") }], company: { nextContact: null } });
    const kept = await save(db, "b1", { action: "dismiss-suggestion", key: "outcome:o1", off: false });
    expect(kept).toMatchObject({ version: 1, companyVersion: 1, eventIds: [] });
    expect(stateOf(db).nextContact).toBeNull();
  });

  it("하루에 전화 안 받음을 두 번 눌러도 횟수는 한 번만 오른다", async () => {
    const db = fake({ company: { missed: 1, lastContact: "2026-02-27", guidedOn: "2026-02-20", openSince: "2026-02-27" } });
    const expected = { nextContact: "2026-03-04", lastContact: TODAY, guidedOn: "2026-02-20", openSince: null, missed: 2 };
    await save(db, "b1", missed);
    expect(stateOf(db)).toEqual(expected);
    await save(db, "b2", missed);
    expect(stateOf(db)).toEqual(expected);
    expect(db.rows.map((row) => row.followUpAt)).toEqual([at("2026-03-04"), at("2026-03-04")]);
  });

  it("그날 목록에 보인 두 건 가운데 하나만 저장하면 바퀴가 끝나지 않는다", async () => {
    const db = fake({ policies: ["b1", "b2", "b3"], listed: ["b1", "b2"], company: { guidedOn: "2026-02-20" } });
    await save(db, "b1", hold("2026-03-10"));
    expect(stateOf(db)).toMatchObject({ guidedOn: "2026-02-20", openSince: TODAY });
    await save(db, "b2", go);
    expect(stateOf(db)).toMatchObject({ guidedOn: TODAY, openSince: null });
  });

  it("목록에 없는 고객사는 처음 보이던 세 건을 저장하면 바퀴가 끝난다", async () => {
    const db = fake({ policies: ["b1", "b2", "b3", "b4"] });
    await save(db, "b1", hold("2026-03-10"));
    await save(db, "b2", go);
    expect(stateOf(db).guidedOn).toBeNull();
    await save(db, "b3", hold("2026-03-12"));
    expect(stateOf(db)).toMatchObject({ guidedOn: TODAY, openSince: null });
  });

  it("되돌린 저장이 오늘의 첫 기록이면 그 앞 값에서 다시 셈한다", async () => {
    const before = { missed: 2, lastContact: "2026-02-27" };
    const db = fake({
      journeys: [journey],
      company: { lastContact: TODAY },
      events: [seeded({ id: "e1", action: "missed" }, before), seeded({ id: "e2", action: "undo", refKind: "event", refId: "e1", seq: 1 })],
    });
    await save(db, "b2", missed);
    expect(stateOf(db)).toMatchObject({ lastContact: TODAY, missed: 3 });
  });

  it("미루기와 자동 기록은 연락으로 세지 않는다", async () => {
    const company = { lastContact: "2026-02-20", guidedOn: "2026-02-20", openSince: "2026-02-27", missed: 1 };
    const db = fake({ journeys: [journey], company, events: [seeded({ id: "e1", action: "decide", via: "auto-mail" })] });
    await save(db, "b1", delay("2026-03-10"));
    expect(stateOf(db)).toEqual({ ...company, nextContact: "2026-03-10" });
  });

  it("판 번호가 어긋나면 409 이고 아무것도 쓰지 않는다", async () => {
    const db = fake({ journeys: [journey], company: { nextContact: "2026-03-20" } });
    await expect(runJourneyAction(db.tx, { bucketKey: "b1", version: 0, action: go }, ctx)).rejects.toMatchObject({ status: 409 });
    expect(db.rows).toEqual([journey]);
    expect(db.events).toEqual([]);
    expect(db.audits).toEqual([]);
    expect(db.companies).toEqual([{ ...EMPTY_COMPANY, nextContact: "2026-03-20" }]);
  });
});

describe("정책자금 · 보증 상품", () => {
  const KEY = "canon:kodit-startup";
  const guide: JourneyAction = { action: "guide", memo: "" };
  /** 상품은 공고 매칭으로 묻지 않는다. 업무 현황도 상품을 받지 않아 그 권한이 없어도 된다. */
  const act = (db: Db, action: JourneyAction, version = db.rows[0]?.version ?? 0) =>
    runJourneyAction(
      db.tx,
      { bucketKey: KEY, version, action },
      { ...ctx, now: new Date(NOW.getTime() + db.events.length * 1000), may: { ...ctx.may, startPolicy: async () => false, mark: (mark) => mark !== "progress" } },
    );

  it("공고 묶음에 없어도 판정표에 있으면 안내부터 적고 이름 · 기관 · 마감을 단계 줄에 남긴다", async () => {
    const db = fake({ products: [productRecord({ closesOn: "2026-03-31" })] });

    await act(db, guide);

    expect(db.rows).toMatchObject([
      { customerKey: "b:111", bucketKey: KEY, title: "창업기업 보증", agency: "신용보증기금", applyEnd: "2026-03-31", stage: "guided" },
    ]);
  });

  it("접수 마감이 없는 상품은 마감 없는 정책으로 적는다", async () => {
    const db = fake({ products: [productRecord()] });
    await act(db, guide);
    expect(db.rows[0].applyEnd).toBeNull();
  });

  it.each([
    ["판정표에 없는 상품", []],
    ["확인이 덜 된 상품", [productRecord({ outcome: "admin" })]],
    ["다른 고객에게만 맞는 상품", [productRecord({ customerKey: "b:999" })]],
  ])("%s은 새로 시작하지 않는다", async (_name, products) => {
    const db = fake({ products });
    await expect(act(db, guide)).rejects.toMatchObject({ status: 404 });
    expect([db.rows, db.events]).toEqual([[], []]);
  });

  it("고객이 신청하기로 해도, 그 답을 되돌려도 업무 현황에 쓸 것을 내지 않는다", async () => {
    const db = fake({ products: [productRecord()] });
    await act(db, guide);

    const saved = await act(db, go);
    expect(db.rows[0]).toMatchObject({ stage: "decided", decision: "go" });
    expect(saved.progress).toBeUndefined();

    const undone = await act(db, { action: "undo", eventId: saved.eventIds.at(-1)! });
    expect(db.rows[0]).toMatchObject({ stage: "guided", decision: null });
    expect(undone.progress).toBeUndefined();
  });

  it("시작한 뒤 판정이 바뀌거나 판정표에서 빠져도 이어서 적는다", async () => {
    const products = [productRecord()];
    const db = fake({ products });
    await act(db, guide);
    products.length = 0;

    await act(db, go);

    expect(db.rows[0]).toMatchObject({ title: "창업기업 보증", stage: "decided", decision: "go" });
  });
});
