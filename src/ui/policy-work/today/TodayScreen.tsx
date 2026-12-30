"use client";

// 「오늘 할 일」 — 맨 위는 오늘 전체, 왼쪽은 할 차례, 오른쪽은 지금 할 일(또는 정책 길잡이). 저장하면 이어진 일이나 다음 일이 바로 열린다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { toast } from "@wedly/ui-shared/design/toast";
import { DUTY_CARDS } from "../../../serve/policy-duty/today-types";
import type { WorkData } from "../../../serve/policy-work/types";
import { guideActions, GuidePane } from "../guide/GuideTab";
import type { GuideActions, StepNo } from "../guide/guide-types";
import { FOCUS, type JobKind } from "../kit";
import type { WorkView } from "../screen-types";
import { DayEnd } from "./DayEnd";
import { DayJob } from "./DayJob";
import { DayList } from "./DayList";
import { DaySummary } from "./DaySummary";
import { dayBoard, followOf, openAfter, seatOf, takeSeats, type DayBoard, type DaySeat } from "./day-build";
import type { DayNext } from "./day-outs";
import type { DayPast, DayRow } from "./day-types";
import { looseIndex } from "./team-plan";
import { TeamToday } from "./TeamToday";
import { forgetDone } from "./today-done";
import { bucketOf, seoulTime } from "./today-plan";
import { listName } from "./today-text";
import { undoDone } from "./today-undo";
import { finishDescription, SENT_NOTE_KEY, type FinishSettled } from "./use-day";

const NONE: ReadonlySet<string> = new Set();

