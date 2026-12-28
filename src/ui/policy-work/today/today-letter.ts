// 글이 언제 나가는지 말하는 글. 저녁에 보낸 글은 다음 날 아침에 나가므로 그 시각을 그대로 적는다.
import { addDays } from "../../../serve/policy-deadline/business-days";
import type { WorkToast } from "../screen-types";
import type { SentLetter } from "../work-api";
import { seoulTime } from "./today-plan";
import type { SavePlan } from "./today-outs";
import { clockText, longDayWeek } from "./today-text";

const HOURS_9 = 9 * 60 * 60 * 1000;

/** 「내일 오전 9시」. 읽을 수 없는 시각이면 빈 글. */
export function whenText(at: string | null, today: string): string {
  const time = at === null ? Number.NaN : Date.parse(at);
  if (Number.isNaN(time)) return "";
  const day = new Date(time + HOURS_9).toISOString().slice(0, 10);
  const name = day === today ? "오늘" : day === addDays(today, 1) ? "내일" : longDayWeek(day);
  return `${name} ${clockText(seoulTime(new Date(time)))}`;
}

/** 되돌리지 못했을 때의 알림. 글은 이미 멈췄으면(`stopped`) 그것도 말한다. */
export function undoFailed(error: unknown, stopped = false): WorkToast {
  const { message } = error as Error;
  if (!stopped) return { text: "되돌리지 못했어요", note: message, tone: "error" };
  return { text: "글은 멈췄지만 저장은 되돌리지 못했어요", note: `${message} 「오늘 끝낸 일」에서 다시 되돌려 주세요.`, tone: "error" };
}

/** 저장한 뒤의 알림. 아직 안 나간 글을 보냈다고 하지 않는다. */
export function letterToast(company: string, plan: SavePlan, sent: SentLetter | null, today: string): { text: string; note: string } {
  const when = sent?.state === "scheduled" ? whenText(sent.at, today) || "아침" : "";
  const head = company.trim() ? `${company.trim()} · ` : "";
  if (!when) return { text: `${head}${plan.label}`, note: plan.after };
  if (plan.label === "문자 보냄") return { text: `${head}${when}에 보내요`, note: plan.after };
  return { text: `${head}${plan.label}`, note: `글은 ${when}에 가요. ${plan.after}` };
}
