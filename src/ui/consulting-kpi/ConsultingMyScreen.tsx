"use client";

// 「내 컨설팅 성과」 화면 — 머리(이름·기준 시각), 기간·범위 알약, 지표 카드 여섯, 「내가 할 일」·「동료 지표 비교」.
// 누가 보는지는 서버가 정한다. 화면은 받은 응답을 그릴 뿐이고, 앱마다 다른 것은 받는 값(endpoints·canSetNames·onOpenCompany)으로만 푼다.
import { useEffect, useState, type ReactNode } from "react";
import { Skeleton, StatusBox, Toast } from "@wedly/ui-shared/ui";
import { KPI_DEFS } from "../../serve/consulting-kpi/defs";
import type {
  KpiGroup,
  KpiPeerNames,
  KpiPeriod,
  KpiResponse,
  KpiTodoResponse,
} from "../../serve/consulting-kpi/types";
import { keepNumbers } from "../keep-numbers";
import type { KpiEndpoints } from "./endpoints";
import KpiCard, { type KpiCardValue } from "./KpiCard";
import KpiPills from "./KpiPills";
import { failureOf, requestKpi, type KpiFailure } from "./kpi-api";
import { KPI_CARDS, asOfText, cardDescription, type KpiCardKey } from "./kpi-view";
import PeerBars from "./PeerBars";
import TodoList, { type TodoState } from "./TodoList";

export interface ConsultingMyScreenProps {
  endpoints: KpiEndpoints;
  /** 할 일 줄을 눌렀을 때 고객 상세를 연다. 없으면 줄은 눌리지 않는다. */
  onOpenCompany?: (customerKey: string) => void;
  /** 「다른 사람 이름」 실명·별칭을 바꿀 수 있는 사람인지. */
  canSetNames: boolean;
}

type Tab = "mine" | "cmp";

const PERIOD_OPTIONS: ReadonlyArray<{ value: KpiPeriod; label: string }> = [
  { value: "30d", label: "30일" },
  { value: "90d", label: "90일" },
  { value: "quarter", label: "이번 분기" },
  { value: "all", label: "누적" },
];
const GROUP_OPTIONS: ReadonlyArray<{ value: KpiGroup; label: string }> = [
  { value: "all", label: "전체와 비교" },
  { value: "in", label: "내부만" },
  { value: "ex", label: "외부만" },
];
const TAB_OPTIONS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "mine", label: "내가 할 일" },
  { value: "cmp", label: "동료 지표 비교" },
];
const NAME_OPTIONS: ReadonlyArray<{ value: KpiPeerNames; label: string }> = [
  { value: "real", label: "실명" },
  { value: "alias", label: "별칭" },
];
const METRIC_OPTIONS: ReadonlyArray<{ value: KpiCardKey; label: string }> = KPI_CARDS.map(({ key }) => ({
  value: key,
  label: KPI_DEFS[key].label,
}));

const PRIMARY_BUTTON =
  "min-h-9 rounded-wedly-btn bg-wedly-accent px-4 text-wedly-sub font-semibold text-white max-[820px]:min-h-10";
const PLAIN_BUTTON =
  "min-h-9 rounded-wedly-btn border border-wedly-bd bg-white px-4 text-wedly-sub font-semibold text-wedly-t1 max-[820px]:min-h-10";
const CENTERED = "flex-col items-center py-8 text-center";

interface Loaded {
  query: string;
  data: KpiResponse | null;
  error: KpiFailure | null;
}
const NOTHING: Loaded = { query: "", data: null, error: null };

