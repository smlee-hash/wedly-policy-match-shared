"use client";

// 정책 상세의 두 칸(NO.1061) — 「고객이 준비할 것」「컨설턴트가 준비할 것」. 오늘 안내 탭과 정책별 고객사·연락 기록이 함께 쓴다.
import { useState } from "react";
import type { ActionPlanView } from "../../engine/action-plan";
import type { BriefCompanyDocs, BriefDocsFrom } from "../../serve/policy-deadline/brief-types";
import { ActionColumn, HaveFold } from "./ActionRows";
import { AskAllButton, DocsDueLine, DocsListError } from "./DocsBits";
import { FOCUS } from "./GuideStates";
import { DocsSourceNote } from "./PolicyBriefCard";
import { actionColumns, copyText } from "./action-view";
import { buttonClass } from "./classes";
import type { DeadlineEndpoints } from "./endpoints";
import { ACTION_COPY, DOCS_COPY, FILES_COPY, STEP_COPY } from "./guide-copy";
import type { DocsMarking } from "./useDocMarks";
import { usePlanSync } from "./usePlanSync";

const BUTTON = "min-h-10";

export interface ActionBoardProps {
  endpoints: DeadlineEndpoints;
  customerKey: string;
  companyName: string;
  bucketKey: string;
  policyTitle: string;
  docsFrom?: BriefDocsFrom;
  /** 저장한 표시가 얹힌 업체 자료. 못 읽었으면 null. */
  docs: BriefCompanyDocs | null;
  /** 저장한 표시가 얹힌 실행 계획. null = 이 앱에 그 기능이 없다(맞춤 할 일 자리를 그리지 않는다). */
  plan: ActionPlanView | null;
  /** 오늘 안내의 작업판에서는 고른 단계의 한쪽만 상자 없이 보인다. 없으면 두 칸을 함께 보인다. */
  side?: "client" | "consultant";
  marks?: DocsMarking;
  stamp: () => number;
  onPlan: (plan: ActionPlanView, since: number) => void;
  /** 없으면 복사했다는 말을 그 자리에서 한다. */
  onCopied?: () => void;
}

/** 복사 단추 — 서류와 고객 할 일을 함께. 복사할 것이 없으면 그리지 않는다. */
function CopyButton({ text, onCopied }: { text: string; onCopied?: () => void }) {
  const [result, setResult] = useState<"" | "done" | "failed">("");
  if (!text) return null;
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setResult("failed");
    navigator.clipboard.writeText(text).then(
      () => {
        setResult(onCopied ? "" : "done");
        onCopied?.();
      },
      () => setResult("failed"),
    );
  };
  return (
    <>
      <button type="button" className={buttonClass("secondary", "sm", BUTTON)} onClick={copy}>
        {DOCS_COPY.copy}
      </button>
      {result === "done" && (
        <span role="status" className="min-w-0 text-wedly-hint text-wedly-t2">
          {DOCS_COPY.copied}
        </span>
      )}
      {result === "failed" && (
        <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
          {DOCS_COPY.copyFailed}
        </span>
      )}
    </>
  );
}

/** 맞춤 할 일의 상태 한 줄 — 만드는 중 · 다시 읽기 · 만들기. 다 됐거나(ready) 볼 수 없으면(hidden) 아무 말도 없다. */
function PlanLine({ sync, state, canMake }: { sync: ReturnType<typeof usePlanSync>; state: ActionPlanView["state"] | undefined; canMake: boolean }) {
  if (state === "making") {
    return sync.polling ? (
      <p role="status" className="text-wedly-sub text-wedly-t2">
        {ACTION_COPY.making}
      </p>
    ) : (
      <button type="button" className={buttonClass("secondary", "sm", `${BUTTON} self-start`)} disabled={sync.busy} onClick={sync.reread}>
        {ACTION_COPY.reread}
      </button>
    );
  }
  if (!canMake || (state !== "none" && state !== "failed")) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass("secondary", "sm", `${BUTTON} ${FOCUS}`)} disabled={sync.busy} onClick={sync.make}>
        {ACTION_COPY.make}
      </button>
      {sync.error && (
        <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
          {sync.error}
        </span>
      )}
    </div>
  );
}

export default function ActionBoard(props: ActionBoardProps) {
  const { endpoints, customerKey, companyName, bucketKey, policyTitle, docsFrom, docs, plan, side, marks, stamp, onPlan, onCopied } = props;
  const sync = usePlanSync({ endpoints, customerKey, bucketKey, state: plan?.state, stamp, onPlan });
  const items = docs?.items ?? [];
  const known = docs?.files === "ok";
  const columns = actionColumns(items, plan);
  // 공고 안내 줄은 체크할 수 없다 — 그런 줄뿐이면 체크하라고 하지 않는다.
  const canTick = !!marks && columns.consultant.some((row) => row.kind === "todo" || row.item.state !== "notice");
  const settled = !!docs && plan?.state !== "making";
  const copy = copyText(docs, companyName, policyTitle, plan);
  const due = docs && docs.ready.total > 0 ? docs.ready : null;
  const client = (
    <ActionColumn
      label={ACTION_COPY.clientColumn}
      title={side && marks ? STEP_COPY.leads[2] : STEP_COPY.client}
      rows={columns.client}
      names={{ docs: ACTION_COPY.groups.clientDocs, todos: ACTION_COPY.groups.clientTodos }}
      known={known}
      settled={settled}
      marks={marks}
      due={due && <DocsDueLine summary={due} />}
      actions={
        copy && (
          <>
            <CopyButton text={copy} onCopied={onCopied} />
            {marks && <AskAllButton items={items} marks={marks} />}
            {marks && <DocsListError message={marks.listError} />}
          </>
        )
      }
      foot={
        <>
          {!docs && <p className="text-wedly-sub text-wedly-t2">{DOCS_COPY.unknownCompany}</p>}
          {docs && docs.files !== "ok" && <p className="text-wedly-sub text-wedly-t1">{FILES_COPY[docs.files]}</p>}
          {docs && items.length === 0 && docsFrom !== "none-needed" && <p className="text-wedly-sub text-wedly-t2">{DOCS_COPY.noDocs}</p>}
          <HaveFold items={columns.have} known={known} marks={marks} />
          {docsFrom && <DocsSourceNote from={docsFrom} />}
          {docs && docs.unknownFiles > 0 && <p className="text-wedly-hint text-wedly-t2">{DOCS_COPY.unknownFiles(docs.unknownFiles)}</p>}
        </>
      }
    />
  );
  const consultant = (
    <ActionColumn
      label={ACTION_COPY.consultantColumn}
      title={side ? (canTick ? STEP_COPY.leads[3] : STEP_COPY.lookOnly) : STEP_COPY.mine}
      rows={columns.consultant}
      names={{ docs: ACTION_COPY.groups.mineDocs, todos: ACTION_COPY.groups.mineTodos }}
      known={known}
      settled={settled}
      marks={marks}
      foot={<PlanLine sync={sync} state={plan?.state} canMake={!!marks} />}
    />
  );
  return (
    <section aria-label={ACTION_COPY.boardLabel(companyName)} className="@container min-w-0 text-left break-keep">
      {side ? (
        side === "client" ? client : consultant
      ) : (
        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-6 min-[861px]:@xl:grid-cols-2">
          {client}
          {consultant}
        </div>
      )}
    </section>
  );
}
