/**
 * NO.838 기업인증제도 계약 자동 확정 줄 만들기(순수 함수, DB 의존 없음). 저장은 서버가 한다.
 * 「기업인증 계약 확인 필요」 조건(certReviewNeeded)인 고객 가운데 자동 확정 근거(탭 근거·좁은 식 글)가 있는 고객에게
 * 「환불 대상 아님 · 기업인증제도 계약」 줄을 만든다. 사람이 확정을 풀 때 있던 근거(certAutoSkip)는 빼고 본다.
 */
import { certEvidenceKey } from "./cert-evidence-key";
import { certReviewNeeded, eligibleCertEvidence } from "./dashboard-view";
import type { Judgment } from "./judgment";
import type { CertAutoBasis, CertEvidence, DashboardCustomer, RefundExempt } from "./types";

/**
 * 자동 확정 줄 아래에 보여 줄 근거 — 대표 근거를 먼저, 그 뒤로 확정할 때 함께 본 근거(auto.keys) 중 지금 목록에 있는 것.
 * 확정 뒤에 새로 생긴 근거는 넣지 않는다(풀어도 그 근거는 기억하지 않으므로 화면도 같은 범위만 보여 준다).
 */
export function certAutoBasisList(auto: CertAutoBasis, current: readonly CertEvidence[]): CertEvidence[] {
  const mainKey = certEvidenceKey(auto.evidence);
  const keys = new Set(auto.keys);
  return [auto.evidence, ...current.filter((e) => keys.has(certEvidenceKey(e)) && certEvidenceKey(e) !== mainKey)];
}

/** 자동 확정 줄에 남기는 쓴 사람 이름. */
export const CERT_AUTO_ACTOR = "자동 확정";

/** 자동 확정할 고객이면 확정 줄, 아니면 null. */
export function certAutoExemptFor(
  customer: Pick<DashboardCustomer, "certEvidence" | "terms">,
  judgment: Pick<Judgment, "code">,
  opts: { id: string; nowIso: string },
): RefundExempt | null {
  if (!certReviewNeeded(customer, judgment)) return null;
  // 칩에만 보이는 글(chipOnly)은 자동 확정 근거가 아니다 — 그런 글만 있으면 사람이 보고 확정한다(NO.838 리뷰 2회차).
  const eligible = eligibleCertEvidence(customer).filter((e) => !e.chipOnly);
  if (!eligible.length) return null;
  // 대표 근거 — 날짜 있는 근거 중 가장 이른 것(같은 날짜면 먼저 나온 것), 모두 날짜가 없으면 첫 근거.
  const main = eligible.reduce((best, e) => (e.date && (!best.date || e.date < best.date) ? e : best));
  return {
    id: opts.id,
    code: "cert-contract",
    date: main.date,
    memo: "",
    createdAt: opts.nowIso,
    createdByName: CERT_AUTO_ACTOR,
    auto: { evidence: { ...main }, keys: eligible.map(certEvidenceKey) },
  };
}
