// 작업판이 보낸 본문이 동작 모양으로 나오고, 모양이 틀리면 저장에 닿기 전에 400 이 된다(NO.1092).
import { describe, expect, it } from "vitest";
import { DeadlineProgressError } from "../policy-deadline/progress";
import { readJourneyBody } from "./action-body";
import type { JourneyAction, JourneyActionName } from "./action-types";

const PLACE = { customerKey: "b:1234567890", bucketKey: "수출바우처|중소벤처기업부", version: 3 };
const read = (fields: Record<string, unknown>) => readJourneyBody({ ...PLACE, ...fields });

/** 통과하면 "통과", 막히면 화면에 갈 답. */
function answer(body: unknown) {
  try {
    readJourneyBody(body);
  } catch (error) {
    if (!(error instanceof DeadlineProgressError)) throw error;
    return { status: error.status, code: error.code, message: error.message };
  }
  return "통과";
}
const bad = (message = "요청 형식이 올바르지 않습니다.") => ({ status: 400, code: "BAD_REQUEST", message });
const refuses = (fields: Record<string, unknown>, message?: string) => expect(answer({ ...PLACE, ...fields })).toEqual(bad(message));

const chars = (count: number) => "가".repeat(count);
const files = (count: number) => Array.from({ length: count }, (_, i) => `upload-${i}`);
const nine = new Date("2026-03-05T09:00:00+09:00");
const one = new Date("2026-03-05T13:00:00+09:00");

