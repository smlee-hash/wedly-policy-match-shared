// 「오늘 끝낸 일」을 되돌린다. 되돌릴 수 있는지는 서버가 알려 준 `undo` 로만 안다.
import type { DutyDone } from "../../../serve/policy-work/duty";
import type { WorkEndpoints } from "../endpoints";
import { saveDuty, saveJourney } from "../work-api";

/** 지금 되돌릴 수 없으면 null. */
export function undoDone(endpoints: Pick<WorkEndpoints, "duty" | "journey">, done: DutyDone | undefined): (() => Promise<unknown>) | null {
  if (!done?.undo) return null;
  const { undo, id, customerKey, bucketKey } = done;
  if (undo.by === "duty") {
    const url = endpoints.duty;
    return url ? () => saveDuty(url, { id, version: undo.version }, { action: "undo", values: {} }) : null;
  }
  const url = endpoints.journey;
  return url && bucketKey ? () => saveJourney(url, { customerKey, bucketKey, version: undo.version }, { action: "undo", eventId: undo.eventId }) : null;
}
