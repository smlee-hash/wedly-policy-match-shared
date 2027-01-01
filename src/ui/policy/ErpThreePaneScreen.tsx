"use client";

// ERP 전용 한 화면 3칸 「지원정책 매칭」 조립기 (묶음 13-카 · PM02~PM24).
// 왼쪽: ErpConditionSidebar / 가운데: ErpPolicyListPane / 오른쪽(1280px+)·카드 아래(<1280px): ErpPolicyDetail.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isCorporationByBizno, type BusinessProfile } from "../../engine/match-engine";
import { deriveProfileFlags } from "../../engine/profile-derive";
import type { DocumentFieldKey } from "../../documents/types";
import type { FundingMapPayload } from "../FundingMap";
import ErpConditionSidebar from "./ErpConditionSidebar";
import ErpPolicyDetail, { type ErpFieldFillOutcome } from "./ErpPolicyDetail";
import ErpPolicyListPane from "./ErpPolicyListPane";
import {
  applyCompanyDraft,
  cleanCertOrgTypes,
  clearProfileFieldValue,
  companyDraftKeyOf,
  digits10Of,
  erpListViewOf,
  FIELD_LABEL_BY_KEY,
  flattenFundingItems,
  formatKoreanMonthDay,
  hasCustomerHiddenFields,
  INITIAL_ERP_LIST_STATE,
  recordDraftClear,
  recordDraftDocFilled,
  recordDraftFill,
  stripCustomerHiddenFields,
  validateAndSetProfileField,
  type ErpCompanyDraft,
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
import { serverCountsForQuery } from "./result-one-list";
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
  const [manualFields, setManualFields] = useState<ReadonlySet<DocumentFieldKey>>(() => new Set());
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

  const draftsRef = useRef<Record<string, ErpCompanyDraft>>({});
  const loadedBiznoRef = useRef("");
  const loadedCompanyNameRef = useRef("");
  const profileRef = useRef(profile);
  profileRef.current = profile;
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
          setDiagnosis(null);
          setDiagnoseError(body?.error?.message ?? "정책 목록을 불러오지 못했습니다");
          return;
        }
        setDiagnosis(body.data);
      } catch {
        if (gen === diagnoseGen.current) {
          setDiagnosis(null);
          setDiagnoseError("정책 목록을 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요");
        }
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
    loadedBiznoRef.current = digits10Of(initial.bizno);
    loadedCompanyNameRef.current = (initial.companyName ?? "").trim();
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
      setProfile(derived);
      setCompanyScopeKey(scopeKey);
      writeStoredProfile(profileStore(), derived);
      setProfileNonce((n) => n + 1);
      if (resetSelection) {
        setListState((s) => ({ ...s, selectedId: undefined }));
        setFundingData(null);
        setFundingError("");
        setDiagnosis(null);
        setDiagnoseError("");
      }
      void runDiagnose(derived);
    },
    [profileStore, runDiagnose],
  );

  const detachLoadedCompany = useCallback(() => {
    loadedBiznoRef.current = "";
    loadedCompanyNameRef.current = "";
    setCustomerUploadKey("");
  }, []);

  const handleLoadCustomer = useCallback(
    (loaded: BusinessProfile, searchKey: string) => {
      loadedBiznoRef.current = digits10Of(loaded.bizno);
      loadedCompanyNameRef.current = (loaded.companyName ?? "").trim();
      const nextKey = companyDraftKeyOf(loaded, searchKey);
      const draft = draftsRef.current[nextKey];
      const merged = applyCompanyDraft(loaded, draft);
      setCustomerUploadKey(searchKey);
      setManualFields(new Set(draft?.manualFields ?? []));
      commitProfile(merged, nextKey, true);
    },
    [commitProfile],
  );

  const handleFillField = useCallback(
    (key: ErpProfileFieldKey, value: string | string[]): ErpFieldFillOutcome => {
      const res = validateAndSetProfileField(profile, key, value);
      if (!res.ok) {
        notify({ tone: "error", message: res.error });
        return { ok: false, error: res.error };
      }
      let next = res.next;
      let nextScope = companyScopeKey;
      let switchedCompany = false;
      const hadLoaded = Boolean(
        loadedBiznoRef.current || customerUploadKey || loadedCompanyNameRef.current || hasCustomerHiddenFields(profile),
      );
      const changingLoadedName =
        Boolean(loadedCompanyNameRef.current && (next.companyName ?? "").trim() !== loadedCompanyNameRef.current) ||
        Boolean((customerUploadKey || hasCustomerHiddenFields(profile)) && (next.companyName ?? "").trim() !== loadedCompanyNameRef.current);

      if (key === "name" && hadLoaded && changingLoadedName) {
        // 불러온 고객의 상호를 다른 업체로 바꾼 순간 이전 사업자번호·첨부 열쇠·숨은 필드를 즉시 끊는다.
        delete next.bizno;
        next = stripCustomerHiddenFields(next);
        detachLoadedCompany();
        nextScope = "manual";
        switchedCompany = true;
        setManualFields(new Set());
      } else if (key === "bizno") {
        const nextDigits = digits10Of(next.bizno);
        const prevDigits = digits10Of(profile.bizno);
        const changedCompany =
          (loadedBiznoRef.current && nextDigits !== loadedBiznoRef.current) ||
          (!loadedBiznoRef.current && nextDigits !== prevDigits) ||
          (hadLoaded && !nextDigits);
        if (changedCompany) {
          next = stripCustomerHiddenFields(next);
          detachLoadedCompany();
          nextScope = companyDraftKeyOf(next, "manual");
          switchedCompany = true;
          setManualFields(new Set(draftsRef.current[nextScope]?.manualFields ?? []));
        }
      }

      if (!switchedCompany && nextScope === companyScopeKey) {
        const updated = recordDraftFill(draftsRef.current[companyScopeKey], key, next);
        draftsRef.current[companyScopeKey] = updated;
        setManualFields(new Set(updated.manualFields));
      }
      commitProfile(next, nextScope, switchedCompany || nextScope !== companyScopeKey);
      notify({ tone: "success", message: `「${FIELD_LABEL_BY_KEY[key]}」 칸을 채웠습니다. 결과를 다시 맞췄습니다` });
      return { ok: true };
    },
    [profile, companyScopeKey, customerUploadKey, detachLoadedCompany, commitProfile, notify],
  );

  const handleClearField = useCallback(
    (key: ErpProfileFieldKey) => {
      if (key === "corp" && isCorporationByBizno(profile.bizno) !== null) {
        notify({ tone: "error", message: "사업자번호로 법인·개인이 자동 판정됩니다. 바꾸려면 사업자번호를 먼저 지워 주세요" });
        return;
      }
      let next = clearProfileFieldValue(profile, key);
      let nextScope = companyScopeKey;
      let switchedCompany = false;
      const hadLoaded = Boolean(
        loadedBiznoRef.current || customerUploadKey || loadedCompanyNameRef.current || hasCustomerHiddenFields(profile),
      );

      if (key === "bizno") {
        next = stripCustomerHiddenFields(next);
        detachLoadedCompany();
        nextScope = "manual";
        switchedCompany = true;
        setManualFields(new Set());
      } else if (key === "name" && hadLoaded) {
        delete next.bizno;
        next = stripCustomerHiddenFields(next);
        detachLoadedCompany();
        nextScope = "manual";
        switchedCompany = true;
        setManualFields(new Set());
      } else {
        const updated = recordDraftClear(draftsRef.current[companyScopeKey], key);
        draftsRef.current[companyScopeKey] = updated;
        setManualFields(new Set(updated.manualFields));
      }
      commitProfile(next, nextScope, switchedCompany || nextScope !== companyScopeKey);
    },
    [profile, companyScopeKey, customerUploadKey, detachLoadedCompany, commitProfile, notify],
  );

  const handleApplyDocuments = useCallback(
    (nextRaw: BusinessProfile, filledCount: number, filledKeys: DocumentFieldKey[], docBizno?: string) => {
      let next: BusinessProfile = { ...nextRaw };
      if (filledKeys.includes("bizno") && !filledKeys.includes("isCorporation")) {
        const corp = isCorporationByBizno(next.bizno);
        if (corp !== null) next.isCorporation = corp;
        else delete next.isCorporation;
      }
      let nextScope = companyScopeKey;
      const nextDigits = digits10Of(next.bizno);
      const prevDigits = digits10Of(profileRef.current.bizno);
      const docDigits = digits10Of(docBizno);
      const switchedByLoaded = Boolean(loadedBiznoRef.current && nextDigits && nextDigits !== loadedBiznoRef.current);
      const switchedByCurrent = Boolean(prevDigits && nextDigits && nextDigits !== prevDigits);
      const switchedCompany = switchedByLoaded || switchedByCurrent;
      const candidateScope = nextDigits ? companyDraftKeyOf(next, "manual") : companyScopeKey;
      const docMismatch = Boolean(
        docDigits &&
          ((loadedBiznoRef.current && docDigits !== loadedBiznoRef.current) || (prevDigits && docDigits !== prevDigits)),
      );

      if (switchedCompany) {
        next = stripCustomerHiddenFields(next);
        detachLoadedCompany();
        nextScope = candidateScope;
        setManualFields(new Set(draftsRef.current[nextScope]?.manualFields ?? []));
      } else if (candidateScope !== companyScopeKey) {
        nextScope = candidateScope;
        setManualFields(new Set(draftsRef.current[nextScope]?.manualFields ?? []));
      } else if (!docMismatch) {
        const updated = recordDraftDocFilled(draftsRef.current[companyScopeKey], filledKeys, next);
        draftsRef.current[companyScopeKey] = updated;
      }
      commitProfile(next, nextScope, switchedCompany || nextScope !== companyScopeKey);
      notify({ tone: "success", message: `서류에서 ${filledCount}칸을 채웠습니다. 결과를 다시 맞췄습니다` });
    },
    [companyScopeKey, detachLoadedCompany, commitProfile, notify],
  );

  const handleApplyDocChoice = useCallback(
    (field: DocumentFieldKey, value: unknown) => {
      let next: BusinessProfile = { ...profile, [field]: Array.isArray(value) ? [...value] : value };
      if (profile.orgTypes) next.orgTypes = [...profile.orgTypes];
      if (field === "certTypes") {
        delete next.hasCert;
        cleanCertOrgTypes(next);
      }

      let nextScope = companyScopeKey;
      let switchedCompany = false;
      if (field === "bizno") {
        const corp = isCorporationByBizno(next.bizno);
        if (corp !== null) next.isCorporation = corp;
        else delete next.isCorporation;
        const nextDigits = digits10Of(next.bizno);
        const prevDigits = digits10Of(profile.bizno);
        const hadLoaded = Boolean(
          loadedBiznoRef.current || customerUploadKey || loadedCompanyNameRef.current || hasCustomerHiddenFields(profile),
        );
        const candidateScope = companyDraftKeyOf(next, "manual");
        switchedCompany = Boolean(
          (loadedBiznoRef.current && nextDigits !== loadedBiznoRef.current) ||
            (prevDigits && nextDigits !== prevDigits) ||
            (hadLoaded && !nextDigits),
        );
        if (switchedCompany || candidateScope !== companyScopeKey) {
          next = stripCustomerHiddenFields(next);
          detachLoadedCompany();
          nextScope = candidateScope;
          switchedCompany = true;
          setManualFields(new Set([...(draftsRef.current[nextScope]?.manualFields ?? []), "bizno"]));
        }
      }

      const derived = deriveProfileFlags(next);
      if (!switchedCompany && nextScope === companyScopeKey) {
        const base = draftsRef.current[companyScopeKey] ?? { patch: {}, cleared: [], manualFields: [] };
        const patch: Partial<BusinessProfile> = { ...base.patch, [field]: Array.isArray(value) ? [...value] : value };
        if (field === "bizno") {
          if (derived.isCorporation !== undefined) patch.isCorporation = derived.isCorporation;
          else delete patch.isCorporation;
        }
        const updated: ErpCompanyDraft = {
          patch,
          cleared: [...base.cleared],
          manualFields: Array.from(new Set([...base.manualFields, field])),
        };
        draftsRef.current[companyScopeKey] = updated;
        setManualFields(new Set(updated.manualFields));
      }
      commitProfile(derived, nextScope, switchedCompany || nextScope !== companyScopeKey);
    },
    [profile, companyScopeKey, customerUploadKey, detachLoadedCompany, commitProfile],
  );

  const retryAll = useCallback(() => {
    void runDiagnose(profile);
    void loadFunding({ profile, filters: ONE_LIST_FILTERS, sort: "rec", ...askedSearch });
  }, [runDiagnose, loadFunding, profile, askedSearch]);

  const diagnoseById = useMemo(() => diagnoseIndex(diagnosis), [diagnosis]);
  const flatItems = useMemo(() => (fundingData ? flattenFundingItems(fundingData) : null), [fundingData]);
  const serverCounts = useMemo(() => serverCountsForQuery(fundingData, askedQuery), [fundingData, askedQuery]);
  const view = useMemo(
    () => erpListViewOf(flatItems ?? [], listState, askedQuery, diagnoseById, { wide: isWide, server: serverCounts }),
    [flatItems, listState, askedQuery, diagnoseById, isWide, serverCounts],
  );
  const hasData = flatItems !== null;
  // 목록을 아직 받는 중이면 맞춰보기 실패를 목록 실패로 적지 않는다.
  const listError = fundingError || (!hasData && !fundingLoading ? diagnoseError : "");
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
          companyScopeKey={companyScopeKey}
          customerUploadKey={customerUploadKey}
          manualFields={manualFields}
          prefillEndpoint={endpoints.prefill}
          documentPrefillEndpoint={endpoints.documentPrefill}
          documentPrefillMode={features?.documentPrefillMode}
          onLoadCustomer={handleLoadCustomer}
          onFillField={handleFillField}
          onClearField={handleClearField}
          onApplyDocuments={handleApplyDocuments}
          onApplyDocChoice={handleApplyDocChoice}
        />

        <ErpPolicyListPane
          hasData={hasData}
          busy={fundingLoading || diagnosing}
          listError={listError}
          diagnoseError={diagnoseError}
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
                {hasData
                  ? "목록에서 공고를 고르면 여기에 상세가 열립니다."
                  : listError
                    ? "정책 목록을 불러오지 못해 상세를 열 수 없습니다. 목록 칸의 「다시 시도」를 눌러 주세요."
                    : "정책 목록을 불러오는 중입니다…"}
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
