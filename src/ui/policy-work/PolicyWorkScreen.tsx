"use client";

// 「컨설팅 진행 관리」 화면의 틀 — 주소 ↔ 화면 상태, 자료 한 번 읽기, 탭 전환, 읽기 실패 · 권한 없음, 알림 한 자리.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RiErrorWarningLine, RiLockLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { cx } from "@wedly/ui-shared/design/cx";
import { toast } from "@wedly/ui-shared/design/toast";
import { kstDateKey } from "../../serve/policy-deadline/kst";
import { inSide, sideOf, type WorkSide } from "../../serve/policy-work/side";
import type { WorkData } from "../../serve/policy-work/types";
import { policyLines } from "./guide/from-work";
import { GuideTab } from "./guide/GuideTab";
import { Waiting } from "./guide/Split";
import { Empty, Panel } from "./kit";
import { LibraryDrawer } from "./LibraryDrawer";
import { mergeWork, partialKeys } from "./merge-work";
import { OwnerTab } from "./OwnerTab";
import { QuestionDrawer, useQuestionInbox } from "./QuestionDrawer";
import type { PolicyWorkScreenProps, WorkHeadProps, WorkSlots, WorkToast, WorkView } from "./screen-types";
import { seoulTime } from "./today/today-plan";
import { clockText } from "./today/today-text";
import { TodayScreen } from "./today/TodayScreen";
import { downloadWorkSheet, ownerOptions, WorkHead } from "./WorkHead";
import { readLastWork, readPolicyLibrary, readWork, WorkRequestError } from "./work-api";
import { createDrafts } from "./work-drafts";
import { companyFacts, companyKeyOf, ownsCompany, sideIndex, workIndex } from "./work-rows";
import { fillSignals, workSignals } from "./work-signals";
import { defaultWorkSide, defaultWorkTab, parseWorkSearch, type WorkState, type WorkTab, workSearch } from "./work-state";

export { downloadWorkSheet, ownerOptions, WORK_TAB_META, workSheet } from "./WorkHead";
export type { WorkHeadProps, WorkHeadTabMeta, WorkOwnerOption } from "./screen-types";

const NO_SLOTS: WorkSlots = {};
const DENIED = {
  title: "이 화면을 볼 권한이 없습니다",
  menu: "관리자에게 「컨설팅 진행 관리」 메뉴를 열어 달라고 말씀해 주세요. 그동안 지금의 고객사 목록은 볼 수 있습니다.",
  company: "담당하는 고객사만 볼 수 있습니다.",
};

/** 고객 몇 곳만 다시 읽은 답. */
interface Part {
  seq: number;
  data: WorkData;
  keys: string[];
}

