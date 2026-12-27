"use client";

// 대표 · 팀장 화면의 표 — 손대야 할 곳, 컨설턴트별 오늘, 담당 정하기. 좁은 화면에서는 줄마다 한 묶음이 된다.
import { useMemo, useState, type ReactNode } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { ownerChoices } from "../duty/duty-form";
import type { WorkView } from "../screen-types";
import { Check, PRESS, RING, SMALL_BUTTON, TEXT_BUTTON } from "./TodayBits";
import { STEP_NAMES } from "./today-look";
import type { TeamOwner, TeamStop } from "./team-plan";
import { stopDays, stopWhy } from "./team-text";
import { listName, wonText } from "./today-text";
import { useAssign, type Nudge } from "./use-team";

/** 처음에 보이는 줄 수. 나머지는 눌러서 편다. */
const FIRST = 10;
const FEW = 5;

const HEAD = "bg-wedly-accent px-3 py-2 font-semibold text-white first:rounded-l-xl last:rounded-r-xl";
const ROW = "border-b border-wedly-bd last:border-b-0 max-[861px]:grid max-[861px]:grid-cols-[minmax(0,1fr)_auto] max-[861px]:gap-x-3 max-[861px]:gap-y-1.5 max-[861px]:py-3";
const CELL = "px-3 py-2.5 align-middle max-[861px]:p-0";
const RIGHT = `${CELL} text-right tabular-nums`;
const FULL = "max-[861px]:col-span-2";

const Table = ({ heads, children }: { heads: { name: string; right?: boolean; hidden?: boolean }[]; children: ReactNode }) => (
  <table className="w-full text-left max-[861px]:block">
    <thead className="text-wedly-tablehead max-[861px]:sr-only">
      <tr>
        {heads.map(({ name, right, hidden }) => (
          <th key={name} scope="col" className={`${HEAD} ${right ? "text-right" : ""}`}>
            {hidden ? <span className="sr-only">{name}</span> : name}
          </th>
        ))}
      </tr>
    </thead>
    <tbody className="text-wedly-sub max-[861px]:block">{children}</tbody>
  </table>
);

/** 좁은 화면에는 머리 줄이 안 보여 값 앞에 이름을 붙인다. */
const Label = ({ text }: { text: string }) => (
  <span className="mr-1.5 hidden text-wedly-tablehead font-normal text-wedly-t2 max-[861px]:inline">
    {text}
  </span>
);

const Empty = ({ children }: { children: ReactNode }) => <p className="break-keep py-2 text-wedly-sub text-wedly-t2">{children}</p>;

const More = ({ count, unit, onClick }: { count: number; unit: string; onClick: () => void }) =>
  count > 0 && (
    <button type="button" onClick={onClick} className={`mt-2 ${TEXT_BUTTON}`}>
      {`${count}${unit} 더 보기`}
    </button>
  );

