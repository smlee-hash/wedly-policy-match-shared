/**
 * 사례 시계가 적어 두고 노하우 읽기가 꺼내 쓰는 두 값(JsonCache 표) — 열쇠와 모양.
 *
 * 가릴 때는 「이 조건 묶음에 드는 고객사가 몇 곳인가」를 센다. 요청마다 고객사 전체 조건을 읽지 않으려고 시계가 미리 적어 둔다.
 * 고객사 목록에는 고객 열쇠도 상호도 넣지 않는다. 조건 묶음만 한 곳에 한 줄씩 둔다.
 */
import { readBands } from "./bands";
import type { CaseBands } from "./types";

/** 사례 시계가 마지막으로 끝까지 돈 때. */
export const CASE_SYNC_KEY = "policy-knowhow:synced-at";
/** 가릴 때 곳 수를 세는 고객사들의 조건 묶음. */
export const CASE_POPULATION_KEY = "policy-knowhow:population";

export interface CasePopulation {
  at: Date;
  companies: CaseBands[];
}

function objectOf(value: unknown): Map<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return new Map<string, unknown>(Object.entries(value));
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

export function writeSyncedAt(at: Date): { at: string } {
  return { at: at.toISOString() };
}

/** 꼴이 다르면 null — 「아직 안 돌았다」와 같게 본다. */
export function readSyncedAt(value: unknown): Date | null {
  return dateOf(objectOf(value)?.get("at"));
}

export function writePopulation(population: CasePopulation): { at: string; companies: CaseBands[] } {
  return { at: population.at.toISOString(), companies: population.companies.map(readBands) };
}

/** 꼴이 다르면 null. 부르는 쪽은 빈 목록으로 센다 — 곳 수가 0 이라 조건이 모두 가려진다. */
export function readPopulation(value: unknown): CasePopulation | null {
  const saved = objectOf(value);
  const at = dateOf(saved?.get("at"));
  const companies = saved?.get("companies");
  if (!at || !Array.isArray(companies)) return null;
  return { at, companies: companies.map(readBands) };
}

/** 가림 셈(`companyCounter`)이 받는 꼴. 한 줄이 고객사 한 곳이다. */
export function populationRows(
  population: CasePopulation | null,
): { customerKey: string; ownerName: string; bands: CaseBands }[] {
  return (population?.companies ?? []).map((bands, index) => ({ customerKey: String(index), ownerName: "", bands }));
}
