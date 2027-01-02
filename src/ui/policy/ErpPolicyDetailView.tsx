"use client";

// ERP 3칸 오른쪽/펼침 상세의 그리기 전용 부품 — 머리 · 2탭(「판정」「공고」) · 「판정」 탭 본문(PM12~PM19).
import { useState, type ReactNode } from "react";
import { UNREADABLE_STRUCTURE_NOTE, type BusinessProfile } from "../../engine/match-engine";
import { CERT_TYPE_NAMES, deriveProfileFlags } from "../../engine/profile-derive";
import { plainCheckText } from "../../engine/plain-check";
import { matchStructureOf, readByAi, visibleConditionChecks } from "../../engine/visible-checks";
import { ANNOUNCEMENT_SOURCE_LABELS } from "../../funding/source-labels";
import { blockedConditionsOf, sourceKindOf, type BreakthroughItem } from "../../ai/breakthrough";
import type { VerdictResult } from "../../ai/verdict";
import type { EditionInfo } from "../../serve/edition";
import type { PolicyAttachment } from "../../engine/types";
import CustomSelect from "../CustomSelect";
import { EditionOutdatedLine } from "./EditionNotice";
import { readingMessageFor, unreadFilesNote } from "./detail-poll";
import { conditionSummaryOf, countRows, mergeConditionRows, shortAmountOf } from "./detail-structured";
import type { DetailEndpoints } from "./DetailPanel";
import type { DiagnoseItem, GradeKey } from "./PolicyMatchScreen";
import type { VerdictTab } from "./result-one-list";
import {
  conditionToProfileField, CORP_CHOICES, deadlineLabelOf, FIELD_LABEL_BY_KEY, FIELD_META_BY_KEY, filledProfileMap,
  SCALE_CHOICES, scheduleSentenceOf, TAX_CHOICES, type ErpProfileFieldKey,
} from "./erp-three-pane-logic";
import { companyValueLine } from "./erp-company-value";
import { conditionLineOf } from "./erp-condition-line";
import ErpPolicyNoticeTab from "./ErpPolicyNoticeTab";

export type ErpDetailTab = "판정" | "공고";
export type ErpFieldFillOutcome = { ok: boolean; error?: string };

