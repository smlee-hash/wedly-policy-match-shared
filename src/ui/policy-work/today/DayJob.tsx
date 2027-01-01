"use client";

// 「오늘 할 일」 오른쪽 카드 한 장 — 고른 일을 본문 부품과 정책 목록 상자에 잇는다.
import { useCallback, useMemo } from "react";
import { RiSearchEyeLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { addBusinessDays, addDays } from "../../../serve/policy-deadline/business-days";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { caseId } from "../../../serve/policy-work/types";
import { Bench } from "../Bench";
import { todayText } from "../duty-text";
import { customerPage } from "../guide/from-work";
import type { GuideActions, StepNo } from "../guide/guide-types";
import { PolicyList } from "../guide/PolicyList";
import { dayText, Empty, Panel, Sheet } from "../kit";
import type { WorkView } from "../screen-types";
import { DayApply } from "./DayApply";
import { DayCall } from "./DayCall";
import { DayCard } from "./DayCard";
import { DayFill, DayPick, DayStep } from "./DayCheck";
import { DayDocs } from "./DayDocs";
import { DayAi, DayChecks } from "./DayFeedback";
import { DayInterview } from "./DayInterview";
import { askByOf } from "./day-outs";
import type { DayDesk, DayFinish, DayWork } from "./day-types";
import { dayHead, dayWork } from "./day-work";
import { useDayCardData, type FinishSettled, useDayFinish } from "./use-day";

const SAVE_LOCKED = "이 화면에서는 아직 저장할 수 없습니다.";
const ANSWER_KINDS: readonly string[] = ["guide", "first_guide", "answer"];

/** 이 카드에서 저장할 주소가 빠졌을 때 잠금 까닭. */
function lockReason(view: WorkView, line: DutyLine, work: DayWork, staged: boolean): string | null {
  const { endpoints } = view;
  if (work.type === "coach" && work.items.length > 0 && !endpoints.day?.coachAsk) return "지금은 강사에게 질문을 보낼 수 없습니다.";
  if (work.type === "merge" && work.items.length > 0 && !endpoints.day?.feedbackPick) return "지금은 할 일을 넣을 수 없습니다.";
  if (work.type === "apply") return endpoints.journey && staged ? null : SAVE_LOCKED;
  if (ANSWER_KINDS.includes(line.kind) && staged) return endpoints.journey ? null : SAVE_LOCKED;
  return endpoints.duty ? null : SAVE_LOCKED;
}

export interface DayJobProps {
  view: WorkView;
  line: DutyLine;
  actions: GuideActions;
  onOpenPath: (customerKey: string, bucketKey: string, step?: StepNo) => void;
  onSettled: (settled: FinishSettled) => Promise<void> | void;
  /** 그사이 끝났거나 바뀐 일이라 서버가 저장을 거절했다. */
  onRefused?: () => void;
  /** 목록에서 빠진 뒤에도 열어 둔 인터뷰다. */
  kept?: boolean;
  /** 재조회 실패 시 이미 끝낸 것으로 가린 할 일 ID 목록. */
  gone?: ReadonlySet<string>;
}

const KEPT_WHY = "목록에서는 빠졌지만 이 자리에 열어 두었습니다. 보낼 글을 확인하고 마치면 됩니다.";

export function DayJob({ view, line, actions, onOpenPath, onSettled, onRefused, kept = false, gone }: DayJobProps) {
  const { index, today } = view;
  const policyKey = line.bucketKey ?? line.brief?.policy?.bucketKey ?? null;
  const openStep = useCallback(
    (step: StepNo) => {
      if (policyKey) onOpenPath(line.customerKey, policyKey, step);
    },
    [line.customerKey, policyKey, onOpenPath],
  );
  const { talk, road, look, tools, place, waitMarks } = useDayCardData(view, line, openStep);
  const { saving, finish } = useDayFinish(view, onSettled, onRefused);

  const company = index.companies.get(line.customerKey) ?? null;
  const head = useMemo(() => {
    const made = dayHead(line, today, company, look, talk);
    return kept ? { ...made, why: KEPT_WHY } : made;
  }, [line, today, company, look, talk, kept]);
  const work = useMemo(() => dayWork(place, look, tools), [place, look, tools]);

  const tomorrow = line.brief?.tomorrow ?? addBusinessDays(today, 1, place.isDayOff);
  const again = tomorrow === addDays(today, 1) ? "내일" : `${dayText(tomorrow)}에`;
  const onFinish = useCallback(
    (end: DayFinish) => void finish(line, place, work, look.feedback, end, waitMarks),
    [finish, line, place, work, look.feedback, waitMarks],
  );
  const desk: DayDesk = useMemo(
    () => ({
      busy: saving,
      locked: lockReason(view, line, work, place.staged),
      finish: onFinish,
      again,
      askBy: askByOf(place),
      today,
    }),
    [saving, view, line, work, place, onFinish, again, today],
  );

  const benchGo = useCallback<WorkView["go"]>(
    (patch, how) => view.go(patch.bucket && !patch.tab ? { tab: "company", company: line.customerKey, bucket: patch.bucket, dutyId: null } : patch, how),
    [view, line.customerKey],
  );
  const item = line.bucketKey ? (index.cases.get(caseId(line.customerKey, line.bucketKey)) ?? null) : null;

  const page = useMemo(() => customerPage(index, line.customerKey, today, null), [index, line.customerKey, today]);
  const policies = page?.policies ?? null;
  const hasRoad =
    work.type === "apply" || ((work.type === "docs" || work.type === "step" || work.type === "pick") && work.now !== null);

  let body;
  switch (work.type) {
    case "call":
      body = <DayCall head={head} work={work} desk={desk} />;
      break;
    case "interview":
      body = (
        <DayInterview
          name={head.name}
          phone={head.phone}
          work={work}
          desk={desk}
          kept={kept}
          onSheet={company && view.openCompany ? () => view.openCompany?.(company, "status") : null}
        />
      );
      break;
    case "ai":
      body = <DayAi work={work} desk={desk} />;
      break;
    case "coach":
    case "merge":
      body = <DayChecks work={work} desk={desk} onRead={company && view.openCompany ? () => view.openCompany?.(company, "files") : null} />;
      break;
    case "docs":
      body = <DayDocs head={head} work={work} desk={desk} road={road} />;
      break;
    case "apply":
      body = <DayApply head={head} work={work} desk={desk} road={road} />;
      break;
    case "step":
      body = <DayStep head={head} work={work} desk={desk} road={road} />;
      break;
    case "pick":
      body = <DayPick head={head} work={work} desk={desk} road={road} />;
      break;
    case "fill":
      body = <DayFill work={work} desk={desk} />;
      break;
    case "bench":
      body = <Bench view={{ ...view, go: benchGo }} item={item} duty={line} done={null} after={null} nav={null} back={null} start={null} />;
      break;
  }

  // 같은 고객에게 열려 있는 다른 오늘 할 일(목록에서 under로 접힌 정책 건 포함)을 한 화면에서 전환한다.
  const siblings = useMemo(() => {
    if (!line.customerKey) return [];
    const all = view.data.duties?.duties ?? [];
    return all.filter((other) => other.customerKey === line.customerKey && other.dueOn <= today && other.id !== line.id && !gone?.has(other.id));
  }, [view.data.duties, line.customerKey, line.id, today, gone]);

  const siblingBar =
    siblings.length > 0 ? (
      <Sheet>
        <p className="text-body-2-semibold text-text-primary">이 고객의 다른 진행 건 ({siblings.length}건)</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {siblings.map((other) => (
            <Button
              key={other.id}
              size="small"
              variant="secondary"
              onClick={() => actions.openJob(other.id)}
              className="max-sm:h-10"
            >
              {todayText(other, today).title}
            </Button>
          ))}
        </div>
      </Sheet>
    ) : null;

  const policyBox = (
    <Panel
      title="이 고객이 신청할 수 있는 정책"
      note={policies && policies.length > 0 ? "마감이 가까운 차례입니다. 정책을 먼저 보고 「할 일로 만들기」나 「자세히 보기」로 바로 처리할 수 있습니다." : undefined}
    >
      {policies === null ? (
        <Empty icon={RiSearchEyeLine} title="맞는 정책을 읽지 못했습니다" text="잠시 뒤 다시 열어 보세요." />
      ) : policies.length > 0 ? (
        <div className="-my-4">
          <PolicyList policies={policies} today={today} actions={actions} currentJobId={line.id} />
        </div>
      ) : (
        <Empty icon={RiSearchEyeLine} title="아직 정책을 고르지 않았습니다" text="강사 피드백까지 받으면 맞는 정책이 마감 차례로 나옵니다." />
      )}
    </Panel>
  );

  return (
    <DayCard head={head} today={today} road={hasRoad} siblings={siblingBar} policies={policyBox}>
      {body}
    </DayCard>
  );
}
