// 하루 집계 줄 → 「성과 읽기」 응답. 순수 함수다(읽기·로그인 판정은 handler 와 앱이 한다).
//
// 남의 자료를 지키는 방법: 저장된 칸을 펼쳐 옮기지 않고 필요한 숫자만 하나씩 골라 담는다.
// 다른 사람 줄에는 비율·건수·지연 수·더한 날 수만 담고, 금액은 본인과 관리자 응답에만 담는다.
import { kstDateKey } from "../policy-deadline/kst";
import { KPI_DEFS, KPI_KEYS, isRankable, rankOf } from "./defs";
import type {
  KpiCompanyMetric,
  KpiDailyRow,
  KpiExtra,
  KpiFeeMonth,
  KpiGroup,
  KpiKey,
  KpiMyMetric,
  KpiPeerMetric,
  KpiPeerNames,
  KpiPeriod,
  KpiRatio,
  KpiResponse,
  KpiStanding,
  KpiViewer,
} from "./types";

export interface BuildKpiInput {
  rows: readonly KpiDailyRow[];
  viewer: KpiViewer;
  period: KpiPeriod;
  group: KpiGroup;
  peerNames: KpiPeerNames;
  now: Date;
}

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const round1 = (value: number): number => Math.round(value * 10) / 10;
const rawRate = (ratio: { n: number; d: number }): number | null => (ratio.d > 0 ? (ratio.n / ratio.d) * 100 : null);

function cellOf(row: KpiDailyRow | undefined, period: KpiPeriod, key: KpiKey) {
  const stored = row?.values?.[period]?.[key];
  if (stored && "uncollected" in stored) return { ratio: { rate: null, n: 0, d: 0 } as KpiRatio, extra: {}, uncollected: true };
  const n = num(stored?.n);
  const d = num(stored?.d);
  const rate = rawRate({ n, d });
  const extra: KpiExtra = {};
  for (const field of ["late", "count", "amount", "days"] as const) {
    const value = stored?.[field];
    if (typeof value === "number" && Number.isFinite(value)) extra[field] = value;
  }
  return { ratio: { rate: rate === null ? null : round1(rate), n, d } as KpiRatio, extra, uncollected: false };
}

function myMetric(row: KpiDailyRow, period: KpiPeriod, key: KpiKey): KpiMyMetric {
  const cell = cellOf(row, period, key);
  return { ...cell.ratio, extra: cell.extra, uncollected: cell.uncollected };
}

function peerMetric(row: KpiDailyRow, period: KpiPeriod, key: KpiKey): KpiPeerMetric {
  const { ratio, extra, uncollected } = cellOf(row, period, key);
  return { ...ratio, late: num(extra.late), uncollected, ...(extra.days === undefined ? {} : { days: extra.days }) };
}

function byKey<T>(make: (key: KpiKey) => T): Record<KpiKey, T> {
  return Object.fromEntries(KPI_KEYS.map((key) => [key, make(key)])) as Record<KpiKey, T>;
}

/** 비율에서 남의 금액을 거꾸로 셈하지 못하게, 받은 사람이 이만큼은 있어야 비율을 낸다. */
const MIN_SHARERS = 3;

/**
 * 이번 달 받은 성공보수. 지난달에 모은 줄이나 아직 모으지 않은 줄은 「모름」(null)이다.
 * 구분(내부·외부)으로 거르지 않는다 — 구분을 바꿔 가며 빼면 한 사람의 금액이 드러날 수 있다.
 */
function feeMonthOf(current: readonly KpiDailyRow[], persons: readonly KpiDailyRow[], mine: KpiDailyRow | undefined, viewer: KpiViewer, month: string): KpiFeeMonth | null {
  const paidOf = (row: KpiDailyRow | undefined) => (row?.paid?.month === month ? row.paid : null);
  const all = paidOf(current.find((row) => row.consultantKey === "*all"));
  if (!all) return null;

  const rows = persons.flatMap((row) => {
    const paid = paidOf(row);
    return paid ? [{ name: row.consultantKey, amount: num(paid.amount) }] : [];
  });
  const total = num(all.amount);
  const own = paidOf(mine);
  const amount = own ? num(own.amount) : null;
  const sharers = rows.filter((row) => row.amount > 0).length;
  const others = rows.filter((row) => row.name !== mine?.consultantKey);
  const rest = amount !== null ? total - amount : 0;
  // 공동 담당 중복 합산 시에도 본인 외 나머지를 한 사람이 다 차지하거나(max >= rest) 본인이 전체를 차지하면(rest <= 0) 비율을 비워 역산을 막는다.
  const canShare =
    amount !== null &&
    total > 0 &&
    rest > 0 &&
    sharers >= MIN_SHARERS &&
    others.every((row) => row.amount < rest);
  return {
    month,
    mine: amount,
    share: canShare ? Math.round((amount / total) * 100) : null,
    ...(viewer.isAdmin
      ? { admin: { total, undated: num(all.undated), rows: rows.sort((a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1)), ...(all.sides && { sides: all.sides }) } }
      : {}),
  };
}

