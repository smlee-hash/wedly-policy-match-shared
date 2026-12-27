// 되돌리기 · 히스토리 · 연락 상태가 함께 쓰는 「되돌린 저장」 거르기(NO.1092). 기록 줄은 쓰기 함수가 만든 모양 그대로 읽는다.
import { describe, expect, it } from "vitest";
import { beforeOf, liveEvents, ofJourney, savedAlongOf, sameSave, type LoggedEvent } from "./event-log";
import { NEW_FIELDS, snapshotOf } from "./fields";
import { writeStageMoves, type JourneyActor, type JourneyEvent, type JourneyRow, type JourneyWriteDb, type LoggedMove, type StageSave } from "./write";

const AT = new Date("2026-03-02T01:00:00.000Z");
const GUIDE: LoggedMove = { action: "guide", from: "found", to: "guided" };
const DECIDE: LoggedMove = { action: "decide", from: "guided", to: "decided", decision: "go" };
const COMPANY = { nextContact: null, lastContact: "2026-02-27", missed: 1, guidedOn: null, openSince: null };

const journey = (over: Partial<JourneyRow> = {}): JourneyRow => ({ ...NEW_FIELDS, id: "j1", customerKey: "b:1234567890", bucketKey: "B1", version: 3, ...over });

/** 한 저장이 남기는 기록 줄. */
async function saved(moves: LoggedMove[], row = journey(), name = "김담당", along?: StageSave["along"]): Promise<JourneyEvent[]> {
  const events: JourneyEvent[] = [];
  const db: JourneyWriteDb = {
    consultingPolicyJourney: { updateMany: async () => ({ count: 1 }), createManyAndReturn: async () => [{ id: "new1" }] },
    consultingPolicyJourneyEvent: { createMany: async ({ data }) => events.push(...data) },
    auditLog: { createMany: async () => {} },
  };
  const actor: JourneyActor = { via: "track", name, erpUserId: name };
  await writeStageMoves(db, [{ journey: row, moves, change: {}, along }], { actor, at: AT, stale: () => new Error("stale") });
  return events;
}
const undoOf = (target: LoggedEvent, row: JourneyRow) =>
  saved([{ action: "undo", from: "guided", to: "found", ref: { kind: "event", id: target.id } }], row);
const old = (id: string, before: unknown): LoggedEvent => ({
  id,
  journeyId: "j1",
  bucketKey: "B1",
  attempt: 1,
  at: AT,
  seq: 0,
  action: "guide",
  fromStage: "found",
  toStage: "guided",
  decision: null,
  before,
  via: "guide",
  byUserId: null,
  byName: "",
  refKind: null,
  refId: null,
});
const OLD = [old("a", null), old("b", {}), old("c", snapshotOf(NEW_FIELDS)), old("d", [1])];

describe("beforeOf · savedAlongOf", () => {
  it("쓰기 함수가 적은 앞 값과 함께 바꾼 것을 읽는다", async () => {
    const sides = [{ on: "suggest", before: "" } as const];
    const [event] = await saved([GUIDE], journey(), "김담당", { company: COMPANY, sides });
    expect(beforeOf(event!)).toMatchObject({ stage: "found", attempt: 1 });
    expect(savedAlongOf(event!)).toEqual({ version: 4, company: COMPANY, sides });
  });

  it("옛 기록은 던지지 않고 null 로 읽는다", () => {
    expect(OLD.map(beforeOf)).toEqual([null, {}, snapshotOf(NEW_FIELDS), null]);
    expect(beforeOf({ before: "x" })).toBeNull();
    expect(beforeOf({ before: undefined })).toBeNull();
    for (const event of OLD) expect(savedAlongOf(event)).toBeNull();
    for (const broken of [null, {}, { version: 4 }, { sides: [] }, { version: "4", sides: [] }]) {
      expect(savedAlongOf({ before: { saved: broken } })).toBeNull();
    }
  });
});

