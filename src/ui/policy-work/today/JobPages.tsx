"use client";

// 신청 · 결과 확인 · 성공보수 청구 · 입금 확인 — 전화 말고 할 일이 따로 있는 카드.
import { useState, type ReactNode } from "react";
import { dutyHelpRows } from "../../../serve/policy-case/duty-help";
import { telHref } from "../../policy-deadline/guide-view";
import { Acts, Box, FIELD, Facts, focusField, Hint, Labeled, MainButton, MissText, Two } from "./JobBits";
import { OutcomeBox } from "./OutcomeBox";
import { CopyButton } from "./TalkBox";
import { Check, Fold, MAIN_BUTTON, PLAIN_BUTTON, TEXT_BUTTON } from "./TodayBits";
import type { Desk } from "./job-desk";
import { applyClosed, applyPlan, applyStops, invoicePlan, isMiss, outsOf, wonOf, type Out } from "./today-outs";
import { factRows, siteRows, type Fact } from "./today-talk";
import { longDayWeek, wonText } from "./today-text";

/** 웹 주소만 연다. */
const webUrl = (url: string | null | undefined): string | null => (url && /^https?:\/\//i.test(url) ? url : null);

const OutLink = ({ url, className, onClick, children }: { url: string; className: string; onClick?: () => void; children: ReactNode }) => (
  <a href={url} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>
    {children}
    <span className="sr-only"> (새 창)</span>
  </a>
);

/** 결과 고르기를 이 카드의 적던 값에 잇는다. */
export function Outcomes({ desk, title, note, outs, hi, onAsk }: { desk: Desk; title: string; note?: string; outs: Out[]; hi?: boolean; onAsk?: () => void }) {
  const { draft, place, input, saving, onInput, onSave, openOut } = desk;
  return (
    <OutcomeBox
      title={title}
      note={note}
      outs={outs}
      place={place}
      openId={draft.open}
      input={input}
      saving={saving}
      hi={hi}
      onOpen={(id) => openOut(outs.find((out) => out.id === id) ?? null)}
      onInput={onInput}
      onSave={onSave}
      onAsk={onAsk}
    />
  );
}

export function ApplyPage({ desk }: { desk: Desk }) {
  const { line, place, company, policy, draft, input, saving, edit, onSave, copy } = desk;
  const url = webUrl(policy?.url);
  const closed = applyClosed(line);
  const open = draft.seen || !url || closed;
  const made = applyPlan(place, input.receipt, closed ? input.day : undefined);
  const say = dutyHelpRows(line.kind, line.reason).find(({ label }) => label === "말할 것")?.text;
  const steps = closed ? [say, "신청했으면 접수 번호와 신청한 날을 적으세요.", "못 했으면 아래에서 까닭을 고르세요."].filter(Boolean) : [say, url ? "신청 사이트를 열어 「사이트에 적을 내용」을 옮겨 적으세요." : "신청하는 곳에 「사이트에 적을 내용」을 옮겨 적으세요.", "신청을 마치면 접수 번호를 이 화면에 적으세요."].filter(Boolean);
  const save = () => {
    if (!isMiss(made)) onSave(made);
  };
  return (
    <>
      <Two>
        <Box title="이 순서로 하세요">
          <ol className="mt-2 grid gap-2">
            {steps.map((text, at) => (
              <li key={at} className="flex gap-2.5 text-wedly-section leading-[22px] text-wedly-t1">
                <span aria-hidden="true" className="grid size-[22px] shrink-0 place-items-center rounded-full bg-wedly-bg-blue text-wedly-tablehead font-bold tabular-nums text-wedly-accent-ink">
                  {at + 1}
                </span>
                <span className="min-w-0 break-keep">{text}</span>
              </li>
            ))}
          </ol>
          {say && company?.phone && (
            <a href={telHref(company.phone)} aria-label={`${line.companyName} 전화 걸기`} className={TEXT_BUTTON}>
              고객에게 전화 걸기
            </a>
          )}
        </Box>
        <Box title="사이트에 적을 내용">
          <dl className="mt-1">
            {siteRows(line, company).map(({ label, text }) => (
              <div key={label} className="flex items-center gap-2 border-b border-wedly-bd/60 py-1.5 last:border-b-0">
                <dt className="w-16 shrink-0 text-wedly-sub text-wedly-t2">{label}</dt>
                <dd className="min-w-0 flex-1 break-keep text-wedly-sub font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{text}</dd>
                <CopyButton onCopy={() => void copy(text, label)} label={`${label} 복사`} />
              </div>
            ))}
          </dl>
        </Box>
      </Two>
      {!open ? (
        <Acts>
          <OutLink url={url!} onClick={() => edit({ seen: true })} className={MAIN_BUTTON}>
            신청 사이트 열기
          </OutLink>
          <Hint>다 하면 이 화면으로 돌아와 접수 번호를 적으세요.</Hint>
        </Acts>
      ) : (
        <section className="mt-4 rounded-wedly-inner border border-wedly-bd-blue bg-white p-4">
          <h3 className="text-wedly-sub font-bold text-wedly-t1">신청을 마쳤으면 접수 번호를 적어 주세요</h3>
          {!url && !closed && <Hint>신청 주소가 아직 없어요. 팀장에게 신청하는 곳을 물어보세요.</Hint>}
          <div className="mt-2 flex flex-wrap gap-3">
            <Labeled id="job-receipt" label="접수 번호">
              <input id="job-receipt" type="text" autoComplete="off" maxLength={100} placeholder="예: 2026-000-0142" value={input.receipt} onChange={({ target }) => edit({ receipt: target.value })} className={`${FIELD} max-w-[280px]`} />
            </Labeled>
            {closed && (
              <Labeled id="job-day" label="신청한 날">
                <input id="job-day" type="date" max={place.today} value={input.day} onChange={({ target }) => edit({ day: target.value })} className={`${FIELD} max-w-[200px] tabular-nums`} />
              </Labeled>
            )}
          </div>
          <Acts top="mt-3">
            <MainButton disabled={saving || isMiss(made)} why={isMiss(made) ? "job-why" : undefined} onClick={save}>
              저장하고 다음 고객
            </MainButton>
            {isMiss(made) && <Hint id="job-why">{made.error}</Hint>}
            {url && !closed && (
              <OutLink url={url} className={TEXT_BUTTON}>
                사이트 다시 열기
              </OutLink>
            )}
          </Acts>
        </section>
      )}
      {closed ? (
        <Outcomes desk={desk} title="신청을 못 했나요?" outs={applyStops(place)} />
      ) : (
        <div className="mt-3">
          <Fold title="신청을 못 했나요?" open={applyStops(place).some(({ id }) => id === draft.open)}>
            <Hint>사이트가 안 열리면 30분 뒤에 다시 여세요. 그래도 안 되면 팀장에게 바로 말하세요.</Hint>
            <Outcomes desk={desk} title="무슨 일이 있었나요?" outs={applyStops(place)} />
          </Fold>
        </div>
      )}
    </>
  );
}

export function ReviewPage({ desk }: { desk: Desk }) {
  const { line, place, company, policy, draft, edit } = desk;
  const url = webUrl(policy?.url);
  const open = draft.seen || !url;
  const keep = ["지원금", "맡은 기관", "신청한 날"];
  const rows: Fact[] = [{ label: "상호", text: line.companyName }, ...factRows(line, company, policy).filter(({ label }) => keep.includes(label))];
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
              <OutLink url={url} className={TEXT_BUTTON}>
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
  const { place, money, moneyFailed, talk: words, draft, input, saving, onInput, onSave } = desk;
  const [miss, setMiss] = useState<string | null>(null);
  const save = () => {
    const typed = input.amount.trim();
    const fee = typed ? wonOf(typed) : null;
    if (typed && !fee) {
      setMiss("금액은 숫자로 적어 주세요.");
      return focusField("job-amount");
    }
    onSave(invoicePlan(place, fee));
  };
  const canText = words.sms !== "";
  const send = (blue: boolean) =>
    blue ? (
      <MainButton disabled={saving} onClick={save}>
        청구서를 보냈어요 · 다음 고객
      </MainButton>
    ) : (
      <button type="button" disabled={saving} onClick={save} className={PLAIN_BUTTON}>
        청구서를 보냈어요 · 다음 고객
      </button>
    );
  return (
    <>
      {draft.told && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-wedly-inner border border-wedly-bd-green bg-white px-4 py-3 text-wedly-sub font-semibold text-wedly-t1">
          <Check on className="size-[22px]" />
          <span className="min-w-0 break-keep">전화로 먼저 알렸어요. 이제 청구서를 보내면 끝나요.</span>
        </p>
      )}
      <Two>
        {talk(send(true), !draft.told)}
        <Box title="청구할 금액">
          <Facts rows={[...moneyRow("받은 지원금", money?.grant), ...(money?.rate ? [{ label: "약속한 비율", text: `${money.rate}%` }] : []), ...moneyRow("지금까지 받은 성공보수", money?.paid), { label: "보내실 날", text: longDayWeek(place.today) }]} />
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
                className={`${FIELD} tabular-nums`}
              />
            </Labeled>
            <MissText id="job-miss" text={miss} />
          </div>
          <div className="mt-2">
            <Hint>{input.amount.trim() ? "금액이 다르면 고쳐 주세요." : `${moneyFailed ? "금액을 불러오지 못했어요. " : ""}계약서에서 본 금액을 적어 주세요. 모르면 비워 둬도 돼요.`}</Hint>
          </div>
        </Box>
      </Two>
      {!canText && <Acts>{send(draft.told)}</Acts>}
    </>
  );
}

