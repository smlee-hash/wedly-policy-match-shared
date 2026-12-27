// 「성과」 탭의 글 · 순위 · 눈금 셈 — 순수 함수만 둔다.
import { KPI_DEFS, isRankable, perDay } from "../../../serve/consulting-kpi/defs";
import type { KpiFeeMonth, KpiPeerRow, KpiPeriod, KpiResponse } from "../../../serve/consulting-kpi/types";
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

export const PAID = "이번 달 받은 성공보수";

/** 컨설턴트에게 보이는 한 줄. 숨기는 등급이면 null, 비율이 비면 까닭을 함께 적는다. */
export function feeLine(fee: KpiFeeMonth | null | undefined): string | null {
  if (fee === undefined) return null;
  if (!fee || fee.mine === null) return `${PAID}는 아직 모릅니다.`;
  const mine = `${PAID} ${fee.mine.toLocaleString("ko-KR")}원`;
  return fee.share === null
    ? `${mine}. 회사 전체 가운데 비율은 받은 사람이 적어 아직 보여 드리지 않습니다.`
    : `${mine}, 회사 전체의 ${fee.share}%`;
}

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

/** `shown` 차례대로 한 사람씩의 칸(`KPI_CARDS` 차례). 평균에 처진 칸은 `mayLag` 인 줄만 짚는다. */
function peerCells(data: KpiResponse, shown: readonly KpiPeerRow[], mayLag: (peer: KpiPeerRow) => boolean): PeerCell[][] {
  const columns = KPI_CARDS.map(({ key }) => {
    const { better } = KPI_DEFS[key];
    const ordered = new Map(orderPeers(data.peers, key, better).map((row) => [row.peer, row]));
    const same = allSame(data.peers, key);
    const first = shown.find((peer) => ordered.get(peer)?.state === "ranked");
    const average = data.company[key]?.rate ?? null;
    return (peer: KpiPeerRow): PeerCell => {
      const row = ordered.get(peer);
      if (row?.state === "uncollected") return { text: "수집 미연동", note: null, lag: false };
      if (!row || row.rate === null) return { text: "—", note: null, lag: false };
      const text = `${wholePercent(row.rate)}%`;
      if (row.state === "unranked") return { text, note: "순위에서 뺌", lag: false };
      if (same) return { text, note: peer === first ? "모두 같음" : null, lag: false };
      const lag = mayLag(peer) && average !== null && toneOf(row.rate, average, better) !== "good";
      return { text, note: lag ? `${row.rank}위 · 평균 ${wholePercent(average)}%` : `${row.rank}위`, lag };
    };
  });
  return shown.map((peer) => columns.map((cell) => cell(peer)));
}

/** 「나」를 맨 위에 두고 동료는 서버가 준 차례대로. 응답에서 이름과 지표만 옮긴다. */
export function peerLines(data: KpiResponse): PeerLine[] {
  const peers = [...data.peers].sort((a, b) => Number(b.me) - Number(a.me));
  const mineCount = peers.filter((peer) => peer.me).length;
  const cells = peerCells(data, peers, (peer) => peer.me);
  return peers.map((peer, at) => ({
    name: peer.me ? "나" : data.peerNames === "alias" || !peer.label ? aliasAt(at - mineCount) : peer.label,
    me: peer.me,
    cells: cells[at],
  }));
}

