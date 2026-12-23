"use client";

// 공고 카드 — 핵심 내용(파랑) 아래에 받을 서류(금색)·우리가 쓸 서류(보라)를 나눠 보인다(NO.1061).
import type { ReactNode } from "react";
import { isSupportType } from "../../engine/support-type";
import { AlertTriangle, FileText, Info, PenLine } from "lucide-react";
import type { BriefDoc, BriefDocsFrom, PolicyBrief } from "../../serve/policy-deadline/brief-types";
import { GuideBriefContent } from "./GuideBrief";
import { Block, RichList } from "./GuideParts";
import { sectionCardClass } from "./classes";
import type { RichLine } from "./rich-text";
import { DOCS_FROM_NOTE } from "./brief-view";
import { CARD_COPY } from "./guide-copy";

/** 서류는 신청에 모두 필요하다 — 아주 많을 때만 접는다. */
const DOCS_SHOWN = 12;

/** 서류 목록을 어디서 읽었는지 — 기본 서류로 대신한 때(basic)는 눈에 띄게. */
export function DocsSourceNote({ from }: { from: BriefDocsFrom }) {
  const note = DOCS_FROM_NOTE[from];
  if (!note) return null;
  if (from !== "basic") return <p className="text-wedly-hint text-wedly-t2">{note}</p>;
  return (
    <p className="flex items-start gap-2 rounded-wedly-input border border-wedly-gold px-3 py-2 text-wedly-sub text-wedly-t1">
      <AlertTriangle size={16} aria-hidden className="mt-px shrink-0 text-wedly-gold-ink" />
      <span className="min-w-0">{note}</span>
    </p>
  );
}

/** 신청에 필요한 자료 — 왼쪽은 고객이 낼 것, 오른쪽은 우리가 쓸 것과 알아 둘 것. 고르기 단추가 이름을 대신하는 자리에서는 `titled` 를 끈다. */
export function PolicyDocs({ brief, titled = true }: { brief: PolicyBrief; titled?: boolean }) {
  const of = (by: BriefDoc["by"]): RichLine[] => brief.docs.filter((doc) => doc.by === by).map((doc) => ({ label: "", text: doc.label, note: doc.when }));
  const customer = of("customer");
  const write = of("write");
  const notice = of("notice");
  return (
    <section aria-label={CARD_COPY.docs} className="grid min-w-0 gap-4">
      {titled && <h2 className="text-wedly-section font-semibold text-wedly-t1">{CARD_COPY.docs}</h2>}
      {brief.docs.length > 0 && (
        <div className="grid gap-x-8 gap-y-6 @xl:grid-cols-2">
          {customer.length > 0 && (
            <Block title={CARD_COPY.kindCount(CARD_COPY.docKinds.customer, customer.length)}>
              <RichList lines={customer} limit={DOCS_SHOWN} icon={<FileText size={16} className="text-wedly-gold-ink" />} />
            </Block>
          )}
          {(write.length > 0 || notice.length > 0) && (
            <div className="flex min-w-0 flex-col gap-6">
              {write.length > 0 && (
                <Block title={CARD_COPY.kindCount(CARD_COPY.docKinds.write, write.length)}>
                  <RichList lines={write} limit={DOCS_SHOWN} icon={<PenLine size={16} className="text-wedly-purple" />} />
                </Block>
              )}
              {notice.length > 0 && (
                <Block title={CARD_COPY.docKinds.notice}>
                  <RichList lines={notice} limit={DOCS_SHOWN} icon={<Info size={16} className="text-wedly-t2" />} />
                </Block>
              )}
            </div>
          )}
        </div>
      )}
      <DocsSourceNote from={brief.docsFrom} />
    </section>
  );
}

/** 정책 핵심 내용 — 지원 내용·조건·신청 방법. */
export function PolicyCore({ brief }: { brief: PolicyBrief }) {
  return <GuideBriefContent brief={brief} amountText="" supportType={isSupportType(brief.supportType) ? brief.supportType : null} />;
}

/**
 * 카드 한 장 — 위는 정책 핵심 내용, 선 아래는 필요한 자료. 안에 상자를 더 두지 않는다.
 * `showDocs` 를 끄면 자료 목록을 뺀다 — 업체의 자료 상태를 따로 보이는 자리에서 두 번 나오지 않게.
 * `actions` 는 업체의 「받을 것·준비할 것」 두 칸.
 */
export function PolicyBriefCard({ brief, showDocs = true, actions }: { brief: PolicyBrief; showDocs?: boolean; actions?: ReactNode }) {
  return (
    <div className={sectionCardClass("none", "min-w-0 text-left break-keep")}>
      <div className="@container divide-y divide-wedly-bd px-4 [&>*]:py-4">
        <PolicyCore brief={brief} />
        {actions}
        {showDocs && <PolicyDocs brief={brief} />}
      </div>
    </div>
  );
}
