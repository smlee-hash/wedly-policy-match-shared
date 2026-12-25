"use client";

// 오늘 안내 목록의 읽기·업체 고르기·통화 결과 임시 값·저장(NO.1061) — 그리는 일은 TodayGuideBoard 아래 부품이 한다.
import { useEffect, useRef, useState } from "react";
import type { GuideAnswer } from "../../serve/policy-deadline/daily-plan";
import type { GuideTodayView } from "../../serve/policy-deadline/guide-types";
import type { DismissReason, ScopeFilter } from "../../serve/policy-deadline/types";
import { GuideError, fetchGuideToday, postGuide } from "./deadline-api";
import type { DeadlineNotice } from "./DeadlineBits";
import type { DeadlineEndpoints } from "./endpoints";
import { BOARD_COPY, ERROR_COPY } from "./guide-copy";
import { EMPTY_DRAFT, dayOffOf, draftStatus, nextLabel, nextOpenKey, saveInput, withFreshRow, withResult, type GuideDraft } from "./guide-view";

/** 저장은 됐지만 업무 현황에 넣지 못한 정책 — 화면에 계속 남긴다. */
export interface GuideProgressFail {
  customerKey: string;
  companyName: string;
  titles: string[];
}

/** 저장하지 못한 통화 결과 — 다른 고객사·탭으로 옮겨도 화면에 남긴다. */
export interface GuideSaveFail {
  companyName: string;
  text: string;
}

const TOAST_MS = 2600;
export const GUIDE_READ_FAILED = ERROR_COPY.read;

/** 서버가 보낸 문장만 그대로 보이고, 브라우저의 영어 오류는 쉬운 말로 바꾼다. */
export const guideErrorText = (cause: unknown, fallback: string): string => (cause instanceof GuideError && cause.message ? cause.message : fallback);

export const isNarrow = (): boolean => Boolean(window.matchMedia?.("(max-width: 860px)").matches);

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * 탭을 옮겨 작업판이 사라져도 남길 것 — 적던 통화 결과와 저장의 상태. 화면(PolicyCompaniesScreen)이 쥐고 작업판에 넘긴다.
 * 저장하는 사이 탭을 다녀와도 같은 고객사를 두 번 저장하지 않는다.
 */
export function useGuideKeep() {
  const [drafts, setDrafts] = useState<Record<string, GuideDraft>>({});
  // 전화를 못 받은 곳 가운데 고객 답을 다시 남기는 단추를 누른 업체.
  const [reopened, setReopened] = useState<string[]>([]);
  const [saving, setSaving] = useState<string[]>([]);
  const inflight = useRef(new Set<string>());
  // 통화 결과를 고르기 시작한 업체 — 서류를 다 모아도 줄을 새로 읽지 않는다(입력 칸이 사라진다).
  const started = useRef(new Set<string>());
  // 통화 결과는 저장됐는데 업무 현황에 못 넣은 업체.
  const [progressFails, setProgressFails] = useState<GuideProgressFail[]>([]);
  // 저장하지 못한 통화 결과 — 고객사마다 하나.
  const [saveFails, setSaveFails] = useState<Record<string, GuideSaveFail>>({});
  // 작업판이 사라진 뒤에 끝난 저장의 수 — 그 사이 새로 그린 작업판이 목록을 다시 읽는다.
  const [lateSaves, setLateSaves] = useState(0);
  return {
    drafts,
    setDrafts,
    reopened,
    setReopened,
    saving,
    setSaving,
    inflight,
    started,
    progressFails,
    setProgressFails,
    saveFails,
    failSave: (customerKey: string, fail: GuideSaveFail) => setSaveFails((current) => ({ ...current, [customerKey]: fail })),
    clearSaveFail: (customerKey: string) => setSaveFails((current) => without(current, customerKey)),
    lateSaves,
    setLateSaves,
  };
}
export type GuideKeep = ReturnType<typeof useGuideKeep>;

