/**
 * 「이 정책 자료 열기」 시험 자료 — 고객사 · 판정 · 진행 · 단계 줄 · 자료 카드와, 그 조건대로 골라 주는 가짜 DB.
 * 가짜 DB 는 넘겨받은 조건을 그대로 따져야 한다. 조건이 빠지면 시험이 잡아낸다.
 */
import type { GuideCompanyRow, GuideSource, GuideStageRow } from "../policy-deadline/guide-types";
import type { DeadlineBucket, ReadMatchKey, StoredProgress } from "../policy-deadline/types";
import { NEW_FIELDS } from "../policy-journey/fields";
import type { LibraryCardRow, PolicyLibraryDb } from "./read";

export const companyRow = (customerKey: string, companyName: string, aliases: string[] = []): GuideCompanyRow => ({
  customerKey,
  aliases,
  companyName,
  owner: "김담당",
  ownerHasAccount: true,
  region: "",
  industry: "",
});

export const libraryCard = (id: string, over: Partial<LibraryCardRow> = {}): LibraryCardRow => ({
  id,
  domain: "policy-fund",
  kind: "process",
  title: `${id} 안내`,
  body: `${id} 본문`,
  conditions: [],
  conditionNote: "",
  section: "steps",
  tags: [],
  confidence: "confirmed",
  sourceType: "notice",
  sourceRef: null,
  sourceQuote: null,
  sourceUrl: "",
  taskRef: null,
  order: 0,
  archivedAt: null,
  ...over,
});

export interface LibraryFixture {
  /** 담당 범위 안의 고객사(원천은 넘겨받은 열쇠로만 거른다). */
  companies: GuideCompanyRow[];
  matches?: { customerKey: string; bucketKey: string }[];
  progress?: { customerKey: string; bucketKey: string }[];
  stages?: { customerKey: string; bucketKey: string; ownerName?: string; title?: string }[];
  buckets?: { bucketKey: string; title: string; category?: string }[];
  canons?: { key: string; name: string; content: unknown }[];
  cards: LibraryCardRow[];
  links?: { bucketKey: string; cardId: string }[];
  /** 회사 전체의 고객 이름표 — 담당 밖 고객도 든다. */
  everyone?: { customerKey: string; companyName: string; aliases?: string[]; bizno?: string }[];
  signals?: { customerKey: string; companyName: string; aliases?: string[] }[];
}

const DAY = new Date("2026-12-01T00:00:00Z");
const bucketOf = (row: { bucketKey: string; title: string; category?: string }): DeadlineBucket => ({
  repAnnouncementId: "a1",
  announcementIds: ["a1"],
  agency: "",
  category: "",
  url: "",
  applyEnd: null,
  ...row,
});
const matchOf = (row: { customerKey: string; bucketKey: string }): ReadMatchKey => ({ verdict: "fit", toCheck: [], fitLabels: [], tier: "high", ...row });
const progressOf = (row: { customerKey: string; bucketKey: string }): StoredProgress => ({
  trackId: "t1",
  byUserId: null,
  byName: "",
  via: "web",
  createdAt: DAY,
  ...row,
});
const stageOf = (row: { customerKey: string; bucketKey: string; ownerName?: string; title?: string }): GuideStageRow => ({
  id: `${row.customerKey}/${row.bucketKey}`,
  ownerName: "",
  title: "",
  ...NEW_FIELDS,
  applyEnd: null,
  firstSeenAt: DAY,
  goneAt: null,
  version: 1,
  ...row,
});

const allow = (keys: readonly string[] | null | undefined, key: string): boolean => !keys || keys.includes(key);

export function librarySource(data: LibraryFixture): GuideSource {
  const rows = <T extends { customerKey: string; bucketKey: string }>(
    list: readonly T[] | undefined,
    filter: { customerKeys: string[] | null; bucketKeys?: string[] },
  ): T[] => (list ?? []).filter((row) => allow(filter.customerKeys, row.customerKey) && allow(filter.bucketKeys, row.bucketKey));
  return {
    read: {
      companies: async () => [],
      buckets: async (keys) =>
        (data.buckets ?? []).filter((row) => allow(keys, row.bucketKey)).map(bucketOf),
      matchCounts: async () => [],
      matches: async () => [],
      matchKeys: async (filter) => rows(data.matches, filter).map(matchOf),
      progress: async (filter) => rows(data.progress, filter).map(progressOf),
      lastRun: async () => null,
    },
    companies: async ({ customerKeys }) => data.companies.filter((company) => allow(customerKeys, company.customerKey)),
    states: async () => [],
    stages: async (keys) =>
      (data.stages ?? [])
        .filter((row) => keys.includes(row.customerKey))
        .map(stageOf),
    days: async () => [],
    lastRounds: async () => [],
  };
}

export function libraryDb(data: LibraryFixture): PolicyLibraryDb {
  return {
    consultingCard: {
      findMany: async ({ where }) =>
        data.cards.filter(
          (card) =>
            card.archivedAt === where.archivedAt &&
            card.taskRef === where.taskRef &&
            card.confidence === where.confidence &&
            where.kind.in.some((kind) => kind === card.kind) &&
            !where.domain.notIn.includes(card.domain) &&
            !where.section.notIn.includes(card.section) &&
            !where.sourceType.notIn.includes(card.sourceType),
        ),
    },
    consultingPolicyCardLink: {
      findMany: async ({ where }) =>
        (data.links ?? []).filter((link) => link.bucketKey === where.bucketKey).map(({ cardId }) => ({ cardId })),
    },
    policyCanon: { findUnique: async ({ where }) => (data.canons ?? []).find((canon) => canon.key === where.key) ?? null },
    policyDeadlineCompany: { findMany: async () => (data.everyone ?? []).map((row) => ({ aliases: [], bizno: "", ...row })) },
    consultingCustomerSignal: { findMany: async () => (data.signals ?? []).map((row) => ({ aliases: [], ...row })) },
  };
}
