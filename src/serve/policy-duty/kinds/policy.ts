/** 「정책」 묶음 — 신청 · 고객 답 · 안내. */
import { addBusinessDays } from "../../policy-deadline/business-days";
import { placeOf } from "../../policy-journey/rules";
import { DUTY_LIMITS } from "../limits";
import { lacksAny, needsOf, rowsOf } from "../prep";
import type { DutyAsk } from "../types";
import { beforeClose, daysBeforeClose, defineKind, followUpOf, isLive, kstOn, ofPolicy, sinceUntil, WAIT_REASONS, waitOf, type DutyDraft } from "./define";
import { guideDrafts, materialAsk } from "./drafts";

/** 고객에게 더 받을 것이 있을 때만 — 못 들은 답이 앞이고, 서류는 받은 것도 함께 보인다. */
function lackAsks(bucketKey: string, facts: Parameters<typeof needsOf>[1]): DutyAsk[] {
  const needs = needsOf(bucketKey, facts);
  if (!lacksAny(needs)) return [];
  return [
    ...rowsOf(bucketKey, facts).filter((row) => row.ask !== "").map(materialAsk),
    ...needs.docs.map(({ key, name, got }) => ({ factKey: key, label: name, doc: name, ask: "", policyCount: 1, got })),
  ];
}

export const apply = defineKind({
  kind: "apply",
  card: "apply",
  group: "policy",
  needs: ["journeys", "outcomes"],
  uses: ["policyDocs", "materials"],
  reasons: ["apply_before_close", "apply_open_ended", "apply_closed", ...WAIT_REASONS],
  doneWhen: "applied",
  contact: "docs",
  fields: [],
  find(facts, { today, isDayOff }) {
    const { journeys, outcomes, policyDocs } = facts;
    return journeys
      .filter((row) => placeOf(row) === "go" && !outcomes.some((o) => o.bucketKey === row.bucketKey && o.attempt === row.attempt))
      .map((row): DutyDraft => {
        const since = kstOn(row.decidedAt) ?? row.firstSeenOn;
        const { applyEnd, followUpOn } = row;
        const read = policyDocs?.find((one) => one.bucketKey === row.bucketKey);
        const shown = { decidedOn: since, applyEnd, docsLeft: read?.left ?? null, docsAll: read?.docs.length ?? null };
        const base = { ...ofPolicy(row), since, applyEnd, facts: shown, asks: lackAsks(row.bucketKey, facts) };
        if (applyEnd !== null && applyEnd < today) return { ...base, reason: "apply_closed", dueOn: applyEnd };
        if (followUpOn !== null) {
          const wait = waitOf(row);
          return {
            ...base,
            ...followUpOf(row),
            reason: wait.reason,
            facts: { ...shown, ...wait.facts },
            dueOn: beforeClose(followUpOn, applyEnd, isDayOff),
            ...(row.laterAt && { stageAt: row.laterAt }),
          };
        }
        // 신청하기로 한 날부터 바로 받고 준비한다. 기한을 넘겨야 늦은 일이다.
        const limit =
          applyEnd === null
            ? addBusinessDays(since, DUTY_LIMITS.applyOpenWorkdays, isDayOff)
            : daysBeforeClose(applyEnd, DUTY_LIMITS.applyBeforeCloseWorkdays, isDayOff);
        return { ...base, reason: applyEnd === null ? "apply_open_ended" : "apply_before_close", ...sinceUntil(since, limit, today) };
      });
  },
});

export const answer = defineKind({
  kind: "answer",
  card: "talk",
  group: "policy",
  needs: ["journeys"],
  reasons: ["no_answer", "thinking", ...WAIT_REASONS],
  doneWhen: "answered",
  contact: "phone",
  fields: ["result"],
  raises: true,
  find({ journeys }, { today, isDayOff }) {
    return journeys.flatMap((row): DutyDraft[] => {
      const place = placeOf(row);
      if (!isLive(row, today) || (place !== "guided" && place !== "hold")) return [];
      const since = kstOn(place === "guided" ? row.guidedAt : row.decidedAt) ?? row.firstSeenOn;
      const { applyEnd, followUpOn } = row;
      const wait = followUpOn === null ? null : waitOf(row);
      let dueOn: string;
      if (followUpOn !== null) {
        dueOn = beforeClose(followUpOn, applyEnd, isDayOff);
      } else {
        dueOn = addBusinessDays(since, DUTY_LIMITS.answerWorkdays, isDayOff);
        const lastDay = applyEnd === null ? null : daysBeforeClose(applyEnd, 1, isDayOff);
        if (lastDay !== null && lastDay < dueOn) dueOn = lastDay;
      }
      return [
        {
          ...ofPolicy(row),
          ...followUpOf(row),
          // 고객의 답이나 안 받은 전화가 있으면 다시 연락하는 일이다.
          group: place === "hold" || wait?.reason === "not_answered" ? "contact" : "policy",
          since,
          applyEnd,
          reason: wait?.reason ?? (place === "guided" ? "no_answer" : "thinking"),
          dueOn: dueOn < since ? since : dueOn,
          facts: { ...(place === "guided" ? { guidedOn: since } : { answeredOn: since }), ...wait?.facts },
          ...(followUpOn !== null && row.laterAt && { stageAt: row.laterAt }),
        },
      ];
    });
  },
});

export const guide = defineKind({
  kind: "guide",
  card: "talk",
  group: "policy",
  needs: ["journeys", "turn"],
  reasons: ["guide_due", "guide_closing", "turn", ...WAIT_REASONS],
  doneWhen: "guided",
  contact: "phone",
  fields: ["memo"],
  find(facts, clock) {
    // 안내한 적이 없는 고객의 안내 줄은 「시작」 묶음이 맡는다.
    return facts.journeys.some((row) => row.guidedAt !== null) ? guideDrafts(facts, clock) : [];
  },
});
