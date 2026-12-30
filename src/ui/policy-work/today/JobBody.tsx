"use client";

// 가운데 카드의 몸통 — 전할 말을 보고, 하고, 결과를 하나 고르면 저장된다. 돈과 신청은 `JobPages` 가 그린다.
import type { ReactNode } from "react";
import { Acts, Box, bringIntoView, Facts, Hint, MainButton, Two } from "./JobBits";
import { ApplyPage, billRows, InvoicePage, Outcomes, PaidPage, ReviewPage } from "./JobPages";
import { FormPane } from "./OutcomeBox";
import { LiveBox, TalkBox } from "./TalkBox";
import { ByHand, SendButton } from "./TellPane";
import type { TodayAsk } from "./today-line";
import { Check, Fold, PLAIN_BUTTON, SMALL_BUTTON, TEXT_BUTTON } from "./TodayBits";
import { useDesk, type Desk, type JobBodyProps } from "./job-desk";
import { docsDone, outsOf, recordOut, sentPlan } from "./today-outs";
import { factRows, type Fact } from "./today-talk";
import { pendingAsks } from "./today-text";

export function JobBody(props: JobBodyProps) {
  const desk = useDesk(props);
  const { problem, view } = desk;
  return (
    <>
      <Body desk={desk} />
      {problem && (
        <div ref={bringIntoView} role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-wedly-inner border border-wedly-bd-red bg-white px-4 py-3">
          <p className="min-w-0 flex-1 break-keep text-wedly-sub font-semibold text-wedly-t1">
            {problem.text}
            {problem.note && <span className="block text-wedly-tablehead font-normal text-wedly-t2">{problem.note}</span>}
          </p>
          {problem.stale && (
            <button type="button" onClick={() => void view.reload()} className={SMALL_BUTTON}>
              다시 불러오기
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Body({ desk }: { desk: Desk }) {
  const { line, draft } = desk;
  if (draft.phase === "live") return <Live desk={desk} />;
  switch (line.kind) {
    case "apply":
      return <ApplyPage desk={desk} />;
    case "review":
      return <ReviewPage desk={desk} />;
    case "invoice":
      return <InvoicePage desk={desk} talk={(send, main) => <TalkPane desk={desk} send={send} main={main} />} />;
    case "paid":
      return <PaidPage desk={desk} talk={<TalkPane desk={desk} />} after={<AfterCall desk={desk} />} />;
    case "set_date":
      return <SetDate desk={desk} />;
    case "fill":
      if (line.reason === "no_stage") return <Elsewhere desk={desk} />;
      return <Record desk={desk} />;
    case "call_note":
      return <Record desk={desk} />;
    case "deal":
    case "plan":
      return <Elsewhere desk={desk} />;
    case "proof":
      if (line.reason === "proof_amount") return <Elsewhere desk={desk} />;
      break;
    // 피드백은 고객에게 전화하지 않는 우리 일이라 할 말 없이 결과만 고른다.
    case "ai_feedback":
    case "coach_feedback":
    case "merge_feedback":
      return <Outcomes desk={desk} hi title="이 일을 마쳤나요?" note="누르면 저장돼요." outs={outsOf(desk.place)} />;
  }
  if (draft.phase === "after") return <AfterCall desk={desk} />;
  if ((line.kind === "docs" || line.kind === "basics") && line.asks.length > 0) return <Docs desk={desk} />;
  return (
    <>
      <Beside desk={desk} talk={<TalkPane desk={desk} />} />
      {line.kind === "proof" && (
        <Acts top="mt-3">
          <Upload desk={desk} />
        </Acts>
      )}
    </>
  );
}

/** 전할 말. 글은 보내는 길이 없으면 복사해서 직접 보내고 눌러 둔다. */
function TalkPane({ desk, send, main }: { desk: Desk; send?: ReactNode; main?: boolean }) {
  const { line, talk, reading, way, text, oldWon, draft, company, saving, place, edit, turn, copy, onText } = desk;
  const sent = sentPlan(place, null);
  const make = () => sent;
  const called = line.kind === "invoice" ? { phase: "before" as const, told: true, way: "sms" as const } : { phase: "after" as const, open: null };
  const isMain = main ?? !draft.told;
  return (
    <TalkBox
      talk={talk}
      reading={reading}
      way={way}
      onWay={(next) => edit({ way: next, open: null })}
      company={line.companyName}
      phone={company?.phone || null}
      text={text}
      onText={onText}
      onCall={() => turn({ phase: "live", since: Date.now(), said: [] })}
      onCalled={() => edit(called)}
      onCopy={() => void copy(text)}
      saving={saving}
      main={isMain}
      after={sent?.after}
      notice={oldWon ? "글에 적힌 금액도 고쳐 주세요." : undefined}
      send={
        send ??
        (!sent ? (
          <Hint>신청 마감이 코앞이라 답을 기다릴 수 없어요. 전화로 답을 듣고 결과를 골라 주세요.</Hint>
        ) : desk.send.on ? (
          <SendButton desk={desk} main={isMain} name="보내고 다음 고객" make={make} text={text} field="job-text" keep={{ text, way: "sms" }} other={{ name: "다른 방법으로 보냈어요 · 다음 고객", make }} />
        ) : (
          <ByHand desk={desk} main={isMain} name="직접 보냈어요 · 다음 고객" make={make} />
        ))
      }
    />
  );
}

/** 돈을 묻는 전화에는 그 돈도 보인다 — 지원금은 받을 돈, 성공보수는 청구한 내용을 맨 위에. */
function rowsOf(desk: Desk): Fact[] {
  const { line, company, policy, past, due } = desk;
  const rows = factRows(line, company, policy, past, line.kind === "received" ? due.grant : null);
  if (line.kind !== "paid") return rows;
  const bill = billRows(desk);
  return [...bill, ...rows.filter(({ label }) => !bill.some((row) => row.label === label))];
}

/** 할 말 옆에 전화 전에 알아 둘 것. 아는 것이 없으면 할 말만 넓게 보인다. */
function Beside({ desk, talk }: { desk: Desk; talk: ReactNode }) {
  const rows = rowsOf(desk);
  if (rows.length === 0) return <div className="mt-4">{talk}</div>;
  return (
    <Two>
      {talk}
      <Box title="전화 전에 알아 둘 것">
        <Facts rows={rows} />
      </Box>
    </Two>
  );
}

function Live({ desk }: { desk: Desk }) {
  const { line, talk, draft, edit, turn } = desk;
  const rows = rowsOf(desk);
  return (
    <LiveBox
      talk={talk}
      company={line.companyName}
      since={draft.since}
      said={draft.said}
      onSaid={(said) => edit({ said })}
      onEnd={() => turn(line.kind === "invoice" ? { phase: "before", told: true, way: "sms" } : { phase: "after", open: null })}
    >
      {rows.length > 0 && (
        <Fold title="고객 정보 보기">
          <Box title="고객 정보">
            <Facts rows={rows} />
          </Box>
        </Fold>
      )}
    </LiveBox>
  );
}

function AfterCall({ desk }: { desk: Desk }) {
  const { place, due, draft, edit } = desk;
  return (
    <>
      <Outcomes desk={desk} hi title="통화는 어떻게 됐나요?" note="하나만 누르세요. 저장되고 다음 고객이 나와요." outs={outsOf(place, { due, asking: draft.asking })} />
      <Acts top="mt-3">
        <button type="button" onClick={() => edit({ phase: "before", open: null })} className={TEXT_BUTTON}>
          할 말 다시 보기
        </button>
      </Acts>
    </>
  );
}

/** 날짜 정하기는 전화하지 않고도 답을 알 수 있어 결과를 처음부터 함께 보인다. */
function SetDate({ desk }: { desk: Desk }) {
  const { place, draft } = desk;
  return (
    <>
      {draft.phase === "before" && <Beside desk={desk} talk={<TalkPane desk={desk} main={false} />} />}
      <Outcomes desk={desk} hi title="언제 다시 연락하기로 했나요?" note="하나를 누르면 저장돼요." outs={outsOf(place)} />
    </>
  );
}

function Upload({ desk, name, small }: { desk: Desk; name?: string; small?: boolean }) {
  const { company, view } = desk;
  if (!company || !view.openCompany) return null;
  return (
    <button type="button" aria-label={name && `${name} 파일 올리기`} onClick={() => view.openCompany!(company, "files")} className={small ? SMALL_BUTTON : PLAIN_BUTTON}>
      파일 올리기
    </button>
  );
}

/** 받을 것 하나의 이름 아래 한 줄. */
function noteOf({ got, doc, source, ask, held }: TodayAsk): string {
  if (got) return doc ? "받아 둔 서류예요" : "확인했어요";
  if (doc) return `받는 곳: ${source || "고객에게 물어보기"}`;
  return `${ask || "전화로 여쭤보세요"}${held ? ` 받아 둔 ${held}에 적혀 있으면 여쭤보지 않아도 돼요.` : ""}`;
}

function Docs({ desk }: { desk: Desk }) {
  const { line, policy, saving, onSave } = desk;
  const { docs, words } = pendingAsks(line);
  // 서버가 세어 준 「지금은 안 받아도 되는 자료」 수. 말없이 빼면 이 목록이 전부인 줄 안다.
  const others = Number(line.facts.others) || 0;
  const papers: TodayAsk[] = line.asks.filter((ask) => ask.doc);
  const spoken: TodayAsk[] = line.asks.filter((ask) => !ask.doc);
  const list = (
    <Box
      title={papers.length > 0 ? `필요한 서류 ${papers.length}장` : `여쭤볼 것 ${spoken.length}가지`}
      note={docs.length > 0 ? `${docs.length}장이 아직 안 왔어요` : papers.length > 0 ? "다 받았어요" : undefined}
    >
      <ul className="mt-2">
        {[...papers, ...spoken].map((ask) => (
          <li key={ask.factKey} className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 border-b border-wedly-bd py-2 last:border-b-0">
            <Check on={ask.got} miss={!!ask.doc} className="size-[22px]" />
            <span className="min-w-0">
              <span className="block break-keep text-wedly-sub font-semibold text-wedly-t1">{ask.doc || ask.label}</span>
              <span className="block break-keep text-wedly-tablehead text-wedly-t2">{noteOf(ask)}</span>
            </span>
            {ask.doc && !ask.got ? <Upload desk={desk} name={ask.doc} small /> : <span />}
          </li>
        ))}
      </ul>
      {others > 0 && <Hint small>다른 자료 {others}가지는 신청할 지원금이 정해지면 여기에 나와요.</Hint>}
    </Box>
  );
  if (docs.length === 0 && words.length === 0) {
    const title = policy?.title ?? line.policyTitle;
    const next = line.kind === "docs" && title;
    return (
      <div className="mt-4">
        {list}
        <Acts>
          <MainButton disabled={saving} onClick={() => onSave(docsDone(line))}>
            {next ? "신청할 곳으로 넘기기" : "다 받았어요 · 다음 고객"}
          </MainButton>
          <Hint>{next ? `서류를 다 받았어요. ${title}에 신청하도록 잡아 둬요.` : "서류를 다 받았어요. 다음 할 일은 할 때가 되면 나와요."}</Hint>
        </Acts>
      </div>
    );
  }
  return (
    <>
      <Two>
        <TalkPane desk={desk} />
        {list}
      </Two>
      {docs.length === 0 && (
        <Acts top="mt-3">
          <button type="button" disabled={saving} onClick={() => onSave(docsDone(line))} className={PLAIN_BUTTON}>
            말로 다 확인했어요
          </button>
        </Acts>
      )}
    </>
  );
}

/** 정리할 기록 — 날짜 하나나 통화 내용 한 줄. */
function Record({ desk }: { desk: Desk }) {
  const { line, company, view, place, input, saving, onInput, onSave } = desk;
  const out = recordOut(place, "날짜");
  if (!out) return null;
  const fill = line.kind === "fill";
  return (
    <>
      <FormPane out={out} ask={fill ? "빠진 날짜는 언제인가요?" : "무슨 이야기를 했나요?"} place={place} input={input} saving={saving} onInput={onInput} onSave={onSave} />
      {fill && company && view.openCompany && (
        <Acts top="mt-3">
          <button type="button" onClick={() => view.openCompany!(company, PLACES.fill.at)} className={SMALL_BUTTON}>
            {PLACES.fill.name}
          </button>
          <Hint>어느 날짜가 비었는지 「성과」 탭에서 볼 수 있어요.</Hint>
        </Acts>
      )}
    </>
  );
}

const PLACES = {
  deal: { at: "contract", name: "계약 내용 열기" },
  plan: { at: "plan", name: "실행 계획 열기" },
  proof: { at: "files", name: "올린 서류 열기" },
  fill: { at: "contract", name: "성과 기록 열기" },
} as const;
/** 고객사 창에서 하는 일. 닫으면 이 카드로 돌아온다. */
function Elsewhere({ desk }: { desk: Desk }) {
  const { line, company, view } = desk;
  const { at, name } = PLACES[line.kind as keyof typeof PLACES];
  if (!company || !view.openCompany) return <Acts><Hint>고객사 화면에서 이 일을 끝내 주세요.</Hint></Acts>;
  return (
    <Acts>
      <MainButton onClick={() => view.openCompany!(company, at)}>{name}</MainButton>
      <Hint>{line.kind === "fill" ? "「성과」 탭에서 단계를 고르고 창을 닫으면 이 화면으로 돌아와요." : "고치고 창을 닫으면 이 화면으로 돌아와요."}</Hint>
    </Acts>
  );
}
