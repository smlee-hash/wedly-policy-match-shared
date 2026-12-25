"use client";

// 관리자의 놓친 것 확인 — 할 일이 없는 고객 · 담당 없는 고객 · AI 가 아직 못 읽은 정책. 빠진 고객이 조용히 사라지지 않게 한다.
import { useState } from "react";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../../policy-deadline/classes";
import type { WorkView } from "../screen-types";
import { managerGaps } from "../work-rows";
import { WorkDrawer } from "../WorkDrawer";

type GapKey = "noDuty" | "noOwner" | "reading";

const CELLS: readonly { key: GapKey; name: string; unit: string }[] = [
  { key: "noDuty", name: "할 일이 없는 고객", unit: "곳" },
  { key: "noOwner", name: "담당 없는 고객", unit: "곳" },
  { key: "reading", name: "AI가 다시 읽는 정책", unit: "건" },
];

export function GapCard({ view }: { view: WorkView }) {
  const [open, setOpen] = useState<GapKey | null>(null);
  const gaps = managerGaps(view.data);
  const shown = CELLS.find((cell) => cell.key === open);
  return (
    <>
      <section aria-label="놓친 것 확인" className={sectionCardClass("sm", "flex flex-wrap items-center justify-between gap-3")}>
        <h3 className="text-wedly-sub font-semibold text-wedly-t1">놓친 것 확인</h3>
        <div className="flex flex-wrap gap-2">
          {CELLS.map(({ key, name, unit }) => (
            <button key={key} type="button" onClick={() => setOpen(key)} className={buttonClass("secondary", "sm", TOUCH)}>
              {name}
              <b className="tabular-nums">{gaps[key] === null ? "읽지 못했습니다" : `${gaps[key]}${unit}`}</b>
            </button>
          ))}
        </div>
      </section>
      {shown && (
        <WorkDrawer title={shown.name} onClose={() => setOpen(null)}>
          <GapList view={view} kind={shown.key} onClose={() => setOpen(null)} />
        </WorkDrawer>
      )}
    </>
  );
}

function GapList({ view, kind, onClose }: { view: WorkView; kind: GapKey; onClose: () => void }) {
  const note = (text: string) => <p className="break-keep text-wedly-sub text-wedly-t2">{text}</p>;
  if (kind === "reading") {
    return (
      <div className="grid gap-3 p-4">
        {note("AI가 아직 읽지 못한 공고입니다. 컨설턴트 화면에는 나오지 않습니다. 세 번 읽지 못하면 관리자에게 알립니다.")}
        <ul className="grid gap-2">
          {view.data.reading.map((policy) => (
            <li key={policy.bucketKey} className="break-keep text-wedly-sub font-semibold text-wedly-t1">
              {policy.title}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const duties = view.data.duties;
  if (!duties) {
    return (
      <div className="grid justify-items-start gap-3 p-4">
        {note("할 일을 읽지 못했습니다")}
        <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
          다시 불러오기
        </button>
      </div>
    );
  }
  const keys = duties[kind].filter(Boolean);
  const text =
    kind === "noOwner"
      ? keys.length
        ? "맡은 사람이 없으면 아무도 연락하지 않습니다. 오늘 안에 정합니다."
        : "담당 없는 고객이 없습니다."
      : keys.length
        ? "할 일이 없는 고객입니다. 줄을 누르면 고객사 화면에서 열립니다."
        : `진행 중인 고객 ${view.data.companies.length}곳이 모두 할 일을 하나 이상 가지고 있습니다. 할 일이 없는 고객이 생기면 여기에 이름이 나옵니다.`;
  return (
    <div className="grid justify-items-start gap-3 p-4">
      {note(text)}
      {keys.map((key) => {
        const name = view.index.companies.get(key)?.companyName;
        return name ? (
          <button
            key={key}
            type="button"
            onClick={() => {
              onClose();
              view.go({ tab: "company", company: key, dutyId: null });
            }}
            className={buttonClass("secondary", "sm", TOUCH)}
          >
            {name}
          </button>
        ) : (
          <p key={key} className="text-wedly-sub text-wedly-t2">
            이름을 읽지 못한 고객
          </p>
        );
      })}
    </div>
  );
}
