"use client";

// 새 「오늘 할 일」 카드가 따로 읽고 저장하는 상태 — 이야기, 여덟 단계 길, 들은 답 · 받은 서류 표시, AI 피드백, 완료 저장과 되돌리기.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@wedly/ui-shared/design/toast";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { caseId } from "../../../serve/policy-work/types";
import { buildSteps } from "../guide/build-steps";
import { guidePolicy, openStep } from "../guide/from-work";
import { readGuidePath, saveGuideDay, saveGuideMark } from "../guide/guide-read";
import type { StepNo } from "../guide/guide-types";
import { guidePathOf } from "../guide/path-of";
import { useLoad } from "../guide/use-load";
import { dayText } from "../kit";
import type { WorkView } from "../screen-types";
import { WorkRequestError } from "../work-api";
import { dayOffOf } from "../work-days";
import type { WorkDrafts } from "../work-drafts";
import { dayPlan, type DayPlan } from "./day-outs";
import {
  askCoach,
  FEEDBACK_CHANGED,
  FEEDBACK_WAIT_MS,
  pickFeedback,
  readFeedback,
  readTalks,
  runFeedback,
  saveInterviewMark,
  type FeedbackRead,
  type TalkRead,
} from "./day-read";
import type { DayFinish, DayRoad, DayWork } from "./day-types";
import { firstMarks, type DayLook, type DayTools } from "./day-work";
import { keepDone } from "./today-done";
import type { OutPlace } from "./today-outs";
import { sendPlan, type Undo } from "./today-save";
import { useMoney } from "./use-job";

const HEARD_KEY = (customerKey: string) => `day-heard:${customerKey}`;
export const SENT_NOTE_KEY = (dutyId: string) => `day-sent:${dutyId}`;

const errText = (error: unknown, fallback: string): string => (error instanceof Error && error.message ? error.message : fallback);

/** 고객 한 곳과 나눈 이야기와 약속. */
export function useDayTalks(view: WorkView, line: DutyLine): TalkRead | "loading" | "failed" {
  const url = view.endpoints.day?.talks;
  const load = useLoad(url ? `talks|${url}|${line.customerKey}` : null, view.data.readAt, (signal) => readTalks(url!, line.customerKey, signal));
  if (!url) return { talks: [], promise: line.brief?.promise ?? null };
  if (load?.state === "ready") return load.value;
  if (load?.state === "error") return "failed";
  return "loading";
}

const FEEDBACK_KINDS: ReadonlySet<string> = new Set(["ai_feedback", "coach_feedback", "merge_feedback"]);

/** AI 피드백 읽기 · 시작 · 10초 폴링. */
export function useDayFeedback(view: WorkView, line: DutyLine): { feedback: FeedbackRead | null; run: (() => void) | null } {
  const readUrl = view.endpoints.day?.feedbackRead;
  const runUrl = view.endpoints.day?.feedbackRun;
  const active = FEEDBACK_KINDS.has(line.kind);
  const key = `${line.customerKey}|${view.data.readAt}`;
  const [state, setState] = useState<{ key: string; value: FeedbackRead } | null>(null);
  const current = state?.key === key ? state.value : null;

  useEffect(() => {
    if (!active || !readUrl) return;
    const abort = new AbortController();
    void readFeedback(readUrl, line.customerKey, abort.signal).then(
      (next) => {
        if (!abort.signal.aborted) setState({ key, value: next });
      },
      () => {
        // 읽기 실패는 기존 요약 값으로 이어 간다.
      },
    );
    return () => abort.abort();
  }, [active, readUrl, line.customerKey, key]);

  const running = useRef(false);
  const run = useMemo(() => {
    if (!runUrl || line.kind !== "ai_feedback") return null;
    return () => {
      if (running.current) return;
      running.current = true;
      const requestId = crypto.randomUUID();
      setState({ key, value: { state: "running", runId: current?.runId ?? null, items: current?.items ?? [], failure: null } });
      void runFeedback(runUrl, line.customerKey, requestId)
        .then(
          (next) => {
            setState({ key, value: next });
          },
          (error: unknown) => {
            const failure = errText(error, "AI 피드백을 시작하지 못했습니다. 다시 눌러 주세요.");
            setState({ key, value: { state: "failed", runId: current?.runId ?? null, items: current?.items ?? [], failure } });
          },
        )
        .finally(() => {
          running.current = false;
        });
    };
  }, [runUrl, line.kind, line.customerKey, key, current]);

  // runFeedback 이 running 을 돌려준 뒤에도 10초 간격으로 상태를 묻는다.
  useEffect(() => {
    if (!active || !readUrl || current?.state !== "running") return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void readFeedback(readUrl, line.customerKey, abort.signal).then(
        (next) => {
          if (!abort.signal.aborted) setState({ key, value: next });
        },
        () => undefined,
      );
    }, FEEDBACK_WAIT_MS);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [active, readUrl, line.customerKey, key, current]);

  return { feedback: current, run };
}

