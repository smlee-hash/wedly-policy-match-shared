/**
 * 정책 노하우 통로의 DB 모양(NO.1092). 앱의 `prisma` 를 그대로 넘길 수 있게 칸 이름과 args 모양을 Prisma 에 맞춘다.
 * 저장된 Json 은 믿지 않고 아는 칸만 읽는다. 비울 때는 null 대신 `{}` 를 쓴다(Prisma 의 Json 칸은 null 을 받지 않는다).
 */
import type { BusinessProfile } from "../../engine/match-engine";
import { journeyOwnerName } from "../policy-deadline/owner-name";
import type { CheckItem } from "../policy-deadline/tier";
import { bandsOf, checkKeysOf, readBands, readStrings } from "./bands";
import type { KnowhowCustomer, KnowhowDeps } from "./handler";
import type { seedCardsWhere } from "./seed";
import type { CaseResult, CaseRow, CaseText, WorkContext, WorkStage } from "./types";

/* ───────── 저장하는 Json ───────── */

export type TipFlag = { key: string; name: string; at: string };
export type CaseTextJson = { blocker: string; solution: string };

export type TipPrev = {
  text: string;
  status: string;
  nextText: string | null;
  flags: TipFlag[];
  flaggedAt: string | null;
  proposedAt: string | null;
  proposedFromCaseId: string | null;
  sourceCaseIds: string[];
  confirmedById: string | null;
  confirmedByName: string;
  confirmedAt: string | null;
  retiredAt: string | null;
};

export type CasePrev = {
  shared: CaseTextJson | null;
  shareStatus: string;
  confirmedById: string | null;
  confirmedByName: string;
  confirmedAt: string | null;
  editedAt: string | null;
  sourceChangedAt: string | null;
};

/**
 * `version` 은 누른 직후의 판 번호. 지금 판 번호와 같아야 되돌린다.
 * `textSince` 는 요령의 지금 문장이 보이기 시작한 판 번호(요령만).
 */
export type UndoState<P> = { by: string; at: string; version: number; prev: P; textSince?: number };

/** 판정 점검 제안을 정할 때 본 것. 다시 낼지는 `count` 로 가린다. */
export type FitSeen = {
  rule: "missing" | "heavy";
  total: number;
  count: number;
  details: { label: string; count: number }[];
  unknown: number;
  item: string;
};

export type FitPrev = {
  status: string;
  evidence: Partial<FitSeen>;
  decidedById: string | null;
  decidedByName: string;
  decidedAt: string | null;
};

/* ───────── 표 한 줄 ───────── */

export interface KnowhowCaseRecord {
  id: string;
  customerKey: string;
  ownerName: string;
  bucketKey: string;
  attempt: number;
  policyTitle: string;
  category: string;
  agency: string;
  result: string | null;
  closedAt: Date | null;
  bands: unknown;
  tier: string;
  checkKeys: unknown;
  blockerKinds: unknown;
  reviewedAt: Date | null;
  rejectKind: string;
  draft: unknown;
  draftedAt: Date | null;
  shared: unknown;
  shareStatus: string;
  writeStatus: string;
  confirmedById: string | null;
  confirmedByName: string;
  confirmedAt: Date | null;
  editedAt: Date | null;
  hiddenAt: Date | null;
  sourceChangedAt: Date | null;
  undoState: unknown;
  version: number;
}

export interface KnowhowTipRecord {
  id: string;
  bucketKey: string;
  sortOrder: number;
  text: string;
  status: string;
  confirmedById: string | null;
  confirmedByName: string;
  confirmedAt: Date | null;
  flags: unknown;
  flaggedAt: Date | null;
  nextText: string | null;
  proposedAt: Date | null;
  proposedFromCaseId: string | null;
  sourceCaseIds: unknown;
  retiredAt: Date | null;
  undoState: unknown;
  version: number;
  createdAt: Date;
}

export interface KnowhowUseRecord {
  kind: string;
  app: string;
  viewerKey: string;
  viewerName: string;
  bucketKey: string;
  customerKey: string;
  caseId: string;
  tipId: string;
  stage: string;
  dayKey: string;
}

/** 판정 점검 제안을 받아들였는지 넘겼는지 적는 줄(ConsultingPolicyFitCheck). (bucketKey, ruleKey) 가 하나뿐이다. */
export interface KnowhowFitRecord {
  id: string;
  bucketKey: string;
  ruleKey: string;
  status: string;
  evidence: unknown;
  decidedById: string | null;
  decidedByName: string;
  decidedAt: Date | null;
  version: number;
}

/* ───────── DB ───────── */

type Keys = { in: string[] };
type NextVersion = { increment: number };

export type KnowhowFitChange = {
  status: string;
  evidence: Partial<FitSeen> & { undo?: UndoState<FitPrev> };
  decidedById: string | null;
  decidedByName: string;
  decidedAt: Date | null;
};

