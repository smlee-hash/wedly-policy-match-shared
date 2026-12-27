"use client";

/**
 * 고객사 옆 창(NO.722) — 계약·성과 내역·고객별 요율·성공보수 청구·고객 귀책·환불 요청 이력.
 * 저장은 모두 고객별 계약 조건(version 맞춤) 한 줄로 간다. 성과 줄 고치기는 상세창 「성과」 탭에서 한다.
 */
import { useState, type ComponentType, type ReactNode } from "react";
import {
  IoBan,
  IoCard,
  IoCheckmark,
  IoClose,
  IoDocumentText,
  IoOptions,
  IoReturnUpBack,
  IoShieldCheckmark,
  IoTrophy,
} from "react-icons/io5";
import CustomSelect from "../CustomSelect";
import { SidePanel } from "../SidePanel";
import {
  BUCKET_LABEL,
  CONTRACT_EDITIONS,
  EDITION_KNOWN_FROM,
  EDITION_LABEL,
  FAULT_REASONS,
  KIND_LABEL,
  LINE_STATUS_LABEL,
  STAGE_LABEL,
  formatWon,
  judgeCustomer,
  lineStatus,
  rateFor,
  rateTableBasis,
  type ContractEdition,
  type CustomerTerms,
  type FeeBucket,
  type FeeRateDefaults,
  type Judgment,
} from "../../customer-outcome/judgment";
import { certAutoBasisList } from "../../customer-outcome/cert-auto";
import {
  certReviewNeeded,
  effectiveEdition,
  effectiveOutcomesOf,
  eligibleCertEvidence,
  laborSettlementOutcomeLines,
  paidFeeSummaryOf,
} from "../../customer-outcome/dashboard-view";
import { effectiveFeeClaimsOf } from "../../customer-outcome/fee-invoices";
import {
  REFUND_EXEMPT_CODES,
  REFUND_EXEMPT_LABEL,
  REFUND_RESULTS,
  REFUND_RESULT_LABEL,
  type DashboardCustomer,
  type FeeClaim,
  type OutcomeDto,
  type RefundExempt,
  type RefundExemptCode,
  type RefundRequest,
  type RefundResult,
  type TermsDto,
} from "../../customer-outcome/types";
import {
  Chip,
  JUDGMENT_TONE,
  JudgmentChips,
  JudgmentDetails,
  LINE_STATUS_TONE,
  buttonClass,
  formatSeoulMinute,
  inputClass,
  md,
  primaryButtonClass,
  selectControlClass,
  sumClaims,
} from "./parts";

export type TermsPatch = Partial<
  Pick<TermsDto, "edition" | "feeRates" | "faultChecked" | "faultReasons" | "faultMemo" | "feeClaims" | "refundRequests" | "refundExempt">
>;

interface Props {
  customer: DashboardCustomer;
  terms: CustomerTerms;
  judgment: Judgment;
  today: string;
  defaults: FeeRateDefaults;
  /** 클로브 성공보수 계산서를 마지막으로 가져온 시각(없으면 null). */
  feeInvoicesSyncedAt: string | null;
  onClose: () => void;
  onSave: (patch: TermsPatch, done: string) => Promise<boolean>;
  onToast: (message: string, tone?: "success" | "error" | "info") => void;
  /**
   * 보기 권한만 있는 직원(NO.764) — 값은 읽을 수 있게 칸을 끄고, 새 줄을 더하는 양식·저장 단추는 숨긴다.
   * 저장 통로는 서버 관리자 문에서 막히므로, 여기서도 save() 가 요청을 보내지 않는다.
   */
  readOnly?: boolean;
  /**
   * 파트너 화면(NO.919) — 끈 입력칸 대신 값만 글로 보여 주고, 내부 메모(귀책 근거·확정 메모·확정자·환불 요청 내용)와
   * 기업인증 계약 후보는 자리째 그리지 않는다. 그 값은 자료를 주는 서버도 비워 보낸다.
   */
  partnerView?: boolean;
}

const CHANNELS = ["전화", "카카오톡", "메일", "방문"];
const REFUND_RESULT_OPTIONS = REFUND_RESULTS.map((v) => ({ value: v, label: REFUND_RESULT_LABEL[v] }));
const EXEMPT_OPTIONS = REFUND_EXEMPT_CODES.map((v) => ({ value: v, label: REFUND_EXEMPT_LABEL[v] }));
const EVIDENCE_SOURCE_LABEL: Record<DashboardCustomer["certEvidence"][number]["source"], string> = {
  "cert-tab": "통합 DB 기업인증 탭",
  comment: "고객 카드 글",
};

function stageDate(o: OutcomeDto): string | null {
  const byStage: Record<OutcomeDto["stage"], string | null> = {
    applied: o.appliedAt,
    selected: o.selectedAt,
    guaranteed: o.guaranteedAt,
    received: o.receivedAt,
    failed: o.failedAt,
  };
  return byStage[o.stage];
}

