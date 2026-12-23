"use client";

// 공고 요약을 따로 읽어 그리는 판(NO.1061) — 업체 표·공고 표는 요약이 늦거나 실패해도 그대로 나온다.
import { useEffect, useState, type ReactNode } from "react";
import type { BriefCompanyRow, PolicyBriefView } from "../../serve/policy-deadline/brief-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { CompanyDocsList } from "./CompanyDocsList";
import { PolicyBriefCard } from "./PolicyBriefCard";
import { buttonClass } from "./classes";
import { fetchPolicyBrief } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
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
      .catch((e: unknown) => done({ status: "error", message: e instanceof Error ? e.message : "공고 내용을 불러오지 못했습니다." }));
    return () => controller.abort();
  }, [key]);
  const current = loaded?.key === key ? loaded : null;
  return { result: current?.result ?? null, since: current?.since ?? 0, retry: () => setAttempt((n) => n + 1) };
}

function BriefWait({ result, onRetry }: { result: Extract<BriefResult, { status: "error" }> | null; onRetry: () => void }) {
  if (!result) return <p className="py-2 text-wedly-sub text-wedly-muted" role="status">공고 내용을 불러오고 있습니다.</p>;
  return (
    <p className="flex flex-wrap items-center gap-2 py-2 text-wedly-sub text-wedly-red-ink" role="alert">
      {result.message}
      <button type="button" className={buttonClass("secondary", "xs", "min-h-10")} onClick={onRetry}>다시 불러오기</button>
    </p>
  );
}

/** 공고를 펼친 자리 — 위에 요약 카드를 그리고, 업체마다의 자료 수(읽기 전이면 null)를 아래 업체 표에 넘긴다. */
export function BucketBrief({
  endpoints,
  bucketKey,
  scope,
  revision,
  children,
}: {
  endpoints: DeadlineEndpoints;
  bucketKey: string;
  scope?: ScopeFilter;
  revision?: number;
  children: (rows: BriefCompanyRow[] | null) => ReactNode;
}) {
  const { result, retry } = useBrief(endpoints, { bucketKey, scope, revision });
  return (
    <>
      <div className="mt-2.5">
        {result?.status === "ok" ? <PolicyBriefCard brief={result.view.brief} /> : <BriefWait result={result} onRetry={retry} />}
      </div>
      {children(result?.status === "ok" ? result.view.companies : null)}
    </>
  );
}

/**
 * 업체 하나 × 공고 하나 — 업체의 자료 상태. `withCard` 면 공고 카드도 함께 보인다(카드의 자료 목록은 업체 상태가 대신한다).
 */
export function CompanyBrief({
  endpoints,
  bucketKey,
  customerKey,
  revision,
  withCard = false,
}: {
  endpoints: DeadlineEndpoints;
  bucketKey: string;
  customerKey: string;
  revision?: number;
  withCard?: boolean;
}) {
  const marks = useDocMarks(endpoints);
  const { result, since, retry } = useBrief(endpoints, { bucketKey, customerKey, revision }, marks.stamp);
  if (result?.status !== "ok") return <BriefWait result={result} onRetry={retry} />;
  const { brief, company } = result.view;
  return (
    <div className="flex flex-col gap-2">
      {withCard && <PolicyBriefCard brief={brief} showDocs={false} />}
      {company ? (
        <CompanyDocsList
          docs={marks.resolve(customerKey, bucketKey, company, since)}
          policyTitle={brief.title || "이름 없는 공고"}
          docsFrom={withCard ? brief.docsFrom : undefined}
          marks={endpoints.guide ? marks.controls(customerKey, bucketKey) : undefined}
        />
      ) : (
        <p className="py-2 text-wedly-sub text-wedly-t2">이 업체의 자료를 확인하지 못했습니다.</p>
      )}
    </div>
  );
}
