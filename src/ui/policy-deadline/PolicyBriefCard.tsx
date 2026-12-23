"use client";

// 공고 요약 카드 — 원문·핵심 내용·신청 조건·필요한 자료·첨부(NO.1061). 받은 값만 그려 어느 화면에나 넣을 수 있다.
import { useId, useState } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { DescriptionList } from "@wedly/ui-shared/ui";
import type { PolicyAttachment } from "../../engine/types";
import type { BriefDoc, BriefDocsFrom, PolicyBrief } from "../../serve/policy-deadline/brief-types";
import { GuideBriefContent, type GuideBriefExtra } from "./GuideBrief";
import { DOCS_FROM_NOTE, fileHref, isLongText, webHref } from "./brief-view";
import { buttonClass } from "./classes";

const DOC_KINDS: { by: BriefDoc["by"]; head: string }[] = [
  { by: "customer", head: "고객에게 받는 서류" },
  { by: "write", head: "우리가 작성하는 서류" },
  { by: "notice", head: "공고에서 직접 확인할 안내" },
];

const ATTACHMENTS_SHOWN = 5;
const MORE =
  "min-h-10 rounded-sm text-wedly-hint font-semibold text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent";

/** 긴 글은 여섯 줄로 접고 「더 보기」. */
function LongText({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const long = isLongText(text);
  return (
    <>
      <span id={id} className={`whitespace-pre-line [overflow-wrap:anywhere] ${long && !open ? "line-clamp-6" : "block"}`}>{text}</span>
      {long && (
        <button type="button" className={MORE} aria-expanded={open} aria-controls={id} aria-label={`${label} ${open ? "접기" : "더 보기"}`} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "더 보기"}
        </button>
      )}
    </>
  );
}

/** 라벨-값 목록 — 값이 빈 줄은 그리지 않는다. */
function Rows({ rows }: { rows: [string, string][] }) {
  const items = rows.filter(([, value]) => value.trim()).map(([label, value]) => ({ label, value: <LongText label={label} text={value} /> }));
  return items.length ? <DescriptionList layout="grid" items={items} /> : null;
}

function Lines({ head, lines }: { head: string; lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div>
      <h4 className="text-wedly-sub font-semibold text-wedly-navy">{head}</h4>
      <ul className="mt-1 flex flex-col gap-1 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
        {lines.map((line, index) => <li key={`${index}-${line}`} className="whitespace-pre-line">{`· ${line}`}</li>)}
      </ul>
    </div>
  );
}

/** 서류 목록을 어디서 읽었는지 — 기본 서류로 대신한 때(basic)는 눈에 띄게. */
export function DocsSourceNote({ from }: { from: BriefDocsFrom }) {
  const note = DOCS_FROM_NOTE[from];
  if (!note) return null;
  if (from !== "basic") return <p className="mt-1 text-wedly-hint text-wedly-t2">{note}</p>;
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-wedly-gold px-2 py-1.5 text-wedly-sub text-wedly-t1">
      <AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0 text-wedly-gold-ink" />
      <span className="min-w-0">{note}</span>
    </p>
  );
}

