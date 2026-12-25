/**
 * 「오늘 안내할 고객사」 읽기 통로의 본문(NO.1061) — `handler.ts` 처럼 앱은 `scopeOf` 로 보는 범위를 정해 넘긴다.
 */
import type { IsDayOff } from "./daily-plan";
import { readGuideDocs } from "./guide-docs";
import { readGuideOwners, readGuideRound, readGuideToday } from "./guide-read";
import type { GuideSource } from "./guide-types";
import type { DeadlineGetResult } from "./handler";
import { BadDeadlineQuery, scopeOf as requestedScopeOf, type RequestedScope } from "./query";
import { DeadlineReadError, type DeadlineScope } from "./scope";

const MAX_OWNER_CHARS = 60;

function fail(status: number, code: string, message: string): DeadlineGetResult {
  return { status, body: { success: false, error: { code, message } } };
}

export async function handleGuideGet(
  params: URLSearchParams,
  scopeOf: (requested: RequestedScope) => DeadlineScope | Promise<DeadlineScope>,
  deps: { now: Date; src: GuideSource; isDayOff: IsDayOff },
): Promise<DeadlineGetResult> {
  try {
    const view = params.get("view") || "today";
    if (view !== "today" && view !== "round" && view !== "owners" && view !== "docs") throw new BadDeadlineQuery("view 값이 올바르지 않습니다.");
    const requested = requestedScopeOf(params.get("scope"));
    const owner = (params.get("owner") ?? "").trim() || null;
    if (owner !== null && owner.length > MAX_OWNER_CHARS) throw new BadDeadlineQuery("담당 이름이 너무 깁니다.");

    const scope = await scopeOf(requested);
    const { now, src, isDayOff } = deps;
    const read = { src, isDayOff };
    const data =
      view === "today"
        ? await readGuideToday(scope, { owner }, now, read)
        : view === "round"
          ? await readGuideRound(scope, { owner }, now, read)
          : view === "docs"
            ? await readGuideDocs(scope, { owner }, now, read)
            : await readGuideOwners(scope, now, read);
    return { status: 200, body: { success: true, data } };
  } catch (error) {
    if (error instanceof BadDeadlineQuery) return fail(400, "BAD_REQUEST", error.message);
    if (error instanceof DeadlineReadError) return fail(error.status, error.code, error.message);
    console.error("[policy-guide] 읽기 실패", error instanceof Error ? error.name : "unknown");
    return fail(500, "INTERNAL", "오늘 연락할 고객사를 불러오지 못했습니다. 잠시 후 다시 시도하세요.");
  }
}
