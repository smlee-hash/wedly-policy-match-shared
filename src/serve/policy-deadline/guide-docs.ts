/**
 * 「오늘 안내할 고객사」의 서류 준비(NO.1061) — 신청하기로 한 업체의 서류를 공고 마감 7일 전까지 모은다.
 * 서류는 공고 요약과 같은 목록을 같은 방식으로 센다(`brief`·`company-docs`).
 */
import { announcementIdsOf, requiredDocsOf, rowsInOrder } from "./brief";
import type { BriefCompanyDocs } from "./brief-types";
import type { IsDayOff } from "./business-days";
import { companyDocsOf } from "./company-docs";
import type { DocsPace } from "./docs-due";
import type { GuideMatch } from "./guide-day";
import { byCustomerKey, companiesInScope, keysOf, loadGuideCompanies, ownersOf, phoneOf, stagesOf } from "./guide-load";
import type {
  GuideCompanyRow,
  GuideDocsInput,
  GuideDocsRow,
  GuideDocsSaveDeps,
  GuideDocsSaveResult,
  GuideDocsView,
  GuideSaveDeps,
  GuideSource,
} from "./guide-types";
import { kstDateKey } from "./kst";
import { journeyOwnerName } from "./owner-name";
import { DeadlineProgressError, NOT_ASSIGNED_MESSAGE, type ProgressActor } from "./progress";
import { isCustomerKey } from "./query";
import { bucketMetaOf } from "./read";
import type { DeadlineScope } from "./scope";
import type { BriefAnnouncementRow, DeadlineBucket, ReadSource, StoredDocMark } from "./types";

export const GUIDE_DOCS_BAD_BODY_MESSAGE = "서류 표시를 다시 골라 주세요.";
export const GUIDE_DOCS_CHANGED_MESSAGE = "서류 목록이 바뀌었습니다. 다시 불러온 뒤 표시해 주세요.";

/** 공고 글을 한 번에 읽는 수. */
const ANNOUNCEMENT_CHUNK = 40;
const MAX_DOC_KEYS = 60;
const PACE_ORDER: Record<DocsPace, number> = { late: 0, soon: 1, ok: 2, open: 3, ready: 4 };

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** 날짜 비교 — null 은 뒤. */
const compareDate = (a: string | null, b: string | null): number =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : compareText(a, b);

/** 서류 요약을 보여 줄 정책인가 — 해당 없음·신청 끝남·신청 안 하기로 함은 뺀다. */
export function tracksDocs({ stage, dismissed }: Pick<GuideMatch, "stage" | "dismissed">): boolean {
  if (dismissed) return false;
  if (stage === null || stage.stage === "found" || stage.stage === "guided") return true;
  return stage.stage === "decided" && stage.decision !== "exclude";
}

/** 서류를 매일 챙길 정책인가 — 신청하기로 했거나 업무 현황에 올린, 마감 전 정책. */
export function wantsDocs(match: Pick<GuideMatch, "stage" | "dismissed" | "inProgress" | "bucket">, today: string): boolean {
  const { stage, inProgress, bucket } = match;
  if (!tracksDocs(match) || (bucket.applyEnd !== null && kstDateKey(bucket.applyEnd) < today)) return false;
  return stage?.stage === "decided" ? stage.decision === "go" : inProgress;
}

export interface PolicyDocsTarget {
  company: { customerKey: string; companyName: string };
  bucket: DeadlineBucket;
}

/** targets 와 같은 순서로 돌려준다. 공고 글과 서류 목록은 정책마다 한 번만 읽고 업체끼리 함께 쓴다. */
export async function loadPolicyDocs(
  targets: readonly PolicyDocsTarget[],
  src: ReadSource,
  now: Date,
  isDayOff: IsDayOff,
): Promise<BriefCompanyDocs[]> {
  if (targets.length === 0) return [];
  const buckets = [...new Map(targets.map(({ bucket }) => [bucket.bucketKey, bucket])).values()];
  const ids = [...new Set(buckets.flatMap(announcementIdsOf))];
  const found: BriefAnnouncementRow[] = [];
  for (let at = 0; at < ids.length; at += ANNOUNCEMENT_CHUNK) {
    found.push(...((await src.announcements?.(ids.slice(at, at + ANNOUNCEMENT_CHUNK))) ?? []));
  }
  const required = new Map(buckets.map((b) => [b.bucketKey, requiredDocsOf(rowsInOrder(announcementIdsOf(b), found), b)]));
  return companyDocsOf(
    targets.map(({ company, bucket }) => ({
      company,
      bucketKey: bucket.bucketKey,
      applyEnd: bucket.applyEnd && kstDateKey(bucket.applyEnd),
      required: required.get(bucket.bucketKey)!,
    })),
    src,
    now,
    isDayOff,
  );
}

/** 신청하기로 한 단계 줄이나 업무 현황 줄이 있는 업체와 그 정책 — 서류 보기는 이만큼만 읽는다. */
async function docsCandidates(companies: GuideCompanyRow[], src: GuideSource) {
  const customerKeys = [...new Set(companies.flatMap(keysOf))];
  const [stageRows, progress] = await Promise.all([src.stages(customerKeys), src.read.progress({ customerKeys })]);
  const stageRowsOf = byCustomerKey(stageRows);
  const progressOf = byCustomerKey(progress);
  const bucketKeys = new Set<string>();
  const found = companies.filter((company) => {
    const rows = [
      ...[...stagesOf(company, stageRowsOf).values()].filter((row) => row.stage === "decided" && row.decision === "go"),
      ...keysOf(company).flatMap((key) => progressOf.get(key) ?? []),
    ];
    for (const row of rows) bucketKeys.add(row.bucketKey);
    return rows.length > 0;
  });
  return { companies: found, bucketKeys: [...bucketKeys] };
}