export type KnowhowCaseChange = {
  shared?: CaseTextJson | Record<string, never>;
  shareStatus?: string;
  confirmedById?: string | null;
  confirmedByName?: string;
  confirmedAt?: Date | null;
  editedAt?: Date | null;
  sourceChangedAt?: Date | null;
  undoState: UndoState<CasePrev> | Record<string, never>;
  version: NextVersion;
};

export type KnowhowTipChange = {
  text?: string;
  status?: string;
  nextText?: string | null;
  flags?: TipFlag[];
  flaggedAt?: Date | null;
  proposedAt?: Date | null;
  proposedFromCaseId?: string | null;
  sourceCaseIds?: string[];
  confirmedById?: string | null;
  confirmedByName?: string;
  confirmedAt?: Date | null;
  retiredAt?: Date | null;
  undoState?: UndoState<TipPrev> | { textSince?: number };
  version: NextVersion;
};

export type KnowhowCaseWhere = {
  bucketKey?: string;
  category?: string;
  agency?: string;
  OR?: ({ bucketKey: string } | { id: Keys })[];
};

/** 거래 안에서도 쓰는 표들. */
export interface KnowhowTables {
  consultingPolicyCase: {
    findMany(args: { where: KnowhowCaseWhere }): PromiseLike<KnowhowCaseRecord[]>;
    findUnique(args: { where: { id: string } }): PromiseLike<KnowhowCaseRecord | null>;
    updateMany(args: { where: { id: string; version: number }; data: KnowhowCaseChange }): PromiseLike<{ count: number }>;
  };
  consultingPolicyTip: {
    findMany(args: { where: { bucketKey: string; retiredAt: null } }): PromiseLike<KnowhowTipRecord[]>;
    findUnique(args: { where: { id: string } }): PromiseLike<KnowhowTipRecord | null>;
    updateMany(args: { where: { id: string; version: number }; data: KnowhowTipChange }): PromiseLike<{ count: number }>;
  };
  consultingKnowhowUse: {
    createMany(args: { data: KnowhowUseRecord[]; skipDuplicates: boolean }): PromiseLike<{ count: number }>;
  };
  /** 컨설턴트 앱에는 없다. */
  consultingPolicyFitCheck?: {
    findMany(args: { where: { bucketKey: string } }): PromiseLike<KnowhowFitRecord[]>;
    findFirst(args: { where: { bucketKey: string; ruleKey: string } }): PromiseLike<KnowhowFitRecord | null>;
    create(args: { data: KnowhowFitChange & { bucketKey: string; ruleKey: string } }): PromiseLike<KnowhowFitRecord>;
    updateMany(args: {
      where: { id: string; version: number };
      data: KnowhowFitChange & { version: NextVersion };
    }): PromiseLike<{ count: number }>;
  };
  consultingPolicyJourney: {
    findMany(args: {
      where: { customerKey: Keys; bucketKey: string };
    }): PromiseLike<{ customerKey: string; ownerName: string; stage: string }[]>;
  };
  consultingPolicyReview: {
    findMany(args: { where: { bucketKey: string; customerKey: Keys } }): PromiseLike<
      { customerKey: string; ownerName: string; attempt: number; blockerNote: string; solvedNote: string }[]
    >;
  };
  policyDeadlineBucket: {
    findUnique(args: { where: { bucketKey: string } }): PromiseLike<{ category: string; agency: string } | null>;
  };
  policyDeadlineCompany: {
    findMany(args: {
      where: { customerKey: Keys };
    }): PromiseLike<{ customerKey: string; companyName: string; profile: unknown }[]>;
  };
  policyDeadlineMatch: {
    findMany(args: {
      where: { customerKey: Keys; bucketKey: string };
    }): PromiseLike<{ customerKey: string; checkItems: unknown }[]>;
  };
  consultingCard: {
    findFirst(args: { where: ReturnType<typeof seedCardsWhere>; select: { id: true } }): PromiseLike<{ id: string } | null>;
  };
  jsonCache: {
    findUnique(args: { where: { key: string } }): PromiseLike<{ value: unknown } | null>;
  };
}

/** 거래 안의 `tx` 에는 `$transaction` 이 없어(Prisma) 표들만 받는다. */
export interface KnowhowDb extends KnowhowTables {
  $transaction<T>(fn: (tx: KnowhowTables) => Promise<T>, options?: { isolationLevel?: "Serializable" }): PromiseLike<T>;
}

/* ───────── 저장 값 읽기 ───────── */

export function objectOf(value: unknown): Map<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return new Map<string, unknown>(Object.entries(value));
}

const stringOf = (value: unknown): string => (typeof value === "string" ? value : "");
const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

