// 「성과」 탭의 글 · 순위 · 눈금 셈 — 순수 함수만 둔다.
import { KPI_DEFS, isRankable, perDay } from "../../../serve/consulting-kpi/defs";
import type { KpiPeerRow, KpiPeriod, KpiResponse } from "../../../serve/consulting-kpi/types";
import {
  KPI_CARDS,
  aliasAt,
  asOfText,
  cardDescription,
  diffText,
  orderPeers,
  toneOf,
  wholePercent,
  type CardMetrics,
  type KpiCardKey,
  type KpiTone,
} from "../../consulting-kpi/kpi-view";
import type { WorkView, WorkViewer } from "../screen-types";
import { longDay } from "../work-format";
import { companyRows, todayGroups } from "../work-rows";
import type { WorkState } from "../work-state";

/** 「내 성과」 카드 넷. 나머지 둘은 동료 표에만 나온다. */
export type OwnKey = Extract<KpiCardKey, "contact14" | "guide" | "followup" | "promise">;
export const OWN_KEYS: readonly OwnKey[] = ["contact14", "guide", "followup", "promise"];

/** 지표마다 챙길 고객사를 고르는 빠른 거르기 이름. 열쇠 값은 앱마다 정하므로 이름으로 찾는다. */
const CARE_LABEL: Readonly<Record<OwnKey, string>> = {
  contact14: "연락 끊김",
  guide: "정책 미안내",
  followup: "팔로업 지연",
  promise: "약속 미이행",
};

export const METRIC_NOTE: Readonly<Partial<Record<KpiCardKey, string>>> = {
  followup: "할 일을 제때 처리",
  promise: "고객과 한 약속을 지킴",
  risk: "낮을수록 좋음",
};

const PERIOD_LABEL: Readonly<Record<KpiPeriod, string>> = {
  "30d": "최근 30일",
  "90d": "최근 90일",
  quarter: "이번 분기",
  all: "누적",
};

/** 「12월 24일 14시 기준 · 최근 30일」. */
export function headText(asOf: string, period: KpiPeriod): string {
  const text = asOfText(asOf);
  return text ? `${longDay(text.slice(0, 10))} ${Number(text.slice(11, 13))}시 기준 · ${PERIOD_LABEL[period]}` : PERIOD_LABEL[period];
}

/** 고른 기간에 센 것이 하나도 없다. */
export const noRecord = (data: KpiResponse): boolean =>
  [data.me?.metrics ?? {}, ...data.peers.map((peer) => peer.metrics)].every((metrics) =>
    Object.values(metrics).every((cell) => !cell?.d),
  );

/** 순위를 매길 사람이 둘 이상이고 화면에 보이는 비율이 모두 같다 — 이때는 순위 대신 「모두 같음」. */
export function allSame(peers: readonly KpiPeerRow[], key: KpiCardKey): boolean {
  const rates = peers.flatMap((peer) => {
    const metric = peer.metrics[key];
    return metric && isRankable(metric) && metric.rate !== null ? [wholePercent(metric.rate)] : [];
  });
  return rates.length > 1 && rates.every((rate) => rate === rates[0]);
}

/** 연락은 여러 날의 「곳」 수를 더한 값이라 하루 평균으로 적는다. 0%가 아닌데 「0곳」으로 적지 않는다. */
function contactText(metric: CardMetrics["contact14"]): string {
  const { n, d, extra }: NonNullable<CardMetrics["contact14"]> = metric ?? { n: 0, d: 0 };
  const shown = (total: number, some: boolean): string =>
    Math.max(some ? 1 : 0, Math.round(perDay(total, extra?.days))).toLocaleString("ko-KR");
  return `진행 중인 고객 ${shown(d, d > 0)}곳 가운데 ${shown(n, d > 0 && wholePercent((n / d) * 100) > 0)}곳에 14일 안에 연락`;
}

export type OwnCard =
  | { key: OwnKey; label: string; uncollected: true }
  | {
      key: OwnKey;
      label: string;
      uncollected: false;
      /** 정수 %. 센 것이 없으면 null — 0% 와 다르다. */
      value: number | null;
      average: number | null;
      best: number | null;
      /** 본인 줄이 없으면 null(값은 전체 평균). */
      chip: string | null;
      diff: string | null;
      tone: KpiTone | null;
      say: string;
    };

