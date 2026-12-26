"use client";

// 대표 · 팀장의 「오늘 할 일」 — 숫자 넷, 고객이 지금 있는 단계, 손대야 할 곳, 컨설턴트별 오늘, 담당 정하기.
import { useMemo, useState, type ReactNode } from "react";
import { missedPatch, ownerTodayPatch } from "../owner/owner-view";
import type { WorkView } from "../screen-types";
import { AssignOwners, OwnerRows, StopRows } from "./TeamTables";
import { Num, RING, TEXT_BUTTON } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";
import { teamPlan, type TeamPlan, type TeamStep } from "./team-plan";
import { unbroken, wonText } from "./today-text";
import { useNudge, useTeamMoney, type TeamMoney } from "./use-team";

const CARD = "rounded-wedly-card border border-wedly-bd bg-white shadow-wedly-resting";

/** 구역 하나 — 제목 줄과 내용. */
const Section = ({ id, title, note, action, children }: { id: string; title: string; note?: string; action?: ReactNode; children: ReactNode }) => (
  <section aria-labelledby={id} className={`min-w-0 px-5 py-4 max-[861px]:px-4 ${CARD}`}>
    <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 id={id} className="text-wedly-section font-bold text-wedly-t1">
        {title}
      </h2>
      {note && <p className="min-w-0 flex-1 break-keep text-wedly-tablehead text-wedly-t2 max-[861px]:basis-full">{note}</p>}
      {action}
    </div>
    {children}
  </section>
);

export function TeamToday({ view, now, onLoose }: { view: WorkView; now: string; onLoose: () => void }) {
  const { data, index, state, signals, today, viewer, go } = view;
  const { fees, stakes } = useTeamMoney(view);
  const nudge = useNudge(view);
  const plan = useMemo(() => teamPlan({ index, state, today, now, signals, stakes, fees }), [index, state, today, now, signals, stakes, fees]);
  const [picked, setPicked] = useState<number | null>(null);
  const step = plan.steps.find((one) => one.step === picked) ?? null;
  const unread = data.failed.length > 0 || (data.duties?.failed.length ?? 0) > 0;
  const nobody = data.duties?.noOwner.filter(Boolean).length ?? 0;
  const known = Object.values(stakes ?? {}).some((stake) => stake.known > 0);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {unread && (
        <p role="alert" className="break-keep rounded-wedly-inner border border-wedly-bd bg-white px-4 py-3 text-wedly-sub text-wedly-t1">
          일부 고객의 할 일을 읽지 못했어요. 아래 숫자가 실제보다 적을 수 있어요.
        </p>
      )}
      <Totals plan={plan} fees={fees} canTell={nudge.on} />
      <Section id="team-steps" title="고객이 지금 있는 단계" note="빨간 칸은 일이 멈춘 단계예요. 누르면 그 단계만 볼 수 있어요. 고객마다 가장 급한 일이 있는 단계 한 곳에만 넣었어요.">
        <div className="grid grid-cols-7 gap-3 max-[861px]:grid-cols-2 max-[861px]:gap-2">
          {plan.steps.map((one, at) => (
            <StepCell key={one.step} step={one} known={known} pressed={picked === one.step} last={at === plan.steps.length - 1} onPress={() => setPicked(picked === one.step ? null : one.step)} />
          ))}
        </div>
      </Section>
      <Section
        id="team-stops"
        title={step ? `지금 손대야 할 곳 — ${step.name}` : "지금 손대야 할 곳"}
        note="오래 멈춘 고객부터 보여 드려요."
        action={
          step && (
            <button type="button" onClick={() => setPicked(null)} className={TEXT_BUTTON}>
              모두 보기
            </button>
          )
        }
      >
        <StopRows
          key={picked ?? 0}
          today={today}
          nudge={nudge}
          stops={step ? plan.stops.filter((stop) => stop.step === step.step) : plan.stops}
          stakes={known}
          empty={step ? (step.count > 0 ? `${step.name} 단계에는 멈춘 고객이 없어요. ${step.status}.` : `${step.name} 단계에는 지금 고객이 없어요.`) : unread ? "읽은 고객 가운데 멈춘 곳은 없어요." : "멈춘 고객이 없어요. 모두 잘 가고 있어요."}
          onOpen={(line) => go(line.customerKey ? missedPatch(viewer, line.customerKey) : { dutyId: line.id })}
        />
      </Section>
      <Section id="team-owners" title="컨설턴트별 오늘" note="늦은 일이 많은 사람부터 도와주세요. 이름을 누르면 그 사람의 할 일을 볼 수 있어요.">
        <OwnerRows owners={plan.owners} paid={fees !== null} onOpen={(name) => (name ? go(ownerTodayPatch(name)) : onLoose())} />
      </Section>
      {view.noAssign ? (
        nobody > 0 && (
          <p className={`break-keep px-5 py-4 text-wedly-sub text-wedly-t1 ${CARD}`}>
            <b className="font-semibold">{`담당 없는 고객이 ${nobody}곳 있어요.`}</b> 담당이 정해질 때까지 아무에게도 할 일이 안 나와요.
          </p>
        )
      ) : (
        <Section id="team-assign" title={plan.ownerless.length > 0 ? `담당 정하기 ${plan.ownerless.length}곳` : "담당 정하기"} note="담당이 없으면 아무에게도 할 일이 안 나와요. 이름을 누르면 바로 정해져요.">
          <AssignOwners view={view} lines={plan.ownerless} unread={unread} />
        </Section>
      )}
    </div>
  );
}

