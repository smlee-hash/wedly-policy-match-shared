"use client";

// 노하우 조각의 접는 줄 둘 — 작업판의 「비슷한 사례와 자주 막히는 곳」, 정책 탭의 「이 정책 노하우」. 조각 속 길은 여기서 이 화면의 주소로 바꾼다.
import { useEffect, useRef, useState } from "react";
import type { WorkCase } from "../../serve/policy-work/types";
import { type CaseGo, type CaseLinks, CaseHelp, type CaseHelpProps, KNOWHOW_ROW_NAME, PolicyKnowhow, policySummary, type ScreenStage, usePolicyKnowhow, useWorkKnowhow, workSummary } from "../policy-case";
import { Fold } from "./case/Fold";
import type { FillTarget, WorkView } from "./screen-types";
import { Tag } from "./WorkBits";
import { defaultWorkSide, defaultWorkTab, type WorkState, workSearch } from "./work-state";

export function knowhowNav(view: WorkView, bucketKey: string): { links: CaseLinks; onGo: (go: CaseGo) => void } {
  const base: Partial<WorkState> = { dutyId: null, company: null, bucket: null, when: null, day: null, calendarKind: null, noReview: false, openCases: false };
  // 찾는 말 · 종류 거르기에 걸려 그 정책이 목록에서 빠지면 다른 정책이 열린다.
  const policy: Partial<WorkState> = { ...base, tab: "policy", bucket: bucketKey, q: "", policyKind: null, reach: "all" };
  const cases = { ...policy, openCases: true };
  const noReview = { ...policy, noReview: true };
  const companies: Partial<WorkState> = { ...base, tab: "company" };
  const href = (patch: Partial<WorkState>) => {
    const search = workSearch({ ...view.state, ...patch }, new URLSearchParams(window.location.search), defaultWorkTab(view.tabs), defaultWorkSide(view.sides === true));
    return `${window.location.pathname}${search}${window.location.hash}`;
  };
  // 자료를 이 화면 안에서 여는 앱(컨설턴트 앱)에는 「옛 건에 돌아보기 남기기」가 없다. 그 앱의 관리자에게도 자료를 권한다.
  const docHere = view.openPolicyDoc !== undefined;
  return {
    links: {
      cases: href(cases),
      doc: view.policyDocHref?.(bucketKey) ?? null,
      docHere,
      companies: href(companies),
      noReview: view.viewer.manager && !docHere ? href(noReview) : null,
    },
    onGo: (go) => {
      if (go.tab === "doc") {
        if (go.href === null) view.openPolicyDoc?.(bucketKey);
        // 자료 화면은 이 화면 밖이다.
        else window.location.assign(go.href);
      } else view.go(go.tab === "company" ? companies : go.filter ? noReview : cases, view.wide ? "replace" : "push");
    },
  };
}

/** 접힌 줄 — 이름 뒤에 무엇이 몇 개 들었는지 꼬리표로 붙는다. 막히는 곳만 노랗다. */
function FoldLine({ name, bits }: { name: string; bits: readonly string[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 break-keep">
      <span>{name}</span>
      {bits.map((bit) => (
        <Tag key={bit} tone={bit.includes("막히는") ? "yellow" : "gray"}>
          {bit}
        </Tag>
      ))}
    </span>
  );
}

/** 지금 「푼 방법 가져오기」를 붙일 수 있는 칸. */
export type CaseFill = { field: NonNullable<CaseHelpProps["fillField"]> } & FillTarget;

/** 접혀 있어도 조각을 붙여 둔다 — 「봤다」 기록과 누른 상태가 남는다. */
export function SimilarCases({ view, endpoint, item, stage, fill }: { view: WorkView; endpoint: string; item: WorkCase; stage: ScreenStage; fill: CaseFill | null }) {
  const knowhow = useWorkKnowhow({ endpoint, customerKey: item.customerKey, bucketKey: item.bucketKey });
  const [open, setOpen] = useState(false);
  const [name, ...bits] = workSummary(knowhow.state, stage).split(" · ");
  return (
    <Fold title={<FoldLine name={name} bits={bits} />} label={KNOWHOW_ROW_NAME} open={open} onToggle={() => setOpen(!open)} keep>
      <div className="px-4 pb-4">
        <CaseHelp
          knowhow={knowhow}
          endpoint={endpoint}
          customerKey={item.customerKey}
          bucketKey={item.bucketKey}
          stage={stage}
          open={open}
          fillField={fill?.field ?? null}
          onFill={fill?.onFill ?? (() => false)}
          {...knowhowNav(view, item.bucketKey)}
        />
      </div>
    </Fold>
  );
}

export function PolicyKnowhowFold({ view, endpoint, bucketKey }: { view: WorkView; endpoint: string; bucketKey: string }) {
  const knowhow = usePolicyKnowhow({ endpoint, bucketKey });
  const asked = view.state.openCases;
  const [open, setOpen] = useState(asked);
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asked) return;
    setOpen(true);
    // 고객사 줄들 아래라, 그대로 두면 눌러도 아무 일이 없어 보인다.
    spot.current?.scrollIntoView?.({ block: "start" });
  }, [asked]);
  return (
    <div ref={spot}>
      <Fold
        title={
          <FoldLine
            name="이 정책 노하우"
            bits={policySummary(knowhow.state)
              .split(" · ")
              .filter((bit) => bit !== "비슷한 사례")}
          />
        }
        open={open}
        onToggle={() => setOpen(!open)}
        keep
      >
        <div className="px-4 pb-4">
          <PolicyKnowhow knowhow={knowhow} endpoint={endpoint} bucketKey={bucketKey} openCases={asked} {...knowhowNav(view, bucketKey)} />
        </div>
      </Fold>
    </div>
  );
}
