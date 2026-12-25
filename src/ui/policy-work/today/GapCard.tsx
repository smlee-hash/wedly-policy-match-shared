"use client";

// 관리자의 놓친 것 확인 — 할 일이 없는 고객 · 담당 없는 고객 · AI 가 아직 못 읽은 정책(판정 전 고객은 그 안에 함께). 빠진 고객이 조용히 사라지지 않게 한다.
import { useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../../policy-deadline/classes";
import type { WorkView } from "../screen-types";
import { missedPatch } from "../owner/owner-view";
import { managerGaps } from "../work-rows";
import { WorkDrawer } from "../WorkDrawer";

type GapKey = "noDuty" | "noOwner" | "reading";

const CELLS: readonly { key: GapKey; name: string; unit: string }[] = [
  { key: "noDuty", name: "할 일이 없는 고객", unit: "곳" },
  { key: "noOwner", name: "담당 없는 고객", unit: "곳" },
  { key: "reading", name: "AI가 다시 읽는 정책", unit: "건" },
];

interface GapProps {
  view: WorkView;
  /** 「담당 정하기」를 누른 고객의 할 일 줄. */
  onAssign: (line: DutyLine) => void;
}

export function GapCard({ view, onAssign }: GapProps) {
  const [open, setOpen] = useState<GapKey | null>(null);
  const gaps = managerGaps(view.data);
  const shown = CELLS.find((cell) => cell.key === open);
  return (
    <>
      <section aria-label="놓친 것 확인" className={sectionCardClass("sm", "flex flex-wrap items-center justify-between gap-3")}>
        <h3 className="text-wedly-sub font-semibold text-wedly-t1">놓친 것 확인</h3>
        <div className="flex flex-wrap gap-2 max-[861px]:w-full">
          {CELLS.map(({ key, name, unit }) => (
            <button
              key={key}
              type="button"
              onClick={() => setOpen(key)}
              className={buttonClass("secondary", "sm", "font-normal max-[861px]:min-h-11 max-[861px]:w-full max-[861px]:justify-between")}
            >
              {name}
              <b className="font-semibold tabular-nums">{gaps[key] === null ? "읽지 못했습니다" : `${gaps[key]}${unit}`}</b>
            </button>
          ))}
        </div>
      </section>
      {shown && (
        <WorkDrawer title={shown.name} onClose={() => setOpen(null)}>
          <GapList view={view} onAssign={onAssign} kind={shown.key} onClose={() => setOpen(null)} />
        </WorkDrawer>
      )}
    </>
  );
}

function GapList({ view, onAssign, kind, onClose }: GapProps & { kind: GapKey; onClose: () => void }) {
  const note = (text: string) => <p className="break-keep text-wedly-sub text-wedly-t2">{text}</p>;
  const duties = view.data.duties;
  const unread = (
    <div className="grid justify-items-start gap-3 p-4">
      {note("할 일을 읽지 못했습니다")}
      <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
        다시 불러오기
      </button>
    </div>
  );
  const customer = (key: string) => {
    const name = view.index.companies.get(key)?.companyName;
    if (!name) {
      return (
        <p key={key} className="text-wedly-sub text-wedly-t2">
          이름을 읽지 못한 고객
        </p>
      );
    }
    return (
      <button
        key={key}
        type="button"
        onClick={() => {
          onClose();
          view.go(missedPatch(view.viewer, key));
        }}
        className={buttonClass("secondary", "sm", TOUCH)}
      >
        {name}
      </button>
    );
  };
  if (kind === "reading") {
    const waiting = duties?.notJudged.filter(Boolean) ?? [];
    return (
      <>
        <div className="grid gap-3 p-4">
          {note(
            view.data.reading.length
              ? "AI가 아직 읽지 못한 공고입니다. 컨설턴트 화면에는 나오지 않습니다. 세 번 읽지 못하면 관리자에게 알립니다."
              : "지금 AI가 다시 읽는 정책이 없습니다.",
          )}
          <ul className="grid gap-2">
            {view.data.reading.map((policy) => (
              <li key={policy.bucketKey} className="break-keep text-wedly-sub font-semibold text-wedly-t1">
                {policy.title}
              </li>
            ))}
          </ul>
        </div>
        {!duties && unread}
        {waiting.length > 0 && (
          <div className="grid justify-items-start gap-3 border-t border-wedly-bd p-4">
            <h4 className="text-wedly-sub font-semibold text-wedly-t1">AI 판정 전 고객 {waiting.length}곳</h4>
            {note("AI가 아직 필요한 자료를 판정하지 않은 고객입니다. 판정 전에는 정책에 필요한 자료를 부탁하는 할 일이 나오지 않습니다.")}
            {waiting.map(customer)}
          </div>
        )}
      </>
    );
  }
  if (!duties) return unread;
  const keys = duties[kind].filter(Boolean);
  const text = {
    noOwner: keys.length ? "맡은 사람이 없으면 아무도 연락하지 않습니다. 오늘 안에 정합니다." : "담당 없는 고객이 없습니다.",
    noDuty: keys.length
      ? "할 일이 없는 고객입니다. 줄을 누르면 고객사 화면에서 열립니다."
      : `진행 중인 고객 ${view.data.companies.length}곳이 모두 할 일을 하나 이상 가지고 있습니다. 할 일이 없는 고객이 생기면 여기에 이름이 나옵니다.`,
  }[kind];
  return (
    <div className="grid justify-items-start gap-3 p-4">
      {note(text)}
      {keys.map((key) => {
        const name = view.index.companies.get(key)?.companyName;
        if (name && kind === "noOwner") {
          const line = duties.duties.find((duty) => duty.customerKey === key && duty.kind === "owner");
          return (
            <div key={key} className="flex w-full flex-wrap items-center justify-between gap-2">
              <b className="min-w-0 break-keep text-wedly-sub font-semibold text-wedly-t1">{name}</b>
              {line && (
                <button
                  type="button"
                  aria-label={`${name} 담당 정하기`}
                  onClick={() => {
                    onClose();
                    onAssign(line);
                  }}
                  className={buttonClass("secondary", "sm", TOUCH)}
                >
                  담당 정하기
                </button>
              )}
            </div>
          );
        }
        return customer(key);
      })}
    </div>
  );
}