function Docs({ brief }: { brief: PolicyBrief }) {
  return (
    <div>
      <h4 className="text-wedly-sub font-semibold text-wedly-navy">{brief.docs.length ? `신청에 필요한 자료 ${brief.docs.length}개` : "신청에 필요한 자료"}</h4>
      <DocsSourceNote from={brief.docsFrom} />
      {DOC_KINDS.map((kind) => {
        const docs = brief.docs.filter((doc) => doc.by === kind.by);
        if (!docs.length) return null;
        return (
          <div key={kind.by} className="mt-2">
            <p className="text-wedly-hint text-wedly-muted">{kind.head}</p>
            <ul className="mt-1 flex flex-col gap-1 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
              {docs.map((doc, index) => (
                <li key={`${index}-${doc.label}`}>
                  {doc.label}
                  {doc.when && <span className="ml-1.5 text-wedly-hint text-wedly-t2">{doc.when}</span>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Attachments({ files }: { files: PolicyAttachment[] }) {
  const [all, setAll] = useState(false);
  const id = useId();
  if (!files.length) return null;
  return (
    <div>
      <h4 className="text-wedly-sub font-semibold text-wedly-navy">{`첨부 ${files.length}개`}</h4>
      <ul id={id} className="mt-1 flex flex-col text-wedly-sub">
        {(all ? files : files.slice(0, ATTACHMENTS_SHOWN)).map((file, index) => {
          const href = fileHref(file.url);
          const name = file.name || "첨부 파일";
          return (
            <li key={`${index}-${file.url}`} className="min-w-0">
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 max-w-full items-center text-wedly-accent-ink underline [overflow-wrap:anywhere] md:min-h-7">{name}</a>
              ) : (
                <span className="text-wedly-t2 [overflow-wrap:anywhere]">{name}</span>
              )}
            </li>
          );
        })}
      </ul>
      {files.length > ATTACHMENTS_SHOWN && (
        <button type="button" className={MORE} aria-expanded={all} aria-controls={id} onClick={() => setAll((v) => !v)}>
          {all ? "접기" : `첨부 더 보기 (${files.length - ATTACHMENTS_SHOWN}개)`}
        </button>
      )}
    </div>
  );
}

/**
 * `showDocs` 를 끄면 필요한 자료 목록을 뺀다 — 업체의 자료 상태를 따로 보이는 자리에서 두 번 나오지 않게.
 * `guide` 를 넘기면 오늘 안내 탭의 모양(`GuideBrief`)으로 그린다.
 */
export function PolicyBriefCard({ brief, showDocs = true, guide }: { brief: PolicyBrief; showDocs?: boolean; guide?: GuideBriefExtra }) {
  if (guide) return <GuideBriefContent brief={brief} extra={guide} />;
  return <BriefCard brief={brief} showDocs={showDocs} />;
}

function BriefCard({ brief, showDocs }: { brief: PolicyBrief; showDocs: boolean }) {
  const title = brief.title || "이름 없는 공고";
  const origin = webHref(brief.url);
  const receipt = webHref(brief.receiptUrl);
  const conditions = new Map<string, string[]>();
  for (const c of brief.conditions) conditions.set(c.label, [...(conditions.get(c.label) ?? []), c.text]);
  const side = showDocs || brief.attachments.length > 0;
  return (
    <section aria-label={`${title} 공고 요약`} className="@container min-w-0 rounded-wedly-inner border border-wedly-bd bg-white p-4 text-left break-keep">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="text-wedly-sub font-semibold text-wedly-navy">핵심 내용</h3>
        {(origin || receipt) && (
          <div className="flex flex-wrap gap-2">
            {origin && (
              <a href={origin} target="_blank" rel="noopener noreferrer" aria-label={`${title} 공고 원문 열기`} className={buttonClass("primary", "sm", "min-h-10")}>
                <ExternalLink size={14} aria-hidden />공고 원문 열기
              </a>
            )}
            {receipt && (
              <a href={receipt} target="_blank" rel="noopener noreferrer" aria-label={`${title} 접수 사이트 열기`} className={buttonClass("secondary", "sm", "min-h-10")}>
                접수 사이트
              </a>
            )}
          </div>
        )}
      </div>
      <div className={`mt-2 grid gap-4 ${side ? "@2xl:grid-cols-2" : ""}`}>
        <div className="flex min-w-0 flex-col gap-4">
          {brief.benefit && (
            <div className="rounded-lg bg-wedly-bg-gray px-3 py-2 text-wedly-sub text-wedly-t1">
              <LongText label="지원 내용" text={brief.benefit} />
            </div>
          )}
          <Rows
            rows={[
              ["지원 금액", brief.amount],
              ["접수 기간", brief.applyPeriod],
              ["지원 대상", brief.target],
              ["목적", brief.purpose],
              ["신청 방법", brief.applyMethod],
              ["문의처", brief.contact],
            ]}
          />
          {conditions.size > 0 && (
            <div>
              <h4 className="text-wedly-sub font-semibold text-wedly-navy">신청 조건</h4>
              <div className="mt-1">
                <Rows rows={[...conditions].map(([label, texts]) => [label, texts.join("\n")])} />
              </div>
            </div>
          )}
          <Lines head="지원 규모" lines={brief.scaleItems} />
          <Lines head="통화에서 확인할 것" lines={brief.humanCheck} />
        </div>
        {side && (
          <div className="flex min-w-0 flex-col gap-4">
            {showDocs && <Docs brief={brief} />}
            <Attachments files={brief.attachments} />
          </div>
        )}
      </div>
    </section>
  );
}
