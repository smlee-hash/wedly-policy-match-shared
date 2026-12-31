"use client";

// 담당자가 「전체」일 때의 「오늘 할 일」 — 누가 잘하고 있는지, 컨설턴트마다 고객이 관리되는지, 지금 손대야 할 고객, 담당 정하기.
import { useMemo, useState } from "react";
import { cx } from "@wedly/ui-shared/design/cx";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { FOCUS, Panel, Sheet } from "../kit";
import { missedPatch, ownerTodayPatch } from "../owner/owner-view";
import type { WorkView } from "../screen-types";
import { TeamBest } from "./TeamBest";
import { TeamPeople } from "./TeamPeople";
import { AssignOwners, StopRows } from "./TeamTables";
import { teamBest, teamPeople } from "./team-people";
import { teamPlan, type TeamPlan } from "./team-plan";
import { exactWon } from "./today-text";
import { useAssign, useNudge, useTeamMoney } from "./use-team";

export function TeamToday({ view, onLoose }: { view: WorkView; onLoose: () => void }) {
  const { data, index, signals, today, go } = view;
  const money = useTeamMoney(view);
  const { fees, rates, stakes } = money;
  const { plan, people, all } = useMemo(() => {
    const input = { index, today, signals, stakes, fees };
    const made = teamPlan(input);
    return { plan: made, ...teamPeople(input, made) };
  }, [index, today, signals, stakes, fees]);
  const best = useMemo(() => teamBest(people, { fees, rates }), [people, fees, rates]);
  const unread = data.failed.length > 0 || (data.duties?.failed.length ?? 0) > 0;
  const nobody = data.duties?.noOwner.filter(Boolean).length ?? 0;
  const assign = useAssign(view, plan.ownerless);
  const open = (name: string) => (name ? go(ownerTodayPatch(name)) : onLoose());

  return (
    <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
      {unread && (
        <div role="alert">
          <Sheet className="break-keep border border-border-card text-body-regular text-text-primary">일부 고객의 할 일을 읽지 못했습니다. 아래 숫자가 실제보다 적을 수 있습니다.</Sheet>
        </div>
      )}
      <TeamBest best={best} money={money} onOpen={open} />
      <TeamPeople people={people} all={all} money={money} onOpen={open} />
      <Stops view={view} plan={plan} unread={unread} />
      {view.noAssign ? (
        nobody > 0 && (
          <Panel label="담당 없는 고객">
            <p className="break-keep text-body-regular text-text-secondary">
              <b className="text-body-semibold text-text-primary">{`담당 없는 고객이 ${nobody}곳 있습니다.`}</b> 담당이 정해질 때까지 아무에게도 할 일이 나오지 않습니다.
            </p>
          </Panel>
        )
      ) : (
        <Panel label="담당 정하기" title={assign.left.length > 0 ? `담당 정하기 ${assign.left.length}곳` : "담당 정하기"} note="계약금이 들어온 고객만 나옵니다. 이름을 누르면 바로 정해집니다.">
          <AssignOwners view={view} assign={assign} unread={unread} onOpen={(line) => openCompanyOf(view, line)} />
        </Panel>
      )}
    </div>
  );
}

/** 고객사 정보를 연다. 그 화면이 없는 앱과 고객사를 모르는 일은 할 일을 연다. */
function openCompanyOf({ index, viewer, openCompany, go }: WorkView, line: DutyLine) {
  const company = index.companies.get(line.customerKey);
  if (company && openCompany) return openCompany(company);
  go(line.customerKey ? missedPatch(viewer, line.customerKey) : { dutyId: line.id });
}

/** 고객사를 모르는 일만 모아 보는 칸. 단계 번호(0~7)와 겹치지 않는다. */
const LOOSE = -1;

/** 지금 손대야 할 곳. 고객 단계를 고르면 그 단계의 고객만 보인다. */
function Stops({ view, plan: { steps, stops, loose }, unread }: { view: WorkView; plan: TeamPlan; unread: boolean }) {
  const { today } = view;
  const nudge = useNudge(view);
  const [picked, setPicked] = useState(0);
  // 보고 있던 「고객사 모름」이 새 자료에서 없어지면 「전체」로 돌아간다.
  if (picked === LOOSE && loose.length === 0) setPicked(0);
  const unlinked = picked === LOOSE;
  const step = steps.find((one) => one.step === picked);
  const shown = unlinked ? loose : step ? stops.filter((stop) => stop.step === step.step) : stops;
  const calm = loose.length > 0 ? "멈춘 고객이 없습니다. 고객사를 모르는 할 일은 「고객사 모름」에 있습니다." : "멈춘 고객이 없습니다. 모두 잘 가고 있습니다.";
  const none = unread ? "읽은 고객 가운데 멈춘 곳은 없습니다." : calm;
  const empty = !step ? none : step.count > 0 ? `${step.name} 단계에는 멈춘 고객이 없습니다.` : `${step.name} 단계에는 지금 고객이 없습니다.`;
  const choices = [
    { step: 0, name: "전체", n: stops.length },
    ...steps.map((one) => ({ step: one.step, name: one.name, n: stops.filter((stop) => stop.step === one.step).length })),
    ...(loose.length > 0 ? [{ step: LOOSE, name: "고객사 모름", n: loose.length }] : []),
  ];
  return (
    <Panel title="지금 손대야 할 곳" note="오래 멈춘 고객부터 보여 드립니다.">
      <div role="group" aria-label="단계 고르기" className="mb-4 flex flex-wrap gap-1.5">
        {choices.map(({ step: to, name, n }) => (
          <button
            key={to}
            type="button"
            aria-pressed={picked === to}
            onClick={() => setPicked(to)}
            className={cx(
              "min-h-8 rounded-lg border px-3 text-body-medium transition-colors duration-150 max-sm:min-h-10",
              FOCUS,
              picked === to ? "border-accent-500 bg-pill-tab-blue-selected-background text-accent-600" : "border-border-card text-text-secondary hover:bg-background-primary-hover hover:text-text-primary",
            )}
          >
            {name} <span className="tabular-nums">{n}</span>
          </button>
        ))}
      </div>
      {unlinked && <p className="mb-3 break-keep text-body-2-regular text-text-secondary">어느 고객사의 일인지 아직 모르는 할 일입니다.</p>}
      {step?.stake && <p className="mb-3 break-keep text-body-2-regular text-text-secondary">{`${step.name} 단계에 걸린 성공보수 ${exactWon(step.stake.sum)} · 금액을 아는 ${step.stake.known}곳 합계`}</p>}
      <StopRows
        key={picked}
        today={today}
        nudge={nudge}
        stops={shown}
        unit={unlinked ? "건" : "곳"}
        empty={empty}
        onOpen={(line) => openCompanyOf(view, line)}
      />
    </Panel>
  );
}