export function readFlags(value: unknown): TipFlag[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const flag = objectOf(item);
    const key = stringOf(flag?.get("key"));
    return key ? [{ key, name: stringOf(flag?.get("name")), at: stringOf(flag?.get("at")) }] : [];
  });
}

export function parseCaseText(value: unknown): CaseText | null {
  const saved = objectOf(value);
  const blocker = stringOf(saved?.get("blocker"));
  const solution = stringOf(saved?.get("solution"));
  return blocker || solution ? { blocker, solution } : null;
}

/** 작업기 초안. 칸은 글이거나 `{text, 인용…}` 이다. 글만 꺼내고 인용과 출처는 버린다. */
export function parseDraft(value: unknown): CaseText | null {
  const saved = objectOf(value);
  const textOf = (field: unknown) => (typeof field === "string" ? field : stringOf(objectOf(field)?.get("text")));
  return parseCaseText({ blocker: textOf(saved?.get("blocker")), solution: textOf(saved?.get("solution")) });
}

/** 이 문장이 보이기 시작한 판 번호. 그보다 옛 화면에서 누른 것은 다른 문장을 보고 누른 것이다. */
export function textSinceOf(value: unknown): number {
  const since = objectOf(value)?.get("textSince");
  return typeof since === "number" ? since : 0;
}

function undoHead(value: unknown): { by: string; at: string; version: number; prev: Map<string, unknown> } | null {
  const saved = objectOf(value);
  const by = stringOf(saved?.get("by"));
  const version = saved?.get("version");
  const prev = objectOf(saved?.get("prev"));
  if (!by || typeof version !== "number" || !prev) return null;
  return { by, at: stringOf(saved?.get("at")), version, prev };
}

export function readTipUndo(value: unknown): UndoState<TipPrev> | null {
  const head = undoHead(value);
  if (!head) return null;
  const { prev } = head;
  const text = prev.get("text");
  const status = prev.get("status");
  if (typeof text !== "string" || typeof status !== "string") return null;
  return {
    by: head.by,
    at: head.at,
    version: head.version,
    prev: {
      text,
      status,
      nextText: stringOrNull(prev.get("nextText")),
      flags: readFlags(prev.get("flags")),
      flaggedAt: stringOrNull(prev.get("flaggedAt")),
      proposedAt: stringOrNull(prev.get("proposedAt")),
      proposedFromCaseId: stringOrNull(prev.get("proposedFromCaseId")),
      sourceCaseIds: readStrings(prev.get("sourceCaseIds")),
      confirmedById: stringOrNull(prev.get("confirmedById")),
      confirmedByName: stringOf(prev.get("confirmedByName")),
      confirmedAt: stringOrNull(prev.get("confirmedAt")),
      retiredAt: stringOrNull(prev.get("retiredAt")),
    },
  };
}

export function readCaseUndo(value: unknown): UndoState<CasePrev> | null {
  const head = undoHead(value);
  if (!head) return null;
  const { prev } = head;
  const shareStatus = prev.get("shareStatus");
  if (typeof shareStatus !== "string") return null;
  return {
    by: head.by,
    at: head.at,
    version: head.version,
    prev: {
      shared: parseCaseText(prev.get("shared")),
      shareStatus,
      confirmedById: stringOrNull(prev.get("confirmedById")),
      confirmedByName: stringOf(prev.get("confirmedByName")),
      confirmedAt: stringOrNull(prev.get("confirmedAt")),
      editedAt: stringOrNull(prev.get("editedAt")),
      sourceChangedAt: stringOrNull(prev.get("sourceChangedAt")),
    },
  };
}

/** 저장된 evidence 에서 되돌리기 재료만 뺀 것. */
export function fitSeenOf(value: unknown): Partial<FitSeen> {
  return Object.fromEntries([...(objectOf(value) ?? [])].filter(([key]) => key !== "undo")) as Partial<FitSeen>;
}

export function readFitUndo(value: unknown): UndoState<FitPrev> | null {
  const head = undoHead(objectOf(value)?.get("undo"));
  if (!head) return null;
  const { prev } = head;
  const status = prev.get("status");
  if (typeof status !== "string") return null;
  return {
    by: head.by,
    at: head.at,
    version: head.version,
    prev: {
      status,
      evidence: fitSeenOf(prev.get("evidence")),
      decidedById: stringOrNull(prev.get("decidedById")),
      decidedByName: stringOf(prev.get("decidedByName")),
      decidedAt: stringOrNull(prev.get("decidedAt")),
    },
  };
}

const RESULTS: readonly CaseResult[] = ["approved", "rejected", "dropped", "excluded"];

