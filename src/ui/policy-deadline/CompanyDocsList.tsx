"use client";

// 업체 하나의 자료 상태 — 받을 것·다시 확인할 것·가진 것·우리가 쓸 것, 그리고 받을 자료 목록 복사(NO.1061).
// 저장 통로(guide)가 없는 앱이 쓰는 목록이다. 통로가 있는 앱은 같은 자리에 「준비할 것」 두 칸(`ActionBoard`)을 그린다.
import { useState } from "react";
import { Badge } from "../Badge";
import type { BriefCompanyDocs, BriefDocsFrom } from "../../serve/policy-deadline/brief-types";
import { DocsSourceNote } from "./PolicyBriefCard";
import { docGroups, fileHref, requestText } from "./brief-view";
import { buttonClass } from "./classes";
import { COMMON_COPY, DOCS_COPY, FILES_COPY } from "./guide-copy";

/** `docsFrom` 은 위에 공고 카드의 자료 목록이 없는 자리에서만 넘긴다 — 있으면 출처 안내를 여기서 보인다. */
export function CompanyDocsList({ docs, policyTitle, docsFrom }: { docs: BriefCompanyDocs; policyTitle: string; docsFrom?: BriefDocsFrom }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const known = docs.files === "ok";
  const groups = docGroups(docs.items, docs.files);
  // 「준비됨」·「해당 없음」으로 끝낸 것은 다시 달라고 하지 않는다.
  const text = requestText(docs.companyName, policyTitle, docs.items.filter((item) => !item.done));
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setCopied("fail");
    navigator.clipboard.writeText(text).then(
      () => setCopied("ok"),
      () => setCopied("fail"),
    );
  };
  return (
    <section aria-label={DOCS_COPY.title(docs.companyName)} className="min-w-0 rounded-wedly-inner border border-wedly-bd bg-white p-4 text-left break-keep">
      <h3 className="text-wedly-sub font-semibold text-wedly-navy">{DOCS_COPY.title(docs.companyName)}</h3>
      {docs.files !== "ok" && <p className="mt-1 text-wedly-sub text-wedly-t1">{FILES_COPY[docs.files]}</p>}
      {docsFrom && <DocsSourceNote from={docsFrom} />}
      {groups.map((group) => (
        <div key={group.head} className="mt-2">
          <Badge variant={group.tone}>{DOCS_COPY.groupLeft(group.head, group.items.length)}</Badge>
          <ul className="mt-1 flex flex-col divide-y divide-wedly-bd/60">
            {group.items.map((item, index) => {
              const href = known && item.file ? fileHref(item.file.url) : "";
              return (
                <li key={`${index}-${item.label}`} className="min-w-0 py-1.5 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
                  <span className="font-semibold">{item.label}</span>
                  {item.when && <span className="ml-1.5 text-wedly-hint text-wedly-t2">{item.when}</span>}
                  {known && item.note && <span className="block text-wedly-hint text-wedly-t2">{item.note}</span>}
                  {href && (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center text-wedly-hint text-wedly-accent-ink underline md:min-h-7">
                      {item.file?.name || COMMON_COPY.openFile}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {groups.length === 0 && docsFrom !== "none-needed" && <p className="mt-2 text-wedly-sub text-wedly-t2">{DOCS_COPY.noDocs}</p>}
      {docs.unknownFiles > 0 && <p className="mt-2 text-wedly-hint text-wedly-t2">{DOCS_COPY.unknownFiles(docs.unknownFiles)}</p>}
      {text && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("secondary", "sm", "min-h-10")} aria-label={DOCS_COPY.copyLabel(docs.companyName)} onClick={copy}>
            {DOCS_COPY.copy}
          </button>
          {copied === "ok" && <span role="status" className="min-w-0 text-wedly-hint text-wedly-green-ink">{DOCS_COPY.copied}</span>}
          {copied === "fail" && <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">{DOCS_COPY.copyFailed}</span>}
        </div>
      )}
    </section>
  );
}
