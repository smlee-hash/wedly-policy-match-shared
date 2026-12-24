import { describe, expect, it } from "vitest";
import { CERT_AUTO_ACTOR, certAutoBasisList, certAutoExemptFor } from "./cert-auto";
import { certEvidenceKey } from "./cert-evidence-key";
import type { CertEvidence, RefundExempt, TermsDto } from "./types";

const emptyTerms = (over: Partial<TermsDto> = {}): TermsDto => ({
  customerKey: "b:1",
  edition: "unknown",
  editionSource: "",
  signedAt: null,
  feeRates: {},
  faultChecked: false,
  faultReasons: [],
  faultMemo: "",
  feeClaims: [],
  refundRequests: [],
  refundExempt: [],
  version: 0,
  updatedAt: null,
  updatedByName: "",
  ...over,
});

const customer = (certEvidence: CertEvidence[], over: Partial<TermsDto> = {}) => ({ certEvidence, terms: emptyTerms(over) });

const evidence = (date: string | null, text = "벤처인증 계약 완료"): CertEvidence => ({ source: "comment", date, text, author: "담당자 1" });

const exempt = (code: RefundExempt["code"]): RefundExempt => ({ id: "x1", code, date: null, memo: "", createdAt: "", createdByName: "" });

const due = { code: "refund-due" } as const;
const opts = { id: "auto-1", nowIso: "2026-12-08T01:00:00.000Z" };

describe("certAutoExemptFor — 기업인증제도 계약 자동 확정 줄", () => {
  const later = evidence("2026-10-20", "메인비즈 계약 진행");
  const earlier = evidence("2026-10-05");

  it("확정이 없고 환불 조건 충족이면 가장 이른 근거로 줄을 만든다", () => {
    const got = certAutoExemptFor(customer([later, earlier]), due, opts);
    expect(CERT_AUTO_ACTOR).toBe("자동 확정");
    expect(got).toEqual({
      id: "auto-1",
      code: "cert-contract",
      date: "2026-10-05",
      memo: "",
      createdAt: "2026-12-08T01:00:00.000Z",
      createdByName: "자동 확정",
      auto: { evidence: earlier, keys: [certEvidenceKey(later), certEvidenceKey(earlier)] },
    });
    // 대표 근거는 복사본이다.
    expect(got?.auto?.evidence).not.toBe(earlier);
  });

  it("이미 환불 대상 아님이거나 환불 완료면 만들지 않는다", () => {
    expect(certAutoExemptFor(customer([earlier]), { code: "not-refund" }, opts)).toBeNull();
    expect(certAutoExemptFor(customer([earlier]), { code: "refund-done" }, opts)).toBeNull();
  });

  it("기업인증제도 계약 확정이 이미 있으면 만들지 않고, S-OJT 확정만 있으면 만든다", () => {
    expect(certAutoExemptFor(customer([earlier], { refundExempt: [exempt("cert-contract")] }), due, opts)).toBeNull();
    expect(certAutoExemptFor(customer([earlier], { refundExempt: [exempt("sojt")] }), due, opts)?.code).toBe("cert-contract");
  });

  it("근거가 없으면 만들지 않는다", () => {
    expect(certAutoExemptFor(customer([]), due, opts)).toBeNull();
  });

  it("사람이 푼 근거만 남았으면 만들지 않는다", () => {
    const certAutoSkip = [certEvidenceKey(later), certEvidenceKey(earlier)];
    expect(certAutoExemptFor(customer([later, earlier], { certAutoSkip }), due, opts)).toBeNull();
  });

  it("사람이 푼 근거는 빼고 새 근거만으로 만든다", () => {
    const got = certAutoExemptFor(customer([later, earlier], { certAutoSkip: [certEvidenceKey(earlier)] }), due, opts);
    expect(got?.date).toBe("2026-10-20");
    expect(got?.auto).toEqual({ evidence: later, keys: [certEvidenceKey(later)] });
  });

  it("날짜 있는 근거가 없으면 날짜 없이 첫 근거를 대표로 쓴다", () => {
    const first = evidence(null);
    const got = certAutoExemptFor(customer([first, evidence(null, "메인비즈 진행")]), due, opts);
    expect(got?.date).toBeNull();
    expect(got?.auto?.evidence).toEqual(first);
  });

  it("가장 이른 날짜가 같으면 먼저 나온 근거가 대표다", () => {
    const first = evidence("2026-10-05", "이노비즈 계약 진행");
    const got = certAutoExemptFor(customer([later, first, earlier, evidence(null)]), due, opts);
    expect(got?.auto?.evidence).toEqual(first);
  });

  it("칩에만 보이는 근거(chipOnly)만 있으면 만들지 않는다 — 사람이 보고 확정한다", () => {
    const chip = { ...evidence("2026-10-01", "벤처기업, 정부지원금 계약 완료"), chipOnly: true };
    expect(certAutoExemptFor(customer([chip]), due, opts)).toBeNull();
    expect(certAutoExemptFor(customer([chip, { ...chip, date: null }]), due, opts)).toBeNull();
  });

  it("칩에만 보이는 근거와 일반 근거가 섞이면 일반 근거만 대표·키가 된다 — 더 이른 칩 근거는 넣지 않는다", () => {
    const chip = { ...evidence("2026-10-01", "벤처기업, 정부지원금 계약 완료"), chipOnly: true };
    const got = certAutoExemptFor(customer([later, chip, earlier]), due, opts);
    expect(got?.date).toBe("2026-10-05");
    expect(got?.auto?.evidence).toEqual(earlier);
    expect(got?.auto?.evidence).not.toHaveProperty("chipOnly");
    expect(got?.auto?.keys).toEqual([certEvidenceKey(later), certEvidenceKey(earlier)]);
    expect(got?.auto?.keys).not.toContain(certEvidenceKey(chip));
  });
});

describe("certAutoBasisList — 자동 확정 줄 아래 근거 목록", () => {
  const main = evidence("2026-10-05");
  const also = evidence("2026-10-20", "메인비즈 계약 진행");
  const after = evidence("2026-12-01", "이노비즈 진행");
  const auto = { evidence: main, keys: [certEvidenceKey(main), certEvidenceKey(also)] };

  it("대표 근거를 먼저, 확정 때 함께 본 근거를 지금 목록 순서로 한 번씩 붙이고, 확정 뒤 새 근거는 넣지 않는다", () => {
    expect(certAutoBasisList(auto, [after, also, main])).toEqual([main, also]);
  });

  it("지금 목록에 확정 때 근거가 없어도 대표 근거는 남는다", () => {
    expect(certAutoBasisList(auto, [])).toEqual([main]);
    expect(certAutoBasisList(auto, [after])).toEqual([main]);
  });
});
