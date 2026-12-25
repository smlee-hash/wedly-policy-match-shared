// 접힌 줄 글 — 작업판(c1-01)과 정책 노하우(pol-14). 숫자는 받은 답에서만 센다.
import type { KnowhowForPolicy, KnowhowForWork } from "../../serve/policy-case/answer";
import { KNOWHOW_ROW_NAME, stageKey, type ScreenStage } from "./copy";
import type { ReadState } from "./use-knowhow";

export { KNOWHOW_ROW_NAME };

const NOT_READY = { loading: "비슷한 사례 · 불러오는 중", error: "비슷한 사례 · 불러오지 못함", denied: "비슷한 사례 · 볼 권한 없음" };

export function workSummary(state: ReadState<KnowhowForWork>, stage: ScreenStage): string {
  if (state.status !== "ready") return NOT_READY[state.status];
  const { level, cases, others, more, warningsByStage } = state.data;
  const parts: string[] = [];
  const count = level === "same" ? cases.length + others.length + more : 0;
  if (count > 0) parts.push(`비슷한 사례 ${count}건`);
  else if (level === "near" && others.length + more > 0) parts.push(`다른 정책 사례 ${others.length + more}건`);
  const key = stageKey(stage);
  const stuck = key ? Math.min(warningsByStage[key].length, 2) : 0;
  if (stuck > 0) parts.push(`자주 막히는 곳 ${stuck}가지`);
  return parts.length > 0 ? parts.join(" · ") : "비슷한 사례 · 아직 없음";
}

export function policySummary(state: ReadState<KnowhowForPolicy>): string {
  if (state.status !== "ready") return NOT_READY[state.status];
  const { blockers, tips, total, others, othersMore } = state.data;
  const parts: string[] = [];
  if (blockers?.length) parts.push(`자주 막히는 곳 ${Math.min(blockers.length, 3)}가지`);
  if (tips.length) parts.push(`요령 ${Math.min(tips.length, 5)}개`);
  // 3건부터는 사례 말을 뺀다 — 앞의 둘이 하나도 없을 때만 남긴다.
  if (total < 3 || parts.length === 0) {
    if (total > 0) parts.push(`비슷한 사례 ${total}건`);
    else if (others.length) parts.push(`다른 정책 사례 ${others.length + othersMore}건`);
    else parts.push("사례 아직 없음");
  }
  return parts.join(" · ");
}
