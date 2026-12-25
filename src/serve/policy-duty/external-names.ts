/** 외부 컨설턴트 명단(NO.1092) — 두 앱이 같은 설정과 같은 기본 명단을 본다. 갈리면 한 고객의 할 일이 앱마다 다른 사람에게 간다. */
import type { PublishedFactsDb } from "./read-published";

/** ERP 관제실 설정이 저장되는 자리. */
export const EXTERNAL_CONSULTANTS_KEY = "consulting-control:external-consultants";
/** 통화가 아직 모이지 않는 외부 컨설턴트. 관리자 설정이 있으면 그 명단이 우선한다(NO.1054 연결 뒤 비운다). */
export const DEFAULT_EXTERNAL_CONSULTANTS: readonly string[] = ["우수하", "김태양", "이충훈"];

/** 관리자 설정 값 `{ names: string[] }`. 모양이 틀리면 기본 명단. */
export function parseExternalConsultants(value: unknown): Set<string> {
  const names = value && typeof value === "object" ? (value as { names?: unknown }).names : undefined;
  if (!Array.isArray(names)) return new Set(DEFAULT_EXTERNAL_CONSULTANTS);
  return new Set(names.flatMap((name) => (typeof name === "string" && name.trim() ? [name.trim()] : [])));
}

export const externalNamesReader = (db: PublishedFactsDb) => async (): Promise<ReadonlySet<string>> =>
  parseExternalConsultants((await db.jsonCache.findUnique({ where: { key: EXTERNAL_CONSULTANTS_KEY }, select: { value: true } }))?.value);
