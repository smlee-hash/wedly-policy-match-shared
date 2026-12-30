"use client";

// 컨설턴트마다 한 줄 — 맡은 고객이 관리되고 있는지, 고객이 지금 어느 단계에 있는지, 이번 달에 받은 성공보수.
import type { ReactNode } from "react";
import { cx } from "@wedly/ui-shared/design/cx";
import { Panel } from "../kit";
import { Name } from "./TeamBest";
import { STEP_NAMES } from "./today-look";
import type { TeamPerson } from "./team-people";
import { exactWon } from "./today-text";
import type { TeamMoney } from "./use-team";

// 옆 메뉴를 펴면 창이 넓어도 자리가 좁다. 창 폭이 아니라 이 칸의 폭으로 배치를 고른다.
const GRID = "grid gap-x-6 gap-y-4 @min-[576px]:grid-cols-2";
const COLS = { money: "@min-[832px]:grid-cols-[9rem_minmax(0,5fr)_minmax(0,6fr)_8rem]", plain: "@min-[832px]:grid-cols-[9rem_minmax(0,5fr)_minmax(0,6fr)]" };
/** 두 칸일 때 한 줄을 다 쓴다. */
const WHOLE = "@min-[576px]:col-span-2 @min-[832px]:col-span-1";
const HEADS = ["컨설턴트", "고객 관리", "고객이 지금 있는 단계", "이번 달 성공보수"] as const;
/** 단계 막대의 가장 높은 칸(px). 고객이 하나라도 있으면 `LEAST` 만큼은 보인다. */
const TALL = 44;
const LEAST = 3;

/** 색은 뜻에 고정한다 — 빨강은 관리 안 됨, 파랑은 관리되고 있음, 회색은 모름. */
const LOST = "bg-status-rose-text";
const KEPT = "bg-accent-500";
const UNKNOWN = "bg-background-quaternary-default";

