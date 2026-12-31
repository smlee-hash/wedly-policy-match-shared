// PM19 판정 피드백(「이 판정이 맞나요?」) 서버 통로(13-다 GET·POST·DELETE) 순수 호출 함수.
import type { VerdictResult } from "../../ai/verdict";
import type { PolicyMatchFeatures } from "./endpoints";
import type { GradeKey } from "./PolicyMatchScreen";
import type { VerdictTab } from "./result-one-list";

export type VerdictFeedbackKind = "rule" | "ai";
export type VerdictFeedbackGrade = "possible" | "uncertain" | "impossible";
export type VerdictFeedbackMark = "right" | "wrong";

export interface VerdictFeedbackKey {
  customerKey: string;
  announcementId: string;
  verdictKind: VerdictFeedbackKind;
  verdict: VerdictFeedbackGrade;
}

export interface VerdictFeedbackView extends VerdictFeedbackKey {
  mark: VerdictFeedbackMark;
  reason: string;
  updatedAt: string;
}

export type FeedbackApiOutcome<T> = { ok: true; data: T } | { ok: false; message: string; status?: number };
type ParseError = NonNullable<PolicyMatchFeatures["parseError"]>;

/** 지금 보고 있는 판정의 종류(rule/ai)와 등급(possible/uncertain/impossible)을 정한다. */
export function verdictGradeForFeedback(
  fitVerdict: VerdictTab | undefined,
  itemGrade: GradeKey | null | undefined,
  aiVerdict: VerdictResult | null,
): { verdictKind: VerdictFeedbackKind; verdict: VerdictFeedbackGrade } {
  if (aiVerdict && (aiVerdict.grade === "possible" || aiVerdict.grade === "uncertain" || aiVerdict.grade === "impossible")) {
    return { verdictKind: "ai", verdict: aiVerdict.grade };
  }
  if (fitVerdict === "fit") return { verdictKind: "rule", verdict: "possible" };
  if (fitVerdict === "excluded") return { verdictKind: "rule", verdict: "impossible" };
  if (fitVerdict === "unverified") return { verdictKind: "rule", verdict: "uncertain" };
  if (itemGrade) return { verdictKind: "rule", verdict: itemGrade };
  return { verdictKind: "rule", verdict: "uncertain" };
}

function readErr(res: Response, body: unknown, fallback: string, parseError?: ParseError): string {
  if (parseError) return parseError(res, body);
  const msg = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof msg === "string" && msg ? msg : fallback;
}

export async function fetchMyVerdictFeedback(
  endpoint: string,
  customerKey: string,
  announcementId: string,
  parseError?: ParseError,
): Promise<FeedbackApiOutcome<VerdictFeedbackView[]>> {
  try {
    const qs = `customerKey=${encodeURIComponent(customerKey)}&announcementId=${encodeURIComponent(announcementId)}`;
    const res = await fetch(`${endpoint}?${qs}`);
    const body = (await res.json().catch(() => null)) as { success?: boolean; data?: { items?: VerdictFeedbackView[] } } | null;
    if (res.ok && body?.success && Array.isArray(body.data?.items)) return { ok: true, data: body.data.items };
    return { ok: false, message: readErr(res, body, "판정 피드백을 불러오지 못했습니다.", parseError), status: res.status };
  } catch {
    return { ok: false, message: "판정 피드백을 불러오지 못했습니다." };
  }
}

export async function postVerdictFeedback(
  endpoint: string,
  payload: VerdictFeedbackKey & { mark: VerdictFeedbackMark; reason: string },
  parseError?: ParseError,
): Promise<FeedbackApiOutcome<VerdictFeedbackView>> {
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => null)) as { success?: boolean; data?: VerdictFeedbackView } | null;
    if (res.ok && body?.success && body.data) return { ok: true, data: body.data };
    return { ok: false, message: readErr(res, body, "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", parseError), status: res.status };
  } catch {
    return { ok: false, message: "저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
}

export async function deleteVerdictFeedback(
  endpoint: string,
  payload: VerdictFeedbackKey & { updatedAt: string },
  parseError?: ParseError,
): Promise<FeedbackApiOutcome<{ removed: true }>> {
  try {
    const res = await fetch(endpoint, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => null)) as { success?: boolean; data?: { removed?: boolean } } | null;
    if (res.ok && body?.success && body.data?.removed) return { ok: true, data: { removed: true } };
    return { ok: false, message: readErr(res, body, "되돌리지 못했습니다. 잠시 후 다시 시도해 주세요.", parseError), status: res.status };
  } catch {
    return { ok: false, message: "되돌리지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
}
