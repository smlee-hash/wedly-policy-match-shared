"use client";

// 새 「오늘 할 일」 카드가 따로 읽고 저장하는 상태 — 이야기, 여덟 단계 길, 들은 답 · 받은 서류 표시, AI 피드백, 완료 저장과 되돌리기.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@wedly/ui-shared/design/toast";
import { commonDocOf } from "../../../serve/policy-duty/today-types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { caseId } from "../../../serve/policy-work/types";
import { todayText } from "../duty-text";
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
  saveCommonMark,
  saveInterviewMark,
  type FeedbackRead,
  type TalkState,
} from "./day-read";
import type { DayFinish, DayRoad, DayWork } from "./day-types";
import { firstMarks, lastCall, marksAfter, type DayLook, type DayTools } from "./day-work";
import { keepDone } from "./today-done";
import type { OutPlace } from "./today-outs";
import { savedDutyId, sendPlan, type Undo } from "./today-save";
import { useMoney } from "./use-job";

const HEARD_KEY = (customerKey: string) => `day-heard:${customerKey}`;
const LOCAL_MARKS_KEY = (dutyId: string) => `day-marks:${dutyId}`;
export const SENT_NOTE_KEY = (dutyId: string) => `day-sent:${dutyId}`;

const errText = (error: unknown, fallback: string): string => (error instanceof Error && error.message ? error.message : fallback);

/** 고객 한 곳과 나눈 이야기와 약속. */
export function useDayTalks(view: WorkView, line: DutyLine): TalkState {
  const url = view.endpoints.day?.talks;
  const load = useLoad(url && line.customerKey ? `talks|${url}|${line.customerKey}` : null, view.data.readAt, (signal) => readTalks(url!, line.customerKey, signal));
  if (!line.customerKey) return "nobody";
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
  const [submitting, setSubmitting] = useState(false);
  const current = state?.key === key ? state.value : null;

  const mountedRef = useRef(true);
  const activeKeyRef = useRef(key);
  const seqRef = useRef(0);
  const runningRef = useRef(false);
  const runTokenRef = useRef(0);
  const currentRef = useRef<FeedbackRead | null>(current);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
      runTokenRef.current += 1;
      runningRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeKeyRef.current = key;
    seqRef.current += 1;
    runTokenRef.current += 1;
    runningRef.current = false;
    setSubmitting(false);
  }, [key]);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  useEffect(() => {
    if (!active || !readUrl) return;
    const abort = new AbortController();
    const targetKey = key;
    const seq = ++seqRef.current;
    void readFeedback(readUrl, line.customerKey, abort.signal).then(
      (next) => {
        if (abort.signal.aborted || !mountedRef.current || activeKeyRef.current !== targetKey || seq !== seqRef.current) return;
        setState({ key: targetKey, value: next });
      },
      () => {
        // 읽기 실패는 기존 요약 값으로 이어 간다.
      },
    );
    return () => abort.abort();
  }, [active, readUrl, line.customerKey, key]);

  const run = useMemo(() => {
    if (!runUrl || line.kind !== "ai_feedback") return null;
    return () => {
      if (runningRef.current) return;
      runningRef.current = true;
      const token = ++runTokenRef.current;
      setSubmitting(true);
      const targetKey = key;
      const seq = ++seqRef.current;
      const before = currentRef.current;
      const requestId = crypto.randomUUID();
      setState({ key: targetKey, value: { state: "running", runId: before?.runId ?? null, items: before?.items ?? [], failure: null } });
      void runFeedback(runUrl, line.customerKey, requestId)
        .then(
          (next) => {
            if (!mountedRef.current || activeKeyRef.current !== targetKey || seq !== seqRef.current) return;
            setState({ key: targetKey, value: next });
          },
          (error: unknown) => {
            if (!mountedRef.current || activeKeyRef.current !== targetKey || seq !== seqRef.current) return;
            const failure = errText(error, "AI 피드백을 시작하지 못했습니다. 다시 눌러 주세요.");
            setState({ key: targetKey, value: { state: "failed", runId: before?.runId ?? null, items: before?.items ?? [], failure } });
          },
        )
        .finally(() => {
          if (runTokenRef.current === token) {
            runningRef.current = false;
            if (mountedRef.current) setSubmitting(false);
          }
        });
    };
  }, [runUrl, line.kind, line.customerKey, key]);

  // runFeedback 이 끝난 뒤에도 running 상태면 10초 간격으로 상태를 묻는다. run() 진행 중에는 폴링을 억제한다.
  useEffect(() => {
    if (!active || !readUrl || submitting || current?.state !== "running") return;
    const abort = new AbortController();
    const targetKey = key;
    const timer = setTimeout(() => {
      const seq = ++seqRef.current;
      void readFeedback(readUrl, line.customerKey, abort.signal).then(
        (next) => {
          if (abort.signal.aborted || !mountedRef.current || activeKeyRef.current !== targetKey || seq !== seqRef.current) return;
          setState({ key: targetKey, value: next });
        },
        () => undefined,
      );
    }, FEEDBACK_WAIT_MS);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [active, readUrl, line.customerKey, key, submitting, current]);

  return { feedback: current, run };
}

