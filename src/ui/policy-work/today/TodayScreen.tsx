"use client";

// 「오늘 할 일」 — 위는 오늘 전체, 왼쪽은 할 차례, 가운데는 지금 할 일 하나. 저장하면 다음 일이 저절로 열린다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { caseId } from "../../../serve/policy-work/types";
import { Bench } from "../Bench";
import type { WorkView } from "../screen-types";
import { dayOffOf, workFrom } from "../work-days";
import { checkingCompanies, type TodayGroups, todayGroups, waitingCases, waitingRooms } from "../work-rows";
import { addDays } from "../../../serve/policy-deadline/business-days";
import { JobBody } from "./JobBody";
import { JobCard, type JobCardProps } from "./JobCard";
import { LostLetters } from "./LostLetters";
import { RING, SMALL_BUTTON } from "./TodayBits";
import { TodayList } from "./TodayList";
import { TodayMore } from "./TodayMore";
import { DoneCard, NowBar, ProblemCard } from "./TodayStates";
import { TodaySummary } from "./TodaySummary";
import { looseIndex } from "./team-plan";
import { TeamToday } from "./TeamToday";
import { draftKey, restDraft, type JobDraft } from "./job-desk";
import { stepOf } from "./today-look";
import { doneText, forgetDone } from "./today-done";
import { undoFailed } from "./today-letter";
import { bucketOf, closesToday, hotOf, placeOf, seoulTime, timeOf, todayPlan, viewPlan, type TodayEntry, type TodayFilter, type TodayKind, type TodayPlan } from "./today-plan";
import { clockText, longDayWeek, toName, withName } from "./today-text";
import { aboutCompany } from "./today-talk";
import { undoDone } from "./today-undo";
import { useJobSave, useMoney, type JobSave } from "./use-job";
import { useLetters } from "./use-letters";
import { useSendOn, type SendDesk } from "./use-talk";

