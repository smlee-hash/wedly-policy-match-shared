// ERP 3칸 업체 조건의 순수 규칙 — 숨은 고객 필드 정리, 업체별 delta 초안 병합, 15칸 입력 검증 및 구형 플래그 표시.
import { isCorporationByBizno, type BusinessProfile } from "../../engine/match-engine";
import { CERT_TYPE_NAMES, deriveProfileFlags, readRegionFromAddress } from "../../engine/profile-derive";
import type { DocumentFieldKey } from "../../documents/types";
import { maskBizno } from "./profile-field-format";

export type ErpProfileFieldKey =
  | "name" | "bizno" | "corp" | "industry" | "address" | "founded"
  | "revenue" | "employees" | "scale" | "tax" | "cert" | "patent" | "loan" | "nice" | "kcb";

export type FieldSetResult =
  | { ok: true; next: BusinessProfile }
  | { ok: false; error: string };

const CERT_AS_ORG_TYPE = ["여성기업", "사회적기업"] as const;

export const ERP_FIELD_TO_DOC_KEYS: Partial<Record<ErpProfileFieldKey, readonly DocumentFieldKey[]>> = {
  bizno: ["bizno"],
  corp: ["isCorporation"],
  industry: ["industry"],
  address: ["businessAddress", "region", "regionSigungu"],
  founded: ["foundedDate"],
  revenue: ["lastYearRevenueKrw"],
  employees: ["employeeCount"],
  scale: ["companyScale"],
  tax: ["taxDelinquent"],
  cert: ["certTypes", "hasCert"],
  patent: ["patentCount", "hasPatent"],
};

const ERP_FIELD_PROFILE_KEYS: Record<ErpProfileFieldKey, readonly (keyof BusinessProfile)[]> = {
  name: ["companyName"],
  bizno: ["bizno", "isCorporation"],
  corp: ["isCorporation"],
  industry: ["industry"],
  address: ["businessAddress", "region", "regionSigungu"],
  founded: ["foundedDate"],
  revenue: ["lastYearRevenueKrw"],
  employees: ["employeeCount"],
  scale: ["companyScale"],
  tax: ["taxDelinquent"],
  cert: ["certTypes", "hasCert", "orgTypes"],
  patent: ["patentCount", "hasPatent"],
  loan: ["existingLoanBalanceManwon", "hasExistingLoan"],
  nice: ["creditScoreNice", "creditScore"],
  kcb: ["creditScoreKcb", "creditScore"],
};

export interface ErpCompanyDraft {
  /** 사용자가 이 업체에서 직접 채우거나 수정한 프로필 키의 delta 값 */
  patch: Partial<BusinessProfile>;
  /** 사용자가 이 업체에서 「지우기」한 15칸 열쇠 목록 */
  cleared: ErpProfileFieldKey[];
  /** 사용자가 이 업체에서 직접 손댄 DocumentFieldKey 목록(서류 채우기 시 덮어쓰기 보호) */
  manualFields: DocumentFieldKey[];
}

export function emptyCompanyDraft(): ErpCompanyDraft {
  return { patch: {}, cleared: [], manualFields: [] };
}

/** 10자리 사업자번호 숫자만 추출(10자리가 아니면 빈 문자열). */
export function digits10Of(bizno: string | undefined): string {
  const d = (bizno ?? "").replace(/\D/g, "");
  return d.length === 10 ? d : "";
}

/** 서버가 채워 준 고객 귀속 숨은 대출·연체·폐업 필드가 하나라도 남아 있는지 확인한다. */
export function hasCustomerHiddenFields(p: BusinessProfile): boolean {
  return (
    p.loanUses !== undefined ||
    p.loanUsesComplete !== undefined ||
    p.loanDelinquentDays !== undefined ||
    p.delinquentLenders !== undefined ||
    p.closedOrLongSuspended !== undefined ||
    p.closedDate !== undefined
  );
}

/** 서버가 채워 준 고객 귀속 숨은 대출·연체·폐업 필드를 제거한다. */
export function stripCustomerHiddenFields(p: BusinessProfile): BusinessProfile {
  const next: BusinessProfile = { ...p };
  delete next.loanUses;
  delete next.loanUsesComplete;
  delete next.loanDelinquentDays;
  delete next.delinquentLenders;
  delete next.closedOrLongSuspended;
  delete next.closedDate;
  return next;
}

