/**
 * 수집처가 며칠째 멈췄는지·새 글이 없는지를 가른다.
 * ★현황판과 ERP 슬랙 경보가 같이 쓴다 — 화면·DB 를 모르는 순수 함수로 두고 아무것도 import 하지 않는다
 *  (화면 부품이 값으로 가져가므로 명부가 브라우저 코드에 딸려 가면 안 된다).
 */
export type SourceActivity = { source: string; lastNewAt: string | Date | null; lastSeenAt: string | Date | null };

export type SourceHealth =
  | { kind: "ok" }
  | { kind: "unknown" } // 아직 판단할 자료가 없음
  | { kind: "never" } // 한 번도 저장한 적이 없는데 회차가 오류로 끝남
  | { kind: "stopped"; days: number } // 읽기 멈춤 N일
  | { kind: "empty"; days: number | null } // 목록은 열리지만 0건
  | { kind: "quiet"; days: number }; // 새 글 없음 N일

export const STOPPED_AFTER_DAYS = 3;
export const QUIET_AFTER_DAYS = 30;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function msOf(value: string | Date | null): number | null {
  if (value == null) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

const kstDayOf = (ms: number) => Math.floor((ms + KST_OFFSET_MS) / DAY_MS);

/** 지난 시간이 아니라 달력 날짜로 센다 — 사람은 「21일 밤에 멈춰 24일 새벽」을 3일로 읽는다. */
function daysSince(value: string | Date | null, now: Date): number | null {
  const ms = msOf(value);
  return ms == null ? null : Math.max(0, kstDayOf(now.getTime()) - kstDayOf(ms));
}

function laterOf(a: string | Date | null, b: string | Date | null): string | Date | null {
  const aMs = msOf(a);
  const bMs = msOf(b);
  if (bMs == null) return aMs == null ? null : a;
  return aMs == null || bMs > aMs ? b : a;
}

/** 공고 표와 상시 상품 표의 줄을 출처별로 합친다. */
export function indexSourceActivity(...lists: ReadonlyArray<readonly SourceActivity[]>): Map<string, SourceActivity> {
  const bySource = new Map<string, SourceActivity>();
  for (const row of lists.flat()) {
    const prev = bySource.get(row.source);
    bySource.set(row.source, {
      source: row.source,
      lastNewAt: laterOf(prev?.lastNewAt ?? null, row.lastNewAt),
      lastSeenAt: laterOf(prev?.lastSeenAt ?? null, row.lastSeenAt),
    });
  }
  return bySource;
}

export function sourceHealthOf(input: {
  id: string;
  activity: SourceActivity | undefined;
  run: { fetched?: number | null; saved?: number | null; error?: string | null } | undefined;
  now: Date;
}): SourceHealth {
  const { id, activity, run, now } = input;
  const seenDays = daysSince(activity?.lastSeenAt ?? null, now);
  const failed = !!run?.error;

  if (failed || !run) {
    if (seenDays == null) return { kind: failed ? "never" : "unknown" };
    // 한두 번 실패는 흔하다 — 며칠 안에 읽은 적이 있으면 멈춤으로 치지 않는다.
    if (seenDays >= STOPPED_AFTER_DAYS) return { kind: "stopped", days: seenDays };
  } else if (run.fetched === 0) {
    return { kind: "empty", days: seenDays };
  }

  // 상시 상품과 제도 목록은 새 글이 드문 것이 정상이라 「새 글 없음」을 보지 않는다.
  const rarelyNew = id.startsWith("product-") || id === "work24" || id === "bojo24";
  const newDays = daysSince(activity?.lastNewAt ?? null, now);
  if (!rarelyNew && newDays != null && newDays >= QUIET_AFTER_DAYS) return { kind: "quiet", days: newDays };
  return { kind: "ok" };
}

/** 사람이 읽는 짧은 말 — 보일 것이 없으면 빈 글. */
export function sourceHealthLabel(h: SourceHealth | undefined): string {
  if (!h) return "";
  switch (h.kind) {
    case "stopped":
      return `읽기 멈춤 ${h.days}일`;
    case "never":
      return "한 번도 읽지 못함";
    case "empty":
      return h.days != null && h.days >= 1 ? `목록 0건 ${h.days}일` : "목록 0건";
    case "quiet":
      return `새 글 없음 ${h.days}일`;
    default:
      return "";
  }
}
