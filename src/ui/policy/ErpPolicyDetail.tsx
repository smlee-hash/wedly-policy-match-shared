"use client";

// ERP 3칸 상세의 상태 관리 — 공고 조회·폴링·AI 정밀 판정·돌파구·강사에게 물어보기·판정 피드백 연결.
// 공고/업체가 바뀌면 부모가 `key` 로 새로 만들어 탭·판정·돌파구·피드백이 깨끗이 새로 시작한다(PM24).
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BusinessProfile } from "../../engine/match-engine";
import type { FundingItem } from "../../funding/funding-map";
import type { VerdictResult } from "../../ai/verdict";
import { blockedConditionsOf, type BreakthroughItem } from "../../ai/breakthrough";
import FundingDrawer from "../FundingDrawer";
import { GroupMembers } from "../funding-group-members";
import { AskInstructorModal } from "./DetailPanel";
import { nextPollAction, serverKeepsStructurizing, type PollAction } from "./detail-poll";
import {
  SCREEN_PROFILE_SOURCE,
  type PolicyMatchEndpoints,
  type PolicyMatchFeatures,
  type PolicyMatchToast,
  type VerdictFeedbackContext,
} from "./endpoints";
import type { DiagnoseItem } from "./PolicyMatchScreen";
import {
  customerKeyOf,
  verdictGradeForFeedback,
  type ErpProfileFieldKey,
} from "./erp-three-pane-logic";
import ErpVerdictFeedbackBox from "./ErpVerdictFeedbackBox";
import { ErpPolicyDetailView, type ErpDetailData, type ErpDetailTab, type ErpFieldFillOutcome } from "./ErpPolicyDetailView";

export { ErpPolicyDetailView, type ErpDetailData, type ErpDetailTab, type ErpFieldFillOutcome };

const READING_STATUS = new Set(["pending", "working"]);
const READ_RETRY_GAP_MS = 5_000;
const READ_RETRY_MAX = 6;
const AI_FAIL_MESSAGE = "AI 확인 실패 — 기계 판정 결과를 참고하세요";
const NOOP = () => {};

interface Props {
  item: FundingItem;
  endpoints: PolicyMatchEndpoints;
  features?: PolicyMatchFeatures;
  verdictFeedbackSlot?: (ctx: VerdictFeedbackContext) => ReactNode;
  profile: BusinessProfile;
  profileNonce: number;
  diagnoseItem: DiagnoseItem | null;
  onFillField: (key: ErpProfileFieldKey, value: string | string[]) => ErpFieldFillOutcome | void;
  notify?: (toast: PolicyMatchToast) => void;
}