export function PaidPage({ desk, talk, after }: { desk: Desk; talk: ReactNode; after: ReactNode }) {
  const { line, place, company, policy, money, moneyFailed, due, draft, edit } = desk;
  const billed = line.reason !== "settle_unpaid";
  const keep = ["지원금", "지원금이 들어온 날", "청구한 날"];
  const rows: Fact[] = [
    ...factRows(line, company, policy).filter(({ label }) => keep.includes(label)),
    ...moneyRow(billed ? "청구한 돈" : "받을 돈", money?.fee),
    ...(money?.paid ? [...moneyRow("지금까지 받은 돈", money.paid), ...moneyRow("남은 돈", due.fee)] : []),
  ];
  const bill = (
    <Box title={billed ? "청구한 내용" : "받을 성공보수"}>
      <Facts rows={rows} />
      {moneyFailed && <Hint>금액을 불러오지 못했어요. 계약서에서 금액을 확인해 주세요.</Hint>}
    </Box>
  );
  if (!draft.asking) {
    return (
      <>
        {(rows.length > 0 || moneyFailed) && <div className="mt-4">{bill}</div>}
        <Outcomes desk={desk} hi title="통장에 성공보수가 들어왔나요?" note="통장을 보고 하나를 누르세요." outs={outsOf(place, { due })} onAsk={() => edit({ asking: true, open: null, phase: "before" })} />
      </>
    );
  }
  return (
    <>
      {draft.phase === "after" ? (
        after
      ) : rows.length > 0 ? (
        <Two>
          {talk}
          {bill}
        </Two>
      ) : (
        <div className="mt-4">{talk}</div>
      )}
      <Acts top="mt-3">
        <button type="button" onClick={() => edit({ asking: false, open: null, phase: "before" })} className={TEXT_BUTTON}>
          통장에서 돈을 찾았어요
        </button>
      </Acts>
    </>
  );
}
