/**
 * 「오늘 안내할 고객사」의 DB 창구(NO.1061) — `db.ts` 처럼 표를 **구조형**으로만 안다(Prisma 클라이언트를 가져오지 않는다).
 * 표 넷(policyGuideCompany·policyGuideDay·policyGuideDoc·policyActionPlan)은 이 기능 것이고, 업체 줄은 정책별 고객사 표를,
 * 통화로 한 연락 약속은 컨설팅 관제실 표(NO.1052)를 읽기만 한다.
 */
import { ACTION_PLAN_STATUSES, storedActionPlan, type StoredActionPlan } from "../../engine/action-plan";
import { addDays } from "./business-days";
import type { PlanReason } from "./daily-plan";
import type { DeadlineDocsDb } from "./db";
import { EMPTY_GUIDE_STATE, mergeGuideStates, type GuideDay, type GuideState } from "./guide-day";
import { byCustomerKey, keysOf, ownKeysOf } from "./guide-load";
import { GUIDE_CONFLICT_MESSAGE } from "./guide-save";
import type { GuideDayStore, GuideSource, GuideStateKey, WantedActionPlan } from "./guide-types";
import { kstDateKey } from "./kst";
import { isOwnRow, journeyOwnerName, shownCompanyName } from "./owner-name";
import { DeadlineProgressError } from "./progress";
import type { ReadSource, StoredDocMark } from "./types";

type In = { in: string[] };

/** 업체 정보를 찾아봤지만 없을 때 판정기가 `error` 칸에 적는 글. */
export const PROFILE_NOT_FOUND = "업체 정보를 찾지 못했습니다";

export interface GuideCompanyRecord {
  customerKey: string;
  aliases: string[];
  companyName: string;
  consultantNames: string[];
  readConsultantIds: string[];
  /** Prisma Json 칸. */
  profile: unknown;
  /** 없으면 빈 글자. */
  bizno: string;
  error: string | null;
}

