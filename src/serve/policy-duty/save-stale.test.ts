import { describe, expect, it } from "vitest";

import { EMPTY_GUIDE_STATE } from "../policy-deadline/guide-day";
import { writeGuideState } from "../policy-deadline/guide-db";
import { GUIDE_CONFLICT_MESSAGE } from "../policy-deadline/guide-save";
import type { GuideSource, GuideStateRow } from "../policy-deadline/guide-types";
import type { ReadSource } from "../policy-deadline/types";
import type { CompanyDb } from "../policy-journey/company-after";
import { customerFacts, isDayOff, TODAY } from "./every-state.fixture";
import { FACT_PARTS } from "./facts";
import { dutyId } from "./id";
import { dutyLoader } from "./load";
import type { FactReaders, LoadContext } from "./load-context";
import { markFactOf, type StoredMarkRow } from "./read-contact";
import { saveDuty, type DutySaveDeps, type DutySaveInput, type DutyValues } from "./save";
import type { DutyActor, DutyWriteDb, MarkWhere } from "./save-mark";

/**
 * 실제 읽기 · 규칙 · 저장을 이어, 화면을 연 뒤 남이 바꾼 자료를 덮어쓰지 않는지 본다.
 * 고객 하나에 안부 연락 한 줄만 있다 — 저장하면 표시와 다음 연락일을 함께 적는 일이다.
 */

const ID = dutyId({ customerKey: "c1", kind: "check_in", target: "", attempt: 1 });
const person = (id: string): DutyActor => ({ id, name: `이름-${id}`, email: `${id}@example.com`, role: "USER" });
const MINE = person("u1");
const OTHER = person("u2");
const CONFLICT = { status: 409, message: GUIDE_CONFLICT_MESSAGE };

const unused = async (): Promise<never> => {
  throw new Error("이 시험에서 쓰지 않는 표");
};

type SaveTx = DutyWriteDb & CompanyDb;
type AuditRow = Parameters<DutyWriteDb["auditLog"]["createMany"]>[0]["data"][number] & { id: string };

