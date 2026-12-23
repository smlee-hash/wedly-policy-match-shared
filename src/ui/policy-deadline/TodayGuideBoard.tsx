"use client";

// 「오늘 안내할 고객사」 탭(NO.1061) — 보기 단추·담당 고르기·남는 안내, 그리고 오늘 할 곳 / 이번 바퀴 / 서류 준비 / 담당자별.
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { StatusBox } from "@wedly/ui-shared/ui";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import CustomSelect from "../CustomSelect";
import { DeadlineToast } from "./DeadlineBits";
import GuideCompanyList from "./GuideCompanyList";
import GuideCompanyPanel from "./GuideCompanyPanel";
import GuideDocsTable from "./GuideDocsTable";
import GuideOwnersTable from "./GuideOwnersTable";
import GuideProgressCards from "./GuideProgressCards";
import GuideRoundTable from "./GuideRoundTable";
import { GuideEmpty, GuideLoadFailed, GuideLoading, GuideTile, pillClass } from "./GuideStates";
import { buttonClass, sectionCardClass } from "./classes";
import type { DeadlineEndpoints } from "./endpoints";
import { askDocs, dayName, missedToday } from "./guide-view";
import type { GuideView } from "./screen-state";
import { useDocMarks } from "./useDocMarks";
import { useGuideBriefs } from "./useGuideBriefs";
import { isNarrow, useGuideToday, type GuideProgressFail } from "./useGuideToday";

const COPIED = "고객에게 보낼 자료 목록을 복사했습니다. 카카오톡이나 문자에 붙여 넣으세요.";

/** 모두 마친 화면에서도 전화를 못 받은 곳은 다시 열 수 있다. */
function MissedCalls({ rows, onReopen }: { rows: readonly GuideTodayRow[]; onReopen: (customerKey: string) => void }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label="전화를 받지 않아 다시 걸 곳" className={sectionCardClass("sm", "break-keep")}>
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">전화를 받지 않아 다시 걸 곳</h3>
      <p className="text-wedly-sub text-wedly-t2">오늘 다시 통화가 되면 결과를 바꿔 저장할 수 있습니다.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {rows.map((r) => (
          <button key={r.customerKey} type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={() => onReopen(r.customerKey)}>
            {`${r.companyName} 다시 입력`}
          </button>
        ))}
      </div>
    </section>
  );
}

