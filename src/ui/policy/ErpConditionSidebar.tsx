"use client";

// ERP 3칸 왼쪽 칸 「업체 조건」 — 기존 고객 검색(prefill) · 서류로 채우기(documentPrefill) · PM04 정본 15칸 자유 입력.
// 모름 칸은 자유 입력을 유지하고, 채운 칸에는 「지우기」를 둔다. 좁은 화면은 모름 칸만 먼저 보이고 「회사 정보 모두 보기」로 여닫는다.
import { useEffect, useRef, useState } from "react";
import { FileText, Search } from "lucide-react";
import { isCorporationByBizno, type BusinessProfile } from "../../engine/match-engine";
import { CERT_TYPE_NAMES, deriveProfileFlags } from "../../engine/profile-derive";
import type { DocumentFieldKey, DocumentPrefillResult } from "../../documents/types";
import CustomSelect from "../CustomSelect";
import DocumentUploadBox, { useDocumentUpload } from "./DocumentUploadBox";
import {
  applyDocumentFields,
  choiceOptionLabel,
  choiceTitle,
  fieldValueText,
  sameFieldValue,
  type DocumentChoice,
} from "./document-prefill";
import { formatCount, manwonToKorean, maskBizno } from "./profile-field-format";
import {
  countUnknownProfileFields,
  digits10Of,
  effectiveCertsOf,
  ERP_PROFILE_FIELDS,
  fieldDisplayValue,
  filledProfileMap,
  legacyFieldHintOf,
  type ErpProfileFieldKey,
  type ErpProfileFieldMeta,
} from "./erp-three-pane-logic";
import type { ErpFieldFillOutcome } from "./ErpPolicyDetailView";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
const INPUT =
  "h-9 w-full min-w-0 rounded-[10px] border border-wedly-bd bg-white px-2.5 text-wedly-sub text-wedly-t1 " +
  "placeholder:text-wedly-muted focus:border-wedly-accent focus:outline-none focus:ring-2 focus:ring-wedly-accent/40 max-sm:h-10";