type Case = [fields: Record<string, unknown>, expected: JourneyAction];
/** 동작 이름이 늘면 타입 검사가 여기서 막는다. */
const VALID: Record<JourneyActionName, Case[]> = {
  guide: [
    [{ action: "guide", memo: "  전화로 안내  " }, { action: "guide", memo: "전화로 안내" }],
    [{ action: "guide" }, { action: "guide", memo: "" }],
  ],
  decide: [
    [{ action: "decide", decision: "go", followUpAt: "2026-03-05" }, { action: "decide", decision: "go", dismissReason: null, followUpAt: null, memo: "" }],
    [{ action: "decide", decision: "hold", followUpAt: "2026-03-05" }, { action: "decide", decision: "hold", dismissReason: null, followUpAt: nine, memo: "" }],
    [{ action: "decide", decision: "hold", followUpAt: "" }, { action: "decide", decision: "hold", dismissReason: null, followUpAt: null, memo: "" }],
    [
      { action: "decide", decision: "exclude", dismissReason: "이미 신청함", memo: "본인이 접수" },
      { action: "decide", decision: "exclude", dismissReason: "고객이 따로 신청함", followUpAt: null, memo: "본인이 접수" },
    ],
  ],
  reopen: [[{ action: "reopen" }, { action: "reopen" }]],
  later: [
    [
      { action: "later", kind: "delay", followUpAt: "2026-03-05T13:00:00+09:00", why: "방법을 모르겠음" },
      { action: "later", kind: "delay", followUpAt: one, why: null, memo: "" },
    ],
    [
      { action: "later", kind: "stuck", why: "서류를 기다리는 중", memo: "등본" },
      { action: "later", kind: "stuck", followUpAt: null, why: "서류를 기다리는 중", memo: "등본" },
    ],
    [{ action: "later", kind: "missed", followUpAt: "2026-03-05T09:00:00+09:00" }, { action: "later", kind: "missed", followUpAt: nine, why: null, memo: "" }],
  ],
  apply: [
    [{ action: "apply", uploadId: "up1" }, { action: "apply", uploadId: "up1", receiptNo: "", appliedOn: null, kind: null }],
    [
      { action: "apply", uploadId: "", receiptNo: " 2026-001 ", appliedOn: "2026-03-02", kind: "guarantee" },
      { action: "apply", uploadId: null, receiptNo: "2026-001", appliedOn: "2026-03-02", kind: "guarantee" },
    ],
  ],
  result: [
    [
      { action: "result", result: "approved", on: "2026-03-02", amount: 30000000, uploadIds: ["up1", "up2", "up1"], reason: { category: "score" } },
      { action: "result", result: "approved", on: "2026-03-02", amount: "30000000", uploadIds: ["up1", "up2"], reason: null, note: "" },
    ],
    [
      { action: "result", result: "rejected", reason: { category: "score", said: " 점수가 모자람 ", channel: "phone" }, note: "다음 회차" },
      { action: "result", result: "rejected", on: null, amount: null, uploadIds: [], reason: { category: "score", said: "점수가 모자람", channel: "phone" }, note: "다음 회차" },
    ],
    [
      { action: "result", result: "rejected", amount: "", reason: { category: "docs" } },
      { action: "result", result: "rejected", on: null, amount: null, uploadIds: [], reason: { category: "docs", said: "", channel: null }, note: "" },
    ],
    [{ action: "result", result: "dropped" }, { action: "result", result: "dropped", on: null, amount: null, uploadIds: [], reason: null, note: "" }],
    [
      { action: "result", result: "dropped", reason: { category: "score", said: " 고객이 접음 ", channel: "text" } },
      { action: "result", result: "dropped", on: null, amount: null, uploadIds: [], reason: { category: "gaveup", said: "고객이 접음", channel: "text" }, note: "" },
    ],
    [
      { action: "result", result: "dropped", reason: { said: "고객이 접음" } },
      { action: "result", result: "dropped", on: null, amount: null, uploadIds: [], reason: { category: "gaveup", said: "고객이 접음", channel: null }, note: "" },
    ],
  ],
  "link-outcome": [[{ action: "link-outcome", outcomeId: "o1" }, { action: "link-outcome", outcomeId: "o1" }]],
  retry: [[{ action: "retry", reason: " 매출이 늘었음 " }, { action: "retry", reason: "매출이 늘었음" }]],
  rewind: [
    [{ action: "rewind", to: "found" }, { action: "rewind", to: "found" }],
    [{ action: "rewind", to: "guided" }, { action: "rewind", to: "guided" }],
    [{ action: "rewind", to: "decided" }, { action: "rewind", to: "decided" }],
  ],
  undo: [[{ action: "undo", eventId: "e1" }, { action: "undo", eventId: "e1" }]],
  review: [
    [
      { action: "review", blockerKinds: ["docs", "customer", "docs"], blockerNote: "서류", solvedNote: "다시 받음", tip: " 미리 받기 ", reviewVersion: 2 },
      { action: "review", blockerKinds: ["docs", "customer"], blockerNote: "서류", solvedNote: "다시 받음", tip: "미리 받기", reviewVersion: 2 },
    ],
    [{ action: "review", tip: "미리 받기" }, { action: "review", blockerKinds: [], blockerNote: "", solvedNote: "", tip: "미리 받기", reviewVersion: null }],
  ],
  link: [[{ action: "link", sourceKind: "tiro", sourceId: "r1" }, { action: "link", sourceKind: "tiro", sourceId: "r1" }]],
  unlink: [[{ action: "unlink", sourceKind: "linktalk", sourceId: "r1" }, { action: "unlink", sourceKind: "linktalk", sourceId: "r1" }]],
  "dismiss-suggestion": [
    [{ action: "dismiss-suggestion", key: "outcome:o1" }, { action: "dismiss-suggestion", key: "outcome:o1", off: false }],
    [{ action: "dismiss-suggestion", key: "outcome:o1", off: true }, { action: "dismiss-suggestion", key: "outcome:o1", off: true }],
  ],
};

describe("readJourneyBody — 맞는 본문", () => {
  it.each(Object.entries(VALID))("%s", (_name, cases) => {
    for (const [fields, expected] of cases) expect(read(fields)).toStrictEqual({ ...PLACE, action: expected });
  });

  it("줄이 없던 건의 판 번호 0 을 받는다", () => {
    expect(read({ action: "reopen", version: 0 }).version).toBe(0);
  });

  it("result 는 outcomeId 를 선택적으로 받는다", () => {
    expect(read({ action: "result", result: "approved", outcomeId: "o1" }).action).toMatchObject({
      action: "result",
      result: "approved",
      outcomeId: "o1",
    });
    expect(read({ action: "result", result: "approved" }).action).not.toHaveProperty("outcomeId");
  });
});

