"use client";
// 정책 탭의 「이 정책 노하우」(조각 C2, 자료가 없거나 못 읽으면 C3).
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { KnowhowForPolicy } from "../../serve/policy-case/answer";
import type { TipView } from "../../serve/policy-case/tips";
import { EmptyNotice, NearPart, NotReady } from "./CaseStates";
import { COPY, INDUSTRY_LABEL, RESULT_LABEL, STAGE_LABEL } from "./copy";
import { BUTTON, CaseRow, FOCUS, GoLink, HINT, HOLD, KV, LINK, PART, PARTS, ROOT, ROWS, StatusChip, StuckRow, SUB, Tag, Tile, kstDay, type CaseGo, type CaseLinks } from "./parts";
import Proposals from "./Proposals";
import { recordUse, sendKnowhow, type usePolicyKnowhow } from "./use-knowhow";

export interface PolicyKnowhowProps {
  knowhow: ReturnType<typeof usePolicyKnowhow>;
  endpoint: string;
  bucketKey: string;
  /** 「사례 더 보기」로 들어왔으면 true — 사례를 펼친 채 시작 */
  openCases?: boolean;
  links: CaseLinks;
  onGo: (go: CaseGo) => void;
}

type BodyProps = PolicyKnowhowProps & { data: KnowhowForPolicy };

