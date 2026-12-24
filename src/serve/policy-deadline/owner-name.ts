/**
 * 업체 열쇠에 붙은 줄의 주인(NO.1061). 전화번호로 만든 열쇠(p:)는 여러 업체가 같이 쓰거나 주인이 바뀔 수 있어
 * 줄에 상호를 함께 적고, 지금 업체의 상호와 똑같은 줄만 그 업체 것으로 본다.
 * 단계 표의 주인은 관제실이다 — 적는 이름은 ERP `consulting-control/policy-journey-owner` 와 같아야 같은 줄에 쓴다.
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

/**
 * 화면에 보이는 상호. 상호가 빈 업체는 사업자번호로 알아보게 한다(운영 315곳 중 2곳).
 * 전화번호 열쇠는 그대로 둔다 — 위 규칙이 상호로 주인을 가리므로 지어낸 이름이 들어가면 안 된다.
 */
export function shownCompanyName(customerKey: string, companyName: string): string {
  if (companyName.trim() !== "") return companyName;
  const bizno = /^b:(\d{3})(\d{2})(\d{5})$/.exec(customerKey);
  return bizno ? `상호 없음 (사업자번호 ${bizno[1]}-${bizno[2]}-${bizno[3]})` : companyName;
}

const PHONE_KEY = /^p:(\d{9,11})$/;

/** 전화번호 열쇠(p: + 전화번호)에서 대표 전화 — 본 열쇠부터 보고 없으면 별칭에서 찾는다. */
export function phoneOf(company: { customerKey: string; aliases: readonly string[] }): string | null {
  for (const key of [company.customerKey, ...company.aliases]) {
    const found = PHONE_KEY.exec(key);
    if (found) return found[1];
  }
  return null;
}

/** 줄에 적는 주인 이름. 전화번호 열쇠가 아니면 열쇠만으로 주인이 정해져 비워 둔다. */
export const journeyOwnerName = (customerKey: string, companyName: string): string =>
  isPhoneKey(customerKey) ? normalizeOwnerName(companyName) : "";

/**
 * 이 업체의 줄인가. 비슷한 상호는 같은 업체로 보지 않는다 — 본점과 지점이 전화번호를 같이 쓰면
 * 남의 단계·서류·할 일이 보이고, 저장이 남의 줄을 덮는다.
 */
export function isOwnRow(row: OwnedRow, company: { customerKey: string; companyName: string }): boolean {
  if (!isPhoneKey(row.customerKey)) return true;
  const own = normalizeOwnerName(company.companyName);
  // 상호를 모르면 본 열쇠의 줄만 — 전화번호 별칭은 다른 업체 것일 수 있다.
  if (own === "" && row.customerKey !== company.customerKey) return false;
  return row.ownerName === own;
}