export function ownCard(data: KpiResponse, key: OwnKey): OwnCard {
  const { label, better } = KPI_DEFS[key];
  const mine = data.me?.metrics[key];
  const noneToCompare = data.peers.length > 0 && data.peers.every((peer) => peer.metrics[key]?.uncollected);
  if (mine?.uncollected || noneToCompare) return { key, label, uncollected: true };

  const average = data.company[key]?.rate ?? null;
  const rate = mine ? mine.rate : average;
  const best = data.best[key]?.rate ?? null;
  const standing = data.standing?.[key];
  const same = allSame(data.peers, key);
  const tied = same && !!standing?.rank;
  const compared = mine && !tied && rate !== null && average !== null ? { rate, average } : null;
  const metrics = mine && data.me ? data.me.metrics : data.company;
  return {
    key,
    label,
    uncollected: false,
    value: rate === null ? null : wholePercent(rate),
    average: average === null ? null : wholePercent(average),
    best: same || best === null ? null : wholePercent(best),
    chip: !mine ? null : tied ? "모두 같음" : standing?.rank ? `${standing.of}명 중 ${standing.rank}위` : "참고",
    diff:
      compared &&
      (wholePercent(compared.rate) === wholePercent(compared.average) ? "평균과 같음" : diffText(compared.rate, compared.average)),
    tone: compared && toneOf(compared.rate, compared.average, better),
    say: key === "contact14" ? contactText(metrics[key]) : cardDescription(key, metrics),
  };
}

export interface PeerCell {
  text: string;
  note: string | null;
  /** 「나」 줄에서 평균보다 처진 칸. */
  lag: boolean;
}
export interface PeerLine {
  name: string;
  me: boolean;
  /** `KPI_CARDS` 차례. */
  cells: PeerCell[];
}

/** 「나」를 맨 위에 두고 동료는 서버가 준 차례대로. 응답에서 이름과 지표만 옮긴다. */
export function peerLines(data: KpiResponse): PeerLine[] {
  const peers = [...data.peers].sort((a, b) => Number(b.me) - Number(a.me));
  const mineCount = peers.filter((peer) => peer.me).length;
  const columns = KPI_CARDS.map(({ key }) => {
    const { better } = KPI_DEFS[key];
    const ordered = new Map(orderPeers(data.peers, key, better).map((row) => [row.peer, row]));
    const same = allSame(data.peers, key);
    const first = peers.find((peer) => ordered.get(peer)?.state === "ranked");
    const average = data.company[key]?.rate ?? null;
    return (peer: KpiPeerRow): PeerCell => {
      const row = ordered.get(peer);
      if (row?.state === "uncollected") return { text: "수집 미연동", note: null, lag: false };
      if (!row || row.rate === null) return { text: "—", note: null, lag: false };
      const text = `${wholePercent(row.rate)}%`;
      if (row.state === "unranked") return { text, note: "순위에서 뺌", lag: false };
      if (same) return { text, note: peer === first ? "모두 같음" : null, lag: false };
      const lag = peer.me && average !== null && toneOf(row.rate, average, better) !== "good";
      return { text, note: lag ? `${row.rank}위 · 평균 ${wholePercent(average)}%` : `${row.rank}위`, lag };
    };
  });
  return peers.map((peer, at) => ({
    name: peer.me ? "나" : data.peerNames === "alias" || !peer.label ? aliasAt(at - mineCount) : peer.label,
    me: peer.me,
    cells: columns.map((cell) => cell(peer)),
  }));
}

/** 내 지표에서 다른 탭으로 갈 때는 앞서 건 찾는 말과 거르기를 모두 푼다. 관리자는 본인 몫만 남긴다. */
const cleared = (viewer: WorkViewer): Partial<WorkState> => ({
  owner: viewer.manager ? viewer.name : "",
  q: "",
  when: null,
  company: null,
  bucket: null,
  dutyId: null,
  noReview: false,
  policyKind: null,
  reach: "all",
  signal: null,
  quick: null,
  workType: null,
  closed: false,
});

/** 관리자가 놓친 고객을 열 때. 거른 목록에 없는 고객은 열리지 않으므로 담당 거르기까지 푼다. */
export const missedPatch = (viewer: WorkViewer, company: string): Partial<WorkState> => ({ ...cleared(viewer), owner: "", tab: "company", company });

export const carePatch = (viewer: WorkViewer, quick: string): Partial<WorkState> => ({
  ...cleared(viewer),
  tab: "company",
  quick,
});

export const latePatch = (viewer: WorkViewer): Partial<WorkState> => ({ ...cleared(viewer), tab: "today", when: "late" });

/** 밀린 일 건수. 할 일을 읽지 못했으면 null — 0건과 다르다. */
export const lateCount = (view: WorkView): number | null =>
  todayGroups(view.index, { ...view.state, ...latePatch(view.viewer) }, view.today)?.late.length ?? null;

/** 지표의 챙길 곳. 신호가 없거나 그 거르기가 없으면 null — 「없음」이 아니라 셀 수 없다. */
export function careOf(view: WorkView, key: OwnKey): { quick: string; count: number } | null {
  if (!view.signals) return null;
  const quick = view.signals.quicks.find((item) => item.label === CARE_LABEL[key])?.value;
  if (!quick) return null;
  // 누르면 열리는 고객사 탭과 같은 셈이어야 단추의 수와 목록이 맞는다.
  const count = companyRows(view.index, { ...view.state, ...carePatch(view.viewer, quick) }, view.signals).length;
  return { quick, count };
}
