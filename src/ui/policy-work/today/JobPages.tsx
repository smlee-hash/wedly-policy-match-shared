"use client";

// 신청 · 결과 확인 · 성공보수 청구 · 입금 확인 — 전화 말고 할 일이 따로 있는 카드.
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { KIND_LABEL, OUTCOME_KINDS } from "../../../customer-outcome/judgment";
import { kindOf } from "../../../customer-outcome/kind-of";
import { dutyHelpRows } from "../../../serve/policy-case/duty-help";
import { Skeleton } from "@wedly/ui-shared/ui";
import { telHref } from "../../policy-deadline/guide-view";
import { Acts, Box, FIELD, Facts, focusField, Hint, Labeled, MissText, Two } from "./JobBits";
import { OutcomeBox, type MakePlan } from "./OutcomeBox";
import { CondsBox } from "./CondsBox";
import { CopyButton } from "./TalkBox";
import { ByHand, MissedPane, SendButton, TellPane } from "./TellPane";
import { Check, Fold, MAIN_BUTTON, PLAIN_BUTTON, TEXT_BUTTON, TEXT_LINK } from "./TodayBits";
import type { Desk } from "./job-desk";
import { applyClosed, applyPlan, applyStops, invoicePlan, isMiss, outsOf, payDay, wonOf, type Out } from "./today-outs";
import { useConds } from "./use-talk";
import { factRows, siteRows, type Fact } from "./today-talk";
import { listName, longDayWeek, withName, wonText } from "./today-text";

/** 웹 주소만 연다. */
const webUrl = (url: string | null | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);

const OutLink = ({ url, className, onClick, children }: { url: string; className: string; onClick?: () => void; children: ReactNode }) => (
  <a href={url} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>
    {children}
    <span className="sr-only"> (새 창)</span>
  </a>
);

/** 결과 고르기를 이 카드의 적던 값에 잇는다. */
export function Outcomes({ desk, title, note, outs, hi, onAsk }: { desk: Desk; title?: string; note?: string; outs: Out[]; hi?: boolean; onAsk?: () => void }) {
  const { draft, place, input, saving, talk, onInput, onSave, openOut } = desk;
  // 남길 글이 있으면 전화를 안 받았을 때 바로 저장하지 않고 그 글부터 보인다.
  const shown = talk.missed ? outs.map((out) => (out.id === "missed" ? { ...out, form: "missed" as const } : out)) : outs;
  const extra = (out: Out, make: MakePlan): ReactNode => {
    if (out.form === "missed") return <MissedPane desk={desk} make={make} note={out.note} />;
    if (place.line.kind !== "review" || (out.id !== "won" && out.id !== "lost")) return null;
    return <TellPane desk={desk} make={make} kind={out.id} won={out.id === "won" && !input.noMoney ? wonOf(input.amount) : null} />;
  };
  return (
    <OutcomeBox
      title={title}
      note={note}
      outs={shown}
      place={place}
      openId={draft.open}
      input={input}
      saving={saving}
      hi={hi}
      onOpen={(id) => openOut(shown.find((out) => out.id === id) ?? null)}
      onInput={onInput}
      onSave={onSave}
      onAsk={onAsk}
      extra={extra}
    />
  );
}

