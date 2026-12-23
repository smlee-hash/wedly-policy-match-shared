// 정책별 고객사 통로 부르기 — 화면 부품은 이 함수만 쓴다. 부를 주소는 앱이 `endpoints` 로 넘긴다.
// `scope`(내 담당·전체)는 화면이 넘겼을 때만 주소에 싣는다 — 안 넘기면 서버(앱의 scopeOf)가 정한다. 업체 보기는 아예 싣지 않는다.
import type { SupportType } from "../../engine/support-type";
import type { PolicyBriefView } from "../../serve/policy-deadline/brief-types";
import type {
  GuideDocsInput,
  GuideDocsSaveResult,
  GuideDocsView,
  GuideOwnersView,
  GuidePlanInput,
  GuidePlanResult,
  GuideRoundListView,
  GuideSaveInput,
  GuideSaveResult,
  GuideTodayView,
} from "../../serve/policy-deadline/guide-types";
import type {
  AnnouncementListView,
  BucketCompaniesView,
  CompanyAnnouncementsView,
  ContactsView,
  DaysFilter,
  DismissInfo,
  DismissReason,
  ExportView,
  ProgressResult,
  ScopeFilter,
  SortOrder,
  SummaryView,
} from "../../serve/policy-deadline/types";
import type { DeadlineEndpoints } from "./endpoints";
import { ACTION_COPY, ERROR_COPY } from "./guide-copy";

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const result = (await response.json().catch(() => null)) as
    | { success: true; data: T }
    | { success: false; error?: { message?: string } }
    | null;
  if (!response.ok || !result || !result.success) {
    throw new Error((result && !result.success && result.error?.message) || fallback);
  }
  return result.data;
}