export interface ErpDetailData {
  id: string; source: string; title: string; agency: string; category: string; region: string;
  summary: string; targetText: string; applyStart: string | null; applyEnd: string | null;
  applyPeriodText: string; url: string; status: string; attachments: PolicyAttachment[];
  structure: unknown; ruleStructure?: unknown; structureStatus: string; structuredAt: string | null;
  applyMethod: string; contact: string; receiptSiteUrl: string;
  benefitText?: string; criteriaText?: string; documentsText?: string; edition?: EditionInfo;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
const BTN_PRIMARY =
  `inline-flex h-10 items-center justify-center rounded-[10px] bg-wedly-accent px-4 text-wedly-sub font-semibold text-white ` +
  `transition-colors hover:bg-wedly-accent/90 disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;
const BTN_SEC =
  `inline-flex h-9 items-center justify-center rounded-[10px] border border-wedly-bd bg-white px-3 text-wedly-hint font-semibold text-wedly-t1 ` +
  `transition-colors hover:bg-wedly-bg-gray disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;
const PILL = "inline-flex items-center rounded-full px-2.5 py-0.5 text-wedly-hint font-semibold";
const VERDICT_FACE: Record<VerdictTab, { label: string; cls: string }> = {
  fit: { label: "지원 가능", cls: "bg-wedly-bg-green text-wedly-green-ink" },
  unverified: { label: "확인 필요", cls: "bg-wedly-bg-yellow text-wedly-gold-ink" },
  excluded: { label: "어려움", cls: "bg-wedly-bg-red text-wedly-red-ink" },
};
const AI_GRADE_LABEL: Record<GradeKey, string> = { possible: "받을 수 있음", uncertain: "애매함", impossible: "안 됨" };
const ROW_BADGE = {
  pass: { label: "맞음", cls: "bg-wedly-bg-green text-wedly-green-ink" },
  fail: { label: "안 맞음", cls: "bg-wedly-bg-red text-wedly-red-ink" },
  unknown: { label: "확인 필요", cls: "bg-wedly-bg-yellow text-wedly-gold-ink" },
} as const;
const READING_STATUS = new Set(["pending", "working"]);

function MissingConditionRow({ fieldKey, conditionText, currentCerts, onFill }: {
  fieldKey: ErpProfileFieldKey;
  conditionText: string;
  currentCerts?: readonly string[];
  onFill: (key: ErpProfileFieldKey, value: string | string[]) => ErpFieldFillOutcome | void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const meta = FIELD_META_BY_KEY[fieldKey];
  const label = FIELD_LABEL_BY_KEY[fieldKey];
  const choices = fieldKey === "corp"
    ? CORP_CHOICES.filter(([v]) => v !== "")
    : fieldKey === "scale"
      ? SCALE_CHOICES.filter(([v]) => v !== "")
      : fieldKey === "tax"
        ? TAX_CHOICES.filter(([v]) => v !== "")
        : fieldKey === "cert"
          ? CERT_TYPE_NAMES.map((c) => [c, c] as const)
          : null;
  const applyValue = (val: string | string[]) => {
    const out = onFill(fieldKey, val);
    if (out && !out.ok) {
      setError(out.error ?? "입력 값을 확인해 주세요");
      return false;
    }
    setError("");
    return true;
  };
  const applyDraft = () => {
    if (!draft.trim()) return;
    if (applyValue(draft.trim())) setDraft("");
  };
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-keep text-wedly-sub font-medium text-wedly-t1">{conditionText}</p>
          <p className="text-wedly-hint text-wedly-t2">「{label}」 칸이 비어 있습니다</p>
        </div>
        {choices ? (
          <CustomSelect
            aria-label={`${label} 고르기`}
            placeholder="고르기"
            value=""
            onChange={(v) => {
              if (!v) return;
              if (fieldKey === "cert") {
                const merged = v === "없음"
                  ? ["없음"]
                  : Array.from(new Set([...(currentCerts ?? []).filter((c) => c !== "없음"), v]));
                applyValue(merged);
              } else {
                applyValue(v);
              }
            }}
            options={choices.map(([value, text]) => ({ value, label: text }))}
            className="w-32 shrink-0"
            controlClassName="h-9 py-0 text-wedly-hint max-sm:h-10"
          />
        ) : (
          <div className="flex items-center gap-1.5">
            <input
              type={fieldKey === "founded" ? "date" : "text"}
              inputMode={meta.kind === "number" || meta.kind === "bizno" ? "numeric" : undefined}
              aria-label={`${label} 입력`}
              placeholder={meta.placeholder && meta.placeholder !== "모름" ? meta.placeholder : "직접 입력"}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError("");
              }}
              onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { e.preventDefault(); applyDraft(); } }}
              className="h-9 w-28 rounded-[10px] border border-wedly-bd bg-white px-2 text-wedly-hint text-wedly-t1 max-sm:h-10"
            />
            {meta.unit && <span className="shrink-0 text-wedly-hint text-wedly-t2">{meta.unit}</span>}
            <button type="button" disabled={!draft.trim()} onClick={applyDraft} className={BTN_SEC}>
              적용
            </button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mt-1 break-keep text-wedly-hint text-wedly-red-ink">{error}</p>}
    </li>
  );
}

