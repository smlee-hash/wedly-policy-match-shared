"use client";

// 고객사 · 정책 · 달력 · 성과 탭의 그림 부품을 화면 상태와 서버 읽기에 잇는다. 오늘 · 대화방 탭은 그리지 않는다.
import { useState } from "react";
import { RiArrowLeftLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { toast } from "@wedly/ui-shared/design/toast";
import { POLICY_STEPS } from "../../../serve/policy-duty/today-types";
import { inSide, sideOf } from "../../../serve/policy-work/side";
import { policyStepWords } from "../duty-say";
import { Talks, Tell } from "../kit";
import { noFitCount } from "../NoFitFold";
import type { WorkView } from "../screen-types";
import { readTalks } from "../today/day-read";
import { readNoFits } from "../work-api";
import { companyKeyOf, ownsCompany } from "../work-rows";
import { CalendarView } from "./CalendarView";
import { CustomersView } from "./CustomersView";
import { DayNote } from "./DayNote";
import { calendarItems, customerLines, customerPage, guidePolicy, openStep, policyCustomers, policyLines, soonPolicies } from "./from-work";
import { type GuideDayField, type GuideMarks, type GuidePathRead, makeGuideJob, readGuidePath, readGuidePolicy, readScore, saveGuideDay, saveGuideMark } from "./guide-read";
import type { CustomerPage, GuideActions, Load, PolicyPage, StepNo } from "./guide-types";
import { filledAt, guidePathOf, wordsPolicy } from "./path-of";
import { PathView } from "./PathView";
import { PoliciesView } from "./PoliciesView";
import { ScoreView } from "./ScoreView";
import { Waiting } from "./Split";
import { useLoad } from "./use-load";

/** 좁은 화면의 목록 자리. 고른 것을 주소에서도 지워야 화면 머리의 도구 줄이 돌아온다. */
const LIST = { company: null, bucket: null };

/** 고른 담당이나 소속의 고객이 아니면 담당 고르기를 풀고 소속을 맞춘다. 그대로 두면 목록에 없는 고객이라 다른 고객이 열린다. */
const toCompany = (view: WorkView, company: string, bucket: string | null) => {
  const owned = ownsCompany(view.index, view.state, company);
  const owner = view.index.companies.get(company)?.owner;
  const moved = owner !== undefined && !inSide(view.state.side, owner) ? { side: sideOf(owner) } : {};
  view.go({ tab: "company", company, bucket, ...(owned ? {} : { owner: "", ...moved }) }, "push");
};

export function guideActions(view: WorkView): GuideActions {
  const jobUrl = view.endpoints.guide?.job;
  return {
    openJob: (dutyId) => view.go({ tab: "today", dutyId, company: null, bucket: null }, "push"),
    openPath: (company, bucket) => toCompany(view, company, bucket),
    makeJob: jobUrl
      ? async (policy) => {
          const { dutyId } = await makeGuideJob(jobUrl, policy);
          await view.reload(policy.customerKey);
          return dutyId;
        }
      : undefined,
  };
}

/** 담당자가 적는 날은 단계마다 하나씩이다. */
const DAY_NOTES: Partial<Record<StepNo, { field: GuideDayField; label: string; fact: "resultDay" | "promiseDay" | "cashDay" }>> = {
  5: { field: "result", label: "심사 결과가 나오는 날", fact: "resultDay" },
  6: { field: "promise", label: "약정하러 갈 마지막 날", fact: "promiseDay" },
  7: { field: "cash", label: "돈이 들어오기로 한 날", fact: "cashDay" },
};

/** 고객 한 곳의 정책 길잡이. 고객사 탭과 「오늘 할 일」이 같이 쓰고, 돌아갈 곳은 `onClose` 가 정한다. 열 수 없는 건이면 아무것도 그리지 않는다. */
export function GuidePane({
  view,
  customerKey,
  bucketKey,
  start,
  onClose,
  actions = guideActions(view),
}: {
  view: WorkView;
  customerKey: string;
  bucketKey: string;
  start?: StepNo;
  onClose: () => void;
  /** 단추가 하는 일을 바꿀 때만 넘긴다 — 열린 길잡이를 스스로 들고 있는 화면은 「할 일 열기」에서 길잡이도 닫는다. */
  actions?: GuideActions;
}) {
  const url = view.endpoints.guide?.path;
  const dayUrl = view.endpoints.guide?.days;
  const markUrl = view.endpoints.guide?.mark;
  const listed = openStep(view.index, customerKey, bucketKey);
  const company = view.index.companies.get(customerKey);
  const load = useLoad(url && listed && company ? `path|${url}|${customerKey}|${bucketKey}` : null, view.data.readAt, (signal) => readGuidePath(url!, { customerKey, bucketKey }, signal));
  // 방금 적은 날. 다시 읽기를 기다리지 않고 보이고, 새로 읽은 값이 오면 쓰지 않는다.
  const [wrote, setWrote] = useState<{ over: GuidePathRead; facts: Partial<GuidePathRead["facts"]> } | null>(null);
  const [marked, setMarked] = useState<{ over: GuidePathRead; marks: GuideMarks } | null>(null);
  const [markBusy, setMarkBusy] = useState(false);
  if (!listed || !company) return null;
  if (load?.state === "ready") {
    const { value } = load;
    const at = filledAt(listed, value);
    const policy = guidePolicy(at, company.companyName);
    const read = wrote?.over === value ? { ...value, facts: { ...value.facts, ...wrote.facts } } : value;
    const liveMarks = marked?.over === value ? marked.marks : value.marks;
    const onMark =
      markUrl && !policy.blocked
        ? (id: string, next: string | null) => {
            setMarkBusy(true);
            void saveGuideMark(markUrl, { customerKey, bucketKey }, id, next)
              .then((saved) => {
                setMarked({ over: value, marks: saved });
                void view.reload(customerKey);
              })
              .catch((error: unknown) => {
                toast.error("표시를 저장하지 못했습니다.", {
                  description: error instanceof Error && error.message ? error.message : "잠시 뒤 다시 눌러 주세요.",
                });
              })
              .finally(() => setMarkBusy(false));
          }
        : undefined;
    const days = view.data.duties?.days;
    const phone = company.phone ?? null;
    const tell = (step: StepNo) => {
      const note = DAY_NOTES[step];
      // 막힌 정책과 아직 오지 않은 단계에는 적을 날이 없다. 약정 기한은 빌리는 돈에만 있다.
      const noted = dayUrl && !policy.blocked && policy.step >= step && (note?.field !== "promise" || at.pays === "loan") ? note : undefined;
      const words = days ? policyStepWords(wordsPolicy(at, read), POLICY_STEPS[step - 1], days) : null;
      return (
        <>
          {noted && (
            <DayNote
              key={noted.field}
              label={noted.label}
              day={read.facts[noted.fact]}
              onSave={async (day) => {
                await saveGuideDay(dayUrl!, policy, noted.field, day);
                setWrote((old) => ({ over: value, facts: { ...(old?.over === value ? old.facts : {}), [noted.fact]: day } }));
                void view.reload(customerKey);
              }}
            />
          )}
          {words && <Tell name={policy.customerName} phone={phone} words={words} />}
        </>
      );
    };
    return (
      <PathView
        path={guidePathOf(policy, at, read)}
        today={view.today}
        actions={actions}
        onClose={onClose}
        tell={tell}
        start={start}
        marks={liveMarks}
        onMark={onMark}
        markBusy={markBusy}
      />
    );
  }
  return (
    <>
      <Button size="small" variant="ghost" leadingIcon={RiArrowLeftLine} onClick={onClose} className="self-start max-sm:h-10">
        돌아가기
      </Button>
      {load === null ? (
        <Waiting text="조건과 근거가 아직 자료에 없습니다" />
      ) : load.state === "error" ? (
        <Waiting text="내용을 읽지 못했습니다" retry={load.retry} />
      ) : (
        <Waiting text="불러오는 중입니다" />
      )}
    </>
  );
}

function TalkList({ view, customerKey }: { view: WorkView; customerKey: string }) {
  const url = view.endpoints.day?.talks;
  const load = useLoad(url ? `talks|${url}|${customerKey}` : null, view.data.readAt, (signal) => readTalks(url!, customerKey, signal));
  if (load === null) return <Waiting text="나눈 이야기가 아직 자료에 없습니다" />;
  if (load.state === "ready") return <Talks talks={load.value.talks} promise={load.value.promise} today={view.today} />;
  if (load.state === "error") return <Waiting text="나눈 이야기를 읽지 못했습니다" retry={load.retry} />;
  return <Waiting text="나눈 이야기를 불러오는 중입니다" />;
}

function Customers({ view, actions, saveList }: { view: WorkView; actions: GuideActions; saveList?: () => Promise<void> }) {
  const { data, index, state, today, wide } = view;
  // 다른 탭에서 고객을 들고 넘어왔는지는 처음 그릴 때만 본다.
  const [startOpen] = useState(() => state.company !== null);
  const customers = customerLines(index, state, today);
  // 담당을 바꿔 목록에서 빠진 고객은 오른쪽에도 남기지 않는다.
  const wanted = state.company !== null ? companyKeyOf(index, state.company) : null;
  const picked = customers.find((line) => line.key === wanted)?.key ?? (wide ? customers[0]?.key : null) ?? null;

  const url = view.endpoints.noFits;
  const scope = view.viewer.manager ? "all" : "mine";
  const count = picked ? noFitCount(data, { customer: picked }, state.owner) : 0;
  const rows = useLoad(url && picked && count > 0 ? `noFits|${url}|${scope}|${picked}` : null, data.readAt, (signal) => readNoFits(url!, { customer: picked! }, scope, signal));
  // undefined 는 읽는 중, null 은 못 읽음이다.
  const noFits: CustomerPage["noFits"] =
    count === 0 ? [] : !url || rows?.state === "error" ? null : rows?.state === "ready" ? rows.value.map((row) => ({ bucketKey: row.bucketKey, name: row.title, why: row.why })) : undefined;

  const page = picked ? customerPage(index, picked, today, noFits) : null;
  const opened = picked && picked === wanted && state.bucket && openStep(index, picked, state.bucket) ? { customerKey: picked, bucketKey: state.bucket } : null;

  return (
    <CustomersView
      today={today}
      customers={customers}
      picked={picked}
      onPick={(company) => view.go({ company, bucket: null }, wide ? "replace" : "push")}
      onBack={wide ? undefined : () => view.go(LIST, "replace")}
      page={page ? { state: "ready", value: page } : { state: "loading" }}
      guide={opened ? <GuidePane key={`${opened.customerKey}:${opened.bucketKey}`} view={view} {...opened} onClose={() => view.go({ bucket: null }, "replace")} /> : undefined}
      talks={picked ? <TalkList key={`talks:${picked}`} view={view} customerKey={picked} /> : undefined}
      actions={actions}
      startOpen={startOpen}
      saveList={saveList}
    />
  );
}

function Policies({ view, actions, saveList }: { view: WorkView; actions: GuideActions; saveList?: () => Promise<void> }) {
  const { data, index, state, today, wide } = view;
  const [startOpen] = useState(() => state.bucket !== null);
  const lines = policyLines(index, state, today);
  const line = lines.find((x) => x.bucketKey === state.bucket) ?? (wide ? lines[0] : undefined);
  const picked = line?.bucketKey ?? null;
  const url = view.endpoints.guide?.policy;
  const load = useLoad(url && picked ? `policy|${url}|${picked}` : null, data.readAt, (signal) => readGuidePolicy(url!, picked!, signal));

  let page: Load<PolicyPage> = { state: "loading" };
  if (line) {
    const base = { line, amount: index.policies.get(line.bucketKey)?.amountText ?? null, customers: policyCustomers(index, state, line.bucketKey) };
    if (!url) page = { state: "ready", value: { ...base, papers: [], rules: [], sources: [] } };
    else if (load?.state === "ready") page = { state: "ready", value: { ...base, ...load.value } };
    else if (load) page = load;
  }

  return (
    <PoliciesView
      today={today}
      policies={lines}
      picked={picked}
      onPick={(bucket) => view.go({ bucket, company: null }, wide ? "replace" : "push")}
      onBack={wide ? undefined : () => view.go(LIST, "replace")}
      page={page}
      actions={actions}
      startOpen={startOpen}
      saveList={saveList}
    />
  );
}

function CalendarPane({ view, actions }: { view: WorkView; actions: GuideActions }) {
  const items = calendarItems(view.index, view.state, view.today);
  if (!items) return <Waiting text="할 일을 읽지 못했습니다" retry={() => void view.reload()} />;
  return (
    <CalendarView
      today={view.today}
      items={items}
      onOpen={(open) => {
        if (open.to === "today") actions.openJob(open.jobId);
        else if (open.to === "customer") toCompany(view, open.customerKey, null);
        else view.go({ tab: "policy", bucket: open.bucketKey, company: null }, "push");
      }}
    />
  );
}

function Score({ view }: { view: WorkView }) {
  const { data, index, state, today, viewer } = view;
  const url = view.endpoints.guide?.score;
  const owner = viewer.manager && state.owner ? state.owner : null;
  const side = owner ? "all" : state.side;
  const load = useLoad(url ? `score|${url}|${owner ?? ""}|${side}` : null, data.readAt, (signal) => readScore(url!, owner, side, signal));
  const months =
    load === null
      ? { text: "성과가 아직 자료에 없습니다" }
      : load.state === "ready"
        ? load.value
        : load.state === "error"
          ? { text: "성과를 읽지 못했습니다", retry: load.retry }
          : { text: "성과를 불러오는 중입니다" };
  return (
    <ScoreView
      today={today}
      months={months}
      soon={soonPolicies(index, state, today)}
      onToday={() => view.go({ tab: "today", dutyId: null, company: null, bucket: null }, "push")}
    />
  );
}

/** `saveList` 는 고객사 · 정책 탭의 목록을 엑셀로 내려받는다. 받을 수 없을 때는 넘기지 않는다. */
export function GuideTab({ view, saveList }: { view: WorkView; saveList?: () => Promise<void> }) {
  const actions = guideActions(view);
  switch (view.state.tab) {
    case "company":
      return <Customers view={view} actions={actions} saveList={saveList} />;
    case "policy":
      return <Policies view={view} actions={actions} saveList={saveList} />;
    case "calendar":
      return <CalendarPane view={view} actions={actions} />;
    case "owner":
      return <Score view={view} />;
    default:
      return null;
  }
}