export interface GuideStateRecord extends GuideState, GuideStateKey {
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

/** 통화·상담 녹취에서 찾은 연락 약속 한 건 — 날짜는 KST YYYY-MM-DD. */
export interface GuidePromiseRecord {
  customerKey: string;
  madeOn: string;
  dueDate: string | null;
}

export interface GuideReadDb {
  consultingPromise: {
    findMany(args: {
      where: { customerKey: In; kind: "contact"; state: In; markedState: null; dueDate: { gte: string } };
      select: { customerKey: true; madeOn: true; dueDate: true };
    }): PromiseLike<GuidePromiseRecord[]>;
  };
  policyDeadlineCompany: {
    findMany(args: {
      where: { readConsultantIds?: { has: string }; customerKey?: In };
      select: { customerKey: true; aliases: true; companyName: true; consultantNames: true; readConsultantIds: true; profile: true; bizno: true; error: true };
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
    createMany(args: { data: Array<GuideStateKey & { updatedBy: string }>; skipDuplicates: true }): PromiseLike<unknown>;
    updateMany(args: {
      where:
        | (GuideStateKey & { version: number })
        | {
            openSince: null;
            AND: Array<{ OR: GuideStateKey[] } | { OR: Array<{ lastContact: null } | { lastContact: { lt: string } }> }>;
          };
      data: Partial<GuideState> & { version?: { increment: number }; updatedBy?: string };
    }): PromiseLike<{ count: number }>;
    deleteMany(args: { where: { OR: GuideStateKey[] } }): PromiseLike<unknown>;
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

export type AppAccount = { name: string; approved: boolean };

/** ERP 계정을 찾는 규칙과 같다 — 그 이름의 계정이 하나뿐이고 승인된 것일 때만. 같은 이름이 둘이면 누구인지 정하지 않는다. ERP 관제실도 이 함수로 센다. */
export function appAccountFinder(accounts: readonly AppAccount[]): (name: string) => boolean {
  return (name) => {
    const wanted = name.trim();
    const same = accounts.filter((account) => account.name.trim() === wanted);
    return wanted !== "" && same.length === 1 && same[0]!.approved;
  };
}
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

/** 지난 약속을 며칠까지 챙기나 — 관제실이 어긴 약속을 올리는 기간과 같다. */
const PAST_PROMISE_DAYS = 30;
/** 아직 지켜지지 않은 약속. `unchecked` 는 통화 기록이 모이지 않는 담당의 지난 약속이라, 결과를 적을 때까지 남긴다. */
const OPEN_PROMISES = ["planned", "missed", "unchecked"];

/** 약속을 다음 연락일에 합친다 — 이른 쪽을 남기고, 약속한 뒤에 통화 결과를 적었으면 그 결과를 따른다. */
function withPromises(state: GuideState, promises: readonly GuidePromiseRecord[]): GuideState {
  const { lastContact } = state;
  return promises
    .filter(({ madeOn, dueDate }) => dueDate !== null && (lastContact === null || (madeOn >= lastContact && dueDate > lastContact)))
    .reduce<GuideState>((merged, { dueDate }) => mergeGuideStates(merged, { ...EMPTY_GUIDE_STATE, nextContact: dueDate }), state);
}

export function guideSource(
  db: GuideReadDb,
  rest: {
    read: ReadSource;
    stages: GuideSource["stages"];
    /** 컨설턴트 앱 계정 모두(승인 전 · 중지 포함). ERP 계정이 없는 담당도 그 앱에서 제 고객사를 본다. 못 읽으면 던진다. */
    appAccounts: () => Promise<readonly AppAccount[]>;
    today?: () => string;
  },
): GuideSource {
  const today = rest.today ?? (() => kstDateKey(new Date()));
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
        select: { customerKey: true, aliases: true, companyName: true, consultantNames: true, readConsultantIds: true, profile: true, bizno: true, error: true },
      });
      const withoutErp = rows.some((r) => r.readConsultantIds.length === 0 && r.consultantNames.some((name) => name.trim()));
      const hasAppAccount = appAccountFinder(withoutErp ? await rest.appAccounts() : []);
      return rows.map((r) => {
        const profile = isRecord(r.profile) ? r.profile : {};
        return {
          customerKey: r.customerKey,
          aliases: r.aliases,
          companyName: shownCompanyName(r.customerKey, r.companyName),
          owner: r.consultantNames[0]?.trim() ?? "",
          ownerHasAccount: r.readConsultantIds.length > 0 || r.consultantNames.some(hasAppAccount),
          needsBizCert: r.bizno === "" && r.error === PROFILE_NOT_FOUND,
          region: [textOf(profile.region), textOf(profile.regionSigungu)].filter(Boolean).join(" "),
          industry: textOf(profile.industry),
          ...(typeof profile.employeeCount === "number" && { employees: profile.employeeCount }),
        };
      });
    },

    async states(companies) {
      if (companies.length === 0) return [];
      const [rows, promises] = await Promise.all([
        db.policyGuideCompany.findMany({ where: { customerKey: { in: [...new Set(companies.flatMap(keysOf))] } } }),
        db.consultingPromise.findMany({
          where: {
            customerKey: { in: [...new Set(companies.flatMap(ownKeysOf))] },
            kind: "contact",
            state: { in: OPEN_PROMISES },
            markedState: null,
            dueDate: { gte: addDays(today(), -PAST_PROMISE_DAYS) },
          },
          select: { customerKey: true, madeOn: true, dueDate: true },
        }),
      ]);
      const promisesOf = byCustomerKey(promises);
      const rowsOf = byCustomerKey(rows);
      return companies.map((company) => {
        const { customerKey } = company;
        const found = keysOf(company)
          .flatMap((key) => rowsOf.get(key) ?? [])
          .filter((r) => isOwnRow(r, company));
        const stored = found.reduce<GuideState>(mergeGuideStates, EMPTY_GUIDE_STATE);
        return {
          customerKey,
          state: withPromises(stored, ownKeysOf(company).flatMap((key) => promisesOf.get(key) ?? [])),
          stored,
          version: found.find((r) => r.customerKey === customerKey)?.version ?? 0,
          staleKeys: found.filter((r) => r.customerKey !== customerKey).map((r) => ({ customerKey: r.customerKey, ownerName: r.ownerName })),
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
    async saveDays(dateKey, days, companies) {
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
        const nameOf = new Map(companies.map((c) => [c.customerKey, c.companyName]));
        // 상호를 모르는 전화번호 열쇠는 누구의 줄인지 알 수 없어 적지 않는다.
        const owned = keys
          .filter((key) => nameOf.has(key) || !key.startsWith("p:"))
          .map((customerKey) => ({ customerKey, ownerName: journeyOwnerName(customerKey, nameOf.get(customerKey) ?? "") }));
        if (owned.length === 0) return;
        await tx.policyGuideCompany.createMany({
          data: owned.map((key) => ({ ...key, updatedBy: "" })),
          skipDuplicates: true,
        });
        // version 은 올리지 않는다 — 아침에 화면을 열어 둔 사람의 저장이 막히지 않게.
        await tx.policyGuideCompany.updateMany({
          where: { openSince: null, AND: [{ OR: owned }, { OR: [{ lastContact: null }, { lastContact: { lt: dateKey } }] }] },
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

/** 실행 계획 줄(PolicyActionPlan)에서 화면이 읽는 칸. */
export interface ActionPlanRecord {
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  status: string;
  plan: unknown;
  writtenAt: Date | null;
  updatedAt: Date;
}

export interface ActionPlanReadDb {
  policyDeadlineCompany: DeadlineDocsDb["policyDeadlineCompany"];
  policyActionPlan: {
    findMany(args: { where: { customerKey: In; bucketKey: string } }): PromiseLike<ActionPlanRecord[]>;
  };
}

/** 실행 계획을 청하는 자리 — prisma 자신과 트랜잭션의 tx 둘 다 맞는다. */
export interface ActionPlanWantDb {
  policyActionPlan: {
    createMany(args: { data: (WantedActionPlan & { status: "wanted"; updatedAt: Date })[]; skipDuplicates: true }): PromiseLike<unknown>;
    updateMany(args: {
      where: { customerKey: string; ownerName: string; bucketKey: string; status: In };
      data: { status: "wanted"; requestedBy: string; requestedAt: Date; updatedAt: Date };
    }): PromiseLike<unknown>;
  };
}

/** 업체 × 정책의 계획 하나 — 옛 열쇠 줄까지 보고, 글이 있는 줄을 먼저 고른다. */
export async function readActionPlan(
  db: ActionPlanReadDb,
  { customerKey, companyName }: { customerKey: string; companyName: string },
  bucketKey: string,
): Promise<StoredActionPlan | null> {
  const [found] = await db.policyDeadlineCompany.findMany({
    where: { customerKey: { in: [customerKey] } },
    select: { customerKey: true, aliases: true, companyName: true },
  });
  const rows = await db.policyActionPlan.findMany({
    where: { customerKey: { in: keysOf({ customerKey, aliases: found?.aliases ?? [] }) }, bucketKey },
  });
  const [latest] = rows
    .filter((row) => isOwnRow(row, { customerKey, companyName }))
    .map((row) => ({ row, plan: storedActionPlan(row.plan) }))
    .sort((a, b) => Number(b.plan !== null) - Number(a.plan !== null) || b.row.updatedAt.getTime() - a.row.updatedAt.getTime());
  if (!latest) return null;
  const status = ACTION_PLAN_STATUSES.find((s) => s === latest.row.status) ?? "failed";
  return { customerKey, bucketKey, status, plan: latest.plan, writtenAt: latest.row.writtenAt };
}

/** 없는 줄은 만들고, 만들지 못했거나 글이 깨진 줄은 다시 차례에 올린다. 만드는 중인 줄은 그대로 둔다. */
export async function wantActionPlan(db: ActionPlanWantDb, row: WantedActionPlan): Promise<void> {
  const { customerKey, ownerName, bucketKey, requestedBy, requestedAt } = row;
  const updatedAt = requestedAt;
  await db.policyActionPlan.createMany({ data: [{ ...row, status: "wanted", updatedAt }], skipDuplicates: true });
  await db.policyActionPlan.updateMany({
    where: { customerKey, ownerName, bucketKey, status: { in: ["failed", "ready"] } },
    data: { status: "wanted", requestedBy, requestedAt, updatedAt },
  });
}

/** 고유 키 충돌(Prisma P2002)인가 — code 칸만 본다. */
function isUniqueConflict(error: unknown): boolean {
  return isRecord(error) && error.code === "P2002";
}

/** 앱의 commit 이 단계 이동과 같은 트랜잭션에서 부른다. 읽은 판과 다르면 409. */
export async function writeGuideState(
  tx: GuideWriteDb,
  input: GuideStateKey & { staleKeys: GuideStateKey[]; version: number; state: GuideState; updatedBy: string },
): Promise<void> {
  const { customerKey, ownerName, staleKeys, version, state, updatedBy } = input;
  const conflict = () => new DeadlineProgressError(409, "CONFLICT", GUIDE_CONFLICT_MESSAGE);
  const { count } = await tx.policyGuideCompany.updateMany({
    where: { customerKey, ownerName, version },
    data: { ...state, version: { increment: 1 }, updatedBy },
  });
  if (count !== 1) {
    // version 0 은 줄이 아직 없을 수 있다(아침 목록이 만든 빈 줄은 위에서 갱신된다).
    if (version !== 0) throw conflict();
    try {
      await tx.policyGuideCompany.create({ data: { ...state, customerKey, ownerName, version: 1, updatedBy } });
    } catch (error) {
      if (isUniqueConflict(error)) throw conflict();
      throw error;
    }
  }
  if (staleKeys.length > 0) await tx.policyGuideCompany.deleteMany({ where: { OR: staleKeys } });
}