function useNow(): string {
  const [now, setNow] = useState(() => seoulTime(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(seoulTime(new Date())), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const StaleBar = ({ view }: { view: WorkView }) => (
  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2lg border border-border-card bg-background-inner-default px-4 py-3">
    <p className="min-w-0 flex-1 break-keep text-body-regular text-text-primary">화면을 새로 읽지 못했습니다. 저장한 것은 그대로 있습니다.</p>
    <Button size="small" variant="secondary" onClick={() => void view.reload()} className="max-sm:h-10">
      다시 불러오기
    </Button>
  </div>
);

const RetryBox = ({ text, retry }: { text: string; retry: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2-5xl border border-border-card bg-background-secondary-default p-4">
    <p className="break-keep text-body-regular text-text-secondary">{text}</p>
    <Button size="small" variant="secondary" onClick={retry} className="max-sm:h-10">
      다시 불러오기
    </Button>
  </div>
);

export function TodayScreen({ view }: { view: WorkView }) {
  return view.viewer.manager ? <ManagerToday view={view} /> : <StaffToday view={view} owner="" />;
}

/** 관리자는 우리 팀을 먼저 보고, 맡은 고객이 있으면 내 할 일로 오간다. 컨설턴트 이름을 누르면 그 사람의 할 일을 본다. */
function ManagerToday({ view }: { view: WorkView }) {
  const { data, index, state, viewer, go } = view;
  const now = useNow();
  const [loose, setLoose] = useState(false);
  const lines = data.duties?.duties ?? [];
  const asked = state.dutyId && !state.owner ? lines.find(({ id }) => id === state.dutyId) : undefined;
  const duty = asked && bucketOf(asked) !== "owner" ? asked : null;
  const from = duty?.ownerName || null;
  const nobody = duty !== null && !from;
  useEffect(() => {
    if (from) go({ owner: from }, "replace");
    if (nobody) setLoose(true);
  }, [from, nobody, go]);

  const owner = state.owner || from || "";
  // 「담당 없는 할 일」을 보다가 위에서 담당자를 고르고 다시 「전체」로 돌아오면 우리 팀을 보인다.
  useEffect(() => {
    if (owner) setLoose(false);
  }, [owner]);
  const bare = !owner && (loose || nobody);
  const only = useMemo(() => looseIndex(index), [index]);
  const mine =
    owner === viewer.name ||
    lines.some(({ ownerName }) => ownerName === viewer.name) ||
    [...index.companies.values()].some((company) => company.owner === viewer.name);
  const show = (next: string) => {
    setLoose(false);
    go({ owner: next, dutyId: null, when: null });
  };
  if (!data.duties) return <RetryBox text="오늘 할 일을 읽지 못했습니다." retry={() => void view.reload()} />;
  return (
    <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
      {bare || (owner && owner !== viewer.name) ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="break-keep text-headline-semibold text-text-primary">{bare ? "담당 없는 할 일을 보고 있습니다" : `${owner} 담당의 할 일을 보고 있습니다`}</p>
          <Button size="small" variant="secondary" onClick={() => show("")} className="max-sm:h-10">
            우리 팀 보기
          </Button>
        </div>
      ) : (
        mine && (
          <div role="group" aria-label="누구의 할 일을 볼지" className="inline-flex gap-1 self-start rounded-2lg border border-border-card bg-background-inner-default p-1">
            {[
              { name: "우리 팀", to: "" },
              { name: "내 할 일", to: viewer.name },
            ].map(({ name, to }) => (
              <button
                key={name}
                type="button"
                aria-pressed={owner === to}
                onClick={() => show(to)}
                className={cx(
                  "min-h-8 rounded-lg px-3.5 text-body-medium transition-colors duration-150 max-sm:min-h-10",
                  FOCUS,
                  owner === to ? "bg-accent-50 text-accent-600" : "text-text-secondary hover:text-text-primary",
                )}
              >
                {name}
              </button>
            ))}
          </div>
        )
      )}
      {owner || bare ? (
        <StaffToday key={owner} view={bare ? { ...view, index: only, data: only.data } : view} owner={owner} loose={bare} />
      ) : (
        <>
          {view.stale && <StaleBar view={view} />}
          <TeamToday view={view} now={now} onLoose={() => setLoose(true)} />
        </>
      )}
    </div>
  );
}

interface PendingAfter {
  beforeData: WorkData;
  beforeRows: readonly DayRow[];
  doneId: string;
  restoreId: string;
  kind: JobKind | null;
  companyName: string;
  label: string;
  next: DayNext | null;
  undo: (() => Promise<unknown>) | null;
  hadSent: boolean;
}

interface OpenPath {
  customerKey: string;
  bucketKey: string;
  step?: StepNo;
}

const errText = (error: unknown, fallback: string): string => (error instanceof Error && error.message ? error.message : fallback);

function StaffToday({ view, owner, loose = false }: { view: WorkView; owner: string; loose?: boolean }) {
  const { data, index, state, today, drafts, endpoints } = view;
  const board = useMemo(() => dayBoard(index, owner, today, drafts), [index, owner, today, drafts]);
  const [kind, setKind] = useState<JobKind | null>(null);
  const [path, setPath] = useState<OpenPath | null>(null);
  const [goneState, setGone] = useState<{ from: WorkData; ids: ReadonlySet<string> } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [seats, setSeats] = useState<readonly DaySeat[]>([]);

  const gone = goneState?.from === data ? goneState.ids : NONE;
  const rows = useMemo(() => (board ? takeSeats(gone.size === 0 ? board.rows : board.rows.filter((row) => !gone.has(row.id)), seats) : []), [board, gone, seats]);
  const counts = useMemo(
    () =>
      gone.size === 0 && board
        ? board.counts
        : (Object.fromEntries(DUTY_CARDS.map((k) => [k, rows.filter((row) => row.kind === k).length])) as Record<JobKind, number>),
    [board, gone, rows],
  );

  // 보던 종류의 일이 모두 끝나면 자동으로 전체 보기로 돌아간다.
  const spent = kind !== null && rows.every((row) => row.kind !== kind);
  const effectiveKind = spent ? null : kind;
  useEffect(() => {
    if (spent) setKind(null);
  }, [spent]);

  const seen = useMemo(() => (effectiveKind === null ? rows : rows.filter((row) => row.kind === effectiveKind)), [rows, effectiveKind]);
  const wantedId = state.dutyId
    ? rows.some((row) => row.id === state.dutyId)
      ? state.dutyId
      : (data.duties?.duties.find((duty) => duty.id === state.dutyId)?.under ?? state.dutyId)
    : null;
  const pickedRow = (wantedId && rows.find((row) => row.id === wantedId)) || seen[0] || null;
  const currentId = pickedRow?.id ?? null;
  const line = currentId && board ? (board.lines.get(currentId) ?? null) : null;

  // 처음 열 때는 그대로 두고, 다른 일이나 정책 길잡이로 바뀌면 그 카드 맨 위로 화면을 옮긴다.
  const jobRef = useRef<HTMLDivElement | null>(null);
  const shown = path ? `${path.customerKey}:${path.bucketKey}` : (currentId ?? "");
  const beforeShown = useRef(shown);
  useEffect(() => {
    if (beforeShown.current === shown) return;
    beforeShown.current = shown;
    jobRef.current?.scrollIntoView?.({ block: "start" });
  }, [shown]);

  const dataRef = useRef(data);
  const latestView = useRef(view);
  useEffect(() => {
    dataRef.current = data;
    latestView.current = view;
  });

  const runUndo = useCallback(async (doneId: string, restoreId: string, companyName: string, undo: () => Promise<unknown>, hadSent: boolean) => {
    setUndoing(true);
    try {
      await undo();
      const now = latestView.current;
      forgetDone(now.drafts, doneId);
      now.drafts.set(SENT_NOTE_KEY(doneId), undefined);
      setGone(null);
      setSeats((old) => old.filter((seat) => seat.doneId !== doneId));
      toast.success(`${companyName} 일을 되돌렸습니다.`, {
        description: hadSent ? "이미 보낸 글은 되돌릴 수 없습니다." : undefined,
      });
      await now.reload();
      // 되돌린 일이 거른 목록이나 열어 둔 진행 화면에 가려지지 않게 한다.
      setPath(null);
      setKind(null);
      latestView.current.go({ tab: "today", dutyId: restoreId }, "replace");
    } catch (error) {
      toast.error("되돌리지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
    } finally {
      setUndoing(false);
    }
  }, []);

  const announceFinish = useCallback(
    (pending: PendingAfter, followTitle: string | null) => {
      const description = finishDescription(followTitle, pending.next);
      toast.success(`${pending.companyName}: ${pending.label}`, {
        description,
        actions: pending.undo
          ? [{ label: "되돌리기", onClick: () => void runUndo(pending.doneId, pending.restoreId, pending.companyName, pending.undo!, pending.hadSent) }]
          : undefined,
      });
    },
    [runUndo],
  );

  const pendingRef = useRef<PendingAfter | null>(null);
  const applyPending = useCallback(
    (nextBoard: Pick<DayBoard, "rows" | "lines">) => {
      const pending = pendingRef.current;
      if (!pending) return;
      pendingRef.current = null;
      const follow = followOf(pending.doneId, nextBoard);
      const after = openAfter(pending.beforeRows, pending.doneId, nextBoard, pending.kind, pending.restoreId);
      const seat = seatOf(pending.beforeRows, pending.doneId, nextBoard, pending.restoreId);
      if (seat) setSeats((old) => [...old.filter((one) => one.id !== seat.id), seat]);
      setPath(null);
      setKind(after.kind);
      announceFinish(pending, follow?.title ?? null);
      latestView.current.go({ dutyId: after.id }, "replace");
    },
    [announceFinish],
  );

  useEffect(() => {
    if (!board || !pendingRef.current || pendingRef.current.beforeData === data) return;
    applyPending({ rows, lines: board.lines });
  }, [data, board, rows, applyPending]);

  const onSettled = useCallback(
    async ({ line: savedLine, doneId, plan, undo, hadSent }: FinishSettled) => {
      const beforeData = dataRef.current;
      pendingRef.current = {
        beforeData,
        beforeRows: rows,
        doneId,
        restoreId: savedLine.id,
        kind: effectiveKind,
        companyName: listName(savedLine),
        label: plan.label,
        next: plan.next,
        undo,
        hadSent,
      };
      await latestView.current.reload();
      // 다시 읽기가 실패하거나 새 자료 참조가 바뀌지 않았으면 지금 목록에서 바로 다음 일로 넘어간다.
      if (pendingRef.current && dataRef.current === beforeData && board) {
        const nextGone = new Set([...gone, savedLine.id]);
        setGone({ from: beforeData, ids: nextGone });
        applyPending({ rows: rows.filter((row) => !nextGone.has(row.id)), lines: board.lines });
      }
    },
    [rows, effectiveKind, board, gone, applyPending],
  );

  const pick = useCallback(
    (id: string) => {
      setPath(null);
      if (id === currentId) {
        jobRef.current?.scrollIntoView?.({ block: "start" });
        return;
      }
      view.go({ dutyId: id }, "replace");
    },
    [currentId, view],
  );

  const onKind = useCallback(
    (next: JobKind) => {
      setPath(null);
      setKind((cur) => (cur === next ? null : next));
      view.go({ dutyId: null }, "replace");
    },
    [view],
  );

  const onAll = useCallback(() => {
    setPath(null);
    setKind(null);
    view.go({ dutyId: null }, "replace");
  }, [view]);

  const onOpenPath = useCallback((customerKey: string, bucketKey: string, step?: StepNo) => {
    setPath({ customerKey, bucketKey, step });
  }, []);

  const baseActions = useMemo(() => guideActions(view), [view]);
  const todayActions = useMemo<GuideActions>(
    () => ({
      openJob: (dutyId) => {
        setPath(null);
        view.go({ tab: "today", dutyId, company: null, bucket: null }, "replace");
      },
      openPath: (customerKey, bucketKey) => setPath({ customerKey, bucketKey }),
      makeJob: baseActions.makeJob,
    }),
    [view, baseActions.makeJob],
  );

  if (!board) return <RetryBox text="오늘 할 일을 읽지 못했습니다." retry={() => void view.reload()} />;

  const past: DayPast[] = board.ended.map((item) => {
    const undo = undoDone(endpoints, item.done);
    const hadSent = Boolean(drafts.get<boolean>(SENT_NOTE_KEY(item.done.id)));
    const restoreId = item.done.kind === "docs" && item.done.bucketKey ? item.done.id.replace("|docs|", "|apply|") : item.done.id;
    return {
      id: item.done.id,
      name: item.name,
      title: item.title,
      picked: item.picked,
      undo: undo ? () => void runUndo(item.done.id, restoreId, item.name, undo, hadSent) : null,
    };
  });

  const hasUnread = data.failed.length > 0 || (data.duties?.failed.length ?? 0) > 0;

  return (
    <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
      <DaySummary left={rows.length} done={board.ended.length} cover={board.cover} counts={counts} kind={effectiveKind} onKind={onKind} loose={loose} />
      {view.stale && <StaleBar view={view} />}
      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-5">
        <DayList rows={rows} kind={effectiveKind} picked={currentId} onPick={pick} onAll={onAll} waits={board.waits} past={past} busy={undoing} unread={hasUnread} loose={loose} />
        <div ref={jobRef} className="min-w-0 scroll-mt-[120px] max-lg:order-first">
          {path ? (
            <GuidePane
              key={`${path.customerKey}:${path.bucketKey}:${path.step ?? ""}`}
              view={view}
              customerKey={path.customerKey}
              bucketKey={path.bucketKey}
              start={path.step}
              onClose={() => setPath(null)}
              actions={todayActions}
            />
          ) : line ? (
            <DayJob key={line.id} view={view} line={line} actions={todayActions} onOpenPath={onOpenPath} onSettled={onSettled} />
          ) : hasUnread ? (
            <RetryBox text="일부 고객의 할 일을 읽지 못했습니다. 남은 일이 더 있을 수 있습니다." retry={() => void view.reload()} />
          ) : (
            <DayEnd cover={board.cover} again={board.again} loose={loose} />
          )}
        </div>
      </div>
    </div>
  );
}