describe("저장에 남긴 근거", () => {
  it("쓰기 함수가 적은 파일 번호 · 접수 번호 · 확인 표시를 읽는다", async () => {
    const basis = { files: ["up-1"], receiptNo: "R-1", confirmed: true as const };
    const [event] = await saved([GUIDE], journey(), "김담당", { sides: [], basis });
    expect(savedAlongOf(event!)).toEqual({ version: 4, sides: [], basis });
  });

  it("빈 파일 목록과 빈 번호는 적지 않고, 남는 것이 없으면 근거 칸이 없다", async () => {
    const [some] = await saved([GUIDE], journey(), "김담당", { sides: [], basis: { files: [], receiptNo: "R-1" } });
    const [none] = await saved([GUIDE], journey(), "김담당", { sides: [], basis: { files: [], receiptNo: "" } });
    expect(beforeOf(some!)?.saved).toStrictEqual({ version: 4, sides: [], basis: { receiptNo: "R-1" } });
    expect(beforeOf(none!)?.saved).toStrictEqual({ version: 4, sides: [] });
  });

  it.each([[null], ["up-1"], [[]], [{ files: "up-1" }], [{ files: [1] }], [{ receiptNo: 1 }], [{ confirmed: "true" }]])(
    "모양이 다른 근거 %j 는 없는 것으로 읽는다",
    (basis) => {
      expect(savedAlongOf({ before: { saved: { version: 4, sides: [], basis } } })).toStrictEqual({ version: 4, sides: [] });
    },
  );
});

describe("sameSave", () => {
  it("한 번에 남긴 두 줄은 함께 온다", async () => {
    const events = await saved([GUIDE, DECIDE]);
    for (const event of events) expect(sameSave(events, event)).toEqual(events);
  });

  it("같은 시각에 다른 사람이 저장한 두 저장은 따로다", async () => {
    const first = await saved([GUIDE], journey({ version: 3 }), "김담당");
    const second = await saved([DECIDE], journey({ version: 4 }), "이상담");
    const all = [...first, ...second];
    expect(first[0]!.at).toEqual(second[0]!.at);
    expect(sameSave(all, first[0]!)).toEqual(first);
    expect(sameSave(all, second[0]!)).toEqual(second);
  });

  it("판 번호가 같아도 다른 건의 저장은 따로다", async () => {
    const mine = await saved([GUIDE]);
    const other = await saved([GUIDE], journey({ id: "j2", bucketKey: "B2" }));
    expect(sameSave([...mine, ...other], mine[0]!)).toEqual(mine);
  });

  it("옛 기록은 시각이 같아도 자기 줄뿐이다", () => {
    for (const event of OLD) expect(sameSave(OLD, event)).toEqual([event]);
  });
});

describe("liveEvents", () => {
  it("되돌린 저장의 두 줄과 「되돌림」 줄이 빠지고 나머지는 차례 그대로다", async () => {
    const kept = await saved([GUIDE], journey({ id: "j2", bucketKey: "B2" }));
    const undone = await saved([GUIDE, DECIDE]);
    const back = await undoOf(undone[1]!, journey({ version: 4 }));
    const again = await saved([GUIDE], journey({ version: 5 }));
    expect(liveEvents([...undone, ...kept, ...back, ...again])).toEqual([...kept, ...again]);
  });

  it("되돌림이 없으면 모두 남는다", async () => {
    const events = [...OLD, ...(await saved([GUIDE, DECIDE]))];
    expect(liveEvents(events)).toEqual(events);
  });

  it("되돌린 저장이 목록에 없으면 「되돌림」 줄만 빠진다", async () => {
    const yesterday = await saved([GUIDE]);
    const back = await undoOf(yesterday[0]!, journey({ version: 4 }));
    const today = await saved([DECIDE], journey({ version: 5 }));
    expect(liveEvents([...back, ...today])).toEqual(today);
  });

  it("옛 기록을 가리키는 되돌림은 그 한 줄만 뺀다", async () => {
    const back = await undoOf(OLD[1]!, journey());
    expect(liveEvents([...OLD, ...back])).toEqual([OLD[0], OLD[2], OLD[3]]);
  });
});

describe("ofJourney", () => {
  it("색인을 타도록 고객 · 정책 열쇠를 함께 건네고, 옛 열쇠로 적힌 기록도 찾는다", () => {
    const customer = { customerKey: "b:1234567890", aliases: ["p:01012345678"], companyName: "가나다" };
    expect(ofJourney(customer, { id: "j1", bucketKey: "B1" })).toEqual({
      customerKey: { in: ["b:1234567890", "p:01012345678"] },
      bucketKey: "B1",
      journeyId: "j1",
    });
  });
});
