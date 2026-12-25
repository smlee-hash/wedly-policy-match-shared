/** 「돈」 묶음 — 결과 → 약정 · 보증 → 수령 → 청구 → 입금. */
import { addBusinessDays, addDays, type IsDayOff } from "../../policy-deadline/business-days";
import { placeOf } from "../../policy-journey/rules";
import type { JourneyFact, OutcomeFact } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { defineKind, hasGuaranteeStage, kstOn, ofPolicy, WAIT_REASONS, waitOf, workdayFrom, type DutyDraft } from "./define";

const sameTry = (row: JourneyFact, o: OutcomeFact): boolean => o.bucketKey === row.bucketKey && o.attempt === row.attempt;

type Base = Pick<DutyDraft, "target" | "policy" | "version" | "facts" | "ref">;

/** 성과 줄에서 나온 초안의 자리 — 이어진 단계 줄이 있으면 그 정책, 없으면 성과 기록 하나. */
function ofOutcome(o: OutcomeFact, journeys: readonly JourneyFact[]): Base {
  const row = journeys.find((journey) => sameTry(journey, o));
  const own = { version: o.version, ref: { kind: "outcome", id: o.id } } as const;
  return row ? { ...ofPolicy(row), ...own, facts: {} } : { target: `o:${o.id}`, ...own, facts: { policy: o.name } };
}

/** 결과가 나오기를 기다리는 두 주 — 날짜 이름은 까닭 글에 그대로 들어간다. */
function waiting(
  base: Base,
  since: string,
  dateName: string,
  reason: string,
  isDayOff: IsDayOff,
  oldMarks: string[] = [],
): DutyDraft {
  const dueOn = workdayFrom(addDays(since, DUTY_LIMITS.resultDays), isDayOff);
  return { ...base, since, reason, dueOn, facts: { ...base.facts, [dateName]: since }, oldMarks };
}

/** 담당자가 다시 볼 날을 정했으면 두 주를 채우지 않고 그 날 본다. */
function postponed(draft: DutyDraft, row: JourneyFact | undefined): DutyDraft {
  if (!row || row.followUpOn === null) return draft;
  const { reason, facts } = waitOf(row);
  return { ...draft, reason, dueOn: row.followUpOn, facts: { ...draft.facts, ...facts } };
}

export const review = defineKind({
  kind: "review",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["applied_waiting", ...WAIT_REASONS],
  doneWhen: "result_saved",
  contact: "phone",
  fields: ["result"],
  find({ journeys, outcomes }, { isDayOff }) {
    const rows = journeys
      .filter((row) => placeOf(row) === "applied" && !outcomes.some((o) => sameTry(row, o)))
      .map((row) => {
        const since = kstOn(row.appliedAt) ?? kstOn(row.decidedAt) ?? row.firstSeenOn;
        return postponed(waiting(ofPolicy(row), since, "appliedOn", "applied_waiting", isDayOff), row);
      });
    const records = outcomes.flatMap((o) => {
      if (o.stage !== "applied" || !o.appliedOn || o.selectedOn || o.guaranteedOn || o.receivedOn || o.failedOn) return [];
      const draft = waiting(ofOutcome(o, journeys), o.appliedOn, "appliedOn", "applied_waiting", isDayOff, [`review:${o.id}`]);
      // 단계가 뒤처진 줄의 날은 신청하기 전에 정한 것이다.
      return [postponed(draft, journeys.find((row) => sameTry(row, o) && placeOf(row) === "applied"))];
    });
    return [...rows, ...records];
  },
});

export const contract = defineKind({
  kind: "contract",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["selected_waiting"],
  doneWhen: "guaranteed_saved",
  contact: "phone",
  fields: ["date"],
  find({ journeys, outcomes }, { isDayOff }) {
    // 성과 기록이 없으면 종류를 모른다 — 선정이면 약정 · 보증부터 묻는다.
    const rows = journeys
      .filter((row) => placeOf(row) === "won" && !outcomes.some((o) => sameTry(row, o)))
      .map((row) => {
        const since = row.closedOn ?? kstOn(row.decidedAt) ?? row.firstSeenOn;
        return waiting(ofPolicy(row), since, "selectedOn", "selected_waiting", isDayOff);
      });
    const records = outcomes.flatMap((o) =>
      o.stage === "selected" && o.selectedOn && !o.receivedOn && !o.failedOn && hasGuaranteeStage(o)
        ? [waiting(ofOutcome(o, journeys), o.selectedOn, "selectedOn", "selected_waiting", isDayOff, [`contract:${o.id}:selected`])]
        : [],
    );
    return [...rows, ...records];
  },
});

export const received = defineKind({
  kind: "received",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["guaranteed_waiting", "selected_waiting"],
  doneWhen: "received_saved",
  contact: "phone",
  fields: ["date"],
  find({ journeys, outcomes }, { isDayOff }) {
    return outcomes.flatMap((o) => {
      const marks = [`contract:${o.id}:${o.stage}`];
      if (o.stage === "guaranteed" && o.guaranteedOn) {
        return [waiting(ofOutcome(o, journeys), o.guaranteedOn, "guaranteedOn", "guaranteed_waiting", isDayOff, marks)];
      }
      if (o.stage === "selected" && o.selectedOn && !hasGuaranteeStage(o)) {
        return [waiting(ofOutcome(o, journeys), o.selectedOn, "selectedOn", "selected_waiting", isDayOff, marks)];
      }
      return [];
    });
  },
});

export const invoice = defineKind({
  kind: "invoice",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["not_claimed"],
  doneWhen: "claim_saved",
  contact: "talk",
  fields: ["date"],
  find({ journeys, outcomes }, { isDayOff }) {
    return outcomes.flatMap((o): DutyDraft[] => {
      if (!o.needsClaim || !o.receivedOn) return [];
      const base = ofOutcome(o, journeys);
      return [
        {
          ...base,
          since: o.receivedOn,
          dueOn: addBusinessDays(o.receivedOn, DUTY_LIMITS.invoiceWorkdays, isDayOff),
          reason: "not_claimed",
          facts: { ...base.facts, receivedOn: o.receivedOn },
        },
      ];
    });
  },
});

export const paid = defineKind({
  kind: "paid",
  group: "money",
  needs: ["claims"],
  reasons: ["not_paid"],
  doneWhen: "paid_saved",
  contact: "phone",
  fields: ["date"],
  find({ claims }, { isDayOff }) {
    return claims
      .filter((claim) => claim.paidOn === null)
      .map((claim): DutyDraft => ({
        target: `claim:${claim.id}`,
        ref: { kind: "claim", id: claim.id },
        since: claim.since,
        dueOn: claim.dueOn ?? workdayFrom(addDays(claim.since, DUTY_LIMITS.paidDays), isDayOff),
        reason: "not_paid",
        facts: { claimedOn: claim.claimedOn, policy: claim.name },
        version: claim.version,
      }));
  },
});
