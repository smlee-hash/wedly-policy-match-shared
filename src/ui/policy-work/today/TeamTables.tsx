"use client";

// 우리 팀 화면의 표 — 지금 손대야 할 고객, 담당 정하기. 좁은 화면에서는 줄마다 한 묶음이 된다.
import { useMemo, useState, type ReactNode } from "react";
import { RiCheckLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { ownerChoices } from "../duty/duty-form";
import type { WorkView } from "../screen-types";
import { STEP_NAMES } from "./today-look";
import type { TeamStop } from "./team-plan";
import { stopDays, stopWhy } from "./team-text";
import { exactWon, listName } from "./today-text";
import type { Assign, Nudge } from "./use-team";

/** 처음에 보이는 줄 수. 나머지는 눌러서 편다. */
const FIRST = 10;
const FEW = 5;

const HEAD = "border-b border-separator-border-strong px-3 pb-2 font-medium first:pl-0 last:pr-0";
const ROW = "border-b border-separator-border last:border-b-0 max-[861px]:grid max-[861px]:grid-cols-[minmax(0,1fr)_auto] max-[861px]:gap-x-2 max-[861px]:gap-y-1 max-[861px]:py-4";
const CELL = "px-3 py-3 align-top first:pl-0 last:pr-0 max-[861px]:p-0";
const RIGHT = `${CELL} whitespace-nowrap text-right tabular-nums`;
const FULL = "max-[861px]:col-span-2";

const Table = ({ heads, children }: { heads: { name: string; right?: boolean; hidden?: boolean }[]; children: ReactNode }) => (
  <table className="w-full text-left max-[861px]:block">
    <thead className="text-body-2-medium text-text-secondary max-[861px]:sr-only">
      <tr>
        {heads.map(({ name, right, hidden }) => (
          <th key={name} scope="col" className={`${HEAD} ${right ? "whitespace-nowrap text-right" : ""}`}>
            {hidden ? <span className="sr-only">{name}</span> : name}
          </th>
        ))}
      </tr>
    </thead>
    <tbody className="text-body-regular text-text-primary max-[861px]:block">{children}</tbody>
  </table>
);

/** 좁은 화면에는 머리 줄이 안 보여 값 앞에 이름을 붙인다. */
const Label = ({ text }: { text: string }) => (
  <span className="mr-1.5 hidden text-body-2-regular text-text-secondary max-[861px]:inline">{text}</span>
);

const None = ({ children }: { children: ReactNode }) => <p className="break-keep text-body-regular text-text-secondary">{children}</p>;

const Done = ({ children }: { children: ReactNode }) => (
  <span className="flex items-center gap-2 break-keep text-body-regular text-text-secondary">
    <RiCheckLine aria-hidden className="size-4 shrink-0 text-accent-600" />
    {children}
  </span>
);

const More = ({ count, unit, onClick }: { count: number; unit: string; onClick: () => void }) =>
  count > 0 && (
    <Button size="small" variant="ghost" onClick={onClick} className="mt-2 max-sm:h-10">
      {`${count}${unit} 더 보기`}
    </Button>
  );

interface StopRowsProps {
  today: string;
  nudge: Nudge;
  stops: TeamStop[];
  /** 고객이면 「곳」, 고객사와 이어지지 않은 일이면 「건」. */
  unit: string;
  empty: string;
  onOpen: (line: DutyLine) => void;
}

export function StopRows({ today, nudge, stops, unit, empty, onOpen }: StopRowsProps) {
  const [all, setAll] = useState(false);
  if (stops.length === 0) return <None>{empty}</None>;
  // 오늘 마감은 순서가 뒤여도 접어 두지 않는다.
  const shown = all ? stops : stops.filter((stop, at) => at < FIRST || stop.closing);
  const stakes = shown.some(({ stake }) => stake !== null);
  const heads = [{ name: "고객사" }, { name: "왜 멈췄나요" }, { name: "담당" }, ...(stakes ? [{ name: "걸린 성공보수", right: true }] : []), { name: "할 수 있는 일", hidden: true }];
  return (
    <>
      <Table heads={heads}>
        {shown.map(({ line, step, days, closing, blocked, more, stake, over }) => {
          const told = nudge.told.has(line.id);
          const passed = stopDays({ line, days }, today);
          const { memo } = (line as { blocked?: { memo?: string } | null }).blocked ?? {};
          return (
            <tr key={line.id} className={ROW}>
              <td className={`${CELL} ${FULL}`}>
                <b className="block break-keep text-body-semibold">{listName(line)}</b>
                {line.customerKey && <span className="text-body-2-regular text-text-secondary">{`${STEP_NAMES[step - 1]} 단계${over ? " · 업무가 끝난 고객" : ""}`}</span>}
              </td>
              <td className={`${CELL} ${FULL} break-keep`}>
                {stopWhy(line, today)}
                {closing ? (
                  <b className="block text-body-semibold">오늘 마감</b>
                ) : (
                  passed && <b className={cx("block text-body-semibold", days > 0 && "text-status-rose-text")}>{passed}</b>
                )}
                {blocked && memo && <span className="block text-body-2-regular text-text-secondary">{`남긴 말: ${memo}`}</span>}
                {more > 0 && <span className="block text-body-2-regular text-text-secondary">{`손대야 할 일 ${more}건 더`}</span>}
              </td>
              <td className={`${CELL} break-keep`}>
                <Label text="담당" />
                {line.ownerName || "없음"}
              </td>
              {stakes && (
                <td className={RIGHT}>
                  <Label text="걸린 성공보수" />
                  {stake === null ? <span className="text-text-tertiary">아직 모름</span> : exactWon(stake)}
                </td>
              )}
              <td className={`${CELL} ${FULL}`}>
                <div className="flex items-center justify-end gap-2 max-[861px]:mt-1 max-[861px]:flex-wrap max-[861px]:justify-start">
                  {(told || nudge.can(line)) && (
                    <Button size="small" variant="secondary" disabled={told || nudge.busy !== null} aria-label={`${listName(line)} ${told ? "담당에게 알렸어요" : "담당에게 알리기"}`} onClick={() => void nudge.tell(line)} className="max-sm:h-10">
                      {told ? "알렸어요" : "담당에게 알리기"}
                    </Button>
                  )}
                  <Button size="small" variant="secondary" aria-label={`${listName(line)} ${line.customerKey ? "고객" : "할 일"} 열기`} onClick={() => onOpen(line)} className="max-sm:h-10">
                    {line.customerKey ? "고객 열기" : "할 일 열기"}
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </Table>
      <More count={stops.length - shown.length} unit={unit} onClick={() => setAll(true)} />
    </>
  );
}

const WHY: Readonly<Record<string, string>> = {
  no_account: "담당자의 계정이 없습니다",
  no_reviewer: "안에서 확인할 담당이 없습니다",
};

/** 담당을 정하기 전에 거치는 해피콜. 기록을 주지 않는 앱과 읽지 못한 때에는 나누지 않는다. */
const isBeforeCall = ({ facts }: DutyLine): boolean => facts.happycall === "not_yet";
/** 계약금 입금과 해피콜 기록을 읽지 못한 고객. 해피콜을 마쳤다고 하지 않는다. */
const isCallUnread = ({ facts }: DutyLine): boolean => facts.happycall === null;

interface OwnerRowsProps {
  /** 묶음 이름. 비우면 묶음을 나누지 않는다. */
  name?: string;
  note: string | null;
  lines: readonly DutyLine[];
  /** 줄 오른쪽의 단추. */
  children: (line: DutyLine) => ReactNode;
}

function OwnerRows({ name, note, lines, children }: OwnerRowsProps) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, FEW);
  if (lines.length === 0) return null;
  return (
    <section aria-label={name}>
      {name && (
        <h3 className="text-body-semibold text-text-primary">
          {name} <span className="tabular-nums text-text-secondary">{`${lines.length}곳`}</span>
        </h3>
      )}
      {note && <p className="break-keep text-body-2-regular text-text-secondary">{note}</p>}
      <ul className="divide-y divide-separator-border">
        {shown.map((line) => (
          <li key={line.id} className="grid grid-cols-[minmax(200px,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 max-[861px]:grid-cols-1">
            <div className="min-w-0">
              <b className="block break-keep text-body-semibold text-text-primary">{listName(line)}</b>
              {WHY[line.reason] && <span className="break-keep text-body-2-regular text-text-secondary">{WHY[line.reason]}</span>}
            </div>
            {children(line)}
          </li>
        ))}
      </ul>
      <More count={lines.length - shown.length} unit="곳" onClick={() => setAll(true)} />
    </section>
  );
}

interface AssignProps {
  view: WorkView;
  assign: Assign;
  unread: boolean;
  /** 고객사 정보를 연다. */
  onOpen: (line: DutyLine) => void;
}

export function AssignOwners({ view, assign: { left, given, busy, give }, unread, onOpen }: AssignProps) {
  const choices = useMemo(() => ownerChoices([...view.index.companies.values()]), [view.index]);
  if (left.length === 0 && given.length === 0) {
    return unread ? <None>읽은 고객 가운데 담당을 정할 곳은 없습니다.</None> : <Done>담당을 정할 고객이 없습니다.</Done>;
  }
  const knowsCall = left.some(({ facts }) => typeof facts.happycall === "string");
  const picks = (line: DutyLine) => (
    <div role="group" aria-label={`${listName(line)} 담당 고르기`} className="flex flex-wrap gap-1.5">
      {choices.map(({ name }) => (
        <Button key={name} size="small" variant="secondary" disabled={busy !== null || view.endpoints.duty === undefined} onClick={() => void give(line, name)} className="max-sm:h-10">
          {name}
        </Button>
      ))}
      {choices.length === 0 && <None>고를 수 있는 담당이 아직 없습니다.</None>}
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      {given.length > 0 && (
        <ul className="-my-1.5 divide-y divide-separator-border">
          {/* 방금 정한 고객은 체크로 남겨 무엇을 했는지 보인다. */}
          {given.map(({ line, name }) => (
            <li key={line.id} className="py-3">
              <Done>{`${listName(line)} · ${name}`}</Done>
            </li>
          ))}
        </ul>
      )}
      <OwnerRows
        name={knowsCall ? "해피콜 완료" : undefined}
        note={knowsCall ? "담당 컨설턴트를 정해 주세요." : null}
        lines={left.filter((line) => !isBeforeCall(line) && !isCallUnread(line))}
      >
        {picks}
      </OwnerRows>
      <OwnerRows
        name={knowsCall ? "해피콜 기록을 읽지 못함" : undefined}
        note="계약금 입금과 해피콜 기록을 읽지 못했습니다. 확인한 뒤 담당을 정해 주세요."
        lines={left.filter(isCallUnread)}
      >
        {picks}
      </OwnerRows>
      <OwnerRows name="해피콜 전" note="해피콜을 먼저 하고 고객사 정보의 「해피콜 진행 여부」에 체크하면 담당을 정할 수 있습니다." lines={left.filter(isBeforeCall)}>
        {(line) => (
          <Button size="small" variant="secondary" aria-label={`${listName(line)} 고객사 정보 열기`} onClick={() => onOpen(line)} className="justify-self-start max-sm:h-10">
            고객사 정보
          </Button>
        )}
      </OwnerRows>
    </div>
  );
}
