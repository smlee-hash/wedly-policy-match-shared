"use client";

// 「컨설팅 진행 관리」 화면의 틀 — 주소 ↔ 화면 상태, 자료 한 번 읽기, 탭 전환, 읽기 실패 · 권한 없음, 알림 한 자리.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RiErrorWarningLine, RiLockLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { toast } from "@wedly/ui-shared/design/toast";
import { kstDateKey } from "../../serve/policy-deadline/kst";
import type { WorkData } from "../../serve/policy-work/types";
import { GuideTab } from "./guide/GuideTab";
import { Waiting } from "./guide/Split";
import { Empty, Panel } from "./kit";
import { LibraryDrawer } from "./LibraryDrawer";
import { OwnerTab } from "./OwnerTab";
import { QuestionDrawer, useQuestionInbox } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkSlots, WorkToast, WorkView } from "./screen-types";
import { seoulTime } from "./today/today-plan";
import { clockText } from "./today/today-text";
import { TodayScreen } from "./today/TodayScreen";
import { WorkHead } from "./WorkHead";
import { readLastWork, readPolicyLibrary, readWork, WorkRequestError } from "./work-api";
import { createDrafts } from "./work-drafts";
import { companyFacts, companyKeyOf, workIndex } from "./work-rows";
import { fillSignals, workSignals } from "./work-signals";
import { defaultWorkTab, parseWorkSearch, type WorkState, type WorkTab, workSearch } from "./work-state";

const NO_SLOTS: WorkSlots = {};
const DENIED = {
  title: "이 화면을 볼 권한이 없습니다",
  menu: "관리자에게 「컨설팅 진행 관리」 메뉴를 열어 달라고 말씀해 주세요. 그동안 지금의 고객사 목록은 볼 수 있습니다.",
  company: "담당하는 고객사만 볼 수 있습니다.",
};

/** 일부 고객의 자료를 읽지 못했을 때 본문 위에 알리는 띠. */
function UnreadNotice({ text, reload }: { text: string; reload: () => void }) {
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2lg border border-border-card bg-background-inner-default px-4 py-3">
      <p className="min-w-0 flex-1 break-keep text-body-regular text-text-primary">{text}</p>
      <Button size="small" variant="secondary" onClick={reload} className="max-sm:h-10">
        다시 불러오기
      </Button>
    </div>
  );
}

function StateCard({ denied, title, note, action }: { denied?: boolean; title: string; note: string; action?: { label: string; run: () => void } }) {
  return (
    <Panel label="화면 상태">
      <Empty icon={denied ? RiLockLine : RiErrorWarningLine} title={title} text={note}>
        {action && (
          <Button size="small" variant="secondary" onClick={action.run} className="mt-3 max-sm:h-10">
            {action.label}
          </Button>
        )}
      </Empty>
    </Panel>
  );
}

