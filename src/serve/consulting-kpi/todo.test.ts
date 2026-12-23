import { describe, expect, it } from "vitest";
import { todoOf } from "./todo";
import type { TodoRow } from "./types";

const TODAY = "2026-12-22";
const base = (over: Partial<TodoRow> = {}): TodoRow => ({
  customerKey: "b:1", companyName: "가온정밀", lastContactDate: "2026-12-21", contractDate: "2026-09-01",
  feeState: "", feeFiled: 0, light: "ok", reasons: [], reasonDetail: {}, ...over,
});

describe("성공보수", () => {
  it.each(["fee60", "fee90", "feeAll"] as const)("%s — 승인·접수 대기", (metric) => {
    expect(todoOf(metric, base({ feeState: "approved" }), TODAY)).toBe("승인 났지만 성공보수를 아직 받지 않음");
    expect(todoOf(metric, base({ feeState: "waiting", feeFiled: 1 }), TODAY)).toBe("60일 지났는데 접수 1건뿐");
    expect(todoOf(metric, base({ feeState: "waiting" }), TODAY)).toBe("60일 지났는데 접수 기록 없음");
    expect(todoOf(metric, base({ feeState: "received" }), TODAY)).toBeNull();
    expect(todoOf(metric, base(), TODAY)).toBeNull();
  });
});

describe("연락", () => {
  it("연락 끊김 사유는 「N일째 연락 기록 없음」", () => {
    expect(todoOf("contact7", base({ reasons: ["silent_30"], reasonDetail: { silent_30: { days: 33 } } }), TODAY)).toBe("33일째 연락 기록 없음");
    expect(todoOf("contact14", base({ lastContactDate: "2026-12-04", reasons: ["quiet_14"] }), TODAY)).toBe("18일째 연락 기록 없음");
    expect(todoOf("contact7", base({ lastContactDate: null, reasons: ["quiet_14"] }), TODAY)).toBe("연락 기록 없음");
  });

  it("다음 약속이 없으면 「N일째 다음 약속 없음」", () => {
    expect(todoOf("contact7", base({ lastContactDate: "2026-12-14", reasons: ["no_next_promise"] }), TODAY)).toBe("8일째 다음 약속 없음");
    expect(todoOf("contact7", base({ lastContactDate: null, reasons: ["no_next_promise"] }), TODAY)).toBe("다음 약속 없음");
  });

  it("사유가 없어도 마지막 연락이 기간을 넘겼으면 넣는다 — 오늘 포함 7일·14일", () => {
    expect(todoOf("contact7", base({ lastContactDate: "2026-12-15" }), TODAY)).toBe("7일째 연락 기록 없음");
    expect(todoOf("contact7", base({ lastContactDate: "2026-12-16" }), TODAY)).toBeNull();
    expect(todoOf("contact14", base({ lastContactDate: "2026-12-09" }), TODAY)).toBeNull();
    expect(todoOf("contact14", base({ lastContactDate: "2026-12-08" }), TODAY)).toBe("14일째 연락 기록 없음");
    expect(todoOf("contact7", base({ lastContactDate: null }), TODAY)).toBeNull();
  });
});

describe("연락한 날에 시각까지 온 값", () => {
  it("한국 날짜로 센다 — 12/16 00:30(한국)은 UTC 로 12/15 지만 6일 전이다", () => {
    expect(todoOf("contact7", base({ lastContactDate: "2026-12-15T15:30:00.000Z" }), TODAY)).toBeNull();
    expect(todoOf("contact7", base({ lastContactDate: "2026-12-15T14:30:00.000Z" }), TODAY)).toBe("7일째 연락 기록 없음");
  });
});

describe("정책 안내·팔로업·약속", () => {
  const guide = (detail: TodoRow["reasonDetail"][string]) =>
    todoOf("guide", base({ reasons: ["policy_unguided"], reasonDetail: { policy_unguided: detail } }), TODAY);
  const late = (detail: TodoRow["reasonDetail"][string]) =>
    todoOf("followup", base({ reasons: ["followup_late"], reasonDetail: { followup_late: detail } }), TODAY);
  const missed = (detail: TodoRow["reasonDetail"][string]) =>
    todoOf("promise", base({ reasons: ["promise_missed"], reasonDetail: { promise_missed: detail } }), TODAY);

  it("미안내 정책", () => {
    expect(guide({ title: "스마트공장 지원사업", count: 1 })).toBe("스마트공장 지원사업 아직 안내 안 함");
    expect(guide({ title: "스마트공장 지원사업", count: 3 })).toBe("스마트공장 지원사업 외 2건 아직 안내 안 함");
    expect(guide({ count: 2 })).toBe("정책 2건 아직 안내 안 함");
    expect(guide({})).toBe("정책 아직 안내 안 함");
    expect(todoOf("guide", base(), TODAY)).toBeNull();
  });

  it("기한 지난 할 일", () => {
    expect(late({ title: "벤처인증 보완 서류 확인 전화", days: 4 })).toBe("벤처인증 보완 서류 확인 전화 4일 지남");
    expect(late({ title: "재무제표 받기" })).toBe("재무제표 받기 기한 지남");
    expect(late({ days: 2 })).toBe("할 일 2일 지남");
    expect(late({})).toBe("기한 지난 할 일 있음");
    expect(todoOf("followup", base(), TODAY)).toBeNull();
  });

  it("지키지 않은 약속 — 없는 값은 지어내지 않는다", () => {
    expect(missed({ date: "2026-12-18", time: "14:00", channel: "call" })).toBe("12/18 14:00 전화 약속을 지키지 않음");
    expect(missed({ date: "2026-12-18", channel: "email" })).toBe("12/18 이메일 약속을 지키지 않음");
    expect(missed({ channel: "통화" })).toBe("전화 약속을 지키지 않음");
    expect(missed({ time: "14:00" })).toBe("약속을 지키지 않음");
    expect(missed({ channel: "zz_code" })).toBe("약속을 지키지 않음");
    expect(todoOf("promise", base(), TODAY)).toBeNull();
  });
});

describe("위험", () => {
  it("위험 등급이면 사유 이름을 이어 적고, 모르는 코드는 건너뛴다", () => {
    const row = base({ light: "risk", reasons: ["promise_missed", "policy_unguided", "brand_new_code"] });
    expect(todoOf("risk", row, TODAY)).toBe("약속 미이행 · 정책 미안내");
    expect(todoOf("risk", base({ light: "risk", reasons: ["brand_new_code"] }), TODAY)).toBe("위험 신호가 있음");
    const shared = base({ light: "risk", reasons: ["silent_30", "shared_phone"] });
    expect(todoOf("risk", shared, TODAY)).toBe("연락 끊김 · 번호 주인 확인 필요");
    expect(todoOf("risk", base({ light: "check", reasons: ["quiet_14"] }), TODAY)).toBeNull();
  });
});
