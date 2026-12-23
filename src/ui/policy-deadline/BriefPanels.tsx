"use client";

// 공고 요약을 따로 읽어 그리는 판(NO.1061) — 업체 표·공고 표는 요약이 늦거나 실패해도 그대로 나온다.
import { useEffect, useState, type ReactNode } from "react";
import { Building2, FileText, ScrollText } from "lucide-react";
import type { BriefCompanyRow, PolicyBriefView } from "../../serve/policy-deadline/brief-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import ActionBoard from "./ActionBoard";
import { CompanyDocsList } from "./CompanyDocsList";
import { PolicyBriefCard, PolicyCore, PolicyDocs } from "./PolicyBriefCard";
import { buttonClass, sectionCardClass } from "./classes";
import { fetchPolicyBrief } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { COMMON_COPY, DOCS_COPY, LISTCARD_COPY, PANEL_COPY } from "./guide-copy";
import { useDocMarks } from "./useDocMarks";

type BriefResult = { status: "ok"; view: PolicyBriefView } | { status: "error"; message: string };

type BriefQuery = { bucketKey: string; customerKey?: string; scope?: ScopeFilter; revision?: number };

/** 요약 읽기 — 지금 묻는 값(열쇠)의 답만 돌려준다. 읽는 중이면 null. `since` 는 읽기를 시작한 때의 `stamp()`. */
function useBrief(endpoints: DeadlineEndpoints, { bucketKey, customerKey, scope, revision = 0 }: BriefQuery, stamp: () => number = () => 0) {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([endpoints.read, bucketKey, customerKey, scope, revision, attempt]);
  const [loaded, setLoaded] = useState<{ key: string; result: BriefResult; since: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const since = stamp();
    const done = (result: BriefResult) => {
      if (!controller.signal.aborted) setLoaded({ key, result, since });
    };
    fetchPolicyBrief(endpoints, customerKey === undefined ? { bucketKey, scope } : { bucketKey, customerKey }, controller.signal)
      .then((view) => done({ status: "ok", view }))
      .catch((e: unknown) => done({ status: "error", message: e instanceof Error ? e.message : PANEL_COPY.briefFailed }));
    return () => controller.abort();
  }, [key]);
  const current = loaded?.key === key ? loaded : null;
  return { result: current?.result ?? null, since: current?.since ?? 0, retry: () => setAttempt((n) => n + 1) };
}

function BriefWait({ result, onRetry }: { result: Extract<BriefResult, { status: "error" }> | null; onRetry: () => void }) {
  if (!result) return <p className="py-2 text-wedly-sub text-wedly-t2" role="status">{PANEL_COPY.briefLoading}</p>;
  return (
    <p className="flex flex-wrap items-center gap-2 py-2 text-wedly-sub text-wedly-red-ink" role="alert">
      {result.message}
      <button type="button" className={buttonClass("secondary", "xs", "min-h-10")} onClick={onRetry}>{COMMON_COPY.retry}</button>
    </p>
  );
}

type BucketPart = "who" | "what" | "docs";

/**
 * 공고를 펼친 자리 — 흰 카드 한 장에 셋 가운데 고른 하나만 보인다(처음은 「연락할 고객사」).
 * 요약 한 문장은 공고에서 지원 내용을 읽지 못했을 때만 「정책 내용」에 보인다.
 * 요약이 늦거나 실패해도 업체 표는 그대로 나온다. 업체마다의 자료 수는 읽기 전이면 null 로 넘긴다.
 */
