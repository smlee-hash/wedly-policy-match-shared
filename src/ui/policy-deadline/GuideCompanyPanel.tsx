"use client";

// 오른쪽 업체 상세(NO.1061) — 머리(전화·상세) · 까닭 · 안내할 정책 · 공고 내용과 자료 · 통화 결과.
import type { Ref } from "react";
import { CalendarDays, FileText, Phone, Zap } from "lucide-react";
import { Skeleton } from "@wedly/ui-shared/ui";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import { CompanyDocsList } from "./CompanyDocsList";
import GuidePolicyCards from "./GuidePolicyCards";
import GuideResultForm, { type GuideResultProps } from "./GuideResultForm";
import { GuideTile } from "./GuideStates";
import { PolicyBriefCard } from "./PolicyBriefCard";
import { buttonClass, sectionCardClass } from "./classes";
import { monthDay, phoneText, telHref, whyText } from "./guide-view";
import type { DocsMarking } from "./useDocMarks";
import type { GuideBrief } from "./useGuideBriefs";

const BLOCK = "border-t border-wedly-bd p-4";
const HEAD_BUTTON = "h-9 max-[861px]:min-h-10";

const REASON_ICON = { promise: Phone, docs: FileText, urgent: Zap, turn: CalendarDays };

function WhyBox({ row, dateKey }: { row: GuideTodayRow; dateKey: string }) {
  const Icon = REASON_ICON[row.reason];
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-wedly-bd bg-wedly-bg-gray px-4 py-3">
      <GuideTile tone={row.reason === "urgent" ? "gold" : "blue"}>
        <Icon size={20} aria-hidden />
      </GuideTile>
      <div className="min-w-0">
        <h3 className="text-wedly-sub font-semibold text-wedly-t1">오늘 안내하는 까닭</h3>
        <p className="text-wedly-sub text-wedly-t2">{whyText(row, dateKey)}</p>
      </div>
    </div>
  );
}

export default function GuideCompanyPanel({
  row,
  policyKey,
  brief,
  company,
  marks,
  onChoose,
  onRetryBrief,
  onCopied,
  onBack,
  onDetail,
  panelRef,
  className,
  result,
}: {
  row: GuideTodayRow;
  /** 지금 내용을 보는 정책. */
  policyKey: string;
  brief: GuideBrief;
  /** 보는 정책의 업체 자료 — 저장한 표시가 얹힌 것. 못 읽었으면 null. */
  company: BriefCompanyDocs | null;
  marks: DocsMarking;
  onChoose: (bucketKey: string) => void;
  onRetryBrief: () => void;
  onCopied: () => void;
  onBack: () => void;
  onDetail?: (customerKey: string, companyName: string) => void;
  panelRef: Ref<HTMLElement>;
  className?: string;
  result: Omit<GuideResultProps, "row">;
}) {
  const policy = row.policies.find((p) => p.bucketKey === policyKey);
  const about = [row.region, row.industry, `마지막 안내 ${row.state.guidedOn ? monthDay(row.state.guidedOn) : "아직 없음"}`].filter(Boolean).join(" · ");
  const view = brief && "view" in brief ? brief.view : null;
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={`${row.companyName} 안내`}
      className={sectionCardClass("none", `min-w-0 break-keep focus:outline-none ${className ?? ""}`)}
    >
      <div className="grid gap-3 p-4">
        <button type="button" className={buttonClass("secondary", "sm", "min-h-10 justify-self-start min-[861px]:hidden")} onClick={onBack}>
          오늘 목록으로
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-wedly-value font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{row.companyName}</p>
            <p className="text-wedly-sub text-wedly-t2">{about}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onDetail && (
              <button type="button" className={buttonClass("secondary", "sm", HEAD_BUTTON)} onClick={() => onDetail(row.customerKey, row.companyName)}>
                고객사 상세
              </button>
            )}
            {row.phone ? (
              <a href={telHref(row.phone)} className={buttonClass("primary", "sm", HEAD_BUTTON)}>{`${phoneText(row.phone)} 전화`}</a>
            ) : (
              <span className="text-wedly-sub text-wedly-t2">전화번호가 없습니다. 고객사 상세에서 확인해 주세요.</span>
            )}
          </div>
        </div>
        <WhyBox row={row} dateKey={result.dateKey} />
      </div>
      <div className={BLOCK}>
        {row.policies.length > 0 ? (
          <GuidePolicyCards policies={row.policies} current={policyKey} onChoose={onChoose} />
        ) : (
          <p className="text-wedly-sub text-wedly-t1">오늘 안내할 정책이 없습니다. 고객에게 상황을 알려 주세요.</p>
        )}
      </div>
      {policy && (
        <div className={`@container ${BLOCK}`}>
          {view ? (
            <PolicyBriefCard
              key={`${row.customerKey}-${policy.bucketKey}`}
              brief={view.brief}
              guide={{
                amountText: policy.amountText,
                supportType: policy.supportType,
                aside: company && (
                  <CompanyDocsList
                    key={`${row.customerKey}-${policy.bucketKey}`}
                    docs={company}
                    policyTitle={policy.title}
                    docsFrom={view.brief.docsFrom}
                    flat={{ onCopied }}
                    marks={marks}
                  />
                ),
              }}
            />
          ) : brief ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-wedly-sub text-wedly-t1">
              <span>공고 내용을 불러오지 못했습니다.</span>
              <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={onRetryBrief}>
                다시 읽기
              </button>
            </div>
          ) : (
            <div role="status" aria-busy="true" className="grid gap-3">
              <span className="sr-only">공고 내용을 불러오는 중입니다.</span>
              <Skeleton />
              <Skeleton variant="block" />
            </div>
          )}
        </div>
      )}
      <div className={BLOCK}>
        <GuideResultForm row={row} {...result} />
      </div>
    </section>
  );
}