export function TeamPeople({ people, all, money: { fees, hidden, reading }, onOpen }: { people: TeamPerson[]; all: TeamPerson; money: Pick<TeamMoney, "fees" | "hidden" | "reading">; onOpen: (name: string) => void }) {
  const grid = cx(GRID, hidden ? COLS.plain : COLS.money);
  // 사람끼리 견줄 수 있게 막대 높이의 기준을 모두 같게 둔다.
  const peak = Math.max(1, ...people.flatMap(({ steps }) => steps.map(({ count }) => count)));
  return (
    <Panel title="컨설턴트별 고객 관리" note="「관리되고 있음」은 7일 안에 연락이 오갔거나 다음에 연락할 날을 정해 둔 고객입니다. 둘 다 없으면 「관리 안 됨」입니다.">
      {people.length === 0 ? (
        <p className="break-keep text-body-regular text-text-secondary">아직 고객을 맡은 컨설턴트가 없습니다.</p>
      ) : (
        <div className="@container">
          <div aria-hidden className={cx(grid, "border-b border-separator-border-strong pb-2 text-body-2-medium text-text-secondary @max-[832px]:hidden")}>
            {(hidden ? HEADS.slice(0, 3) : HEADS).map((name) => (
              <span key={name} className={name === HEADS[3] ? "text-right" : undefined}>
                {name}
              </span>
            ))}
          </div>
          <ul className="divide-y divide-separator-border">
            {people.map((person) => (
              <Row key={person.name} person={person} grid={grid} peak={peak} money={!hidden && person.name && <Paid amount={person.paid} reading={reading} />}>
                <Name name={person.name} onOpen={onOpen} className="text-headline-semibold text-text-primary">
                  {person.name || "담당 없음"}
                </Name>
              </Row>
            ))}
            {(people.length > 1 || (!hidden && (fees?.undated ?? 0) > 0)) && (
              <Row person={all} grid={grid} peak={Math.max(1, ...all.steps.map(({ count }) => count))} money={!hidden && <Paid amount={fees && fees.total} reading={reading} undated={fees?.undated} />}>
                <b className="text-headline-semibold text-text-primary">우리 팀 전체</b>
              </Row>
            )}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function Row({ person, grid, peak, money, children }: { person: TeamPerson; grid: string; peak: number; money: ReactNode; children: ReactNode }) {
  const { name, customers, finished, total, steps } = person;
  return (
    <li className={cx(grid, "py-5 first:pt-4 last:pb-1")}>
      <div className={cx("min-w-0", WHOLE)}>
        {children}
        <p className="mt-1 break-keep text-body-2-regular text-text-secondary">{`${name ? "맡은 고객" : "고객"} ${customers}곳`}</p>
        <p className="break-keep text-body-2-regular text-text-secondary">{total > 0 ? `오늘 할 일 ${finished}/${total}건 끝냄` : "오늘 할 일 없음"}</p>
      </div>
      <Part title={HEADS[1]}>
        <Care person={person} />
      </Part>
      <Part title={HEADS[2]} className={customers === 0 ? "@max-[832px]:hidden" : undefined}>
        <ol className="grid grid-cols-7 gap-x-1.5 gap-y-3 max-sm:grid-cols-4">
          {steps.map((step, at) => (
            <Step key={STEP_NAMES[at]} name={STEP_NAMES[at]} step={step} peak={peak} />
          ))}
        </ol>
      </Part>
      {money && (
        <Part title={HEADS[3]} className={cx(WHOLE, "@min-[832px]:text-right")}>
          {money}
        </Part>
      )}
    </li>
  );
}

/** 넓은 화면에서는 머리 줄이 이름을 대신해 화면 낭독에만 남긴다. */
const Part = ({ title, className, children }: { title: string; className?: string; children: ReactNode }) => (
  <div className={cx("min-w-0", className)}>
    <h4 className="mb-1.5 text-body-regular text-text-secondary @min-[832px]:sr-only">{title}</h4>
    {children}
  </div>
);

const Swatch = ({ className }: { className: string }) => <i aria-hidden className={cx("mr-1.5 inline-block size-2 shrink-0 rounded-sm", className)} />;

function Care({ person: { name: owner, customers, care, overdue } }: { person: TeamPerson }) {
  if (customers === 0) return <p className="break-keep text-body-regular text-text-secondary">{owner ? "맡은 고객이 없습니다." : "고객이 없습니다."}</p>;
  const late = overdue !== null && overdue > 0 && <p className="break-keep">{`기한 지난 일이 있는 고객 ${overdue}곳`}</p>;
  if (!care) {
    return (
      <div className="text-body-2-regular text-text-secondary">
        <p className="text-body-regular">관리되고 있는지 아직 모름</p>
        {late}
      </div>
    );
  }
  const { kept, lost, unknown, silent, never, unread, fresh } = care;
  const noRecord = unknown - fresh - unread;
  // 모두 기록이 없으면 수를 되풀이하지 않고 까닭을 한 문장으로 적는다.
  const dark = noRecord === customers;
  // 기록이 하나도 없는 사람에게 「관리 안 됨 0곳」이라고 적으면 잘하고 있다는 말로 읽힌다.
  const blind = kept + lost === 0;
  const facts = [
    { name: "관리 안 됨", n: lost, fill: LOST, bad: true, show: !blind },
    { name: "관리되고 있음", n: kept, fill: KEPT, bad: false, show: !blind },
    { name: "알 수 없음", n: unknown, fill: UNKNOWN, bad: false, show: unknown > 0 },
  ].filter(({ show }) => show);
  const cut = [silent > 0 && `7일 넘게 연락 없음 ${silent}곳`, never > 0 && `한 번도 연락 없음 ${never}곳`].filter(Boolean);
  const doubt = [noRecord > 0 && `연락 기록 없음 ${noRecord}곳`, unread > 0 && `기록을 읽지 못함 ${unread}곳`, fresh > 0 && `아직 연락이 오가기 전 ${fresh}곳`].filter(Boolean);
  return (
    <>
      <dl className="grid grid-cols-3 gap-x-4">
        {facts.map(({ name, n, bad, fill }) => (
          <div key={name} className="flex flex-col-reverse justify-end gap-0.5">
            <dt className="flex items-center break-keep text-body-2-regular text-text-secondary">
              <Swatch className={fill} />
              {name}
            </dt>
            <dd className={cx("text-title-2-semibold tabular-nums", n === 0 ? "text-text-tertiary" : bad ? "text-status-rose-text" : "text-text-primary")}>
              {n}
              <span className="ml-0.5 text-body-2-regular text-text-secondary">곳</span>
            </dd>
          </div>
        ))}
      </dl>
      <div aria-hidden className="mt-2.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
        {facts.map(({ name, n, fill }) => n > 0 && <i key={name} className={cx("min-w-1", fill)} style={{ flexGrow: n, flexBasis: 0 }} />)}
      </div>
      <div className="mt-2 break-keep text-body-2-regular text-text-secondary">
        {cut.length > 0 && <p>{cut.join(" · ")}</p>}
        {dark ? <p>통화·문자 기록이 모이지 않습니다.</p> : doubt.length > 0 && <p>{`알 수 없음: ${doubt.join(" · ")}`}</p>}
        {late}
      </div>
    </>
  );
}

function Step({ name, step: { count, lost, unknown }, peak }: { name: string; step: TeamPerson["steps"][number]; peak: number }) {
  const parts = [
    { key: "unknown", n: unknown, fill: UNKNOWN },
    { key: "kept", n: count - lost - unknown, fill: KEPT },
    { key: "lost", n: lost, fill: LOST },
  ].filter(({ n }) => n > 0);
  return (
    <li className={cx("min-w-0 text-center", count === 0 && "max-sm:hidden")}>
      <div aria-hidden className="flex flex-col justify-end gap-0.5 border-b border-separator-border-strong" style={{ height: TALL + 1 }}>
        {parts.map(({ key, n, fill }, at) => (
          <i key={key} className={cx("mx-auto block w-6 max-w-full shrink-0", at === 0 && "rounded-t-sm", fill)} style={{ height: Math.max(LEAST, Math.round((n / peak) * (TALL - 2 * (parts.length - 1)))) }} />
        ))}
      </div>
      <p className={cx("mt-1 text-body-semibold tabular-nums", count === 0 ? "text-text-tertiary" : "text-text-primary")}>
        {count}
        <span className="sr-only">곳</span>
      </p>
      <p className="break-keep text-body-2-regular text-text-secondary">{name}</p>
      {lost > 0 && <p className="break-keep text-body-2-regular text-status-rose-text">{`안 됨 ${lost}`}</p>}
      {unknown > 0 && <span className="sr-only">{`알 수 없음 ${unknown}곳`}</span>}
    </li>
  );
}

/** 입금 기록이 없는 사람은 0원이 아니라 「아직 모름」이다. */
const Paid = ({ amount, reading, undated = 0 }: { amount: number | null; reading: boolean; undated?: number }) => (
  <>
    <p className={cx("break-keep text-headline-semibold tabular-nums", amount ? "text-text-primary" : "text-text-tertiary")}>{amount === null ? (reading ? "읽는 중" : "아직 모름") : exactWon(amount)}</p>
    {undated > 0 && <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">{`입금일을 안 적은 ${exactWon(undated)}은 빠졌습니다.`}</p>}
  </>
);
