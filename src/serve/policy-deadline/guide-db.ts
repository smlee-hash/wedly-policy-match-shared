/**
 * 「오늘 안내할 고객사」의 DB 창구(NO.1061) — `db.ts` 처럼 표를 **구조형**으로만 안다(Prisma 클라이언트를 가져오지 않는다).
 * 표 셋(policyGuideCompany·policyGuideDay·policyGuideDoc)은 이 기능 것이고, 업체 줄은 정책별 고객사 표를 읽는다.
 */
import type { PlanReason } from "./daily-plan";
import { EMPTY_GUIDE_STATE, mergeGuideStates, type GuideDay, type GuideState } from "./guide-day";
import { keysOf } from "./guide-load";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideDayStore, GuideSource } from "./guide-types";
import { DeadlineProgressError } from "./progress";
import type { ReadSource, StoredDocMark } from "./types";

type In = { in: string[] };

export interface GuideCompanyRecord {
  customerKey: string;
  aliases: string[];
  companyName: string;
  consultantNames: string[];
  /** Prisma Json 칸. */
  profile: unknown;
}

export interface GuideStateRecord extends GuideState {
  customerKey: string;
  version: number;
}

export interface GuideDayRecord {
  owner: string;
  dateKey: string;
  /** Prisma Json 칸 — 모양은 읽을 때 줄마다 확인한다. */
  rows: unknown;
  later: unknown;
  empty: string[];
  roundStartedOn: string;
  endsOn: string;
}

export interface GuideReadDb {
  policyDeadlineCompany: {
    findMany(args: {
      where: { readConsultantIds?: { has: string }; customerKey?: In };
      select: { customerKey: true; aliases: true; companyName: true; consultantNames: true; profile: true };
    }): PromiseLike<GuideCompanyRecord[]>;
  };
  policyGuideCompany: {
    findMany(args: { where: { customerKey: In } }): PromiseLike<GuideStateRecord[]>;
  };
  policyGuideDay: {
    /** 겹선언으로 나누지 않는다 — Prisma 의 제네릭 메서드가 겹선언에는 맞지 않는다. */
    findMany(args: {
      where: { dateKey: string | { lt: string } };
      orderBy?: Array<{ owner: "asc" } | { dateKey: "desc" }>;
      distinct?: "owner"[];
    }): PromiseLike<GuideDayRecord[]>;
  };
}

export interface GuideWriteDb {
  policyGuideCompany: {
    create(args: { data: GuideStateRecord & { updatedBy: string } }): PromiseLike<unknown>;
    createMany(args: { data: Array<{ customerKey: string; updatedBy: string }>; skipDuplicates: true }): PromiseLike<unknown>;
    updateMany(args: {
      where: {
        customerKey: string | In;
        version?: number;
        openSince?: null;
        OR?: Array<{ lastContact: null } | { lastContact: { lt: string } }>;
      };
      data: Partial<GuideState> & { version?: { increment: number }; updatedBy?: string };
    }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: { customerKey: In } }): PromiseLike<unknown>;
  };
  policyGuideDay: {
    createMany(args: {
      data: Array<{
        owner: string;
        dateKey: string;
        rows: GuideDay["rows"];
        later: Array<{ key: string; on: string }>;
        empty: string[];
        roundStartedOn: string;
        endsOn: string;
      }>;
      skipDuplicates: true;
    }): PromiseLike<unknown>;
    findMany(args: { where: { dateKey: string } }): PromiseLike<Array<{ rows: unknown }>>;
  };
}

const REASONS: readonly unknown[] = ["promise", "docs", "urgent", "turn"];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isText = (v: unknown): v is string => typeof v === "string";
const textOf = (v: unknown): string => (isText(v) ? v : "");
const recordsOf = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);

function dayRowsOf(value: unknown): GuideDay["rows"] {
  return recordsOf(value).flatMap(({ key, reason, bucketKeys }) =>
    isText(key) && REASONS.includes(reason) && Array.isArray(bucketKeys) && bucketKeys.every(isText)
      ? [{ key, reason: reason as PlanReason, bucketKeys }]
      : [],
  );
}

function turnsOf(value: unknown): GuideDay["later"] {
  return recordsOf(value).flatMap(({ key, on }) => (isText(key) && isText(on) ? [{ key, on }] : []));
}

export function guideSource(db: GuideReadDb, rest: { read: ReadSource; stages: GuideSource["stages"] }): GuideSource {
  return {
    read: rest.read,
    stages: rest.stages,

    async companies(filter) {
      if (filter.customerKeys !== undefined && filter.customerKeys.length === 0) return [];
      const rows = await db.policyDeadlineCompany.findMany({
        where: {
          ...(filter.readerId !== undefined ? { readConsultantIds: { has: filter.readerId } } : {}),
          ...(filter.customerKeys !== undefined ? { customerKey: { in: filter.customerKeys } } : {}),
        },
        select: { customerKey: true, aliases: true, companyName: true, consultantNames: true, profile: true },
      });
      return rows.map((r) => {
        const profile = isRecord(r.profile) ? r.profile : {};
        return {
          customerKey: r.customerKey,
          aliases: r.aliases,
          companyName: r.companyName,
          owner: r.consultantNames[0]?.trim() ?? "",
          region: [textOf(profile.region), textOf(profile.regionSigungu)].filter(Boolean).join(" "),
          industry: textOf(profile.industry),
        };
      });
    },

    async states(companies) {
      if (companies.length === 0) return [];
      const rows = await db.policyGuideCompany.findMany({ where: { customerKey: { in: [...new Set(companies.flatMap(keysOf))] } } });
      const rowOf = new Map(rows.map((r) => [r.customerKey, r]));
      return companies.map((company) => {
        const found = keysOf(company).flatMap((key) => rowOf.get(key) ?? []);
        return {
          customerKey: company.customerKey,
          state: found.reduce<GuideState>(mergeGuideStates, EMPTY_GUIDE_STATE),
          version: rowOf.get(company.customerKey)?.version ?? 0,
          staleKeys: found.map((r) => r.customerKey).filter((key) => key !== company.customerKey),
        };
      });
    },

    async days(dateKey) {
      const rows = await db.policyGuideDay.findMany({ where: { dateKey } });
      return rows.map((r) => ({
        owner: r.owner,
        dateKey: r.dateKey,
        rows: dayRowsOf(r.rows),
        later: turnsOf(r.later),
        empty: r.empty,
        roundStartedOn: r.roundStartedOn,
        endsOn: r.endsOn,
      }));
    },

    async lastRounds(before) {
      const rows = await db.policyGuideDay.findMany({
        where: { dateKey: { lt: before } },
        orderBy: [{ owner: "asc" }, { dateKey: "desc" }],
        distinct: ["owner"],
      });
      return rows.map(({ owner, roundStartedOn }) => ({ owner, roundStartedOn }));
    },
  };
}

