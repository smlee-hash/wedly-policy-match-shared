/** 「정책」 묶음 — 신청 · 고객 답 · 안내. */
import { addBusinessDays, subBusinessDays } from "../../policy-deadline/business-days";
import { placeOf } from "../../policy-journey/rules";
import { DUTY_LIMITS } from "../limits";
import { defineKind, isLive, kstOn, ofPolicy, type DutyDraft } from "./define";
import { guideDrafts } from "./drafts";

export const apply = defineKind({
  kind: "apply",
  group: "policy",
  needs: ["journeys", "outcomes"],
  reasons: ["apply_before_close", "apply_open_ended", "apply_closed", "asked_later"],
  doneWhen: "applied",
  contact: "docs",
  fields: [],
  find({ journeys, outcomes }, { today, isDayOff }) {
    return journeys
      .filter((row) => placeOf(row) === "go" && !outcomes.some((o) => o.bucketKey === row.bucketKey && o.attempt === row.attempt))
      .map((row): DutyDraft => {
        const since = kstOn(row.decidedAt) ?? row.firstSeenOn;
        const { applyEnd, followUpOn } = row;
        const base = {
          ...ofPolicy(row),
          since,
          applyEnd,
          facts: { decidedOn: since, applyEnd },
        };
        if (applyEnd !== null && applyEnd < today) return { ...base, reason: "apply_closed", dueOn: applyEnd };
        if (followUpOn !== null) {
          return { ...base, reason: "asked_later", dueOn: applyEnd !== null && followUpOn > applyEnd ? applyEnd : followUpOn };
        }
        if (applyEnd === null) {
          return { ...base, reason: "apply_open_ended", dueOn: addBusinessDays(since, DUTY_LIMITS.applyOpenWorkdays, isDayOff) };
        }
        const before = subBusinessDays(applyEnd, DUTY_LIMITS.applyBeforeCloseWorkdays, isDayOff);
        return { ...base, reason: "apply_before_close", dueOn: before < since ? since : before };
      });
  },
});

export const answer = defineKind({
  kind: "answer",
  group: "policy",
  needs: ["journeys"],
  reasons: ["no_answer", "thinking", "asked_later"],
  doneWhen: "answered",
  contact: "phone",
  fields: ["result"],
  find({ journeys }, { today, isDayOff }) {
    return journeys.flatMap((row): DutyDraft[] => {
      const place = placeOf(row);
      if (!isLive(row, today) || (place !== "guided" && place !== "hold")) return [];
      const since = kstOn(place === "guided" ? row.guidedAt : row.decidedAt) ?? row.firstSeenOn;
      const { applyEnd, followUpOn } = row;
      let dueOn: string;
      if (followUpOn !== null) {
        dueOn = applyEnd !== null && followUpOn > applyEnd ? applyEnd : followUpOn;
      } else {
        dueOn = addBusinessDays(since, DUTY_LIMITS.answerWorkdays, isDayOff);
        const lastDay = applyEnd === null ? null : subBusinessDays(applyEnd, 1, isDayOff);
        if (lastDay !== null && lastDay < dueOn) dueOn = lastDay;
      }
      return [
        {
          ...ofPolicy(row),
          since,
          applyEnd,
          reason: followUpOn !== null ? "asked_later" : place === "guided" ? "no_answer" : "thinking",
          dueOn: dueOn < since ? since : dueOn,
          facts: place === "guided" ? { guidedOn: since } : { answeredOn: since },
        },
      ];
    });
  },
});

export const guide = defineKind({
  kind: "guide",
  group: "policy",
  needs: ["journeys", "turn"],
  reasons: ["guide_due", "guide_closing", "turn", "asked_later"],
  doneWhen: "guided",
  contact: "phone",
  fields: ["memo"],
  find(facts, clock) {
    // 안내한 적이 없는 고객의 안내 줄은 「시작」 묶음이 맡는다.
    return facts.journeys.some((row) => row.guidedAt !== null) ? guideDrafts(facts, clock) : [];
  },
});