/** 약속한 시각이 되면 그 일을 맨 위로 올리려고 시계를 본다. */
function useNow(): string {
  const [now, setNow] = useState(() => seoulTime(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(seoulTime(new Date())), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** 방금 저장해 곧 빠질 줄. 새 자료가 오면 뜻이 없어진다. */
const without = (groups: TodayGroups, gone: ReadonlySet<string>): TodayGroups => {
  if (gone.size === 0) return groups;
  const stay = (line: DutyLine) => !gone.has(line.id);
  return { ...groups, late: groups.late.filter(stay), soon: groups.soon.filter(stay), today: groups.today.map(({ group, lines }) => ({ group, lines: lines.filter(stay) })) };
};

export function TodayScreen({ view }: { view: WorkView }) {
  return view.viewer.manager ? <ManagerToday view={view} /> : <DutyDay view={view} owner="" />;
}

/** `bare` 는 담당 없는 할 일만 모은 목록이다. 팀채팅방처럼 담당이 있는 것은 함께 보이지 않는다. */
function DutyDay({ view, owner, bare = false }: { view: WorkView; owner: string; bare?: boolean }) {
  const { index, state, today } = view;
  const groups = useMemo(() => todayGroups(index, { ...state, q: "", when: null, owner }, today), [index, state, today, owner]);
  if (!groups) return <ProblemCard retry={() => void view.reload()} />;
  return <StaffToday view={view} groups={groups} owner={owner} bare={bare} />;
}

/** 관리자는 우리 팀을 먼저 보고, 맡은 고객이 있으면 내 할 일로 오간다. 컨설턴트 이름을 누르면 그 사람의 할 일을 본다. */
function ManagerToday({ view }: { view: WorkView }) {
  const { data, index, state, viewer, go } = view;
  const now = useNow();
  const [loose, setLoose] = useState(false);
  const lines = data.duties?.duties ?? [];
  const asked = state.dutyId && !state.owner ? lines.find(({ id }) => id === state.dutyId) : undefined;
  // 다른 화면에서 할 일 하나를 눌러 오면 그 담당의 목록에서 연다. 저장한 뒤에도 그 목록에 남는다.
  const duty = asked && bucketOf(asked) !== "owner" ? asked : null;
  const from = duty?.ownerName || null;
  const nobody = duty !== null && !from;
  useEffect(() => {
    if (from) go({ owner: from }, "replace");
    if (nobody) setLoose(true);
  }, [from, nobody, go]);

  const owner = state.owner || from || "";
  const bare = !owner && (loose || nobody);
  const only = useMemo(() => looseIndex(index), [index]);
  const mine = owner === viewer.name || lines.some(({ ownerName }) => ownerName === viewer.name) || [...index.companies.values()].some((company) => company.owner === viewer.name);
  const show = (next: string) => {
    setLoose(false);
    go({ owner: next, dutyId: null, when: null });
  };
  if (!data.duties) return <ProblemCard retry={() => void view.reload()} />;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {bare || (owner && owner !== viewer.name) ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="break-keep text-wedly-section font-semibold text-wedly-t1">{bare ? "담당 없는 할 일을 보고 있어요" : `${owner} 담당의 할 일을 보고 있어요`}</p>
          <button type="button" onClick={() => show("")} className={SMALL_BUTTON}>
            우리 팀 보기
          </button>
        </div>
      ) : (
        mine && (
          <div role="group" aria-label="누구의 할 일을 볼지" className="flex gap-1 self-start rounded-wedly-btn border border-wedly-bd bg-white p-1">
            {[
              { name: "우리 팀", to: "" },
              { name: "내 할 일", to: viewer.name },
            ].map(({ name, to }) => (
              <button
                key={name}
                type="button"
                aria-pressed={owner === to}
                onClick={() => show(to)}
                className={`min-h-8 rounded-wedly-input px-3.5 text-wedly-sub font-semibold transition-colors motion-reduce:transition-none max-[861px]:min-h-10 ${RING} ${owner === to ? "bg-wedly-bg-blue text-wedly-accent-ink" : "text-wedly-t2 hover:text-wedly-t1"}`}
              >
                {name}
              </button>
            ))}
          </div>
        )
      )}
      {owner || bare ? (
        <DutyDay key={owner} view={bare ? { ...view, index: only, data: only.data } : view} owner={owner} bare={bare} />
      ) : (
        <>
          {view.stale && <StaleBar view={view} />}
          <TeamToday view={view} now={now} onLoose={() => setLoose(true)} />
        </>
      )}
    </div>
  );
}

const StaleBar = ({ view }: { view: WorkView }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-wedly-inner border border-wedly-bd bg-white px-4 py-3 text-wedly-sub text-wedly-t1">
    <p className="min-w-0 flex-1 break-keep">화면을 새로 읽지 못했어요. 저장한 것은 그대로 있어요.</p>
    <button type="button" onClick={() => void view.reload()} className={SMALL_BUTTON}>
      다시 불러오기
    </button>
  </div>
);

const NONE: ReadonlySet<string> = new Set();
const TYPING: ReadonlySet<string> = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function StaffToday({ view, groups, owner, bare }: { view: WorkView; groups: TodayGroups; owner: string; bare: boolean }) {
  const { data, index, state, today, endpoints } = view;
  const now = useNow();
  const [goneState, setGone] = useState<{ ids: ReadonlySet<string>; from: WorkView["data"] } | null>(null);
  const gone = goneState?.from === data ? goneState.ids : NONE;
  const plan = useMemo(() => todayPlan(without(groups, gone), today, now), [groups, gone, today, now]);
  const [kind, setKind] = useState<TodayKind | null>(null);
  const [heldId, setHeld] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);

  const asked: TodayFilter = state.when === "late" ? "late" : kind;
  const whole = useMemo(() => viewPlan(plan, null), [plan]);
  const some = useMemo(() => viewPlan(plan, asked), [plan, asked]);
  // 보던 종류를 다 끝내면 전체 차례로 돌아간다.
  const spent = asked !== null && some.queue.length === 0;
  const filter = spent ? null : asked;
  const viewed = spent ? whole : some;
  useEffect(() => {
    if (!spent) return;
    setKind(null);
    if (state.when === "late") view.go({ when: null });
  }, [spent, state.when, view]);

  const { queue } = viewed;
  const all = data.duties?.duties ?? [];
  const find = (id: string | null | undefined): DutyLine | null => (id && !gone.has(id) ? (all.find((line) => line.id === id) ?? null) : null);
  const inHand = (id: string | null) => placeOf(queue, id) >= 0 || plan.records.some((line) => line.id === id);
  // 목록의 차례가 바뀌어도 하던 일은 그대로 붙들어 둔다. 약속한 시각이 된 일만 아래에서 따로 연다.
  const line = find(state.dutyId) ?? (inHand(heldId) ? find(heldId) : null) ?? queue[0]?.lines[0] ?? null;
  const currentId = line?.id ?? null;
  useEffect(() => setHeld(currentId), [currentId]);

  const card = useRef<HTMLDivElement | null>(null);
  const moved = useRef(false);
  const { wide } = view;
  /** 카드 머리가 화면 위쪽 절반에 없으면 거기로 데려간다. 휴대폰은 카드가 화면을 다 차지해 늘 데려간다. */
  const toCard = useCallback(() => {
    const node = card.current;
    if (!node?.getBoundingClientRect) return;
    const { top } = node.getBoundingClientRect();
    if (wide && top >= 0 && top <= window.innerHeight * 0.5) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
  }, [wide]);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    toCard();
  }, [currentId, toCard]);

  const send = useSendOn(endpoints.dutySend, `${currentId} ${now < "18:00"}`);
  const letters = useLetters(view, send.failed);
  const job = useJobSave(view, letters, send, ({ id }, undone) => {
    moved.current = true;
    if (undone) return setGone((now) => now && { ...now, ids: new Set([...now.ids].filter((other) => other !== id)) });
    const mates = queue[placeOf(queue, id)]?.lines.filter((other) => other.id !== id) ?? [];
    setGone((now) => ({ ids: new Set([...(now?.from === data ? now.ids : []), id]), from: data }));
    // 같은 고객의 전화가 남았으면 이어서 하고, 없으면 다음 고객으로 간다.
    setHeld(mates[0]?.id ?? null);
  });

  const leave = (id: string) => {
    moved.current = true;
    if (currentId && currentId !== id) restDraft(view.drafts, currentId);
    setHeld(null);
  };
  const pick = (id: string) => {
    if (id === currentId) return toCard();
    leave(id);
    view.go({ dutyId: id });
  };
  /** 다른 종류만 보던 중이면 거르기를 풀고 연다. */
  const pickNow = (id: string) => {
    leave(id);
    setKind(null);
    view.go({ when: null, dutyId: id });
  };
  const onFilter = (next: TodayFilter) => {
    if (currentId) restDraft(view.drafts, currentId);
    setHeld(null);
    setKind(next === "late" ? null : next);
    view.go({ when: next === "late" ? "late" : null, dutyId: null });
  };

  // 약속한 시각이 되면 그 일을 연다. 통화 중이거나 결과 칸 · 글 칸을 쓰는 중이면 하던 일을 끊지 않고 위의 띠로만 알린다.
  const nowIds = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const before = nowIds.current;
    nowIds.current = new Set(plan.now.flatMap(({ lines }) => lines.map(({ id }) => id)));
    // 방금 시각이 된 일만 연다. 오늘 마감인 신청은 약속한 시각이 없으니, 새로 들어와도 띠로만 알린다.
    const top = before && viewed.now.find(({ lines }) => !closesToday(lines[0], today) && lines.some(({ id }) => !before.has(id)));
    if (!top) return;
    const draft = currentId ? view.drafts.get<JobDraft>(draftKey(currentId)) : undefined;
    const busy = job.saving || (job.problem && job.problem.id === currentId) || draft?.phase === "live" || !!draft?.open || TYPING.has(document.activeElement?.tagName ?? "");
    if (busy || top.lines.some(({ id }) => id === currentId)) return;
    leave(top.lines[0].id);
    view.go({ dutyId: top.lines[0].id }, "replace");
  });

  const [last] = plan.done;
  const undo = undoing ? null : undoDone(endpoints, last);
  const onUndo =
    undo &&
    (async () => {
      setUndoing(true);
      let stopped = false;
      try {
        // 글이 나가기 전이면 글부터 멈춘다. 멈출 수 있는지 모르면 저장도 되돌리지 않는다.
        const letter = await letters.stop(last.id);
        stopped = letter === "stopped";
        await undo();
        forgetDone(view.drafts, last.id);
        setGone(null);
        const note = { stopped: "글도 보내지 않았어요.", gone: "보낸 글은 되돌릴 수 없어요.", none: undefined }[letter];
        view.notify({ text: withName(last.companyName, "되돌렸어요. 다시 할 차례에 넣었어요."), note });
        await view.reload();
      } catch (error) {
        view.notify(undoFailed(error, stopped));
      } finally {
        setUndoing(false);
      }
    });

  const rooms = bare ? [] : view.rooms?.waiting === null ? null : waitingRooms(view.rooms?.waiting ?? [], { owner, q: "" });
  const idle = useMemo(() => (bare ? [] : waitingCases(index, { ...state, q: "", owner }, today)), [bare, index, state, owner, today]);
  const checking = useMemo(() => (bare ? [] : checkingCompanies(index, { ...state, q: "", owner })), [bare, index, state, owner]);

  const at = placeOf(queue, currentId);
  const step = (to: number) => (queue[to] ? () => pick(queue[to].lines[0].id) : null);
  const nav = at < 0 || queue.length < 2 ? null : { at, total: queue.length, prev: step(at - 1), next: step(at + 1) };
  const hot = hotOf(plan.now, today);

  return (
    <div className="@container/work flex min-w-0 flex-col gap-4 max-[861px]:gap-3">
      <TodaySummary plan={plan} today={today} now={now} filter={filter} onFilter={onFilter} />
      {view.stale && <StaleBar view={view} />}
      <LostLetters letters={letters} busy={job.saving} onReopen={(letter) => void job.reopen(letter)} onOpen={pick} view={view} />
      <div className="grid grid-cols-[336px_minmax(0,1fr)] items-start gap-4 max-[861px]:gap-3 min-[861px]:@max-[1132px]/work:grid-cols-[300px_minmax(0,1fr)] @max-[712px]/work:grid-cols-1 max-[861px]:grid-cols-1">
        <div ref={card} className="min-w-0 scroll-mt-4 min-[861px]:order-2 @max-[712px]/work:order-none">
          {hot && <Hot entry={hot} current={line} today={today} onGo={() => pickNow(hot.lines[0].id)} />}
          {line ? <Job key={line.id} view={view} line={line} plan={plan} today={today} nav={nav} job={job} send={send} onTurn={toCard} /> : <Finished view={view} plan={plan} owner={owner} rooms={rooms?.length ?? 0} onPick={pick} />}
        </div>
        <TodayList
          today={today}
          viewed={viewed}
          filter={filter}
          currentId={currentId}
          records={plan.records}
          done={plan.done}
          doneText={(entry) => doneText(entry, view.drafts)}
          onPick={pick}
          onFilter={onFilter}
          onUndo={onUndo ? () => void onUndo() : undefined}
          more={filter ? null : <TodayMore view={view} rooms={rooms} soon={plan.soon} checking={checking} idle={idle} currentId={currentId} onPick={pick} />}
        />
      </div>
    </div>
  );
}

