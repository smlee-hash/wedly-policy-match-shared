"use client";

// 접힌 「안 맞는 정책 N건」 · 「안 맞는 고객사 N곳」 — AI 가 이미 가려 둔 결과라 할 일이 아니다. 이름과 까닭은 펼칠 때만 읽는다.
import { useEffect, useState } from "react";
import { inSide } from "../../serve/policy-work/side";
import type { NoFitRow, WorkData } from "../../serve/policy-work/types";
import { buttonClass } from "../policy-deadline/classes";
import { Fold } from "./case/Fold";
import type { WorkView } from "./screen-types";
import { readNoFits, type NoFitTarget } from "./work-api";
import type { WorkState } from "./work-state";

/** 정책 쪽은 고른 담당자의 고객사만 센다. */
export function noFitCount({ noFits }: Pick<WorkData, "noFits">, target: NoFitTarget, owner: WorkState["owner"]): number {
  if ("customer" in target) return noFits.companies[target.customer] ?? 0;
  return Object.entries(noFits.policies[target.bucket] ?? {}).reduce((sum, [name, count]) => (!owner || name === owner ? sum + count : sum), 0);
}

export function NoFitFold({ view, target }: { view: WorkView; target: NoFitTarget }) {
  const url = view.endpoints.noFits;
  const count = noFitCount(view.data, target, view.state.owner);
  if (!url || count === 0) return null;
  // 다른 고객사나 다른 정책으로 옮기면 접힌 채로 새로 시작한다.
  return <NoFitList key={"customer" in target ? target.customer : target.bucket} view={view} url={url} target={target} count={count} />;
}

function NoFitList({ view, url, target, count }: { view: WorkView; url: string; target: NoFitTarget; count: number }) {
  const { owner, side } = view.state;
  const { readAt } = view.data;
  const scope = view.viewer.manager ? "all" : "mine";
  const byCustomer = "customer" in target;
  const id = byCustomer ? target.customer : target.bucket;
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NoFitRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    readNoFits(url, byCustomer ? { customer: id } : { bucket: id }, scope, abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return;
        setProblem(null);
        setRows(found);
      },
      (error: Error) => {
        if (!abort.signal.aborted) setProblem(error.message);
      },
    );
    return () => abort.abort();
    // 화면이 새로 읽히면(`readAt`) 제목의 수와 어긋나지 않게 목록도 다시 읽는다.
  }, [open, url, byCustomer, id, scope, readAt, tick]);

  const shown = rows?.filter((row) => byCustomer || (owner ? row.owner === owner : inSide(side, row.owner)));
  return (
    <div data-nofit>
      <Fold title={byCustomer ? `안 맞는 정책 ${count}건` : `안 맞는 고객사 ${count}곳`} open={open} onToggle={() => setOpen(!open)}>
        <div className="px-4 pb-4">
          {problem !== null ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-wedly-sub text-wedly-t2">
              <span className="min-w-0 break-keep">{problem}</span>
              <button
                type="button"
                onClick={() => {
                  setProblem(null);
                  setTick(tick + 1);
                }}
                className={buttonClass("secondary", "xs", "max-[861px]:min-h-11")}
              >
                다시 불러오기
              </button>
            </div>
          ) : !shown ? (
            <p role="status" className="text-wedly-sub text-wedly-t2">
              불러오는 중입니다.
            </p>
          ) : shown.length === 0 ? (
            <p className="break-keep text-wedly-sub text-wedly-t2">그사이 목록이 바뀌었습니다. 화면을 다시 불러와 주세요.</p>
          ) : (
            <ul className="divide-y divide-wedly-bg-gray">
              {shown.map((row) => (
                <li key={`${row.customerKey}|${row.bucketKey}`} className="grid gap-0.5 py-2">
                  <span className="min-w-0 break-keep text-wedly-sub text-wedly-t1">{byCustomer ? row.title : row.companyName}</span>
                  <span className="min-w-0 break-keep text-wedly-tablehead text-wedly-t2">{row.why ?? "까닭을 아직 불러오지 못했습니다."}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Fold>
    </div>
  );
}