export function BucketBrief({
  endpoints,
  bucketKey,
  scope,
  revision,
  title,
  summary,
  companyCount,
  children,
}: {
  endpoints: DeadlineEndpoints;
  bucketKey: string;
  scope?: ScopeFilter;
  revision?: number;
  title: string;
  summary?: string | null;
  companyCount: number;
  children: (rows: BriefCompanyRow[] | null) => ReactNode;
}) {
  const [part, setPart] = useState<BucketPart>("who");
  const { result, retry } = useBrief(endpoints, { bucketKey, scope, revision });
  const brief = result?.status === "ok" ? result.view.brief : null;
  const parts: { value: BucketPart; icon: ReactNode; count?: string }[] = [
    { value: "who", icon: <Building2 size={16} aria-hidden />, count: `${companyCount}곳` },
    { value: "what", icon: <ScrollText size={16} aria-hidden /> },
    { value: "docs", icon: <FileText size={16} aria-hidden />, count: brief && brief.docs.length > 0 ? `${brief.docs.length}개` : undefined },
  ];
  return (
    <div className={sectionCardClass("none", "min-w-0 break-keep")}>
      <div className="flex flex-col gap-3 px-4 pt-4">
        <div role="group" aria-label={`${title} 보기`} className="flex w-full self-start overflow-hidden rounded-wedly-btn min-[861px]:w-auto border border-wedly-bd bg-white">
          {parts.map(({ value, icon, count }) => (
            <button
              key={value}
              type="button"
              aria-pressed={part === value}
              onClick={() => setPart(value)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-r border-wedly-bd px-4 text-wedly-sub max-[861px]:block max-[861px]:flex-1 max-[861px]:whitespace-normal max-[861px]:px-2 max-[861px]:py-1 max-[861px]:text-center transition-colors duration-150 last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent ${part === value ? "bg-wedly-bg-blue font-bold text-wedly-accent-ink" : "text-wedly-t2 hover:bg-wedly-bg-page"}`}
            >
              <span className="max-[861px]:hidden">{icon}</span>
              {LISTCARD_COPY.tabs[value]}{" "}
              {count && <span className="tabular-nums">{count}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="px-4 pb-4 pt-3">
        {/* 업체 표는 감추기만 한다 — 다른 보기에 다녀와도 펼쳐 둔 줄이 그대로다. */}
        {part === "who" && result?.status === "error" && <BriefWait result={result} onRetry={retry} />}
        <div hidden={part !== "who"}>{children(result?.status === "ok" ? result.view.companies : null)}</div>
        {part !== "who" && (
          <div className="@container pt-1">
            {part === "what" && summary && !brief?.benefit && !brief?.purpose && <p className="mb-3 text-wedly-sub text-wedly-t1">{summary}</p>}
            {!brief ? <BriefWait result={result?.status === "error" ? result : null} onRetry={retry} /> : part === "what" ? <PolicyCore brief={brief} /> : <PolicyDocs brief={brief} titled={false} />}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 업체 하나 × 공고 하나 — 업체의 자료 상태. `withCard` 면 공고 카드도 함께 보인다(카드의 자료 목록은 업체 상태가 대신한다).
 * 저장 통로(guide)가 있으면 「준비할 것」 두 칸으로, 없으면 묶음 목록으로 그린다.
 */
export function CompanyBrief({
  endpoints,
  bucketKey,
  customerKey,
  revision,
  withCard = false,
  canProgress = true,
}: {
  endpoints: DeadlineEndpoints;
  bucketKey: string;
  customerKey: string;
  revision?: number;
  withCard?: boolean;
  /** 끄면 서류 표시와 만들기 단추를 그리지 않는다. */
  canProgress?: boolean;
}) {
  const marks = useDocMarks(endpoints, canProgress);
  const { result, since, retry } = useBrief(endpoints, { bucketKey, customerKey, revision }, marks.stamp);
  if (result?.status !== "ok") return <BriefWait result={result} onRetry={retry} />;
  const { brief, company, plan } = result.view;
  const policyTitle = brief.title || COMMON_COPY.untitled;
  const docsFrom = withCard ? brief.docsFrom : undefined;
  if (endpoints.guide) {
    const board = (
      <ActionBoard
        endpoints={endpoints}
        customerKey={customerKey}
        companyName={company?.companyName ?? ""}
        bucketKey={bucketKey}
        policyTitle={policyTitle}
        docsFrom={docsFrom}
        docs={company ? marks.resolve(customerKey, bucketKey, company, since) : null}
        plan={marks.planOf(customerKey, bucketKey, plan ?? null, since)}
        marks={marks.controls(customerKey, bucketKey)}
        stamp={marks.stamp}
        onPlan={(next, at) => marks.putPlan(customerKey, bucketKey, next, at)}
      />
    );
    return withCard ? <PolicyBriefCard brief={brief} showDocs={false} actions={board} /> : board;
  }
  return (
    <div className="flex flex-col gap-2">
      {withCard && <PolicyBriefCard brief={brief} showDocs={false} />}
      {company ? (
        <CompanyDocsList docs={company} policyTitle={policyTitle} docsFrom={docsFrom} />
      ) : (
        <p className="py-2 text-wedly-sub text-wedly-t2">{DOCS_COPY.unknownCompany}</p>
      )}
    </div>
  );
}