export interface ErpPolicyDetailViewProps {
  detail: ErpDetailData;
  tab: ErpDetailTab;
  onTabChange: (tab: ErpDetailTab) => void;
  profile: BusinessProfile;
  fitVerdict?: VerdictTab;
  diagnoseItem: DiagnoseItem | null;
  endpoints: DetailEndpoints;
  noServerAi?: boolean;
  serverStructurizes?: boolean;
  readWaitedOut?: boolean;
  showSources?: boolean;
  sourceGroup?: ReactNode;
  verdict: VerdictResult | null;
  verdictBusy: boolean;
  verdictNote: string;
  onRunVerdict: () => void;
  btItems: BreakthroughItem[] | null;
  btBusy: boolean;
  btNote: string;
  onRunBreakthrough: () => void;
  onRetryBreakthrough: () => void;
  onAskInstructor: (condition: string, tried?: string) => void;
  onFillField: (key: ErpProfileFieldKey, value: string | string[]) => ErpFieldFillOutcome | void;
  feedbackNode?: ReactNode;
}

export function ErpPolicyDetailView({
  detail, tab, onTabChange, profile, fitVerdict, diagnoseItem, endpoints,
  noServerAi, serverStructurizes, readWaitedOut = false, showSources = false, sourceGroup,
  verdict, verdictBusy, verdictNote, onRunVerdict, btItems, btBusy, btNote,
  onRunBreakthrough, onRetryBreakthrough, onAskInstructor, onFillField, feedbackNode,
}: ErpPolicyDetailViewProps) {
  const now = new Date();
  const derivedProfile = deriveProfileFlags(profile);
  const { structure, match, shown } = visibleConditionChecks(matchStructureOf(detail), detail, derivedProfile, now);
  const reading = READING_STATUS.has(detail.structureStatus);
  const readingMessage = readingMessageFor({ noServerAi, serverStructurizes, readWaitedOut });
  const humanCheck = reading
    ? match.humanCheck.filter((h) => h !== UNREADABLE_STRUCTURE_NOTE)
    : !readByAi(detail) && !match.humanCheck.includes(UNREADABLE_STRUCTURE_NOTE)
      ? [UNREADABLE_STRUCTURE_NOTE, ...match.humanCheck]
      : match.humanCheck;
  const unreadFiles = humanCheck
    .filter((h) => h.startsWith("첨부 원문 확인 필요"))
    .map((h) => h.replace(/^첨부 원문 확인 필요:\s*/, ""));
  const realHumanCheck = humanCheck.filter(
    (h) => !h.startsWith("첨부 원문 확인 필요") && !h.startsWith("첨부를 다 읽지 못함"),
  );
  const conditionRows = mergeConditionRows(shown, verdict?.checklist);
  const filledMap = filledProfileMap(derivedProfile);
  const missingConditions = shown
    .filter((c) => c.verdict === "unknown")
    .map((c) => ({ fieldKey: conditionToProfileField(c.condition.key), text: c.condition.rawText }))
    .filter((x): x is { fieldKey: ErpProfileFieldKey; text: string } => x.fieldKey !== null)
    .filter((x) => !filledMap[x.fieldKey])
    .filter((x, idx, arr) => arr.findIndex((y) => y.fieldKey === x.fieldKey) === idx);

  const badge = fitVerdict
    ? VERDICT_FACE[fitVerdict]
    : diagnoseItem
      ? VERDICT_FACE[diagnoseItem.grade === "possible" ? "fit" : diagnoseItem.grade === "impossible" ? "excluded" : "unverified"]
      : null;
  const metaLine = [
    detail.agency,
    shortAmountOf(structure.supportAmountText),
    deadlineLabelOf(detail, now),
  ].filter(Boolean).join(" · ");
  const sourceLabel = showSources ? (ANNOUNCEMENT_SOURCE_LABELS[detail.source] ?? detail.source) : "";
  const scheduleLine = scheduleSentenceOf({
    applyStart: detail.applyStart, applyEnd: detail.applyEnd,
    applyPeriodText: detail.applyPeriodText, status: detail.status, now,
  });
  const hasReceipt = /^https?:\/\//i.test((detail.receiptSiteUrl ?? "").trim()) && detail.status !== "closed";
  const blocked = verdict ? blockedConditionsOf(verdict.checklist) : [];

  return (
    <div data-area="erp-policy-detail" className="flex min-w-0 flex-col gap-3">
      <header className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 break-keep text-wedly-section font-semibold text-wedly-t1">{detail.title}</h2>
          {badge && <span className={`${PILL} shrink-0 ${badge.cls}`}>{badge.label}</span>}
          {sourceLabel && <span className={`${PILL} shrink-0 bg-wedly-bg-gray text-wedly-t2`}>{sourceLabel}</span>}
        </div>
        <p className="mt-1 break-keep text-wedly-hint text-wedly-t2">{metaLine}</p>
        {detail.edition && <div className="mt-2"><EditionOutdatedLine edition={detail.edition} title={detail.title} /></div>}
      </header>

      <div role="tablist" aria-label="상세 보기 고르기" className="flex gap-4 border-b border-wedly-bd">
        {(["판정", "공고"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => onTabChange(t)}
            className={`-mb-px border-b-2 pb-2 text-wedly-sub transition-colors max-sm:min-h-10 ${FOCUS_RING} ${
              tab === t ? "border-wedly-accent font-semibold text-wedly-t1" : "border-transparent text-wedly-t2 hover:text-wedly-t1"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "판정" ? (
        <div className="flex min-w-0 flex-col gap-3">
          {missingConditions.length > 0 && (
            <section aria-label="부족한 조건" className="rounded-2xl border border-wedly-bd bg-white p-4">
              <h3 className="text-wedly-sub font-semibold text-wedly-t1">부족한 조건 {missingConditions.length}개</h3>
              <ul className="mt-2 divide-y divide-wedly-bd/60">
                {missingConditions.map((m) => (
                  <MissingConditionRow
                    key={m.fieldKey}
                    fieldKey={m.fieldKey}
                    conditionText={m.text}
                    currentCerts={derivedProfile.certTypes}
                    onFill={onFillField}
                  />
                ))}
              </ul>
            </section>
          )}

          <section aria-label="조건 대조" className="rounded-2xl border border-wedly-bd bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-wedly-sub font-semibold text-wedly-t1">조건 대조</h3>
              {conditionRows.length > 0 && (
                <span className="text-wedly-hint tabular-nums text-wedly-t2">{conditionSummaryOf(countRows(conditionRows))}</span>
              )}
            </div>
            {conditionRows.length === 0 ? (
              <p className="mt-2 break-keep text-wedly-hint text-wedly-t2">
                {reading ? readingMessage : "대조할 조건을 아직 찾지 못했습니다."}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-wedly-bd/60">
                {conditionRows.map((r, i) => {
                  const face = ROW_BADGE[r.verdict];
                  return (
                    <li key={`${r.condition}-${i}`} className="flex items-start justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="break-keep text-wedly-sub font-medium text-wedly-t1">
                          {conditionLineOf(r, conditionRows)}
                        </p>
                        <p className="break-keep text-wedly-hint text-wedly-t2">이 업체: {companyValueLine(r, derivedProfile, now)}</p>
                      </div>
                      <span className={`${PILL} shrink-0 ${face.cls}`}>{face.label}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {realHumanCheck.length > 0 && (
            <div className="rounded-2xl border border-wedly-bd bg-wedly-bg-yellow p-3.5">
              <p className="text-wedly-hint font-semibold text-wedly-t1">회사 정보로 자동 확인이 안 되는 조건 {realHumanCheck.length}건</p>
              <ul className="mt-1.5 space-y-1">
                {realHumanCheck.slice(0, 5).map((h, i) => (
                  <li key={`${h}-${i}`} className="break-keep text-wedly-hint text-wedly-t2">· {plainCheckText(h)}</li>
                ))}
              </ul>
            </div>
          )}
          {unreadFiles.length > 0 && <p className="break-keep text-wedly-hint text-wedly-t2">{unreadFilesNote(unreadFiles)}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="break-keep text-wedly-sub text-wedly-t1">{scheduleLine}</p>
            {hasReceipt && (
              <a href={detail.receiptSiteUrl} target="_blank" rel="noreferrer" className={BTN_SEC}>접수 사이트</a>
            )}
          </div>

          {verdict && (
            <div className="rounded-2xl border border-wedly-bd bg-wedly-bg-blue p-4">
              <div className="flex items-center gap-2">
                <p className="text-wedly-sub font-semibold text-wedly-accent-ink">정밀 판정 결과</p>
                <span className={`${PILL} bg-white text-wedly-t1`}>{AI_GRADE_LABEL[verdict.grade as GradeKey]}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap break-keep text-wedly-sub text-wedly-t1">{verdict.explanation}</p>
            </div>
          )}
          {verdictNote && (
            <div role="alert" className="rounded-2xl border border-wedly-bd-red bg-wedly-bg-red p-3.5 text-wedly-hint text-wedly-red-ink">
              {verdictNote}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {diagnoseItem && !noServerAi && endpoints.verdict && (
              <button type="button" disabled={verdictBusy} onClick={onRunVerdict} className={BTN_PRIMARY}>
                {verdictBusy ? "AI 판정 중…" : "AI 정밀 판정"}
              </button>
            )}
            <button type="button" onClick={() => onAskInstructor(missingConditions[0]?.text || detail.title)} className={BTN_SEC}>
              강사에게 물어보기
            </button>
          </div>

          {diagnoseItem && !noServerAi && endpoints.breakthrough && verdict && blocked.length > 0 && (
            <section aria-label="돌파구 제안" className="rounded-2xl border border-wedly-bd bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-wedly-sub font-semibold text-wedly-t1">돌파구 제안</h3>
                {btItems === null && !btBusy && !btNote && (
                  <button type="button" onClick={onRunBreakthrough} className={BTN_SEC}>돌파구 찾기</button>
                )}
              </div>
              {btBusy && <p className="mt-2 text-wedly-hint text-wedly-t2">돌파구를 내부 자료에서 찾는 중…</p>}
              {btNote && !btBusy && (
                <div role="alert" className="mt-2 rounded-xl border border-wedly-bd-red bg-wedly-bg-red p-3 text-wedly-hint text-wedly-red-ink">
                  <p>{btNote}</p>
                  <button type="button" onClick={onRetryBreakthrough} className={`${BTN_SEC} mt-2`}>다시 찾기</button>
                </div>
              )}
              {!btBusy && !btNote && btItems === null && (
                <p className="mt-2 break-keep text-wedly-hint text-wedly-t2">
                  확인 필요 {blocked.length}건을 우리 자료실과 고객 이력에서 넘는 방법을 찾아봅니다.
                </p>
              )}
              {!btBusy && btItems && btItems.length > 0 && (
                <ul className="mt-2 divide-y divide-wedly-bd/60">
                  {btItems.map((b, i) => (
                    <li key={`${b.condition}-${i}`} className="py-2.5">
                      <p className="break-keep text-wedly-sub font-semibold text-wedly-t1">{b.condition}</p>
                      <p className="mt-1 break-keep text-wedly-hint text-wedly-t2">{b.breakthrough}</p>
                      {b.sources.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {b.sources.map((s, si) => (
                            <span key={`${s.kind}-${si}`} className={`${PILL} bg-wedly-bg-gray text-wedly-t2`}>
                              {sourceKindOf(s.kind) ?? s.kind} · {s.ref}
                            </span>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onAskInstructor(b.condition, verdict.checklist.find((c) => c.condition === b.condition)?.note)}
                        className={`${BTN_SEC} mt-2`}
                      >
                        강사에게 물어보기
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {feedbackNode}
        </div>
      ) : (
        <ErpPolicyNoticeTab
          detail={detail}
          structure={structure}
          readingMessage={readingMessage}
          showSources={showSources}
          sourceGroup={sourceGroup}
        />
      )}
    </div>
  );
}