/** 인터뷰 「들은 답」 표시. 누를 때마다 저장하고 다른 일로 갔다 와도 남긴다. */
function useInterviewHeard(url: string | undefined, line: DutyLine, drafts: WorkDrafts): { heard: readonly string[]; onHeard: DayTools["onHeard"] } {
  const fromBrief = (line.brief?.interview as { heard?: readonly string[] } | null)?.heard;
  const kept = drafts.get<string[]>(HEARD_KEY(line.customerKey));
  const initial = useMemo(() => kept ?? [...(fromBrief ?? [])], [kept, fromBrief]);
  const [saved, setSaved] = useState<{ customerKey: string; list: string[] } | null>(null);
  const heard = saved?.customerKey === line.customerKey ? saved.list : initial;

  const onHeard = useMemo<DayTools["onHeard"]>(() => {
    if (!url) return null;
    return (key, on) => {
      const before = heard;
      const optimistic = on ? [...new Set([...before, key])] : before.filter((k) => k !== key);
      setSaved({ customerKey: line.customerKey, list: optimistic });
      void saveInterviewMark(url, line.customerKey, key, on).then(
        (res) => {
          setSaved({ customerKey: line.customerKey, list: res.heard });
          drafts.set(HEARD_KEY(line.customerKey), res.heard);
        },
        (error: unknown) => {
          setSaved({ customerKey: line.customerKey, list: before });
          toast.error("답 표시를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
        },
      );
    };
  }, [url, line.customerKey, heard, drafts]);

  return { heard, onHeard };
}

/** 정책 한 건의 여덟 단계 길과 들은 답 · 받은 서류 표시. */
export function useDayGuide(
  view: WorkView,
  line: DutyLine,
  onOpen: (step: StepNo) => void,
): { road: DayRoad; marks: Record<string, string>; onMark: DayTools["onMark"]; onWrote: DayTools["onWrote"]; wrote: boolean; applyUrl: string | null } {
  const { index, today, endpoints, data } = view;
  const pathUrl = endpoints.guide?.path;
  const markUrl = endpoints.guide?.mark;
  const daysUrl = endpoints.guide?.days;
  const bucketKey = line.bucketKey;
  const at = bucketKey ? openStep(index, line.customerKey, bucketKey) : undefined;
  const company = index.companies.get(line.customerKey);

  const load = useLoad(
    pathUrl && bucketKey && at && company ? `path|${pathUrl}|${line.customerKey}|${bucketKey}` : null,
    data.readAt,
    (signal) => readGuidePath(pathUrl!, { customerKey: line.customerKey, bucketKey: bucketKey! }, signal),
  );

  const road = useMemo<DayRoad>(() => {
    if (!pathUrl || !at || !company) return { steps: null, state: "none", retry: null, onOpen };
    if (load?.state === "ready") {
      const steps = buildSteps(guidePathOf(guidePolicy(at, company.companyName), at, load.value).facts, today);
      return { steps, state: "ready", retry: null, onOpen };
    }
    if (load?.state === "error") return { steps: null, state: "failed", retry: load.retry, onOpen };
    return { steps: null, state: "loading", retry: null, onOpen };
  }, [pathUrl, at, company, load, today, onOpen]);

  const markKey = `${line.customerKey}:${bucketKey ?? ""}:${data.readAt}`;
  const [markState, setMarkState] = useState<{ key: string; marks: Record<string, string> } | null>(null);
  const serverMarks = load?.state === "ready" ? load.value.marks : null;
  const marks = useMemo(
    () => (markState?.key === markKey ? markState.marks : firstMarks(line, serverMarks)),
    [markState, markKey, line, serverMarks],
  );

  const onMark = useMemo<DayTools["onMark"]>(() => {
    if (!markUrl || !bucketKey) return null;
    return (id, value) => {
      const before = marks;
      const next = { ...before };
      if (value === null) delete next[id];
      else next[id] = value;
      setMarkState({ key: markKey, marks: next });
      void saveGuideMark(markUrl, { customerKey: line.customerKey, bucketKey }, id, value).then(
        (saved) => setMarkState({ key: markKey, marks: saved }),
        (error: unknown) => {
          setMarkState({ key: markKey, marks: before });
          toast.error("표시를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
        },
      );
    };
  }, [markUrl, bucketKey, line.customerKey, marks, markKey]);

  const onWrote = useMemo<DayTools["onWrote"]>(() => {
    if (!daysUrl || !bucketKey) return null;
    return () => {
      void saveGuideDay(daysUrl, { customerKey: line.customerKey, bucketKey }, "wrote", today).then(
        () => void view.reload(),
        (error: unknown) => {
          toast.error("신청서 완료를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
        },
      );
    };
  }, [daysUrl, bucketKey, line.customerKey, today, view]);

  const applyUrl =
    (line.brief?.policy as { applyUrl?: string | null } | null)?.applyUrl ??
    (at as { applyUrl?: string | null } | undefined)?.applyUrl ??
    null;

  return { road, marks, onMark, onWrote, wrote: at?.step === "send", applyUrl };
}

/** 카드가 필요한 모든 읽기와 도구 한 묶음. */
export function useDayCardData(
  view: WorkView,
  line: DutyLine,
  onOpenStep: (step: StepNo) => void,
): { talk: TalkRead | "loading" | "failed"; road: DayRoad; look: DayLook; tools: DayTools; place: OutPlace } {
  const { data, index, today, endpoints, drafts } = view;
  const talk = useDayTalks(view, line);
  const { feedback, run: runFeedback } = useDayFeedback(view, line);
  const { heard, onHeard } = useInterviewHeard(endpoints.day?.interviewMark, line, drafts);
  const { road, marks, onMark, onWrote, wrote, applyUrl } = useDayGuide(view, line, onOpenStep);
  const { money } = useMoney(endpoints.dutyMoney, line);

  const stage = data.duties?.stages?.[line.customerKey] ?? null;
  const category = line.bucketKey ? (index.policies.get(line.bucketKey)?.category ?? null) : null;
  const item = line.bucketKey ? (index.cases.get(caseId(line.customerKey, line.bucketKey)) ?? null) : null;
  const isDayOff = useMemo(() => dayOffOf(data.daysOff), [data.daysOff]);
  const place: OutPlace = useMemo(
    () => ({ line, today, staged: Boolean(item && endpoints.journey), isDayOff }),
    [line, today, item, endpoints.journey, isDayOff],
  );
  const look: DayLook = useMemo(
    () => ({ stage, marks, heard, feedback, money, wrote, applyUrl, category }),
    [stage, marks, heard, feedback, money, wrote, applyUrl, category],
  );
  const tools: DayTools = useMemo(
    () => ({ onMark, onHeard, runFeedback, onWrote }),
    [onMark, onHeard, runFeedback, onWrote],
  );
  return { talk, road, look, tools, place };
}

export interface FinishSettled {
  line: DutyLine;
  plan: DayPlan;
  undo: Undo;
  hadSent: boolean;
}

/** 일을 끝내는 저장. 강사 질문 보내기 · 의견 할 일 넣기가 먼저고, 성공하면 할 일을 저장한다. */
export function useDayFinish(view: WorkView, onSettled: (settled: FinishSettled) => Promise<void> | void) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);

  const finish = useCallback(
    async (line: DutyLine, place: OutPlace, work: DayWork, feedback: FeedbackRead | null, end: DayFinish) => {
      if (busy.current) return;
      const plan = dayPlan(place, end);
      if (typeof plan === "string") {
        toast.error(plan);
        return;
      }
      const { endpoints, index, drafts } = view;
      const item = line.bucketKey ? (index.cases.get(caseId(line.customerKey, line.bucketKey)) ?? null) : null;
      busy.current = true;
      setSaving(true);
      try {
        if (work.type === "coach" && end.how === "chosen") {
          const url = endpoints.day?.coachAsk;
          if (!url) {
            toast.error("지금은 강사에게 질문을 보낼 수 없습니다.");
            return;
          }
          const questions = work.items.filter((one) => end.ids.includes(one.id)).map((one) => one.name);
          await askCoach(url, line.customerKey, crypto.randomUUID(), questions);
        }
        if (work.type === "merge" && end.how === "chosen") {
          const url = endpoints.day?.feedbackPick;
          const runId = feedback?.runId ?? null;
          if (!url) {
            toast.error("지금은 할 일을 넣을 수 없습니다.");
            return;
          }
          if (!runId) {
            toast.error("피드백 정보를 아직 읽지 못했습니다. 잠시 뒤 다시 눌러 주세요.");
            return;
          }
          try {
            await pickFeedback(url, { customerKey: line.customerKey, requestId: crypto.randomUUID(), runId, ids: end.ids });
          } catch (error) {
            if (error instanceof WorkRequestError && error.code === FEEDBACK_CHANGED) {
              toast.error("피드백이 새로 나왔습니다. 목록을 다시 불러옵니다.");
              void view.reload();
              return;
            }
            throw error;
          }
        }
        const undo = await sendPlan(endpoints, line, item, plan);
        keepDone(drafts, line.id, plan.label);
        const hadSent = Boolean(plan.sent);
        if (hadSent) drafts.set(SENT_NOTE_KEY(line.id), true);
        else drafts.set(SENT_NOTE_KEY(line.id), undefined);
        await onSettled({ line, plan, undo, hadSent });
      } catch (error) {
        toast.error("저장하지 못했습니다.", { description: errText(error, "적은 내용은 그대로 있습니다. 다시 눌러 주세요.") });
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [view, onSettled],
  );

  return { saving, finish };
}

/** 끝냄 알림의 둘째 줄. 이어진 일이 있으면 그 제목, 아니면 다음 날짜다. */
export function finishDescription(followTitle: string | null, next: DayPlan["next"]): string | undefined {
  if (followTitle) return `이어서 할 일: ${followTitle}`;
  if (next) return `${dayText(next.day)}에 「${next.title}」가 올라옵니다.`;
  return undefined;
}
