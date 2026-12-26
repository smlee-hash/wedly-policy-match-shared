/**
 * 사례 수가 적어 누구인지 짐작될 때 — 조건 범주를 줄인다(설계 6.3).
 */
import { BAND_KEYS, readBands } from "./bands";
import type { BandKey, CaseBands } from "./types";

/** 그 범주 조합에 드는 고객사가 이만큼은 돼야 보인다. */
export const MIN_COMPANIES = 3;
/** 모자라면 이 차례로 하나씩 뺀다. */
export const DROP_ORDER: BandKey[] = ["region", "age", "employees", "form", "revenue", "industry"];

/** 그 범주를 한 줄에 모두 가진 서로 다른 고객사(고객 열쇠 + 상호) 수를 세는 함수를 만든다. */
export function companyCounter(
  population: readonly { customerKey: string; ownerName: string; bands: CaseBands }[],
): (bands: CaseBands) => number {
  return (bands) => {
    const wanted = BAND_KEYS.filter((key) => bands[key]);
    const companies = new Set<string>();
    for (const company of population) {
      if (wanted.every((key) => company.bands[key] === bands[key])) {
        companies.add(JSON.stringify([company.customerKey, company.ownerName]));
      }
    }
    return companies.size;
  };
}

export function maskBands(
  bands: CaseBands,
  countOf: (bands: CaseBands) => number,
  min: number = MIN_COMPANIES,
): CaseBands {
  // 아는 범주 · 아는 값만 새 객체로 옮긴다. 저장 값에 다른 칸이나 긴 주소가 섞여 있어도 따라 나가지 않는다.
  const left = readBands(bands);
  const isEmpty = () => Object.keys(left).length === 0;
  if (isEmpty()) return left;
  if (countOf(left) >= min) return left;
  for (const key of DROP_ORDER) {
    if (!left[key]) continue;
    delete left[key];
    if (isEmpty()) break;
    if (countOf(left) >= min) return left;
  }
  return {};
}
