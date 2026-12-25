// 단계 규칙 한 벌(NO.1092). 표에 없는 짝은 모두 거절한다 — 그래서 되는 것만 적지 않고 모든 짝을 돌린다.
import { describe, expect, it } from "vitest";
import { isStaffRetry, leftDutyInTime, movesFor, openPlaceOf, placeOf, type JourneyRequest, type JourneyState } from "./rules";

const AT = new Date("2026-03-02T01:00:00.000Z");
const LATER = new Date("2026-03-05T01:00:00.000Z");

const row = (over: Partial<JourneyState> = {}): JourneyState => ({
  stage: "found", decision: null, result: null, guidedAt: null, decidedAt: null, retriedAt: null, appliedAt: null, reviewed: false, ...over,
});
const guided = { guidedAt: AT };
const applied = { ...guided, decision: "go", appliedAt: AT };

/** 고객과 정책 한 건이 서 있을 수 있는 자리 모두. */
const PLACES = {
  "줄 없음": null,
  "찾음": row(),
  "안내": row({ stage: "guided", ...guided }),
  "생각해 봄": row({ stage: "decided", decision: "hold", ...guided }),
  "생각해 봄(안내 없음)": row({ stage: "decided", decision: "hold" }),
  "신청하기로 함": row({ stage: "decided", decision: "go", ...guided }),
  "다시 도전하기로 함": row({ stage: "decided", decision: "go", ...guided, decidedAt: AT, retriedAt: new Date(AT) }),
  "신청 안 함": row({ stage: "decided", decision: "exclude", ...guided }),
  "신청 안 함(안내 없음)": row({ stage: "decided", decision: "exclude" }),
  "신청": row({ stage: "applied", ...applied }),
  "건너뛴 신청": row({ stage: "applied", appliedAt: AT }),
  "탈락": row({ stage: "closed", result: "rejected", ...applied }),
  "포기": row({ stage: "closed", result: "dropped", ...applied }),
  "옛 신청 전 포기": row({ stage: "closed", result: "dropped", decision: "go", ...guided }),
  "선정": row({ stage: "closed", result: "approved", ...applied }),
  "모르는 단계": row({ stage: "archived" }),
  "결과 없이 끝남": row({ stage: "closed", ...applied }),
  "모르는 결과": row({ stage: "closed", result: "pending", ...applied }),
} satisfies Record<string, JourneyState | null>;
type Place = keyof typeof PLACES;

const decide = (decision: "go" | "hold" | "exclude", newDate = false): JourneyRequest => ({ action: "decide", decision, newDate });
const later = (kind: "delay" | "stuck" | "missed"): JourneyRequest => ({ action: "later", kind });
const rewind = (to: "found" | "guided" | "decided"): JourneyRequest => ({ action: "rewind", to });
const REQUESTS = {
  "안내": { action: "guide" },
  "신청하기로 함": decide("go"),
  "생각해 봄": decide("hold"),
  "생각해 봄 · 새 날짜": decide("hold", true),
  "신청 안 함": decide("exclude"),
  "다시 열기": { action: "reopen" },
  "신청함": { action: "apply" },
  "선정": { action: "result", result: "approved" },
  "탈락": { action: "result", result: "rejected" },
  "포기": { action: "result", result: "dropped" },
  "다시 도전": { action: "retry" },
  "돌아보기": { action: "review" },
  "미루기": later("delay"),
  "막혔어요": later("stuck"),
  "안 받음": later("missed"),
  "안내 단계로": rewind("found"),
  "고객 답 단계로": rewind("guided"),
  "신청 단계로": rewind("decided"),
} satisfies Record<string, JourneyRequest>;
type Request = keyof typeof REQUESTS;