function desk() {
  const store = {
    guide: { customerKey: "c1", state: { ...EMPTY_GUIDE_STATE, lastContact: "2026-12-01" }, version: 4, staleKeys: [] } as GuideStateRow,
    marks: [] as StoredMarkRow[],
    audit: [] as AuditRow[],
  };
  let minute = 0;
  const nowOf = () => new Date(new Date(`${TODAY}T01:00:00.000Z`).getTime() + minute * 60_000);
  const markAt = ({ itemKey, version, updatedAt }: MarkWhere) =>
    store.marks.filter((mark) => mark.itemKey === itemKey && mark.version === version && mark.updatedAt.getTime() === updatedAt.getTime());

  const tx: DutyWriteDb = {
    consultingFollowupMark: {
      findMany: async ({ where }) => markAt(where),
      createMany: async ({ data }) => {
        const fresh = data.filter((row) => !store.marks.some((mark) => mark.itemKey === row.itemKey));
        store.marks.push(...fresh);
        return { count: fresh.length };
      },
      updateMany: async ({ where, data: { version, ...data } }) => {
        const found = markAt(where);
        store.marks = store.marks.map((mark) => (found.includes(mark) ? { ...mark, ...data, version: mark.version + version.increment } : mark));
        return { count: found.length };
      },
      deleteMany: async ({ where }) => {
        const found = markAt(where);
        store.marks = store.marks.filter((mark) => !found.includes(mark));
        return { count: found.length };
      },
    },
    policyGuideCompany: {
      create: unused,
      createMany: unused,
      deleteMany: unused,
      updateMany: async ({ where, data }) => {
        if (!("version" in where) || where.version !== store.guide.version) return { count: 0 };
        const { nextContact, lastContact, guidedOn, openSince, missed } = { ...store.guide.state, ...data };
        store.guide = { ...store.guide, state: { nextContact, lastContact, guidedOn, openSince, missed }, version: store.guide.version + 1 };
        return { count: 1 };
      },
    },
    policyGuideDay: { findMany: unused, createMany: unused },
    consultingPromise: { findMany: unused, updateMany: unused },
    auditLog: {
      createMany: async ({ data }) => {
        store.audit.unshift(...data.map((row) => ({ ...row, id: `a${store.audit.length + 1}` })));
      },
      findMany: async ({ where }) => store.audit.filter((row) => row.entityId === where.entityId && where.action.in.includes(row.action)),
    },
  };

  const facts = customerFacts({ contacts: { firstOn: "2026-12-01", lastOn: "2026-12-01" }, alarm: { days: 20, on: TODAY } });
  const readers = Object.fromEntries(
    FACT_PARTS.map((part) => [part, async (ctx: LoadContext) => new Map(ctx.companies.map((company) => [company.key, facts[part]]))]),
  ) as Partial<FactReaders> as FactReaders;
  const source: GuideSource = {
    companies: async () => [{ customerKey: "c1", aliases: [], companyName: "가나상사", owner: "김담당", ownerHasAccount: true, region: "서울", industry: "제조" }],
    states: async () => [store.guide],
    stages: async () => [],
    days: async () => [],
    lastRounds: async () => [],
    read: { progress: async () => [], buckets: async () => [], matchKeys: async () => [] } as Partial<ReadSource> as ReadSource,
  };
  const loader = dutyLoader({
    source,
    signals: async () => [],
    readers: { ...readers, marks: async () => new Map([["c1", store.marks.map(markFactOf)]]) },
    externalNames: async () => new Set<string>(),
    looseMarks: async () => [],
    dutySaves: async () => [],
    storedMarks: async () => new Map([["c1", store.marks]]),
    isDayOff,
    now: nowOf,
  });

  /** 다시 읽은 뒤 쓰기 전 사이에 남이 끼어드는 것. */
  const race: { afterRead?: () => Promise<void> } = {};
  const deps: DutySaveDeps<SaveTx> = {
    isDayOff,
    now: nowOf,
    readCompany: async () => null,
    isAssigned: () => true,
    isAdmin: () => false,
    erpUserId: (actor) => actor.id,
    lineOf: async (id) => {
      const found = await loader.find(id);
      const { afterRead } = race;
      delete race.afterRead;
      await afterRead?.();
      return found;
    },
    // 고객사를 못 찾으면 잠그지 않으므로 잠글 때 읽는 표는 두지 않는다.
    transaction: (fn) => fn(tx as SaveTx),
    handlers: {} as DutySaveDeps<SaveTx>["handlers"],
    followUp: { save: unused },
  };

  const send = (actor: DutyActor, input: DutySaveInput) => {
    minute += 1;
    return saveDuty(input, actor, deps);
  };
  const save = (actor: DutyActor, version: number, values: DutyValues) => send(actor, { id: ID, version, action: "save", values });
  const undo = (actor: DutyActor, version: number) => send(actor, { id: ID, version, action: "undo", values: {} });
  const delayFrom = (actor: DutyActor, version: number, date: string) => send(actor, { id: ID, version, action: "delay", values: { date } });
  /** 화면을 열어 지금 판 번호를 받는다. */
  const open = async (): Promise<number> => (await loader.find(ID))!.line.version;
  return {
    store,
    race,
    open,
    save,
    undo,
    delayFrom,
    /** 화면을 열어 바로 미룬다. 되돌릴 때 쓸 판 번호를 돌려준다. */
    delay: async (actor: DutyActor, date: string): Promise<number> => {
      const version = await open();
      await delayFrom(actor, version, date);
      return version;
    },
    /** 아침 목록에서 고객과 다음 연락일을 정한다. */
    setNextContact: (nextContact: string) => {
      const { customerKey, version, state } = store.guide;
      return writeGuideState(tx, {
        customerKey,
        ownerName: "",
        staleKeys: [],
        version,
        state: { ...state, nextContact },
        updatedBy: OTHER.name,
      });
    },
  };
}

