/** 「정책」 묶음 — 신청 · 고객 답 · 안내. */
import { addBusinessDays } from "../../policy-deadline/business-days";
import { docsDueOf } from "../../policy-deadline/docs-due";
import { placeOf } from "../../policy-journey/rules";
import { joinKey } from "../id";
import { DUTY_LIMITS } from "../limits";
import { lacksAny, needsOf, rowsOf } from "../prep";
import type { DutyAsk } from "../types";
import { beforeClose, daysBeforeClose, defineKind, followUpOf, isApplying, isLive, kstOn, ofPolicy, sinceUntil, WAIT_REASONS, waitOf, type DutyDraft } from "./define";
import { guideDrafts, materialAsk } from "./drafts";

/** 고객에게 더 받을 것이 있을 때만 — 못 들은 답이 앞이고, 서류는 받은 것도 함께 보인다. */
function lackAsks(bucketKey: string, facts: Parameters<typeof needsOf>[1]): DutyAsk[] {
  const needs = needsOf(bucketKey, facts);
  if (!lacksAny(needs)) return [];
  const waiting = new Set(needs.answers.map((one) => one.key));
  return [
    ...rowsOf(bucketKey, facts)
      .filter((row) => row.ask !== "" && waiting.has(row.factKey))
      .map(materialAsk),
    ...needs.docs.map(({ key, name, got }) => ({ factKey: key, label: name, doc: name, ask: "", policyCount: 1, got })),
  ];
}

export const apply = defineKind({
  kind: "apply",
  card: "apply",
  group: "policy",
  needs: ["journeys", "outcomes"],
  uses: ["policyDocs", "materials", "terms"],
  reasons: ["apply_before_close", "apply_open_ended", "apply_closed", ...WAIT_REASONS],
  doneWhen: "applied",
  contact: "docs",
  fields: [],
  find(facts, { today, isDayOff }) {
    const { journeys, outcomes, policyDocs, marks } = facts;
    return journeys
      .filter((row) => isApplying(row, outcomes, today))
      .map((row): DutyDraft => {
        const place = placeOf(row);
        const added = Boolean(row.addedOn);
        const since = place === "go" ? (kstOn(row.decidedAt) ?? row.firstSeenOn) : row.addedOn!;
        const { applyEnd, followUpOn } = row;
        const read = policyDocs?.find((one) => one.bucketKey === row.bucketKey);
        const asks = lackAsks(row.bucketKey, facts);
        const docsDue = asks.length > 0 ? docsDueOf(applyEnd, isDayOff) : null;
        const shown = { decidedOn: since, applyEnd, docsLeft: read?.left ?? null, docsAll: read?.docs.length ?? null, docsDue };
        const key = joinKey("apply", row.bucketKey, row.attempt);
        // 모자란 것을 다 받은 뒤에는 앞선 미루기 · 부재 · 막힘을 비우고 신청하기로 돌아온다.
        const cleared = (marks ?? []).find((m) => m.key === key && m.state === "done" && m.on >= since && (!row.laterAt || m.at > row.laterAt));
        // 길잡이에서 새로 만든 일은 만들기 전날 이전의 보류 · 부재 날짜만 무시하고, 만든 날부터의 미루기 · 부재는 지킨다.
        const waitedAfterAdd = place === "go" || (row.laterAt != null && (kstOn(new Date(row.laterAt)) ?? "") >= row.addedOn!);
        const policy = cleared || !waitedAfterAdd ? { ...ofPolicy(row), missedCount: undefined, blocked: undefined } : ofPolicy(row);
        const pill = added ? ({ tone: "new", kind: "made" } as const) : undefined;
        const base = { ...policy, since, applyEnd, facts: shown, asks, ...(pill && { pill }) };
        if (applyEnd !== null && applyEnd < today) return { ...base, reason: "apply_closed", dueOn: applyEnd };
        if (followUpOn !== null && !cleared && waitedAfterAdd) {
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
        // 신청하기로 한 날부터 바로 받고 준비한다. 받을 것이 남았으면 서류를 다 받을 날이, 다 받았으면 신청할 날이 기한이다.
        const limit =
          applyEnd === null
            ? addBusinessDays(since, DUTY_LIMITS.applyOpenWorkdays, isDayOff)
            : (docsDue ?? daysBeforeClose(applyEnd, DUTY_LIMITS.applyBeforeCloseWorkdays, isDayOff));
        return {
          ...base,
          reason: applyEnd === null ? "apply_open_ended" : "apply_before_close",
          ...sinceUntil(since, limit, today),
          ...(cleared && { stageAt: cleared.at }),
        };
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
      if (!isLive(row, today) || (place !== "guided" && place !== "hold") || Boolean(row.addedOn)) return [];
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