/** 다른 탭으로 갈 때는 앞서 건 찾는 말과 거르기를 모두 풀고 담당만 남긴다. */
const cleared = (owner: string): Partial<WorkState> => ({
  owner,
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

/** 내 지표에서 갈 때 — 관리자는 본인 몫만 남긴다. */
const myOwner = (viewer: WorkViewer): string => (viewer.manager ? viewer.name : "");

/** 담당자 한 사람의 「오늘 할 일」. */
export const ownerTodayPatch = (owner: string): Partial<WorkState> => ({ ...cleared(owner), tab: "today" });

/** 담당자 한 사람의 고객사 가운데 빠른 거르기에 걸리는 곳. */
export const ownerCompanyPatch = (owner: string, quick: string): Partial<WorkState> => ({ ...cleared(owner), tab: "company", quick });

/** 관리자가 놓친 고객을 열 때. 거른 목록에 없는 고객은 열리지 않으므로 담당 거르기까지 푼다. */
export const missedPatch = (viewer: WorkViewer, company: string): Partial<WorkState> => ({
  ...cleared(myOwner(viewer)),
  owner: "",
  tab: "company",
  company,
});

export const carePatch = (viewer: WorkViewer, quick: string): Partial<WorkState> => ownerCompanyPatch(myOwner(viewer), quick);

export const latePatch = (viewer: WorkViewer): Partial<WorkState> => ({ ...ownerTodayPatch(myOwner(viewer)), when: "late" });

/** 밀린 일 건수. 할 일을 읽지 못했으면 null — 0건과 다르다. */
export const lateCount = (view: WorkView): number | null =>
  todayGroups(view.index, { ...view.state, ...latePatch(view.viewer) }, view.today)?.late.length ?? null;

export interface Care {
  quick: string;
  count: number;
}

/** `patch` 로 열릴 고객사 수. 신호가 없거나 그 거르기가 없으면 null — 「없음」이 아니라 셀 수 없다. */
function careFor(view: WorkView, key: OwnKey, patch: (quick: string) => Partial<WorkState>): Care | null {
  if (!view.signals) return null;
  const quick = view.signals.quicks.find((item) => item.label === CARE_LABEL[key])?.value;
  if (!quick) return null;
  // 누르면 열리는 고객사 탭과 같은 셈이어야 단추의 수와 목록이 맞는다.
  const count = companyRows(view.index, { ...view.state, ...patch(quick) }, view.signals).length;
  return { quick, count };
}

/** 지표의 챙길 곳(내 몫). */
export const careOf = (view: WorkView, key: OwnKey): Care | null => careFor(view, key, (quick) => carePatch(view.viewer, quick));

export interface OwnerCell extends PeerCell {
  /** 챙길 고객사. 네 지표에만 있고, 셀 수 없으면 null. */
  care: Care | null;
}
export interface OwnerLine {
  name: string;
  /** 할 일을 읽지 못했으면 null. */
  late: number | null;
  today: number | null;
  /** `KPI_CARDS` 차례. */
  cells: OwnerCell[];
  /** 이번 달 받은 성공보수(원). 모르면 null. */
  paid: number | null;
}

/** 담당자마다 한 줄. 지표에 없어도 할 일이나 이번 달 받은 돈이 있는 사람은 뒤에 붙인다. */
export function ownerLines(view: WorkView, data: KpiResponse): OwnerLine[] {
  const rows = data.feeMonth?.admin?.rows ?? [];
  const paid = new Map(rows.map((row) => [row.name, row.amount]));
  const cells = peerCells(data, data.peers, () => true);
  const listed = new Set(data.peers.map((peer) => peer.label));
  const rest = new Set([
    ...(view.index.data.duties?.duties.flatMap((duty) => duty.ownerName || []) ?? []),
    ...rows.filter((row) => row.amount > 0).map((row) => row.name),
  ]);

  const line = (name: string, shown: readonly PeerCell[], peer?: KpiPeerRow): OwnerLine => {
    const groups = todayGroups(view.index, { ...view.state, ...ownerTodayPatch(name) }, view.today);
    return {
      name,
      late: groups && groups.late.length,
      today: groups && groups.today.reduce((sum, { lines }) => sum + lines.length, 0),
      cells: KPI_CARDS.map(({ key }, at) => {
        const own = !peer || peer.metrics[key]?.uncollected ? undefined : OWN_KEYS.find((item) => item === key);
        return { ...shown[at], care: own ? careFor(view, own, (quick) => ownerCompanyPatch(name, quick)) : null };
      }),
      paid: paid.get(name) ?? null,
    };
  };

  const unknown = KPI_CARDS.map((): PeerCell => ({ text: "—", note: null, lag: false }));
  return [
    ...data.peers.map((peer, at) => line(peer.label, cells[at], peer)),
    ...[...rest].filter((name) => !listed.has(name)).map((name) => line(name, unknown)),
  ];
}