/** 서류 마감이 지난 것부터, 같은 상태에서는 마감이 이른 순. */
const rowOrder = (a: GuideDocsRow, b: GuideDocsRow): number =>
  PACE_ORDER[a.ready.pace] - PACE_ORDER[b.ready.pace] ||
  compareDate(a.ready.due, b.ready.due) ||
  compareText(a.companyName, b.companyName) ||
  compareText(a.customerKey, b.customerKey) ||
  compareText(a.bucketKey, b.bucketKey);

export async function readGuideDocs(
  scope: DeadlineScope,
  { owner }: { owner: string | null },
  now: Date,
  deps: Pick<GuideSaveDeps, "src" | "isDayOff">,
): Promise<GuideDocsView> {
  const { src, isDayOff } = deps;
  const dateKey = kstDateKey(now);
  const companies = await companiesInScope(scope, src);
  const owners = ownersOf(companies);
  const candidates = await docsCandidates(companies.filter((c) => owner === null || c.owner === owner), src);
  const loaded = await loadGuideCompanies(candidates.companies, src, candidates.bucketKeys);
  const targets = loaded.flatMap(({ company, buckets }, i) =>
    company.matches
      .filter((m) => wantsDocs(m, dateKey))
      .map((m) => ({ company: candidates.companies[i], bucket: buckets.get(m.bucket.bucketKey)! })),
  );
  const docs = await loadPolicyDocs(targets, src.read, now, isDayOff);
  const rows = targets.map(({ company, bucket }, i): GuideDocsRow => {
    const { bucketKey, title, agency, category, url, applyEnd } = bucketMetaOf(bucket, now);
    const { items, ready, files } = docs[i];
    return {
      customerKey: company.customerKey,
      companyName: company.companyName,
      owner: company.owner,
      phone: phoneOf(company),
      bucketKey,
      title,
      agency,
      category,
      url,
      applyEnd,
      ready,
      items: items.filter((doc) => doc.counted && !doc.done),
      files,
    };
  });
  return { dateKey, owners, rows: rows.sort(rowOrder) };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isDocKey = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

/** 통화 결과와 같은 통로로 들어온 본문이 서류 표시인지 — 서류 표시에만 docKeys 가 있다. */
export const isGuideDocsBody = (body: unknown): boolean => isRecord(body) && "docKeys" in body;

export function readGuideDocsBody(body: unknown): GuideDocsInput {
  const bad = () => new DeadlineProgressError(400, "BAD_REQUEST", GUIDE_DOCS_BAD_BODY_MESSAGE);
  if (!isRecord(body)) throw bad();
  const { customerKey, docKeys, mark } = body;
  if (typeof customerKey !== "string" || !isCustomerKey(customerKey)) throw bad();
  const bucketKey = typeof body.bucketKey === "string" ? body.bucketKey.trim() : "";
  if (!bucketKey || bucketKey.length > 300) throw bad();
  if (!Array.isArray(docKeys) || docKeys.length === 0 || docKeys.length > MAX_DOC_KEYS) throw bad();
  if (!docKeys.every(isDocKey) || new Set(docKeys).size !== docKeys.length) throw bad();
  if (mark !== "asked" && mark !== "ready" && mark !== "skip" && mark !== null) throw bad();
  return { customerKey, bucketKey, docKeys, mark };
}

export async function saveGuideDocs(
  input: GuideDocsInput,
  actor: ProgressActor,
  now: Date,
  deps: GuideDocsSaveDeps,
): Promise<GuideDocsSaveResult> {
  const { src, isDayOff } = deps;
  const company = await deps.readCompany(input.customerKey);
  // 담당이 아니면 업체가 있는지도 알리지 않는다.
  if (!(await deps.isAssigned(actor, company))) throw new DeadlineProgressError(403, "FORBIDDEN", NOT_ASSIGNED_MESSAGE);
  if (!company) throw new DeadlineProgressError(404, "NOT_FOUND", "업체를 찾지 못했습니다.");

  const { bucketKey, docKeys, mark } = input;
  const [{ company: guide, buckets }] = await loadGuideCompanies([company], src, [bucketKey]);
  const bucket = buckets.get(bucketKey);
  if (!bucket || !guide.matches.some((m) => m.bucket.bucketKey === bucketKey)) {
    throw new DeadlineProgressError(404, "NOT_FOUND", "이 업체에 맞는 공고가 아닙니다.");
  }
  const read = async () => (await loadPolicyDocs([{ company, bucket }], src.read, now, isDayOff))[0];
  const known = new Set((await read()).items.map((doc) => doc.docKey));
  if (!docKeys.every((key) => known.has(key))) throw new DeadlineProgressError(409, "CONFLICT", GUIDE_DOCS_CHANGED_MESSAGE);

  const { customerKey, companyName } = company;
  const ownerName = journeyOwnerName(customerKey, companyName);
  await deps.writeDocMarks(
    docKeys.map((docKey): StoredDocMark => ({ customerKey, ownerName, bucketKey, docKey, state: mark ?? "none", updatedBy: actor.name, updatedAt: now })),
  );
  return { bucketKey, docs: await read() };
}