describe("readJourneyBody — 400", () => {
  it.each([null, undefined, "guide", 1, []])("본문이 객체가 아니다: %j", (body) => {
    expect(answer(body)).toEqual(bad());
  });

  it.each(["customerKey", "bucketKey", "version", "action"])("%s 칸이 빠졌다", (key) => {
    refuses({ action: "reopen", [key]: undefined });
  });

  it.each([-1, 1.5, "3", null, Number.NaN])("판 번호가 %j", (version) => {
    refuses({ action: "reopen", version });
  });

  it("모르는 동작 이름", () => {
    refuses({ action: "close" });
  });

  it.each<[Record<string, unknown>, string | undefined]>([
    [{ action: "decide" }, "고객 답을 골라 주세요."],
    [{ action: "decide", decision: "maybe" }, "고객 답을 골라 주세요."],
    [{ action: "decide", decision: "exclude" }, "신청하지 않는 이유를 골라 주세요."],
    [{ action: "decide", decision: "exclude", dismissReason: "그냥" }, "신청하지 않는 이유를 골라 주세요."],
    [{ action: "later" }, "미루는 까닭을 골라 주세요."],
    [{ action: "later", kind: "skip" }, "미루는 까닭을 골라 주세요."],
    [{ action: "later", kind: "delay" }, "다시 볼 날짜를 골라 주세요."],
    [{ action: "later", kind: "delay", followUpAt: "" }, "다시 볼 날짜를 골라 주세요."],
    [{ action: "later", kind: "stuck" }, "무엇에 막혔는지 골라 주세요."],
    [{ action: "later", kind: "stuck", why: "그냥" }, "무엇에 막혔는지 골라 주세요."],
    [{ action: "apply" }, "접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다."],
    [{ action: "apply", uploadId: "", receiptNo: "   " }, "접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다."],
    [{ action: "apply", uploadId: 7 }, undefined],
    [{ action: "apply", receiptNo: 2026 }, "접수 번호 형식이 올바르지 않습니다."],
    [{ action: "apply", uploadId: "up1", kind: "loan" }, "정책 종류를 골라 주세요."],
    [{ action: "result" }, "결과를 골라 주세요."],
    [{ action: "result", result: "lost" }, "결과를 골라 주세요."],
    [{ action: "result", result: "rejected" }, "탈락한 이유를 골라 주세요."],
    [{ action: "result", result: "rejected", reason: { said: "모름" } }, "탈락한 이유를 골라 주세요."],
    [{ action: "result", result: "rejected", reason: { category: "luck" } }, "탈락한 이유를 골라 주세요."],
    [{ action: "result", result: "rejected", reason: { category: "gaveup" } }, "탈락한 이유를 골라 주세요."],
    [{ action: "result", result: "rejected", reason: { category: "score", channel: "email" } }, "알려 준 방법을 골라 주세요."],
    [{ action: "result", result: "approved", amount: {} }, "금액 형식이 올바르지 않습니다."],
    [{ action: "result", result: "approved", outcomeId: 123 }, undefined],
    [{ action: "rewind" }, "되돌릴 단계를 골라 주세요."],
    [{ action: "rewind", to: "applied" }, "되돌릴 단계를 골라 주세요."],
    [{ action: "review" }, "다음에 쓸 요령을 한 줄 적어 주세요."],
    [{ action: "review", tip: "  " }, "다음에 쓸 요령을 한 줄 적어 주세요."],
    [{ action: "review", tip: "요령", blockerKinds: "docs" }, "막힌 점을 다시 골라 주세요."],
    [{ action: "review", tip: "요령", blockerKinds: ["luck"] }, "막힌 점을 다시 골라 주세요."],
    [{ action: "review", tip: "요령", reviewVersion: 1.5 }, undefined],
    [{ action: "link-outcome" }, undefined],
    [{ action: "undo", eventId: "" }, undefined],
    [{ action: "link", sourceKind: "tiro" }, undefined],
    [{ action: "unlink", sourceKind: "sms", sourceId: "r1" }, undefined],
    [{ action: "dismiss-suggestion" }, undefined],
    [{ action: "dismiss-suggestion", key: "outcome:o1", off: "true" }, undefined],
    [{ action: "dismiss-suggestion", key: "outcome:o1", off: null }, undefined],
    [{ action: "result", result: "dropped", reason: "고객이 접음" }, "탈락한 이유를 골라 주세요."],
    [{ action: "result", result: "dropped", reason: { channel: "email" } }, "알려 준 방법을 골라 주세요."],
  ])("%j", (fields, message) => {
    refuses(fields, message);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-3-1", "2026-03-01T00:00:00Z", 20260301])("신청일·결과일이 %j", (date) => {
    refuses({ action: "apply", uploadId: "up1", appliedOn: date }, "날짜 형식이 올바르지 않습니다.");
    refuses({ action: "result", result: "approved", on: date }, "날짜 형식이 올바르지 않습니다.");
  });

  it.each(["2026-02-30", "2026-03-05T10:00:00+09:00", "2026-03-05T09:00:00Z", "2026-03-05 09:00", "2026-03-05T9:00:00+09:00", 1])(
    "다시 볼 때가 %j",
    (followUpAt) => {
      refuses({ action: "later", kind: "delay", followUpAt }, "다시 볼 날짜 형식이 올바르지 않습니다.");
      refuses({ action: "decide", decision: "hold", followUpAt }, "다시 볼 날짜 형식이 올바르지 않습니다.");
    },
  );
});