/** 읽기 규칙이 받는 줄. 글은 사람이 확인한 것(shared)만 싣는다. */
export function toCaseRow(record: KnowhowCaseRecord): CaseRow {
  return {
    id: record.id,
    customerKey: record.customerKey,
    ownerName: record.ownerName,
    bucketKey: record.bucketKey,
    attempt: record.attempt,
    policyTitle: record.policyTitle,
    category: record.category,
    agency: record.agency,
    result: RESULTS.find((result) => result === record.result) ?? null,
    closedAt: record.closedAt,
    bands: readBands(record.bands),
    tier: record.tier,
    checkKeys: readStrings(record.checkKeys),
    blockerKinds: readStrings(record.blockerKinds),
    reviewedAt: record.reviewedAt,
    rejectKind: record.rejectKind,
    shared: record.shareStatus === "shared" ? parseCaseText(record.shared) : null,
    confirmedByName: record.confirmedByName,
    confirmedAt: record.confirmedAt,
    hiddenAt: record.hiddenAt,
  };
}

/* ───────── 건 기준 문맥 ───────── */

/** 저장 단계는 「거기까지 마쳤다」, 화면 단계는 「지금 할 차례」라 한 칸 뒤다. 줄이 없으면 found. */
const TO_DO = new Map<string, WorkStage>([
  ["found", "guided"],
  ["guided", "decided"],
  ["decided", "applied"],
  ["applied", "closed"],
  ["closed", "closed"],
]);

/** 범주를 만드는 칸만 꺼낸다. */
function profileOf(value: unknown): BusinessProfile | null {
  const saved = objectOf(value);
  if (!saved) return null;
  const profile: BusinessProfile = {};
  for (const key of ["industry", "region", "foundedDate", "bizno"] as const) {
    const field = saved.get(key);
    if (typeof field === "string") profile[key] = field;
  }
  for (const key of ["lastYearRevenueKrw", "employeeCount"] as const) {
    const field = saved.get(key);
    if (typeof field === "number") profile[key] = field;
  }
  const corporation = saved.get("isCorporation");
  if (typeof corporation === "boolean") profile.isCorporation = corporation;
  return profile;
}

function isCheckItem(value: unknown): value is CheckItem {
  const item = objectOf(value);
  const group = item?.get("group");
  return (
    typeof item?.get("what") === "string" && (group === "company" || group === "notice" || group === "ref")
  );
}

/** 지금 고객 열쇠의 줄이 먼저다. */
function preferCurrent<T extends { customerKey: string }>(rows: T[], customer: KnowhowCustomer): T | undefined {
  return rows.find((row) => row.customerKey === customer.customerKey) ?? rows[0];
}

export async function loadWorkContext(
  deps: Pick<KnowhowDeps, "db" | "now" | "ownsRow">,
  customer: KnowhowCustomer,
  bucketKey: string,
  rows: readonly CaseRow[],
): Promise<WorkContext> {
  const { db } = deps;
  const keys = [...new Set([customer.customerKey, ...customer.keys])];
  // 전화번호 별칭은 다른 업체 것일 수 있어 조건 · 판정에는 쓰지 않는다. 상호가 있는 줄은 상호(ownsRow)로 가린다.
  const ownKeys = keys.filter((key) => key === customer.customerKey || !key.startsWith("p:"));
  const isOwn: WorkContext["isOwn"] = (row) =>
    keys.includes(row.customerKey) && (!row.customerKey.startsWith("p:") || deps.ownsRow(row, customer));
  const [bucket, journeys, companies, matches] = await Promise.all([
    db.policyDeadlineBucket.findUnique({ where: { bucketKey } }),
    db.consultingPolicyJourney.findMany({ where: { customerKey: { in: keys }, bucketKey } }),
    db.policyDeadlineCompany.findMany({ where: { customerKey: { in: ownKeys } } }),
    db.policyDeadlineMatch.findMany({ where: { customerKey: { in: ownKeys }, bucketKey } }),
  ]);

  const journey = preferCurrent(journeys.filter(isOwn), customer);
  const owned = companies.filter(({ customerKey, companyName }) =>
    isOwn({ customerKey, ownerName: journeyOwnerName(customerKey, companyName) }),
  );
  const company = preferCurrent(owned, customer);
  // 판정 줄에는 상호가 없다. 전화번호 열쇠는 회사 줄로 주인을 확인한 것만 쓴다.
  const match = preferCurrent(
    matches.filter((row) => !row.customerKey.startsWith("p:") || owned.some((c) => c.customerKey === row.customerKey)),
    customer,
  );
  const items = Array.isArray(match?.checkItems) ? match.checkItems.filter(isCheckItem) : [];
  const same = rows.find((row) => row.bucketKey === bucketKey);

  return {
    isOwn,
    bucketKey,
    category: bucket?.category ?? same?.category ?? "",
    agency: bucket?.agency ?? same?.agency ?? "",
    stage: (journey && TO_DO.get(journey.stage)) ?? "found",
    bands: bandsOf(profileOf(company?.profile), deps.now()),
    checkKeys: checkKeysOf(items),
  };
}
