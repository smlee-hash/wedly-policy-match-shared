"use client";

// 「컨설팅 진행 관리」 화면의 틀 — 주소 ↔ 화면 상태, 자료 한 번 읽기, 탭, 읽기 실패 · 권한 없음, 알림 한 자리.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { Skeleton } from "@wedly/ui-shared/ui";
import { kstDateKey } from "../../serve/policy-deadline/kst";
import type { WorkData } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { CalendarTab } from "./CalendarTab";
import { CompanyTab } from "./CompanyTab";
import { OwnerTab } from "./OwnerTab";
import { ReadNotice } from "./PolicyPanel";
import { PolicyTab } from "./PolicyTab";
import { LibraryDrawer } from "./LibraryDrawer";
import { QuestionDrawer, useQuestionInbox } from "./QuestionDrawer";
import type { PickedCase, PolicyWorkScreenProps, WorkSlots, WorkToast, WorkView } from "./screen-types";
import { EmptyBox } from "./WorkBits";
import { TodayScreen } from "./today/TodayScreen";
import { TEXT_BUTTON } from "./today/TodayBits";
import { TodayIcon } from "./today/TodayIcon";
import { ProblemCard, TodaySkeleton } from "./today/TodayStates";
import { WorkHead } from "./WorkHead";
import { readPolicyLibrary, readWork, WorkRequestError } from "./work-api";
import { createDrafts } from "./work-drafts";
import { companyKeyOf, fitCount, workIndex } from "./work-rows";
import { fillSignals, workSignals } from "./work-signals";
import { defaultWorkTab, parseWorkSearch, type WorkState, type WorkTab, workSearch } from "./work-state";

const NO_SLOTS: WorkSlots = {};
/** 목록에서 한 건을 열어 둔 상태인가. 「오늘 할 일」은 목록과 카드가 한 화면이라 늘 닫힌 것으로 본다. */
const isOpen = (state: WorkState): boolean => state.tab !== "today" && !!(state.dutyId || state.company || state.bucket);
const DENIED = {
  title: "이 화면을 볼 권한이 없습니다",
  menu: "관리자에게 「컨설팅 진행 관리」 메뉴를 열어 달라고 말씀해 주세요. 그동안 지금의 고객사 목록은 볼 수 있습니다.",
  company: "담당하는 고객사만 볼 수 있습니다.",
};

/**
 * 좁은 화면의 본문은 14px/20px(소제목은 13px 그대로), 적거나 고르는 칸은 16px — 더 작으면 휴대폰이 칸을 누를 때 화면을 키운다.
 * 글자 크기 토큰은 두 앱에서 값으로 박혀 변수로 바꿀 수 없어 화면 뿌리에서 덮는다.
 */
const PHONE_BODY =
  "max-[861px]:[&_.text-wedly-sub:not(h3):not(h4)]:text-[14px] max-[861px]:[&_.text-wedly-sub:not(h3):not(h4)]:leading-[20px] max-[861px]:[&_:is(input,select,textarea,button[aria-haspopup=listbox]).text-wedly-sub:not(h3):not(h4)]:text-[16px] max-[861px]:[&_:is(input,select,textarea,button[aria-haspopup=listbox]).text-wedly-sub]:min-h-10";

/** 자료가 오기 전 — 묶음 이름을 먼저 보이고 값이 올 자리만 회색 막대로 비운다. */
function Loading({ groups, reload }: { groups: string[]; reload: () => void }) {
  return (
    <section aria-label="화면 상태" aria-busy="true" className={sectionCardClass("none")}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p role="status" className="text-wedly-sub text-wedly-t2">
          불러오는 중입니다.
        </p>
        <button type="button" onClick={reload} className={buttonClass("secondary", "sm", TOUCH)}>
          다시 불러오기
        </button>
      </div>
      {groups.map((name) => (
        <div key={name} className="grid gap-2 border-t border-wedly-bg-gray px-4 py-3">
          <h3 className="text-wedly-sub font-semibold text-wedly-t1">{name}</h3>
          <Skeleton />
          <Skeleton className="w-3/4" />
          <Skeleton className="w-1/2" />
        </div>
      ))}
    </section>
  );
}