function editionSourceText(customer: DashboardCustomer, judged: CustomerTerms): string {
  const { terms } = customer;
  if (terms.version > 0 && terms.editionSource === "signed-pdf") return `서명본 문구로 정함(${md(terms.signedAt)} 서명)`;
  if (terms.version > 0 && terms.editionSource === "manual") {
    // 판은 관리자가 골라도 기본 요율 표는 날짜로 고른다 — 판단 계산과 같은 입력·같은 함수로 그 날짜를 적는다.
    const basis = rateTableBasis(judged);
    if (!basis.date) return "관리자가 고름";
    return `관리자가 고름 · ${basis.from === "signed" ? "서명" : "계약"} ${md(basis.date)}(요율 표 기준)`;
  }
  if (effectiveEdition(customer).guessed) return "서명본이 없어 계약일로 추정 · 추정";
  if (!customer.contractDate) return "계약일이 없습니다";
  return customer.contractDate < EDITION_KNOWN_FROM ? "서명본 없음(3/13 이전 계약)" : "서명본 없음";
}

/** 파트너 화면의 요율 아래 작은 글 — rateFor 가 고르는 순서(합의 → 정산정보 → 기본)와 같다. */
function rateSourceText(terms: CustomerTerms, bucket: FeeBucket): string {
  if (typeof terms.feeRates?.[bucket] === "number") return "합의 요율";
  if (typeof terms.settlementRates?.[bucket] === "number") return "정산정보 요율";
  return "기본 요율";
}

function rateInputText(rates: TermsDto["feeRates"], bucket: FeeBucket): string {
  const v = rates[bucket];
  return typeof v === "number" ? String(v) : "";
}

