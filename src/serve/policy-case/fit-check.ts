/**
 * 판정 점검 제안(NO.1092 「사」) — 끝난 건의 결과가 한쪽으로 쏠린 정책을 찾는다(순수 함수).
 * 판정은 고치지 않는다. 사람에게 점검해 보라고 알릴 뿐이다.
 */
import type { CheckField } from "../policy-deadline/tier";
import { objectOf, type KnowhowFitRecord } from "./db";
import type { CaseRow, FailureGroupOf } from "./types";

export const FIT_MIN = 5;
export const FIT_REJECT_GROUP = "요건이 안 맞음";
/** 이미 정한 제안은 정할 때보다 이만큼 더 쌓여야 다시 낸다. */
const FIT_AGAIN = 5;

/** 탈락 이유의 자세한 이름. 자세한 이유가 아니면 null. */
export type FailureLabelOf = (category: string) => string | null;

export interface FitFinding {
  /** 같은 정책 안에서 하나뿐인 열쇠 — "missing" | "heavy:<checkKey>" */
  ruleKey: string;
  rule: "missing" | "heavy";
  /** missing: 「높음」이던 끝난 건 수. heavy: 그 항목이 걸린 끝난 건 수 */
  total: number;
  /** missing: 그 가운데 요건으로 탈락한 수. heavy: total 과 같다 */
  count: number;
  /** missing 만. 많은 것부터, 같으면 이름 차례 */
  details: { label: string; count: number }[];
  /** missing 만. 자세한 이유가 없는 수 */
  unknown: number;
  /** heavy 만. 확인할 것의 사람 말 이름 */
  item: string;
}

export interface FitProposal extends Omit<FitFinding, "ruleKey"> {
  /** ruleKey */
  id: string;
  kind: "fit";
  /** 저장된 줄이 없으면 0 */
  version: number;
}

const FIELD_LABEL: Record<CheckField, string> = {
  industry: "주업종",
  address: "사업장 소재지",
  companyScale: "기업 규모",
  companyForm: "법인·개인 구분",
  bizno: "사업자번호",
  foundedDate: "개업일",
  revenue: "전년도 매출",
  employees: "직원 수",
  cert: "보유 인증",
  patent: "보유 특허",
  taxArrears: "세금 체납",
  creditScore: "신용점수",
  loan: "기존 대출",
};
const FIELD_ITEM = new Map<string, string>(Object.entries(FIELD_LABEL));

/** `bands.ts` 의 checkKeyOf 가 만든 열쇠의 사람 말 이름. */
function itemOf(key: string): string | null {
  const [kind, ...rest] = key.split(":");
  const name = rest.join(":");
  if (kind === "field") return FIELD_ITEM.get(name) ?? null;
  return (kind === "check" || kind === "obstacle") && name ? name : null;
}

export function fitFindings(rows: readonly CaseRow[], groupOf: FailureGroupOf, labelOf: FailureLabelOf): FitFinding[] {
  let high = 0;
  let unmet = 0;
  let unknown = 0;
  const details = new Map<string, number>();
  const keys = new Map<string, { total: number; rejected: number }>();
  for (const row of rows) {
    if (row.hiddenAt || (row.result !== "approved" && row.result !== "rejected")) continue;
    const rejected = row.result === "rejected";
    if (row.tier === "high") {
      high += 1;
      if (rejected && groupOf(row.rejectKind) === FIT_REJECT_GROUP) {
        unmet += 1;
        const label = labelOf(row.rejectKind);
        if (label === null) unknown += 1;
        else details.set(label, (details.get(label) ?? 0) + 1);
      }
    }
    for (const key of new Set(row.checkKeys)) {
      const seen = keys.get(key) ?? { total: 0, rejected: 0 };
      seen.total += 1;
      if (rejected) seen.rejected += 1;
      keys.set(key, seen);
    }
  }

  const missing: FitFinding[] =
    unmet < FIT_MIN
      ? []
      : [
          {
            ruleKey: "missing",
            rule: "missing",
            total: high,
            count: unmet,
            details: [...details]
              .map(([label, count]) => ({ label, count }))
              .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko")),
            unknown,
            item: "",
          },
        ];
  const heavy = [...keys].flatMap(([key, { total, rejected }]): FitFinding[] => {
    const item = itemOf(key);
    if (!item || total < FIT_MIN || rejected > 0) return [];
    return [{ ruleKey: `heavy:${key}`, rule: "heavy", total, count: total, details: [], unknown: 0, item }];
  });
  heavy.sort((a, b) => b.count - a.count || a.ruleKey.localeCompare(b.ruleKey));
  return [...missing, ...heavy];
}

/** 저장된 줄까지 보고 지금 나오는 제안. 정할 때 건수를 못 읽으면 다시 내지 않는다. */
export function fitProposals(findings: readonly FitFinding[], stored: readonly KnowhowFitRecord[]): FitProposal[] {
  return findings.flatMap(({ ruleKey, ...seen }): FitProposal[] => {
    const row = stored.find((one) => one.ruleKey === ruleKey);
    if (row && (row.status === "accepted" || row.status === "dismissed")) {
      const before = objectOf(row.evidence)?.get("count");
      if (typeof before !== "number" || seen.count < before + FIT_AGAIN) return [];
    }
    return [{ ...seen, id: ruleKey, kind: "fit", version: row?.version ?? 0 }];
  });
}
