"use client";

// ERP 3칸 가운데 칸 「맞는 정책」 — 판정 전환·찾기·돈의 성격·정렬 3종·지금 신청 스위치·카드 목록·로딩/빈/실패 상태(PM07~PM11·PM22).
import type { ReactNode } from "react";
import { Skeleton } from "@wedly/ui-shared/ui";
import { FUNDING_QUERY_MAX, type FundingItem } from "../../funding/funding-map";
import CustomSelect from "../CustomSelect";
import { SearchCutNotice, staleErrorText } from "./ResultGroupList";
import type { SearchCut } from "./result-conditions";
import { cutNoticeOf, sourceNameOf } from "./result-one-list";
import type { DiagnoseItem } from "./PolicyMatchScreen";
import {
  cardCheckCountOf,
  cardMoneyAndDeadlineOf,
  cardReasonLineOf,
  ERP_KIND_OPTIONS,
  ERP_SORT_OPTIONS,
  type ErpKindFilter,
  type ErpListState,
  type ErpListView,
  type ErpSortKey,
  type ErpVerdictFilter,
} from "./erp-three-pane-logic";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
const SEG_BASE = `inline-flex h-8 items-center rounded-lg px-2.5 text-wedly-hint font-semibold transition-colors max-sm:min-h-10 ${FOCUS_RING}`;
const SEG_ON = `${SEG_BASE} bg-white text-wedly-t1 shadow-sm`;
const SEG_OFF = `${SEG_BASE} text-wedly-t2 hover:text-wedly-t1`;
const PILL = "inline-flex items-center rounded-full px-2 py-0.5 text-wedly-hint font-semibold";
const FIELD =
  "h-9 min-w-0 rounded-[10px] border border-wedly-bd bg-white px-3 text-wedly-sub text-wedly-t1 " +
  "placeholder:text-wedly-muted focus:border-wedly-accent focus:outline-none focus:ring-2 focus:ring-wedly-accent/40 max-sm:h-10";

export interface ErpPolicyListPaneProps {
  hasData: boolean;
  busy: boolean;
  listError: string;
  diagnoseError?: string;
  updatedText: string;
  searchCut: SearchCut | null;
  query: string;
  onQueryChange: (q: string) => void;
  listState: ErpListState;
  onListStateChange: (next: (prev: ErpListState) => ErpListState) => void;
  view: ErpListView;
  diagnoseById: ReadonlyMap<string, DiagnoseItem>;
  showSources: boolean;
  isWide: boolean;
  onRetry: () => void;
  renderInlineDetail: (item: FundingItem) => ReactNode;
}