function skeletonGroups(tab: WorkTab, today: string, board: boolean): string[] {
  if (tab === "company") return ["고객사"];
  if (tab === "policy") return ["7일 안에 마감", "나중에 마감"];
  if (tab === "calendar") return [`${today.slice(0, 4)}년 ${Number(today.slice(5, 7))}월`];
  if (tab === "rooms") return ["답 필요"];
  return [board ? "담당자별 성과" : "내 성과"];
}

export function PolicyWorkScreen(props: PolicyWorkScreenProps) {
  const { endpoints, viewer, signals: given, rooms, onRetry, slots = NO_SLOTS, features, ownerBoard, onOpenCompany, fullLog, onOpenList, noAssign = false, policyDocHref, questions, questionAnswer, onOpenSettings, revision } = props;

  // 앱이 배열을 그때그때 새로 만들어 넘겨도 주소를 다시 읽지 않게 글자로 묶는다.
  const tabKey = props.tabs.join(",");
  const hasRooms = !!rooms;
  const hasKpi = !!endpoints.kpi;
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

  useEffect(() => {
    apply(parseWorkSearch(new URLSearchParams(window.location.search), { tabs, defaultTab }));
    setUrlApplied(true);
    // 처음 한 번만 — 그 뒤의 주소는 `go` 와 뒤로 가기가 맞춘다.
  }, []);

  const [wide, setWide] = useState(true);
  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 861px)");
    if (!media) return;
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  /** 좁은 화면에서 한 건을 열기 전에 목록에서 보던 자리. */
  const listAt = useRef<number | null>(null);

  const go = useCallback<WorkView["go"]>(
    (patch, how = "replace") => {
      const from = stateRef.current;
      // `openCases` 는 그 길로 들어올 때 한 번의 뜻이라, 다음 움직임에는 남기지 않는다.
      const next = { ...from, openCases: false, ...patch };
      // 좁은 화면은 한 화면씩이라, 다른 건을 열면 맨 위부터 보인다.
      if (!wide) {
        const moved = next.dutyId !== from.dutyId || next.company !== from.company || next.bucket !== from.bucket;
        if (next.tab !== from.tab) listAt.current = null;
        else if (moved && !isOpen(from)) listAt.current = window.scrollY;
        if (moved && isOpen(next)) window.scrollTo?.(0, 0);
      }
      apply(next);
      const { pathname, search, hash } = window.location;
      const url = `${pathname}${workSearch(next, new URLSearchParams(search), defaultTab)}${hash}`;
      if (how === "push") window.history.pushState(window.history.state, "", url);
      // 찾는 말을 칠 때마다 같은 주소를 다시 쓰지 않는다(브라우저가 잦은 주소 갱신을 막는다).
      else if (url !== `${pathname}${search}${hash}`) window.history.replaceState(window.history.state, "", url);
    },
    [apply, defaultTab, wide],
  );

  const opened = isOpen(address);
  useEffect(() => {
    if (wide || opened || listAt.current === null) return;
    window.scrollTo?.(0, listAt.current);
    listAt.current = null;
  }, [wide, opened]);

  useEffect(() => {
    const onPop = () => {
      const { tab, when, company, bucket, noReview, openCases, calendarKind, day } = parseWorkSearch(new URLSearchParams(window.location.search), {
        tabs,
        defaultTab,
      });
      // 담당 · 찾는 말처럼 주소에 없는 값은 그대로 둔다.
      apply({ ...stateRef.current, tab, when, company, bucket, noReview, openCases, calendarKind, day, dutyId: null });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [apply, tabs, defaultTab]);

  const [toast, setToast] = useState<WorkToast | null>(null);
  const notify = useCallback((next: WorkToast) => setToast({ ...next }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? 10_000 : toast.note ? 6000 : 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const scope = viewer.manager ? "all" : "mine";
  const [data, setData] = useState<WorkData | null>(null);
  const [drafts] = useState(createDrafts);
  const [problem, setProblem] = useState<"denied" | "failed" | null>(null);
  /** 「이 정책 자료 열기」로 서랍에 연 정책. */
  const [docBucket, setDocBucket] = useState<string | null>(null);
  // 뒤로 가기나 화면 안 이동으로 보던 자리가 달라지면, 앞에서 연 정책의 서랍을 남겨 두지 않는다.
  useEffect(() => setDocBucket(null), [address.tab, address.company, address.bucket, address.dutyId]);
  const [tick, setTick] = useState(0);
  const [stale, setStale] = useState(false);
  /** 다시 읽기를 기다리는 곳. 끊긴 읽기는 풀지 않고 뒤이은 읽기가 함께 푼다. */
  const waiters = useRef<(() => void)[]>([]);
  const reload = useCallback(() => {
    setStale(false);
    setTick((count) => count + 1);
    return new Promise<void>((resolve) => waiters.current.push(resolve));
  }, []);
  const hasData = useRef(false);
  const retried = useRef(false);
  const serverDay = useRef<string | null>(null);

  useEffect(() => {
    if (!urlApplied) return;
    // 앞 요청을 끊어 늦게 온 답이 새 자료를 덮지 않게 한다.
    const abort = new AbortController();
    const settle = () => waiters.current.splice(0).forEach((resolve) => resolve());
    readWork(endpoints.work, scope, abort.signal).then(
      (next) => {
        if (abort.signal.aborted) return;
        hasData.current = true;
        serverDay.current = next.today;
        setData(next);
        setStale(false);
        setProblem(null);
        if (retried.current) notify({ text: "다시 불러왔습니다." });
        retried.current = false;
        settle();
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        const status = error instanceof WorkRequestError ? error.status : 0;
        if (status === 401 || status === 403) {
          hasData.current = false;
          setData(null);
          setDocBucket(null);
          setProblem("denied");
        } else if (hasData.current) {
          setStale(true);
          notify({ text: (error as Error).message, tone: "error" });
        } else {
          setProblem("failed");
        }
        settle();
      },
    );
    return () => abort.abort();
  }, [urlApplied, endpoints.work, scope, tick, revision, notify]);

  // 밤새 켜 둔 화면에 어제의 「오늘 할 일」이 남지 않게 한다. PC 시계가 틀려 계속 다르면 5분에 한 번만 다시 읽는다.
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
  /** 옛 링크에는 고객의 다른 열쇠가 적혀 있을 수 있다. 화면은 늘 지금 열쇠로 본다. */
  const state = useMemo(
    () => (index && address.company ? { ...address, company: companyKeyOf(index, address.company) } : address),
    [index, address],
  );
  const signals = useMemo(() => (index && given ? (given.quickOnly ? workSignals : fillSignals)(index.data, given) : given), [index, given]);
  const [picked, setPicked] = useState<PickedCase | null>(null);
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
            // 저장하면 화면 부품이 다시 읽기를 부른다. 좁은 화면은 그때 맨 위로 올린다(「오늘 할 일」은 스스로 다음 카드를 보인다).
            reload: () => {
              if (!wide && state.tab !== "today") window.scrollTo?.(0, 0);
              return reload();
            },
            retry: onRetry ?? reload,
            stale,
            notify,
            openCompany: onOpenCompany && ((company, place) => onOpenCompany(company, place, { fits: fitCount(index, company.customerKey) })),
            openLog: fullLog && onOpenCompany ? (company) => onOpenCompany(company, "log", { fits: fitCount(index, company.customerKey) }) : undefined,
            openList: onOpenList,
            noAssign,
            policyDocHref,
            openPolicyDoc: endpoints.library ? setDocBucket : undefined,
            picked,
          }
        : null,
    [endpoints, data, index, state, viewer, tabs, signals, rooms, slots, drafts, wide, go, reload, onRetry, stale, notify, onOpenCompany, fullLog, onOpenList, noAssign, policyDocHref, picked],
  );

  const inbox = useQuestionInbox({
    url: questions ? undefined : endpoints.questions,
    scope,
    settled: data !== null || problem === "failed",
    denied: problem === "denied",
    tick,
    revision,
  });
  /** 「건 열기」. 캘린더 탭은 그대로 두고 서랍을 바꾸고, 그 밖에서는 「고객사」 탭에서 연다. */
  const openCase = useCallback(
    (customerKey: string, bucketKey: string | null) => {
      const key = index ? companyKeyOf(index, customerKey) : customerKey;
      const { tab, company } = stateRef.current;
      // 주소의 고객사를 볼 수 없으면 달력 대신 「권한 없음」 카드가 떠 있어 서랍을 바꿀 수 없다.
      if (tab === "calendar" && index?.companies.has(key) && (!company || index.companies.has(company))) {
        setPicked({ customerKey: key, bucketKey, took: () => setPicked(null) });
        return;
      }
      // 걸어 둔 조건은 처음 들어왔을 때의 값으로 돌린다. 끝난 고객은 「끝난 고객」 쪽을 켜야 목록에 보인다.
      const unfiltered = parseWorkSearch(new URLSearchParams(), { tabs, defaultTab });
      const closed = signals?.byCustomer[key]?.done ?? false;
      go({ ...unfiltered, period: stateRef.current.period, tab: "company", company: key, bucket: bucketKey, closed }, "push");
    },
    [index, signals, tabs, defaultTab, go],
  );

  const today = data?.today ?? kstDateKey(new Date());
  const denied = problem === "denied";
  const compact =
    !wide && ((state.tab === "company" && !!state.company) || (state.tab === "policy" && !!state.bucket));
  const notMine = !!view && !!state.company && !view.index.companies.has(state.company);
  // 다시 읽는 사이 보던 고객사나 정책이 내 담당에서 빠지면 열어 둔 자료도 닫는다.
  useEffect(() => {
    if (data) setDocBucket((open) => (!notMine && data.policies.some((policy) => policy.bucketKey === open) ? open : null));
  }, [data, notMine]);
  const unread = data ? [...data.failed, ...(data.duties?.failed ?? [])] : [];
  const names = [...new Set(unread.map((failure) => failure.companyName).filter(Boolean))];

  const stateCard = (title: string, note: string, action?: { label: string; run: () => void }) => (
    <section aria-label="화면 상태" className={sectionCardClass("none")}>
      <EmptyBox title={title} note={note} action={action} />
    </section>
  );

  const tabBody = (current: WorkView) => {
    switch (state.tab) {
      case "today":
        return <TodayScreen view={current} />;
      case "company":
        return <CompanyTab view={current} />;
      case "policy":
        return <PolicyTab view={current} />;
      case "calendar":
        return <CalendarTab view={current} />;
      case "rooms":
        return rooms ? <rooms.Panel view={current} /> : null;
      case "owner":
        return <OwnerTab view={current} board={ownerBoard} />;
    }
  };

  let body;
  if (denied) body = stateCard(DENIED.title, DENIED.menu, onOpenList && { label: "내 고객사 목록 보기", run: onOpenList });
  else if (!view) {
    body =
      problem === "failed" && state.tab === "today" ? (
        <ProblemCard retry={retry} />
      ) : problem === "failed" ? (
        stateCard("불러오지 못했습니다", "인터넷 연결을 확인한 뒤 다시 불러와 주세요. 저장해 둔 기록은 그대로 있습니다.", {
          label: "다시 불러오기",
          run: retry,
        })
      ) : state.tab === "today" ? (
        <TodaySkeleton retry={() => void reload()} />
      ) : (
        <Loading groups={skeletonGroups(state.tab, today, !!ownerBoard && viewer.manager)} reload={reload} />
      );
  } else if (notMine) body = stateCard(DENIED.title, DENIED.company);
  else {
    body = (
      <>
        {unread.length > 0 && (
          <div className="overflow-hidden rounded-wedly-card border border-wedly-bd">
            <ReadNotice
              text={
                names.length > 0
                  ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` 외 ${names.length - 3}곳` : ""}의 자료를 일부 읽지 못했습니다`
                  : "일부 자료를 읽지 못했습니다"
              }
              reload={reload}
            />
          </div>
        )}
        {tabBody(view)}
      </>
    );
  }

  return (
    // `relative` — 숨은 글(`sr-only`)의 자리 기준. 없으면 본문만 스크롤하는 앱에서 문서가 길어져 아래에 빈 공간이 생긴다.
    // 휴대폰의 아래 여백 — 저장 알림(「되돌리기」)이 화면 바닥에 떠도 마지막 줄까지 올려 볼 수 있다.
    <div className={cn("relative flex min-w-0 flex-col gap-4", PHONE_BODY, (state.tab === "today" || state.tab === "owner") && "max-[861px]:pb-18")}>
      <WorkHead
        tabs={tabs}
        state={state}
        viewer={viewer}
        today={today}
        wide={wide}
        go={go}
        notify={notify}
        view={view}
        denied={denied}
        compact={compact}
        questions={questions ?? inbox.button}
        onOpenSettings={onOpenSettings}
        saveSheet={features?.saveSheet}
      />
      {body}
      {inbox.shown && (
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
      {/* 고객사 서랍 안에서도 열리므로 본문보다 뒤에 둔다 — 뒤에 있는 서랍이 위에 놓인다. */}
      {docBucket !== null && endpoints.library && (
        <LibraryDrawer
          key={docBucket}
          read={(signal) => readPolicyLibrary(endpoints.library!, docBucket, signal)}
          onClose={() => setDocBucket(null)}
        />
      )}
      {toast && (
        // 한 건 화면의 바닥 단추 줄(좁은 화면에서는 두세 줄)을 덮지 않는 높이다.
        <div className={cn("fixed inset-x-0 z-50 flex px-4", toast.note ? "pointer-events-none bottom-6 justify-start px-6 max-[861px]:bottom-4 max-[861px]:px-4" : "bottom-22 justify-center max-[861px]:bottom-48")}>
          <div
            role={toast.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex max-w-full items-center gap-3 py-3 text-wedly-sub max-[861px]:w-full",
              toast.note
                ? "max-w-[620px] rounded-wedly-card shadow-wedly-overlay ease-out starting:translate-y-3 starting:opacity-0 motion-safe:transition motion-safe:duration-[250ms]"
                : "rounded-wedly-btn shadow-wedly-resting max-[861px]:justify-between",
              toast.tone === "error" ? "bg-wedly-red-ink px-5 text-white" : toast.note ? "border border-wedly-bd bg-white pl-4 pr-3 text-wedly-t2" : "bg-wedly-navy px-5 text-white",
            )}
          >
            {toast.note && toast.tone !== "error" && (
              <span className="text-wedly-t1">
                <TodayIcon name="ok" size={20} />
              </span>
            )}
            <span className="min-w-0 flex-1 break-keep">
              {toast.note ? <b className={cn("block text-wedly-section font-bold", toast.tone !== "error" && "text-wedly-t1")}>{toast.text}</b> : toast.text}
              {toast.note && <span className="block">{toast.note}</span>}
            </span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  setToast(null);
                  toast.undo!();
                }}
                className={cn(
                  "min-h-10 shrink-0",
                  toast.note && toast.tone !== "error"
                    ? cn(TEXT_BUTTON, "px-3")
                    : "rounded-xl border border-wedly-bd-blue px-3.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                )}
              >
                되돌리기
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