function Totals({ plan, fees, canTell }: { plan: TeamPlan; fees: TeamMoney["fees"]; canTell: boolean }) {
  const { today, missed } = plan;
  const lateNote = canTell ? "아래 표에서 담당에게 알릴 수 있어요" : "아래 표에서 어느 고객인지 볼 수 있어요";
  const late = today?.late ?? null;
  const from = fees?.rows.length ? `컨설턴트 ${fees.rows.length}명이 받은 돈을 모두 더했어요` : "이번 달에 들어온 성공보수가 아직 없어요";
  const undated = fees && fees.undated > 0 ? `. 입금일을 안 적은 ${unbroken(wonText(fees.undated))}은 빠졌어요` : "";
  return (
    <section aria-label="오늘 우리 팀" className="grid grid-cols-4 gap-3 max-[861px]:grid-cols-2 max-[861px]:gap-2">
      <Total name="이번 달 받은 성공보수" note={fees ? from + undated : "입금 기록을 아직 읽지 못했어요"}>
        {fees ? <Amount won={fees.total} /> : <Unknown text="아직 모름" />}
      </Total>
      <Total name="오늘 할 일" note="지금까지 끝낸 일 / 오늘 할 일">
        {today ? <Num value={today.finished} unit={`/ ${today.total.toLocaleString("ko-KR")}건`} className="text-wedly-value" /> : <Unknown />}
      </Total>
      <Total name="늦은 일" bad={!!late} note={late ? lateNote : late === null ? "" : "늦은 일이 없어요"}>
        {late === null ? <Unknown /> : <Num value={late} unit="건" className={`text-wedly-value ${late ? "text-wedly-red-ink" : ""}`} />}
      </Total>
      <Total name="놓친 고객" bad={!!missed} note={missed ? "다음 할 일이 없거나 약속한 날이 지났어요" : missed === null ? "" : "놓친 고객이 없어요"}>
        {missed === null ? <Unknown /> : <Num value={missed} unit="곳" className={`text-wedly-value ${missed ? "text-wedly-red-ink" : ""}`} />}
      </Total>
    </section>
  );
}

const Unknown = ({ text = "읽지 못했어요" }: { text?: string }) => <b className="text-wedly-value font-bold text-wedly-t2">{text}</b>;

/** 「1,234만 원」처럼 단위만 작게. */
function Amount({ won }: { won: number }) {
  const [, digits, unit] = /^([\d,]+)(.*)$/.exec(wonText(won)) ?? ["", wonText(won), ""];
  return (
    <b className="whitespace-nowrap text-wedly-value font-bold tabular-nums tracking-[-0.02em] text-wedly-t1">
      {digits}
      <small className="ml-0.5 font-semibold tracking-normal text-wedly-t2">{unit}</small>
    </b>
  );
}

const Total = ({ name, note, bad = false, children }: { name: string; note: string; bad?: boolean; children: ReactNode }) => (
  <div className={`flex min-w-0 flex-col items-start gap-1 px-4 py-3.5 ${CARD}`}>
    <span className="break-keep text-wedly-section font-semibold text-wedly-t1">{name}</span>
    {children}
    <span className={`break-keep text-wedly-tablehead ${bad ? "font-semibold text-wedly-red-ink" : "text-wedly-t2"}`}>{note}</span>
  </div>
);

function StepCell({ step, known, pressed, last, onPress }: { step: TeamStep; known: boolean; pressed: boolean; last: boolean; onPress: () => void }) {
  const { name, count, stake, status, stop, late } = step;
  const tone = stop || late ? "text-wedly-red-ink" : count > 0 ? "text-wedly-green-ink" : "text-wedly-t2";
  const edge = pressed ? "border-wedly-accent ring-1 ring-wedly-accent" : stop ? "border-wedly-red" : "border-wedly-bd hover:border-wedly-bd-blue";
  return (
    <div className="relative min-w-0">
      <button type="button" aria-pressed={pressed} onClick={onPress} className={`flex h-full w-full min-w-0 flex-col items-start gap-1 rounded-wedly-inner border bg-white p-3 text-left transition-colors motion-reduce:transition-none ${edge} ${RING}`}>
        <span className="text-wedly-section font-semibold text-wedly-t1">{name}</span>
        <Num value={count} unit="곳" className="text-wedly-value" />
        {known && (
          <span className="min-h-8 break-keep text-wedly-hint tabular-nums text-wedly-t2 max-[861px]:min-h-0">
            {stake && `걸린 성공보수 ${unbroken(wonText(stake.sum))} · 금액을 아는 ${stake.known}곳 합계`}
          </span>
        )}
        <span className={`mt-auto flex items-start gap-1 break-keep text-wedly-tablehead font-semibold ${tone}`}>
          {stop && (
            <span className="mt-px shrink-0">
              <TodayIcon name="warn" size={14} />
            </span>
          )}
          {status}
        </span>
      </button>
      {!last && <i aria-hidden="true" className="absolute -right-2.5 top-1/2 size-[7px] -translate-y-1/2 rotate-45 border-r-2 border-t-2 border-wedly-muted max-[861px]:hidden" />}
    </div>
  );
}