const BTN =
  `inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-[10px] border border-wedly-bd bg-white px-3 ` +
  `text-wedly-hint font-semibold text-wedly-t1 transition-colors hover:bg-wedly-bg-gray ` +
  `disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;
const CHIP_BASE =
  `inline-flex h-7 items-center rounded-lg border px-2 text-wedly-hint transition-colors max-sm:min-h-10 ${FOCUS_RING}`;
const CHIP_ON = `${CHIP_BASE} border-wedly-accent bg-wedly-bg-blue font-semibold text-wedly-accent-ink`;
const CHIP_OFF = `${CHIP_BASE} border-wedly-bd bg-white text-wedly-t2 hover:bg-wedly-bg-gray`;

export interface ErpConditionSidebarProps {
  profile: BusinessProfile;
  companyScopeKey: string;
  /** 업체별 서류 첨부용 검색 열쇠(불러온 고객일 때만). */
  customerUploadKey: string;
  manualFields: ReadonlySet<DocumentFieldKey>;
  prefillEndpoint?: string;
  documentPrefillEndpoint?: string;
  documentPrefillMode?: "attach" | "lab";
  onLoadCustomer: (loaded: BusinessProfile, searchKey: string) => void;
  onFillField: (key: ErpProfileFieldKey, value: string | string[]) => ErpFieldFillOutcome | void;
  onClearField: (key: ErpProfileFieldKey) => void;
  onApplyDocuments: (nextProfile: BusinessProfile, filledCount: number, filledKeys: DocumentFieldKey[], docBizno?: string) => void;
  onApplyDocChoice: (field: DocumentFieldKey, value: unknown) => void;
}

export default function ErpConditionSidebar({
  profile,
  companyScopeKey,
  customerUploadKey,
  manualFields,
  prefillEndpoint,
  documentPrefillEndpoint,
  documentPrefillMode = "attach",
  onLoadCustomer,
  onFillField,
  onClearField,
  onApplyDocuments,
  onApplyDocChoice,
}: ErpConditionSidebarProps) {
  const [query, setQuery] = useState("");
  const [prefilling, setPrefilling] = useState(false);
  const [prefillNote, setPrefillNote] = useState("");
  const [prefillError, setPrefillError] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<ErpProfileFieldKey, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ErpProfileFieldKey, string>>>({});
  const [docChoices, setDocChoices] = useState<DocumentChoice[]>([]);
  const loadSeq = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const manualRef = useRef(manualFields);
  manualRef.current = manualFields;
  const scopeRef = useRef(companyScopeKey);
  scopeRef.current = companyScopeKey;
  const skipResetScopeRef = useRef<string | null>(null);

  useEffect(() => {
    setDrafts({});
    setFieldErrors({});
  }, [profile]);

  const doc = useDocumentUpload({
    endpoint: documentPrefillEndpoint,
    customerKey: customerUploadKey,
    onResult: (result: DocumentPrefillResult) => {
      const out = applyDocumentFields(profileRef.current, result, manualRef.current);
      const derivedNext = deriveProfileFlags(out.next);
      const prevDigits = digits10Of(profileRef.current.bizno);
      const nextDigits = digits10Of(derivedNext.bizno);
      const switchedByDoc = Boolean(prevDigits && nextDigits && nextDigits !== prevDigits);
      const mentioned = new Set(Object.keys(result.fields));
      setDocChoices((prev) => (switchedByDoc ? out.choices : [...prev.filter((c) => !mentioned.has(c.field)), ...out.choices]));
      if (out.filled.length > 0) {
        const nextExpectedScope = nextDigits ? `b:${nextDigits}` : scopeRef.current;
        if (nextExpectedScope !== scopeRef.current) skipResetScopeRef.current = nextExpectedScope;
        onApplyDocuments(derivedNext, out.filled.length, out.filled, result.fields.bizno);
      }
    },
  });

  // 업체 범위나 서류 첨부 열쇠가 바뀌면 진행 중이던 이전 업체 업로드·충돌 선택지를 깨끗이 비운다.
  const prevScopeRef = useRef({ companyScopeKey, customerUploadKey });
  useEffect(() => {
    if (skipResetScopeRef.current === companyScopeKey) {
      skipResetScopeRef.current = null;
      prevScopeRef.current = { companyScopeKey, customerUploadKey };
      return;
    }
    skipResetScopeRef.current = null;
    const prev = prevScopeRef.current;
    if (prev.companyScopeKey !== companyScopeKey || (prev.customerUploadKey && !customerUploadKey)) {
      doc.reset();
      setDocChoices([]);
    }
    prevScopeRef.current = { companyScopeKey, customerUploadKey };
  }, [companyScopeKey, customerUploadKey, doc]);

  const handleLoadCustomer = async () => {
    if (!prefillEndpoint) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setPrefillError(true);
      setPrefillNote("사업자번호 또는 상호를 입력하세요");
      return;
    }
    const seq = ++loadSeq.current;
    setPrefilling(true);
    setPrefillError(false);
    setPrefillNote("");
    try {
      const res = await fetch(`${prefillEndpoint}?query=${encodeURIComponent(trimmed)}`);
      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: BusinessProfile | null;
        error?: { message?: string };
      } | null;
      if (seq !== loadSeq.current) return;
      if (!res.ok || !body?.success) {
        setPrefillError(true);
        setPrefillNote(body?.error?.message ?? "고객 정보를 불러오지 못했습니다");
        return;
      }
      if (!body.data) {
        setPrefillError(false);
        setPrefillNote("찾지 못했습니다 — 아래 칸을 직접 채워 주세요");
        return;
      }
      doc.reset();
      setDocChoices([]);
      onLoadCustomer(body.data, trimmed);
      setPrefillError(false);
      setPrefillNote(`${body.data.companyName || trimmed} 정보를 불러왔습니다`);
    } catch {
      if (seq === loadSeq.current) {
        setPrefillError(true);
        setPrefillNote("고객 정보를 불러오지 못했습니다");
      }
    } finally {
      if (seq === loadSeq.current) setPrefilling(false);
    }
  };

  const filledMap = filledProfileMap(profile);
  const unknownCount = countUnknownProfileFields(profile);
  const currentCerts = effectiveCertsOf(profile);
  const corpLockedByBizno = isCorporationByBizno(profile.bizno) !== null;

  const textValueOf = (key: ErpProfileFieldKey) =>
    drafts[key] !== undefined ? drafts[key]! : fieldDisplayValue(profile, key);

  const commitText = (field: ErpProfileFieldMeta) => {
    const raw = drafts[field.key];
    if (raw === undefined) return;
    const trimmed = raw.trim();
    const prevText = fieldDisplayValue(profile, field.key).trim();
    if (trimmed === prevText) {
      setDrafts((d) => { const n = { ...d }; delete n[field.key]; return n; });
      setFieldErrors((e) => { const n = { ...e }; delete n[field.key]; return n; });
      return;
    }
    if (!trimmed) {
      setDrafts((d) => { const n = { ...d }; delete n[field.key]; return n; });
      setFieldErrors((e) => { const n = { ...e }; delete n[field.key]; return n; });
      onClearField(field.key);
      return;
    }
    const out = onFillField(field.key, trimmed);
    if (out && !out.ok) {
      setFieldErrors((e) => ({ ...e, [field.key]: out.error ?? "입력 값을 확인해 주세요" }));
      return;
    }
    setDrafts((d) => { const n = { ...d }; delete n[field.key]; return n; });
    setFieldErrors((e) => { const n = { ...e }; delete n[field.key]; return n; });
  };

  const toggleCert = (name: string) => {
    if (name === "없음") {
      if (currentCerts.includes("없음")) onClearField("cert");
      else onFillField("cert", ["없음"]);
      return;
    }
    const rest = currentCerts.filter((c) => c !== "없음");
    const next = rest.includes(name) ? rest.filter((c) => c !== name) : [...rest, name];
    if (next.length === 0) onClearField("cert");
    else onFillField("cert", next);
  };

  const pickDocChoice = (choice: DocumentChoice, index: number) => {
    const chosen = index < 0 ? choice.hand : choice.options[index]?.value;
    if (chosen === undefined) return;
    onApplyDocChoice(choice.field, chosen);
    setDocChoices((prev) => prev.filter((c) => c.field !== choice.field));
  };

  const renderControl = (field: ErpProfileFieldMeta) => {
    if (field.kind === "segmented" && field.options) {
      const val = fieldDisplayValue(profile, field.key);
      const locked = field.key === "corp" && corpLockedByBizno;
      return (
        <div>
          <CustomSelect
            aria-label={field.label}
            value={val}
            disabled={locked}
            onChange={(next) => {
              if (!next) onClearField(field.key);
              else onFillField(field.key, next);
            }}
            options={field.options.map(([value, label]) => ({ value, label }))}
            className="w-full"
            controlClassName="h-9 py-0 text-wedly-sub max-sm:h-10"
          />
          {locked && <p className="mt-0.5 text-wedly-hint text-wedly-t2">사업자번호에 따라 자동 판정됩니다</p>}
        </div>
      );
    }
    if (field.kind === "certs") {
      return (
        <div role="group" aria-label={field.label} className="flex flex-wrap gap-1">
          {CERT_TYPE_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={currentCerts.includes(name)}
              onClick={() => toggleCert(name)}
              className={currentCerts.includes(name) ? CHIP_ON : CHIP_OFF}
            >
              {name}
            </button>
          ))}
        </div>
      );
    }
    if (field.kind === "date") {
      return (
        <input
          type="date"
          aria-label={field.label}
          value={textValueOf(field.key)}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) onClearField("founded");
            else onFillField("founded", v);
          }}
          className={INPUT}
        />
      );
    }
    const val = textValueOf(field.key);
    const isBiz = field.kind === "bizno";
    const isNum = field.kind === "number";
    const isCredit = field.key === "nice" || field.key === "kcb";
    const revenueNum = field.key === "revenue" ? Number(val.replace(/[,\s]/g, "")) : NaN;
    return (
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <input
            aria-label={field.label}
            inputMode={isBiz || isNum ? "numeric" : undefined}
            maxLength={isBiz ? 12 : isCredit ? 4 : undefined}
            placeholder={field.placeholder ?? "모름"}
            value={val}
            onChange={(e) => {
              const next = isBiz
                ? maskBizno(e.target.value)
                : isCredit
                  ? e.target.value.replace(/\D/g, "").slice(0, 4)
                  : isNum
                    ? formatCount(e.target.value)
                    : e.target.value;
              setDrafts((d) => ({ ...d, [field.key]: next }));
              if (fieldErrors[field.key]) {
                setFieldErrors((er) => { const n = { ...er }; delete n[field.key]; return n; });
              }
            }}
            onBlur={() => commitText(field)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitText(field);
              }
            }}
            className={INPUT}
          />
          {field.unit && <span className="shrink-0 text-wedly-hint text-wedly-t2">{field.unit}</span>}
        </div>
        {field.key === "revenue" && val && Number.isFinite(revenueNum) && revenueNum > 0 && (
          <p className="mt-0.5 text-wedly-hint text-wedly-accent-ink">= {manwonToKorean(revenueNum)}</p>
        )}
      </div>
    );
  };

  return (
    <section
      data-area="erp-company-pane"
      aria-label="업체 조건"
      className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-wedly-bd bg-wedly-bg-gray p-2.5"
    >
      <h2 className="px-1.5 pt-1.5 text-wedly-section font-semibold text-wedly-t1">업체 조건</h2>

      <div className="min-w-0 space-y-3 rounded-xl bg-white p-3">
        {(prefillEndpoint || documentPrefillEndpoint) && (
          <div>
            {/* PM03 — 「서류로 채우기」는 찾기 단추 옆. 좁으면 단추 둘이 함께 다음 줄로 내려간다. */}
            <div data-area="erp-company-find" className="flex flex-wrap items-center gap-1.5">
              {prefillEndpoint && (
                <input
                  aria-label="기존 고객 검색 (사업자번호 또는 상호)"
                  placeholder="기존 고객 검색 (사업자번호·상호)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleLoadCustomer();
                    }
                  }}
                  className={`${INPUT} flex-1 basis-40`}
                />
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {prefillEndpoint && (
                  <button type="button" disabled={prefilling} onClick={() => void handleLoadCustomer()} className={BTN}>
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    {prefilling ? "찾는 중…" : "찾기"}
                  </button>
                )}
                {documentPrefillEndpoint && (
                  <button type="button" aria-expanded={showDocs} onClick={() => setShowDocs((v) => !v)} className={BTN}>
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    서류로 채우기
                  </button>
                )}
              </div>
            </div>
            {prefillEndpoint && prefillNote && (
              <p role={prefillError ? "alert" : "status"} className={`mt-1.5 break-keep text-wedly-hint ${prefillError ? "text-wedly-red-ink" : "text-wedly-t2"}`}>
                {prefillNote}
              </p>
            )}
          </div>
        )}

        {documentPrefillEndpoint && showDocs && (
          <div>
            <DocumentUploadBox
              compact
              files={doc.files}
              busy={doc.busy}
              error={doc.error}
              attached={doc.attached}
              attachNote={doc.attachNote}
              mode={documentPrefillMode}
              onPick={(picked) => void doc.upload(picked)}
              onRemove={doc.remove}
            />
          </div>
        )}

        {docChoices.length > 0 && (
          <div className="space-y-2" data-area="erp-doc-choices">
            {docChoices.map((choice) => {
              const cur = profile[choice.field];
              const handOn = choice.hand !== undefined && sameFieldValue(choice.field, choice.hand, cur);
              return (
                <div key={choice.field} data-conflict={choice.field} className="rounded-xl border border-wedly-bd bg-wedly-bg-yellow p-2.5">
                  <p className="break-keep text-wedly-hint font-semibold text-wedly-gold-ink">{choiceTitle(choice)}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {choice.hand !== undefined && (
                      <button type="button" aria-pressed={handOn} onClick={() => pickDocChoice(choice, -1)} className={handOn ? CHIP_ON : CHIP_OFF}>
                        {`${fieldValueText(choice.field, choice.hand)} · 직접 넣은 값`}
                      </button>
                    )}
                    {choice.options.map((opt, idx) => {
                      const on = !handOn && sameFieldValue(choice.field, opt.value, cur);
                      return (
                        <button key={idx} type="button" aria-pressed={on} onClick={() => pickDocChoice(choice, idx)} className={on ? CHIP_ON : CHIP_OFF}>
                          {choiceOptionLabel(choice.field, opt)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="break-keep text-wedly-hint text-wedly-t2">
          {unknownCount > 0 ? `모르는 칸이 ${unknownCount}개 있습니다. 채우면 결과가 바뀝니다.` : "모든 칸을 채웠습니다."}
        </p>

        <dl className="divide-y divide-wedly-bd/60">
          {ERP_PROFILE_FIELDS.map((field) => {
            const isFilled = filledMap[field.key];
            const canClear = isFilled && !(field.key === "corp" && corpLockedByBizno);
            const legacyHint = legacyFieldHintOf(profile, field.key);
            const err = fieldErrors[field.key];
            // PM04 — 이름 왼쪽·값 오른쪽 한 줄. 누르는 칸이 여럿(인증)이거나 글이 긴 칸(상호·주소)만 두 줄로 둔다.
            const stacked = field.kind === "certs" || field.key === "name" || field.key === "address";
            const clearButton = canClear && (
              <button
                type="button"
                onClick={() => onClearField(field.key)}
                className={`rounded text-wedly-hint font-semibold text-wedly-accent-ink hover:underline max-sm:min-h-10 ${FOCUS_RING}`}
              >
                지우기
              </button>
            );
            return (
              <div key={field.key} data-field={field.key} data-unk={!isFilled ? "true" : undefined} className={`py-2 ${stacked ? "" : "grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-2"} ${isFilled && !showAll ? "max-lg:hidden" : ""}`}>
                {stacked ? (
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <dt className="text-wedly-hint font-medium text-wedly-t2">{field.label}</dt>
                    {clearButton}
                  </div>
                ) : (
                  // 「지우기」는 이름 아래에 둔다 — 값 옆에 두면 좁은 칸에서 날짜·금액이 잘린다.
                  <dt className="flex min-h-9 flex-col items-start justify-center break-keep text-wedly-hint font-medium text-wedly-t2 max-sm:min-h-10">
                    {field.label}
                    {clearButton}
                  </dt>
                )}
                <dd className="min-w-0">
                  {renderControl(field)}
                  {legacyHint && <p className="mt-0.5 break-keep text-wedly-hint text-wedly-t2">{legacyHint}</p>}
                  {err && <p role="alert" className="mt-0.5 break-keep text-wedly-hint text-wedly-red-ink">{err}</p>}
                </dd>
              </div>
            );
          })}
        </dl>

        <button type="button" onClick={() => setShowAll((v) => !v)} className={`${BTN} lg:hidden`}>
          {showAll ? "접기" : "회사 정보 모두 보기"}
        </button>
      </div>
    </section>
  );
}
