// src/serve/policy-library/catalog.ts
// 정책 자료(컨설팅 자료실 카드)의 이름 목록 — 분야 · 장 · 종류 · 출처.
// ERP 자료실의 목록과 같아야 한다. ERP 쪽 시험이 두 목록을 견준다.

export const LIBRARY_DOMAINS = [
  { key: "sojt", label: "S-OJT" },
  { key: "policy-fund", label: "정책자금" },
  { key: "cert", label: "기업인증" },
  { key: "patent", label: "특허·연구소" },
  { key: "corp", label: "법인제도" },
  { key: "hr", label: "인사노무" },
  { key: "sales", label: "계약·영업" },
  { key: "voucher", label: "바우처" },
  { key: "refund", label: "환급" },
  { key: "tax-credit", label: "세액공제" },
  { key: "work-rules", label: "취업규칙·노무" },
  { key: "ad-marketing", label: "광고·마케팅" },
] as const;

export const LIBRARY_SECTIONS = [
  { key: "start", title: "이 문서 읽는 법 · 올해 바뀐 것" },
  { key: "what", title: "이 사업이 무엇이고 왜 팔리는가" },
  { key: "amount", title: "돈이 얼마나, 누구에게 가는가" },
  { key: "fit", title: "되는 회사 / 안 되는 회사" },
  { key: "overview", title: "계약부터 입금까지 — 전체 그림" },
  { key: "selftest", title: "스스로 확인" },
  { key: "verdict", title: "이 회사 되나 — 판정판" },
  { key: "script", title: "무슨 말로 시작하나 — 대본 · 반론 · 금지어" },
  { key: "intake", title: "무엇을 묻고 무엇을 받나" },
  { key: "steps", title: "단계별 실행" },
  { key: "screens", title: "화면 보기 — 어디를 누르나" },
  { key: "contacts", title: "막혔을 때 — 어디에 전화하나" },
  { key: "checklist", title: "챙김표" },
  { key: "cases", title: "고객사 사례" },
  { key: "open", title: "아직 확인 못 한 것" },
  { key: "etc", title: "그 밖의 것" },
] as const;

/** 컨설턴트 앱에 여는 종류. 적힌 차례가 읽는 차례다 — 되는 회사인지부터 보고, 하다가 틀리는 곳은 끝에 본다. */
export const OPEN_KINDS = [
  { key: "requirement", label: "지원 자격" },
  { key: "money", label: "지원 금액" },
  { key: "process", label: "신청 절차" },
  { key: "form", label: "제출 서류" },
  { key: "trap", label: "자주 하는 실수" },
] as const;
export type OpenKind = (typeof OPEN_KINDS)[number]["key"];

/** 회사 안에서만 보는 분야. */
export const CLOSED_DOMAINS = ["ad-marketing"] as const;
/** 열지 않는 종류(화법 · 연락처 · 자가진단 · 사례)와 확인 못 한 것이 모이는 장. 종류를 잘못 골라 넣은 카드도 여기서 걸린다. */
export const CLOSED_SECTIONS = ["script", "contacts", "selftest", "cases", "open"] as const;
/** 고객 히스토리에서 옮긴 것과 추측은 확인 표시가 있어도 열지 않는다. */
export const CLOSED_SOURCES = ["history", "guess"] as const;

const SOURCE_NAMES: Readonly<Record<string, string>> = {
  notice: "공고 원문",
  manual: "업무 매뉴얼",
  law: "법령·고시 원문",
  instructor: "강사 답변",
  experience: "우리 경험",
  web: "웹 조사",
  asset: "올린 자료",
};

const own = (table: Readonly<Record<string, string>>, key: string): string => (Object.hasOwn(table, key) ? table[key] : "");

export const sourceName = (key: string): string => own(SOURCE_NAMES, key);
export const sectionTitle = (key: string): string => LIBRARY_SECTIONS.find((section) => section.key === key)?.title ?? key;
export const domainName = (key: string): string => LIBRARY_DOMAINS.find((domain) => domain.key === key)?.label ?? key;

/** 이름을 견줄 때 쓰는 꼴 — 띄어쓰기와 기호를 빼고 글자와 숫자만 남긴다. */
export const lettersOnly = (text: string): string => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
