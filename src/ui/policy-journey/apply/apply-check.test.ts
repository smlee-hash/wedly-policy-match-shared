import { describe, expect, it } from "vitest";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import { freshApply, type ApplyDraft } from "../drafts";
import { applyCheck, type ApplyGiven } from "./apply-check";

const GIVEN: ApplyGiven = { today: "2026-12-24", linkedDay: null, askKind: false };
const draftOf = (over: Partial<ApplyDraft> = {}): ApplyDraft => ({ ...freshApply(), ...over });
const check = (over: Partial<ApplyDraft> = {}, given: Partial<ApplyGiven> = {}) => applyCheck(draftOf(over), { ...GIVEN, ...given });
const uploaded = { name: "접수증.pdf", id: "f1", file: null };

describe("신청 저장 판정", () => {
  it("b1-10 빠진 것은 근거 · 신청한 날 · 정책 종류 차례로 하나만 알린다", () => {
    expect(check({ day: "" }, { askKind: true })).toEqual({ why: "접수증 파일이나 접수 번호를 넣어야 신청으로 바뀝니다.", empty: "file", action: null });
    expect(check({ day: "", receiptNo: "2026-1" }, { askKind: true })).toEqual({ why: "신청한 날을 골라 주세요.", empty: "day", action: null });
    expect(check({ receiptNo: "2026-1" }, { askKind: true })).toEqual({ why: "정책 종류를 골라 주세요.", empty: "kind", action: null });
  });

  it("b1-10 빈칸만 적은 접수 번호는 근거가 아니다", () => {
    expect(check({ receiptNo: "   " }).empty).toBe("file");
    expect(check({ receiptNo: "   ", day: "2026-12-20" }).empty).toBe("file");
  });

  it("b1-08 손대지 않으면 오늘로, 적은 날은 그대로 보낸다", () => {
    expect(check({ receiptNo: "2026-1" }).action).toEqual({ action: "apply", uploadId: null, receiptNo: "2026-1", appliedOn: "2026-12-24", kind: null });
    expect(check({ receiptNo: "2026-1", day: "2026-12-20" }).action).toMatchObject({ appliedOn: "2026-12-20" });
  });

  it("b1-08 앞날은 저장하지 않는다", () => {
    expect(check({ receiptNo: "2026-1", day: "2026-12-25" })).toEqual({ why: "신청 날짜는 오늘까지만 고를 수 있습니다.", empty: "day", action: null });
    expect(check({ file: uploaded, day: "2026-12-25" }).empty).toBe("day");
  });

  it("b1-05 이은 신청에 날이 있으면 그 날이고, 사람이 고친 날은 덮지 않는다", () => {
    expect(check({ receiptNo: "2026-1" }, { linkedDay: "2026-12-16" }).action).toMatchObject({ appliedOn: "2026-12-16" });
    expect(check({ receiptNo: "2026-1", day: "2026-12-19" }, { linkedDay: "2026-12-16" }).action).toMatchObject({ appliedOn: "2026-12-19" });
  });

  it("b1-09 종류는 물을 때만 고른 값을 보낸다", () => {
    expect(check({ receiptNo: "2026-1", kind: "cert" }, { askKind: true }).action).toMatchObject({ kind: "cert" });
    expect(check({ receiptNo: "2026-1", kind: "cert" }).action).toMatchObject({ kind: null });
  });

  it("b1-11 올린 파일 번호와 접수 번호를 함께 보낸다", () => {
    expect(check({ file: uploaded, receiptNo: " 2026-1 " }).action).toEqual({
      action: "apply",
      uploadId: "f1",
      receiptNo: "2026-1",
      appliedOn: "2026-12-24",
      kind: null,
    });
  });

  it("b1-13 「신청 안 함」은 이유, 「기타」면 적은 글 차례다", () => {
    expect(check({ mode: "exclude" })).toEqual({ why: "이유를 골라 주세요.", empty: "reason", action: null });
    expect(check({ mode: "exclude", why: "기타", memo: "  " })).toEqual({ why: "어떤 이유인지 적어 주세요.", empty: "memo", action: null });
    expect(check({ mode: "exclude", why: "기타", memo: " 고객 사정 " }).action).toEqual({ action: "decide", decision: "exclude", dismissReason: "기타", memo: "고객 사정" });
  });

  it("b1-12 다섯 이유는 상수 값 그대로 보내고 「기타」가 아니면 적은 글을 싣지 않는다", () => {
    for (const reason of DISMISS_REASONS.filter((one) => one !== "기타")) {
      expect(check({ mode: "exclude", why: reason, memo: "남은 글" }).action).toEqual({ action: "decide", decision: "exclude", dismissReason: reason });
    }
  });
});
