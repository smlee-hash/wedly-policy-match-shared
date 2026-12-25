"use client";
// 「처음 맡은 사람에게 도움이 되나」(시안 perf-06) — 카드는 부르는 쪽이 두른다.
import { useId } from "react";
import type { NewcomerReport, Share } from "../../serve/policy-case/newcomer";
import { COPY, STAGE_LABEL } from "./copy";
import { BUTTON, HINT, HOLD, ROOT, SUB, Tile } from "./parts";
import { isObject, readKnowhow, useRead, type Shape } from "./use-knowhow";

export interface NewcomerEffectProps {
  endpoint: string;
}

// 숫자가 빠진 답을 그대로 그리면 「NaN%」나 「undefined건」이 보인다.
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isShare = (value: unknown) => isObject(value) && isNumber(value.count) && isNumber(value.of) && value.of > 0;
const isShares = (value: unknown) => value === null || (isObject(value) && isShare(value.newcomer) && isShare(value.others));
const isStage = (value: unknown) => typeof value === "string" && Object.hasOwn(STAGE_LABEL, value);
const isStep = (value: unknown) =>
  isObject(value) && isStage(value.from) && isStage(value.to) && isNumber(value.newcomer) && isNumber(value.others);
const isReport = (data: Shape) =>
  Array.isArray(data.speed) &&
  data.speed.every(isStep) &&
  isNumber(data.speedSkipped) &&
  isObject(data.used) &&
  isNumber(data.used.opened) &&
  isNumber(data.used.taken) &&
  isShares(data.applied) &&
  isShares(data.stuckAgain);
const readReport = (url: string) => readKnowhow<NewcomerReport>(url, isReport);

const LIST =
  "grid grid-cols-[160px_minmax(0,1fr)] gap-x-4 gap-y-2 max-[480px]:grid-cols-1 max-[480px]:gap-0 max-[480px]:[&>dd]:mb-2 max-[480px]:[&>dd:last-child]:mb-0";

const shareText = ({ count, of }: Share) => `${COPY.countOf(of, count)}(${Math.round((count / of) * 100)}%)`;
const sharesText = (shares: NewcomerReport["applied"]) =>
  shares ? COPY.sharePair(shareText(shares.newcomer), shareText(shares.others)) : COPY.newcomerFew;

function Report({ report }: { report: NewcomerReport }) {
  const { speed, speedSkipped, applied, stuckAgain, used } = report;
  return (
    <>
      <dl className={LIST}>
        <dt className={HINT}>{COPY.newcomerSpeed}</dt>
        <dd className="min-w-0">
          {speed.length === 0 ? (
            COPY.newcomerFew
          ) : (
            <>
              {speed.map((step) => (
                <p key={step.from}>{COPY.speedLine(STAGE_LABEL[step.from], STAGE_LABEL[step.to], step.newcomer, step.others)}</p>
              ))}
              <p className={HINT}>{speedSkipped > 0 ? `${COPY.speedNote} ${COPY.speedSkipped(speedSkipped)}` : COPY.speedNote}</p>
            </>
          )}
        </dd>
        <dt className={HINT}>{COPY.newcomerApplied}</dt>
        <dd className="min-w-0">{sharesText(applied)}</dd>
        <dt className={HINT}>{COPY.newcomerStuck}</dt>
        <dd className="min-w-0">{sharesText(stuckAgain)}</dd>
        <dt className={HINT}>{COPY.newcomerUse}</dt>
        <dd className="min-w-0 font-semibold">{COPY.newcomerUsed(used.opened, used.taken)}</dd>
      </dl>
      <p className={HINT}>{COPY.newcomerFoot}</p>
    </>
  );
}

export default function NewcomerEffect({ endpoint }: NewcomerEffectProps) {
  const { state, reload } = useRead(endpoint, readReport);
  const rootId = useId();
  if (state.status === "denied") return null;
  // 「다시 불러오기」는 누르면 사라진다. 상태가 바뀌어도 남는 이 구역이 초점을 맡는다.
  const retry = () => {
    document.getElementById(rootId)?.focus();
    reload();
  };
  return (
    <div id={rootId} tabIndex={-1} className={`${ROOT} ${HOLD}`}>
      <div className="flex items-center gap-3">
        <Tile icon="idea" tone="gold" />
        <div className="min-w-0">
          <h2 className="text-wedly-section font-semibold">{COPY.newcomerTitle}</h2>
          <p className={SUB}>{COPY.newcomerNote}</p>
        </div>
      </div>
      {state.status === "loading" && (
        <p role="status" className={SUB}>
          {COPY.newcomerLoading}
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className={SUB}>{COPY.newcomerError}</p>
          <button type="button" className={BUTTON} onClick={retry}>
            {COPY.retry}
          </button>
        </div>
      )}
      {state.status === "ready" && <Report report={state.data} />}
    </div>
  );
}
