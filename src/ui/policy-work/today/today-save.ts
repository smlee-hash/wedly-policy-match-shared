// 고른 결과를 저장하고, 방금 저장한 것을 되돌리는 길을 돌려준다.
import { dutyId } from "../../../serve/policy-duty/id";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { WorkEndpoints } from "../endpoints";
import { saveDuty, saveJourney, type JourneySave, type SaveMore } from "../work-api";
import type { SaveWay } from "./day-outs";

export type Undo = (() => Promise<unknown>) | null;

export const SAVE_OFF = "이 화면에서는 아직 저장할 수 없어요.";

/** 결과와 보낸 글이 있을 때만 그 칸을 보낸다. */
const moreOf = ({ outcome, sent }: SaveMore): SaveMore => ({ ...(outcome && { outcome }), ...(sent && { sent }) });

/** 서버 `saveDuty` 가 감사 기록·`doneToday` 에 남기는 줄 번호. 신청 줄의 「모두 받음」은 `docs` 줄 번호로 적힌다. */
export function savedDutyId(line: DutyLine, plan: SaveWay): string {
  if (plan.via === "duty" && plan.save.action === "save" && line.kind === "apply" && line.bucketKey !== null) {
    return dutyId({ customerKey: line.customerKey, kind: "docs", target: line.bucketKey, attempt: line.attempt });
  }
  return line.id;
}

export async function sendPlan(
  endpoints: Pick<WorkEndpoints, "duty" | "journey">,
  line: DutyLine,
  item: WorkCase | null,
  plan: SaveWay & SaveMore & { label: string; alsoStage?: JourneySave },
): Promise<Undo> {
  if (plan.via === "duty") {
    const url = endpoints.duty;
    if (!url) throw new Error(SAVE_OFF);
    let stageUndo: Undo = null;
    if (plan.alsoStage && endpoints.journey && item) {
      const journeyUrl = endpoints.journey;
      const saved = await saveJourney(journeyUrl, item, plan.alsoStage, moreOf(plan));
      const eventId = saved?.eventIds?.[0];
      if (eventId) {
        const nextItem = { ...item, version: saved.version ?? item.version };
        stageUndo = () => saveJourney(journeyUrl, nextItem, { action: "undo", eventId });
      }
    }
    try {
      await saveDuty(url, line, plan.save, plan.label, moreOf(plan));
    } catch (error) {
      if (stageUndo) await stageUndo().catch(() => undefined);
      throw error;
    }
    const savedId = savedDutyId(line, plan);
    const undoLine = savedId === line.id ? line : { ...line, id: savedId };
    return async () => {
      await saveDuty(url, undoLine, { action: "undo", values: {} });
      if (stageUndo) await stageUndo();
    };
  }
  const url = endpoints.journey;
  if (!url || !item) throw new Error(SAVE_OFF);
  const saved = await saveJourney(url, item, plan.save, moreOf(plan));
  const eventId = saved?.eventIds?.[0];
  return eventId ? () => saveJourney(url, { ...item, version: saved.version ?? item.version }, { action: "undo", eventId }) : null;
}
