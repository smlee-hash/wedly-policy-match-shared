/**
 * 저장된 단계 → 화면 단계(NO.1092). 저장 값은 「거기까지 마쳤다」, 화면 단계는 「지금 할 차례」라 한 칸 어긋난다.
 * 이 짝은 이 파일에만 둔다 — 두 곳에 있으면 목록과 작업판이 같은 건을 다른 단계로 보인다.
 */
import { kstDateKey } from "../policy-deadline/kst";
import { placeOf, type JourneyPlace, type JourneyResult, type JourneyState } from "../policy-journey/rules";

/** 1 찾음 · 2 안내 · 3 고객 답 · 4 신청 · 5 결과 · 6 돌아보기 */
export type WorkStage = 1 | 2 | 3 | 4 | 5 | 6;

export const WORK_STAGES: readonly { no: WorkStage; label: string; sub: string }[] = [
  { no: 1, label: "찾음", sub: "맞는 정책" },
  { no: 2, label: "안내", sub: "전화로 알려 줌" },
  { no: 3, label: "고객 답", sub: "신청할지 정함" },
  { no: 4, label: "신청", sub: "서류와 신청" },
  { no: 5, label: "결과", sub: "심사 결과" },
  { no: 6, label: "돌아보기", sub: "막힌 점과 요령" },
];

export interface WorkPlace {
  stage: WorkStage;
  place: JourneyPlace;
  /** 더 할 일이 없는 건 — 신청하지 않기로 했거나, 결과까지 나오고 돌아보기도 적었다. */
  finished: boolean;
}

const STAGE_OF: Record<JourneyPlace, WorkStage> = {
  found: 2,
  guided: 3,
  hold: 3,
  go: 4,
  applied: 5,
  declined: 6,
  lost: 6,
  won: 6,
  // 모르는 값은 다시 권하지 않게 끝난 자리로 둔다(`planStateOf` 와 같은 뜻).
  unknown: 6,
};

/** 줄이 없으면 아직 아무도 보지 않은 「찾음」이고, `found` 줄이 있으면 보고 나서 안내할 차례다. */
export function workPlaceOf(row: JourneyState | null): WorkPlace {
  if (row === null) return { stage: 1, place: "found", finished: false };
  const place = placeOf(row);
  const finished = place === "declined" || place === "unknown" || ((place === "lost" || place === "won") && row.reviewed);
  return { stage: STAGE_OF[place], place, finished };
}

/** 지나온 자취 — 여섯 칸 막대가 「끝남」과 「기록 없음」 · 「해당 없음」을 가르는 근거다. */
export interface WorkTrail {
  /** 심사 결과. 아직 없거나 신청하지 않고 끝났으면 null. */
  result: JourneyResult | null;
  /** 지금 단계를 시작한 날(YYYY-MM-DD). 모르면 null. */
  since: string | null;
  /** 기록을 남기지 않고 지나온 단계. 「끝남」으로 보이면 하지 않은 안내를 한 것으로 읽힌다. */
  blanks: WorkStage[];
  /** 신청하지 않기로 해 멈춘 단계. 그 뒤 단계는 해당이 없다. */
  stoppedAt: WorkStage | null;
}

export type TrailRow = JourneyState & { firstSeenAt?: Date | null; closedAt?: Date | null };

export const NO_TRAIL: WorkTrail = { result: null, since: null, blanks: [], stoppedAt: null };

export function workTrailOf(row: TrailRow | null): WorkTrail {
  if (row === null) return NO_TRAIL;
  const place = placeOf(row);
  if (place === "unknown") return NO_TRAIL;
  const stoppedAt = place === "declined" ? (row.decision === "go" ? 4 : 3) : null;
  const reached = stoppedAt ?? STAGE_OF[place];
  const recorded: readonly [WorkStage, Date | null][] = [
    [2, row.guidedAt],
    [3, row.decidedAt],
    [4, row.appliedAt],
  ];
  const since: Record<WorkStage, Date | null | undefined> = {
    1: null,
    2: row.retriedAt ?? row.firstSeenAt,
    3: row.guidedAt,
    4: row.decidedAt,
    5: row.appliedAt,
    6: row.closedAt ?? (stoppedAt === null ? null : row.decidedAt),
  };
  const started = since[STAGE_OF[place]];
  return {
    result: place === "won" ? "approved" : place === "lost" ? (row.result === "dropped" ? "dropped" : "rejected") : null,
    since: started ? kstDateKey(started) : null,
    blanks: recorded.filter(([stage, at]) => stage < reached && at === null).map(([stage]) => stage),
    stoppedAt,
  };
}
