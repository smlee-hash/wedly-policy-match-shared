"use client";
// 새 제안(조각 C2 의 관리 상자) — 한 번에 한 건. 끝낸 것은 한 줄로 줄고 「되돌리기」가 남는다.
import { useEffect, useId, useRef, useState } from "react";
import type { FitProposal } from "../../serve/policy-case/fit-check";
import type { CaseProposal, TipProposal } from "../../serve/policy-case/tips";
import { COPY, INDUSTRY_LABEL, RESULT_LABEL, TEXT_MAX } from "./copy";
import { BUTTON, FOCUS, HINT, KV, PART, ROWS, SUB, Tag } from "./parts";
import { sendKnowhow } from "./use-knowhow";

type Proposal = TipProposal | CaseProposal | FitProposal;
/** 끝낸 제안은 답에서 빠지므로 여기서 기억한다. `version` 은 서버가 돌려준 값. */
interface Done {
  proposal: Proposal;
  version: number;
  message: string;
}
interface Restored {
  proposal: Proposal;
  /** 다른 사람이 먼저 끝냈다고 들은 때의 답. 다시 읽은 답이 오면 그 답을 따른다. */
  refused?: Proposal[];
}
type Drafts = Record<string, string>;

const keyOf = (proposal: Proposal) => `${proposal.kind}:${proposal.id}`;
const without = <T,>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

const INPUT = `w-full min-h-16 resize-y rounded-wedly-input border border-wedly-bd bg-white px-2.5 py-2 text-wedly-sub max-[861px]:text-[16px] ${FOCUS}`;

/** 적는 칸 — 열쇠(몸통의 칸 이름)·칸 이름·서버가 준 글. */
function fieldsOf(proposal: Proposal) {
  if (proposal.kind === "fit") return [];
  if (proposal.kind === "tip") {
    return [{ name: "text", label: proposal.tipId ? COPY.nextText : COPY.newText, original: proposal.next }];
  }
  return [
    { name: "blocker", label: COPY.blocker, original: proposal.blocker },
    { name: "solution", label: COPY.solution, original: proposal.solution },
  ];
}

function messageOf(proposal: Proposal, action: "apply" | "drop"): string {
  const applied = action === "apply";
  if (proposal.kind === "fit") return applied ? COPY.fitApplied : COPY.fitDropped;
  if (proposal.kind === "case") {
    if (proposal.isShared) return applied ? COPY.sharedApplied : COPY.sharedDropped;
    return applied ? COPY.caseApplied : COPY.caseDropped;
  }
  if (proposal.tipId) return applied ? COPY.fixTipApplied : COPY.fixTipDropped;
  return applied ? COPY.newTipApplied : COPY.newTipDropped;
}

/** 판정 점검 한 문장. 자세한 이유가 하나도 없으면 괄호째 뺀다. */
function fitText(proposal: FitProposal): string {
  if (proposal.rule === "heavy") return COPY.fitHeavy(proposal.item, proposal.total);
  const details = proposal.details.map((detail) => COPY.reason(detail.label, detail.count));
  if (details.length > 0 && proposal.unknown > 0) details.push(COPY.fitNoDetail(proposal.unknown));
  return COPY.fitMissing(proposal.total, proposal.count, details.join(", "));
}

interface Props {
  proposals: Proposal[];
  endpoint: string;
  /** 판정 점검은 저장된 줄이 없을 수 있어 어느 정책인지 함께 보낸다 */
  bucketKey: string;
  reload: () => void;
}