/** 부분 답을 시작한 차례대로 얹는다. 하나라도 얹을 수 없으면 null. */
const layered = (base: WorkData, parts: readonly Part[]): WorkData | null =>
  parts.reduce<WorkData | null>((data, part) => data && mergeWork(data, part.data, part.keys), base);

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
    renderHead,
  } = props;

  // 앱이 배열을 그때그때 새로 만들어 넘겨도 주소를 다시 읽지 않게 글자로 묶는다.
  const tabKey = props.tabs.join(",");
  const hasRooms = !!rooms;
  const hasKpi = !!endpoints.kpi || !!endpoints.guide?.score;
  const tabs = useMemo(
    () => (tabKey.split(",") as WorkTab[]).filter((tab) => !(tab === "rooms" && !hasRooms) && !(tab === "owner" && !hasKpi)),
    [tabKey, hasRooms, hasKpi],
  );
  const defaultTab = defaultWorkTab(tabs);
  const sides = props.sides === true && viewer.manager;
  const defaultSide = defaultWorkSide(sides);

  const [address, setState] = useState<WorkState>(() => parseWorkSearch(new URLSearchParams(), { tabs, defaultTab, defaultSide }));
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
    apply(parseWorkSearch(new URLSearchParams(window.location.search), { tabs, defaultTab, defaultSide }));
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
      // 기본이 「전체」인 사람(소속을 고를 수 없음)은 어느 길로 들어와도 좁히지 않는다.
      const next: WorkState = { ...from, openCases: false, ...patch, ...(defaultSide === "all" && { side: defaultSide }) };
      apply(next);
      const { pathname, search, hash } = window.location;
      const url = `${pathname}${workSearch(next, new URLSearchParams(search), defaultTab, defaultSide)}${hash}`;
      if (how === "push") window.history.pushState(window.history.state, "", url);
      else if (url !== `${pathname}${search}${hash}`) window.history.replaceState(window.history.state, "", url);
    },
    [apply, defaultTab, defaultSide],
  );

  const pickTab = useCallback(
    (tab: WorkTab) => {
      const kept = keptRef.current;
      const current = indexRef.current;
      const company = tab === "company" && kept.company && current && ownsCompany(current, stateRef.current, kept.company) ? kept.company : null;
      const bucket = tab === "policy" && kept.bucket && (!current || current.policies.has(kept.bucket)) ? kept.bucket : null;
      if (tab === "company" && !company) kept.company = null;
      if (tab === "policy" && !bucket) kept.bucket = null;
      go({ tab, dutyId: null, company, bucket, day: null, when: null, noReview: false });
    },
    [go],
  );

  useEffect(() => {
    const onPop = () => {
      const { tab, when, company, bucket, noReview, openCases, calendarKind, day, side } = parseWorkSearch(new URLSearchParams(window.location.search), {
        tabs,
        defaultTab,
        defaultSide,
      });
      apply({ ...stateRef.current, tab, when, company, bucket, noReview, openCases, calendarKind, day, side, dutyId: null });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [apply, tabs, defaultTab, defaultSide]);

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
  /** 서버가 쥐고 있던 답을 그려 두고 새로 읽는 동안, 그 답을 읽은 시각. */
  const [keptAt, setKeptAt] = useState<string | null>(null);
  /**
   * 쥐고 있던 답 뒤에 바뀐 고객을 아직 끼우지 못한 동안은 보기만 한다 —
   * 저장 전 상태 위에서 다시 저장하거나 다음 일을 고르지 않게.
   */
  const [viewOnly, setViewOnly] = useState(false);
  const viewOnlyRef = useRef(false);
  const lock = useCallback((on: boolean) => {
    viewOnlyRef.current = on;
    setViewOnly(on);
  }, []);
  const waiters = useRef<(() => void)[]>([]);
  const pendingCommit = useRef<(() => void)[]>([]);
  /** 마지막 전체 답과 그 위에 얹은 부분 답. `seq` 는 읽기를 시작한 차례다. */
  const held = useRef<{ base: WorkData; seq: number; parts: Part[] } | null>(null);
  const counter = useRef(0);
  const partials = useRef(new Set<AbortController>());

  /** 지금까지 바꾼 상태가 화면에 그려진 뒤에 풀린다. */
  const drawn = useCallback(() => {
    setCommitTick((count) => count + 1);
    return new Promise<void>((resolve) => pendingCommit.current.push(resolve));
  }, []);

  const readAll = useCallback(() => {
    setStale(false);
    setTick((count) => count + 1);
    return new Promise<void>((resolve) => waiters.current.push(resolve));
  }, []);

  /** 고객 몇 곳만 읽어 끼운다. `behindOnly` 는 뒤처진 고객 읽기 — 새 전체 답이 이미 오는 중이라 실패해도 또 부르지 않는다. */
  const readSome = useCallback(
    async (keys: string[], behindOnly: boolean): Promise<void> => {
      const abort = new AbortController();
      partials.current.add(abort);
      const seq = ++counter.current;
      const giveUp = () => (behindOnly ? undefined : readAll());
      let data: WorkData;
      try {
        data = await readWork(endpoints.work, scope, abort.signal, keys);
      } catch {
        return abort.signal.aborted ? undefined : giveUp();
      } finally {
        partials.current.delete(abort);
      }
      const base = held.current;
      if (abort.signal.aborted || !base) return;
      // 이 읽기보다 나중에 시작한 전체 답이 이미 왔으면 버리고, 그 답이 그려지기를 기다린다.
      if (seq < base.seq) return drawn();
      const parts = [...base.parts, { seq, data, keys }].sort((a, b) => a.seq - b.seq);
      const next = layered(base.base, parts);
      if (!next) return giveUp();
      held.current = { ...base, parts };
      // 먼저 시작한 것이 늦게 와도 `readAt` 이 바뀌어야, 그 고객의 딸린 자료를 화면이 다시 읽는다.
      setData({ ...next, readAt: data.readAt });
      if (behindOnly) lock(false);
      return drawn();
    },
    [endpoints.work, scope, readAll, drawn, lock],
  );

  // 담당 범위가 바뀌거나 화면을 떠나면, 얹어 둔 것과 도는 중인 부분 읽기를 버린다. 전체를 다시 읽는 것만으로는 버리지 않는다.
  useEffect(() => {
    const live = partials.current;
    return () => {
      live.forEach((abort) => abort.abort());
      live.clear();
      held.current = null;
    };
  }, [endpoints.work, scope]);

  /** 저장한 고객의 열쇠를 주면 그 고객만 읽는다. 없거나 아직 자료가 없으면 전체를 읽는다. */
  const reload = useCallback(
    (customerKeys?: string | readonly string[]) => {
      const keys = partialKeys(customerKeys);
      return keys && held.current?.base.duties ? readSome(keys, false) : readAll();
    },
    [readSome, readAll],
  );
  /** 답을 한 번이라도 보였는지. */
  const shown = useRef(false);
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
      shown.current = true;
      serverDay.current = next.today;
      setData(next);
      setKeptAt(readAt);
      setStale(false);
      setProblem(null);
    };
    const arrive = (answer: WorkData, seq: number) => {
      if (abort.signal.aborted) return;
      // 이 읽기가 시작된 뒤에 저장한 고객은 다시 얹는다 — 늦게 온 답이 저장 전으로 되돌리지 않게.
      const parts = held.current?.parts.filter((part) => part.seq >= seq) ?? [];
      const next = layered(answer, parts);
      // 얹을 수 없으면(날이 바뀜 등) 이 답을 보이지 않고 다시 읽는다. 기다리던 쪽은 그대로 기다린다.
      if (!next) return setTick((count) => count + 1);
      held.current = { base: answer, seq, parts };
      const batch = waiters.current.splice(0);
      if (batch.length > 0) pendingCommit.current.push(...batch);
      lock(false);
      // 얹은 것의 때가 아니라 이 답의 때로 둔다 — 딸린 자료를 다시 읽는 열쇠다.
      show({ ...next, readAt: answer.readAt }, null);
      setCommitTick((count) => count + 1);
      if (retried.current) notify({ text: "다시 불러왔습니다." });
      retried.current = false;
    };
    const fail = (error: unknown) => {
      if (abort.signal.aborted) return;
      const status = error instanceof WorkRequestError ? error.status : 0;
      const denied = status === 401 || status === 403;
      if (shown.current && !denied && !viewOnlyRef.current) {
        // 사람이 그 답 위에서 일하는 중일 수 있어 지우지 않는다.
        setStale(true);
        notify({ text: (error as Error).message, tone: "error" });
      } else {
        // 보기만 하던 답도 지운다 — 남겨 두면 누를 수 없는 채로 멈춘다.
        shown.current = false;
        held.current = null;
        partials.current.forEach((part) => part.abort());
        setData(null);
        setKeptAt(null);
        lock(false);
        setDocBucket(null);
        setProblem(denied ? "denied" : "failed");
      }
      settle();
    };
    const readFresh = () => {
      const seq = ++counter.current;
      return readWork(endpoints.work, scope, abort.signal).then((answer) => arrive(answer, seq), fail);
    };
    if (shown.current) void readFresh();
    else {
      const seq = ++counter.current;
      readLastWork(endpoints.work, scope, abort.signal).then(({ data: last, kept, behind }) => {
        if (!kept) return arrive(last, seq);
        if (abort.signal.aborted) return;
        // reload() 를 기다리는 쪽은 풀지 않는다 — 새로 읽은 답을 기다리고 있다.
        held.current = { base: last, seq: 0, parts: [] };
        lock(behind !== null);
        show(last, last.readAt);
        // 바뀐 고객을 먼저 부른다 — 전체보다 빨리 와서 바로 누를 수 있게 된다.
        if (behind && behind !== "many") void readSome(behind, true);
        void readFresh();
      }, fail);
    }
    return () => abort.abort();
  }, [urlApplied, endpoints.work, scope, tick, revision, notify, readSome, lock]);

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
  const state = useMemo(() => {
    // 보던 중에 관리자가 아니게 돼도 남은 소속으로 좁히지 않는다.
    const shown: WorkState = defaultSide === "all" && address.side !== "all" ? { ...address, side: defaultSide } : address;
    return index && shown.company ? { ...shown, company: companyKeyOf(index, shown.company) } : shown;
  }, [index, address, defaultSide]);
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

  // 다른 소속의 고객이나 할 일로 들어왔으면(다른 화면의 링크) 그 소속으로 옮긴다 — 빈 목록이나 다른 고객을 보이지 않는다.
  useEffect(() => {
    if (!index || state.owner || state.side === "all") return;
    const company = state.company ? index.companies.get(state.company) : undefined;
    const duty = state.dutyId ? index.data.duties?.duties.find(({ id }) => id === state.dutyId) : undefined;
    const found = company ? { name: company.owner } : duty ? { name: duty.ownerName } : null;
    if (found && !inSide(state.side, found.name)) go({ side: sideOf(found.name), openCases: stateRef.current.openCases });
  }, [index, state.owner, state.side, state.company, state.dutyId, go]);

  // 주소로 처음 들어온 정책에 맞는 고객이 다른 소속에만 있으면 그 소속으로 연다 — 말없이 다른 정책을 보이지 않는다.
  // 처음 한 번만 한다. 보던 중에 소속을 손으로 바꾸면 고른 대로 둔다.
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || !index?.data.duties?.steps) return;
    landed.current = true;
    if (state.tab !== "policy" || !state.bucket || state.owner || state.side === "all") return;
    const shows = (one: WorkSide) => policyLines(sideIndex(index, one), { ...state, side: one }, index.data.today).some(({ bucketKey }) => bucketKey === state.bucket);
    const other = state.side === "wedly" ? "external" : "wedly";
    if (!shows(state.side) && shows(other)) go({ side: other, openCases: stateRef.current.openCases });
  }, [index, state, go]);

  const signals = useMemo(() => (index && given ? (given.quickOnly ? workSignals : fillSignals)(index.data, given) : given), [index, given]);
  // 담당을 고른 동안은 전체를 주고 담당으로 거른다 — 다른 소속의 담당을 골라도 그 사람의 일이 나와야 한다.
  const side = state.owner ? "all" : state.side;
  const shownIndex = useMemo(() => (index ? sideIndex(index, side) : null), [index, side]);
  const view = useMemo<WorkView | null>(
    () =>
      data && index && shownIndex
        ? {
            endpoints,
            data: shownIndex.data,
            index: shownIndex,
            state,
            today: data.today,
            viewer,
            sides,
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
    [endpoints, data, index, shownIndex, state, viewer, sides, tabs, signals, rooms, slots, drafts, wide, go, reload, onRetry, stale, notify, onOpenCompany, fullLog, onOpenList, noAssign, policyDocHref],
  );

  // 보기만 하는 동안에는 본문 밖에 열리는 서랍도 함께 막는다.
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
      const unfiltered = parseWorkSearch(new URLSearchParams(), { tabs, defaultTab, defaultSide });
      const closed = signals?.byCustomer[key]?.done ?? false;
      // 보던 소속에 있는 고객이면 그대로 두고, 아니면 그 고객의 소속으로.
      const from = stateRef.current.side;
      const owner = index?.companies.get(key)?.owner;
      const side = owner === undefined || inSide(from, owner) ? from : sideOf(owner);
      go({ ...unfiltered, side, period: stateRef.current.period, tab: "company", company: key, bucket: bucketKey, closed }, "push");
    },
    [index, signals, tabs, defaultTab, defaultSide, go],
  );

  const denied = problem === "denied";
  const notMine = !!view && !!state.company && !view.index.companies.has(state.company);
  useEffect(() => {
    if (data) setDocBucket((open) => (!notMine && data.policies.some((policy) => policy.bucketKey === open) ? open : null));
  }, [data, notMine]);
  const unread = view ? [...view.data.failed, ...(view.data.duties?.failed ?? [])] : [];
  const names = [...new Set(unread.map((failure) => failure.companyName).filter(Boolean))];

  const tabBody = (current: WorkView) => {
    if (state.tab === "today") return <TodayScreen view={current} />;
    if (state.tab === "rooms") return rooms ? <rooms.Panel view={current} /> : null;
    if (state.tab === "owner" && !endpoints.guide?.score && endpoints.kpi) {
      // 이 표는 소속과 상관없이 모든 담당을 세운다. 거른 자료를 주면 다른 소속 담당의 일이 0건으로 보인다.
      return <OwnerTab view={index ? { ...current, index, data: index.data } : current} board={ownerBoard} />;
    }
    return <GuideTab view={current} saveList={saveList} />;
  };

  const exportingRef = useRef(false);
  const [exporting, setExporting] = useState(false);
  const saveSheet = viewOnly ? undefined : features?.saveSheet;
  const listTab = state.tab === "company" || state.tab === "policy";
  const headOwners = useMemo(() => ownerOptions(view, viewer, state.owner), [view, viewer, state.owner]);
  // 탭마다 있다 없다 하는 단추를 머리에 두면 탭 줄이 밀린다. 그 목록의 머리에 둔다.
  const saveList = useMemo(() => {
    if (!saveSheet || !wide || !view || !listTab) return undefined;
    const run = async () => {
      if (exportingRef.current) return;
      exportingRef.current = true;
      setExporting(true);
      try {
        await downloadWorkSheet(view, saveSheet, notify);
      } finally {
        exportingRef.current = false;
        setExporting(false);
      }
    };
    return { run, busy: exporting };
  }, [saveSheet, wide, view, listTab, notify, exporting]);

  const headProps: WorkHeadProps = {
    tabs,
    state,
    viewer,
    sides,
    wide,
    go,
    onPickTab: pickTab,
    view,
    denied,
    questions: viewOnly ? undefined : (questions ?? inbox.button),
    onOpenSettings,
    noTitle,
    ownerOptions: headOwners,
  };

  // 팀채팅방은 대화를 읽고 쓰는 자리라, 넓은 화면에서 양옆을 비우지 않는다.
  const pageWidth = state.tab === "rooms" ? "max-w-[1680px]" : "max-w-[1288px]";

  let body;
  if (denied) {
    body = <StateCard denied title={DENIED.title} note={DENIED.menu} action={onOpenList && { label: "내 고객사 목록 보기", run: onOpenList }} />;
  } else if (!view || (notMine && keptAt !== null)) {
    // 쥐고 있던 답에 없는 고객은 새로 받은 고객일 수 있어, 새 답이 오기 전에는 권한이 없다고 하지 않는다.
    body =
      problem === "failed" || stale ? (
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
      {renderHead ? renderHead(headProps) : <WorkHead {...headProps} />}
      {/* 높이가 없는 칸에 얹어, 새 내용으로 바뀔 때 본문이 위아래로 움직이지 않게 한다. */}
      <div className={cx("relative mx-auto h-0 w-full", pageWidth)}>
        <p role="status" className="absolute inset-x-4 top-0 truncate text-right text-caption-1-medium text-text-secondary sm:inset-x-6 sm:top-1">
          {keptAt !== null &&
            `${clockText(seoulTime(new Date(keptAt)))}에 읽은 내용입니다.${viewOnly ? " 새로 읽은 뒤 누를 수 있습니다." : stale ? "" : " 새 내용을 읽고 있습니다."}`}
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