/** 기존 대출 없음(0원) 설정 시 앞선 대출·연체 숨은 기록이 남지 않도록 정리한다. */
export function stripLoanHiddenFields(p: BusinessProfile): BusinessProfile {
  const next: BusinessProfile = { ...p };
  delete next.loanUses;
  delete next.loanUsesComplete;
  delete next.loanDelinquentDays;
  delete next.delinquentLenders;
  return next;
}

const numOf = (v: string): number | undefined => {
  const t = v.replace(/[,\s]/g, "");
  if (!t || !/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

const creditOf = (v: string): number | undefined => {
  const n = numOf(v);
  return n !== undefined && n >= 300 && n <= 1000 ? Math.round(n) : undefined;
};

const isValidIsoDate = (v: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

export function cleanCertOrgTypes(next: BusinessProfile): void {
  if (!Array.isArray(next.orgTypes)) return;
  const rest = next.orgTypes.filter((t) => !(CERT_AS_ORG_TYPE as readonly string[]).includes(t));
  if (rest.length > 0) next.orgTypes = rest;
  else delete next.orgTypes;
}

/**
 * 15칸 중 한 칸을 검증하고 새 프로필을 만든다.
 * 빈 값("")이면 해당 칸을 비우고, 유효 범위 밖 입력이면 기존 값을 보존하며 오류 문구를 돌려준다.
 */
export function validateAndSetProfileField(
  prev: BusinessProfile,
  key: ErpProfileFieldKey,
  raw: string | string[],
): FieldSetResult {
  const next: BusinessProfile = { ...prev };
  if (prev.certTypes) next.certTypes = [...prev.certTypes];
  if (prev.orgTypes) next.orgTypes = [...prev.orgTypes];
  const val = typeof raw === "string" ? raw.trim() : "";

  switch (key) {
    case "name":
      if (val) next.companyName = val;
      else delete next.companyName;
      break;
    case "bizno": {
      if (!val) {
        delete next.bizno;
        break;
      }
      const masked = maskBizno(val);
      if (masked.replace(/\D/g, "").length !== 10) {
        return { ok: false, error: "사업자번호는 숫자 10자리를 입력해 주세요" };
      }
      next.bizno = masked;
      const corp = isCorporationByBizno(masked);
      if (corp !== null) next.isCorporation = corp;
      else delete next.isCorporation;
      break;
    }
    case "corp": {
      const byBizno = isCorporationByBizno(prev.bizno);
      if (!val) {
        if (byBizno !== null) {
          return { ok: false, error: "사업자번호로 법인·개인이 자동 판정됩니다. 바꾸려면 사업자번호를 먼저 지워 주세요" };
        }
        delete next.isCorporation;
        break;
      }
      const want = val === "yes" || val === "법인" ? true : val === "no" || val === "개인" ? false : null;
      if (want === null) return { ok: false, error: "법인 또는 개인을 골라 주세요" };
      if (byBizno !== null && byBizno !== want) {
        return { ok: false, error: "사업자번호와 다른 법인·개인 구분은 적용할 수 없습니다. 사업자번호를 먼저 수정해 주세요" };
      }
      next.isCorporation = want;
      break;
    }
    case "industry":
      if (val) next.industry = val;
      else delete next.industry;
      break;
    case "address": {
      if (!val) {
        delete next.businessAddress;
        delete next.region;
        delete next.regionSigungu;
        break;
      }
      const parsed = readRegionFromAddress(val);
      if (!parsed.region || !parsed.shortAddress) {
        return { ok: false, error: "시·도나 시·군구가 포함된 주소를 입력해 주세요 (예: 경기 성남시)" };
      }
      delete next.region;
      delete next.regionSigungu;
      next.businessAddress = parsed.shortAddress;
      break;
    }
    case "founded":
      if (!val) { delete next.foundedDate; break; }
      if (!isValidIsoDate(val)) return { ok: false, error: "설립일은 YYYY-MM-DD 형식으로 입력해 주세요" };
      next.foundedDate = val;
      break;
    case "revenue": {
      if (!val) { delete next.lastYearRevenueKrw; break; }
      const n = numOf(val);
      if (n === undefined) return { ok: false, error: "작년 연매출은 만원 단위 숫자로 입력해 주세요 (예: 50000)" };
      next.lastYearRevenueKrw = Math.round(n * 10_000);
      break;
    }
    case "employees": {
      if (!val) { delete next.employeeCount; break; }
      const n = numOf(val);
      if (n === undefined) return { ok: false, error: "직원 수는 0 이상의 숫자로 입력해 주세요" };
      next.employeeCount = Math.floor(n);
      break;
    }
    case "scale":
      if (val) next.companyScale = val;
      else delete next.companyScale;
      break;
    case "tax":
      if (!val) delete next.taxDelinquent;
      else if (val === "yes" || val === "있음") next.taxDelinquent = true;
      else if (val === "no" || val === "없음") next.taxDelinquent = false;
      else return { ok: false, error: "체납 여부를 골라 주세요" };
      break;
    case "cert": {
      const arr = Array.isArray(raw) ? raw : val ? [val] : [];
      const valid = arr.filter((c) => (CERT_TYPE_NAMES as readonly string[]).includes(c));
      const named = valid.filter((c, i) => c !== "없음" && valid.indexOf(c) === i);
      delete next.hasCert;
      cleanCertOrgTypes(next);
      if (named.length > 0) next.certTypes = named;
      else if (valid.includes("없음")) next.certTypes = ["없음"];
      else delete next.certTypes;
      break;
    }
    case "patent": {
      delete next.hasPatent;
      if (!val) { delete next.patentCount; break; }
      const n = numOf(val);
      if (n === undefined) return { ok: false, error: "특허·지재권은 0 이상의 숫자로 입력해 주세요" };
      next.patentCount = Math.floor(n);
      break;
    }
    case "loan": {
      delete next.hasExistingLoan;
      if (!val) { delete next.existingLoanBalanceManwon; break; }
      const n = numOf(val);
      if (n === undefined) return { ok: false, error: "기존 대출 잔액은 만원 단위 숫자로 입력해 주세요" };
      next.existingLoanBalanceManwon = Math.round(n);
      break;
    }
    case "nice": {
      delete next.creditScore;
      if (!val) { delete next.creditScoreNice; break; }
      const n = creditOf(val);
      if (n === undefined) return { ok: false, error: "NICE 신용점수는 300~1000 사이 숫자로 입력해 주세요" };
      next.creditScoreNice = n;
      break;
    }
    case "kcb": {
      delete next.creditScore;
      if (!val) { delete next.creditScoreKcb; break; }
      const n = creditOf(val);
      if (n === undefined) return { ok: false, error: "KCB 신용점수는 300~1000 사이 숫자로 입력해 주세요" };
      next.creditScoreKcb = n;
      break;
    }
  }

  let derived = deriveProfileFlags(next);
  if (key === "loan" && derived.hasExistingLoan === false) {
    derived = stripLoanHiddenFields(derived);
  }
  return { ok: true, next: derived };
}

/** 15칸 중 한 칸을 비운 프로필을 돌려준다(강제 비우기용 — bizno로 고정된 corp 포함 내부 병합에 사용). */
export function forceClearField(prev: BusinessProfile, key: ErpProfileFieldKey): BusinessProfile {
  const next: BusinessProfile = { ...prev };
  if (prev.certTypes) next.certTypes = [...prev.certTypes];
  if (prev.orgTypes) next.orgTypes = [...prev.orgTypes];
  if (key === "nice" || key === "kcb") delete next.creditScore;
  if (key === "corp") {
    delete next.isCorporation;
    return deriveProfileFlags(next);
  }
  const res = validateAndSetProfileField(next, key, "");
  return res.ok ? res.next : deriveProfileFlags(next);
}

/** 사용자가 직접 채운 칸의 delta를 업체 초안에 기록한다. */
export function recordDraftFill(
  prev: ErpCompanyDraft | undefined,
  key: ErpProfileFieldKey,
  nextProfile: BusinessProfile,
): ErpCompanyDraft {
  const base = prev ?? emptyCompanyDraft();
  const patch: Partial<BusinessProfile> = { ...base.patch };
  for (const pk of ERP_FIELD_PROFILE_KEYS[key]) {
    if (pk === "orgTypes" && key === "cert") continue; // orgTypes는 deriveProfileFlags가 certTypes에서 재파생
    const v = nextProfile[pk];
    if (v === undefined) delete patch[pk];
    else (patch as Record<string, unknown>)[pk] = Array.isArray(v) ? [...v] : v;
  }
  const cleared = base.cleared.filter((k) => k !== key);
  const docKeys = ERP_FIELD_TO_DOC_KEYS[key] ?? [];
  const manualFields = Array.from(new Set([...base.manualFields, ...docKeys]));
  return { patch, cleared, manualFields };
}

/** 사용자가 「지우기」한 칸을 업체 초안의 삭제 목록에 기록한다. */
export function recordDraftClear(prev: ErpCompanyDraft | undefined, key: ErpProfileFieldKey): ErpCompanyDraft {
  const base = prev ?? emptyCompanyDraft();
  const patch: Partial<BusinessProfile> = { ...base.patch };
  for (const pk of ERP_FIELD_PROFILE_KEYS[key]) delete patch[pk];
  const cleared = base.cleared.includes(key) ? [...base.cleared] : [...base.cleared, key];
  const docKeys = new Set(ERP_FIELD_TO_DOC_KEYS[key] ?? []);
  const manualFields = base.manualFields.filter((k) => !docKeys.has(k));
  return { patch, cleared, manualFields };
}

/** 서류로 새로 채운 키들만 업체 초안에 반영한다(앞 고객 필드 복사 방지). */
export function recordDraftDocFilled(
  prev: ErpCompanyDraft | undefined,
  filledKeys: readonly DocumentFieldKey[],
  nextProfile: BusinessProfile,
): ErpCompanyDraft {
  const base = prev ?? emptyCompanyDraft();
  const patch: Partial<BusinessProfile> = { ...base.patch };
  const filledSet = new Set<DocumentFieldKey>(filledKeys);
  for (const dk of filledKeys) {
    const v = nextProfile[dk];
    if (v !== undefined) (patch as Record<string, unknown>)[dk] = Array.isArray(v) ? [...v] : v;
  }
  const cleared = base.cleared.filter((fk) => {
    const mapped = ERP_FIELD_TO_DOC_KEYS[fk] ?? [];
    return !mapped.some((dk) => filledSet.has(dk));
  });
  return { patch, cleared, manualFields: [...base.manualFields] };
}

/** 불러온 DB 프로필에 저장된 업체 초안(삭제 목록 → 수정 패치)을 안전하게 합친다. */
export function applyCompanyDraft(loaded: BusinessProfile, draft?: ErpCompanyDraft): BusinessProfile {
  let out = deriveProfileFlags(loaded);
  if (!draft) return out;
  for (const fk of draft.cleared) {
    out = forceClearField(out, fk);
  }
  const merged: BusinessProfile = { ...out };
  if (out.orgTypes) merged.orgTypes = [...out.orgTypes];
  if (out.certTypes) merged.certTypes = [...out.certTypes];
  if (draft.patch.certTypes !== undefined) {
    delete merged.hasCert;
    cleanCertOrgTypes(merged);
  }
  if (draft.patch.creditScoreNice !== undefined || draft.patch.creditScoreKcb !== undefined) {
    delete merged.creditScore;
  }
  if (draft.patch.businessAddress !== undefined) {
    delete merged.region;
    delete merged.regionSigungu;
  }
  for (const [k, v] of Object.entries(draft.patch) as Array<[keyof BusinessProfile, unknown]>) {
    if (v !== undefined) (merged as Record<string, unknown>)[k] = Array.isArray(v) ? [...v] : v;
  }
  let derived = deriveProfileFlags(merged);
  if (draft.patch.existingLoanBalanceManwon !== undefined && derived.hasExistingLoan === false) {
    derived = stripLoanHiddenFields(derived);
  }
  return derived;
}

/** 보유 인증 칩 표시용 목록(구형 hasCert: false 포함). */
export function effectiveCertsOf(p: BusinessProfile): string[] {
  if (Array.isArray(p.certTypes) && p.certTypes.length > 0) return p.certTypes;
  if (p.hasCert === false) return ["없음"];
  return [];
}

/** 구형 플래그(종류/건수/잔액 미상 있음)만 있는 칸의 보조 안내 문구. */
export function legacyFieldHintOf(p: BusinessProfile, key: ErpProfileFieldKey): string {
  if (key === "cert" && (!Array.isArray(p.certTypes) || p.certTypes.length === 0) && p.hasCert === true) {
    return "인증 있음 (종류 미확인 — 해당 인증을 골라 주세요)";
  }
  if (key === "patent" && typeof p.patentCount !== "number" && p.hasPatent === true) {
    return "특허 있음 (건수 미확인 — 건수를 입력해 주세요)";
  }
  if (key === "loan" && typeof p.existingLoanBalanceManwon !== "number" && p.hasExistingLoan === true) {
    return "기존 대출 있음 (잔액 미확인 — 잔액을 입력해 주세요)";
  }
  return "";
}