/** 전화하기로 한 것만 전화라고 말한다. 서류나 결과를 볼 시각, 하기로 한 일의 시각은 전화 약속이 아니다. */
function hotText({ kind, lines: [line] }: TodayEntry, today: string): string {
  const { companyName, reason } = line;
  const time = timeOf(line);
  if (!time || closesToday(line, today)) return withName(companyName, "신청 마감이 오늘이에요");
  if (kind === "call" && reason !== "promised_work") return `${companyName.trim() ? `${toName(companyName)} ` : ""}${clockText(time)}에 전화하기로 했어요`;
  return `${companyName.trim() || "이"} 일을 ${clockText(time)}에 하기로 했어요`;
}

/** 시각이 됐거나 오늘 마감인 일. */
function Hot({ entry, current, today, onGo }: { entry: TodayEntry; current: DutyLine | null; today: string; onGo: () => void }) {
  const here = entry.lines.some(({ id }) => id === current?.id);
  return <NowBar text={hotText(entry, today)} note={here ? "그래서 이 일을 맨 위로 올렸어요. 먼저 하세요." : "지금 보는 일을 마치면 바로 하세요."} onGo={here ? undefined : onGo} />;
}

/** 옛 작업판이 그리는 일 — 담당 정하기 · 성과 잇기 · 돌아보기. */
const OLD_KINDS: ReadonlySet<string> = new Set(["owner", "link", "look_back"]);
/** 정책 단계에 저장하는 일. 단계를 못 찾으면 옛 작업판이 맡는다. */
const STAGE_KINDS: ReadonlySet<string> = new Set(["answer", "apply", "review"]);