describe("readJourneyBody — 글자 수와 파일 수", () => {
  it.each<[string, string, number, (value: string) => Record<string, unknown>]>([
    ["메모", "메모", 500, (memo) => ({ action: "guide", memo })],
    ["고객 답 메모", "메모", 500, (memo) => ({ action: "decide", decision: "go", memo })],
    ["결과 메모", "메모", 500, (note) => ({ action: "result", result: "approved", note })],
    ["다시 도전 까닭", "달라진 점", 500, (reason) => ({ action: "retry", reason })],
    ["막힌 점", "막힌 점", 500, (blockerNote) => ({ action: "review", tip: "요령", blockerNote })],
    ["푼 방법", "푼 방법", 500, (solvedNote) => ({ action: "review", tip: "요령", solvedNote })],
    ["요령", "다음에 쓸 요령", 500, (tip) => ({ action: "review", tip })],
    ["기관이 한 말", "기관이 한 말", 2000, (said) => ({ action: "result", result: "rejected", reason: { category: "score", said } })],
    ["접수 번호", "접수 번호", 100, (receiptNo) => ({ action: "apply", receiptNo })],
  ])("%s 은 정한 길이까지(앞뒤 빈칸 제외)", (_name, label, limit, fields) => {
    expect(answer({ ...PLACE, ...fields(` ${chars(limit)} `) })).toBe("통과");
    refuses(fields(chars(limit + 1)), `${label}은(는) ${limit}자까지 적을 수 있습니다.`);
  });

  it("정책 열쇠만 300자까지 받는다", () => {
    expect(answer({ ...PLACE, action: "reopen", bucketKey: chars(300) })).toBe("통과");
    refuses({ action: "reopen", bucketKey: chars(301) });
    refuses({ action: "reopen", customerKey: chars(201) });
    refuses({ action: "undo", eventId: chars(201) });
  });

  it("모르는 칸은 버린다", () => {
    expect(read({ action: "reopen", memo: 1, extra: "x" })).toStrictEqual({ ...PLACE, action: { action: "reopen" } });
  });

  it("파일은 20개까지", () => {
    expect(answer({ ...PLACE, action: "result", result: "approved", uploadIds: files(20) })).toBe("통과");
    for (const uploadIds of [files(21), "up1", [""], [1]]) {
      refuses({ action: "result", result: "approved", uploadIds }, "파일은 20개까지 붙일 수 있습니다.");
    }
  });
});
