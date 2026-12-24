"use client";

// 「오늘 안내할 고객사」 탭(NO.1061) — 오늘 할 곳 / 전체 진행 상황 / 서류 준비 / 담당자별. 보기와 담당은 화면 맨 위 줄에서 고른다.
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { StatusBox } from "@wedly/ui-shared/ui";
import type { ActionPlanView } from "../../engine/action-plan";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideTodayRow } from "../../serve/policy-deadline/guide-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { DeadlineToast } from "./DeadlineBits";
import GuideCompanyList from "./GuideCompanyList";
import GuideCompanyPanel from "./GuideCompanyPanel";
import GuideDocsTable from "./GuideDocsTable";
import GuideOwnersTable from "./GuideOwnersTable";
import GuideRoundTable from "./GuideRoundTable";
import { GuideEmpty, GuideLoadFailed, GuideLoading, GuideTile } from "./GuideStates";
import { buttonClass, sectionCardClass } from "./classes";
import type { DeadlineEndpoints } from "./endpoints";
import { BOARD_COPY, COMMON_COPY, DOCS_COPY } from "./guide-copy";
import { askDocs, dayName, leadFirst, missedToday, nextOpenKey } from "./guide-view";
import type { GuideView } from "./screen-state";
import { useDocMarks, type DocsMarking } from "./useDocMarks";
import { useGuideBriefs } from "./useGuideBriefs";
import { isNarrow, useGuideToday, type GuideKeep, type GuideSaveFail } from "./useGuideToday";