describe("화면을 연 뒤 남이 바꾼 할 일", () => {
  it("아무도 바꾸지 않았으면 저장된다", async () => {
    const { store, save, open } = desk();
    await save(MINE, await open(), { memo: "통화함", date: "2026-12-29" });
    expect(store.guide.state.nextContact).toBe("2026-12-29");
    expect(store.marks).toMatchObject([{ state: "done", note: "통화함", version: 1 }]);
  });

  it("미룬 것을 되돌려 처음과 같아졌으면 처음 연 화면에서 저장된다", async () => {
    const { store, save, undo, open, delay } = desk();
    const seen = await open();
    await undo(OTHER, await delay(OTHER, "2026-12-28"));
    await save(MINE, seen, { memo: "통화함" });
    expect(store.marks).toMatchObject([{ state: "done", note: "통화함" }]);
  });

  it.each(["되돌리기", "옛 화면의 되돌리기"])("%s 로 표시가 지워지고 다음 연락일이 바뀌었으면 덮어쓰지 않는다", async (way) => {
    const { store, save, undo, open, delay, setNextContact } = desk();
    const delayed = await delay(OTHER, "2026-12-28");
    const seen = await open();
    if (way === "되돌리기") await undo(OTHER, delayed);
    else store.marks = [];
    await setNextContact("2027-01-11");

    await expect(save(MINE, seen, { memo: "통화함", date: "2026-12-29" })).rejects.toMatchObject(CONFLICT);
    expect(store.guide.state.nextContact).toBe("2027-01-11");
    expect(store.marks).toEqual([]);
  });

  it("되돌리고 다른 날로 다시 미뤘으면 덮어쓰지 않는다", async () => {
    const { store, undo, open, delay, delayFrom } = desk();
    const delayed = await delay(OTHER, "2026-12-28");
    const seen = await open();
    await undo(OTHER, delayed);
    await delay(OTHER, "2026-12-30");

    await expect(delayFrom(MINE, seen, "2026-12-29")).rejects.toMatchObject(CONFLICT);
    expect(store.marks).toMatchObject([{ state: "later", until: "2026-12-30" }]);
  });

  it("다시 읽은 뒤 쓰기 전에 표시가 지워졌다 다시 생겨도 덮어쓰지 않는다", async () => {
    const { store, race, undo, open, delay, delayFrom } = desk();
    const delayed = await delay(OTHER, "2026-12-28");
    const seen = await open();
    race.afterRead = async () => {
      await undo(OTHER, delayed);
      await delay(OTHER, "2026-12-30");
    };

    await expect(delayFrom(MINE, seen, "2026-12-29")).rejects.toMatchObject(CONFLICT);
    expect(store.marks).toMatchObject([{ state: "later", until: "2026-12-30" }]);
  });

  it("옛 화면에서 내 표시를 지우고 남이 다시 적었으면 내 되돌리기로 지우지 않는다", async () => {
    const { store, undo, delay } = desk();
    const delayed = await delay(MINE, "2026-12-28");
    const mine = store.marks[0]!;
    // 옛 팔로업 화면은 다른 감사 기록을 써서, 여기서는 남의 저장이 보이지 않는다.
    store.marks = [{ ...mine, byUserId: OTHER.id, byName: OTHER.name, until: "2026-12-30", updatedAt: new Date(mine.updatedAt.getTime() + 60_000) }];

    await expect(undo(MINE, delayed)).rejects.toMatchObject(CONFLICT);
    expect(store.marks).toMatchObject([{ byUserId: OTHER.id, until: "2026-12-30" }]);
  });

  it("고쳐 적은 표시도 남이 새로 만든 것이면 앞 값으로 되돌리지 않는다", async () => {
    const { store, undo, delay } = desk();
    await delay(MINE, "2026-12-28");
    const again = await delay(MINE, "2026-12-29");
    const mine = store.marks[0]!;
    expect(mine.version).toBe(2);
    store.marks = [{ ...mine, byUserId: OTHER.id, byName: OTHER.name, until: "2026-12-30", updatedAt: new Date(mine.updatedAt.getTime() + 60_000) }];

    await expect(undo(MINE, again)).rejects.toMatchObject(CONFLICT);
    expect(store.marks).toMatchObject([{ byUserId: OTHER.id, until: "2026-12-30", version: 2 }]);
  });
});
