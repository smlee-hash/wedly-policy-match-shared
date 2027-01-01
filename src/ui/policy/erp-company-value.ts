// 「조건 대조」 줄의 「이 업체: 값」 — 조건마다 판정이 견준 업체 값을 사람이 읽는 글로 바꾼다(PM14).
// 판정 글(note)은 맞음이면 비어 있고 안 맞음이면 조건 쪽 말이라, 그것만 보이면 값을 아는데도 「모름」으로 읽힌다.
import { decidedByDeclaredScale, scaleBasisOf } from "../../engine/company-scale";
import { GENERIC_BUSINESS_ORG } from "../../engine/eligibility-review";
import { corporationOf, type BusinessProfile } from "../../engine/match-engine";
import { ORG_TYPE_NAMES, profileOrgTypes } from "../../engine/target-org";
import type { ConditionRow } from "./detail-structured";
import { conditionToProfileField, fieldDisplayValue, type ErpProfileFieldKey } from "./erp-three-pane-logic";
import { formatCount, manwonToKorean } from "./profile-field-format";

/** 대상 이름이 적힌 조건(규모·대상 유형)은 이름과 판정에 따라 본 칸이 다르다. */
type RowTarget = Pick<ConditionRow, "values" | "verdict" | "machineOff">;

const isNumber = (n: number | undefined): n is number => typeof n === "number" && Number.isFinite(n);
const joined = (parts: readonly (string | null)[]): string | null => parts.filter(Boolean).join(" · ") || null;

/** 만원 아래를 줄여 적으면 「약」을 붙인다 — 조건 경계(20억)에서 글과 판정이 어긋나 보이지 않게. */
function revenueText(krw: number): string {
  return `${krw % 10_000 === 0 ? "" : "약 "}${manwonToKorean(Math.round(krw / 10_000))}`;
}

/** 규모 이름을 가른 칸들의 값 — 직원 수·매출은 무엇인지 이름을 붙인다. 업종은 둘 중 하나가 있을 때만 근거가 된다. */
function scaleBasisText(p: BusinessProfile, values: readonly string[], now: Date): string | null {
  const fields = scaleBasisOf(values, p, now);
  const hasSize = fields.some((f) => (f === "employees" || f === "revenue") && profileFieldText(p, f));
  return joined(fields.map((f) => {
    const text = profileFieldText(p, f);
    if (!text || (f === "industry" && !hasSize)) return null;
    return f === "employees" ? `직원 ${text}` : f === "revenue" ? `작년 매출 ${text}` : text;
  }));
}

function targetOrgValue(p: BusinessProfile, { values = [], verdict, machineOff }: RowTarget, now: Date): string | null {
  const org = (p.orgTypes ?? []).join("·") || null;
  const knownOrg = values.length > 0 && values.every((v) => ORG_TYPE_NAMES.has(v)) && profileOrgTypes(p.orgTypes).length > 0;
  if (knownOrg && !machineOff) return org;
  if (verdict === "pass" && values.some((v) => GENERIC_BUSINESS_ORG.test(v.trim()))) return "업체면 모두 해당";
  const basis = scaleBasisText(p, values, now);
  // 아직 못 가린 줄은 사람이 견줄 기업 형태도 함께 보인다.
  return verdict === "unknown" ? joined([basis, org]) : basis ?? (knownOrg ? org : null);
}

function profileFieldText(p: BusinessProfile, field: ErpProfileFieldKey): string | null {
  const text = fieldDisplayValue(p, field).trim();
  switch (field) {
    case "founded": return text ? `${text} 설립` : null;
    case "revenue": return isNumber(p.lastYearRevenueKrw) ? revenueText(p.lastYearRevenueKrw) : null;
    case "employees": return text ? `${formatCount(text)}명` : null;
    case "tax": return text ? (text === "yes" ? "체납 있음" : "체납 없음") : null;
    case "patent": return text === "0" ? "없음" : text ? `${text}건` : p.hasPatent ? "있음" : null;
    case "loan":
      if (isNumber(p.existingLoanBalanceManwon) && p.existingLoanBalanceManwon > 0) return manwonToKorean(p.existingLoanBalanceManwon);
      return text === "0" ? "없음" : p.hasExistingLoan ? "있음" : null;
    case "nice": {
      const kcb = fieldDisplayValue(p, "kcb");
      // 두 점수 칸이 비고 옛 점수 하나만 있으면 어느 회사 점수인지 모르니 이름을 붙이지 않는다.
      if (!kcb && p.creditScoreNice === undefined) return text ? `${text}점` : null;
      return joined([text ? `NICE ${text}점` : "", kcb ? `KCB ${kcb}점` : ""]);
    }
    case "corp": {
      const corp = corporationOf(p);
      return corp === null ? null : corp ? "법인" : "개인사업자";
    }
    default: return text || null;
  }
}

/** 조건이 견준 업체 값. 비어 있거나(모름) 한 칸으로 말할 수 없는 조건이면 null. */
export function companyValueOf(p: BusinessProfile, key: ConditionRow["key"], target?: RowTarget, now = new Date()): string | null {
  if (!key) return null;
  const row: RowTarget = target ?? { verdict: "unknown" };
  if (key === "targetOrg") return targetOrgValue(p, row, now);
  if (key === "companyScale") {
    const declared = p.companyScale?.trim();
    // 기계 대조가 꺼진 줄은 적어 둔 규모가 있으면 직원 수·매출을 보지 않고 사람 확인으로 남는다.
    if (declared && (row.machineOff || decidedByDeclaredScale(row.values ?? [], p, now))) return declared;
    return scaleBasisText(p, row.values ?? [], now);
  }
  const field = conditionToProfileField(key);
  return field ? profileFieldText(p, field) : null;
}

/** 「이 업체: 」 뒤에 올 글 — 값(모르면 「모름」) 뒤에 판정 까닭을 잇는다. 「…미입력」은 「모름」과 같은 말이라 뺀다. */
export function companyValueLine(row: ConditionRow, p: BusinessProfile, now = new Date()): string {
  const reason = row.evidence.trim();
  const value = companyValueOf(p, row.key, row, now);
  if (value) return reason ? `${value} · ${reason}` : value;
  // AI 에서만 온 줄은 무엇이 비었는지가 판정 글에만 있다.
  if (!row.key) return reason || "모름";
  // 한 칸으로 말할 수 없는 조건(채무·기존 보증)은 판정 글이 곧 업체 이야기다.
  const hasField = row.key === "targetOrg" || conditionToProfileField(row.key) !== null;
  if (!hasField || row.verdict !== "unknown") return !reason || /^[^·—]*미입력$/.test(reason) ? "모름" : reason;
  const rest = reason.replace(/^[^·—]*미입력\s*(?:[·—]\s*|$)/, "");
  return rest ? `모름 · ${rest}` : "모름";
}
