// 신호 표 한 줄 → 「내가 할 일」 한 줄의 글(업체 이름 옆에 붙는 내용). 해당 없으면 null. 순수 함수다.
// 없는 값은 지어내지 않고 짧은 말로 적는다.
import { kstDateKey } from "../policy-deadline/kst";
import type { KpiKey, KpiReasonDetail, TodoRow } from "./types";

/** 위험 사유 이름표. 여기 없는 코드는 건너뛴다(앱이 새 코드를 먼저 넣어도 깨지지 않게). */
const REASON_LABELS: ReadonlyMap<string, string> = new Map([
  ["promise_missed", "약속 미이행"],
  ["policy_unguided", "정책 미안내"],
  ["followup_late", "팔로업 지연"],
  ["silent_30", "연락 끊김"],
  ["quiet_14", "14일 기록 없음"],
  ["no_next_promise", "후속 약속 없음"],
  ["no_filing_30", "30일 접수 없음"],
  ["customer_claim", "고객 신고"],
  ["stage_moved_silent", "증빙 모순"],
  ["no_action_after_start", "착수 뒤 활동 없음"],
  ["memo_repeat", "같은 메모 반복"],
  ["self_report_only", "자기 기입만 있음"],
  ["shared_phone", "번호 주인 확인 필요"],
  ["collect_off", "수집 미연동"],
]);

const CHANNELS: ReadonlyMap<string, string> = new Map([
  ["call", "전화"],
  ["phone", "전화"],
  ["kakao", "카카오톡"],
  ["email", "이메일"],
  ["sms", "문자"],
  ["visit", "방문"],
]);

const detailOf = (row: TodoRow, code: string): KpiReasonDetail => row.reasonDetail?.[code] ?? {};

/** 날짜만 온 값은 그대로, 시각까지 온 값은 한국 날짜로 — UTC 글을 앞에서 자르면 한국 새벽·아침 기록이 하루 앞으로 밀린다. */
function kstDayOf(value: string): string {
  const at = value.includes("T") ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime()) ? kstDateKey(at) : value.slice(0, 10);
}

function daysBetween(from: string, to: string): number | null {
  const gap = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${kstDayOf(from)}T00:00:00Z`);
  return Number.isNaN(gap) ? null : Math.round(gap / 86_400_000);
}

function contactText(row: TodoRow, today: string, limit: number): string | null {
  const since = row.lastContactDate ? daysBetween(row.lastContactDate, today) : null;
  const silent = ["silent_30", "quiet_14"].find((code) => row.reasons.includes(code));
  if (silent) {
    const days = detailOf(row, silent).days ?? since;
    return days === null ? "연락 기록 없음" : `${days}일째 연락 기록 없음`;
  }
  if (row.reasons.includes("no_next_promise")) return since === null ? "다음 약속 없음" : `${since}일째 다음 약속 없음`;
  return since !== null && since >= limit ? `${since}일째 연락 기록 없음` : null;
}

function feeText(row: TodoRow): string | null {
  if (row.feeState === "approved") return "승인 났지만 성공보수를 아직 받지 않음";
  if (row.feeState !== "waiting") return null;
  return row.feeFiled > 0 ? `60일 지났는데 접수 ${row.feeFiled}건뿐` : "60일 지났는데 접수 기록 없음";
}

function guideText(row: TodoRow): string | null {
  if (!row.reasons.includes("policy_unguided")) return null;
  const { title, count = 0 } = detailOf(row, "policy_unguided");
  const name = title?.trim();
  if (name) return count > 1 ? `${name} 외 ${count - 1}건 아직 안내 안 함` : `${name} 아직 안내 안 함`;
  return count > 0 ? `정책 ${count}건 아직 안내 안 함` : "정책 아직 안내 안 함";
}

function followupText(row: TodoRow): string | null {
  if (!row.reasons.includes("followup_late")) return null;
  const { title, days = 0 } = detailOf(row, "followup_late");
  const name = title?.trim();
  if (name) return days > 0 ? `${name} ${days}일 지남` : `${name} 기한 지남`;
  return days > 0 ? `할 일 ${days}일 지남` : "기한 지난 할 일 있음";
}

function promiseText(row: TodoRow): string | null {
  if (!row.reasons.includes("promise_missed")) return null;
  const { date, time, channel } = detailOf(row, "promise_missed");
  const parts = /^\d{4}-(\d{2})-(\d{2})/.exec(date ?? "");
  const when = parts ? [`${Number(parts[1])}/${Number(parts[2])}`, time?.trim()].filter(Boolean).join(" ") : "";
  const raw = channel?.trim() ?? "";
  // 모르는 영문 코드는 화면에 그대로 내보내지 않는다.
  const how = CHANNELS.get(raw.toLowerCase()) ?? (/[가-힣]/.test(raw) ? raw.replace("통화", "전화") : "");
  return [when, how, "약속을 지키지 않음"].filter(Boolean).join(" ");
}

function riskText(row: TodoRow): string | null {
  if (row.light !== "risk") return null;
  const labels = new Set(row.reasons.flatMap((code) => REASON_LABELS.get(code) ?? []));
  return labels.size > 0 ? [...labels].join(" · ") : "위험 신호가 있음";
}

/** `today` 는 한국 날짜(`YYYY-MM-DD`) — 「N일째」를 세는 기준이다. */
export function todoOf(metric: KpiKey, row: TodoRow, today: string): string | null {
  switch (metric) {
    case "fee60":
    case "fee90":
    case "feeAll":
      return feeText(row);
    case "contact7":
      return contactText(row, today, 7);
    case "contact14":
      return contactText(row, today, 14);
    case "guide":
      return guideText(row);
    case "followup":
      return followupText(row);
    case "promise":
      return promiseText(row);
    case "risk":
      return riskText(row);
  }
}