export function useGuideToday({
  endpoints,
  scope,
  owner,
  revision,
  active,
  keep,
  stamp,
}: {
  endpoints: DeadlineEndpoints;
  scope?: ScopeFilter;
  owner: string;
  revision: number;
  /** 「오늘 할 곳」을 보고 있을 때만 읽는다. */
  active: boolean;
  keep: GuideKeep;
  /** 읽기를 시작한 때 — 그 뒤에 저장한 서류 표시가 이긴다. */
  stamp: () => number;
}) {
  const { drafts, setDrafts, reopened, setReopened, saving, setSaving, inflight, started, saveFails, failSave, clearSaveFail } = keep;
  const key = JSON.stringify([scope ?? "", owner]);
  const [data, setData] = useState<{ key: string; view: GuideTodayView; since: number } | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const loaded = useRef("");
  const want = JSON.stringify([key, revision, tick, keep.lateSaves]);
  // `open` = 담당이 업체를 눌러 연 상태(좁은 화면의 상세), `top` = 올릴 때마다 맨 위로.
  const [pick, setPick] = useState({ key: "", open: false, top: 0 });
  const [notice, setNotice] = useState<DeadlineNotice | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    if (loaded.current === want) {
      // 이미 읽어 둔 목록으로 되돌아왔다 — 다른 범위의 읽기 실패를 남기지 않는다.
      setError("");
      return;
    }
    const controller = new AbortController();
    setError("");
    const since = stamp();
    fetchGuideToday(endpoints, { scope, owner }, controller.signal).then(
      (view) => {
        if (controller.signal.aborted) return;
        loaded.current = want;
        setData({ key, view, since });
      },
      (cause) => {
        if (!controller.signal.aborted) setError(guideErrorText(cause, GUIDE_READ_FAILED));
      },
    );
    return () => controller.abort();
  }, [active, want]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const view = data && data.key === key ? data.view : null;
  const rows = view?.rows ?? [];
  const row = rows.find((r) => r.customerKey === pick.key) ?? rows.find((r) => r.customerKey === nextOpenKey(rows, "")) ?? rows[0] ?? null;
  const draft = (row && drafts[row.customerKey]) || EMPTY_DRAFT;
  const status = row && view ? draftStatus(row, draft, view.dateKey, dayOffOf(view.offDays)) : null;

  /**
   * 통화 결과를 고치면 그 업체를 붙들고, 직접 고른 날짜는 버린다(결과에 맞춰 다시 계산한다).
   * 저장하는 사이에는 고치지 못한다 — 보낸 뒤에 고친 값은 저장되지 않는다.
   */
  const edit = (change: (current: GuideDraft) => GuideDraft) => {
    if (!row || inflight.current.has(row.customerKey)) return;
    const id = row.customerKey;
    started.current.add(id);
    setPick((current) => ({ ...current, key: id }));
    setDrafts((current) => ({ ...current, [id]: change(current[id] ?? EMPTY_DRAFT) }));
  };

  const save = async () => {
    if (!row || !view || !status?.canSave) return;
    const id = row.customerKey;
    if (inflight.current.has(id)) return;
    inflight.current.add(id);
    setSaving([...inflight.current]);
    setPick((current) => ({ ...current, key: id }));
    clearSaveFail(id);
    const body = saveInput(row, draft, view.dateKey, dayOffOf(view.offDays));
    const after = view.rows;
    try {
      const result = await postGuide(endpoints, body);
      setData((current) => current && { ...current, view: withResult(current.view, result, body.reached) });
      setDrafts((current) => without(current, id));
      started.current.delete(id);
      setReopened((current) => current.filter((key) => key !== id));
      setNotice({ tone: "success", text: BOARD_COPY.saved(row.companyName, nextLabel(result.state.nextContact)) });
      if (result.progressFailed.length > 0) {
        const titles = result.progressFailed.map((bucketKey) => row.policies.find((p) => p.bucketKey === bucketKey)?.title ?? bucketKey);
        keep.setProgressFails((list) => [...list.filter((item) => item.customerKey !== id), { customerKey: id, companyName: row.companyName, titles }]);
      }
      // 그 사이 다른 업체로 옮겼으면 그대로 둔다.
      setPick((current) => (current.key === id ? { key: nextOpenKey(after, id) || id, open: false, top: current.top + 1 } : current));
    } catch (cause) {
      const conflict = cause instanceof GuideError && cause.status === 409;
      failSave(id, { companyName: row.companyName, text: guideErrorText(cause, conflict ? ERROR_COPY.conflict : ERROR_COPY.saveOffline) });
      if (conflict) {
        // 새로 읽기에 실패해도 위 안내와 입력은 남는다 — 다시 저장하면 또 알린다.
        const fresh = await fetchGuideToday(endpoints, { scope, owner }).catch(() => null);
        if (fresh) setData((current) => (current && current.key === key ? { ...current, view: withFreshRow(current.view, fresh, id) } : current));
      }
    } finally {
      inflight.current.delete(id);
      setSaving([...inflight.current]);
      if (!alive.current) keep.setLateSaves((count) => count + 1);
    }
  };

  /** 서류를 다 모은 업체의 줄만 새로 읽는다 — 읽기에 실패하면 다음 읽기 때 바뀐다. */
  const refreshRow = async (customerKey: string) => {
    if (started.current.has(customerKey)) return;
    const fresh = await fetchGuideToday(endpoints, { scope, owner }).catch(() => null);
    if (fresh) setData((current) => (current && current.key === key ? { ...current, view: withFreshRow(current.view, fresh, customerKey) } : current));
  };

  /** 보고 있던 고객사의 저장 실패는 이미 봤으니 다른 곳을 열 때 지운다. */
  const open = (customerKey: string) => {
    if (active && row && row.customerKey !== customerKey && (pick.open || !isNarrow())) clearSaveFail(row.customerKey);
    setPick((current) => ({ key: customerKey, open: true, top: current.top + (isNarrow() ? 1 : 0) }));
  };

  return {
    view,
    since: data?.since ?? 0,
    refreshRow,
    /** 서류 표시를 누른 업체를 붙든다 — 줄이 끝나도 다른 업체로 넘어가지 않는다. */
    hold: () => row && setPick((current) => ({ ...current, key: row.customerKey, open: true })),
    reopened: !!row && reopened.includes(row.customerKey),
    reopen: (customerKey: string) => {
      setReopened((current) => [...current.filter((key) => key !== customerKey), customerKey]);
      setPick((current) => ({ key: customerKey, open: true, top: current.top + (isNarrow() ? 1 : 0) }));
    },
    error,
    retry: () => setTick((n) => n + 1),
    row,
    opened: pick.open,
    top: pick.top,
    open,
    back: () => setPick((current) => ({ ...current, open: false, top: current.top + (isNarrow() ? 1 : 0) })),
    draft,
    status,
    answer: (bucketKey: string, answer: GuideAnswer) =>
      edit((current) => ({
        missed: false,
        picked: null,
        answers: { ...current.answers, [bucketKey]: { answer, reason: answer === "no" ? (current.answers[bucketKey]?.reason ?? null) : null } },
      })),
    reason: (bucketKey: string, reason: DismissReason) =>
      edit((current) => ({ ...current, picked: null, answers: { ...current.answers, [bucketKey]: { answer: "no", reason } } })),
    toggleMissed: () => edit((current) => ({ missed: !current.missed, answers: {}, picked: null })),
    pickDate: (date: string) => edit((current) => ({ ...current, picked: date })),
    save: () => void save(),
    saving: !!row && saving.includes(row.customerKey),
    saveError: (row && saveFails[row.customerKey]?.text) || "",
    closeSaveError: () => row && clearSaveFail(row.customerKey),
    notice,
    say: (text: string) => setNotice({ tone: "success", text }),
  };
}