/** 줄이 가리키는 정책 열쇠. 차례 안내 · 단일 정책 서류처럼 `line.bucketKey` 가 비었으면 `brief.policy` 에서 찾는다. */
const policyKeyOf = (line: DutyLine): string | null => line.bucketKey ?? line.brief?.policy?.bucketKey ?? null;

/** 인터뷰 「들은 답」 표시. 누를 때마다 저장하고 다른 일로 갔다 와도 남긴다. */
function useInterviewHeard(
  url: string | undefined,
  line: DutyLine,
  drafts: WorkDrafts,
): { heard: readonly string[]; onHeard: DayTools["onHeard"]; waitHeard: () => Promise<boolean> } {
  const fromBrief = (line.brief?.interview as { heard?: readonly string[] } | null)?.heard;
  const kept = drafts.get<string[]>(HEARD_KEY(line.customerKey));
  const initial = useMemo(() => kept ?? [...(fromBrief ?? [])], [kept, fromBrief]);
  const [saved, setSaved] = useState<{ customerKey: string; list: string[] } | null>(null);
  const heard = saved?.customerKey === line.customerKey ? saved.list : initial;

  const mountedRef = useRef(true);
  const customerRef = useRef(line.customerKey);
  const seqRef = useRef(0);
  const latestRef = useRef<string[]>(heard);
  const committedRef = useRef<string[]>(initial);
  const pendingHeardRef = useRef<Set<Promise<{ ok: boolean; notified: boolean }>>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    const pending = pendingHeardRef.current;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
      pending.clear();
    };
  }, []);

  const savedCustomer = saved?.customerKey ?? null;
  useEffect(() => {
    customerRef.current = line.customerKey;
    seqRef.current += 1;
    pendingHeardRef.current.clear();
    latestRef.current = initial;
    committedRef.current = initial;
  }, [line.customerKey]);

  useEffect(() => {
    if (savedCustomer === line.customerKey) return;
    latestRef.current = initial;
    committedRef.current = initial;
  }, [line.customerKey, savedCustomer, initial]);

  const onHeard = useMemo<DayTools["onHeard"]>(() => {
    if (!url) return null;
    return (key, on) => {
      const targetCustomer = line.customerKey;
      const seq = ++seqRef.current;
      const base = customerRef.current === targetCustomer ? latestRef.current : initial;
      const optimistic = on ? [...new Set([...base, key])] : base.filter((k) => k !== key);
      latestRef.current = optimistic;
      setSaved({ customerKey: targetCustomer, list: optimistic });
      const job = saveInterviewMark(url, targetCustomer, key, on).then(
        (res) => {
          if (mountedRef.current && customerRef.current === targetCustomer && seq === seqRef.current) {
            latestRef.current = res.heard;
            committedRef.current = res.heard;
            setSaved({ customerKey: targetCustomer, list: res.heard });
            drafts.set(HEARD_KEY(targetCustomer), res.heard);
          }
          return { ok: true, notified: false };
        },
        (error: unknown) => {
          const latest = mountedRef.current && customerRef.current === targetCustomer && seq === seqRef.current;
          if (latest) {
            latestRef.current = committedRef.current;
            setSaved({ customerKey: targetCustomer, list: committedRef.current });
            toast.error("답 표시를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
          }
          return { ok: false, notified: latest };
        },
      );
      pendingHeardRef.current.add(job);
      void job.finally(() => pendingHeardRef.current.delete(job));
    };
  }, [url, line.customerKey, initial, drafts]);

  const waitHeard = useCallback(async (): Promise<boolean> => {
    let ok = true;
    let notified = false;
    while (pendingHeardRef.current.size > 0) {
      const batch = [...pendingHeardRef.current];
      const results = await Promise.all(batch);
      for (const result of results) {
        if (!result.ok) {
          ok = false;
          if (result.notified) notified = true;
        }
      }
    }
    if (!ok && !notified) {
      toast.error("답 표시를 저장하지 못했습니다.", { description: "들은 답 표시를 다시 확인한 뒤 저장해 주세요." });
    }
    return ok;
  }, []);

  return { heard, onHeard, waitHeard };
}