/** 요령 — 누가 눌렀는지에 따라 단추와 안내 글이 다르다(c2-04 · 05). */
function Tips({ data, endpoint, reload }: { data: KnowhowForPolicy; endpoint: string; reload: () => void }) {
  const uid = useId();
  const [changed, setChanged] = useState<Record<string, TipView>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const sending = useRef(new Set<string>());

  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);

  if (data.tips.length === 0) return null;
  // 방금 누른 결과는 다시 읽은 답이 따라올 때까지 앞세운다.
  const tips = data.tips.slice(0, 5).map((tip) => (changed[tip.id] && changed[tip.id].version > tip.version ? changed[tip.id] : tip));

  const press = async (tip: TipView) => {
    if (sending.current.has(tip.id)) return;
    sending.current.add(tip.id);
    setBusy((prev) => ({ ...prev, [tip.id]: true }));
    setErrors((prev) => ({ ...prev, [tip.id]: "" }));
    const body =
      tip.status === "ok" ? { action: "flag", tipId: tip.id, version: tip.version } : { action: "unflag", tipId: tip.id };
    const reply = await sendKnowhow<{ tip: TipView }>(endpoint, body);
    sending.current.delete(tip.id);
    setBusy((prev) => ({ ...prev, [tip.id]: false }));
    if (reply.ok) {
      setChanged((prev) => ({ ...prev, [tip.id]: reply.data.tip }));
      // 남이 먼저 누른 것이면 「되돌리기」가 없다. 그때는 그 줄이 초점을 받는다.
      const next = reply.data.tip;
      setFocus({ id: next.status === "recheck" && !next.flaggedByMe ? `${uid}-${tip.id}-row` : `${uid}-${tip.id}` });
      reload();
    } else {
      setErrors((prev) => ({ ...prev, [tip.id]: reply.message }));
      if (reply.conflict) reload();
    }
  };

  return (
    <div className={PART}>
      <h3 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.tipsTitle}</h3>
      <ul className={ROWS}>
        {tips.map((tip) => {
          const recheck = tip.status === "recheck";
          const since = tip.flaggedAt ? kstDay(tip.flaggedAt) : "";
          return (
            <li key={tip.id} id={`${uid}-${tip.id}-row`} tabIndex={-1} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 max-[480px]:grid-cols-1 focus-visible:rounded-wedly-input ${FOCUS}`}>
              <p className="min-w-0">{tip.text}</p>
              <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1">
                <StatusChip status={tip.status} />
                {recheck && (
                  <span role="status" className={HINT}>
                    {tip.flaggedByMe || !since ? COPY.lookingAgain : `${COPY.lookingAgain} · ${COPY.since(since)}`}
                  </span>
                )}
                {(!recheck || tip.flaggedByMe) && (
                  <button type="button" id={`${uid}-${tip.id}`} className={LINK} disabled={Boolean(busy[tip.id])} onClick={() => void press(tip)}>
                    {recheck ? COPY.undo : COPY.flag}
                  </button>
                )}
                <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
                  {errors[tip.id] ?? ""}
                </span>
              </div>
              {recheck && <p className={`col-span-full ${SUB}`}>{data.proposals !== undefined ? COPY.waitManager : COPY.waitMember}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Results({ data }: { data: KnowhowForPolicy }) {
  const { counts, rejectKinds, rejectUnknown } = data;
  if (!counts) return null;
  const reasons = rejectKinds.map((kind) => COPY.reason(kind.label, kind.count));
  if (rejectUnknown > 0) reasons.push(COPY.unknownReason(rejectUnknown));
  const rows = [
    ["approved", RESULT_LABEL.approved, COPY.count(counts.approved)],
    ["rejected", RESULT_LABEL.rejected, `${COPY.count(counts.rejected)}${reasons.length ? `. ${reasons.join(", ")}` : ""}`],
    ["dropped", RESULT_LABEL.dropped, COPY.count(counts.dropped)],
    ["excluded", RESULT_LABEL.excluded, COPY.count(counts.excluded)],
  ];
  return (
    <div className={PART}>
      <h3 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.resultsTitle(counts.closed)}</h3>
      <dl className={KV}>
        {rows.map(([key, label, value]) => (
          <Fragment key={key}>
            <dt className={HINT}>{label}</dt>
            <dd className={key === "approved" ? "min-w-0 font-semibold" : "min-w-0"}>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

/** 사례 — 3건부터 접어 두고, 1~2건은 바로 보인다. */
function Cases({ data, knowhow, endpoint, bucketKey, openCases }: BodyProps) {
  const uid = useId();
  const { total, cases } = data;
  const [shown, setShown] = useState(Boolean(openCases));
  useEffect(() => {
    if (openCases) setShown(true);
  }, [openCases]);

  const opened = useRef(false);
  const seeing = total >= 3 && shown && cases.length > 0;
  useEffect(() => {
    if (!seeing || opened.current) return;
    opened.current = true;
    recordUse(endpoint, { kind: "opened", bucketKey });
  }, [seeing, endpoint, bucketKey]);

  // 「더 보기」 단추는 읽는 동안 잠긴다. 끝나면 새로 붙은 첫 사례로, 안 늘었으면 단추로 초점을 돌려준다.
  const pressed = useRef<number | null>(null);
  const moreId = `${uid}-more`;
  const { moreBusy, more } = knowhow;
  const wasBusy = useRef(false);
  useEffect(() => {
    const before = pressed.current;
    const ended = wasBusy.current && !moreBusy;
    wasBusy.current = moreBusy;
    if (before === null || !ended) return;
    pressed.current = null;
    // 기다리는 동안 다른 칸으로 옮겨 갔으면 빼앗지 않는다.
    const at = document.activeElement;
    if (at && at !== document.body && at.id !== moreId) return;
    const target = cases.length > before ? `${uid}-${cases[before].id}` : cases.length < total ? moreId : `${uid}-${cases[cases.length - 1]?.id}`;
    document.getElementById(target)?.focus();
  }, [moreBusy, cases, total, uid, moreId]);

  if (total === 0) return null;
  const list = (
    <ul className={ROWS}>
      {cases.map((item) => (
        <CaseRow key={item.id} id={`${uid}-${item.id}`} item={item} extra={item.bands.industry && <span className={SUB}>{INDUSTRY_LABEL[item.bands.industry]}</span>} />
      ))}
    </ul>
  );
  if (total < 3) {
    return (
      <div className={PART}>
        {data.blockers === null && <p className={HINT}>{COPY.fewHint}</p>}
        {list}
      </div>
    );
  }
  return (
    <div className={PART}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.casesTitle(total)}</h3>
          <p className={SUB}>{COPY.casesNote(data.counts ? data.counts.closed : null)}</p>
        </div>
        <button type="button" className={BUTTON} aria-expanded={shown} aria-controls={`${uid}-cases`} onClick={() => setShown(!shown)}>
          {shown ? COPY.hideCases : COPY.showCases}
        </button>
      </div>
      <div id={`${uid}-cases`} hidden={!shown}>
        {list}
        {cases.length < total && (
          <div className="flex flex-wrap items-center gap-2 pt-3">
            <button
              type="button"
              id={moreId}
              className={BUTTON}
              disabled={moreBusy}
              onClick={() => {
                pressed.current = cases.length;
                more();
              }}
            >
              {COPY.moreCases(total - cases.length)}
            </button>
            <span role="alert" className={SUB}>
              {knowhow.moreFailed && COPY.moreFailed}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Body(props: BodyProps) {
  const { data, knowhow, endpoint, bucketKey, links, onGo } = props;
  const { head, counts, blockers, total, others, othersMore } = data;
  const checked = head.checkedAt ? COPY.checked(kstDay(head.checkedAt), head.checkedByName) : "";
  const basis = [
    head.cases !== null && head.cases !== undefined ? COPY.closedBasis(head.cases) : "",
    head.updatedAt ? COPY.updated(kstDay(head.updatedAt)) : "",
    checked,
  ].filter(Boolean);
  const review = total === 0 && links.noReview !== null;

  return (
    <>
      <div className="flex items-center gap-3">
        <Tile icon="idea" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-wedly-section font-semibold">{COPY.knowhowTitle}</h2>
          {basis.length > 0 && <p className={HINT}>{basis.join(" · ")}</p>}
        </div>
      </div>
      <div className={PARTS}>
        {data.proposals !== undefined && (
          <Proposals proposals={data.proposals} endpoint={endpoint} bucketKey={bucketKey} reload={knowhow.reload} />
        )}
        {blockers && blockers.length > 0 && (
          <div className={PART}>
            <h3 className="text-wedly-sub font-semibold text-wedly-t2">{COPY.stuck}</h3>
            <ul className={ROWS}>
              {blockers.slice(0, 3).map((blocker) => (
                <StuckRow
                  key={blocker.kind}
                  label={blocker.label}
                  detail={[
                    blocker.count !== undefined && counts ? COPY.countOf(counts.reviewed, blocker.count) : "",
                    blocker.stages.length ? COPY.mainStages(blocker.stages.map((stage) => STAGE_LABEL[stage])) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  solution={blocker.solutions[0]?.text}
                />
              ))}
            </ul>
          </div>
        )}
        <Tips data={data} endpoint={endpoint} reload={knowhow.reload} />
        <Results data={data} />
        <Cases {...props} />
      </div>
      {total === 0 && <EmptyNotice />}
      {total === 0 && others.length > 0 && (
        <NearPart
          underTitle
          items={others}
          cut={othersMore}
          extra={(item) => (
            <>
              {item.policyTitle && <Tag>{item.policyTitle}</Tag>}
              {item.bands.industry && <span className={SUB}>{INDUSTRY_LABEL[item.bands.industry]}</span>}
            </>
          )}
        />
      )}
      {review ? (
        <div className="flex flex-wrap">
          <GoLink go={{ slot: "C3", tab: "policy", bucket: bucketKey, filter: "no-review", href: links.noReview ?? "" }} onGo={onGo}>
            {COPY.leaveReview}
          </GoLink>
        </div>
      ) : (
        links.doc !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-wedly-bd pt-4">
            <p className={SUB}>{COPY.readFirst}</p>
            <GoLink go={{ slot: "C2", tab: "doc", bucket: bucketKey, href: links.doc }} onGo={onGo}>
              {COPY.openDoc}
            </GoLink>
          </div>
        )
      )}
    </>
  );
}

export default function PolicyKnowhow(props: PolicyKnowhowProps) {
  const { knowhow, bucketKey, links, onGo } = props;
  const { state } = knowhow;
  const rootId = useId();
  // 「다시 불러오기」는 누르면 사라진다. 상태가 바뀌어도 남는 이 구역이 초점을 맡는다.
  const retry = () => {
    document.getElementById(rootId)?.focus();
    knowhow.reload();
  };
  return (
    <section id={rootId} tabIndex={-1} aria-label={COPY.knowhowTitle} aria-busy={state.status === "loading"} className={`${ROOT} ${HOLD}`}>
      {state.status === "ready" ? (
        <Body key={bucketKey} {...props} data={state.data} />
      ) : (
        <NotReady underTitle status={state.status} reload={retry} bucket={bucketKey} links={links} onGo={onGo} />
      )}
    </section>
  );
}