/** 되는 짝만 적는다. 이동 하나는 「동작 앞>뒤 [답]」. */
type Allowed = Partial<Record<Request, string>>;
const NEW_ROW: Allowed = {
  "안내": "guide found>guided",
  "신청하기로 함": "guide found>guided, decide guided>decided go",
  "생각해 봄": "guide found>guided, decide guided>decided hold",
  "생각해 봄 · 새 날짜": "guide found>guided, decide guided>decided hold",
  "신청 안 함": "guide found>guided, decide guided>decided exclude",
  "신청함": "apply found>applied",
  "미루기": "delay found>found",
  "막혔어요": "stuck found>found",
  "안 받음": "missed found>found",
};
const AGREED: Allowed = {
  "신청 안 함": "decide decided>decided exclude",
  "신청함": "apply decided>applied",
  "미루기": "delay decided>decided",
  "막혔어요": "stuck decided>decided",
  "안 받음": "missed decided>decided",
  "안내 단계로": "rewind decided>found",
  "고객 답 단계로": "rewind decided>guided",
};
const THINKING: Allowed = {
  "신청하기로 함": "reopen decided>guided, decide guided>decided go",
  "생각해 봄": "",
  "생각해 봄 · 새 날짜": "decide decided>decided hold",
  "신청 안 함": "reopen decided>guided, decide guided>decided exclude",
  "다시 열기": "reopen decided>guided",
  "신청함": "apply decided>applied",
  "미루기": "delay decided>decided",
  "막혔어요": "stuck decided>decided",
  "안 받음": "missed decided>decided",
  "안내 단계로": "rewind decided>found",
  "고객 답 단계로": "rewind decided>guided",
};
const DECLINED: Allowed = { "다시 열기": "reopen decided>guided", "돌아보기": "review decided>decided" };
const LOST: Allowed = { "다시 도전": "retry closed>decided go", "돌아보기": "review closed>closed", "미루기": "delay closed>closed" };
const APPLIED: Allowed = {
  "선정": "result applied>closed approved",
  "탈락": "result applied>closed rejected",
  "포기": "result applied>closed dropped",
  "미루기": "delay applied>applied",
  "막혔어요": "stuck applied>applied",
  "안내 단계로": "rewind applied>found",
  "고객 답 단계로": "rewind applied>guided",
  "신청 단계로": "rewind applied>decided",
};
const ALLOWED: Record<Place, Allowed> = {
  "줄 없음": NEW_ROW,
  "찾음": NEW_ROW,
  "안내": {
    "신청하기로 함": "decide guided>decided go",
    "생각해 봄": "decide guided>decided hold",
    "생각해 봄 · 새 날짜": "decide guided>decided hold",
    "신청 안 함": "decide guided>decided exclude",
    "신청함": "apply guided>applied",
    "미루기": "delay guided>guided",
    "막혔어요": "stuck guided>guided",
    "안 받음": "missed guided>guided",
    "안내 단계로": "rewind guided>found",
  },
  "생각해 봄": THINKING,
  // 안내한 적이 없는 건이다. 안내함 자리를 지나온 것처럼 적지 않고, 찾음에서 답을 받은 것과 똑같이 적는다.
  "생각해 봄(안내 없음)": {
    ...THINKING,
    "신청하기로 함": "reopen decided>found, guide found>guided, decide guided>decided go",
    "신청 안 함": "reopen decided>found, guide found>guided, decide guided>decided exclude",
    "다시 열기": "reopen decided>found",
    "고객 답 단계로": "rewind decided>found",
  },
  "신청하기로 함": AGREED,
  // 담당자가 정한 것이라 이번 도전의 고객 답은 아직 없다. 셋 모두 고객 답으로 받는다.
  "다시 도전하기로 함": {
    ...AGREED,
    "신청하기로 함": "decide decided>decided go",
    "생각해 봄": "decide decided>decided hold",
    "생각해 봄 · 새 날짜": "decide decided>decided hold",
  },
  "신청 안 함": DECLINED,
  "신청 안 함(안내 없음)": { ...DECLINED, "다시 열기": "reopen decided>found" },
  "신청": APPLIED,
  // 안내도 고객 답도 없던 건이다. 어느 단계로 되돌려도 하지 않은 일을 한 것으로 적지 않는다.
  "건너뛴 신청": { ...APPLIED, "고객 답 단계로": "rewind applied>found", "신청 단계로": "rewind applied>found" },
  "탈락": LOST,
  "포기": LOST,
  "옛 신청 전 포기": { "다시 열기": "reopen closed>guided", "돌아보기": "review closed>closed" },
  "선정": { "돌아보기": "review closed>closed", "미루기": "delay closed>closed" },
  "모르는 단계": {},
  "결과 없이 끝남": {},
  "모르는 결과": {},
};

const textOf = (state: JourneyState | null, request: JourneyRequest): string | null => {
  const plan = movesFor(state, request);
  if (!plan.ok) return null;
  return plan.moves.map((m) => [`${m.action} ${m.from}>${m.to}`, m.decision ?? m.result].filter(Boolean).join(" ")).join(", ");
};
const messageOf = (place: Place, request: Request): string => {
  const plan = movesFor(PLACES[place], REQUESTS[request]);
  return plan.ok ? "" : plan.message;
};

