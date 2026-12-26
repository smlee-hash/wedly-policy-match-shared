// 「내 컨설팅 성과」 화면의 판정·글 모양 — 순수 함수만 둔다.
import { isRankable, perDay, rankOf } from "../../serve/consulting-kpi/defs";
import type { KpiBetter, KpiExtra, KpiKey, KpiPeerNames, KpiPeerRow } from "../../serve/consulting-kpi/types";

export type KpiTone = "good" | "near" | "bad";

export const TONE_TEXT: Readonly<Record<KpiTone, string>> = {
  good: "text-wedly-green-ink",
  near: "text-wedly-gold-ink",
  bad: "text-wedly-red-ink",
};
export const TONE_FILL: Readonly<Record<KpiTone, string>> = {
  good: "bg-wedly-green",
  near: "bg-wedly-gold",
  bad: "bg-wedly-red",
};
/** 본인이 아닌 줄의 막대 색. */
export const PLAIN_FILL = "bg-wedly-bd-blue/80";

export const wholePercent = (rate: number): number => Math.round(rate);

/** 평균 이상 초록, 10%p 이내로 낮으면 노랑, 그보다 낮으면 빨강. 낮을수록 좋은 지표는 방향이 반대다. */
export function toneOf(value: number, average: number, better: KpiBetter): KpiTone {
  const gap =
    better === "low" ? wholePercent(average) - wholePercent(value) : wholePercent(value) - wholePercent(average);
  if (gap >= 0) return "good";
  return gap >= -10 ? "near" : "bad";
}

export function diffText(value: number, average: number): string {
  const mine = wholePercent(value);
  const all = wholePercent(average);
  return `평균보다 ${Math.abs(mine - all)}%p ${mine >= all ? "높음" : "낮음"}`;
}

const formatCount = (value: number): string => value.toLocaleString("ko-KR");

/** 「4억 2,000만 원」 — 만 원 아래는 버린다. */
export function formatWon(amount: number): string {
  const won = Math.max(0, Math.round(amount));
  if (won < 10_000) return `${formatCount(won)}원`;
  const man = Math.floor(won / 10_000);
  const eok = Math.floor(man / 10_000);
  const rest = man % 10_000;
  const parts = [eok ? `${formatCount(eok)}억` : "", rest ? `${formatCount(rest)}만` : ""].filter(Boolean);
  return `${parts.join(" ")} 원`;
}

/** 「2026-12-22 09:10 기준」(한국 시각). 읽을 수 없는 값이면 빈 글. */
export function asOfText(iso: string | null): string {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return "";
  const kst = new Date(time + 9 * 60 * 60 * 1000).toISOString();
  return `${kst.slice(0, 10)} ${kst.slice(11, 16)} 기준`;
}

/** 평균과 1위 값이 가까우면 두 글자를 막대 위아래로 가른다. */
export const labelsStacked = (average: number, best: number): boolean =>
  Math.abs(wholePercent(average) - wholePercent(best)) < 18;

export type KpiCardKey = "fee60" | "contact14" | "guide" | "followup" | "promise" | "risk";

/** 화면의 카드 여섯 — `todoMetric` 은 그 카드를 골랐을 때 「내가 할 일」이 읽는 지표다(연락은 7일 알람 기준). */
export const KPI_CARDS: ReadonlyArray<{ key: KpiCardKey; todoMetric: KpiKey }> = [
  { key: "fee60", todoMetric: "fee60" },
  { key: "contact14", todoMetric: "contact7" },
  { key: "guide", todoMetric: "guide" },
  { key: "followup", todoMetric: "followup" },
  { key: "promise", todoMetric: "promise" },
  { key: "risk", todoMetric: "risk" },
];

export type CardMetrics = Partial<Record<KpiKey, { n: number; d: number; extra?: KpiExtra; uncollected?: boolean }>>;

/**
 * 글로 적을 분자·분모. 연락·위험은 여러 날의 「곳」 수를 더한 값이라 하루 평균을 반올림해 적는다.
 * 화면 비율이 0%가 아닌데 「0곳」으로 적지 않는다.
 */
function countsOf(metric: CardMetrics[KpiKey]): { n: string; d: string } {
  const { n, d, extra } = metric ?? { n: 0, d: 0 };
  const shown = (total: number, atLeastOne: boolean): string =>
    formatCount(Math.max(atLeastOne ? 1 : 0, Math.round(perDay(total, extra?.days))));
  return { n: shown(n, d > 0 && wholePercent((n / d) * 100) > 0), d: shown(d, d > 0) };
}