/** 정책 한 건의 여덟 단계 길과 들은 답 · 받은 서류 표시. */
export function useDayGuide(
  view: WorkView,
  line: DutyLine,
  onOpen: (step: StepNo) => void,
): {
  road: DayRoad;
  marks: Record<string, string>;
  onMark: DayTools["onMark"];
  waitMarks: () => Promise<boolean>;
  onWrote: DayTools["onWrote"];
  wrote: boolean;
  step: DayLook["step"];
  applyUrl: string | null;
} {
  const { index, today, endpoints, data, drafts } = view;
  const pathUrl = endpoints.guide?.path;
  const markUrl = endpoints.guide?.mark;
  const daysUrl = endpoints.guide?.days;
  const commonUrl = endpoints.day?.commonMark;
  const bucketKey = policyKeyOf(line);
  const isPolicy = bucketKey !== null;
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

  const markKey = `${line.id}:${line.customerKey}:${bucketKey ?? ""}:${data.readAt}`;
  const [markState, setMarkState] = useState<{ key: string; marks: Record<string, string> } | null>(null);
  const localDraft = !isPolicy ? (drafts.get<Record<string, string>>(LOCAL_MARKS_KEY(line.id)) ?? null) : null;
  const serverMarks = isPolicy ? (load?.state === "ready" ? load.value.marks : null) : localDraft;
  const baseMarks = useMemo(() => firstMarks(line, serverMarks), [line, serverMarks]);
  const marks = markState?.key === markKey ? markState.marks : baseMarks;

  const mountedRef = useRef(true);
  const markKeyRef = useRef(markKey);
  const seqRef = useRef(0);
  const latestMarksRef = useRef<Record<string, string>>(marks);
  const committedMarksRef = useRef<Record<string, string>>(baseMarks);
  const pendingMarksRef = useRef<Set<Promise<{ ok: boolean; notified: boolean }>>>(new Set());
  /** 고객과 공통 서류마다 마지막으로 누른 표시의 저장. */
  const commonTailsRef = useRef(new Map<string, Promise<{ ok: boolean; notified: boolean }>>());

  useEffect(() => {
    mountedRef.current = true;
    const pending = pendingMarksRef.current;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
      pending.clear();
    };
  }, []);

  const markedKey = markState?.key ?? null;
  useEffect(() => {
    markKeyRef.current = markKey;
    seqRef.current += 1;
    pendingMarksRef.current.clear();
    latestMarksRef.current = baseMarks;
    committedMarksRef.current = baseMarks;
  }, [markKey]);

  useEffect(() => {
    if (markedKey === markKey) return;
    latestMarksRef.current = baseMarks;
    committedMarksRef.current = baseMarks;
  }, [markKey, markedKey, baseMarks]);

  const onMark = useMemo<DayTools["onMark"]>(() => {
    if (isPolicy) {
      if (!markUrl) return null;
      return (id, value) => {
        const targetKey = markKey;
        const seq = ++seqRef.current;
        const next = { ...latestMarksRef.current };
        if (value === null) delete next[id];
        else next[id] = value;
        latestMarksRef.current = next;
        setMarkState({ key: targetKey, marks: next });
        const job = saveGuideMark(markUrl, { customerKey: line.customerKey, bucketKey }, id, value).then(
          (saved) => {
            const merged = marksAfter(line, saved, next);
            if (mountedRef.current && markKeyRef.current === targetKey && seq === seqRef.current) {
              latestMarksRef.current = merged;
              committedMarksRef.current = merged;
              setMarkState({ key: targetKey, marks: merged });
            }
            return { ok: true, notified: false };
          },
          (error: unknown) => {
            const latest = mountedRef.current && markKeyRef.current === targetKey && seq === seqRef.current;
            if (latest) {
              latestMarksRef.current = committedMarksRef.current;
              setMarkState({ key: targetKey, marks: committedMarksRef.current });
              toast.error("표시를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
            }
            return { ok: false, notified: latest };
          },
        );
        pendingMarksRef.current.add(job);
        void job.finally(() => pendingMarksRef.current.delete(job));
      };
    }
    // 정책 번호가 없는 일은 할 일 저장(endpoints.duty)으로 끝낸다. 체크 표시는 세션에 남기고, 공통 서류는 고객의 표시로도 저장한다.
    if (!endpoints.duty) return null;
    const put = (from: Record<string, string>, id: string, value: string | null) => {
      const next = { ...from };
      if (value === null) delete next[id];
      else next[id] = value;
      return next;
    };
    const show = (next: Record<string, string>) => {
      latestMarksRef.current = next;
      setMarkState({ key: markKey, marks: next });
    };
    return (id, value) => {
      const here = () => mountedRef.current && markKeyRef.current === markKey;
      const keep = () => {
        // 다른 고객으로 옮겨 간 뒤에 저장이 끝나도 다시 열면 보이게 세션에는 늘 남긴다.
        const kept = drafts.get<Record<string, string>>(LOCAL_MARKS_KEY(line.id)) ?? baseMarks;
        drafts.set(LOCAL_MARKS_KEY(line.id), put(kept, id, value));
        if (here()) committedMarksRef.current = put(committedMarksRef.current, id, value);
      };
      show(put(latestMarksRef.current, id, value));
      const docKey = commonDocOf(id);
      if (!commonUrl || !docKey) return keep();
      // 잇달아 누르면 앞의 저장이 끝난 뒤에 보낸다. 늦게 닿은 앞의 값이 마지막 값을 덮지 않는다.
      const tails = commonTailsRef.current;
      const tailKey = JSON.stringify([line.customerKey, docKey]);
      const before = tails.get(tailKey);
      const send = () => saveCommonMark(commonUrl, line.customerKey, docKey, value !== null);
      const isLast = () => tails.get(tailKey) === job;
      const job: Promise<{ ok: boolean; notified: boolean }> = (before ? before.then(send) : send()).then(
        () => {
          keep();
          return { ok: true, notified: false };
        },
        (error: unknown) => {
          // 뒤에 누른 것이 있으면 그 결과만 본다.
          if (!isLast()) return { ok: true, notified: false };
          const notified = here();
          if (notified) {
            show(put(latestMarksRef.current, id, committedMarksRef.current[id] ?? null));
            toast.error("표시를 저장하지 못했습니다.", { description: errText(error, "잠시 뒤 다시 눌러 주세요.") });
          }
          return { ok: false, notified };
        },
      );
      tails.set(tailKey, job);
      pendingMarksRef.current.add(job);
      void job.finally(() => {
        pendingMarksRef.current.delete(job);
        if (isLast()) tails.delete(tailKey);
      });
    };
  }, [isPolicy, markUrl, commonUrl, endpoints.duty, bucketKey, line, markKey, drafts, baseMarks]);

  const waitMarks = useCallback(async (): Promise<boolean> => {
    let ok = true;
    let notified = false;
    while (pendingMarksRef.current.size > 0) {
      const batch = [...pendingMarksRef.current];
      const results = await Promise.all(batch);
      for (const result of results) {
        if (!result.ok) {
          ok = false;
          if (result.notified) notified = true;
        }
      }
    }
    if (!ok && !notified) {
      toast.error("표시를 저장하지 못했습니다.", { description: "받은 서류 표시를 다시 확인한 뒤 저장해 주세요." });
    }
    return ok;
  }, []);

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

  return { road, marks, onMark, waitMarks, onWrote, wrote: at?.step === "send", step: at?.ended === null ? at.step : null, applyUrl };
}

