/**
 * 「컨설팅 진행 관리」 읽기 통로의 본문(NO.1092) — 앱은 `scopeOf` 로 보는 범위를 정해 넘기고(막을 때는
 * `DeadlineReadError`), 돌려받은 `{ status, body }` 를 응답으로 감싸기만 한다.
 */
import type { DeadlineGetResult } from "../policy-deadline/handler";
import { BadDeadlineQuery, scopeOf as requestedScopeOf, type RequestedScope } from "../policy-deadline/query";
import { DeadlineReadError, type DeadlineScope } from "../policy-deadline/scope";
import { readWork, type WorkDeps } from "./read";

function fail(status: number, code: string, message: string): DeadlineGetResult {
  return { status, body: { success: false, error: { code, message } } };
}

export async function handleWorkGet(
  params: URLSearchParams,
  scopeOf: (requested: RequestedScope) => DeadlineScope | Promise<DeadlineScope>,
  deps: WorkDeps,
): Promise<DeadlineGetResult> {
  try {
    const scope = await scopeOf(requestedScopeOf(params.get("scope")));
    return { status: 200, body: { success: true, data: await readWork(scope, deps) } };
  } catch (error) {
    if (error instanceof BadDeadlineQuery) return fail(400, "BAD_REQUEST", error.message);
    if (error instanceof DeadlineReadError) return fail(error.status, error.code, error.message);
    console.error("[policy-work] 읽기 실패", error instanceof Error ? error.name : "unknown");
    return fail(500, "INTERNAL", "컨설팅 진행 관리를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