export function guideDayStore(db: { $transaction<T>(fn: (tx: GuideWriteDb) => Promise<T>): Promise<T> }): GuideDayStore {
  return {
    async saveDays(dateKey, days) {
      if (days.length === 0) return;
      await db.$transaction(async (tx) => {
        await tx.policyGuideDay.createMany({
          data: days.map(({ owner, rows, later, empty, roundStartedOn, endsOn }) => ({
            owner,
            dateKey,
            rows,
            later,
            empty,
            roundStartedOn,
            endsOn,
          })),
          skipDuplicates: true,
        });
        // 다른 서버가 먼저 넣은 장이 남았을 수 있어, 저장돼 있는 것으로 센다.
        const saved = await tx.policyGuideDay.findMany({ where: { dateKey } });
        // 서류 챙기기 줄은 이번 바퀴 안내가 밀린 것이 아니라 openSince 를 찍지 않는다.
        const keys = [...new Set(saved.flatMap((day) => dayRowsOf(day.rows).filter((r) => r.reason !== "docs").map((r) => r.key)))];
        if (keys.length === 0) return;
        await tx.policyGuideCompany.createMany({
          data: keys.map((customerKey) => ({ customerKey, updatedBy: "" })),
          skipDuplicates: true,
        });
        // version 은 올리지 않는다 — 아침에 화면을 열어 둔 사람의 저장이 막히지 않게.
        await tx.policyGuideCompany.updateMany({
          where: { customerKey: { in: keys }, openSince: null, OR: [{ lastContact: null }, { lastContact: { lt: dateKey } }] },
          data: { openSince: dateKey },
        });
      });
    },
  };
}

/** 서류 표시를 쓰는 자리 — prisma 자신과 트랜잭션의 tx 둘 다 맞는다. */
export interface GuideDocsWriteDb {
  policyGuideDoc: {
    createMany(args: { data: StoredDocMark[]; skipDuplicates: true }): PromiseLike<unknown>;
    updateMany(args: {
      where: { customerKey: string; ownerName: string; bucketKey: string; docKey: In };
      data: { state: StoredDocMark["state"]; updatedBy: string; updatedAt: Date };
    }): PromiseLike<unknown>;
  };
}

/** 표시 저장 한 번(업체·정책·표시가 같은 서류 묶음) — 없는 줄은 만들고 있는 줄은 덮는다. */
export async function writeGuideDocMarks(tx: GuideDocsWriteDb, rows: readonly StoredDocMark[]): Promise<void> {
  if (rows.length === 0) return;
  const { customerKey, ownerName, bucketKey, state, updatedBy, updatedAt } = rows[0];
  await tx.policyGuideDoc.createMany({ data: [...rows], skipDuplicates: true });
  await tx.policyGuideDoc.updateMany({
    where: { customerKey, ownerName, bucketKey, docKey: { in: rows.map((r) => r.docKey) } },
    data: { state, updatedBy, updatedAt },
  });
}

/** 고유 키 충돌(Prisma P2002)인가 — code 칸만 본다. */
function isUniqueConflict(error: unknown): boolean {
  return isRecord(error) && error.code === "P2002";
}

/** 앱의 commit 이 단계 이동과 같은 트랜잭션에서 부른다. 읽은 판과 다르면 409. */
export async function writeGuideState(
  tx: GuideWriteDb,
  input: { customerKey: string; staleKeys: string[]; version: number; state: GuideState; updatedBy: string },
): Promise<void> {
  const { customerKey, staleKeys, version, state, updatedBy } = input;
  const conflict = () => new DeadlineProgressError(409, "CONFLICT", GUIDE_CONFLICT_MESSAGE);
  const { count } = await tx.policyGuideCompany.updateMany({
    where: { customerKey, version },
    data: { ...state, version: { increment: 1 }, updatedBy },
  });
  if (count !== 1) {
    // version 0 은 줄이 아직 없을 수 있다(아침 목록이 만든 빈 줄은 위에서 갱신된다).
    if (version !== 0) throw conflict();
    try {
      await tx.policyGuideCompany.create({ data: { ...state, customerKey, version: 1, updatedBy } });
    } catch (error) {
      if (isUniqueConflict(error)) throw conflict();
      throw error;
    }
  }
  if (staleKeys.length > 0) await tx.policyGuideCompany.deleteMany({ where: { customerKey: { in: staleKeys } } });
}