function DrawerSection({
  icon: Icon,
  iconClass,
  title,
  hint,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  iconClass: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-wedly-inner border border-wedly-bd bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-wedly-bd/80 bg-wedly-bg-gray/75 px-4 py-2.5">
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${iconClass}`} aria-hidden="true">
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-wedly-sub font-semibold text-wedly-t1">
            {title}
            {hint && <span className="ml-1.5 text-wedly-hint font-normal text-wedly-t2">{hint}</span>}
          </h3>
        </div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

const miniTable = "w-full border-collapse text-wedly-sub";
const th = "border-b border-wedly-bd bg-wedly-bg-page/70 px-2.5 py-2 text-left font-semibold text-wedly-t2";
const td = "border-b border-wedly-bd/50 px-2.5 py-2 align-top text-wedly-t1";

export default function CustomerOutcomeDrawer({
  customer,
  terms,
  judgment: j,
  today,
  defaults,
  feeInvoicesSyncedAt,
  onClose,
  onSave,
  onToast,
  readOnly: readOnlyProp = false,
  partnerView = false,
}: Props) {
  const readOnly = readOnlyProp || partnerView;
  // 빈 글 칸 — 파트너는 승인 시안대로 흐린 글자 하나만 쓴다. 직원 화면은 검정이 이기는 지금 모양을 그대로 둔다.
  const emptyTd = partnerView
    ? `${td.replace("text-wedly-t1", "text-wedly-muted")} py-4 text-center break-keep`
    : `${td} py-4 text-center text-wedly-muted break-keep`;
  const saved = customer.terms;
  const edition = effectiveEdition(customer).edition;
  // 화면에 보이는 청구는 손 입력 + 클로브 계산서를 합친 것, 저장하는 것은 saved.feeClaims(손 입력 원본)뿐이다.
  const effectiveClaims = effectiveFeeClaimsOf(customer);
  const { claimed } = sumClaims(effectiveClaims);
  const { settlementPaid, totalPaid } = paidFeeSummaryOf(customer, defaults);
  const remainingFee = Math.max(0, j.successFee - totalPaid);
  // 환불이 끝난 계약에는 청구를 권하지 않는다 — 금액은 비워 두고, 필요하면 사람이 직접 적는다.
  const claimDefault = remainingFee && !claimed && j.code !== "refund-done" ? String(remainingFee) : "";
  // 귀책을 체크하면 판단이 바뀌는지 같은 판단 함수로 미리 계산한다 — 환불 완료·대상 아님·자료 없음은 귀책보다 먼저 정해진다.
  const faultChangesJudgment =
    judgeCustomer({ ...terms, faultChecked: true }, effectiveOutcomesOf(customer), today, defaults).code === "fault-hold";
  const [rateDraft, setRateDraft] = useState<Partial<Record<FeeBucket, string>>>({});
  const [claimDate, setClaimDate] = useState(today);
  const [claimAmount, setClaimAmount] = useState(claimDefault);
  const [faults, setFaults] = useState<string[]>(saved.faultReasons);
  const [faultMemo, setFaultMemo] = useState(saved.faultMemo);
  const [refundDate, setRefundDate] = useState(today);
  const [refundChannel, setRefundChannel] = useState(CHANNELS[0]);
  const [refundResult, setRefundResult] = useState<RefundResult>("");
  const [refundMemo, setRefundMemo] = useState("");
  const [exemptCode, setExemptCode] = useState<RefundExemptCode>(REFUND_EXEMPT_CODES[0]);
  const [exemptDate, setExemptDate] = useState("");
  const [exemptMemo, setExemptMemo] = useState("");
  const [busy, setBusy] = useState(false);

  // 다른 고객을 열거나 저장 뒤 새 값이 오면 입력칸을 저장값으로 다시 맞춘다 — 입력 중에는 덮어쓰지 않는다.
  const resetKey = `${customer.customerKey}:${saved.version}`;
  const [shownKey, setShownKey] = useState(resetKey);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setRateDraft({});
    setFaults(saved.faultReasons);
    setFaultMemo(saved.faultMemo);
    setClaimAmount(claimDefault);
    setExemptDate("");
    setExemptMemo("");
  }

  async function save(patch: TermsPatch, done: string): Promise<boolean> {
    if (readOnly) return false;
    setBusy(true);
    try {
      return await onSave(patch, done);
    } finally {
      setBusy(false);
    }
  }

  const usedBuckets: FeeBucket[] = edition === "v4" ? ["policy", "grant", "procurement"] : ["policy", "grant"];
  const visibleFaults = FAULT_REASONS.filter((f) => !(edition === "v1" && f.code === "ma"));
  const settlementLines = customer.legacySettlements;
  const laborLines = laborSettlementOutcomeLines(customer);
  const imported = customer.outcomes.some((o) => o.source === "settlement-import");

  async function commitRate(bucket: FeeBucket) {
    const raw = rateDraft[bucket];
    if (raw === undefined) return;
    const text = raw.trim();
    if (text === rateInputText(saved.feeRates, bucket)) return;
    const n = Number(text);
    if (text !== "" && (!Number.isFinite(n) || n < 0 || n > 100)) {
      onToast("요율은 0~100 사이 숫자로 넣어 주세요", "error");
      setRateDraft((d) => ({ ...d, [bucket]: undefined }));
      return;
    }
    const next: TermsDto["feeRates"] = { ...saved.feeRates };
    if (text === "") delete next[bucket];
    else next[bucket] = n;
    await save({ feeRates: next }, "요율을 바꿨습니다 — 성공보수를 다시 계산했습니다");
  }

  async function addClaim() {
    const amount = Number(claimAmount.replace(/[^0-9]/g, ""));
    if (!amount) {
      onToast("청구 금액을 넣어 주세요", "error");
      return;
    }
    // id 가 빈 줄은 서버가 새 id 를 붙인다.
    const claim: FeeClaim = { id: "", claimedAt: claimDate || null, amount, paidAt: null, paidAmount: null, memo: "" };
    if (await save({ feeClaims: [...saved.feeClaims, claim] }, "청구 기록을 남겼습니다")) setClaimAmount("");
  }

  async function markPaid(id: string) {
    const matched = effectiveClaims.find((one) => one.id === id);
    const list = saved.feeClaims.map((c) => {
      if (c.id !== id) return c;
      const full = c.amount ?? matched?.amount ?? c.paidAmount;
      return {
        ...c,
        ...(c.amount === null && matched?.amount != null ? { amount: matched.amount } : {}),
        ...(matched?.invoice && !c.invoiceId ? { invoiceId: matched.invoice.id } : {}),
        paidAt: today,
        paidAmount: full,
      };
    });
    await save({ feeClaims: list }, "받음으로 표시했습니다");
  }

  async function saveFault() {
    const reasons = faults.filter((code) => visibleFaults.some((f) => f.code === code));
    await save({ faultReasons: reasons, faultChecked: reasons.length > 0, faultMemo: faultMemo.trim() }, "귀책을 저장했습니다");
  }

  async function addRefund() {
    const request: RefundRequest = {
      id: "",
      requestedAt: refundDate || null,
      channel: refundChannel,
      memo: refundMemo.trim() || "(내용 없음)",
      result: refundResult,
      decidedAt: refundResult ? today : null,
    };
    if (await save({ refundRequests: [...saved.refundRequests, request] }, "환불 요청 기록을 남겼습니다")) setRefundMemo("");
  }

  async function changeRefundResult(id: string, result: RefundResult) {
    const list = saved.refundRequests.map((r) => (r.id === id ? { ...r, result, decidedAt: result ? today : null } : r));
    await save({ refundRequests: list }, "환불 처리 결과를 바꿨습니다");
  }

  // 새 확정 줄은 id·만든 사람·시각을 비워 보낸다 — 서버가 채운다.
  function addExempt(code: RefundExemptCode, date: string | null, memo: string): Promise<boolean> {
    const item: RefundExempt = { id: "", code, date, memo, createdAt: "", createdByName: "" };
    return save({ refundExempt: [...saved.refundExempt, item] }, "환불 대상 아님으로 확정했습니다");
  }

  async function addExemptFromForm() {
    const memo = exemptMemo.trim();
    if (exemptCode === "owner" && !memo) {
      onToast("대표 확정은 메모를 적어야 합니다", "error");
      return;
    }
    if (await addExempt(exemptCode, exemptDate || null, memo)) {
      setExemptDate("");
      setExemptMemo("");
    }
  }

  // 근거 목록(사람이 이미 푼 근거는 뺀다)에서 가장 이른 날짜를 계약일로 삼는다.
  async function confirmCertContract() {
    const date = eligibleCertEvidence(customer).map((e) => e.date).filter((d): d is string => d !== null).sort()[0] ?? null;
    await addExempt("cert-contract", date, "");
  }

  async function releaseExempt(id: string) {
    await save({ refundExempt: saved.refundExempt.filter((x) => x.id !== id) }, "환불 대상 아님 확정을 풀었습니다");
  }

  const certCandidate = !partnerView && certReviewNeeded(customer, j);
  const checkedFaults = visibleFaults.filter((f) => saved.faultReasons.includes(f.code));
  const daysText = j.daysLeft == null ? "" : j.daysLeft > 0 ? ` (${j.daysLeft}일 남음)` : ` (${Math.abs(j.daysLeft)}일 지남)`;

  return (
    <SidePanel
      open
      onClose={onClose}
      title={customer.companyName}
      description={[customer.consultant, customer.consultTeam].filter(Boolean).join(" · ")}
      widthClass="sm:max-w-xl"
      manageFocus={partnerView}
      slide={partnerView}
      closeLabel={partnerView ? "옆 창 닫기" : undefined}
      closeIcon={partnerView ? <IoClose className="h-[18px] w-[18px]" /> : undefined}
      closeClassName={partnerView ? "text-wedly-t2" : undefined}
    >
      <div className="space-y-4 px-1 pb-4">
        {/* 리드 요약 층: 판단 결과 + 핵심 숫자 3종을 먼저 격리해 보여 준다 */}
        <div className="rounded-wedly-inner border border-wedly-bd/80 bg-wedly-bg-gray p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={JUDGMENT_TONE[j.code]}>{j.label}</Chip>
            {customer.dbSource && <Chip tone="gray">DB {customer.dbSource}</Chip>}
            {customer.salesOwner && <Chip tone="gray">영업 {customer.salesOwner}</Chip>}
          </div>
          {/* 표의 판단 근거·세부 내용 칸과 같은 판단 결과를 그대로 보여 준다(NO.918). */}
          <div className="mt-2">
            <JudgmentChips judgment={j} />
          </div>
          <div className="mt-2 text-wedly-sub text-wedly-t2">
            <JudgmentDetails judgment={j} />
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="min-w-0 rounded-xl border border-wedly-bd/60 bg-white px-3 py-2">
              <dt className="text-wedly-label text-wedly-muted">계약금</dt>
              <dd className="mt-0.5 text-wedly-sub font-bold tabular-nums text-wedly-t1">{formatWon(customer.contractFee)}</dd>
            </div>
            <div className="min-w-0 rounded-xl border border-wedly-bd/60 bg-white px-3 py-2">
              <dt className="text-wedly-label text-wedly-muted">성과금액</dt>
              <dd className="mt-0.5 text-wedly-sub font-bold tabular-nums text-wedly-accent-ink">{formatWon(j.perfTotal)}</dd>
            </div>
            <div className="min-w-0 rounded-xl border border-wedly-bd/60 bg-white px-3 py-2">
              <dt className="text-wedly-label text-wedly-muted">성공보수</dt>
              <dd className="mt-0.5 text-wedly-sub font-bold tabular-nums text-wedly-t1">{formatWon(j.successFee)}</dd>
            </div>
          </dl>
        </div>

        <DrawerSection icon={IoDocumentText} iconClass="bg-wedly-bg-blue text-wedly-accent-ink" title="계약">
          <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-wedly-sub">
            <dt className="text-wedly-t2">DB 구분</dt>
            <dd className="font-medium text-wedly-t1">{customer.dbSource || "—"}</dd>
            <dt className="text-wedly-t2">영업담당</dt>
            <dd className="font-medium text-wedly-t1">{customer.salesOwner || "—"}</dd>
            <dt className="text-wedly-t2">계약일</dt>
            <dd className="tabular-nums text-wedly-t1">
              {customer.contractDate ?? "—"}{" "}
              {customer.extraContract && <Chip tone="gray">추가 계약 있음 — 첫 계약 기준</Chip>}
            </dd>
            <dt className="text-wedly-t2">1년 끝</dt>
            <dd className="tabular-nums text-wedly-t1">
              {j.yearEnd ?? "—"}
              {daysText}
            </dd>
            <dt className="text-wedly-t2">계약금</dt>
            <dd className="tabular-nums font-medium text-wedly-t1">{formatWon(customer.contractFee)}</dd>
            <dt className="text-wedly-t2">계약서 판</dt>
            <dd className={`flex flex-wrap items-center ${partnerView ? "gap-1" : "gap-2"}`}>
              {partnerView ? (
                <span className="font-medium text-wedly-t1">{EDITION_LABEL[edition]}</span>
              ) : (
                <CustomSelect
                  aria-label="계약서 판"
                  controlClassName={selectControlClass}
                  value={edition}
                  disabled={busy || readOnly}
                  onChange={(value) =>
                    void save({ edition: value as ContractEdition }, "계약서 판을 바꿨습니다 — 판단을 다시 계산했습니다")
                  }
                  options={CONTRACT_EDITIONS.map((v) => ({ value: v, label: EDITION_LABEL[v] }))}
                />
              )}
              <span className="text-wedly-hint text-wedly-muted">{editionSourceText(customer, terms)}</span>
            </dd>
          </dl>
        </DrawerSection>

        <DrawerSection
          icon={IoTrophy}
          iconClass="bg-wedly-bg-blue text-wedly-accent-ink"
          title="성과 내역"
          hint={readOnly ? undefined : "— 고치기는 상세창 「성과」 탭에서"}
        >
          <div className="overflow-x-auto rounded-lg border border-wedly-bd/80">
            <table className={miniTable}>
              <thead className="text-wedly-tablehead">
                <tr>
                  <th className={th}>종류·정책명</th>
                  <th className={th}>단계</th>
                  <th className={`${th} text-right`}>금액</th>
                  <th className={th}>판단에</th>
                </tr>
              </thead>
              <tbody>
                {customer.outcomes.length === 0 && laborLines.length === 0 && (
                  <tr>
                    <td colSpan={4} className={emptyTd}>
                      {readOnly ? "성과 줄이 없습니다." : "성과 줄이 없습니다. 통합 상세창 「성과」 탭이나 고용지원금 정산정보에서 추가할 수 있습니다."}
                    </td>
                  </tr>
                )}
                {customer.outcomes.map((o) => {
                  const status = lineStatus(terms, o);
                  return (
                    <tr key={o.id}>
                      <td className={`${td} break-keep`}>
                        <span className="font-medium text-wedly-t1">{KIND_LABEL[o.kind]}</span>
                        {o.policyName && <div className="text-wedly-hint text-wedly-muted">{o.policyName}</div>}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {STAGE_LABEL[o.stage]} <span className="tabular-nums text-wedly-muted">{md(stageDate(o))}</span>
                      </td>
                      <td className={`${td} whitespace-nowrap text-right font-medium tabular-nums`}>
                        {o.kind === "cert" ? "—" : formatWon(o.amount)}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        <Chip tone={LINE_STATUS_TONE[status]}>{LINE_STATUS_LABEL[status]}</Chip>
                      </td>
                    </tr>
                  );
                })}
                {laborLines.map((item) => {
                  const status = lineStatus(terms, item);
                  const s = item.labor;
                  return (
                    <tr key={`labor-${s.tierId}`}>
                      <td className={`${td} break-keep`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-wedly-t1">고용지원금</span>
                          <Chip tone="gray">고용지원금 정산정보</Chip>
                        </div>
                        <div className="mt-0.5 text-wedly-hint text-wedly-muted">
                          {[
                            s.label,
                            s.successFee !== null ? `성공보수 ${formatWon(s.successFee)}` : "",
                            s.feePaidAt ? `수금일 ${s.feePaidAt}` : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {STAGE_LABEL[item.stage]} <span className="tabular-nums text-wedly-muted">{md(s.receivedAt)}</span>
                      </td>
                      <td className={`${td} whitespace-nowrap text-right font-medium tabular-nums`}>{formatWon(s.amount)}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        <Chip tone={LINE_STATUS_TONE[status]}>{LINE_STATUS_LABEL[status]}</Chip>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {settlementLines.length > 0 && (
            <p className="mt-3 rounded-xl border border-wedly-bd/60 bg-wedly-bg-gray px-3 py-2 text-wedly-hint text-wedly-t2 break-keep">
              기존 정산정보(읽기 전용) — 정산정보 {settlementLines.length}줄:{" "}
              {settlementLines
                .map((s) =>
                  [
                    `${s.label} 총액 ${formatWon(s.amount)}`,
                    s.rate !== null ? `성공보수 수수료율 ${s.rate}%` : "",
                    s.receivedAt ? `수령일 ${s.receivedAt}` : "",
                    s.feePaidAt ? `수금일 ${s.feePaidAt}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .join(" / ")}
              {imported && !partnerView ? " → 「성과」 탭에 확인 필요 후보로 들어가 있습니다." : ""}
            </p>
          )}
        </DrawerSection>

        <DrawerSection
          icon={IoOptions}
          iconClass="bg-wedly-bg-gray text-wedly-t2"
          title="성공보수 요율"
          hint={
            partnerView
              ? "— 합의한 값이 있으면 그 값, 없으면 기본 요율"
              : readOnly
                ? "— 이 고객과 따로 합의한 값. 비어 있으면 기본 요율"
                : "— 이 고객과 따로 합의한 값만 넣으세요. 비우면 기본 요율"
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {usedBuckets.map((b) => {
              if (partnerView) {
                return (
                  <div key={b} className="rounded-xl border border-wedly-bd/60 px-3 py-2">
                    <p className="text-wedly-hint font-medium text-wedly-t2">{BUCKET_LABEL[b]}</p>
                    <p className="mt-0.5 text-wedly-value font-bold tabular-nums text-wedly-t1">{rateFor(terms, b, defaults)}%</p>
                    <p className="text-wedly-hint text-wedly-muted">{rateSourceText(terms, b)}</p>
                  </div>
                );
              }
              const fallback = rateFor({ ...terms, feeRates: {} }, b, defaults);
              const fromSettlement = typeof terms.settlementRates?.[b] === "number";
              return (
                <label key={b} className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  {BUCKET_LABEL[b]}
                  <span className="flex items-center gap-1.5 text-wedly-sub font-normal text-wedly-t1">
                    <input
                      inputMode="decimal"
                      className={`${inputClass} w-20 tabular-nums`}
                      value={rateDraft[b] ?? rateInputText(saved.feeRates, b)}
                      placeholder={`${fromSettlement ? "정산정보" : "기본"} ${fallback}`}
                      disabled={busy || readOnly}
                      onChange={(e) => setRateDraft((d) => ({ ...d, [b]: e.target.value }))}
                      onBlur={() => void commitRate(b)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      }}
                    />
                    %
                  </span>
                </label>
              );
            })}
          </div>
        </DrawerSection>

        <DrawerSection icon={IoCard} iconClass="bg-wedly-bg-blue text-wedly-accent-ink" title="성공보수 청구 기록">
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 rounded-xl bg-wedly-bg-page/70 p-3 text-wedly-sub">
            <dt className="text-wedly-t2">계산한 성공보수</dt>
            <dd className="tabular-nums">
              <b className="font-semibold text-wedly-t1">{formatWon(j.successFee)}</b>{" "}
              <span className="text-wedly-t2">(부가세 별도)</span>
            </dd>
            <dt className="text-wedly-t2">청구 · 받음</dt>
            <dd className="tabular-nums text-wedly-t1">
              {formatWon(claimed)} 청구 · <b className="font-semibold text-wedly-accent-ink">{formatWon(totalPaid)} 받음</b>
              {settlementPaid > 0 && (
                <span className="ml-1 text-wedly-hint text-wedly-t2">(정산정보 수금 {formatWon(settlementPaid)} 포함)</span>
              )}
            </dd>
          </dl>
          <div className="mt-3 overflow-x-auto rounded-lg border border-wedly-bd/80">
            <table className={miniTable}>
              <thead className="text-wedly-tablehead">
                <tr>
                  <th className={th}>청구일</th>
                  <th className={`${th} text-right`}>청구 금액</th>
                  <th className={th}>받은 날</th>
                  <th className={`${th} text-right`}>받은 금액</th>
                  <th className={th}>
                    <span className="sr-only">{partnerView ? "구분" : "구분·받음 표시"}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {effectiveClaims.length === 0 && (
                  <tr>
                    <td colSpan={5} className={emptyTd}>
                      {readOnly ? "청구 기록이 없습니다." : "청구 기록이 없습니다. 아래에서 새 청구 기록을 추가해 주세요."}
                    </td>
                  </tr>
                )}
                {effectiveClaims.map((c) => (
                  <tr key={c.id}>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{c.claimedAt ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap text-right tabular-nums`}>{formatWon(c.amount)}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{c.paidAt ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap text-right tabular-nums`}>{c.paidAmount ? formatWon(c.paidAmount) : "—"}</td>
                    <td className={td}>
                      {c.source === "clobe" && <Chip tone="gray">클로브</Chip>}
                      {c.filledFromInvoice && <Chip tone="blue">클로브 입금 반영</Chip>}
                      {!readOnly && c.source === "manual" && (!c.paidAt || (c.filledFromInvoice && (c.paidAmount ?? 0) < (c.amount ?? 0))) && (
                        <button type="button" className={buttonClass} disabled={busy} onClick={() => void markPaid(c.id)}>
                          받음 표시
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-wedly-hint text-wedly-muted break-keep">
            클로브 계산서 마지막 반영: {feeInvoicesSyncedAt ? formatSeoulMinute(feeInvoicesSyncedAt) : "아직 가져오지 않았습니다"}
          </p>
          {!readOnly && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="청구일"
                className={inputClass}
                value={claimDate}
                onChange={(e) => setClaimDate(e.target.value)}
              />
              <input
                inputMode="numeric"
                aria-label="청구 금액"
                placeholder="청구 금액(원)"
                className={`${inputClass} w-36 tabular-nums`}
                value={claimAmount}
                onChange={(e) => setClaimAmount(e.target.value)}
              />
              <button type="button" className={buttonClass} disabled={busy} onClick={() => void addClaim()}>
                청구 기록 추가
              </button>
            </div>
          )}
        </DrawerSection>

        <DrawerSection icon={IoShieldCheckmark} iconClass="bg-wedly-bg-yellow text-wedly-t1" title="고객 귀책(제5조 3항)">
          {partnerView ? (
            checkedFaults.length === 0 ? (
              <p className="text-wedly-sub text-wedly-muted break-keep">체크된 귀책 없음</p>
            ) : (
              <ul className="divide-y divide-wedly-bd/50">
                {checkedFaults.map((f) => (
                  <li key={f.code} className="flex items-start gap-2 py-2 text-wedly-sub text-wedly-t1 first:pt-0 last:pb-0">
                    <span className="mt-px inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-wedly-accent text-white" aria-hidden="true">
                      <IoCheckmark className="h-3 w-3" />
                    </span>
                    <span className="break-keep">{f.label}</span>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <>
              <div className="divide-y divide-wedly-bd/50">
                {visibleFaults.map((f) => (
                  <label
                    key={f.code}
                    className={`flex items-start gap-2.5 py-2 text-wedly-sub text-wedly-t1 first:pt-0 last:pb-0 ${readOnly ? "cursor-default" : "cursor-pointer"}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={faults.includes(f.code)}
                      disabled={readOnly}
                      onChange={(e) =>
                        setFaults((list) => (e.target.checked ? [...list, f.code] : list.filter((c) => c !== f.code)))
                      }
                    />
                    <span className="break-keep">{f.label}</span>
                  </label>
                ))}
              </div>
              <label className="mt-3 flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                근거 메모
                <textarea
                  rows={2}
                  className="rounded-wedly-input border border-wedly-bd bg-white px-3 py-2 text-wedly-sub font-normal text-wedly-t1 placeholder:text-wedly-muted focus:border-transparent focus:outline-none focus:ring-2 focus:ring-wedly-accent"
                  placeholder="언제 무엇으로 확인했는지"
                  value={faultMemo}
                  maxLength={2000}
                  disabled={readOnly}
                  onChange={(e) => setFaultMemo(e.target.value)}
                />
              </label>
            </>
          )}
          {!readOnly && (
            <div className="mt-3 flex items-center gap-2">
              <span className="text-wedly-hint text-wedly-muted break-keep">
                {faultChangesJudgment
                  ? "하나라도 체크하면 「판단 보류(고객 귀책)」가 됩니다."
                  : `귀책을 체크해도 지금 판단(${j.label})은 바뀌지 않습니다.`}
              </span>
              <span className="flex-1" />
              <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => void saveFault()}>
                귀책 저장
              </button>
            </div>
          )}
        </DrawerSection>

        <DrawerSection
          icon={IoBan}
          iconClass="bg-wedly-bg-blue text-wedly-accent-ink"
          title="환불 대상 아님 확정"
          hint="— 1년 안 성과로 환불을 따질 수 없는 계약"
        >
          {certCandidate && (
            <div className="mb-3 rounded-xl border border-wedly-bd/60 bg-wedly-bg-gray px-3 py-2.5">
              <p className="text-wedly-sub font-medium text-wedly-t1 break-keep">
                {readOnly ? "기업인증제도 계약으로 보이는 기록이 있습니다." : "기업인증제도 계약으로 보이는 기록이 있습니다. 확인하고 확정해 주세요."}
              </p>
              <ul className="mt-1.5 space-y-1 text-wedly-hint text-wedly-t2">
                {eligibleCertEvidence(customer).map((e, i) => (
                  <li key={i} className="break-keep">
                    <span className="font-medium text-wedly-t1">{EVIDENCE_SOURCE_LABEL[e.source]}</span>
                    {e.date && <span className="ml-1.5 tabular-nums">{e.date}</span>}
                    {e.author && <span className="ml-1.5">{e.author}</span>}
                    <div>{e.text}</div>
                  </li>
                ))}
              </ul>
              {!readOnly && (
                <div className="mt-2.5 flex justify-end">
                  <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => void confirmCertContract()}>
                    기업인증제도 계약으로 확정
                  </button>
                </div>
              )}
            </div>
          )}
          {readOnly && !certCandidate && saved.refundExempt.length === 0 && (
            <p className="text-wedly-sub text-wedly-muted break-keep">{partnerView ? "확정된 기록이 없습니다." : "확정 기록이 없습니다."}</p>
          )}
          {saved.refundExempt.length > 0 && (
            <ul className={`${readOnly ? "" : "mb-3 "}divide-y divide-wedly-bd/50 rounded-lg border border-wedly-bd/80 px-3`}>
              {saved.refundExempt.map((x) => (
                <li key={x.id} className="flex items-start gap-3 py-2.5 text-wedly-sub">
                  <div className="min-w-0 flex-1 break-keep">
                    <span className="font-medium text-wedly-t1">{REFUND_EXEMPT_LABEL[x.code]}</span>
                    {!partnerView && x.auto && (
                      <span className="ml-1.5">
                        <Chip tone="blue">자동 확정</Chip>
                      </span>
                    )}
                    {x.date && (
                      <span className="ml-1.5 tabular-nums text-wedly-t2">{partnerView ? `기준일 ${x.date}` : x.date}</span>
                    )}
                    {!partnerView && x.memo && <div className="text-wedly-hint text-wedly-t2">{x.memo}</div>}
                    {!partnerView && x.auto && (
                      <ul className="space-y-1 text-wedly-hint text-wedly-t2">
                        {certAutoBasisList(x.auto, customer.certEvidence).map((e, i) => (
                          <li key={i}>
                            근거 · {EVIDENCE_SOURCE_LABEL[e.source]}
                            {e.author && ` · ${e.author}`}
                            {e.date && <span className="tabular-nums">{` · ${e.date}`}</span>}
                            <div>{e.text}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                    {!partnerView && (
                      <div className="text-wedly-hint text-wedly-muted">
                        {[x.auto ? "" : x.createdByName, formatSeoulMinute(x.createdAt)].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                  {!readOnly && (
                    <button type="button" className={buttonClass} disabled={busy} onClick={() => void releaseExempt(x.id)}>
                      확정 풀기
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  사유
                  <CustomSelect
                    aria-label="환불 대상 아님 사유"
                    controlClassName={selectControlClass}
                    value={exemptCode}
                    onChange={(value) => setExemptCode(value as RefundExemptCode)}
                    options={EXEMPT_OPTIONS}
                  />
                </label>
                <label className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  기준일(계약일·수령일)
                  <input
                    type="date"
                    aria-label="확정 기준일"
                    className={inputClass}
                    value={exemptDate}
                    onChange={(e) => setExemptDate(e.target.value)}
                  />
                </label>
              </div>
              <label className="mt-2.5 flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                메모
                <input
                  aria-label="확정 메모"
                  className={inputClass}
                  placeholder="누가 무엇으로 확인했는지 (대표 확정은 꼭 적어 주세요)"
                  value={exemptMemo}
                  maxLength={2000}
                  onChange={(e) => setExemptMemo(e.target.value)}
                />
              </label>
              <div className="mt-3 flex items-center gap-2">
                <span className="text-wedly-hint text-wedly-muted break-keep">확정하면 환불 판단에서 「환불 대상 아님」이 됩니다. 환불이 끝난 고객은 환불 완료가 먼저입니다.</span>
                <span className="flex-1" />
                <button type="button" className={buttonClass} disabled={busy} onClick={() => void addExemptFromForm()}>
                  환불 대상 아님으로 확정
                </button>
              </div>
            </>
          )}
        </DrawerSection>

        <DrawerSection icon={IoReturnUpBack} iconClass="bg-wedly-bg-purple text-wedly-purple-ink" title="환불 요청 이력">
          <div className="overflow-x-auto rounded-lg border border-wedly-bd/80">
            <table className={miniTable}>
              <thead className="text-wedly-tablehead">
                <tr>
                  <th className={th}>요청일</th>
                  <th className={th}>경로</th>
                  {!partnerView && <th className={th}>내용</th>}
                  <th className={th}>결과</th>
                </tr>
              </thead>
              <tbody>
                {saved.refundRequests.length === 0 && (
                  <tr>
                    <td colSpan={partnerView ? 3 : 4} className={emptyTd}>
                      {readOnly ? "환불 요청이 없습니다." : "환불 요청이 없습니다. 요청이 들어오면 아래에서 날짜·경로·결과를 남겨 주세요."}
                    </td>
                  </tr>
                )}
                {saved.refundRequests.map((r) => (
                  <tr key={r.id}>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{r.requestedAt ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>{r.channel}</td>
                    {!partnerView && <td className={`${td} break-keep`}>{r.memo}</td>}
                    {partnerView ? (
                      <td className={`${td} whitespace-nowrap font-medium`}>{REFUND_RESULT_LABEL[r.result]}</td>
                    ) : (
                      <td className={td}>
                        <CustomSelect
                          aria-label="환불 처리 결과"
                          controlClassName={selectControlClass}
                          value={r.result}
                          disabled={busy || readOnly}
                          onChange={(value) => void changeRefundResult(r.id, value as RefundResult)}
                          options={REFUND_RESULT_OPTIONS}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(customer.legacyRefunds.length > 0 || customer.refundRecorded) && (
            <p className="mt-3 rounded-xl border border-wedly-bd/60 bg-wedly-bg-gray px-3 py-2 text-wedly-hint text-wedly-t2 break-keep">
              기존 환불정보(읽기 전용) —{" "}
              {customer.legacyRefunds.length
                ? customer.legacyRefunds
                    .map((r) => [r.refundedAt, r.amount !== null ? formatWon(r.amount) : ""].filter(Boolean).join(" "))
                    .join(" · ")
                : "진행상태에 환불·계약취하가 적혀 있습니다"}
            </p>
          )}
          {!readOnly && (
            <>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  요청일
                  <input type="date" className={inputClass} value={refundDate} onChange={(e) => setRefundDate(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  경로
                  <CustomSelect
                    aria-label="환불 요청 경로"
                    controlClassName={selectControlClass}
                    value={refundChannel}
                    onChange={setRefundChannel}
                    options={CHANNELS.map((c) => ({ value: c, label: c }))}
                  />
                </label>
                <label className="flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                  결과
                  <CustomSelect
                    aria-label="환불 요청 결과"
                    controlClassName={selectControlClass}
                    value={refundResult}
                    onChange={(value) => setRefundResult(value as RefundResult)}
                    options={REFUND_RESULT_OPTIONS}
                  />
                </label>
              </div>
              <label className="mt-2.5 flex flex-col gap-1 text-wedly-hint font-medium text-wedly-t2">
                내용
                <input
                  className={inputClass}
                  placeholder="예: 1년 끝나 환불 요청(제5조 2항)"
                  value={refundMemo}
                  maxLength={2000}
                  onChange={(e) => setRefundMemo(e.target.value)}
                />
              </label>
              <div className="mt-3 flex justify-end">
                <button type="button" className={buttonClass} disabled={busy} onClick={() => void addRefund()}>
                  환불 요청 기록 추가
                </button>
              </div>
            </>
          )}
        </DrawerSection>
      </div>
    </SidePanel>
  );
}