export default function Proposals({ proposals, endpoint, bucketKey, reload }: Props) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [done, setDone] = useState<Record<string, Done>>({});
  // 되돌린 제안 — 같거나 더 새 판이 답에 실릴 때까지 이것을 보인다. 늦게 온 옛 답에는 없을 수 있다.
  const [restored, setRestored] = useState<Record<string, Restored>>({});
  // 방금 되돌린 것 — 한 번에 하나만 보이므로 이것이 먼저다.
  const [first, setFirst] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [errors, setErrors] = useState<Drafts>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const sending = useRef(new Set<string>());

  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);

  // 저장한 뒤의 판으로 다시 온 제안은 새 차례다 — 옛 끝낸 줄과 적던 글을 버린다.
  // 판정 점검은 저장된 줄이 그대로인 채 건수만 늘어 다시 오므로 같은 판도 새 차례다. 저장하기 전에 읽은 옛 답은 판이 더 낮다.
  useEffect(() => {
    const again = proposals.filter((proposal) => proposal.version >= (done[keyOf(proposal)]?.version ?? Infinity)).map(keyOf);
    if (again.length === 0) return;
    setDone((prev) => again.reduce<Record<string, Done>>(without, prev));
    setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([name]) => !again.some((key) => name.startsWith(`${key}:`)))));
  }, [proposals, done]);

  // 되돌린 제안이 답에 실렸으면 이제 답을 따른다. 남겨 두면 뒤에 빠진 제안이 다시 보인다.
  useEffect(() => {
    const caught = proposals.filter((proposal) => proposal.version >= (restored[keyOf(proposal)]?.proposal.version ?? Infinity)).map(keyOf);
    if (caught.length > 0) setRestored((prev) => caught.reduce<Record<string, Restored>>(without, prev));
  }, [proposals, restored]);

  const live = new Map(proposals.map((proposal) => [keyOf(proposal), proposal]));
  const keys = [...new Set([...order, ...proposals.map(keyOf)])];
  const idOf = (key: string, part: string) => `${uid}-${part}-${key}`;

  const waiting: string[] = [];
  const all: { key: string; done?: Done; proposal?: Proposal }[] = [];
  for (const key of keys) {
    const finished = done[key];
    const fresh = live.get(key);
    // 저장한 뒤의 판으로 다시 왔으면 다시 정해야 한다.
    if (finished && !(fresh && fresh.version >= finished.version)) {
      all.push({ key, done: finished });
      continue;
    }
    const kept = restored[key];
    const holds = kept && (!kept.refused || kept.refused === proposals) && !(fresh && fresh.version >= kept.proposal.version);
    const proposal = holds ? kept.proposal : fresh;
    if (!proposal) continue;
    all.push({ key, proposal });
    waiting.push(key);
  }
  const left = waiting.length;
  const current = first !== null && waiting.includes(first) ? first : waiting[0];
  const rows = all.filter((row) => row.done || row.key === current);
  if (rows.length === 0) return null;

  const draftKey = (key: string, name: string) => `${key}:${name}`;
  const bucketOf = (kind: Proposal["kind"]) => (kind === "fit" ? { bucket: bucketKey } : {});
  const setError = (key: string, message: string) => setErrors((prev) => ({ ...prev, [key]: message }));

  const send = async (key: string, body: object) => {
    sending.current.add(key);
    setBusy((prev) => ({ ...prev, [key]: true }));
    setOrder((prev) => [...new Set([...prev, ...keys])]);
    setError(key, "");
    const reply = await sendKnowhow<{ version: number }>(endpoint, body);
    sending.current.delete(key);
    setBusy((prev) => ({ ...prev, [key]: false }));
    if (!reply.ok) {
      setError(key, reply.message);
      if (reply.conflict) {
        setRestored((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], refused: proposals } } : prev));
        reload();
      }
    }
    return reply;
  };

  const decide = async (key: string, proposal: Proposal, action: "apply" | "drop") => {
    if (sending.current.has(key)) return;
    const texts: Record<string, string> = {};
    if (action === "apply") {
      const fields = fieldsOf(proposal).map((field) => ({ ...field, value: tidy(drafts[draftKey(key, field.name)] ?? field.original) }));
      const wrong = fields.find((field) => field.value === "") ?? fields.find((field) => field.value.length > TEXT_MAX);
      if (wrong) {
        setError(key, wrong.value === "" ? COPY.emptyField(wrong.label) : COPY.longField(wrong.label, wrong.value.length));
        setFocus({ id: idOf(key, wrong.name) });
        return;
      }
      for (const field of fields) texts[field.name] = field.value;
    }
    const { kind, id, version } = proposal;
    const reply = await send(key, { action, kind, id, version, ...bucketOf(kind), ...texts });
    if (!reply.ok) return;
    setDone((prev) => ({ ...prev, [key]: { proposal, version: reply.data.version, message: messageOf(proposal, action) } }));
    setRestored((prev) => without(prev, key));
    setFirst(null);
    setFocus({ id: idOf(key, "undo") });
    reload();
  };

  const undo = async (key: string, finished: Done) => {
    if (sending.current.has(key)) return;
    const { kind, id } = finished.proposal;
    const reply = await send(key, { action: "undo", kind, id, version: finished.version, ...bucketOf(kind) });
    if (!reply.ok) return;
    setDone((prev) => without(prev, key));
    setRestored((prev) => ({ ...prev, [key]: { proposal: { ...finished.proposal, version: reply.data.version } } }));
    setFirst(key);
    setFocus({ id: idOf(key, "apply") });
    reload();
  };

  const alert = (key: string) => (
    <span role="alert" className="min-w-0 text-wedly-hint text-wedly-red-ink">
      {errors[key] ?? ""}
    </span>
  );

  const editor = (key: string, field: { name: string; label: string; original: string }) => (
    <div key={field.name} className="flex min-w-0 flex-col gap-1">
      <label htmlFor={idOf(key, field.name)} className={HINT}>
        {field.label}
      </label>
      <textarea
        id={idOf(key, field.name)}
        rows={2}
        className={INPUT}
        value={drafts[draftKey(key, field.name)] ?? field.original}
        onChange={(event) => {
          const value = event.target.value;
          setDrafts((prev) => ({ ...prev, [draftKey(key, field.name)]: value }));
        }}
      />
    </div>
  );

  const buttons = (key: string, proposal: Proposal) => (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        id={idOf(key, "apply")}
        className={BUTTON}
        disabled={Boolean(busy[key])}
        onClick={() => void decide(key, proposal, "apply")}
      >
        {proposal.kind === "fit" ? COPY.fitAccept : COPY.apply}
      </button>
      <button type="button" className={BUTTON} disabled={Boolean(busy[key])} onClick={() => void decide(key, proposal, "drop")}>
        {proposal.kind === "fit" ? COPY.fitDrop : COPY.drop}
      </button>
      {alert(key)}
    </div>
  );

  const tipRow = (key: string, tip: TipProposal) => {
    const sources = [
      tip.basis?.cases ? COPY.basisCases(tip.basis.cases) : "",
      tip.basis?.flags ? COPY.basisFlags(tip.basis.flags) : "",
    ].filter(Boolean);
    return (
      <li key={key} className={PART}>
        <div className="flex flex-wrap items-center gap-2">
          <Tag>{tip.tipId ? COPY.fixTip : COPY.newTip}</Tag>
          {left > 1 && <span className={SUB}>{COPY.oneAtATime}</span>}
        </div>
        {(sources.length > 0 || Boolean(tip.tipId && tip.now)) && (
          <dl className={KV}>
            {sources.length > 0 && (
              <>
                <dt className={HINT}>{COPY.basis}</dt>
                <dd className="min-w-0 font-semibold">{sources.join(" · ")}</dd>
              </>
            )}
            {tip.tipId && tip.now && (
              <>
                <dt className={HINT}>{COPY.nowText}</dt>
                <dd className="min-w-0">{tip.now}</dd>
              </>
            )}
          </dl>
        )}
        {fieldsOf(tip).map((field) => editor(key, field))}
        <p className={SUB}>{tip.tipId ? COPY.fixTipNote : COPY.newTipNote}</p>
        {buttons(key, tip)}
      </li>
    );
  };

  const caseRow = (key: string, item: CaseProposal) => {
    const raw = [item.raw.blocker, item.raw.solution].filter(Boolean).join(" ");
    const about = [RESULT_LABEL[item.result], item.bands.industry && INDUSTRY_LABEL[item.bands.industry]].filter(Boolean).join(" · ");
    return (
      <li key={key} className={PART}>
        <div className="flex flex-wrap items-center gap-2">
          <Tag>{COPY.newCase}</Tag>
          <span className={SUB}>{about}</span>
          {left > 1 && <span className={SUB}>{COPY.oneAtATime}</span>}
        </div>
        {raw && (
          <dl className={KV}>
            <dt className={HINT}>{COPY.rawText}</dt>
            <dd className="min-w-0">{raw}</dd>
          </dl>
        )}
        {fieldsOf(item).map((field) => editor(key, field))}
        <p className={SUB}>{COPY.caseNote}</p>
        {buttons(key, item)}
      </li>
    );
  };

  const fitRow = (key: string, item: FitProposal) => (
    <li key={key} className={PART}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag>{COPY.fitCheck}</Tag>
        {left > 1 && <span className={SUB}>{COPY.oneAtATime}</span>}
      </div>
      <p className="min-w-0">{fitText(item)}</p>
      <p className={SUB}>{COPY.fitNote}</p>
      {buttons(key, item)}
    </li>
  );

  return (
    <div className={PART}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-wedly-sub font-semibold text-wedly-t2">{left > 0 ? COPY.proposals(left) : COPY.proposalsDone}</h4>
        <button type="button" className={BUTTON} aria-expanded={open} aria-controls={`${uid}-list`} onClick={() => setOpen(!open)}>
          {open ? COPY.hideProposals : COPY.showProposals}
        </button>
      </div>
      <ul id={`${uid}-list`} hidden={!open} className={ROWS}>
        {rows.map(({ key, done: finished, proposal }) => {
          if (finished) {
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-2">
                <span role="status" className={`min-w-0 ${SUB}`}>
                  {finished.message}
                </span>
                <button
                  type="button"
                  id={idOf(key, "undo")}
                  className={BUTTON}
                  disabled={Boolean(busy[key])}
                  onClick={() => void undo(key, finished)}
                >
                  {COPY.undo}
                </button>
                {alert(key)}
              </li>
            );
          }
          if (!proposal) return null;
          if (proposal.kind === "fit") return fitRow(key, proposal);
          return proposal.kind === "tip" ? tipRow(key, proposal) : caseRow(key, proposal);
        })}
      </ul>
    </div>
  );
}