/** 카드가 필요한 모든 읽기와 도구 한 묶음. */
export function useDayCardData(
  view: WorkView,
  line: DutyLine,
  onOpenStep: (step: StepNo) => void,
): {
  talk: TalkState;
  road: DayRoad;
  look: DayLook;
  tools: DayTools;
  place: OutPlace;
  waitMarks: () => Promise<boolean>;
  waitHeard: () => Promise<boolean>;
} {
  const { data, index, today, endpoints, drafts } = view;
  const talk = useDayTalks(view, line);
  const { feedback, run: runFeedback } = useDayFeedback(view, line);
  const { heard, onHeard, waitHeard } = useInterviewHeard(endpoints.day?.interviewMark, line, drafts);
  const { road, marks, onMark, waitMarks, onWrote, wrote, step, applyUrl } = useDayGuide(view, line, onOpenStep);
  const { money } = useMoney(endpoints.dutyMoney, line);

  const policyKey = policyKeyOf(line);
  const stage = data.duties?.stages?.[line.customerKey] ?? null;
  const category = policyKey ? (index.policies.get(policyKey)?.category ?? null) : null;
  const item = policyKey ? (index.cases.get(caseId(line.customerKey, policyKey)) ?? null) : null;
  const isDayOff = useMemo(() => dayOffOf(data.daysOff), [data.daysOff]);
  const place: OutPlace = useMemo(
    () => ({ line, today, staged: Boolean(item && endpoints.journey), isDayOff }),
    [line, today, item, endpoints.journey, isDayOff],
  );
  const said = useMemo(() => lastCall(talk), [talk]);
  const look: DayLook = useMemo(
    () => ({ stage, step, marks, heard, feedback, money, wrote, applyUrl, category, said }),
    [stage, step, marks, heard, feedback, money, wrote, applyUrl, category, said],
  );
  const tools: DayTools = useMemo(
    () => ({ onMark, onHeard, runFeedback, onWrote }),
    [onMark, onHeard, runFeedback, onWrote],
  );
  return { talk, road, look, tools, place, waitMarks, waitHeard };
}

