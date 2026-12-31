"use client";

// PM19 판정 피드백(「이 판정이 맞나요?」) — 13-다 서버 통로(GET·POST·DELETE)에 연결한다.
// 저장된 피드백은 새로고침 뒤에도 남고, 되돌리기는 updatedAt 으로 버전 충돌을 확인한다.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PolicyMatchFeatures, PolicyMatchToast } from "./endpoints";
import {
  deleteVerdictFeedback,
  fetchMyVerdictFeedback,
  postVerdictFeedback,
  type VerdictFeedbackGrade,
  type VerdictFeedbackKind,
  type VerdictFeedbackMark,
  type VerdictFeedbackView,
} from "./erp-three-pane-logic";

const MAX_REASON = 1_000;
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent focus-visible:ring-offset-2";
const BTN =
  `inline-flex h-8 items-center justify-center rounded-[10px] border border-wedly-bd bg-white px-3 ` +
  `text-wedly-hint font-semibold text-wedly-t1 transition-colors hover:bg-wedly-bg-gray ` +
  `disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;
const BTN_ON =
  `inline-flex h-8 items-center justify-center rounded-[10px] border border-wedly-accent bg-wedly-bg-blue px-3 ` +
  `text-wedly-hint font-semibold text-wedly-accent-ink transition-colors ` +
  `disabled:pointer-events-none disabled:opacity-50 max-sm:min-h-10 ${FOCUS_RING}`;

export interface ErpVerdictFeedbackViewProps {
  hasCustomerKey: boolean;
  loading: boolean;
  loadError: string;
  busy: boolean;
  submitError: string;
  mark: VerdictFeedbackMark | null;
  reason: string;
  saved: VerdictFeedbackView | null;
  onPickRight: () => void;
  onPickWrong: () => void;
  onReasonChange: (v: string) => void;
  onSubmitWrong: () => void;
  onUndo: () => void;
  onRetryLoad?: () => void;
}

/** 그리기 전용 조각 — 시험에서 정적 렌더로 모든 상태(미제출·틀림 입력·저장됨·실패)를 잰다. */
export function ErpVerdictFeedbackView({
  hasCustomerKey,
  loading,
  loadError,
  busy,
  submitError,
  mark,
  reason,
  saved,
  onPickRight,
  onPickWrong,
  onReasonChange,
  onSubmitWrong,
  onUndo,
  onRetryLoad,
}: ErpVerdictFeedbackViewProps) {
  return (
    <section
      aria-label="판정 피드백"
      data-area="erp-verdict-feedback"
      className="rounded-2xl border border-wedly-bd bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-wedly-sub font-semibold text-wedly-t1">이 판정이 맞나요?</p>
        {!hasCustomerKey ? (
          <span className="text-wedly-hint text-wedly-t2">사업자번호 10자리가 있는 업체에서 보낼 수 있습니다</span>
        ) : loading ? (
          <span className="text-wedly-hint text-wedly-t2">불러오는 중…</span>
        ) : saved ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-wedly-hint font-semibold text-wedly-green-ink">알려 주셔서 고맙습니다</span>
            <button type="button" disabled={busy} onClick={onUndo} className={BTN}>
              {busy ? "되돌리는 중…" : "되돌리기"}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={busy} onClick={onPickRight} className={BTN}>
              맞음
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={mark === "wrong"}
              onClick={onPickWrong}
              className={mark === "wrong" ? BTN_ON : BTN}
            >
              틀림
            </button>
          </div>
        )}
      </div>

      {loadError && (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-3 py-2 text-wedly-hint text-wedly-red-ink">
          <span className="min-w-0 break-keep">{loadError}</span>
          {onRetryLoad && (
            <button type="button" onClick={onRetryLoad} className="underline">
              다시 시도
            </button>
          )}
        </div>
      )}

      {saved && saved.mark === "wrong" && saved.reason && (
        <p className="mt-2 break-keep rounded-xl bg-wedly-bg-gray px-3 py-2 text-wedly-hint text-wedly-t2">
          보낸 까닭: {saved.reason}
        </p>
      )}

      {hasCustomerKey && !loading && !saved && mark === "wrong" && (
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            aria-label="틀린 까닭"
            placeholder="어디가 틀렸는지 적어 주세요"
            rows={2}
            maxLength={MAX_REASON}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value.slice(0, MAX_REASON))}
            className="w-full rounded-xl border border-wedly-bd bg-white px-3 py-2 text-wedly-sub text-wedly-t1 placeholder:text-wedly-muted focus:border-wedly-accent focus:outline-none focus:ring-2 focus:ring-wedly-accent/40"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-wedly-hint tabular-nums text-wedly-t2">
              {reason.length}/{MAX_REASON}
            </span>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={onSubmitWrong}
              className={BTN}
            >
              {busy ? "보내는 중…" : "까닭 보내기"}
            </button>
          </div>
        </div>
      )}

      {submitError && (
        <p role="alert" className="mt-2 break-keep rounded-xl border border-wedly-bd-red bg-wedly-bg-red px-3 py-2 text-wedly-hint text-wedly-red-ink">
          {submitError}
        </p>
      )}
    </section>
  );
}

interface Props {
  endpoint: string;
  customerKey: string | null;
  announcementId: string;
  verdictKind: VerdictFeedbackKind;
  verdict: VerdictFeedbackGrade;
  parseError?: PolicyMatchFeatures["parseError"];
  notify?: (toast: PolicyMatchToast) => void;
}

export default function ErpVerdictFeedbackBox({
  endpoint,
  customerKey,
  announcementId,
  verdictKind,
  verdict,
  parseError,
  notify,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saved, setSaved] = useState<VerdictFeedbackView | null>(null);
  const [mark, setMark] = useState<VerdictFeedbackMark | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const seqRef = useRef(0);
  const inFlightRef = useRef(false);
  const latestRef = useRef({ parseError, notify, customerKey, announcementId, verdictKind, verdict });
  latestRef.current = { parseError, notify, customerKey, announcementId, verdictKind, verdict };

  useEffect(() => {
    const seq = ++seqRef.current;
    inFlightRef.current = false;
    setBusy(false);
    setSaved(null);
    setMark(null);
    setReason("");
    setSubmitError("");
    setLoadError("");
    if (!customerKey || !announcementId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void fetchMyVerdictFeedback(endpoint, customerKey, announcementId, latestRef.current.parseError).then((res) => {
      if (seq !== seqRef.current) return;
      setLoading(false);
      if (res.ok) {
        const hit = res.data.find((x) => x.verdictKind === verdictKind && x.verdict === verdict) ?? null;
        setSaved(hit);
      } else {
        setLoadError(res.message);
      }
    });
  }, [endpoint, customerKey, announcementId, verdictKind, verdict, reloadNonce]);

  const undoTarget = useCallback(
    async (target: VerdictFeedbackView) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      const seq = seqRef.current;
      setBusy(true);
      setSubmitError("");
      try {
        const res = await deleteVerdictFeedback(
          endpoint,
          {
            customerKey: target.customerKey,
            announcementId: target.announcementId,
            verdictKind: target.verdictKind,
            verdict: target.verdict,
            updatedAt: target.updatedAt,
          },
          latestRef.current.parseError,
        );
        if (seq !== seqRef.current) return;
        const cur = latestRef.current;
        const sameTarget =
          cur.customerKey === target.customerKey &&
          cur.announcementId === target.announcementId &&
          cur.verdictKind === target.verdictKind &&
          cur.verdict === target.verdict;
        if (res.ok) {
          if (sameTarget) {
            setSaved(null);
            setMark(null);
            setReason("");
          }
          cur.notify?.({ tone: "info", message: "보낸 판정 피드백을 되돌렸습니다" });
        } else {
          if (sameTarget) setSubmitError(res.message);
          cur.notify?.({ tone: "error", message: res.message });
        }
      } finally {
        if (seq === seqRef.current) {
          inFlightRef.current = false;
          setBusy(false);
        }
      }
    },
    [endpoint],
  );

  const submit = useCallback(
    async (nextMark: VerdictFeedbackMark, nextReason: string) => {
      if (!customerKey || inFlightRef.current) return;
      inFlightRef.current = true;
      const seq = seqRef.current;
      setBusy(true);
      setSubmitError("");
      try {
        const res = await postVerdictFeedback(
          endpoint,
          {
            customerKey,
            announcementId,
            verdictKind,
            verdict,
            mark: nextMark,
            reason: nextMark === "wrong" ? nextReason.trim() : "",
          },
          latestRef.current.parseError,
        );
        if (seq !== seqRef.current) return;
        if (res.ok) {
          setLoadError("");
          setSaved(res.data);
          setMark(nextMark);
          latestRef.current.notify?.({
            tone: "success",
            message: nextMark === "right" ? "맞다고 알려 주셨습니다" : "틀린 까닭을 보냈습니다",
            undo: { label: "되돌리기", onClick: () => void undoTarget(res.data) },
          });
        } else {
          setSubmitError(res.message);
        }
      } finally {
        if (seq === seqRef.current) {
          inFlightRef.current = false;
          setBusy(false);
        }
      }
    },
    [endpoint, customerKey, announcementId, verdictKind, verdict, undoTarget],
  );

  return (
    <ErpVerdictFeedbackView
      hasCustomerKey={Boolean(customerKey)}
      loading={loading}
      loadError={loadError}
      busy={busy}
      submitError={submitError}
      mark={mark}
      reason={reason}
      saved={saved}
      onPickRight={() => void submit("right", "")}
      onPickWrong={() => {
        setMark("wrong");
        setSubmitError("");
      }}
      onReasonChange={setReason}
      onSubmitWrong={() => void submit("wrong", reason)}
      onUndo={() => {
        if (saved) void undoTarget(saved);
      }}
      onRetryLoad={() => setReloadNonce((n) => n + 1)}
    />
  );
}