export function StopRows({ today, nudge, stops, stakes, empty, onOpen }: { today: string; nudge: Nudge; stops: TeamStop[]; stakes: boolean; empty: string; onOpen: (line: DutyLine) => void }) {
  const [all, setAll] = useState(false);
  if (stops.length === 0) return <Empty>{empty}</Empty>;
  // 오늘 마감은 순서가 뒤여도 접어 두지 않는다.
  const shown = all ? stops : stops.filter((stop, at) => at < FIRST || stop.closing);
  const heads = [{ name: "고객사" }, { name: "왜 멈췄나요" }, { name: "담당" }, ...(stakes ? [{ name: "걸린 성공보수", right: true }] : []), { name: "할 수 있는 일", hidden: true }];
  return (
    <>
      <Table heads={heads}>
        {shown.map(({ line, step, days, closing, blocked, more, stake }) => {
          const told = nudge.told.has(line.id);
          const passed = stopDays({ line, days }, today);
          const { memo } = (line as { blocked?: { memo?: string } | null }).blocked ?? {};
          return (
            <tr key={line.id} className={ROW}>
              <td className={`${CELL} ${FULL}`}>
                <b className="block break-keep font-semibold text-wedly-t1">{listName(line)}</b>
                <span className="text-wedly-tablehead text-wedly-t2">{`${STEP_NAMES[step - 1]} 단계`}</span>
              </td>
              <td className={`${CELL} ${FULL} break-keep text-wedly-t1`}>
                {stopWhy(line, today)}
                {closing ? (
                  <span className="block text-wedly-tablehead font-semibold text-wedly-t1">오늘 마감</span>
                ) : (
                  passed && <span className={`block text-wedly-tablehead font-semibold ${days > 0 ? "text-wedly-red-ink" : "text-wedly-t2"}`}>{passed}</span>
                )}
                {blocked && memo && <span className="block text-wedly-tablehead text-wedly-t2">{`남긴 말: ${memo}`}</span>}
                {more > 0 && <span className="block text-wedly-tablehead text-wedly-t2">{`손대야 할 일 ${more}건 더`}</span>}
              </td>
              <td className={`${CELL} break-keep text-wedly-t1`}>
                <Label text="담당" />
                {line.ownerName || "없음"}
              </td>
              {stakes && (
                <td className={RIGHT}>
                  <Label text="걸린 성공보수" />
                  {stake === null ? <span className="text-wedly-t2">아직 모름</span> : <b className="font-semibold text-wedly-t1">{wonText(stake)}</b>}
                </td>
              )}
              <td className={`${CELL} ${FULL}`}>
                <div className="flex flex-wrap items-center justify-end gap-2 max-[861px]:justify-start">
                  {(told || nudge.can(line)) && (
                    <button type="button" disabled={told || nudge.busy !== null} aria-label={`${listName(line)} ${told ? "담당에게 알렸어요" : "담당에게 알리기"}`} onClick={() => void nudge.tell(line)} className={SMALL_BUTTON}>
                      {told ? "알렸어요" : "담당에게 알리기"}
                    </button>
                  )}
                  <button type="button" aria-label={`${listName(line)} ${line.customerKey ? "고객" : "할 일"} 열기`} onClick={() => onOpen(line)} className={SMALL_BUTTON}>
                    {line.customerKey ? "고객 열기" : "할 일 열기"}
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </Table>
      <More count={stops.length - shown.length} unit="곳" onClick={() => setAll(true)} />
    </>
  );
}

/** 있으면 빨강, 없으면 초록. 읽지 못했으면 0과 헷갈리지 않게 줄표. */
const Bad = ({ value, unit }: { value: number | null; unit: string }) =>
  value === null ? <span className="text-wedly-t2">—</span> : <b className={`font-semibold ${value > 0 ? "text-wedly-red-ink" : "text-wedly-green-ink"}`}>{`${value.toLocaleString("ko-KR")}${unit}`}</b>;

export function OwnerRows({ owners, paid, onOpen }: { owners: TeamOwner[]; paid: boolean; onOpen: (name: string) => void }) {
  if (owners.length === 0) return <Empty>아직 고객을 맡은 컨설턴트가 없어요.</Empty>;
  const heads = [{ name: "컨설턴트" }, { name: "오늘 끝낸 일" }, { name: "늦은 일", right: true }, { name: "놓친 고객", right: true }, { name: "맡은 고객", right: true }, ...(paid ? [{ name: "이번 달 받은 성공보수", right: true }] : [])];
  return (
    <Table heads={heads}>
      {owners.map(({ name, finished, total, late, missed, customers, paid: money }) => (
        <tr key={name} className={ROW}>
          <td className={`${CELL} ${FULL}`}>
            <button type="button" aria-label={name ? `${name} 할 일 보기` : "담당 없는 할 일 보기"} onClick={() => onOpen(name)} className={`rounded-wedly-btn break-keep text-left font-semibold text-wedly-accent-ink hover:underline ${PRESS} ${RING}`}>
              {name || "담당 없는 일"}
            </button>
          </td>
          <td className={`${CELL} ${FULL}`}>
            <Label text="오늘 끝낸 일" />
            <span className="inline-flex items-center gap-2 whitespace-nowrap tabular-nums text-wedly-t1">
              {`${finished} / ${total}건`}
              <span aria-hidden="true" className="h-1.5 w-24 overflow-hidden rounded-full bg-wedly-bg-gray">
                <i className="block h-full rounded-full bg-wedly-green" style={{ width: `${total ? Math.min(100, (finished / total) * 100) : 0}%` }} />
              </span>
            </span>
          </td>
          <td className={`${RIGHT} max-[861px]:text-left`}>
            <Label text="늦은 일" />
            <Bad value={late} unit="건" />
          </td>
          <td className={RIGHT}>
            <Label text="놓친 고객" />
            <Bad value={missed} unit="곳" />
          </td>
          <td className={`${RIGHT} text-wedly-t1 max-[861px]:text-left`}>
            <Label text="맡은 고객" />
            {`${customers.toLocaleString("ko-KR")}곳`}
          </td>
          {paid && (
            <td className={`${RIGHT} text-wedly-t1`}>
              <Label text="받은 성공보수" />
              {money === null ? <span className="text-wedly-t2">없음</span> : wonText(money)}
            </td>
          )}
        </tr>
      ))}
    </Table>
  );
}

const WHY: Readonly<Record<string, string>> = {
  no_account: "담당자의 계정이 없어요",
  no_reviewer: "안에서 확인할 담당이 없어요",
};

export function AssignOwners({ view, lines, unread }: { view: WorkView; lines: DutyLine[]; unread: boolean }) {
  const { done, busy, give } = useAssign(view);
  const [all, setAll] = useState(false);
  const choices = useMemo(() => ownerChoices([...view.index.companies.values()]), [view.index]);
  // 정하고 나면 새 자료에서 그 줄이 빠진다. 방금 정한 고객은 체크로 남겨 무엇을 했는지 보인다.
  const given = [...done].filter(([key]) => !lines.some((line) => line.customerKey === key));
  const shown = all ? lines : lines.slice(0, FEW);
  if (lines.length === 0) {
    return unread ? (
      <Empty>읽은 고객에게는 모두 담당이 있어요.</Empty>
    ) : (
      <p className="flex items-center gap-2 py-2 text-wedly-sub font-semibold text-wedly-t1">
        <Check on />
        모든 고객에게 담당이 있어요.
      </p>
    );
  }
  return (
    <>
      <ul className="flex flex-col">
        {given.map(([key, name]) => (
          <li key={key} className="flex items-center gap-2 border-b border-wedly-bd py-2.5 text-wedly-sub text-wedly-t2">
            <Check on />
            {`${listName({ customerKey: key, companyName: view.index.companies.get(key)?.companyName ?? "" })} · ${name}`}
          </li>
        ))}
        {shown.map((line) => (
          <li key={line.id} className="grid grid-cols-[200px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-b border-wedly-bd py-2.5 last:border-b-0 max-[861px]:grid-cols-1">
            <div className="min-w-0">
              <b className="block break-keep text-wedly-sub font-semibold text-wedly-t1">{listName(line)}</b>
              {WHY[line.reason] && <span className="text-wedly-tablehead text-wedly-t2">{WHY[line.reason]}</span>}
            </div>
            <div role="group" aria-label={`${listName(line)} 담당 고르기`} className="flex flex-wrap gap-2">
              {choices.map(({ name }) => (
                <button key={name} type="button" disabled={busy !== null || view.endpoints.duty === undefined} onClick={() => void give(line, name)} className={SMALL_BUTTON}>
                  {name}
                </button>
              ))}
              {choices.length === 0 && <span className="break-keep text-wedly-sub text-wedly-t2">고를 수 있는 담당이 아직 없어요.</span>}
            </div>
          </li>
        ))}
      </ul>
      <More count={lines.length - shown.length} unit="곳" onClick={() => setAll(true)} />
    </>
  );
}