export interface FinishSettled {
  line: DutyLine;
  /** 서버 감사 기록 · `doneToday` · 이어진 일(`follows`)이 가리키는 줄 번호. */
  doneId: string;
  plan: DayPlan;
  undo: Undo;
  hadSent: boolean;
}

/** 일을 끝내는 저장. 진행 중인 표시 저장을 먼저 마치고, 강사 질문 · 의견 넣기 뒤 할 일을 저장한다. */
export function useDayFinish(view: WorkView, onSettled: (settled: FinishSettled) => Promise<void> | void) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const pendingReqRef = useRef<{ key: string; id: string } | null>(null);

  const finish = useCallback(
    async (
      line: DutyLine,
      place: OutPlace,
      work: DayWork,
      feedback: FeedbackRead | null,
      end: DayFinish,
      waitMarks?: () => Promise<boolean>,
      waitHeard?: () => Promise<boolean>,
    ) => {
      if (busy.current) return;
      const plan = dayPlan(place, end);
      if (typeof plan === "string") {
        toast.error(plan);
        return;
      }
      const { endpoints, index, drafts } = view;
      const policyKey = policyKeyOf(line);
      const item = policyKey ? (index.cases.get(caseId(line.customerKey, policyKey)) ?? null) : null;
      busy.current = true;
      setSaving(true);
      try {
        if (work.type === "docs" && waitMarks) {
          const ok = await waitMarks();
          if (!ok) return;
        }
        if (work.type === "interview" && waitHeard) {
          const ok = await waitHeard();
          if (!ok) return;
        }
        if (work.type === "coach" && end.how === "chosen") {
          const url = endpoints.day?.coachAsk;
          if (!url) {
            toast.error("지금은 강사에게 질문을 보낼 수 없습니다.");
            return;
          }
          const reqKey = `coach|${line.id}|${[...end.ids].sort().join(",")}`;
          const requestId = pendingReqRef.current?.key === reqKey ? pendingReqRef.current.id : crypto.randomUUID();
          pendingReqRef.current = { key: reqKey, id: requestId };
          const questions = work.items.filter((one) => end.ids.includes(one.id)).map((one) => one.name);
          await askCoach(url, line.customerKey, requestId, questions);
        }
        if (work.type === "merge" && end.how === "chosen") {
          const url = endpoints.day?.feedbackPick;
          if (!url) {
            toast.error("지금은 할 일을 넣을 수 없습니다.");
            return;
          }
          let runId = feedback?.runId ?? null;
          if (!runId && endpoints.day?.feedbackRead) {
            try {
              const latest = await readFeedback(endpoints.day.feedbackRead, line.customerKey);
              runId = latest.runId;
            } catch {
              runId = null;
            }
          }
          if (!runId) {
            toast.error("피드백 정보를 아직 읽지 못했습니다. 잠시 뒤 다시 눌러 주세요.");
            return;
          }
          const reqKey = `merge|${line.id}|${runId}|${[...end.ids].sort().join(",")}`;
          const requestId = pendingReqRef.current?.key === reqKey ? pendingReqRef.current.id : crypto.randomUUID();
          pendingReqRef.current = { key: reqKey, id: requestId };
          try {
            await pickFeedback(url, { customerKey: line.customerKey, requestId, runId, ids: end.ids });
          } catch (error) {
            if (error instanceof WorkRequestError && error.code === FEEDBACK_CHANGED) {
              pendingReqRef.current = null;
              toast.error("피드백이 새로 나왔습니다. 목록을 다시 불러옵니다.");
              void view.reload();
              return;
            }
            throw error;
          }
        }
        const undo = await sendPlan(endpoints, line, item, plan);
        pendingReqRef.current = null;
        const doneId = savedDutyId(line, plan);
        keepDone(drafts, doneId, { label: plan.label, title: todayText(line, view.today).title });
        drafts.set(LOCAL_MARKS_KEY(line.id), undefined);
        const hadSent = Boolean(plan.sent);
        if (hadSent) drafts.set(SENT_NOTE_KEY(doneId), true);
        else drafts.set(SENT_NOTE_KEY(doneId), undefined);
        await onSettled({ line, doneId, plan, undo, hadSent });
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
