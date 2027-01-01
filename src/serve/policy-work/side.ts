/**
 * 컨설턴트 소속 — 위들리 직속과 외부 컨설턴트를 가르는 유일한 자리(대표님 2027-01-01).
 * 직속이 바뀌면 여기 이름만 고친다. 서버(성과 읽기)와 화면이 함께 쓰므로 아무것도 불러오지 않는다.
 */
/** 위들리 직속 컨설턴트. */
export const WEDLY_DIRECT: readonly string[] = ["손문기", "배보라"];
/** 컨설턴트가 아닌 위들리 사람(관리자) — 이 이름으로 잡힌 고객과 할 일은 외부 컨설턴트 것이 아니다. */
const WEDLY_OFFICE: readonly string[] = ["이상민", "이아영"];

export type WorkSide = "wedly" | "external" | "all";

export const WORK_SIDES: readonly { value: WorkSide; label: string }[] = [
  { value: "wedly", label: "위들리 컨설턴트" },
  { value: "external", label: "외부 컨설턴트" },
  { value: "all", label: "전체" },
];

/** 담당이 없으면 위들리다 — 담당을 정해 주는 것이 위들리 일이라, 외부로 보내면 아무도 못 본다. */
export function sideOf(name: string | null | undefined): Exclude<WorkSide, "all"> {
  const names = (name ?? "").split(/[,/·&]/).map((one) => one.trim()).filter(Boolean);
  if (names.length === 0) return "wedly";
  return names.some((one) => WEDLY_DIRECT.includes(one) || WEDLY_OFFICE.includes(one)) ? "wedly" : "external";
}

export const inSide = (side: WorkSide, name: string | null | undefined): boolean => side === "all" || sideOf(name) === side;
