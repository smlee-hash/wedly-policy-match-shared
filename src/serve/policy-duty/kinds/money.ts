/** 「돈」 묶음 — 결과 → 약정 · 보증 → 수령 → 청구 → 입금. */
import { addBusinessDays, addDays, type IsDayOff } from "../../policy-deadline/business-days";
import { placeOf } from "../../policy-journey/rules";
import type { CustomerFacts, JourneyFact, OutcomeFact } from "../facts";
import { joinKey } from "../id";
import { DUTY_LIMITS } from "../limits";
import { defineKind, followUpOf, hasGuaranteeStage, kstOn, ofPolicy, sinceUntil, WAIT_REASONS, waitOf, workdayFrom, type DutyDraft } from "./define";

export const sameTry = (row: Pick<JourneyFact, "bucketKey" | "attempt">, o: Pick<OutcomeFact, "bucketKey" | "attempt">): boolean =>
  o.bucketKey === row.bucketKey && (o.attempt ?? 1) === row.attempt;

type Base = Pick<DutyDraft, "target" | "policy" | "version" | "facts" | "ref">;

/** 성과 줄에서 나온 초안의 자리 — 이어진 단계 줄이 있으면 그 정책, 없으면 성과 기록 하나. */
export function ofOutcome(o: OutcomeFact, journeys: readonly JourneyFact[]): Base & { version: number } {
  const row = journeys.find((journey) => sameTry(journey, o));
  const ref = { kind: "outcome", id: o.id } as const;
  if (!row) return { target: `o:${o.id}`, version: o.version, ref, facts: { policy: o.name } };
  // 저장이 성과 줄과 이은 단계 줄을 함께 고친다.
  return { ...ofPolicy(row), version: row.version + o.version, ref, facts: {} };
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

/** 공고에 결과가 나오는 날이 있으면 두 주를 세지 않고 그날 본다. */
function onResultDay(draft: DutyDraft, { terms }: Pick<CustomerFacts, "terms">, isDayOff: IsDayOff): DutyDraft {
  const resultOn = terms?.find((one) => one.bucketKey === draft.policy?.bucketKey)?.resultOn ?? null;
  if (resultOn === null || resultOn < draft.since) return draft;
  const dueOn = workdayFrom(resultOn, isDayOff);
  return { ...draft, reason: "result_day", dueOn, facts: { ...draft.facts, resultOn }, ...(dueOn === resultOn && { pill: { tone: "plain", kind: "result" } }) };
}

/** 돈이 들어오기로 한 날을 적어 두었으면 두 주를 세지 않고 그날 본다. */
function onCashDay(draft: DutyDraft, { terms }: Pick<CustomerFacts, "terms">, isDayOff: IsDayOff): DutyDraft {
  const cashOn = terms?.find((one) => one.bucketKey === draft.policy?.bucketKey)?.cashOn ?? null;
  if (cashOn === null || cashOn < draft.since) return draft;
  return { ...draft, reason: "cash_day", dueOn: workdayFrom(cashOn, isDayOff), facts: { ...draft.facts, cashOn } };
}

/** 선정된 것을 고객에게 바로 알린다. 두 주가 지나도록 알리지 않았으면 늦은 일이다. */
function tell(draft: DutyDraft, facts: Pick<CustomerFacts, "marks">, today: string): DutyDraft {
  const told = savedMarks(draft, facts)
    .filter((mark) => !mark.missed && !mark.blocked && mark.wrote !== "delay" && mark.state !== "dropped")
    .map((mark) => mark.on)
    .sort()
    .at(-1);
  return { ...draft, ...sinceUntil(draft.since, draft.dueOn, today), ...(told && { facts: { ...draft.facts, toldOn: told } }) };
}

type Told = Pick<DutyDraft, "target" | "policy" | "since">;

/** 선정된 뒤 약정 · 보증 줄에 남긴 표시. */
const savedMarks = ({ target, policy, since }: Told, { marks }: Pick<CustomerFacts, "marks">) =>
  (marks ?? []).filter((mark) => mark.key === joinKey("contract", target, policy?.attempt ?? 1) && mark.on >= since);

/** 선정을 알리고 끝냈나. */
export const isTold = (draft: Told, facts: Pick<CustomerFacts, "marks">): boolean => savedMarks(draft, facts).some((mark) => mark.state === "done");

/** 새 파일이 올라왔거나 담당자가 다시 볼 날을 정했으면 두 주를 채우지 않고 그 날 본다. */
function sooner(draft: DutyDraft, row: JourneyFact | undefined, isDayOff: IsDayOff): DutyDraft {
  if (row?.newFileOn) {
    const on = row.newFileOn;
    return { ...draft, pill: undefined, since: on, reason: "new_file", dueOn: workdayFrom(on, isDayOff), facts: { ...draft.facts, fileOn: on } };
  }
  if (!row || row.followUpOn === null) return draft;
  const { reason, facts } = waitOf(row);
  return {
    ...draft,
    ...followUpOf(row),
    pill: undefined,
    reason,
    dueOn: row.followUpOn,
    facts: { ...draft.facts, ...facts },
    ...(row.laterAt && { stageAt: row.laterAt }),
  };
}

export const review = defineKind({
  kind: "review",
  card: "money",
  group: "money",
  needs: ["journeys", "outcomes"],
  uses: ["terms"],
  reasons: ["applied_waiting", "result_day", "new_file", ...WAIT_REASONS],
  doneWhen: "result_saved",
  contact: "phone",
  fields: ["result"],
  find(facts, { isDayOff }) {
    const { journeys, outcomes } = facts;
    const rows = journeys
      .filter((row) => placeOf(row) === "applied" && !outcomes.some((o) => sameTry(row, o)))
      .map((row) => {
        const since = kstOn(row.appliedAt) ?? kstOn(row.decidedAt) ?? row.firstSeenOn;
        return sooner(onResultDay(waiting(ofPolicy(row), since, "appliedOn", "applied_waiting", isDayOff), facts, isDayOff), row, isDayOff);
      });
    const records = outcomes.flatMap((o) => {
      if (o.stage !== "applied" || !o.appliedOn || o.selectedOn || o.guaranteedOn || o.receivedOn || o.failedOn) return [];
      const draft = waiting(ofOutcome(o, journeys), o.appliedOn, "appliedOn", "applied_waiting", isDayOff, [`review:${o.id}`]);
      // 단계가 뒤처진 줄의 날은 신청하기 전에 정한 것이다.
      return [sooner(onResultDay(draft, facts, isDayOff), journeys.find((row) => sameTry(row, o) && placeOf(row) === "applied"), isDayOff)];
    });
    return [...rows, ...records];
  },
});

export const contract = defineKind({
  kind: "contract",
  card: "money",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["selected_waiting", "selected_tell", "not_answered"],
  retries: true,
  doneWhen: "guaranteed_saved",
  contact: "phone",
  fields: ["date"],
  find(facts, { today, isDayOff }) {
    const { journeys, outcomes } = facts;
    // 성과 기록이 없으면 종류를 모른다 — 선정이면 약정 · 보증부터 묻는다.
    const rows = journeys
      .filter((row) => placeOf(row) === "won" && !outcomes.some((o) => sameTry(row, o)))
      .map((row) => {
        const since = row.closedOn ?? kstOn(row.decidedAt) ?? row.firstSeenOn;
        return tell(waiting(ofPolicy(row), since, "selectedOn", "selected_waiting", isDayOff), facts, today);
      });
    const records = outcomes.flatMap((o) => {
      if (o.stage !== "selected" || !o.selectedOn || o.receivedOn || o.failedOn) return [];
      const base = ofOutcome(o, journeys);
      if (hasGuaranteeStage(o)) {
        return [tell(waiting(base, o.selectedOn, "selectedOn", "selected_waiting", isDayOff, [`contract:${o.id}:selected`]), facts, today)];
      }
      // 약정이 없는 종류는 알리기만 한다. 알렸거나 두 주가 지나면 돈이 들어왔는지 보는 일이 맡는다.
      const draft = waiting(base, o.selectedOn, "selectedOn", "selected_tell", isDayOff);
      return o.noMoney || today >= draft.dueOn || isTold(draft, facts) ? [] : [tell(draft, facts, today)];
    });
    return [...rows, ...records];
  },
});

export const received = defineKind({
  kind: "received",
  card: "money",
  group: "money",
  needs: ["journeys", "outcomes"],
  uses: ["terms"],
  reasons: ["guaranteed_waiting", "selected_waiting", "cash_day", "not_answered"],
  retries: true,
  doneWhen: "received_saved",
  contact: "phone",
  fields: ["date"],
  find(facts, { isDayOff }) {
    const { journeys, outcomes } = facts;
    return outcomes.flatMap((o) => {
      const marks = [`contract:${o.id}:${o.stage}`];
      if (o.stage === "guaranteed" && o.guaranteedOn) {
        return [onCashDay(waiting(ofOutcome(o, journeys), o.guaranteedOn, "guaranteedOn", "guaranteed_waiting", isDayOff, marks), facts, isDayOff)];
      }
      if (o.stage === "selected" && o.selectedOn && !hasGuaranteeStage(o) && !o.noMoney) {
        return [onCashDay(waiting(ofOutcome(o, journeys), o.selectedOn, "selectedOn", "selected_waiting", isDayOff, marks), facts, isDayOff)];
      }
      return [];
    });
  },
});

export const invoice = defineKind({
  kind: "invoice",
  card: "money",
  group: "money",
  needs: ["journeys", "outcomes"],
  reasons: ["not_claimed", "not_answered"],
  retries: true,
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
          // 청구를 저장해도 성과의 판은 그대로다. 같은 화면에서 두 번 청구하지 못하게 청구 줄의 판도 본다.
          version: base.version + o.claimsVersion,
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
  card: "money",
  group: "money",
  needs: ["claims"],
  reasons: ["not_paid", "settle_unpaid", "not_answered"],
  retries: true,
  doneWhen: "paid_saved",
  contact: "phone",
  fields: ["date"],
  find({ claims }, { isDayOff }) {
    return claims
      .filter((claim) => claim.paidOn === null)
      .map(({ unsettled, ...claim }): DutyDraft => ({
        target: `claim:${claim.id}`,
        ref: unsettled ? { kind: "outcome", id: unsettled.outcomeId } : { kind: "claim", id: claim.id },
        since: claim.since,
        dueOn: claim.dueOn ?? workdayFrom(addDays(claim.since, DUTY_LIMITS.paidDays), isDayOff),
        reason: unsettled ? "settle_unpaid" : "not_paid",
        facts: {
          claimedOn: claim.claimedOn,
          policy: claim.name,
          ...(unsettled && { receivedOn: unsettled.receivedOn }),
          ...(claim.money?.paid &&
            claim.money.paid > 0 &&
            (claim.money.fee === null || claim.money.paid < claim.money.fee) && { partial: 1 }),
        },
        version: claim.version,
      }));
  },
});