export default function ErpPolicyDetail({
  item,
  endpoints,
  features,
  verdictFeedbackSlot,
  profile,
  profileNonce,
  diagnoseItem,
  onFillField,
  notify,
}: Props) {
  const [detail, setDetail] = useState<ErpDetailData | null>(null);
  const [loading, setLoading] = useState(item.kind === "announcement");
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [readWaitedOut, setReadWaitedOut] = useState(false);
  const [tab, setTab] = useState<ErpDetailTab>("판정");
  const [verdict, setVerdict] = useState<VerdictResult | null>(null);
  const [verdictBusy, setVerdictBusy] = useState(false);
  const [verdictNote, setVerdictNote] = useState("");
  const [btItems, setBtItems] = useState<BreakthroughItem[] | null>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [btNote, setBtNote] = useState("");
  const [askTarget, setAskTarget] = useState<{ condition: string; tried?: string } | null>(null);

  const fetchSeq = useRef(0);
  const verdictSeq = useRef(0);
  const btSeq = useRef(0);
  const parseError = features?.parseError;
  const serverStructurizes = features?.serverStructurizes ?? true;

  // 최신 endpoints·parseError는 ref로 읽어 부모 리렌더만으로 공고 조회·폴링이 재실행되지 않게 차단한다.
  const latestRef = useRef({ endpoints, parseError });
  latestRef.current = { endpoints, parseError };

  // 같은 공고에서 조건만 다시 맞췄을 때 앞 회차의 AI 판정·돌파구 결과를 지운다(PM24).
  useEffect(() => {
    verdictSeq.current += 1;
    btSeq.current += 1;
    setVerdict(null);
    setVerdictNote("");
    setVerdictBusy(false);
    setBtItems(null);
    setBtNote("");
    setBtBusy(false);
  }, [profileNonce]);

  useEffect(() => {
    if (item.kind !== "announcement") return;
    let cancelled = false;
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
    const seq = ++fetchSeq.current;
    setLoading(true);
    setError("");
    setReadWaitedOut(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = READ_RETRY_MAX;
    let gotOnce = false;

    const apply = (action: PollAction, failMessage: string) => {
      if (cancelled || seq !== fetchSeq.current) return;
      if (action === "retry") {
        left -= 1;
        timer = setTimeout(() => {
          if (!cancelled && seq === fetchSeq.current) void load();
        }, READ_RETRY_GAP_MS);
      } else if (action === "waited-out") {
        setReadWaitedOut(true);
      } else if (action === "fail") {
        setDetail(null);
        setError(failMessage);
      }
    };

    const load = async () => {
      if (cancelled || seq !== fetchSeq.current) return;
      try {
        const res = await fetch(
          latestRef.current.endpoints.announcement(item.refId),
          ac ? { signal: ac.signal } : undefined,
        );
        const body = (await res.json().catch(() => null)) as { success?: boolean; data?: ErpDetailData; error?: { message?: string } } | null;
        if (cancelled || seq !== fetchSeq.current) return;
        const ok = body?.success === true && Boolean(body.data);
        if (ok && body?.data) {
          gotOnce = true;
          setDetail(body.data);
          setError("");
          const reading = serverKeepsStructurizing({ serverStructurizes }) && READING_STATUS.has(body.data.structureStatus);
          apply(nextPollAction({ ok: true, reading, gotOnce, retriesLeft: left }), "");
        } else {
          const pe = latestRef.current.parseError;
          apply(
            nextPollAction({ ok: false, reading: false, gotOnce, retriesLeft: left }),
            pe ? pe(res, body) : (body?.error?.message ?? "공고를 불러오지 못했습니다"),
          );
        }
      } catch {
        if (cancelled || seq !== fetchSeq.current) return;
        apply(nextPollAction({ ok: false, reading: false, gotOnce, retriesLeft: left }), "공고를 불러오지 못했습니다 — 잠시 뒤 다시 시도하세요");
      } finally {
        if (!cancelled && seq === fetchSeq.current) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      fetchSeq.current += 1;
      ac?.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [item.kind, item.refId, serverStructurizes, reloadNonce]);

  if (item.kind === "product") {
    return (
      <div className="rounded-2xl border border-wedly-bd bg-white p-4 shadow-sm">
        <FundingDrawer inline item={item} onClose={NOOP} aiVerdictAvailable={Boolean(endpoints.verdict)} showSources={features?.showSourceNames ?? false} />
      </div>
    );
  }

  if (loading && !detail) {
    return (
      <div className="rounded-2xl border border-wedly-bd bg-white p-6 text-center text-wedly-sub text-wedly-t2 shadow-sm">
        공고 상세를 불러오는 중입니다…
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div role="alert" className="rounded-2xl border border-wedly-bd-red bg-wedly-bg-red p-5 text-center text-wedly-sub text-wedly-red-ink">
        <p>{error || "공고를 찾을 수 없습니다"}</p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="mt-3 inline-flex h-9 items-center rounded-[10px] border border-wedly-bd bg-white px-3 text-wedly-hint font-semibold text-wedly-t1 hover:bg-wedly-bg-gray max-sm:min-h-10"
        >
          다시 시도
        </button>
      </div>
    );
  }

  const runVerdict = async () => {
    if (!endpoints.verdict) return;
    const seq = ++verdictSeq.current;
    // 새 판정을 시작하면 진행 중이던 이전 판정의 돌파구 응답을 즉시 무효화한다.
    btSeq.current += 1;
    setBtBusy(false);
    setBtItems(null);
    setBtNote("");
    setVerdictBusy(true);
    setVerdictNote("");
    try {
      const res = await fetch(endpoints.verdict, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ announcementId: detail.id, profile, profileSource: SCREEN_PROFILE_SOURCE }),
      });
      const body = (await res.json().catch(() => null)) as { success?: boolean; data?: VerdictResult; error?: { message?: string } } | null;
      if (seq !== verdictSeq.current) return;
      if (body?.success && body.data) {
        btSeq.current += 1;
        setVerdict(body.data);
        setBtItems(null);
        setBtNote("");
        setBtBusy(false);
      } else {
        setVerdictNote(parseError ? parseError(res, body) : (body?.error?.message || AI_FAIL_MESSAGE));
      }
    } catch {
      if (seq === verdictSeq.current) setVerdictNote(AI_FAIL_MESSAGE);
    } finally {
      if (seq === verdictSeq.current) setVerdictBusy(false);
    }
  };

  const runBreakthrough = async () => {
    if (!verdict || !endpoints.breakthrough) return;
    const blocked = blockedConditionsOf(verdict.checklist);
    if (!blocked.length) {
      setBtItems([]);
      return;
    }
    const seq = ++btSeq.current;
    setBtBusy(true);
    setBtNote("");
    try {
      const res = await fetch(endpoints.breakthrough, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          announcementId: detail.id,
          profile,
          profileSource: SCREEN_PROFILE_SOURCE,
          bizno: profile.bizno ?? "",
          conditions: blocked,
        }),
      });
      const body = (await res.json().catch(() => null)) as { success?: boolean; data?: { items?: BreakthroughItem[] }; error?: { message?: string } } | null;
      if (seq !== btSeq.current) return;
      if (body?.success) {
        setBtItems(body.data?.items ?? []);
      } else {
        setBtItems(null);
        setBtNote(parseError ? parseError(res, body) : (body?.error?.message ?? "돌파구를 찾지 못했습니다 — 다시 시도하세요"));
      }
    } catch {
      if (seq === btSeq.current) {
        setBtItems(null);
        setBtNote("돌파구를 찾지 못했습니다 — 다시 시도하세요");
      }
    } finally {
      if (seq === btSeq.current) setBtBusy(false);
    }
  };

  const showSources = features?.showSourceNames ?? false;
  const sourceGroup =
    showSources && (item.groupCount ?? 0) >= 2 && item.dedupKey ? (
      <GroupMembers dedupKey={item.dedupKey} count={item.groupCount ?? 0} repId={item.refId} repLabel="목록에 실린 줄" />
    ) : undefined;
  const { verdictKind, verdict: feedbackGrade } = verdictGradeForFeedback(item.fitVerdict, diagnoseItem?.grade, verdict);
  const feedbackNode = endpoints.verdictFeedback ? (
    <ErpVerdictFeedbackBox
      endpoint={endpoints.verdictFeedback}
      customerKey={customerKeyOf(profile)}
      announcementId={detail.id}
      verdictKind={verdictKind}
      verdict={feedbackGrade}
      parseError={parseError}
      notify={notify}
    />
  ) : verdictFeedbackSlot ? (
    verdictFeedbackSlot({
      announcementId: detail.id,
      title: detail.title,
      item: diagnoseItem,
      aiVerdict: verdict,
      profile,
      place: "detail",
    })
  ) : undefined;

  return (
    <div className="min-w-0 rounded-2xl border border-wedly-bd bg-white p-4 shadow-sm">
      <ErpPolicyDetailView
        detail={detail}
        tab={tab}
        onTabChange={setTab}
        profile={profile}
        fitVerdict={item.fitVerdict}
        diagnoseItem={diagnoseItem}
        endpoints={endpoints}
        serverStructurizes={serverStructurizes}
        readWaitedOut={readWaitedOut}
        showSources={showSources}
        sourceGroup={sourceGroup}
        verdict={verdict}
        verdictBusy={verdictBusy}
        verdictNote={verdictNote}
        onRunVerdict={() => void runVerdict()}
        btItems={btItems}
        btBusy={btBusy}
        btNote={btNote}
        onRunBreakthrough={() => void runBreakthrough()}
        onRetryBreakthrough={() => void runBreakthrough()}
        onAskInstructor={(condition, tried) => setAskTarget({ condition, tried })}
        onFillField={onFillField}
        feedbackNode={feedbackNode}
      />
      {askTarget && (
        <AskInstructorModal
          policyTitle={detail.title}
          category={detail.category}
          condition={askTarget.condition}
          tried={askTarget.tried}
          company={{ name: profile.companyName, industry: profile.industry, region: profile.region }}
          onClose={() => setAskTarget(null)}
          saveEndpoint={endpoints.askInstructor}
          parseError={parseError}
        />
      )}
    </div>
  );
}
