import { describe, expect, it } from "vitest";
import { countedEvents, firstOf, lastDecide, lastOf, lastResult } from "./ledger";
import type { CaseEvent } from "./types";

/** 2026년 3월 `day` 일 한국 낮. */
const at = (day: number) => new Date(Date.UTC(2026, 2, day, 3));

const ev = (day: number, action: string, over: Partial<CaseEvent> = {}): CaseEvent => ({
  id: `${action}${day}`,
  attempt: 1,
  at: at(day),
  seq: 0,
  action,
  fromStage: null,
  toStage: null,
  decision: null,
  result: null,
  refKind: null,
  refId: null,
  note: "",
  ...over,
});

const undo = (day: number, refId: string, over: Partial<CaseEvent> = {}) =>
  ev(day, "undo", { refKind: "event", refId, ...over });
const rewind = (day: number, toStage: string | null, over: Partial<CaseEvent> = {}) =>
  ev(day, "rewind", { toStage, ...over });

const ids = (events: readonly CaseEvent[]) => countedEvents(events).map((e) => e.id);

/** 안내부터 결과까지 다 밟은 한 도전. */
const full = [ev(1, "guide"), ev(2, "decide"), ev(3, "apply"), ev(4, "result")];

describe("줄 세우기", () => {
  it("때 → 차례 → 번호", () => {
    const events = [
      ev(2, "apply", { id: "c" }),
      ev(1, "decide", { id: "b", seq: 1 }),
      ev(1, "guide", { id: "z", seq: 0 }),
      ev(2, "apply", { id: "a" }),
    ];
    expect(ids(events)).toEqual(["z", "b", "a", "c"]);
  });

  it("받은 목록은 바꾸지 않는다", () => {
    const events = [ev(2, "apply"), ev(1, "guide")];
    countedEvents(events);
    expect(events.map((e) => e.id)).toEqual(["apply2", "guide1"]);
  });
});

describe("세지 않는 줄", () => {
  it("미룸 · 막힘 · 못 받음 · 붙임 · 뗌 · 사라짐", () => {
    const events = ["delay", "stuck", "missed", "link", "unlink", "gone"].map((action, i) => ev(i + 2, action));
    expect(ids([ev(1, "guide"), ...events])).toEqual(["guide1"]);
  });

  it("돌아보기와 모르는 동작", () => {
    expect(ids([...full, ev(5, "review"), ev(6, "나중에 생긴 동작")])).toEqual(ids(full));
  });
});

describe("undo", () => {
  it("가리킨 줄과 자신을 뺀다", () => {
    expect(ids([...full, undo(5, "result4")])).toEqual(["guide1", "decide2", "apply3"]);
  });

  it("가리키는 줄이 없으면 undo 만 빠진다", () => {
    expect(ids([...full, undo(5, "없는 줄"), ev(6, "undo")])).toEqual(ids(full));
  });

  it("같은 도전의 같은 때 줄은 함께 되돌린다", () => {
    const events = [
      ev(1, "guide", { seq: 0 }),
      ev(1, "decide", { id: "d", seq: 1 }),
      undo(2, "d"),
    ];
    expect(ids(events)).toEqual([]);
  });

  it("같은 때여도 다른 도전의 줄은 남긴다", () => {
    const events = [ev(1, "guide", { id: "other", attempt: 2 }), ev(1, "decide", { id: "d" }), undo(2, "d")];
    expect(ids(events)).toEqual(["other"]);
  });

  it.each(["link", "unlink", "gone", "delay", "stuck", "missed"])(
    "%s 줄은 함께 되돌리기에 끼지 않는다 — 그 줄을 가리켜도 같은 때의 단계 줄은 남는다",
    (action) => {
      const events = [ev(1, "apply", { seq: 0 }), ev(1, action, { id: "q", seq: 1 }), undo(2, "q")];
      expect(ids(events)).toEqual(["apply1"]);
    },
  );

  it("돌아보기 줄을 가리켜도 한 번에 저장한 결과를 함께 되돌린다", () => {
    const saved = [ev(4, "result", { id: "r", seq: 0 }), ev(4, "review", { id: "v", seq: 1 })];
    expect(ids([ev(3, "apply"), ...saved, undo(5, "v")])).toEqual(["apply3"]);
  });

  it("undo 를 되돌리면 가리켰던 줄이 다시 산다", () => {
    const events = [...full, undo(5, "result4"), undo(6, "undo5")];
    expect(ids(events)).toEqual(ids(full));
  });

  it("undo 를 되돌린 undo 를 또 되돌리면 처음 되돌리기가 산다", () => {
    const events = [...full, undo(5, "result4"), undo(6, "undo5"), undo(7, "undo6")];
    expect(ids(events)).toEqual(["guide1", "decide2", "apply3"]);
  });
});