describe("movesFor", () => {
  const pairs = (Object.keys(PLACES) as Place[]).flatMap((place) =>
    (Object.keys(REQUESTS) as Request[]).map((request) => [place, request, ALLOWED[place][request] ?? null] as const),
  );
  it.each(pairs)("%s + %s → %s", (place, request, expected) => {
    expect(textOf(PLACES[place], REQUESTS[request])).toBe(expected);
  });

  it("거절할 때는 무엇을 하면 되는지 말한다", () => {
    for (const [place, request, expected] of pairs) {
      if (expected === null) expect(messageOf(place, request), `${place} + ${request}`).toMatch(/(니다|세요)$/);
    }
    for (const place of ["찾음", "안내", "생각해 봄", "신청하기로 함"] as const) {
      expect(messageOf(place, "탈락")).toBe("신청한 기록을 먼저 남겨 주세요");
    }
    expect(messageOf("탈락", "다시 열기")).toContain("다시 도전");
    expect(messageOf("신청 안 함", "신청함")).toContain("다시 열기");
  });

  it("건너뛴 신청은 있던 고객 답에 따라 신청 전 자리로 돌아간다", () => {
    const skipped = row({ stage: "applied", appliedAt: AT, ...guided });
    expect(textOf(skipped, rewind("decided"))).toBe("rewind applied>guided");
    expect(textOf({ ...skipped, decision: "hold" }, rewind("decided"))).toBe("rewind applied>decided");
  });

  it("안내한 적이 없는 옛 신청 전 포기는 찾음으로 연다", () => {
    expect(textOf(row({ stage: "closed", result: "dropped" }), { action: "reopen" })).toBe("reopen closed>found");
  });

  it("돌아보기를 적은 끝난 건은 미루지 않는다", () => {
    for (const place of ["탈락", "포기", "선정"] as const) {
      expect(textOf({ ...PLACES[place], reviewed: true }, later("delay"))).toBeNull();
    }
  });

  it("고객 답이 비었거나 모르는 값이면 생각해 봄 자리로 본다", () => {
    for (const decision of [null, "maybe"]) {
      const state = row({ stage: "decided", decision, ...guided });
      expect(textOf(state, decide("go"))).toBe("reopen decided>guided, decide guided>decided go");
      expect(textOf(state, decide("hold"))).toBe("reopen decided>guided, decide guided>decided hold");
    }
  });
});

describe("placeOf · openPlaceOf", () => {
  it("신청 전에 그만둔 두 꼴을 한 자리로 본다", () => {
    expect(placeOf(PLACES["신청 안 함"])).toBe("declined");
    expect(placeOf(PLACES["옛 신청 전 포기"])).toBe("declined");
    expect(placeOf(PLACES["포기"])).toBe("lost");
  });

  it("신청일이 없는 탈락도 다시 도전할 수 있는 탈락이다", () => {
    expect(placeOf(row({ stage: "closed", result: "rejected" }))).toBe("lost");
  });

  it("끝났는데 결과가 비었거나 모르는 값이면 선정으로 치지 않는다", () => {
    expect(placeOf(PLACES["결과 없이 끝남"])).toBe("unknown");
    expect(placeOf(PLACES["모르는 결과"])).toBe("unknown");
    expect(placeOf(PLACES["선정"])).toBe("won");
  });

  it("신청하기 전 자리만 열린 자리로 답한다", () => {
    const open = Object.entries(PLACES).flatMap(([name, state]) => (openPlaceOf(state) === null ? [] : [name]));
    expect(open).toEqual(["줄 없음", "찾음", "안내", "생각해 봄", "생각해 봄(안내 없음)", "신청하기로 함", "다시 도전하기로 함"]);
  });
});

describe("isStaffRetry", () => {
  const retried = { decision: "go", decidedAt: AT, retriedAt: new Date(AT) };
  it("다시 도전한 직후에만 담당자의 결정이다", () => {
    expect(isStaffRetry(retried)).toBe(true);
    expect(isStaffRetry({ ...retried, decidedAt: LATER })).toBe(false);
    expect(isStaffRetry({ ...retried, retriedAt: null })).toBe(false);
    expect(isStaffRetry({ ...retried, decision: "exclude" })).toBe(false);
  });
});

describe("leftDutyInTime", () => {
  const DUE = new Date("2026-03-03T09:00:00.000Z");
  const times = { guidedAt: null, dueAt: DUE, decidedAt: null, appliedAt: null, closedAt: null, goneAt: null };
  it("안내 없이 기한 안에 끝난 줄만 참이다", () => {
    expect(leftDutyInTime({ ...times, appliedAt: AT })).toBe(true);
    expect(leftDutyInTime({ ...times, decidedAt: LATER, goneAt: AT })).toBe(true);
    // 기한 날 저녁에 끝난 것까지 기한 안이다 — 지표가 날짜로 견준다.
    expect(leftDutyInTime({ ...times, closedAt: new Date("2026-03-03T14:00:00.000Z") })).toBe(true);
    expect(leftDutyInTime({ ...times, appliedAt: LATER })).toBe(false);
    expect(leftDutyInTime({ ...times, appliedAt: AT, guidedAt: AT })).toBe(false);
    expect(leftDutyInTime({ ...times, appliedAt: AT, dueAt: null })).toBe(false);
    expect(leftDutyInTime(times)).toBe(false);
  });
});