export default function TodayGuideBoard({
  endpoints,
  scope,
  view,
  onViewChange,
  owner,
  onOwnerChange,
  showAll,
  canOwners,
  onOpenOwner,
  onDetail,
  revision,
  progressFails,
  onProgressFail,
}: {
  endpoints: DeadlineEndpoints;
  scope?: ScopeFilter;
  view: GuideView;
  onViewChange: (view: GuideView) => void;
  /** 고른 담당자(빈 글자 = 전체). */
  owner: string;
  onOwnerChange: (owner: string) => void;
  /** 모든 업체를 보는 중 — 담당 고르기 칸을 그린다. */
  showAll: boolean;
  canOwners: boolean;
  onOpenOwner: (owner: string) => void;
  onDetail?: (customerKey: string, companyName: string) => void;
  revision: number;
  progressFails: GuideProgressFail[];
  onProgressFail: (fail: GuideProgressFail) => void;
}) {
  // 서류 표시의 저장 — 오늘 할 곳과 서류 준비 보기가 같이 쓴다.
  const marks = useDocMarks(endpoints);
  const today = useGuideToday({ endpoints, scope, owner, revision, active: view === "today", onProgressFail, stamp: marks.stamp });
  // 업체마다 내용을 보는 정책(안 고르면 첫 정책).
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [owners, setOwners] = useState<string[]>([]);
  const topRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  // 저장한 서류 수를 목록과 정책 카드에도 바로 보인다.
  const list = today.view && {
    ...today.view,
    rows: today.view.rows.map((r) => ({
      ...r,
      policies: r.policies.map((p) => (p.docs ? { ...p, docs: marks.summaryOf(r.customerKey, p.bucketKey, p.docs, today.since) } : p)),
    })),
  };
  const row = list?.rows.find((r) => r.customerKey === today.row?.customerKey) ?? null;
  const allDone = !!list && list.rows.length > 0 && list.rows.every((r) => r.handledToday) && !today.opened;
  const policyKey = row ? (row.policies.find((p) => p.bucketKey === chosen[row.customerKey]) ?? row.policies[0])?.bucketKey ?? "" : "";
  // 보는 정책과, 「신청하기로 함」을 고른 정책(받을 자료 수를 말해야 한다)만 읽는다.
  const needed =
    row && view === "today" && !allDone
      ? [...new Set([policyKey, ...Object.entries(today.draft.answers).flatMap(([bucketKey, given]) => (given?.answer === "go" ? [bucketKey] : []))])].filter(Boolean)
      : [];
  const briefs = useGuideBriefs(endpoints, revision, needed.length > 0 && row ? row.customerKey : "", needed, marks.stamp);

  useEffect(() => {
    if (today.view) setOwners(today.view.owners);
  }, [today.view]);

  useEffect(() => {
    if (!today.top) return;
    // 좁은 화면은 목록과 상세가 바뀌므로 초점도 따라간다 — 상세를 열면 상세, 목록으로 돌아오면 고른 줄.
    if (isNarrow()) {
      const target = today.opened ? panelRef.current : topRef.current?.querySelector?.<HTMLElement>('[aria-current="true"]');
      target?.focus?.({ preventScroll: true });
    }
    topRef.current?.scrollIntoView?.({ block: "start" });
  }, [today.top]);

  /** 읽은 업체 자료에 저장한 표시를 얹은 것. 아직 못 읽었으면 null. */
  const companyOf = (bucketKey: string): BriefCompanyDocs | null => {
    const brief = briefs.briefOf(bucketKey);
    return row && brief && "view" in brief && brief.view.company ? marks.resolve(row.customerKey, bucketKey, brief.view.company, brief.since) : null;
  };

  const askCount = (bucketKey: string): number | null => {
    const company = companyOf(bucketKey);
    return company && company.files === "ok" ? askDocs(company.items).length : null;
  };

  /** 서류를 챙기러 오른 업체의 서류가 다 모이면 그 줄만 새로 읽는다. */
  const afterMark = (customerKey: string) => (docs: BriefCompanyDocs) => {
    if (docs.ready.left === 0 && today.view?.rows.some((r) => r.customerKey === customerKey && r.reason === "docs" && !r.handledToday)) {
      void today.refreshRow(customerKey);
    }
  };

  const panelMarks = () => {
    const controls = marks.controls(row?.customerKey ?? "", policyKey, afterMark(row?.customerKey ?? ""));
    return {
      ...controls,
      mark: (...args: Parameters<typeof controls.mark>) => {
        today.hold();
        controls.mark(...args);
      },
    };
  };

  const views: { value: GuideView; label: string }[] = [
    { value: "today", label: "오늘 할 곳" },
    { value: "round", label: "이번 바퀴 전체" },
    { value: "docs", label: "서류 준비" },
    ...(canOwners ? [{ value: "owners" as const, label: "담당자별 (관리자만)" }] : []),
  ];
  const toRound = { label: "이번 바퀴 전체 보기", onClick: () => onViewChange("round") };

  const todayPane = () => {
    if (!list) {
      return today.error ? <GuideLoadFailed message={today.error} onRetry={today.retry} /> : <GuideLoading label="오늘 안내 목록을 불러오는 중입니다." />;
    }
    if (list.dayOff) return <GuideEmpty title={`오늘은 쉬는 날입니다. 다음 목록은 ${dayName(list.nextListOn)}에 나옵니다.`} />;
    if (list.owners.length === 0) return <GuideEmpty title="맡은 업체가 없습니다" />;
    if (!list.ready) return <GuideEmpty title="오늘 목록은 아침 8시에 나옵니다" />;
    if (!row) {
      return (
        <GuideEmpty
          title="오늘 안내할 고객사가 없습니다"
          note={list.round ? "이번 바퀴에 오늘 몫이 없습니다." : undefined}
          action={list.round ? toRound : undefined}
        />
      );
    }
    return (
      <>
        {today.error && <GuideLoadFailed message={today.error} onRetry={today.retry} />}
        <GuideProgressCards view={list} owner={owner} />
        {allDone ? (
          <>
            <GuideEmpty
              icon={
                <GuideTile tone="green">
                  <Check size={20} aria-hidden />
                </GuideTile>
              }
              title="오늘 안내를 모두 마쳤습니다"
              note={`다음 목록은 ${dayName(list.nextListOn)} 아침에 나옵니다.`}
              action={toRound}
            />
            <MissedCalls rows={list.rows.filter((r) => missedToday(r, list.dateKey))} onReopen={today.reopen} />
          </>
        ) : (
          <div className="grid grid-cols-[320px_minmax(0,1fr)] items-start gap-4 max-[861px]:grid-cols-1">
            <GuideCompanyList
              rows={list.rows}
              dateKey={list.dateKey}
              late={list.round?.late ?? 0}
              current={row.customerKey}
              onPick={today.open}
              className={today.opened ? "max-[861px]:hidden" : ""}
            />
            <GuideCompanyPanel
              row={row}
              policyKey={policyKey}
              brief={policyKey ? briefs.briefOf(policyKey) : undefined}
              company={policyKey ? companyOf(policyKey) : null}
              marks={panelMarks()}
              onChoose={(bucketKey) => setChosen((current) => ({ ...current, [row.customerKey]: bucketKey }))}
              onRetryBrief={() => briefs.retry(policyKey)}
              onCopied={() => today.say(COPIED)}
              onBack={today.back}
              onDetail={onDetail}
              panelRef={panelRef}
              className={today.opened ? "" : "max-[861px]:hidden"}
              result={{
                dateKey: list.dateKey,
                draft: today.draft,
                status: today.status ?? { ready: false, computed: null, canSave: false },
                saving: today.saving,
                error: today.saveError,
                askCount,
                onAnswer: today.answer,
                onReason: today.reason,
                onMissed: today.toggleMissed,
                onDate: today.pickDate,
                onSave: today.save,
                reopened: today.reopened,
                onReopen: () => today.reopen(row.customerKey),
              }}
            />
          </div>
        )}
      </>
    );
  };

  return (
    <div ref={topRef} className="flex min-w-0 flex-col gap-4 motion-reduce:[&_*]:transition-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="오늘 안내 보기" className="flex flex-wrap gap-1.5">
          {views.map((item) => (
            <button key={item.value} type="button" aria-pressed={view === item.value} className={pillClass(view === item.value)} onClick={() => onViewChange(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
        {showAll && view !== "owners" && owners.length > 1 && (
          <CustomSelect
            aria-label="담당자 고르기"
            value={owner}
            onChange={onOwnerChange}
            options={[{ value: "", label: "전체 담당" }, ...owners.map((name) => ({ value: name, label: name }))]}
            className="w-40"
            controlClassName="text-wedly-sub max-[861px]:min-h-10"
          />
        )}
      </div>
      {progressFails.map((fail) => (
        <StatusBox key={fail.customerKey} tone="warning" title={fail.companyName}>
          {`통화 결과는 저장했습니다. 업무 현황에는 추가하지 못했습니다: ${fail.titles.join(", ")}. 정책별 고객사 탭에서 해당 정책의 「업무 현황에 추가」를 눌러 다시 넣어 주세요.`}
        </StatusBox>
      ))}
      {view === "today" && todayPane()}
      {view === "round" && <GuideRoundTable endpoints={endpoints} scope={scope} owner={owner} revision={revision} onOwners={setOwners} />}
      {view === "docs" && (
        <GuideDocsTable endpoints={endpoints} scope={scope} owner={owner} revision={revision} onOwners={setOwners} marks={marks} afterMark={afterMark} />
      )}
      {view === "owners" && <GuideOwnersTable endpoints={endpoints} revision={revision} onOpenOwner={onOpenOwner} />}
      <DeadlineToast notice={today.notice} />
    </div>
  );
}
