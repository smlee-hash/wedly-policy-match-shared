"use client";

// 업체 하나의 자료 상태 — 받을 것·다시 확인할 것·가진 것·우리가 쓸 것, 그리고 받을 자료 목록 복사(NO.1061).
import { useState } from "react";
import { Badge } from "../Badge";
import type { BriefCompanyDocs, BriefDocsFrom } from "../../serve/policy-deadline/brief-types";
import { DocsSourceNote } from "./PolicyBriefCard";
import { FILES_NOTE, docGroups, fileHref, requestText } from "./brief-view";
import { buttonClass } from "./classes";

/** `docsFrom` 은 위에 공고 카드의 자료 목록이 없는 자리에서만 넘긴다 — 있으면 출처 안내를 여기서 보인다. */
export function CompanyDocsList({ docs, policyTitle, docsFrom }: { docs: BriefCompanyDocs; policyTitle: string; docsFrom?: BriefDocsFrom }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const known = docs.files === "ok";
  const groups = docGroups(docs.items, docs.files);
  const text = requestText(docs.companyName, policyTitle, docs.items);
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setCopied("fail");
    navigator.clipboard.writeText(text).then(
      () => setCopied("ok"),
      () => setCopied("fail"),
    );
  };
  return (
    <section aria-label={`${docs.companyName} 자료`} className="min-w-0 rounded-wedly-inner border border-wedly-bd bg-white p-4 text-left break-keep">
      <h3 className="text-wedly-sub font-semibold text-wedly-navy">{`${docs.companyName} 자료`}</h3>
      {docs.files !== "ok" && <p className="mt-1 text-wedly-sub text-wedly-t1">{FILES_NOTE[docs.files]}</p>}
      {docsFrom && <DocsSourceNote from={docsFrom} />}
      {groups.map((group) => (
        <div key={group.head} className="mt-2">
          <Badge variant={group.tone}>{`${group.head} ${group.items.length}`}</Badge>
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
                      {item.file?.name || "파일 열기"}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {groups.length === 0 && docsFrom !== "none-needed" && <p className="mt-2 text-wedly-sub text-wedly-t2">이 업체가 낼 서류가 목록에 없습니다.</p>}
      {docs.unknownFiles > 0 && (
        <p className="mt-2 text-wedly-hint text-wedly-t2">{`종류를 알 수 없는 파일이 ${docs.unknownFiles}개 있습니다. 이 안에 필요한 자료가 있을 수 있습니다`}</p>
      )}
      {text && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass("secondary", "sm", "min-h-10")} aria-label={`${docs.companyName} 받을 자료 목록 복사`} onClick={copy}>
            받을 자료 목록 복사
          </button>
          {copied === "ok" && <span role="status" className="min-w-0 text-wedly-hint text-wedly-green-ink">고객에게 보낼 자료 목록을 복사했습니다. 카카오톡이나 문자에 붙여 넣으세요.</span>}
          {copied === "fail" && <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">복사하지 못했습니다. 목록을 직접 골라 복사해 주세요.</span>}
        </div>
      )}
    </section>
  );
}