export default function ErpPolicyListPane({
  hasData,
  busy,
  listError,
  diagnoseError = "",
  updatedText,
  searchCut,
  query,
  onQueryChange,
  listState,
  onListStateChange,
  view,
  diagnoseById,
  showSources,
  isWide,
  onRetry,
  renderInlineDetail,
}: ErpPolicyListPaneProps) {
  return (
    <section
      data-area="erp-list-pane"
      aria-label="맞는 정책"
      className="min-w-0 space-y-3"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-wedly-section font-semibold text-wedly-t1">
          {hasData ? `맞는 정책 ${(view.totalCount ?? view.list.length).toLocaleString("ko-KR")}개` : "맞는 정책"}
        </h2>
        {updatedText && <span className="text-wedly-hint tabular-nums text-wedly-t2">{updatedText}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="판정" className="inline-flex rounded-xl bg-wedly-bg-gray p-0.5">
          {([
            ["all", "전체"],
            ["fit", "지원 가능"],
            ["unverified", "확인 필요"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={listState.verdict === key}
              onClick={() => onListStateChange((s) => ({ ...s, verdict: key as ErpVerdictFilter }))}
              className={listState.verdict === key ? SEG_ON : SEG_OFF}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-wedly-hint tabular-nums text-wedly-t2">
          지원 가능 {hasData ? view.fitCount : "—"}개 · 확인 필요 {hasData ? view.unverifiedCount : "—"}개
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="공고 이름이나 기관 찾기"
          placeholder="공고 이름, 기관"
          maxLength={FUNDING_QUERY_MAX}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          className={`${FIELD} w-44 max-sm:w-full`}
        />
        <CustomSelect
          aria-label="돈의 성격"
          value={listState.kind}
          onChange={(v) => onListStateChange((s) => ({ ...s, kind: v as ErpKindFilter }))}
          options={ERP_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          className="w-32 max-sm:flex-1"
          controlClassName="h-9 py-0 text-wedly-sub max-sm:h-10"
        />
        <CustomSelect
          aria-label="순서"
          value={listState.sort}
          onChange={(v) => onListStateChange((s) => ({ ...s, sort: v as ErpSortKey }))}
          options={ERP_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          className="w-40 max-sm:flex-1"
          controlClassName="h-9 py-0 text-wedly-sub max-sm:h-10"
        />
        <button
          type="button"
          role="switch"
          aria-checked={listState.openOnly}
          aria-label="지금 신청할 수 있는 것만"
          onClick={() => onListStateChange((s) => ({ ...s, openOnly: !s.openOnly }))}
          className={`inline-flex min-h-9 items-center gap-2 rounded-[10px] px-2 text-wedly-sub text-wedly-t1 max-sm:min-h-10 ${FOCUS_RING}`}
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              listState.openOnly ? "bg-wedly-accent" : "bg-wedly-bd"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                listState.openOnly ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </span>
          <span className="break-keep font-medium">지금 신청할 수 있는 것만</span>
        </button>
      </div>

      <SearchCutNotice cut={searchCut} />
      {hasData && view.cut && (
        <p data-area="erp-list-cut-notice" className="rounded-xl bg-wedly-bg-gray px-3 py-2 text-wedly-hint text-wedly-t2">
          {cutNoticeOf(view.cut, true)}
        </p>
      )}

      <div className="min-w-0 rounded-2xl border border-wedly-bd bg-white p-2 shadow-sm">
        {listError && hasData && (
          <div role="alert" className="mb-2 rounded-xl border border-wedly-bd bg-wedly-bg-yellow px-3 py-2 text-wedly-hint text-wedly-t1">
            {staleErrorText(listError)} — 아래는 이전에 받은 목록입니다.{" "}
            <button type="button" onClick={onRetry} className="font-semibold underline">
              다시 시도
            </button>
          </div>
        )}
        {diagnoseError && hasData && diagnoseError !== listError && (
          <div
            role="alert"
            data-area="erp-diagnose-error"
            className="mb-2 rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-3 py-2 text-wedly-hint text-wedly-red-ink"
          >
            조건별 정밀 대조를 불러오지 못했습니다: {diagnoseError}{" "}
            <button type="button" onClick={onRetry} className="font-semibold underline">
              다시 시도
            </button>
          </div>
        )}

        {!hasData && listError && (
          <div role="alert" className="rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-4 py-6 text-center text-wedly-sub text-wedly-red-ink">
            <p>{listError}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex h-9 items-center rounded-[10px] border border-wedly-bd bg-white px-3 text-wedly-hint font-semibold text-wedly-t1 hover:bg-wedly-bg-gray max-sm:min-h-10"
            >
              다시 시도
            </button>
          </div>
        )}

        {!hasData && !listError && (
          <div data-area="erp-list-skeleton" aria-busy="true" className="space-y-2 p-1">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} variant="block" className="h-24" />
            ))}
          </div>
        )}

        {hasData && view.list.length === 0 && (
          <div data-area="erp-list-empty" className="px-4 py-10 text-center">
            <p className="text-wedly-sub font-semibold text-wedly-t1">맞는 정책이 없습니다</p>
            <p className="mt-1 text-wedly-hint text-wedly-t2">거르기를 바꾸거나 업체 조건을 확인해 주세요.</p>
          </div>
        )}

        {hasData && view.list.length > 0 && (
          <ul className={`flex flex-col gap-1.5 ${busy ? "opacity-60" : ""}`}>
            {view.list.map((it) => {
              const on = view.selected?.id === it.id;
              const fit = it.fitVerdict === "fit";
              const checkText = cardCheckCountOf(it, diagnoseById.get(it.refId)).text;
              return (
                <li key={it.id} className="min-w-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      onListStateChange((s) => ({ ...s, selectedId: on && !isWide ? null : it.id }))
                    }
                    className={`block w-full rounded-xl border p-3 text-left transition-colors ${FOCUS_RING} ${
                      on ? "border-wedly-accent bg-wedly-bg-blue/40" : "border-wedly-bd hover:bg-wedly-bg-gray"
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-keep text-wedly-sub font-semibold text-wedly-t1">{it.title}</span>
                      <span
                        className={`${PILL} shrink-0 ${
                          fit ? "bg-wedly-bg-green text-wedly-green-ink" : "bg-wedly-bg-yellow text-wedly-gold-ink"
                        }`}
                      >
                        {fit ? "지원 가능" : "확인 필요"}
                      </span>
                    </span>
                    {showSources && (
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-wedly-hint text-wedly-t2">
                        <span>{sourceNameOf(it)}</span>
                        {(it.groupCount ?? 0) >= 2 && <span>외 {(it.groupCount ?? 0) - 1}건</span>}
                      </span>
                    )}
                    <span className="mt-1 block break-keep text-wedly-hint text-wedly-t2">
                      {cardMoneyAndDeadlineOf(it)}
                    </span>
                    {checkText && (
                      <span className="block break-keep text-wedly-hint tabular-nums text-wedly-t2">{checkText}</span>
                    )}
                    <span className="mt-0.5 block break-keep text-wedly-sub text-wedly-t1">
                      {cardReasonLineOf(it)}
                    </span>
                  </button>
                  {!isWide && on && <div className="mt-2 px-1 pb-2">{renderInlineDetail(it)}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
