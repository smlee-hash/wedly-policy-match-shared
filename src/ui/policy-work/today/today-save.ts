// 고른 결과를 저장하고, 방금 저장한 것을 되돌리는 길을 돌려준다.
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { WorkEndpoints } from "../endpoints";
import { saveDuty, saveJourney, type SaveMore } from "../work-api";
import type { SaveWay } from "./day-outs";

export type Undo = (() => Promise<unknown>) | null;

export const SAVE_OFF = "이 화면에서는 아직 저장할 수 없어요.";

/** 결과와 보낸 글이 있을 때만 그 칸을 보낸다. */
const moreOf = ({ outcome, sent }: SaveMore): SaveMore => ({ ...(outcome && { outcome }), ...(sent && { sent }) });

export async function sendPlan(
  endpoints: Pick<WorkEndpoints, "duty" | "journey">,
  line: DutyLine,
  item: WorkCase | null,
  plan: SaveWay & SaveMore & { label: string },
): Promise<Undo> {
  if (plan.via === "duty") {
    const url = endpoints.duty;
    if (!url) throw new Error(SAVE_OFF);
    await saveDuty(url, line, plan.save, plan.label, moreOf(plan));
    return () => saveDuty(url, line, { action: "undo", values: {} });
  }
  const url = endpoints.journey;
  if (!url || !item) throw new Error(SAVE_OFF);
  const saved = await saveJourney(url, item, plan.save, moreOf(plan));
  const eventId = saved?.eventIds?.[0];
  return eventId ? () => saveJourney(url, { ...item, version: saved.version ?? item.version }, { action: "undo", eventId }) : null;
}