function cardValue(data: KpiResponse, key: KpiCardKey): KpiCardValue | null {
  const mine = data.me?.metrics[key];
  // 본인 통화를 모으지 않거나, 고른 범위에 비교할 값이 하나도 없으면(「외부만」의 연락·약속) 눌리지 않는 안내 카드다.
  const noneToCompare = data.peers.length > 0 && data.peers.every((peer) => peer.metrics[key]?.uncollected);
  if (mine?.uncollected || noneToCompare) return null;
  const company = data.company[key];
  const standing = data.standing?.[key];
  const average = company?.rate ?? null;
  return {
    value: mine ? mine.rate : average,
    average,
    best: data.best[key]?.rate ?? null,
    // 외부 담당은 통화 기록이 없어 「외부만」의 등수는 참고로만 본다.
    chip: !mine ? null : data.group !== "ex" && standing?.rank ? `${standing.of}명 중 ${standing.rank}위` : "참고",
    companyOnly: !mine,
    description: cardDescription(key, data.me && mine ? data.me.metrics : data.company),
  };
}

export default function ConsultingMyScreen({ endpoints, onOpenCompany, canSetNames }: ConsultingMyScreenProps) {
  const [period, setPeriod] = useState<KpiPeriod>("30d");
  const [group, setGroup] = useState<KpiGroup>("all");
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [selected, setSelected] = useState<KpiCardKey>("fee60");
  const [picked, setPicked] = useState<Tab | null>(null);
  const [todo, setTodo] = useState<{ key: string; state: TodoState }>({ key: "", state: { status: "loading" } });
  const [todoRevision, setTodoRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const query = `period=${period}&group=${group}`;
  useEffect(() => {
    const controller = new AbortController();
    requestKpi<KpiResponse>(`${endpoints.read}?${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => {
        if (!controller.signal.aborted) setLoaded({ query, data, error: null });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ query, data: null, error: failureOf(error) });
      });
    // 거르기를 빨리 바꾸면 앞 요청을 끊는다 — 늦게 온 옛 응답이 새 화면을 덮지 않는다.
    return () => controller.abort();
  }, [endpoints.read, query, revision]);

  const current = loaded.query === query ? loaded : null;
  const data = current?.data ?? null;
  const card = KPI_CARDS.find((item) => item.key === selected) ?? KPI_CARDS[0];
  // 본인 줄이 없는 관리자는 「동료 지표 비교」부터 연다.
  const tab: Tab = picked ?? (data?.me ? "mine" : "cmp");

  const todoKey = `${card.todoMetric}|${todoRevision}`;
  const wantsTodo = tab === "mine" && Boolean(data?.me);
  useEffect(() => {
    if (!wantsTodo) return;
    const controller = new AbortController();
    requestKpi<KpiTodoResponse>(`${endpoints.todo}?metric=${card.todoMetric}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(({ items }) => {
        if (!controller.signal.aborted) setTodo({ key: todoKey, state: { status: "ready", items } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setTodo({ key: todoKey, state: { status: "error", message: failureOf(error).message } });
        }
      });
    return () => controller.abort();
  }, [endpoints.todo, card.todoMetric, todoKey, wantsTodo]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const saveNames = async (next: KpiPeerNames) => {
    const url = endpoints.settings;
    if (!url || saving || next === data?.peerNames) return;
    setSaving(true);
    try {
      // 설정은 다른 값과 함께 저장되므로, 저장 직전에 다시 읽어 판 번호를 맞춘다.
      const stored = await requestKpi<{ names: string[]; version: string | number }>(url, { cache: "no-store" });
      await requestKpi<unknown>(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names: stored.names, baseVersion: stored.version, peerNames: next }),
      });
      setToast({ tone: "success", message: "이름 표시를 바꿨습니다" });
      setRevision((value) => value + 1);
    } catch (error) {
      setToast({
        tone: "error",
        message: failureOf(error).message || "이름 표시를 바꾸지 못했습니다. 잠시 뒤 다시 눌러 주세요.",
      });
    } finally {
      setSaving(false);
    }
  };

  const retry = () => {
    setLoaded(NOTHING);
    setRevision((value) => value + 1);
  };

  let body: ReactNode;
  if (!current) {
    body = (
      <div role="status" className="flex flex-col gap-2 rounded-wedly-card border border-wedly-bd bg-white p-4">
        {[0, 1, 2].map((line) => (
          <Skeleton key={line} variant="block" className="h-[52px] motion-reduce:animate-none" />
        ))}
        <p className="text-wedly-hint text-wedly-t2">성과를 불러오는 중입니다</p>
      </div>
    );
  } else if (current.error?.status === 403) {
    body = <StatusBox tone="warning" title={current.error.message || "이 화면을 볼 권한이 없습니다."} />;
  } else if (!data) {
    body = (
      <StatusBox
        tone="error"
        title="자료를 불러오지 못했습니다"
        className={CENTERED}
        actions={
          <div className="flex w-full justify-center">
            <button type="button" onClick={retry} className={PRIMARY_BUTTON}>
              다시 불러오기
            </button>
          </div>
        }
      >
        저장된 내용은 그대로 있습니다. 잠시 뒤 다시 눌러 주세요.
      </StatusBox>
    );
  } else if (data.asOf === null) {
    body = <StatusBox tone="info" title="아직 집계 전입니다" className={CENTERED} />;
  } else if (!data.me && data.peers.length === 0) {
    body = (
      <StatusBox
        tone="success"
        title="조건에 맞는 고객사가 없습니다"
        className={CENTERED}
        actions={
          <div className="flex w-full justify-center">
            <button
              type="button"
              onClick={() => {
                setPeriod("30d");
                setGroup("all");
              }}
              className={PLAIN_BUTTON}
            >
              필터 풀기
            </button>
          </div>
        }
      >
        필터를 풀면 전체 고객사가 보입니다.
      </StatusBox>
    );
  } else {
    const def = KPI_DEFS[card.key];
    body = (
      <>
        <div className="grid grid-cols-3 gap-4 max-[820px]:grid-cols-1 max-[820px]:gap-2.5">
          {KPI_CARDS.map(({ key }) => (
            <KpiCard
              key={key}
              metricKey={key}
              label={KPI_DEFS[key].label}
              better={KPI_DEFS[key].better}
              view={cardValue(data, key)}
              selected={key === card.key}
              onSelect={() => setSelected(key)}
            />
          ))}
        </div>
        <KpiPills label="보기" options={TAB_OPTIONS} value={tab} onChange={setPicked} />
        {tab === "mine" ? (
          <TodoList
            label={def.label}
            state={
              !data.me
                ? { status: "ready", items: [] }
                : todo.key === todoKey
                  ? todo.state
                  : { status: "loading" }
            }
            onOpenCompany={onOpenCompany}
            onRetry={() => setTodoRevision((value) => value + 1)}
          />
        ) : (
          <PeerBars
            metricKey={card.key}
            label={def.label}
            better={def.better}
            peers={data.peers}
            average={data.company[card.key]?.rate ?? null}
            useAlias={data.peerNames === "alias"}
            metricPills={
              <KpiPills label="지표" variant="sub" options={METRIC_OPTIONS} value={card.key} onChange={setSelected} />
            }
            nameControl={
              canSetNames && endpoints.settings && data.peerNames ? (
                <div className="flex items-center gap-2">
                  <span className="text-wedly-sub text-wedly-t2">다른 사람 이름</span>
                  <KpiPills
                    label="다른 사람 이름"
                    variant="seg"
                    options={NAME_OPTIONS}
                    value={data.peerNames}
                    onChange={(next) => void saveNames(next)}
                  />
                </div>
              ) : undefined
            }
          />
        )}
      </>
    );
  }

  // 다시 읽는 동안에도 머리는 남긴다 — 바로 앞에 읽은 이름·기준 시각을 보인다.
  const head = data ?? loaded.data;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-wedly-page font-semibold text-wedly-t1">내 컨설팅 성과</h1>
        {head?.asOf && (
          <p className="text-wedly-sub text-wedly-t2">
            {keepNumbers(`${head.me?.name ?? "관리자 전체 현황"} · ${asOfText(head.asOf)}`)}
          </p>
        )}
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <KpiPills label="기간" variant="sub" options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
        <KpiPills label="비교 범위" variant="sub" options={GROUP_OPTIONS} value={group} onChange={setGroup} />
      </div>
      {body}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <Toast variant="dark" tone={toast.tone}>
            {toast.message}
          </Toast>
        </div>
      )}
    </div>
  );
}
