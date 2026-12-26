"use client";
// 작업판의 「비슷한 사례와 자주 막히는 곳」(조각 C1, 없을 때는 C3).
import { useEffect, useId, useRef, useState } from "react";
import type { KnowhowForWork } from "../../serve/policy-case/answer";
import type { CaseView } from "../../serve/policy-case/types";
import { EmptyNotice, NearPart, NextAction, NotReady } from "./CaseStates";
import { COPY, KNOWHOW_ROW_NAME, STAGE_LABEL, stageKey, type ScreenStage } from "./copy";
import { BUTTON, CaseRow, GoLink, HINT, HOLD, PART, PARTS, ROOT, ROWS, StuckRow, SUB, Tag, isSolved, type CaseGo, type CaseLinks } from "./parts";
import { recordUse, type Knowhow } from "./use-knowhow";

type FillField = "solvedNote" | "memo";

export interface CaseHelpProps {
  knowhow: Knowhow<KnowhowForWork>;
  endpoint: string;
  customerKey: string;
  bucketKey: string;
  stage: ScreenStage;
  /** 접힌 줄이 펼쳐져 있는가 — 쓰임 기록에만 */
  open: boolean;
  /** 지금 붙일 수 있는 칸. 없으면 null 이고 「푼 방법 가져오기」가 안 보인다 */
  fillField: FillField | null;
  /** 붙이거나 뺐으면 true */
  onFill: (fill: { slot: "C1"; field: FillField; text: string; undo: boolean }) => boolean;
  links: CaseLinks;
  onGo: (go: CaseGo) => void;
}

/** `field` 는 `message` 가 말하는 칸, `filled` 는 지금 그 칸에 붙어 있는가. */
interface Held {
  field: FillField | null;
  filled: boolean;
  message: string;
}
const IDLE: Held = { field: null, filled: false, message: "" };