async function getView<T>(read: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${read}?${new URLSearchParams(params).toString()}`, { cache: "no-store", signal });
  return readJson<T>(response, ERROR_COPY.matchRead);
}

const flag = (value: boolean) => (value ? "1" : "0");

/** 담당 범위는 화면이 넘겼을 때만 싣는다. */
const withScope = (scope: ScopeFilter | undefined): Record<string, string> => (scope === undefined ? {} : { scope });

/** 정렬은 화면이 넘겼을 때만 싣는다 — 안 넘기면 서버 기본(맞을 확률 순). 단계(tiers)는 싣지 않는다(화면이 거른다). */
const withSort = (sort: SortOrder | undefined): Record<string, string> => (sort === undefined ? {} : { sort });

export function fetchAnnouncementList(
  endpoints: DeadlineEndpoints,
  q: { scope?: ScopeFilter; days: DaysFilter; hideEmpty: boolean; sort?: SortOrder },
  signal?: AbortSignal,
) {
  return getView<AnnouncementListView>(
    endpoints.read,
    { view: "list", ...withScope(q.scope), days: String(q.days), hideEmpty: flag(q.hideEmpty), ...withSort(q.sort) },
    signal,
  );
}

export function fetchBucketCompanies(
  endpoints: DeadlineEndpoints,
  q: { scope?: ScopeFilter; bucketKey: string },
  signal?: AbortSignal,
) {
  return getView<BucketCompaniesView>(endpoints.read, { view: "bucket", ...withScope(q.scope), bucket: q.bucketKey }, signal);
}

/** 공고 요약(핵심 내용·조건·필요한 자료·원문). 업체를 고르면 그 업체의 자료 목록을, 안 고르면 해당 업체마다 자료 수를 함께 받는다. */
export function fetchPolicyBrief(
  endpoints: DeadlineEndpoints,
  q: { bucketKey: string } & ({ customerKey: string } | { scope?: ScopeFilter }),
  signal?: AbortSignal,
) {
  const who = "customerKey" in q ? { customerKey: q.customerKey } : withScope(q.scope);
  return getView<PolicyBriefView>(endpoints.read, { view: "brief", bucket: q.bucketKey, ...who }, signal);
}

/** 「연락 예정 업체」 거르기 — 업체 목록과 펼친 공고가 같은 값을 쓴다. */
export type ContactsQuery = { days: DaysFilter; includeUnstructured: boolean; includeProgress: boolean; sort?: SortOrder };

function contactParams(q: ContactsQuery): Record<string, string> {
  return { days: String(q.days), includeUnstructured: flag(q.includeUnstructured), includeProgress: flag(q.includeProgress), ...withSort(q.sort) };
}

export function fetchContacts(endpoints: DeadlineEndpoints, q: ContactsQuery & { scope?: ScopeFilter }, signal?: AbortSignal) {
  return getView<ContactsView>(endpoints.read, { view: "contacts", ...withScope(q.scope), ...contactParams(q) }, signal);
}

/** 업체 하나의 공고 — 어떤 범위로도 보내지 않는다(그 사람이 볼 수 있는 전부는 앱의 scopeOf 가 정한다). */
export function fetchCompanyAnnouncements(
  endpoints: DeadlineEndpoints,
  q: ContactsQuery & { customerKey: string },
  signal?: AbortSignal,
) {
  return getView<CompanyAnnouncementsView>(endpoints.read, { view: "company", customerKey: q.customerKey, ...contactParams(q) }, signal);
}

export function fetchSummary(endpoints: DeadlineEndpoints, scope: ScopeFilter | undefined, signal?: AbortSignal) {
  return getView<SummaryView>(endpoints.read, { view: "summary", ...withScope(scope) }, signal);
}

/** 엑셀 줄 — `endpoints.export` 가 있을 때만 부른다(없으면 오류). */
export function fetchExport(
  endpoints: DeadlineEndpoints,
  q: { scope?: ScopeFilter; days: DaysFilter; fitOnly: boolean; category: string; sort?: SortOrder; support?: SupportType | "" },
) {
  if (!endpoints.export) return Promise.reject(new Error(ERROR_COPY.exportUnavailable));
  const params: Record<string, string> = { view: "export", ...withScope(q.scope), days: String(q.days), fitOnly: flag(q.fitOnly), ...withSort(q.sort) };
  if (q.category !== "") params.category = q.category;
  if (q.support) params.support = q.support;
  return getView<ExportView>(endpoints.export, params);
}

export async function postProgress(endpoints: DeadlineEndpoints, customerKey: string, bucketKey: string): Promise<ProgressResult> {
  const response = await fetch(endpoints.progress, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerKey, bucketKey }),
  });
  return readJson<ProgressResult>(response, ERROR_COPY.progressSave);
}

/** 「해당 없음」 남기기·되돌리기(reason 이 null) — `endpoints.dismiss` 가 있을 때만 부른다(없으면 오류). */
export async function postDismiss(
  endpoints: DeadlineEndpoints,
  customerKey: string,
  bucketKey: string,
  reason: DismissReason | null,
): Promise<{ dismissed: DismissInfo | null }> {
  if (!endpoints.dismiss) return Promise.reject(new Error(ERROR_COPY.dismissUnavailable));
  const response = await fetch(endpoints.dismiss, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerKey, bucketKey, reason }),
  });
  return readJson<{ dismissed: DismissInfo | null }>(response, ERROR_COPY.dismissSave);
}

/** 「오늘 안내」 통로의 실패 — 상태 번호를 남긴다(409 = 다른 사람이 먼저 저장). 글은 서버가 준 한국어다. */
export class GuideError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function guideCall<T>(endpoints: DeadlineEndpoints, query: string, init: RequestInit, fallback: string): Promise<T> {
  if (!endpoints.guide) throw new Error(ERROR_COPY.unavailable);
  const response = await fetch(`${endpoints.guide}${query}`, init);
  return readJson<T>(response, fallback).catch((error: unknown) => {
    throw new GuideError(error instanceof Error ? error.message : fallback, response.status);
  });
}

type GuideQuery = { scope?: ScopeFilter; owner?: string };

function guideRead<T>(endpoints: DeadlineEndpoints, view: string, { scope, owner }: GuideQuery, signal?: AbortSignal) {
  const params = new URLSearchParams({ view, ...withScope(scope), ...(owner ? { owner } : {}) });
  return guideCall<T>(endpoints, `?${params.toString()}`, { cache: "no-store", signal }, ERROR_COPY.read);
}

export const fetchGuideToday = (endpoints: DeadlineEndpoints, q: GuideQuery, signal?: AbortSignal) =>
  guideRead<GuideTodayView>(endpoints, "today", q, signal);

export const fetchGuideRound = (endpoints: DeadlineEndpoints, q: GuideQuery, signal?: AbortSignal) =>
  guideRead<GuideRoundListView>(endpoints, "round", q, signal);

export const fetchGuideDocs = (endpoints: DeadlineEndpoints, q: GuideQuery, signal?: AbortSignal) =>
  guideRead<GuideDocsView>(endpoints, "docs", q, signal);

/** 담당자별은 늘 전체 범위로 묻는다 — 볼 수 없는 사람은 서버가 403 으로 답한다. */
export const fetchGuideOwners = (endpoints: DeadlineEndpoints, signal?: AbortSignal) =>
  guideRead<GuideOwnersView>(endpoints, "owners", { scope: "all" }, signal);

export const postGuide = (endpoints: DeadlineEndpoints, body: GuideSaveInput) =>
  guideCall<GuideSaveResult>(
    endpoints,
    "",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    ERROR_COPY.saveLater,
  );

/** 서류 표시 저장 — 같은 통로이고, 본문에 `docKeys` 가 있어 서버가 가른다. */
export const postGuideDocs = (endpoints: DeadlineEndpoints, body: GuideDocsInput) =>
  guideCall<GuideDocsSaveResult>(
    endpoints,
    "",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    ERROR_COPY.docsSave,
  );

/** 맞춤 할 일 만들기 — 같은 통로이고, 본문의 `makePlan` 으로 서버가 가른다. */
export const postGuidePlan = (endpoints: DeadlineEndpoints, body: GuidePlanInput) =>
  guideCall<GuidePlanResult>(
    endpoints,
    "",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, makePlan: true }) },
    ACTION_COPY.makeFailed,
  );