function Job({ view, line, plan, today, nav, job, send, onTurn }: { view: WorkView; line: DutyLine; plan: TodayPlan; today: string; nav: JobCardProps["nav"]; job: JobSave; send: SendDesk; onTurn: () => void }) {
  const { index, endpoints } = view;
  const item = line.bucketKey ? (index.cases.get(caseId(line.customerKey, line.bucketKey)) ?? null) : null;
  const bucket = bucketOf(line);
  const { queue } = viewPlan(plan, null);
  const entry = queue[placeOf(queue, line.id)];
  const place: JobCardProps["place"] = entry ? { is: "queue", entry } : bucket === "rec" || bucket === "owner" ? { is: "record" } : { is: "soon", kind: bucket };
  const go = useCallback<WorkView["go"]>(
    // 옛 작업판의 「이 고객사의 정책」은 그 고객사 화면에서 연다.
    (patch, how) => view.go(patch.bucket && !patch.tab ? { tab: "company", company: line.customerKey, bucket: patch.bucket, dutyId: null } : patch, how),
    [view, line.customerKey],
  );
  const bench = <Bench view={{ ...view, go }} item={item} duty={line} done={null} after={null} nav={null} back={null} start={null} />;
  const { money, failed } = useMoney(endpoints.dutyMoney, line);
  const old = !endpoints.duty || OLD_KINDS.has(line.kind) || (STAGE_KINDS.has(line.kind) && !(item && endpoints.journey));
  if (old && place.is === "record") return bench;
  const due = money && { grant: money.grant, fee: money.fee === null ? null : Math.max(0, money.fee - (money.paid ?? 0)) };
  return (
    <JobCard line={line} place={place} today={today} about={aboutCompany(index.companies.get(line.customerKey))} money={due} step={place.is === "record" ? null : stepOf(line.kind, item?.stage ?? null)} nav={nav}>
      {old ? (
        bench
      ) : (
        <JobBody
          view={view}
          line={line}
          item={item}
          money={money}
          moneyFailed={failed}
          saving={job.saving}
          problem={job.problem?.id === line.id ? job.problem : null}
          send={send}
          onSave={(plan, letter) => void job.save(line, item, plan, letter)}
          onTurn={onTurn}
        />
      )}
    </JobCard>
  );
}