/** 「푼 방법 가져오기」 한 줄. 칸이 닫혀 있어도 누른 결과는 기억하고, 다른 칸이 열리면 처음으로 돌아간다. */
function Take({ solution, fillField, onFill, onTaken }: Pick<CaseHelpProps, "fillField" | "onFill"> & { solution: string; onTaken: () => void }) {
  const [held, setHeld] = useState(IDLE);
  const stale = held.field !== null && fillField !== null && held.field !== fillField;
  const shown = stale ? IDLE : held;
  useEffect(() => {
    if (stale) setHeld(IDLE);
  }, [stale]);
  if (!fillField) return null;

  const press = () => {
    const undo = shown.filled;
    const field = fillField;
    const box = field === "solvedNote" ? COPY.solvedBox : COPY.memoBox;
    const done = onFill({ slot: "C1", field, text: COPY.takenText(solution.trim()), undo });
    if (undo) setHeld({ field, filled: false, message: done ? COPY.removed(box) : COPY.removeFailed(box) });
    else {
      setHeld({ field, filled: done, message: done ? COPY.filled(box) : COPY.fillFailed(box) });
      if (done) onTaken();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={press}>
        {shown.filled ? COPY.undo : COPY.take}
      </button>
      <span role="status" className={`min-w-0 ${SUB}`}>
        {shown.message}
      </span>
    </div>
  );
}

export default function CaseHelp(props: CaseHelpProps) {
  const { knowhow, endpoint, customerKey, bucketKey, stage, open, fillField, onFill, links, onGo } = props;
  const { state } = knowhow;
  const rootId = useId();
  const data = state.status === "ready" ? state.data : null;
  const key = stageKey(stage);

  const same = data?.level === "same" ? data : null;
  const near = data?.level === "near" ? data : null;
  const count = same ? same.cases.length + same.others.length + same.more : 0;
  const listed = same ? same.cases.length + same.others.length : (near?.others.length ?? 0);
  const stuck = data && key ? data.warningsByStage[key].slice(0, 2) : [];
  const basis = stuck.find((warning) => warning.of !== undefined)?.of;
  const noStuckAnywhere = data ? Object.values(data.warningsByStage).every((warnings) => warnings.length === 0) : false;

  // 「봤다」는 받았을 때, 「펼쳤다」는 펼쳤을 때 — 고객 · 정책마다 한 번씩. 사례가 없어도 막히는 곳을 보였으면 센다.
  const showsAny = listed > 0 || stuck.length > 0;
  const sent = useRef(new Set<string>());
  useEffect(() => {
    if (!showsAny) return;
    for (const kind of open ? (["seen", "opened"] as const) : (["seen"] as const)) {
      const mark = JSON.stringify([kind, customerKey, bucketKey]);
      if (sent.current.has(mark)) continue;
      sent.current.add(mark);
      recordUse(endpoint, { kind, bucketKey, customerKey, stage: stageKey(stage) });
    }
  }, [showsAny, open, endpoint, customerKey, bucketKey, stage]);

  const rows = (items: CaseView[]) => (
    <ul className={ROWS}>
      {items.map((item) => (
        <CaseRow key={item.id} item={item} extra={item.same.length > 0 && <span className={SUB}>{COPY.samePoints(item.same)}</span>}>
          {isSolved(item.solution) && (
            <Take
              key={JSON.stringify([customerKey, bucketKey, stage, item.id])}
              solution={item.solution}
              fillField={fillField}
              onFill={onFill}
              onTaken={() => recordUse(endpoint, { kind: "taken", bucketKey, customerKey, stage: key, caseId: item.id })}
            />
          )}
        </CaseRow>
      ))}
    </ul>
  );

  // 「다시 불러오기」는 누르면 사라진다. 상태가 바뀌어도 남는 이 구역이 초점을 맡는다.
  const retry = () => {
    document.getElementById(rootId)?.focus();
    knowhow.reload();
  };

  return (
    <section id={rootId} tabIndex={-1} aria-label={KNOWHOW_ROW_NAME} aria-busy={state.status === "loading"} className={`${ROOT} ${HOLD}`}>
      {state.status !== "ready" ? (
        <NotReady status={state.status} reload={retry} bucket={bucketKey} links={links} onGo={onGo} />
      ) : (
        <>
          <div className={PARTS}>
            {key && stuck.length > 0 && (
              <div className={PART}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.stageStuck(STAGE_LABEL[key])}</h4>
                  {basis !== undefined && <span className={HINT}>{COPY.reviewBasis(basis)}</span>}
                </div>
                <ul className={ROWS}>
                  {stuck.map((warning) => (
                    <StuckRow
                      key={warning.kind}
                      label={warning.label}
                      detail={warning.count !== undefined && warning.of !== undefined ? COPY.countOf(warning.of, warning.count) : undefined}
                      solution={warning.solution}
                    />
                  ))}
                </ul>
              </div>
            )}
            {same && same.cases.length > 0 && (
              <div className={PART}>
                {count < 3 && noStuckAnywhere && <p className={HINT}>{COPY.fewHint}</p>}
                {/* 조각 C1 — 막히는 곳이 없으면 머리 없이 사례부터. 뒤에 다른 사례가 있으면 가르려고 남긴다. */}
                {(stuck.length > 0 || same.others.length > 0) && <h4 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.similarCount(same.cases.length)}</h4>}
                {rows(same.cases)}
              </div>
            )}
            {same && same.others.length > 0 && (
              <div className={PART}>
                {same.cases.length === 0 && count < 3 && noStuckAnywhere && <p className={HINT}>{COPY.fewHint}</p>}
                <h4 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.samePolicyOthers(same.others.length)}</h4>
                {rows(same.others)}
              </div>
            )}
          </div>
          {same && same.more > 0 && (
            <div className="flex flex-wrap border-t border-wedly-bd/60 pt-3">
              <GoLink go={{ slot: "C1", tab: "policy", bucket: bucketKey, open: "cases", href: links.cases }} onGo={onGo}>
                {COPY.moreCases(same.more)}
              </GoLink>
            </div>
          )}
          {count === 0 && <EmptyNotice />}
          {near && near.others.length > 0 && (
            <NearPart
              items={near.others}
              cut={near.more}
              extra={(item) => (
                <>
                  {item.policyTitle && <Tag>{item.policyTitle}</Tag>}
                  {item.same.length > 0 && <span className={SUB}>{COPY.samePoints(item.same)}</span>}
                </>
              )}
            />
          )}
          {count < 3 && <NextAction review={count === 0} bucket={bucketKey} links={links} onGo={onGo} />}
        </>
      )}
    </section>
  );
}
