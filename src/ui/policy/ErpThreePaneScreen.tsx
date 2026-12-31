"use client";

// ERP 전용 한 화면 3칸 「지원정책 매칭」 조립기 (묶음 13-카 · PM02~PM24).
// 왼쪽: ErpConditionSidebar / 가운데: ErpPolicyListPane / 오른쪽(1280px+)·카드 아래(<1280px): ErpPolicyDetail.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deriveProfileFlags } from "../../engine/profile-derive";
import type { BusinessProfile } from "../../engine/match-engine";
import type { FundingMapPayload } from "../FundingMap";
import ErpConditionSidebar from "./ErpConditionSidebar";
import ErpPolicyDetail from "./ErpPolicyDetail";
import ErpPolicyListPane from "./ErpPolicyListPane";
import {
  clearProfileFieldValue,
  companyDraftKeyOf,
  erpListViewOf,
  FIELD_LABEL_BY_KEY,
  flattenFundingItems,
  formatKoreanMonthDay,
  INITIAL_ERP_LIST_STATE,
  setProfileFieldValue,
  type ErpListState,
  type ErpProfileFieldKey,
} from "./erp-three-pane-logic";
import {
  createFundingLoader,
  diagnoseIndex,
  ONE_LIST_FILTERS,
  postFundingMap,
  type Diagnosis,
  type PolicyMatchScreenProps,
} from "./PolicyMatchScreen";
import {
  clipQuery,
  FUNDING_QUERY_DELAY_MS,
  fundingSearchOf,
  searchCutOf,
  type SummaryTab,
} from "./result-conditions";
import SourceDirectoryPanel from "./SourceDirectoryPanel";
import {
  dropUnscopedProfile,
  readStoredProfile,
  scopedProfileStorage,
  sessionStorageOrNull,
  writeStoredProfile,
} from "./step-state";
import { SCREEN_PROFILE_SOURCE, type PolicyMatchToast } from "./endpoints";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";

function formatUpdatedAt(iso: string | undefined): string {
  if (!iso) return "";
  const day = formatKoreanMonthDay(iso);
  if (!day) return "";
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return `${day} ${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")} 기준`;
}