export function ApplyPage({ desk }: { desk: Desk }) {
  const { view, line, place, company, policy, draft, input, edit, copy } = desk;
  const url = webUrl(policy?.url);
  const closed = applyClosed(line);
  const { conds, reading } = useConds(closed ? undefined : view.endpoints.dutyConds, line);
  const open = draft.seen || !url || closed;
  const askKind = kindOf(policy?.category ?? "", null) === null;
  const made = applyPlan(place, input.receipt, closed ? input.day : undefined, input.kind, askKind);
  // 사이트는 새 창에서 열린다. 돌아오면 접수 번호를 바로 적을 수 있게 그 칸에 초점을 둔다.
  const goSite = () => {
    edit({ seen: true });
    setTimeout(() => focusField("job-receipt"));
  };
  // 접수 번호를 적고 Enter 를 누르면 다음에 적을 칸으로 간다. 한글을 짓는 중의 Enter 는 글자를 끝내는 것이다.
  const onReceiptKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    focusField(closed ? "job-day" : askKind ? "job-kind" : "job-tell");
  };
  const say = dutyHelpRows(line.kind, line.reason).find(({ label }) => label === "말할 것")?.text;
  // 서류를 못 읽었으면 몇 장인지 모른다. 그때는 장수를 말하지 않는다.
  const papers = Number(line.facts.docsAll) || 0;
  const steps: ReactNode[] = closed
    ? [say, "신청했으면 접수 번호와 신청한 날을 적으세요.", "못 했으면 아래에서 까닭을 고르세요."].filter(Boolean)
    : [
        <>{url ? <><b>신청 사이트 열기</b>를 눌러요.</> : "신청하는 곳을 열어요."} 로그인은 고객이 보내 준 인증서로 해요.</>,
        <>아래 <b>적을 내용</b>을 그대로 옮겨 적어요.</>,
        <>{papers > 0 ? `서류 ${papers}장을` : "서류를"} 올리고 제출해요. 화면에 나온 <b>접수 번호</b>를 여기에 적어요.</>,
      ];
  return (
    <>
      {reading && <Skeleton className="mt-4 h-[72px] w-full rounded-wedly-inner" />}
      {conds && conds.conds.length > 0 && <CondsBox conds={conds} />}
      <Two>
        <Box title="이 순서로 하세요">
          <ol className="mt-2">
            {steps.map((text, at) => (
              <li key={at} className="grid grid-cols-[24px_minmax(0,1fr)] gap-2.5 border-b border-wedly-bd py-2 text-wedly-section leading-[22px] text-wedly-t1 last:border-b-0">
                <span aria-hidden="true" className="grid size-[22px] shrink-0 place-items-center rounded-full bg-wedly-navy text-wedly-tablehead font-bold tabular-nums text-white">
                  {at + 1}
                </span>
                <span className="min-w-0 break-keep">{text}</span>
              </li>
            ))}
          </ol>
          {say && company?.phone && (
            <Acts top="mt-2">
              <a href={telHref(company.phone)} aria-label={withName(line.companyName, "전화 걸기")} className={TEXT_LINK}>
                고객에게 전화 걸기
              </a>
              {!closed && <Hint>{say}</Hint>}
            </Acts>
          )}
        </Box>
        <Box title="사이트에 적을 내용">
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2">
            {siteRows(line, company, conds?.employees ?? null).map(({ label, text }) => (
              <div key={label} className="contents">
                <dt className="py-[7px] pr-1 text-wedly-sub text-wedly-t2">{label}</dt>
                <dd className="min-w-0 break-keep py-1 text-right text-wedly-section font-bold tabular-nums text-wedly-t1 [overflow-wrap:anywhere]">{text}</dd>
                <dd className="flex py-1">
                  <CopyButton onCopy={() => void copy(text, label)} label={`${label} 복사`} />
                </dd>
              </div>
            ))}
          </dl>
        </Box>
      </Two>
      {!open ? (
        <Acts>
          <OutLink url={url!} onClick={goSite} className={MAIN_BUTTON}>
            신청 사이트 열기
          </OutLink>
          <Hint>다 하면 이 화면으로 돌아와 접수 번호를 적으세요.</Hint>
        </Acts>
      ) : (
        <section className="mt-4 rounded-wedly-inner border border-wedly-bd-blue bg-white p-4">
          <h3 className="text-wedly-section font-bold text-wedly-t1">신청을 마쳤으면 접수 번호를 적어 주세요</h3>
          {!url && !closed && <Hint small>신청 주소가 아직 없어요. 팀장에게 신청하는 곳을 물어보세요.</Hint>}
          <div className="mt-2 flex flex-wrap gap-3">
            <Labeled id="job-receipt" label="접수 번호">
              <input id="job-receipt" type="text" autoComplete="off" maxLength={100} placeholder="예: 2026-000-0142" value={input.receipt} onChange={({ target }) => edit({ receipt: target.value })} onKeyDown={onReceiptKey} className={FIELD} />
            </Labeled>
            {closed && (
              <Labeled id="job-day" label="신청한 날" room="day">
                <input id="job-day" type="date" max={place.today} value={input.day} onChange={({ target }) => edit({ day: target.value })} className={`${FIELD} tabular-nums`} />
              </Labeled>
            )}
            {askKind && (
              <Labeled id="job-kind" label="정책 종류">
                <select
                  id="job-kind"
                  value={input.kind ?? ""}
                  onChange={({ target }) => edit({ kind: OUTCOME_KINDS.find((one) => one === target.value) ?? null })}
                  className={FIELD}
                >
                  <option value="">고르세요</option>
                  {OUTCOME_KINDS.map((one) => (
                    <option key={one} value={one}>
                      {KIND_LABEL[one]}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
          </div>
          <TellPane
            desk={desk}
            kind="apply"
            make={() => (isMiss(made) ? null : made)}
            lock={isMiss(made) ? made.error : undefined}
            more={
              url && !closed ? (
                <OutLink url={url} className={TEXT_LINK}>
                  사이트 다시 열기
                </OutLink>
              ) : null
            }
          />
        </section>
      )}
      {closed ? (
        <Outcomes desk={desk} title="신청을 못 했나요?" outs={applyStops(place)} />
      ) : (
        <Fold title="신청을 못 했나요?" open={applyStops(place).some(({ id }) => id === draft.open)}>
          <Outcomes desk={desk} outs={applyStops(place)} />
          <div className="mt-2">
            <Hint small>사이트가 안 열리면 30분 뒤에 다시 여세요. 그래도 안 되면 팀장에게 바로 말하세요.</Hint>
          </div>
        </Fold>
      )}
    </>
  );
}

export function ReviewPage({ desk }: { desk: Desk }) {
  const { line, place, company, policy, draft, edit } = desk;
  const url = webUrl(policy?.url);
  const open = draft.seen || !url;
  const { receiptNo } = desk.past;
  const keep = ["지원금", "맡은 기관", "신청한 날"];
  const rows: Fact[] = [{ label: "상호", text: listName(line) }, ...factRows(line, company, policy).filter(({ label }) => keep.includes(label)), ...(receiptNo ? [{ label: "접수 번호", text: receiptNo }] : [])];
  return (
    <>
      <div className="mt-4">
        <Box title="찾을 때 쓸 내용">
          <Facts rows={rows} />
        </Box>
      </div>
      {open ? (
        <>
          <Outcomes desk={desk} hi title="결과가 어떻게 나왔나요?" note="하나만 누르세요. 저장되고 다음 고객이 나와요." outs={outsOf(place)} />
          {url && (
            <Acts top="mt-3">
              <OutLink url={url} className={TEXT_LINK}>
                공고 페이지 다시 열기
              </OutLink>
            </Acts>
          )}
        </>
      ) : (
        <Acts>
          <OutLink url={url!} onClick={() => edit({ seen: true })} className={MAIN_BUTTON}>
            공고 페이지 열기
          </OutLink>
          <button type="button" onClick={() => edit({ seen: true })} className={TEXT_BUTTON}>
            이미 확인했어요
          </button>
        </Acts>
      )}
    </>
  );
}

const moneyRow = (label: string, won: number | null | undefined): Fact[] => (won ? [{ label, text: wonText(won) }] : []);

export function InvoicePage({ desk, talk }: { desk: Desk; talk: (send: ReactNode, main: boolean) => ReactNode }) {
  const { place, money, moneyFailed, talk: words, text, fixing, draft, input, saving, onInput, onSave } = desk;
  const [miss, setMiss] = useState<string | null>(null);
  const typed = input.amount.trim();
  const fee = typed ? wonOf(typed) : null;
  const make: MakePlan = () => {
    if (!typed || fee) return invoicePlan(place, fee);
    setMiss(fee === 0 ? "금액을 적어 주세요." : "금액은 숫자로 적어 주세요.");
    focusField("job-amount");
    return null;
  };
  const save = () => {
    const plan = make();
    if (plan) onSave(plan);
  };
  const canText = words.sms !== "";
  const lock = fixing ? "금액에 맞춰 글을 고치는 중이에요." : desk.oldWon ? "글에 적힌 금액도 고쳐 주세요." : undefined;
  const send = desk.send.on ? (
    <SendButton
      desk={desk}
      name="이대로 청구서 보내기"
      make={make}
      text={text}
      field="job-text"
      keep={{ text, textWon: fee, way: "sms", amount: input.amount }}
      lock={lock}
      other={{ name: "다른 방법으로 보냈어요 · 다음 고객", make }}
    />
  ) : (
    <ByHand desk={desk} name="청구서를 보냈어요 · 다음 고객" make={make} lock={lock} />
  );
  return (
    <>
      {draft.told && (
        <p role="status" className="mt-4 flex items-start gap-2.5 text-wedly-section font-bold leading-[22px] text-wedly-t1">
          <Check on className="size-[22px]" />
          <span className="min-w-0 break-keep">전화로 먼저 알렸어요. 이제 청구서를 보내면 끝나요.</span>
        </p>
      )}
      <Two>
        {talk(send, !draft.told)}
        <Box title="청구할 금액">
          <Facts rows={[...moneyRow("받은 지원금", money?.grant), ...(money?.rate ? [{ label: "약속한 비율", text: `${money.rate}%` }] : []), ...moneyRow("지금까지 받은 성공보수", money?.paid), { label: "보내실 날", text: `${longDayWeek(payDay(place))}까지` }]} />
          <div className="mt-3">
            <Labeled id="job-amount" label="청구할 돈(만 원)">
              <input
                id="job-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={input.amount}
                aria-invalid={miss !== null}
                aria-describedby="job-miss"
                onChange={({ target }) => {
                  setMiss(null);
                  onInput({ amount: target.value });
                }}
                className={`${FIELD} !text-wedly-value !font-bold tabular-nums`}
              />
            </Labeled>
            <MissText id="job-miss" text={miss} />
          </div>
          <div className="mt-2">
            <Hint small>{input.amount.trim() ? "금액이 다르면 고쳐 주세요." : `${moneyFailed ? "금액을 불러오지 못했어요. " : ""}계약서에서 본 금액을 적어 주세요. 모르면 비워 둬도 돼요.`}</Hint>
          </div>
        </Box>
      </Two>
      {!canText && (
        <Acts>
          <button type="button" disabled={saving} onClick={save} className={draft.told ? MAIN_BUTTON : PLAIN_BUTTON}>
            청구서를 보냈어요 · 다음 고객
          </button>
        </Acts>
      )}
    </>
  );
}

/** 정산에는 있는데 돈이 확인되지 않은 일은 청구한 적이 있다고 말하지 않는다. */
const isBilled = ({ line }: Desk): boolean => line.reason !== "settle_unpaid";

/** 입금을 확인할 때 볼 돈 — 통장을 볼 때도, 고객과 통화하는 중에도 같은 내용을 보인다. */
export function billRows(desk: Desk): Fact[] {
  const { line, company, policy, money, due } = desk;
  const keep = ["지원금", "지원금이 들어온 날", "청구한 날"];
  return [
    ...factRows(line, company, policy).filter(({ label }) => keep.includes(label)),
    ...moneyRow(isBilled(desk) ? "청구한 돈" : "받을 돈", money?.fee),
    ...(money?.paid ? [...moneyRow("지금까지 받은 돈", money.paid), ...moneyRow("남은 돈", due.fee)] : []),
  ];
}

export function PaidPage({ desk, talk, after }: { desk: Desk; talk: ReactNode; after: ReactNode }) {
  const { place, moneyFailed, due, draft, edit, turn } = desk;
  const billed = isBilled(desk);
  const rows = billRows(desk);
  const bill = (
    <Box title={billed ? "청구한 내용" : "받을 성공보수"}>
      <Facts rows={rows} />
      {moneyFailed && (
        <div className="mt-2">
          <Hint small>금액을 불러오지 못했어요. 계약서에서 금액을 확인해 주세요.</Hint>
        </div>
      )}
    </Box>
  );
  if (!draft.asking) {
    return (
      <>
        {(rows.length > 0 || moneyFailed) && <div className="mt-4">{bill}</div>}
        <Outcomes desk={desk} hi title="통장에 성공보수가 들어왔나요?" note="통장을 보고 하나를 누르세요." outs={outsOf(place, { due })} onAsk={() => turn({ asking: true, open: null, phase: "before" })} />
      </>
    );
  }
  if (draft.phase === "after") return after;
  return (
    <>
      {rows.length > 0 ? (
        <Two>
          {talk}
          {bill}
        </Two>
      ) : (
        <div className="mt-4">{talk}</div>
      )}
      <Acts>
        <button type="button" onClick={() => edit({ asking: false, open: null, phase: "before" })} className={TEXT_BUTTON}>
          통장에서 돈을 찾았어요
        </button>
      </Acts>
    </>
  );
}
