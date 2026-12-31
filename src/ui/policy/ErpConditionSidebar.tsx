"use client";

// ERP 3칸 왼쪽 칸 「업체 조건」 — 기존 고객 검색(prefill) · 서류로 채우기(documentPrefill) · PM04 정본 15칸 자유 입력.
// 모름 칸은 자유 입력을 유지하고, 채운 칸에는 「지우기」를 둔다. 좁은 화면은 모름 칸만 먼저 보이고 「회사 정보 모두 보기」로 여닫는다.
import { useEffect, useRef, useState } from "react";
import { FileText, Search } from "lucide-react";
import type { BusinessProfile } from "../../engine/match-engine";
import { CERT_TYPE_NAMES, deriveProfileFlags } from "../../engine/profile-derive";
import type { DocumentPrefillResult } from "../../documents/types";
import CustomSelect from "../CustomSelect";
import DocumentUploadBox, { useDocumentUpload } from "./DocumentUploadBox";
import { applyDocumentFields } from "./document-prefill";
import { formatCount, manwonToKorean, maskBizno } from "./profile-field-format";
import {
  countUnknownProfileFields,
  ERP_PROFILE_FIELDS,
  fieldDisplayValue,
  filledProfileMap,
  type ErpProfileFieldKey,
  type ErpProfileFieldMeta,
} from "./erp-three-pane-logic";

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
  /** 업체별 서류 첨부용 검색 열쇠(불러온 고객일 때만). */
  customerUploadKey: string;
  prefillEndpoint?: string;
  documentPrefillEndpoint?: string;
  documentPrefillMode?: "attach" | "lab";
  onLoadCustomer: (loaded: BusinessProfile, searchKey: string) => void;
  onFillField: (key: ErpProfileFieldKey, value: string | string[]) => void;
  onClearField: (key: ErpProfileFieldKey) => void;
  onApplyDocuments: (nextProfile: BusinessProfile, filledCount: number) => void;
}

export default function ErpConditionSidebar({
  profile,
  customerUploadKey,
  prefillEndpoint,
  documentPrefillEndpoint,
  documentPrefillMode = "attach",
  onLoadCustomer,
  onFillField,
  onClearField,
  onApplyDocuments,
}: ErpConditionSidebarProps) {
  const [query, setQuery] = useState("");
  const [prefilling, setPrefilling] = useState(false);
  const [prefillNote, setPrefillNote] = useState("");
  const [prefillError, setPrefillError] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<ErpProfileFieldKey, string>>>({});
  const loadSeq = useRef(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  // 업체 전환·외부 채움(상세에서 채움·서류 채움) 시 입력 중이던 글자 초안을 현재 프로필에 맞춘다.
  useEffect(() => {
    setDrafts({});
  }, [profile]);

  const doc = useDocumentUpload({
    endpoint: documentPrefillEndpoint,
    customerKey: customerUploadKey,
    onResult: (result: DocumentPrefillResult) => {
      const out = applyDocumentFields(profileRef.current, result, new Set());
      if (out.filled.length > 0) {
        onApplyDocuments(deriveProfileFlags(out.next), out.filled.length);
      }
    },
  });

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
  const currentCerts = Array.isArray(profile.certTypes) ? profile.certTypes : [];

  const textValueOf = (key: ErpProfileFieldKey) =>
    drafts[key] !== undefined ? drafts[key]! : fieldDisplayValue(profile, key);

  const commitText = (field: ErpProfileFieldMeta) => {
    const raw = drafts[field.key];
    if (raw === undefined) return;
    const trimmed = raw.trim();
    const prevText = fieldDisplayValue(profile, field.key).trim();
    setDrafts((d) => {
      const next = { ...d };
      delete next[field.key];
      return next;
    });
    if (trimmed === prevText) return;
    if (!trimmed) onClearField(field.key);
    else onFillField(field.key, trimmed);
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

  const renderControl = (field: ErpProfileFieldMeta) => {
    if (field.kind === "segmented" && field.options) {
      const val = fieldDisplayValue(profile, field.key);
      return (
        <CustomSelect
          aria-label={field.label}
          value={val}
          onChange={(next) => {
            if (!next) onClearField(field.key);
            else onFillField(field.key, next);
          }}
          options={field.options.map(([value, label]) => ({ value, label }))}
          className="w-full"
          controlClassName="h-9 py-0 text-wedly-sub max-sm:h-10"
        />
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
      const val = textValueOf(field.key);
      return (
        <input
          type="date"
          aria-label={field.label}
          value={val}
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
      className="min-w-0 rounded-2xl border border-wedly-bd bg-white p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">업체 조건</h2>
        {documentPrefillEndpoint && (
          <button
            type="button"
            aria-expanded={showDocs}
            onClick={() => setShowDocs((v) => !v)}
            className={BTN}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            서류로 채우기
          </button>
        )}
      </div>

      {prefillEndpoint && (
        <div className="mt-3">
          <div className="flex items-center gap-1.5">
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
              className={INPUT}
            />
            <button type="button" disabled={prefilling} onClick={() => void handleLoadCustomer()} className={BTN}>
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              {prefilling ? "찾는 중…" : "찾기"}
            </button>
          </div>
          {prefillNote && (
            <p
              role={prefillError ? "alert" : "status"}
              className={`mt-1.5 break-keep text-wedly-hint ${prefillError ? "text-wedly-red-ink" : "text-wedly-t2"}`}
            >
              {prefillNote}
            </p>
          )}
        </div>
      )}

      {documentPrefillEndpoint && showDocs && (
        <div className="mt-3">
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

      <p className="mt-3 break-keep text-wedly-hint text-wedly-t2">
        {unknownCount > 0 ? `모르는 칸이 ${unknownCount}개 있습니다. 채우면 결과가 바뀝니다.` : "모든 칸을 채웠습니다."}
      </p>

      <dl className="mt-3 divide-y divide-wedly-bd/60">
        {ERP_PROFILE_FIELDS.map((field) => {
          const isFilled = filledMap[field.key];
          return (
            <div
              key={field.key}
              data-field={field.key}
              data-unk={!isFilled ? "true" : undefined}
              className={`py-2 ${isFilled && !showAll ? "max-lg:hidden" : ""}`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <dt className="text-wedly-hint font-medium text-wedly-t2">{field.label}</dt>
                {isFilled && (
                  <button
                    type="button"
                    onClick={() => onClearField(field.key)}
                    className={`rounded text-wedly-hint font-semibold text-wedly-accent-ink hover:underline max-sm:min-h-10 ${FOCUS_RING}`}
                  >
                    지우기
                  </button>
                )}
              </div>
              <dd className="min-w-0">{renderControl(field)}</dd>
            </div>
          );
        })}
      </dl>

      <button
        type="button"
        onClick={() => setShowAll((v) => !v)}
        className={`${BTN} mt-3 lg:hidden`}
      >
        {showAll ? "접기" : "회사 정보 모두 보기"}
      </button>
    </section>
  );
}