export function PolicyWorkScreen(props: PolicyWorkScreenProps) {
  const {
    endpoints,
    viewer,
    signals: given,
    rooms,
    onRetry,
    slots = NO_SLOTS,
    features,
    ownerBoard,
    onOpenCompany,
    fullLog,
    onOpenList,
    noAssign = false,
    noTitle,
    policyDocHref,
    questions,
    questionAnswer,
    onOpenSettings,
    revision,
  } = props;

  // 앱이 배열을 그때그때 새로 만들어 넘겨도 주소를 다시 읽지 않게 글자로 묶는다.
  const tabKey = props.tabs.join(",");
  const hasRooms = !!rooms;
  const hasKpi = !!endpoints.kpi || !!endpoints.guide?.score;
  const tabs = useMemo(
    () => (tabKey.split(",") as WorkTab[]).filter((tab) => !(tab === "rooms" && !hasRooms) && !(tab === "owner" && !hasKpi)),
    [tabKey, hasRooms, hasKpi],
  );
  const defaultTab = defaultWorkTab(tabs, viewer.manager);

  const [address, setState] = useState<WorkState>(() => parseWorkSearch(new URLSearchParams(), { tabs, defaultTab }));
  const stateRef = useRef(address);
  const [urlApplied, setUrlApplied] = useState(false);
  const apply = useCallback((next: WorkState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  // 고객사 · 정책 탭에서 고른 대상을 탭을 오가도 유지한다(볼 수 있는 고객 · 정책만 기억한다).
  const keptRef = useRef<{ company: string | null; bucket: string | null }>({ company: null, bucket: null });
  const indexRef = useRef<ReturnType<typeof workIndex> | null>(null);

  useEffect(() => {
    apply(parseWorkSearch(new URLSearchParams(window.location.search), { tabs, defaultTab }));
    setUrlApplied(true);
    // 처음 한 번만 — 그 뒤의 주소는 `go` 와 뒤로 가기가 맞춘다.
  }, []);

  const [wide, setWide] = useState(true);
  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 1024px)");
    if (!media) return;
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const go = useCallback<WorkView["go"]>(
    (patch, how = "replace") => {
      const from = stateRef.current;
      const next = { ...from, openCases: false, ...patch };
      apply(next);
      const { pathname, search, hash } = window.location;
      const url = `${pathname}${workSearch(next, new URLSearchParams(search), defaultTab)}${hash}`;
      if (how === "push") window.history.pushState(window.history.state, "", url);
      else if (url !== `${pathname}${search}${hash}`) window.history.replaceState(window.history.state, "", url);
    },
    [apply, defaultTab],
  );

  const pickTab = useCallback(
    (tab: WorkTab) => {
      const kept = keptRef.current;
      const current = indexRef.current;
      const company = tab === "company" && kept.company && current?.companies.has(kept.company) ? kept.company : null;
      const bucket = tab === "policy" && kept.bucket && (!current || current.policies.has(kept.bucket)) ? kept.bucket : null;
      if (tab === "company" && !company) kept.company = null;
      if (tab === "policy" && !bucket) kept.bucket = null;
      go({ tab, dutyId: null, company, bucket, day: null, when: null, noReview: false });
    },
    [go],
  );

  useEffect(() => {
    const onPop = () => {
      const { tab, when, company, bucket, noReview, openCases, calendarKind, day } = parseWorkSearch(new URLSearchParams(window.location.search), {
        tabs,
        defaultTab,
      });
      apply({ ...stateRef.current, tab, when, company, bucket, noReview, openCases, calendarKind, day, dutyId: null });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [apply, tabs, defaultTab]);

  const notify = useCallback((next: WorkToast) => {
    const options = {
      description: next.note,
      duration: next.undo ? 10_000 : next.note ? 6000 : 3000,
      actions: next.undo ? [{ label: "되돌리기", onClick: next.undo }] : undefined,
    };
    if (next.tone === "error") toast.error(next.text, options);
    else toast.success(next.text, options);
  }, []);

  const scope = viewer.manager ? "all" : "mine";
  const [data, setData] = useState<WorkData | null>(null);
  const [drafts] = useState(createDrafts);
  const [problem, setProblem] = useState<"denied" | "failed" | null>(null);
  const [docBucket, setDocBucket] = useState<string | null>(null);
  useEffect(() => setDocBucket(null), [address.tab, address.company, address.bucket, address.dutyId]);
  const [tick, setTick] = useState(0);
  const [commitTick, setCommitTick] = useState(0);
  const [stale, setStale] = useState(false);
  /**
   * 서버가 쥐고 있던 답을 그려 두고 새로 읽는 동안, 그 답을 읽은 시각.
   * 그 답은 보기만 한다 — 그 위에서 적거나 저장하면, 새 답이 올 때 적던 것이 사라지거나 저장 전 답으로 다음 일을 고른다.
   */
  const [keptAt, setKeptAt] = useState<string | null>(null);
  const waiters = useRef<(() => void)[]>([]);
  const pendingCommit = useRef<(() => void)[]>([]);
  const reload = useCallback(() => {
    setStale(false);
    setTick((count) => count + 1);
    return new Promise<void>((resolve) => waiters.current.push(resolve));
  }, []);
  /** 새로 읽은 답을 한 번이라도 보였는지. 쥐고 있던 답은 치지 않는다. */
  const hasData = useRef(false);
  const retried = useRef(false);
  const serverDay = useRef<string | null>(null);

  // 새 자료가 자식 화면의 효과까지 커밋된 뒤에 reload() 약속을 푼다.
  useEffect(() => {
    if (pendingCommit.current.length === 0) return;
    const batch = pendingCommit.current.splice(0);
    void Promise.resolve().then(() => batch.forEach((resolve) => resolve()));
  }, [commitTick]);

  useEffect(() => {
    const waitersList = waiters.current;
    const commitList = pendingCommit.current;
    return () => {
      waitersList.splice(0).forEach((resolve) => resolve());
      commitList.splice(0).forEach((resolve) => resolve());
    };
  }, []);

  useEffect(() => {
    if (!urlApplied) return;
    const abort = new AbortController();
    const settle = () => waiters.current.splice(0).forEach((resolve) => resolve());
    const show = (next: WorkData, readAt: string | null) => {
      hasData.current = readAt === null;
      serverDay.current = next.today;
      setData(next);
      setKeptAt(readAt);
      setStale(false);
      setProblem(null);
    };
    const arrive = (next: WorkData) => {
      if (abort.signal.aborted) return;
      const batch = waiters.current.splice(0);
      if (batch.length > 0) pendingCommit.current.push(...batch);
      show(next, null);
      setCommitTick((count) => count + 1);
      if (retried.current) notify({ text: "다시 불러왔습니다." });
      retried.current = false;
    };
    const fail = (error: unknown) => {
      if (abort.signal.aborted) return;
      const status = error instanceof WorkRequestError ? error.status : 0;
      const denied = status === 401 || status === 403;
      if (hasData.current && !denied) {
        setStale(true);
        notify({ text: (error as Error).message, tone: "error" });
      } else {
        // 쥐고 있던 답도 지운다 — 남겨 두면 새로 읽은 것처럼 보인다.
        hasData.current = false;
        setData(null);
        setKeptAt(null);
        setDocBucket(null);
        setProblem(denied ? "denied" : "failed");
      }
      settle();
    };
    const readFresh = () => readWork(endpoints.work, scope, abort.signal).then(arrive, fail);
    if (hasData.current) void readFresh();
    else {
      readLastWork(endpoints.work, scope, abort.signal).then(({ data: last, kept }) => {
        if (!kept) return arrive(last);
        if (abort.signal.aborted) return;
        // reload() 를 기다리는 쪽은 풀지 않는다 — 새로 읽은 답을 기다리고 있다.
        show(last, last.readAt);
        void readFresh();
      }, fail);
    }
    return () => abort.abort();
  }, [urlApplied, endpoints.work, scope, tick, revision, notify]);

  // 밤새 켜 둔 화면에 어제의 「오늘 할 일」이 남지 않게 한다.
  useEffect(() => {
    let triedAt = 0;
    const timer = setInterval(() => {
      if (!serverDay.current || serverDay.current === kstDateKey(new Date()) || Date.now() - triedAt < 5 * 60_000) return;
      triedAt = Date.now();
      reload();
    }, 60_000);
    return () => clearInterval(timer);
  }, [reload]);

  const retry = () => {
    retried.current = true;
    setProblem(null);
    reload();
  };

  const index = useMemo(() => (data ? workIndex(data, viewer.manager, !noAssign) : null), [data, viewer.manager, noAssign]);
  const state = useMemo(
    () => (index && address.company ? { ...address, company: companyKeyOf(index, address.company) } : address),
    [index, address],
  );
  useEffect(() => {
    indexRef.current = index;
    if (index && keptRef.current.company && !index.companies.has(keptRef.current.company)) {
      keptRef.current.company = null;
    }
    if (index && keptRef.current.bucket && !index.policies.has(keptRef.current.bucket)) {
      keptRef.current.bucket = null;
    }
    if (state.tab === "company") {
      keptRef.current.company = state.company && index?.companies.has(state.company) ? state.company : null;
    }
    if (state.tab === "policy") {
      keptRef.current.bucket = state.bucket && (!index || index.policies.has(state.bucket)) ? state.bucket : null;
    }
  }, [index, state.tab, state.company, state.bucket]);

  const signals = useMemo(() => (index && given ? (given.quickOnly ? workSignals : fillSignals)(index.data, given) : given), [index, given]);
  const view = useMemo<WorkView | null>(
    () =>
      data && index
        ? {
            endpoints,
            data: index.data,
            index,
            state,
            today: data.today,
            viewer,
            tabs,
            signals,
            rooms,
            slots,
            drafts,
            wide,
            go,
            reload,
            retry: onRetry ?? reload,
            stale,
            notify,
            openCompany: onOpenCompany && ((company, place) => onOpenCompany(company, place, companyFacts(index, company))),
            openLog: fullLog && onOpenCompany ? (company) => onOpenCompany(company, "log", companyFacts(index, company)) : undefined,
            openList: onOpenList,
            noAssign,
            policyDocHref,
            openPolicyDoc: endpoints.library ? setDocBucket : undefined,
            picked: null,
          }
        : null,
    [endpoints, data, index, state, viewer, tabs, signals, rooms, slots, drafts, wide, go, reload, onRetry, stale, notify, onOpenCompany, fullLog, onOpenList, noAssign, policyDocHref],
  );

  // 서버가 쥐고 있던 답을 보여 주는 동안에는 보기만 한다. 본문 밖에 열리는 서랍도 함께 막는다.
  const viewOnly = keptAt !== null;
  const inbox = useQuestionInbox({
    url: questions ? undefined : endpoints.questions,
    scope,
    settled: (data !== null && !viewOnly) || problem === "failed",
    denied: problem === "denied",
    tick,
    revision,
  });

  const openCase = useCallback(
    (customerKey: string, bucketKey: string | null) => {
      const key = index ? companyKeyOf(index, customerKey) : customerKey;
      const unfiltered = parseWorkSearch(new URLSearchParams(), { tabs, defaultTab });
      const closed = signals?.byCustomer[key]?.done ?? false;
      go({ ...unfiltered, period: stateRef.current.period, tab: "company", company: key, bucket: bucketKey, closed }, "push");
    },
    [index, signals, tabs, defaultTab, go],
  );

  const denied = problem === "denied";
  const notMine = !!view && !!state.company && !view.index.companies.has(state.company);
  useEffect(() => {
    if (data) setDocBucket((open) => (!notMine && data.policies.some((policy) => policy.bucketKey === open) ? open : null));
  }, [data, notMine]);
  const unread = data ? [...data.failed, ...(data.duties?.failed ?? [])] : [];
  const names = [...new Set(unread.map((failure) => failure.companyName).filter(Boolean))];

  const tabBody = (current: WorkView) => {
    if (state.tab === "today") return <TodayScreen view={current} />;
    if (state.tab === "rooms") return rooms ? <rooms.Panel view={current} /> : null;
    if (state.tab === "owner" && !endpoints.guide?.score && endpoints.kpi) {
      return <OwnerTab view={current} board={ownerBoard} />;
    }
    return <GuideTab view={current} />;
  };

  // 팀채팅방은 대화를 읽고 쓰는 자리라, 넓은 화면에서 양옆을 비우지 않는다.
  const pageWidth = state.tab === "rooms" ? "max-w-[1680px]" : "max-w-[1288px]";

  let body;
  if (denied) {
    body = <StateCard denied title={DENIED.title} note={DENIED.menu} action={onOpenList && { label: "내 고객사 목록 보기", run: onOpenList }} />;
  } else if (!view || (notMine && viewOnly)) {
    body =
      problem === "failed" ? (
        <StateCard
          title="불러오지 못했습니다"
          note="인터넷 연결을 확인한 뒤 다시 불러와 주세요. 저장해 둔 기록은 그대로 있습니다."
          action={{ label: "다시 불러오기", run: retry }}
        />
      ) : (
        <Waiting text="불러오는 중입니다." retry={viewOnly ? undefined : () => void reload()} />
      );
  } else if (notMine) {
    body = <StateCard denied title={DENIED.title} note={DENIED.company} />;
  } else {
    body = (
      <>
        {unread.length > 0 && (
          <UnreadNotice
            text={
              names.length > 0
                ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` 외 ${names.length - 3}곳` : ""}의 자료를 일부 읽지 못했습니다`
                : "일부 자료를 읽지 못했습니다"
            }
            reload={() => void reload()}
          />
        )}
        {tabBody(view)}
      </>
    );
  }

  return (
    <div className="relative min-h-screen bg-background-primary-default text-text-primary">
      <WorkHead
        tabs={tabs}
        state={state}
        viewer={viewer}
        wide={wide}
        go={go}
        onPickTab={pickTab}
        notify={notify}
        view={view}
        denied={denied}
        questions={viewOnly ? undefined : (questions ?? inbox.button)}
        onOpenSettings={onOpenSettings}
        saveSheet={viewOnly ? undefined : features?.saveSheet}
        noTitle={noTitle}
      />
      {/* 높이가 없는 칸에 얹어, 새 내용으로 바뀔 때 본문이 위아래로 움직이지 않게 한다. */}
      <div className={cx("relative mx-auto h-0 w-full", pageWidth)}>
        <p role="status" className="absolute inset-x-4 top-0 truncate text-right text-caption-1-medium text-text-secondary sm:inset-x-6 sm:top-1">
          {keptAt !== null && `${clockText(seoulTime(new Date(keptAt)))}에 읽은 내용입니다. 새로 읽은 뒤 누를 수 있습니다.`}
        </p>
      </div>
      <main
        inert={viewOnly || undefined}
        className={cx("mx-auto w-full p-4 sm:p-6 [&_:is(a,button,input,select,textarea,[tabindex])]:scroll-mt-[120px]", pageWidth)}
      >
        {body}
      </main>
      {inbox.shown && !viewOnly && (
        <QuestionDrawer
          list={inbox.list}
          problem={inbox.problem}
          reload={inbox.reload}
          onClose={inbox.close}
          answer={questionAnswer}
          onOpen={(question) => {
            inbox.close();
            openCase(question.customerKey, question.bucketKey);
          }}
        />
      )}
      {docBucket !== null && endpoints.library && (
        <LibraryDrawer
          key={docBucket}
          read={(signal) => readPolicyLibrary(endpoints.library!, docBucket, signal)}
          onClose={() => setDocBucket(null)}
        />
      )}
    </div>
  );
}