/** 모두 마친 화면에서도 전화를 못 받은 곳은 다시 열 수 있다. */
function MissedCalls({ rows, onReopen }: { rows: readonly GuideTodayRow[]; onReopen: (customerKey: string) => void }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={BOARD_COPY.missedTitle} className={sectionCardClass("sm", "break-keep")}>
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">{BOARD_COPY.missedTitle}</h3>
      <p className="text-wedly-sub text-wedly-t2">{BOARD_COPY.missedNote}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {rows.map((r) => (
          <button key={r.customerKey} type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={() => onReopen(r.customerKey)}>
            {BOARD_COPY.missedAgain(r.companyName)}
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
  onOwners,
  onOpenOwner,
  onDetail,
  revision,
  keep,
  canProgress = true,
}: {
  endpoints: DeadlineEndpoints;
  scope?: ScopeFilter;
  view: GuideView;
  onViewChange: (view: GuideView) => void;
  /** 고른 담당자(빈 글자 = 전체). */
  owner: string;
  /** 고를 수 있는 담당자를 읽었을 때 — 고르는 칸은 화면 맨 위 줄에 있다. */
  onOwners: (owners: string[]) => void;
  onOpenOwner: (owner: string) => void;
  onDetail?: (customerKey: string, companyName: string) => void;
  revision: number;
  /** 적던 통화 결과와 저장 실패 — 탭을 옮겨도 남게 화면이 쥔다. */
  keep: GuideKeep;
  /** 끄면 통화 결과·서류 표시를 저장하는 단추를 그리지 않는다. */
  canProgress?: boolean;
}) {
  // 서류 표시의 저장 — 오늘 할 곳과 서류 준비 보기가 같이 쓴다.
  const marks = useDocMarks(endpoints, canProgress);
  const today = useGuideToday({ endpoints, scope, owner, revision, active: view === "today", keep, stamp: marks.stamp });
  // 업체마다 내용을 보는 정책(안 고르면 첫 정책).
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const topRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  // 저장한 서류 수를 목록과 정책 줄에도 바로 보인다. 처음 볼 정책을 맨 앞에 둔다.
  const list = today.view && {
    ...today.view,
    rows: today.view.rows.map((r) =>
      leadFirst({
        ...r,
        policies: r.policies.map((p) => (p.docs ? { ...p, docs: marks.summaryOf(r.customerKey, p.bucketKey, p.docs, today.since) } : p)),
      }),
    ),
  };
  const row = list?.rows.find((r) => r.customerKey === today.row?.customerKey) ?? null;
  const next = list && row ? nextOpenKey(list.rows, row.customerKey) : "";
  const allDone = !!list && list.rows.length > 0 && list.rows.every((r) => r.handledToday) && !today.opened && !today.saveError;
  const policyKey = row ? (row.policies.find((p) => p.bucketKey === chosen[row.customerKey]) ?? row.policies[0])?.bucketKey ?? "" : "";
  // 보는 정책과, 「신청하기로 함」을 고른 정책(받을 자료 수를 말해야 한다)만 읽는다.
  const needed =
    row && view === "today" && !allDone
      ? [...new Set([policyKey, ...Object.entries(today.draft.answers).flatMap(([bucketKey, given]) => (given?.answer === "go" ? [bucketKey] : []))])].filter(Boolean)
      : [];
  const briefs = useGuideBriefs(endpoints, revision, needed.length > 0 && row ? row.customerKey : "", needed, marks.stamp);

  useEffect(() => {
    if (today.view) onOwners(today.view.owners);
  }, [today.view, onOwners]);

  useEffect(() => {
    if (!today.top) return;
    // 좁은 화면은 목록과 상세가 바뀌므로 초점도 따라간다 — 상세를 열면 상세, 목록으로 돌아오면 고른 줄.
    if (isNarrow()) {
      const target = today.opened ? panelRef.current : topRef.current?.querySelector?.<HTMLElement>('[aria-current="true"]');
      target?.focus?.({ preventScroll: true });
    }
    topRef.current?.scrollIntoView?.({ block: "start" });
  }, [today.top]);

  /** 목록이 길면 아래쪽 줄을 누를 때 작업판이 화면 위로 지나가 있다 — 회사 이름 줄을 보인다(좁은 화면은 위 효과가 한다). */
  const openRow = (customerKey: string) => {
    today.open(customerKey);
    if (!isNarrow()) panelRef.current?.querySelector?.<HTMLElement>("[data-guide-head]")?.scrollIntoView({ block: "nearest" });
  };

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

  const panelMarks = (): DocsMarking | undefined => {
    const controls = marks.controls(row?.customerKey ?? "", policyKey, afterMark(row?.customerKey ?? ""));
    if (!controls) return undefined;
    return {
      ...controls,
      mark: (...args: Parameters<DocsMarking["mark"]>) => {
        today.hold();
        controls.mark(...args);
      },
    };
  };

  const toRound = { label: BOARD_COPY.toRound, onClick: () => onViewChange("round") };

  /** 보는 정책의 실행 계획 — 서류처럼 저장한 표시를 얹는다. 못 읽었거나 기능이 없으면 null. */
  const planOf = (bucketKey: string): ActionPlanView | null => {
    const brief = briefs.briefOf(bucketKey);
    return row && brief && "view" in brief ? marks.planOf(row.customerKey, bucketKey, brief.view.plan ?? null, brief.since) : null;
  };

  const todayPane = () => {
    if (!list) {
      return today.error ? <GuideLoadFailed message={today.error} onRetry={today.retry} /> : <GuideLoading label={BOARD_COPY.loading} />;
    }
    if (list.dayOff) return <GuideEmpty title={BOARD_COPY.dayOff(dayName(list.nextListOn))} />;
    if (list.owners.length === 0) return <GuideEmpty title={BOARD_COPY.noCompanies} />;
    if (!list.ready) return <GuideEmpty title={BOARD_COPY.notYet} />;
    if (!row) {
      return (
        <GuideEmpty
          title={BOARD_COPY.nothing}
          note={list.round ? BOARD_COPY.nothingNote : undefined}
          action={list.round ? toRound : undefined}
        />
      );
    }
    return (
      <>
        {today.error && <GuideLoadFailed message={today.error} onRetry={today.retry} />}
        {allDone ? (
          <>
            <GuideEmpty
              icon={
                <GuideTile tone="green">
                  <Check size={20} aria-hidden />
                </GuideTile>
              }
              title={BOARD_COPY.allDone}
              note={BOARD_COPY.allDoneNote(dayName(list.nextListOn))}
              action={toRound}
            />
            {canProgress && <MissedCalls rows={list.rows.filter((r) => missedToday(r, list.dateKey))} onReopen={today.reopen} />}
          </>
        ) : (
          <div className="grid grid-cols-[320px_minmax(0,1fr)] items-start gap-4 max-[861px]:grid-cols-1">
            <GuideCompanyList
              rows={list.rows}
              dateKey={list.dateKey}
              late={list.round?.late ?? 0}
              current={row.customerKey}
              onPick={openRow}
              className={today.opened ? "max-[861px]:hidden" : ""}
            />
            <GuideCompanyPanel
              endpoints={endpoints}
              row={row}
              policyKey={policyKey}
              brief={policyKey ? briefs.briefOf(policyKey) : undefined}
              company={policyKey ? companyOf(policyKey) : null}
              plan={policyKey ? planOf(policyKey) : null}
              marks={panelMarks()}
              stamp={marks.stamp}
              onPlan={(next, since) => marks.putPlan(row.customerKey, policyKey, next, since)}
              onChoose={(bucketKey) => setChosen((current) => ({ ...current, [row.customerKey]: bucketKey }))}
              onRetryBrief={() => briefs.retry(policyKey)}
              onCopied={() => today.say(DOCS_COPY.copied)}
              onBack={today.back}
              onDetail={onDetail}
              panelRef={panelRef}
              className={today.opened ? "" : "max-[861px]:hidden"}
              result={{
                dateKey: list.dateKey,
                offDays: list.offDays,
                draft: today.draft,
                status: today.status ?? { ready: false, computed: null, canSave: false },
                saving: today.saving,
                error: today.saveError,
                onCloseError: today.closeSaveError,
                askCount,
                onAnswer: today.answer,
                onReason: today.reason,
                onMissed: today.toggleMissed,
                onDate: today.pickDate,
                onSave: today.save,
                reopened: today.reopened,
                onReopen: () => today.reopen(row.customerKey),
                onNext: next ? () => today.open(next) : undefined,
                canWrite: canProgress,
              }}
            />
          </div>
        )}
      </>
    );
  };

  // 작업판이 이미 알리는 고객사는 또 적지 않는다. 휴대폰에서 목록만 보일 때는 작업판이 가려져 있어 여기에 적는다.
  const shownKey = view === "today" && row && !allDone ? row.customerKey : "";
  const failBox = ([key, fail]: [string, GuideSaveFail]) => {
    if (key === shownKey && today.opened) return null;
    const gone = !!today.view && !today.view.rows.some((r) => r.customerKey === key);
    const act = () => {
      if (gone) return keep.clearSaveFail(key);
      if (view !== "today") onViewChange("today");
      today.open(key);
    };
    return (
      <StatusBox
        key={key}
        tone="error"
        title={fail.companyName}
        className={key === shownKey ? "min-[861px]:hidden" : undefined}
        actions={
          <button type="button" className={buttonClass("secondary", "sm", "max-[861px]:min-h-10")} onClick={act}>
            {gone ? COMMON_COPY.close : BOARD_COPY.openFailed}
          </button>
        }
      >
        {fail.text}
      </StatusBox>
    );
  };

  return (
    <div ref={topRef} data-guide-open={view === "today" && today.opened && row ? "" : undefined} className="flex min-w-0 flex-col gap-4 motion-reduce:[&_*]:transition-none">
      {Object.entries(keep.saveFails).map(failBox)}
      {keep.progressFails.map((fail) => (
        <StatusBox key={fail.customerKey} tone="warning" title={fail.companyName}>
          {BOARD_COPY.progressFailed(fail.titles.join(", "))}
        </StatusBox>
      ))}
      {view === "today" && todayPane()}
      {view === "round" && <GuideRoundTable endpoints={endpoints} scope={scope} owner={owner} revision={revision} onOwners={onOwners} />}
      {view === "docs" && (
        <GuideDocsTable endpoints={endpoints} scope={scope} owner={owner} revision={revision} onOwners={onOwners} marks={marks} afterMark={afterMark} />
      )}
      {view === "owners" && <GuideOwnersTable endpoints={endpoints} revision={revision} onOpenOwner={onOpenOwner} />}
      <DeadlineToast notice={today.notice} />
    </div>
  );
}
