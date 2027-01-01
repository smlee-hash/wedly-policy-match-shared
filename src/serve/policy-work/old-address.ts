/**
 * 옛 주소 → 합친 화면의 주소(NO.1092). 이미 보낸 알림 글의 링크가 계속 열려야 한다.
 * 화면을 그리기 전(미들웨어)에 부를 수 있게 아무것도 불러오지 않는 순수 함수로 둔다.
 */
const HOME = "/policy-track";
/** 새 주소의 탭 — 이 값이면 다시 옮기지 않는다. */
const NEW_TABS = new Set(["today", "company", "policy", "calendar", "rooms", "owner"]);
/** 옛 「업무 현황」 탭 → 새 탭. 여기 없는 값(control · 모르는 값)은 탭이 없는 것으로 본다. */
const OLD_TABS = new Map([
  ["consultants", "owner"],
  ["deadline", "policy"],
  ["contacts", "company"],
]);
/** 새 주소로 옮기면서 버리는 값. */
const USED = new Set(["tab", "view", "attention"]);

function addressOf(tab: string, search: URLSearchParams, extra: Record<string, string> = {}): string {
  const next = new URLSearchParams({ tab });
  for (const [key, value] of search) if (!USED.has(key)) next.append(key, value);
  for (const [key, value] of Object.entries(extra)) next.set(key, value);
  return `${HOME}?${next}`;
}

/** 옛 「정책별 고객사·연락 예정」의 탭과 보기 → 새 탭. */
function companiesTab(search: URLSearchParams): string {
  const tab = search.get("tab");
  const view = search.get("view");
  if (tab === "companies") return "policy";
  if (tab === "contacts") return view === "calendar" ? "calendar" : "company";
  if (view === "round") return "company";
  return view === "owners" ? "owner" : "today";
}

/** 옛 주소면 옮겨 갈 새 주소(경로와 물음표 뒤), 그대로 두면 null. */
export function workAddressOf(path: string, search: URLSearchParams, viewer: { manager: boolean }): string | null {
  void viewer; // ERP 가 넘기는 자리는 두되 지금 규칙은 누구든 같다
  if (path === "/consulting-my") return addressOf("owner", search);
  if (path === "/policy-companies") return addressOf(companiesTab(search), search);
  if (path !== HOME) return null;

  const tab = search.get("tab") ?? "";
  if (NEW_TABS.has(tab)) return null;
  if (search.get("attention") === "1") return addressOf("today", search, { when: "late" });
  const old = OLD_TABS.get(tab);
  if (old) return addressOf(old, search);
  if (search.get("company")) return addressOf("company", search, { open: "steps" });
  return addressOf("today", search);
}
