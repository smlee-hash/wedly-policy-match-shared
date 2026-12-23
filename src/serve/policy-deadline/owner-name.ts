/**
 * 정책 단계 줄의 주인(NO.1061). 전화번호로 만든 열쇠(p:)는 번호 주인이 바뀔 수 있어 줄에 상호를 함께 적고,
 * 지금 업체의 상호와 맞는 줄만 그 업체 것으로 본다.
 * 표의 주인은 관제실이다 — 규칙은 ERP `consulting-control/policy-journey-owner` 와 같아야 같은 줄을 읽고 쓴다.
 */
interface OwnedRow {
  customerKey: string;
  ownerName: string;
}

const isPhoneKey = (customerKey: string): boolean => customerKey.startsWith("p:");

/** 법인 표시·띄어쓰기·기호를 뺀 상호. */
export function normalizeOwnerName(name: string): string {
  return name
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/．/g, ".")
    .replace(/㈜/g, "")
    .replace(/\(주\)|\(유\)|주식회사|유한회사|유한책임회사/g, "")
    .replace(/[\s.,·/\-_()]/g, "")
    .toLowerCase()
    .trim();
}

/** 줄에 적는 주인 이름. 전화번호 열쇠가 아니면 열쇠만으로 주인이 정해져 비워 둔다. */
export const journeyOwnerName = (customerKey: string, companyName: string): string =>
  isPhoneKey(customerKey) ? normalizeOwnerName(companyName) : "";

export function ownsJourney(row: OwnedRow, companyName: string): boolean {
  if (!isPhoneKey(row.customerKey)) return true;
  const own = normalizeOwnerName(companyName);
  if (row.ownerName !== "" && row.ownerName === own) return true;
  // 한쪽이라도 상호를 모르거나 한 글자면 같은 업체인지 알 수 없다.
  if (Math.min(row.ownerName.length, own.length) < 2) return false;
  return row.ownerName.includes(own) || own.includes(row.ownerName);
}