describe("같은 때에 되돌리기와 새 줄이 섞여도 그 저장의 줄만 함께 뺀다", () => {
  it("되돌린 뒤에 새로 온 줄은 같은 때여도 남는다", () => {
    const events = [
      ev(1, "decide", { id: "d1", seq: 0, decision: "exclude" }),
      undo(1, "d1", { id: "u1", seq: 1 }),
      ev(1, "decide", { id: "d2", seq: 2, decision: "go" }),
    ];
    expect(ids(events)).toEqual(["d2"]);
  });

  it("같은 때의 undo 는 함께 빠지지 않는다 — 취소한 결과가 되살아나지 않는다", () => {
    const events = [
      ev(1, "result", { id: "r1", result: "rejected" }),
      undo(2, "r1", { id: "u1", seq: 0 }),
      ev(2, "result", { id: "r2", seq: 1, result: "approved" }),
      undo(3, "r2", { id: "u2" }),
    ];
    expect(ids(events)).toEqual([]);
  });

  const rewound = [
    ev(1, "apply", { id: "a1", seq: 0 }),
    ev(1, "result", { id: "r1", seq: 1 }),
    rewind(2, "guided", { id: "rw1", seq: 0 }),
    ev(2, "decide", { id: "d2", seq: 1 }),
  ];

  it("같은 때의 rewind 도 함께 빠지지 않는다", () => {
    expect(ids(rewound)).toEqual(["d2"]);
    expect(ids([...rewound, undo(3, "d2", { id: "u1" })])).toEqual([]);
  });

  it("rewind 만 되돌리면 같은 때의 새 줄은 남는다", () => {
    expect(ids([...rewound, undo(3, "rw1", { id: "u1" })])).toEqual(["a1", "r1", "d2"]);
  });
});

describe("rewind — 돌아간 단계보다 뒤의 줄을 뺀다", () => {
  it("decided 로: 신청 · 결과를 뺀다", () => {
    expect(ids([...full, rewind(5, "decided")])).toEqual(["guide1", "decide2"]);
  });

  it("guided 로: 고객 답 · 다시 도전까지 뺀다", () => {
    expect(ids([...full, ev(5, "retry"), rewind(6, "guided")])).toEqual(["guide1"]);
  });

  it("found 로: 안내까지 뺀다", () => {
    expect(ids([...full, rewind(5, "found")])).toEqual([]);
  });

  it("줄의 toStage 가 있으면 동작보다 먼저 본다", () => {
    const events = [ev(1, "reopen", { toStage: "decided" }), ev(2, "settle", { toStage: "applied" }), rewind(3, "decided")];
    expect(ids(events)).toEqual(["reopen1"]);
  });

  it("단계가 없는 동작은 남는다", () => {
    const events = [ev(1, "guide"), ev(2, "reopen"), rewind(4, "found")];
    expect(ids(events)).toEqual(["reopen2"]);
  });

  it("toStage 를 모르면 아무것도 빼지 않는다", () => {
    expect(ids([...full, rewind(5, null), rewind(6, "어딘가")])).toEqual(ids(full));
  });

  it("되돌린 뒤에 새로 온 줄은 센다", () => {
    const events = [...full, rewind(5, "guided"), ev(6, "decide"), ev(7, "apply")];
    expect(ids(events)).toEqual(["guide1", "decide6", "apply7"]);
  });

  it("같은 도전의 줄만 뺀다", () => {
    const events = [ev(1, "apply"), ev(2, "apply", { id: "둘째", attempt: 2 }), rewind(3, "found", { attempt: 2 })];
    expect(ids(events)).toEqual(["apply1"]);
  });

  it("rewind 를 undo 하면 뺐던 줄을 다시 센다", () => {
    expect(ids([...full, rewind(5, "found"), undo(6, "rewind5")])).toEqual(ids(full));
  });
});

describe("도움 함수", () => {
  const events = [
    ev(1, "guide"),
    ev(2, "guide"),
    ev(3, "decide"),
    ev(4, "decide"),
    ev(5, "guide", { id: "둘째 안내", attempt: 2 }),
    ev(6, "apply"),
    ev(7, "result"),
    ev(8, "result"),
  ];

  it("firstOf · lastOf 는 그 도전의 첫 줄 · 마지막 줄", () => {
    expect(firstOf(events, 1, "guide")?.id).toBe("guide1");
    expect(lastOf(events, 1, "guide")?.id).toBe("guide2");
    expect(lastOf(events, 2, "guide")?.id).toBe("둘째 안내");
    expect(firstOf(events, 2, "apply")).toBeNull();
    expect(lastOf([], 1, "apply")).toBeNull();
  });

  it("decide · result 가 둘이면 마지막 줄", () => {
    expect(lastDecide(events, 1)?.id).toBe("decide4");
    expect(lastResult(events, 1)?.id).toBe("result8");
    expect(lastDecide(events, 2)).toBeNull();
  });

  it("다시 연 뒤에는 앞의 decide 가 답이 아니다", () => {
    const reopened = [ev(1, "decide"), ev(2, "reopen")];
    expect(lastDecide(reopened, 1)).toBeNull();
    expect(lastDecide([...reopened, ev(3, "decide")], 1)?.id).toBe("decide3");
  });

  it("다른 도전의 reopen · settle 은 상관없다", () => {
    const other = [ev(1, "decide"), ev(2, "result"), ev(3, "reopen", { attempt: 2 }), ev(4, "settle", { attempt: 2 })];
    expect(lastDecide(other, 1)?.id).toBe("decide1");
    expect(lastResult(other, 1)?.id).toBe("result2");
  });

  it("settle 앞의 result 는 결과가 아니다", () => {
    const settled = [ev(1, "result"), ev(2, "settle")];
    expect(lastResult(settled, 1)).toBeNull();
    expect(lastResult([...settled, ev(3, "result")], 1)?.id).toBe("result3");
  });
});
