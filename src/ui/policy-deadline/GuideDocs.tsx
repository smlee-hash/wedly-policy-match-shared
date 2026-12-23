"use client";

// 오늘 안내 상세의 자료 칸(NO.1061) — 상태별 개수 칩, 서버가 준 순서의 자료 줄, 받을 자료 목록 복사.
import { useState } from "react";
import type { DocStatus } from "../../engine/required-docs";
import type { BriefCompanyDocs, BriefDocsFrom } from "../../serve/policy-deadline/brief-types";
import { Badge } from "../Badge";
import { AskAllButton, DOCS_SAVE_NOTE, DocMarkLine, DocsDueLine, DocsListError, markState } from "./DocsBits";
import { DocsSourceNote } from "./PolicyBriefCard";
import { FILES_NOTE, fileHref, requestText } from "./brief-view";
import { buttonClass } from "./classes";
import { askDocs, unaskedKeys } from "./guide-view";
import type { DocsMarking } from "./useDocMarks";

const STATES: { state: DocStatus["state"]; label: string; tone: "green" | "red" | "yellow" | "blue" }[] = [
  { state: "have", label: "가지고 있음", tone: "green" },
  { state: "need", label: "고객에게 받기", tone: "red" },
  { state: "check", label: "다시 받아야 함", tone: "yellow" },
  { state: "write", label: "우리가 작성", tone: "blue" },
];

function noteOf(item: DocStatus): string {
  if (item.state === "need" || item.state === "check") return [item.when, item.note].filter(Boolean).join(" · ");
  if (item.state === "write") return item.note || "공고 양식에 우리가 적습니다.";
  return item.note;
}

export default function GuideDocs({
  docs,
  policyTitle,
  docsFrom,
  onCopied,
  marks,
}: {
  docs: BriefCompanyDocs;
  policyTitle: string;
  docsFrom?: BriefDocsFrom;
  onCopied: () => void;
  marks?: DocsMarking;
}) {
  const [failed, setFailed] = useState(false);
  const known = docs.files === "ok";
  // 「다시 받아야 함」도 고객에게 받아야 하는 자료다.
  const ask = known ? askDocs(docs.items) : [];
  const bulk = !!marks && (unaskedKeys(docs.items).length > 0 || marks.listError !== "");
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setFailed(true);
    navigator.clipboard.writeText(requestText(docs.companyName, policyTitle, ask.map((item) => ({ ...item, state: "need" as const })))).then(
      () => {
        setFailed(false);
        onCopied();
      },
      () => setFailed(true),
    );
  };
  return (
    <section aria-label={`${docs.companyName} 자료`} className="min-w-0 text-left break-keep">
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">신청에 필요한 자료</h3>
      {marks && docs.ready.total > 0 && <DocsDueLine summary={docs.ready} />}
      {marks && docs.items.length > 0 && <p className="text-wedly-hint text-wedly-t2">{DOCS_SAVE_NOTE}</p>}
      {docs.files !== "ok" && <p className="mt-1 text-wedly-sub text-wedly-t1">{FILES_NOTE[docs.files]}</p>}
      {known && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {STATES.map((entry) => {
            // 「준비됨」·「해당 없음」으로 끝낸 자료는 더 받을 것으로 세지 않는다.
            const count = docs.items.filter((item) => item.state === entry.state && !(marks && item.done && item.state !== "have")).length;
            return count > 0 ? (
              <Badge key={entry.state} variant={entry.tone}>{`${entry.label} ${count}`}</Badge>
            ) : null;
          })}
        </div>
      )}
      {docsFrom && <DocsSourceNote from={docsFrom} />}
      <ul className="mt-2 flex flex-col">
        {docs.items.map((item, index) => {
          const entry = (marks && markState(item)) || (known ? STATES.find((s) => s.state === item.state) : undefined);
          const href = known && item.state === "have" && item.file ? fileHref(item.file.url) : "";
          const note = known ? noteOf(item) : item.when;
          return (
            <li
              key={`${index}-${item.label}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 border-t border-wedly-bg-gray py-2 text-wedly-sub text-wedly-t1"
            >
              <b className={`min-w-0 [overflow-wrap:anywhere] ${marks && item.done ? "font-normal text-wedly-t2" : "font-semibold"}`}>{item.label}</b>
              <span>{entry && <Badge variant={entry.tone}>{entry.label}</Badge>}</span>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="col-span-2 flex min-h-10 items-center text-wedly-hint text-wedly-accent-ink underline [overflow-wrap:anywhere] min-[861px]:min-h-7"
                >
                  {item.file?.name || "파일 열기"}
                </a>
              ) : (
                note && <span className="col-span-2 text-wedly-hint text-wedly-t2 [overflow-wrap:anywhere]">{note}</span>
              )}
              {marks && <DocMarkLine item={item} marks={marks} className="col-span-2" />}
            </li>
          );
        })}
      </ul>
      {docs.items.length === 0 && docsFrom !== "none-needed" && <p className="text-wedly-sub text-wedly-t2">이 업체가 낼 서류가 목록에 없습니다.</p>}
      {docs.unknownFiles > 0 && (
        <p className="mt-2 text-wedly-hint text-wedly-t2">{`종류를 알 수 없는 파일이 ${docs.unknownFiles}개 있습니다. 이 안에 필요한 자료가 있을 수 있습니다`}</p>
      )}
      {(ask.length > 0 || bulk) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {ask.length > 0 && (
            <button type="button" className={buttonClass("secondary", "sm", "min-h-10")} onClick={copy}>
              받을 자료 목록 복사
            </button>
          )}
          {marks && <AskAllButton items={docs.items} marks={marks} />}
          {marks && <DocsListError message={marks.listError} />}
          {failed && (
            <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
              복사하지 못했습니다. 목록을 직접 골라 복사해 주세요.
            </span>
          )}
        </div>
      )}
    </section>
  );
}