/** 할 차례가 비었을 때. 못 읽은 것이 있으면 다 끝냈다고 말하지 않는다. */
function Finished({ view, plan, owner, rooms, onPick }: { view: WorkView; plan: TodayPlan; owner: string; rooms: number; onPick: (id: string) => void }) {
  const { data, today, go } = view;
  const { finished, records, soon } = plan;
  if (data.failed.length > 0 || (data.duties?.failed.length ?? 0) > 0) {
    return <ProblemCard title="일부 고객의 할 일을 읽지 못했어요" note="남은 일이 더 있을 수 있어요. 다시 불러와도 안 되면 팀장에게 알려 주세요." retry={() => void view.reload()} />;
  }
  const later = (data.duties?.duties ?? []).filter((line) => line.dueOn > today && (!owner || line.ownerName === owner)).length;
  const isDayOff = dayOffOf(data.daysOff);
  const tomorrow = addDays(today, 1);
  const nextDay = workFrom(tomorrow, isDayOff);
  const nextWord = nextDay === tomorrow ? "내일 할 일은 내일 아침 9시에 여기에 나와요." : `다음 할 일은 ${longDayWeek(nextDay)} 아침 9시에 여기에 나와요.`;
  const tidy = records.length > 0 ? { label: `틈날 때 정리할 기록 ${records.length}건 하기`, run: () => onPick(records[0].id) } : undefined;
  // 답을 기다리는 방이 있으면 그 방이 먼저고, 정리할 기록은 그다음이다.
  const chat = rooms > 0 ? { label: "팀채팅방 보기", run: () => go({ tab: "rooms", company: null, dutyId: null }) } : undefined;
  const waits = `고객이 답을 기다리는 팀채팅방이 ${rooms}곳 있어요.`;
  if (finished > 0) {
    const lead = chat ? `${waits} ` : (data.duties?.noDuty.length ?? 0) === 0 ? "빠진 고객이 한 곳도 없어요. " : "";
    return <DoneCard title={`오늘 할 일 ${finished}건을 다 끝냈어요`} note={lead + nextWord} counts={{ finished, next: later }} action={chat ?? tidy} also={chat && tidy} />;
  }
  if (chat) return <DoneCard title="오늘 할 고객 일은 없어요" note={waits} action={chat} also={tidy} />;
  const none = !data.duties?.duties.length;
  const rest = isDayOff(today) ? "오늘은 쉬는 날이에요. " : "";
  const next = none ? "새 정책을 찾거나 기한이 되면 여기에 나와요." : soon[0] ? `다음은 ${longDayWeek(soon[0].dueOn)}에 할 ${withName(soon[0].companyName, "일")}이에요.` : nextWord;
  return (
    <DoneCard
      title={none ? "아직 오늘 할 일이 없어요" : "오늘 할 일이 없어요"}
      note={rest + next}
      action={tidy ?? (soon[0] ? { label: "다음 일 미리 하기", run: () => onPick(soon[0].id) } : { label: "고객사 보기", run: () => go({ tab: "company", company: null, dutyId: null }) })}
    />
  );
}