export default function ErpThreePaneScreen({ endpoints, slots, features }: PolicyMatchScreenProps) {
  const [isWide, setIsWide] = useState(true);
  const [profile, setProfile] = useState<BusinessProfile>({});
  const [companyScopeKey, setCompanyScopeKey] = useState("manual");
  const [customerUploadKey, setCustomerUploadKey] = useState("");
  const [profileNonce, setProfileNonce] = useState(0);
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnoseError, setDiagnoseError] = useState("");

  const [fundingData, setFundingData] = useState<FundingMapPayload | null>(null);
  const [fundingLoading, setFundingLoading] = useState(false);
  const [fundingError, setFundingError] = useState("");

  const [listState, setListState] = useState<ErpListState>(INITIAL_ERP_LIST_STATE);
  const [query, setQuery] = useState("");
  const [askedQuery, setAskedQuery] = useState("");
  const [inlineToast, setInlineToast] = useState<PolicyMatchToast | null>(null);

  const draftsRef = useRef<Record<string, BusinessProfile>>({});
  const diagnoseGen = useRef(0);
  const storageScope = features?.profileStorageScope;
  const profileStore = useCallback(() => scopedProfileStorage(sessionStorageOrNull(), storageScope), [storageScope]);

  const notify = useCallback(
    (toast: PolicyMatchToast) => {
      if (features?.onToast) {
        features.onToast(toast);
        return;
      }
      setInlineToast(toast);
    },
    [features],
  );

  // 1280px 기준 넓음/좁음 감지 — 상세를 한 자리(오른쪽 칸 또는 카드 아래)에만 마운트해 중복 조회를 막는다.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setIsWide(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const [loadFunding] = useState(() =>
    createFundingLoader(
      { setLoading: setFundingLoading, setData: setFundingData, setError: setFundingError },
      (req) => postFundingMap(req, endpoints.fundingMap),
    ),
  );

  useEffect(() => {
    if (query === askedQuery) return;
    const timer = setTimeout(() => setAskedQuery(query), FUNDING_QUERY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, askedQuery]);

  const askedSearch = useMemo(() => fundingSearchOf({ tab: "all", query: askedQuery }), [askedQuery]);

  const runDiagnose = useCallback(
    async (p: BusinessProfile) => {
      const gen = ++diagnoseGen.current;
      setDiagnosing(true);
      setDiagnoseError("");
      try {
        const res = await fetch(endpoints.diagnose, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: p, profileSource: SCREEN_PROFILE_SOURCE }),
        });
        const body = (await res.json().catch(() => null)) as { success?: boolean; data?: Diagnosis; error?: { message?: string } } | null;
        if (gen !== diagnoseGen.current) return;
        if (!res.ok || !body?.success || !body.data) {
          setDiagnoseError(body?.error?.message ?? "정책 목록을 불러오지 못했습니다");
          return;
        }
        setDiagnosis(body.data);
      } catch {
        if (gen === diagnoseGen.current) setDiagnoseError("정책 목록을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요");
      } finally {
        if (gen === diagnoseGen.current) setDiagnosing(false);
      }
    },
    [endpoints.diagnose],
  );

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    dropUnscopedProfile(sessionStorageOrNull());
    const stored = readStoredProfile(profileStore());
    const initial = stored ? deriveProfileFlags(stored) : {};
    const scopeKey = companyDraftKeyOf(initial);
    draftsRef.current[scopeKey] = initial;
    setProfile(initial);
    setCompanyScopeKey(scopeKey);
    setProfileNonce(1);
    void runDiagnose(initial);
  }, [profileStore, runDiagnose]);

  useEffect(() => {
    if (profileNonce === 0) return;
    void loadFunding({ profile, filters: ONE_LIST_FILTERS, sort: "rec", ...askedSearch });
  }, [loadFunding, profileNonce, profile, askedSearch]);

  const commitProfile = useCallback(
    (next: BusinessProfile, scopeKey: string, resetSelection = false) => {
      const derived = deriveProfileFlags(next);
      draftsRef.current[scopeKey] = derived;
      setProfile(derived);
      setCompanyScopeKey(scopeKey);
      writeStoredProfile(profileStore(), derived);
      setProfileNonce((n) => n + 1);
      if (resetSelection) {
        setListState((s) => ({ ...s, selectedId: undefined }));
        setFundingData(null);
        setFundingError("");
      }
      void runDiagnose(derived);
    },
    [profileStore, runDiagnose],
  );

  const handleLoadCustomer = useCallback(
    (loaded: BusinessProfile, searchKey: string) => {
      draftsRef.current[companyScopeKey] = profile;
      const nextKey = companyDraftKeyOf(loaded, searchKey);
      const savedDraft = draftsRef.current[nextKey];
      const merged = savedDraft ? { ...loaded, ...savedDraft } : loaded;
      setCustomerUploadKey(searchKey);
      commitProfile(merged, nextKey, true);
    },
    [companyScopeKey, profile, commitProfile],
  );

  const handleFillField = useCallback(
    (key: ErpProfileFieldKey, value: string | string[]) => {
      const next = setProfileFieldValue(profile, key, value);
      commitProfile(next, companyDraftKeyOf(next, companyScopeKey));
      notify({ tone: "success", message: `「${FIELD_LABEL_BY_KEY[key]}」 칸을 채웠습니다. 결과를 다시 맞췄습니다` });
    },
    [profile, companyScopeKey, commitProfile, notify],
  );

  const handleClearField = useCallback(
    (key: ErpProfileFieldKey) => {
      commitProfile(clearProfileFieldValue(profile, key), companyScopeKey);
    },
    [profile, companyScopeKey, commitProfile],
  );

  const handleApplyDocuments = useCallback(
    (next: BusinessProfile, filledCount: number) => {
      commitProfile(next, companyDraftKeyOf(next, companyScopeKey));
      notify({ tone: "success", message: `서류에서 ${filledCount}칸을 채웠습니다. 결과를 다시 맞췄습니다` });
    },
    [companyScopeKey, commitProfile, notify],
  );

  const retryAll = useCallback(() => {
    void runDiagnose(profile);
    void loadFunding({ profile, filters: ONE_LIST_FILTERS, sort: "rec", ...askedSearch });
  }, [runDiagnose, loadFunding, profile, askedSearch]);

  const diagnoseById = useMemo(() => diagnoseIndex(diagnosis), [diagnosis]);
  const flatItems = useMemo(() => (fundingData ? flattenFundingItems(fundingData) : null), [fundingData]);
  const view = useMemo(
    () => erpListViewOf(flatItems ?? [], listState, askedQuery, diagnoseById, { wide: isWide }),
    [flatItems, listState, askedQuery, diagnoseById, isWide],
  );
  const hasData = flatItems !== null;
  const listError = fundingError || (!hasData ? diagnoseError : "");
  const searchCut = fundingLoading ? null : searchCutOf(fundingData, { tab: "all" as SummaryTab, query: askedQuery });

  const renderDetailFor = (item: NonNullable<typeof view.selected>) => (
    <ErpPolicyDetail
      key={`${companyScopeKey}:${item.id}`}
      item={item}
      endpoints={endpoints}
      features={features}
      verdictFeedbackSlot={slots?.verdictFeedback}
      profile={profile}
      profileNonce={profileNonce}
      diagnoseItem={diagnoseById.get(item.refId) ?? null}
      onFillField={handleFillField}
      notify={notify}
    />
  );

  return (
    <div data-area="erp-three-pane" className="min-w-0 space-y-4">
      {inlineToast && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-wedly-sub ${
            inlineToast.tone === "error"
              ? "border-wedly-bd-red bg-wedly-bg-red text-wedly-red-ink"
              : "border-wedly-bd bg-wedly-bg-gray text-wedly-t1"
          }`}
        >
          <span className="min-w-0 break-keep">{inlineToast.message}</span>
          <div className="flex shrink-0 items-center gap-2">
            {inlineToast.undo && (
              <button
                type="button"
                onClick={() => {
                  inlineToast.undo?.onClick();
                  setInlineToast(null);
                }}
                className={`rounded-lg border border-wedly-bd bg-white px-2.5 py-1 text-wedly-hint font-semibold text-wedly-t1 hover:bg-wedly-bg-gray max-sm:min-h-10 ${FOCUS_RING}`}
              >
                {inlineToast.undo.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => setInlineToast(null)}
              className={`rounded-lg px-2 py-1 text-wedly-hint text-wedly-t2 hover:text-wedly-t1 max-sm:min-h-10 ${FOCUS_RING}`}
            >
              닫기
            </button>
          </div>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_420px]">
        <ErpConditionSidebar
          profile={profile}
          customerUploadKey={customerUploadKey}
          prefillEndpoint={endpoints.prefill}
          documentPrefillEndpoint={endpoints.documentPrefill}
          documentPrefillMode={features?.documentPrefillMode}
          onLoadCustomer={handleLoadCustomer}
          onFillField={handleFillField}
          onClearField={handleClearField}
          onApplyDocuments={handleApplyDocuments}
        />

        <ErpPolicyListPane
          hasData={hasData}
          busy={fundingLoading || diagnosing}
          listError={listError}
          updatedText={formatUpdatedAt(fundingData?.generatedAt)}
          searchCut={searchCut}
          query={query}
          onQueryChange={(q) => setQuery(clipQuery(q))}
          listState={listState}
          onListStateChange={setListState}
          view={view}
          diagnoseById={diagnoseById}
          showSources={features?.showSourceNames ?? false}
          isWide={isWide}
          onRetry={retryAll}
          renderInlineDetail={renderDetailFor}
        />

        {isWide && (
          <div
            data-area="erp-detail-pane"
            className="hidden min-w-0 xl:sticky xl:top-20 xl:block xl:max-h-[calc(100dvh-96px)] xl:overflow-y-auto"
          >
            {view.selected ? (
              renderDetailFor(view.selected)
            ) : (
              <div className="rounded-2xl border border-wedly-bd bg-white p-6 text-center text-wedly-sub text-wedly-muted shadow-sm">
                {hasData ? "목록에서 공고를 고르면 여기에 상세가 열립니다." : "정책 목록을 불러오는 중입니다…"}
              </div>
            )}
          </div>
        )}
      </div>

      {endpoints.sources && (
        <SourceDirectoryPanel
          endpoint={endpoints.sources}
          onExport={features?.exportSources}
          actions={slots?.sourcesActions}
          header={slots?.sourcesHeader}
          trailingPaddingClass={features?.sourcesTrailingPaddingClass ?? ""}
        />
      )}
    </div>
  );
}