/** 카드 아래 설명 한 줄. */
export function cardDescription(key: KpiCardKey, metrics: CardMetrics): string {
  const { n, d } = countsOf(metrics[key]);
  const extra = metrics[key]?.extra ?? {};
  switch (key) {
    case "fee60": {
      const amount = extra.amount ?? 0;
      const share = (name: string, of: { n: number; d: number } | undefined): string =>
        of && of.d > 0 ? ` · ${name} ${wholePercent((of.n / of.d) * 100)}%` : "";
      return [
        `계약 뒤 60일 지난 ${d}곳 가운데 ${n}곳`,
        amount > 0 ? ` · 승인 ${formatWon(amount)}` : "",
        share("90일 지난 고객 기준", metrics.fee90),
        share("전체 고객 기준", metrics.feeAll),
      ].join("");
    }
    case "contact14": {
      const week = metrics.contact7;
      const tail = week && !week.uncollected ? ` · 7일 안 ${countsOf(week).n}곳` : "";
      return `14일 안에 실제로 연락한 고객 ${d}곳 가운데 ${n}곳${tail}`;
    }
    case "guide":
      return `찾은 정책 ${d}건 가운데 ${n}건 안내`;
    case "followup":
      return `기한 있는 할 일 ${d}건 가운데 ${n}건을 제때 처리`;
    case "promise":
      return `고객과 한 약속 ${d}건 가운데 ${n}건을 지킴`;
    case "risk": {
      const claims = extra.count === undefined ? "" : ` · “연락 못 받음” 신고 ${formatCount(extra.count)}건`;
      return `담당 ${d}곳 가운데 ${n}곳${claims} · 낮을수록 좋습니다`;
    }
  }
}

const ALIAS_INITIALS = [0, 2, 3, 5, 6, 7, 9, 11, 12, 14, 15, 16, 17, 18];
const ALIAS_VOWELS = [0, 4, 8, 13];
const ALIAS_ROUND = ALIAS_INITIALS.length * ALIAS_VOWELS.length;

/** 화면에 보이는 순서대로 붙이는 별칭. 가·나·다…하 14자 다음에는 거·너·더…, 고·노…, 구·누… 순서. */
export function aliasAt(index: number): string {
  const at = index % ALIAS_ROUND;
  const vowel = ALIAS_VOWELS[Math.floor(at / ALIAS_INITIALS.length)];
  const letter = String.fromCharCode(0xac00 + ALIAS_INITIALS[at % ALIAS_INITIALS.length] * 588 + vowel * 28);
  const round = Math.floor(index / ALIAS_ROUND);
  return `컨설턴트 ${letter}${round > 0 ? round + 1 : ""}`;
}

export type PeerState = "ranked" | "unranked" | "none" | "uncollected";
export interface OrderedPeer {
  peer: KpiPeerRow;
  rate: number | null;
  rank: number | null;
  state: PeerState;
}

const STATE_ORDER: Readonly<Record<PeerState, number>> = { ranked: 0, unranked: 1, none: 2, uncollected: 3 };

/** 동료 비교 순서 — 좋은 값부터. 순위에서 뺀 줄은 뒤로, 통화를 모으지 않는 줄은 맨 뒤. */
export function orderPeers(peers: readonly KpiPeerRow[], key: KpiKey, better: KpiBetter): OrderedPeer[] {
  const rates = peers.flatMap((peer) => {
    const metric = peer.metrics[key];
    return metric && isRankable(metric) && metric.rate !== null ? [metric.rate] : [];
  });
  const rows = peers.map((peer): OrderedPeer => {
    const metric = peer.metrics[key];
    if (metric?.uncollected) return { peer, rate: null, rank: null, state: "uncollected" };
    if (!metric || metric.rate === null) return { peer, rate: null, rank: null, state: "none" };
    if (!isRankable(metric)) return { peer, rate: metric.rate, rank: null, state: "unranked" };
    return { peer, rate: metric.rate, rank: rankOf(metric.rate, rates, better), state: "ranked" };
  });
  const byRate = (a: OrderedPeer, b: OrderedPeer): number => {
    if (a.rate === null || b.rate === null) return 0;
    return better === "high" ? b.rate - a.rate : a.rate - b.rate;
  };
  return rows.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || byRate(a, b));
}

/** 「다른 사람 이름」을 고르는 자리(성과 화면과 관리자 「설정」)가 함께 쓰는 말. */
export const PEER_NAMES: {
  options: ReadonlyArray<{ value: KpiPeerNames; label: string }>;
  saved: string;
  failed: string;
} = {
  options: [
    { value: "real", label: "실명" },
    { value: "alias", label: "별칭" },
  ],
  saved: "이름 표시를 바꿨습니다",
  failed: "이름 표시를 바꾸지 못했습니다. 잠시 뒤 다시 눌러 주세요.",
};