export function buildKpiResponse({ rows, viewer, period, group, peerNames, now }: BuildKpiInput): KpiResponse {
  const today = kstDateKey(now);
  const latest = rows.reduce((day, row) => (row.day <= today && row.day > day ? row.day : day), "");
  const current = rows.filter((row) => row.day === latest);

  const persons = current.filter((row) => row.consultantKey.trim() !== "" && !row.consultantKey.startsWith("*"));

  const myName = viewer.name.trim();
  const mine = persons.find((row) => row.consultantKey === myName);
  const grouped = persons.filter((row) => group === "all" || row.external === (group === "ex"));
  const companyRow = current.find((row) => row.consultantKey === `*${group}`);

  // 줄 순서는 응답에 이미 있는 숫자로만 정한다 — 이름이나 저장 순서를 따르면 별칭 뒤의 사람을 짐작할 수 있다.
  const peers = grouped
    .map((row) => {
      const isMe = row === mine;
      return {
        label: isMe || viewer.isAdmin || peerNames === "real" ? row.consultantKey : "",
        me: isMe,
        external: row.external,
        metrics: byKey((key) => peerMetric(row, period, key)),
      };
    })
    .map((peer) => ({ peer, order: JSON.stringify(peer.metrics) }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map(({ peer }) => peer);

  const company = byKey((key): KpiCompanyMetric => {
    const cell = cellOf(companyRow, period, key);
    return viewer.isAdmin ? { ...cell.ratio, extra: cell.extra } : cell.ratio;
  });

  const rankRates = byKey((key) =>
    peers
      .map((peer) => peer.metrics[key])
      .filter(isRankable)
      .map((metric) => metric.rate ?? 0),
  );
  const best = byKey((key) => {
    const rates = rankRates[key];
    if (rates.length === 0) return { rate: null };
    return { rate: KPI_DEFS[key].better === "high" ? Math.max(...rates) : Math.min(...rates) };
  });

  const me = mine ? { name: mine.consultantKey, metrics: byKey((key) => myMetric(mine, period, key)) } : null;
  const myPeer = peers.find((peer) => peer.me);
  const standing =
    mine && me
      ? byKey((key): KpiStanding => {
          // 순위에 드는지는 동료 비교와 같은 줄로 판정한다 — 카드의 등수와 막대의 등수가 어긋나지 않는다.
          const ranked = myPeer?.metrics[key];
          const rates = rankRates[key];
          const myRaw = rawRate(me.metrics[key]);
          const allRaw = rawRate(company[key]);
          return {
            rank:
              ranked && isRankable(ranked) && ranked.rate !== null
                ? rankOf(ranked.rate, rates, KPI_DEFS[key].better)
                : null,
            of: rates.length,
            gap: myRaw === null || allRaw === null ? null : round1(myRaw - allRaw),
          };
        })
      : null;

  const computed = current.reduce((max, row) => Math.max(max, Date.parse(row.computedAt) || 0), 0);
  const days = current.length
    ? Math.max(1, ...(["contact7", "contact14", "risk"] as const).map((key) => num(cellOf(companyRow, period, key).extra.days)))
    : 0;

  return {
    asOf: computed > 0 ? new Date(computed).toISOString() : null,
    period,
    group,
    days,
    defs: KPI_KEYS.map((key) => ({ key, label: KPI_DEFS[key].label, better: KPI_DEFS[key].better })),
    me,
    peers,
    company,
    best,
    standing,
    ...(viewer.isAdmin ? { peerNames } : {}),
    ...(viewer.hideFee ? {} : { feeMonth: feeMonthOf(current, persons, mine, viewer, today.slice(0, 7)) }),
  };
}
