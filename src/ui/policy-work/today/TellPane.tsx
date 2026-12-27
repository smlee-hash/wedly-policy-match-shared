"use client";

// 고객에게 글을 보내는 단추와, 저장할 때 함께 알리는 글(뽑힘 · 떨어짐 · 신청 끝냄 · 전화 안 받음).
import type { ReactNode } from "react";
import { Acts, AREA, focusField, Hint, MainButton } from "./JobBits";
import { Lines } from "./TalkBox";
import { Fold, PLAIN_BUTTON, TEXT_BUTTON } from "./TodayBits";
import type { Desk, JobDraft } from "./job-desk";
import type { MakePlan } from "./OutcomeBox";
import { whenText } from "./today-letter";
import type { SavePlan } from "./today-outs";
import { oldWonLeft, swapWon, tellOf, type TellKind } from "./today-tell";

export interface SendButtonProps {
  desk: Desk;
  name: string;
  /** 저장할 것. 틀린 칸이 있으면 null 이고, 그때는 글도 보내지 않는다. */
  make: MakePlan;
  text: string;
  /** 글 칸의 이름. 비었으면 그리로 옮겨 준다. */
  field: string;
  /** 되돌렸을 때 이 글을 다시 넣을 자리. */
  keep: Partial<JobDraft>;
  /** 아직 누를 수 없는 까닭. */
  lock?: string;
  /** 글이 거절됐을 때 다른 방법으로 보냈다고 적는 단추. */
  other: { name: string; make: MakePlan };
  /** 파란 채움 단추로 강조할지. 기본은 참, 아래에 주 단추가 따로 있으면 거짓으로 내린다. */
  main?: boolean;
}

/** 글을 보내고 저장한다. 글을 접수하지 못하면 저장하지 않는다. */
export function SendButton({ desk, name, make, text, field, keep, lock, other, main = true }: SendButtonProps) {
  const { send, saving, problem, view, onSave } = desk;
  const press = () => {
    if (!text.trim()) {
      view.notify({ text: "보낼 글이 비어 있어요", note: "글을 적은 뒤 다시 눌러 주세요.", tone: "error" });
      return focusField(field);
    }
    const plan = make();
    if (plan) onSave(plan, { text, keep });
  };
  const when = whenText(send.at, view.today);
  return (
    <>
      {main ? (
        <MainButton disabled={saving || !!lock} why={lock ? "job-why" : undefined} onClick={press}>
          {name}
        </MainButton>
      ) : (
        <button type="button" disabled={saving || !!lock} aria-describedby={lock ? "job-why" : undefined} onClick={press} className={PLAIN_BUTTON}>
          {name}
        </button>
      )}
      <Hint id={lock ? "job-why" : undefined}>{lock ?? `카카오톡으로 ${when ? `${when}에 ` : ""}갑니다`}</Hint>
      {problem?.refused && <Quiet desk={desk} name={other.name} make={other.make} lock={lock} />}
    </>
  );
}

/** 이 화면에서 보낼 수 없을 때. 까닭을 말하고, 직접 보낸 뒤 넘어가게 한다. */
export function ByHand({ desk, name, make, lock, main = true }: { desk: Desk; name: string; make: MakePlan; lock?: string; main?: boolean }) {
  const why = lock ?? (desk.send.off ? "지금은 이 화면에서 보낼 수 없어요. 글을 복사해 직접 보내 주세요." : undefined);
  const press = () => {
    const plan = make();
    if (plan) desk.onSave(plan);
  };
  return (
    <>
      {main ? (
        <MainButton disabled={desk.saving || !!lock} why={why && "job-why"} onClick={press}>
          {name}
        </MainButton>
      ) : (
        <button type="button" disabled={desk.saving || !!lock} aria-describedby={why && "job-why"} onClick={press} className={PLAIN_BUTTON}>
          {name}
        </button>
      )}
      {why && <Hint id="job-why">{why}</Hint>}
    </>
  );
}

/** 글을 보내지 않고 저장만 한다. */
function Quiet({ desk, name, make, lock, className = TEXT_BUTTON }: { desk: Desk; name: string; make: MakePlan; lock?: string; className?: string }) {
  const press = () => {
    const plan = make();
    if (plan) desk.onSave(plan);
  };
  return (
    <button type="button" disabled={desk.saving || !!lock} onClick={press} className={className}>
      {name}
    </button>
  );
}

