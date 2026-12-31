"use client";

// ERP 3칸 상세의 「공고」 탭 — AI 요약(4항목) · 공고 정보(5항목) · 첨부 파일(내려받기/모두 받기) · 원래 공고 열기(PM20·PM21).
import { useState, type ReactNode } from "react";
import type { AnnouncementStructure } from "../../engine/structure-types";
import { EditionCompareTable } from "./EditionNotice";
import { downloadAllMessageOf, downloadAttachmentsInOrder, showsDownloadAll } from "./detail-structured";
import { formatKoreanMonthDay } from "./erp-three-pane-logic";
import type { ErpDetailData } from "./ErpPolicyDetailView";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
const BTN_SEC =
  `inline-flex h-9 items-center justify-center rounded-[10px] border border-wedly-bd bg-white px-3 text-wedly-hint font-semibold text-wedly-t1 ` +
  `transition-colors hover:bg-wedly-bg-gray disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;

function isHttpUrl(v: string): boolean {
  return /^https?:\/\//i.test(v.trim());
}

export default function ErpPolicyNoticeTab({
  detail,
  structure,
  readingMessage,
  showSources,
  sourceGroup,
}: {
  detail: ErpDetailData;
  structure: AnnouncementStructure;
  readingMessage: string;
  showSources: boolean;
  sourceGroup?: ReactNode;
}) {
  const [dlBusy, setDlBusy] = useState(false);
  const [dlNote, setDlNote] = useState("");
  const summaryReady = Boolean(
    structure.aiSummary.purpose ||
      structure.aiSummary.target ||
      structure.aiSummary.scale ||
      structure.aiSummary.scaleItems.length > 0,
  );
  const periodInfo = detail.applyEnd
    ? `${detail.applyStart ? `${formatKoreanMonthDay(detail.applyStart)}부터 ` : ""}${formatKoreanMonthDay(detail.applyEnd)}까지`
    : "마감일 없이 늘 받습니다";
  const originalText = (detail.targetText ?? "").trim();

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section aria-label="AI 요약" className="rounded-2xl border border-wedly-bd bg-white p-4">
        <h3 className="text-wedly-sub font-semibold text-wedly-t1">AI 요약</h3>
        {summaryReady ? (
          <dl className="mt-2 divide-y divide-wedly-bd/60">
            {[
              ["이 사업이 주는 것", structure.benefitSummary || detail.summary || "원문에 없음"],
              ["프로그램 목적", structure.aiSummary.purpose || "원문에 없음"],
              ["지원 대상 및 조건", structure.aiSummary.target || "원문에 없음"],
              [
                "지원 규모",
                structure.aiSummary.scaleItems.length > 0
                  ? structure.aiSummary.scaleItems.join("\n")
                  : structure.aiSummary.scale || "원문에 없음",
              ],
            ].map(([k, v]) => (
              <div key={k} className="py-2">
                <dt className="text-wedly-hint text-wedly-t2">{k}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-keep text-wedly-sub text-wedly-t1">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2 text-wedly-hint text-wedly-t2">{readingMessage}</p>
        )}
      </section>

      <section aria-label="공고 정보" className="rounded-2xl border border-wedly-bd bg-white p-4">
        <h3 className="text-wedly-sub font-semibold text-wedly-t1">공고 정보</h3>
        {detail.edition && <div className="mt-2"><EditionCompareTable edition={detail.edition} /></div>}
        <dl className="mt-2 divide-y divide-wedly-bd/60">
          {[
            ["지원 기관", detail.agency || "원문에 없음"],
            ["접수 기간", periodInfo],
            ["지원 내용", detail.benefitText || detail.summary || "원문에 없음"],
            ["신청방법", detail.applyMethod || "원문에 없음"],
            ["문의처", detail.contact || "원문에 없음"],
          ].map(([k, v]) => (
            <div key={k} className="py-2">
              <dt className="text-wedly-hint text-wedly-t2">{k}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-keep text-wedly-sub text-wedly-t1">{v}</dd>
            </div>
          ))}
          {structure.documents.length > 0 && (
            <div className="py-2">
              <dt className="text-wedly-hint text-wedly-t2">준비 서류</dt>
              <dd className="mt-0.5 break-keep text-wedly-sub text-wedly-t1">{structure.documents.join(" · ")}</dd>
            </div>
          )}
          {isHttpUrl(detail.receiptSiteUrl) && (
            <div className="py-2">
              <dt className="text-wedly-hint text-wedly-t2">접수 사이트</dt>
              <dd className="mt-0.5">
                <a href={detail.receiptSiteUrl} target="_blank" rel="noreferrer" className="break-all text-wedly-sub text-wedly-accent-ink hover:underline">
                  {detail.receiptSiteUrl}
                </a>
              </dd>
            </div>
          )}
        </dl>
        {showSources && sourceGroup}
      </section>

      {originalText.length >= 120 && (
        <details className="rounded-2xl border border-wedly-bd bg-wedly-bg-gray p-4">
          <summary className="cursor-pointer text-wedly-sub font-semibold text-wedly-t1">
            공고 원문 펼쳐 보기 ({originalText.length.toLocaleString("ko-KR")}자)
          </summary>
          <p className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap break-keep text-wedly-hint text-wedly-t2">
            {originalText}
          </p>
        </details>
      )}

      {detail.attachments.length > 0 && (
        <section aria-label="첨부 파일" className="rounded-2xl border border-wedly-bd bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-wedly-sub font-semibold text-wedly-t1">첨부 파일</h3>
            {showsDownloadAll(detail.attachments) && (
              <button
                type="button"
                disabled={dlBusy}
                onClick={async () => {
                  setDlBusy(true);
                  setDlNote("");
                  const r = await downloadAttachmentsInOrder(detail.attachments);
                  setDlNote(downloadAllMessageOf(r));
                  setDlBusy(false);
                }}
                className={BTN_SEC}
              >
                {dlBusy ? "받는 중…" : "첨부 모두 받기"}
              </button>
            )}
          </div>
          {dlNote && <p role="status" className="mt-1 text-wedly-hint text-wedly-t2">{dlNote}</p>}
          <ul className="mt-2 divide-y divide-wedly-bd/60">
            {detail.attachments.map((a, i) => (
              <li key={`${a.url}-${i}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1">{a.name}</span>
                <a href={a.url} target="_blank" rel="noreferrer" className={`${BTN_SEC} shrink-0`}>
                  내려받기
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isHttpUrl(detail.url) && (
        <a href={detail.url} target="_blank" rel="noreferrer" className={`${BTN_SEC} self-start`}>
          원래 공고 열기
        </a>
      )}
    </div>
  );
}