const relabel = (make: MakePlan, label: (plan: SavePlan) => string): MakePlan => () => {
  const plan = make();
  return plan && { ...plan, label: label(plan) };
};

interface PaneProps {
  desk: Desk;
  make: MakePlan;
}

const TITLES: Record<TellKind, string> = {
  won: "고객에게 이렇게 알려 드리세요",
  lost: "고객에게 결과를 이렇게 알려 드리세요",
  apply: "고객에게 이렇게 알려 드리세요",
};

/** 결과나 신청을 저장하면서 고객에게 알린다. 금액을 고치면 글 속 금액도 바뀐다. */
export function TellPane({ desk, make, kind, won = null, lock, more }: PaneProps & { kind: TellKind; won?: number | null; lock?: string; more?: ReactNode }) {
  const { view, line, policy, draft, send, edit, copy } = desk;
  const tell = tellOf(kind, { me: view.viewer.name, company: line.companyName, policy: policy?.title ?? line.policyTitle, won });
  const mine = draft.tells[kind];
  const text = mine ? swapWon(mine.text, mine.won, won) : tell.sms;
  const put = (next: string) => ({ tells: { ...draft.tells, [kind]: { text: next, won } } });
  const by = (how: string) => relabel(make, (plan) => `${plan.label} · ${how}`);
  const other = by("고객에게 알림");
  return (
    <div className="mt-4 border-t border-wedly-bd pt-3">
      <h4 className="text-wedly-sub font-bold text-wedly-t1">{TITLES[kind]}</h4>
      <label htmlFor="job-tell" className="mt-2 block text-wedly-tablehead font-semibold text-wedly-t2">
        보낼 문자
      </label>
      <textarea id="job-tell" rows={8} value={text} onChange={({ target }) => edit(put(target.value))} className={`mt-1 bg-wedly-bg-page ${AREA}`} />
      {mine && oldWonLeft(text, mine.won, won) && <Hint>글에 적힌 금액도 고쳐 주세요.</Hint>}
      <div className="mt-2">
        <Fold title="전화로 알릴 때 할 말">
          <Lines rows={tell.call} />
        </Fold>
      </div>
      <Acts top="mt-3">
        {send.on ? (
          <>
            <SendButton desk={desk} name="문자 보내고 다음 고객" make={by("문자로 알림")} text={text} field="job-tell" keep={put(text)} lock={lock} other={{ name: "다른 방법으로 알렸어요 · 다음 고객", make: other }} />
            <Quiet desk={desk} name="전화로 알렸어요 · 다음 고객" make={by("전화로 알림")} lock={lock} className={PLAIN_BUTTON} />
          </>
        ) : (
          <>
            <ByHand desk={desk} name="알렸어요 · 다음 고객" make={other} lock={lock} />
            <button type="button" onClick={() => void copy(text)} className={PLAIN_BUTTON}>
              복사
            </button>
          </>
        )}
        {more}
      </Acts>
    </div>
  );
}

const LEFT = "전화를 안 받아 문자를 남김";

/** 전화를 안 받을 때 남길 글. 글 없이 넘어갈 수도 있다. */
export function MissedPane({ desk, make, note }: PaneProps & { note: string }) {
  const { talk, draft, send, edit, copy } = desk;
  const text = draft.leave ?? talk.missed;
  const left = relabel(make, () => LEFT);
  return (
    <div className="mt-2">
      <label htmlFor="job-leave" className="block text-wedly-tablehead font-semibold text-wedly-t2">
        남길 문자
      </label>
      <textarea id="job-leave" rows={5} value={text} onChange={({ target }) => edit({ leave: target.value })} className={`mt-1 bg-wedly-bg-page ${AREA}`} />
      {note && <Hint>{note}</Hint>}
      <Acts top="mt-3">
        {send.on ? (
          <SendButton desk={desk} name="문자 보내고 다음 고객" make={left} text={text} field="job-leave" keep={{ leave: text }} other={{ name: "다른 방법으로 남겼어요 · 다음 고객", make: left }} />
        ) : (
          <>
            <ByHand desk={desk} name="남겼어요 · 다음 고객" make={left} />
            <button type="button" onClick={() => void copy(text)} className={PLAIN_BUTTON}>
              복사
            </button>
          </>
        )}
        <Quiet desk={desk} name="문자 없이 다음 고객" make={make} className={send.on ? PLAIN_BUTTON : TEXT_BUTTON} />
      </Acts>
    </div>
  );
}
