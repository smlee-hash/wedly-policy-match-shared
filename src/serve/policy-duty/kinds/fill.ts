/** 「채우기」 묶음 — 그 밖의 자료 · 빠진 기록 · 돌아보기 · 통화 내용 · 다음 기회. */
import { addBusinessDays, addDays } from "../../policy-deadline/business-days";
import { placeOf } from "../../policy-journey/rules";
import type { CallFact, CustomerFacts, DutyClock, OutcomeFact } from "../facts";
import { DUTY_LIMITS } from "../limits";
import { defineKind, hasGuaranteeStage, isLive, kstOn, ofPolicy, WAIT_REASONS, waitOf, type DutyDraft } from "./define";
import { materialDrafts } from "./drafts";
import { sameTry } from "./money";

/** `since` 에서 근무일 며칠 안에 채우는 일 — 밀리면 하루 몫으로 나눈다. */
const fillBy = (since: string, { isDayOff }: DutyClock) => ({
  since,
  dueOn: addBusinessDays(since, DUTY_LIMITS.fillWorkdays, isDayOff),
  spread: true,
});

/** 무연락 경보가 켜진 고객의 전화는 하루 몫으로 미루지 않는다. 그 전화가 경보를 겸해 안부 줄이 따로 나오지 않는다. */
const mayWait = ({ customer, alarm }: Pick<CustomerFacts, "customer" | "alarm">): boolean => customer.finished || !alarm?.on;

const STAGE_DATE = new Map<string, (o: OutcomeFact) => string | null>([
  ["applied", (o) => o.appliedOn],
  ["selected", (o) => o.selectedOn],
  ["guaranteed", (o) => o.guaranteedOn],
  ["received", (o) => o.receivedOn],
  ["failed", (o) => o.failedOn],
]);

/** 뒤 단계의 날짜가 적혀 있는데 단계는 앞에 멈춘 줄 — 결과 · 돈 종류는 이런 줄을 내지 않는다. */
const isBehind = (o: OutcomeFact): boolean => {
  const ended = Boolean(o.receivedOn || o.failedOn);
  if (o.stage === "applied") return ended || Boolean(o.selectedOn || o.guaranteedOn);
  return o.stage === "selected" && hasGuaranteeStage(o) && ended;
};

export const docs = defineKind({
  kind: "docs",
  group: "fill",
  needs: ["contacts", "materials", "callDocs", "journeys"],
  reasons: ["materials_closing", "materials_stale", "materials_missing", "call_docs"],
  doneWhen: "file_judged",
  contact: "docs",
  fields: ["date"],
  markAs: "docs",
  spreads: true,
  find(facts, clock) {
    const { drafts, basic } = materialDrafts(facts, clock);
    return basic ? [] : drafts;
  },
});

export const fill = defineKind({
  kind: "fill",
  group: "fill",
  needs: ["outcomes"],
  uses: ["journeys"],
  reasons: ["no_date", "no_stage"],
  doneWhen: "outcome_filled",
  contact: "phone",
  fields: ["date"],
  spreads: true,
  find(facts, clock) {
    const { outcomes, journeys } = facts;
    return outcomes.flatMap((o): DutyDraft[] => {
      const dateOf = STAGE_DATE.get(o.stage);
      const dated = Boolean(dateOf?.(o));
      if (dated && !isBehind(o)) return [];
      return [
        {
          target: "",
          ...fillBy(o.changedOn, clock),
          spread: mayWait(facts),
          reason: dateOf && !dated ? "no_date" : "no_stage",
          facts: { policy: o.name, changedOn: o.changedOn },
          ref: { kind: "outcome", id: o.id },
          // 저장이 성과 줄과 이은 단계 줄을 함께 고친다.
          version: o.version + (journeys?.find((row) => sameTry(row, o))?.version ?? 0),
        },
      ];
    });
  },
});

export const deal = defineKind({
  kind: "deal",
  group: "fill",
  needs: ["contract"],
  reasons: ["no_contract_basis"],
  doneWhen: "contract_filled",
  contact: null,
  fields: [],
  spreads: true,
  find({ customer, contract }, clock) {
    if (customer.finished || contract.hasBasis) return [];
    return [{ target: "", ...fillBy(customer.startedOn ?? clock.today, clock), reason: "no_contract_basis" }];
  },
});

export const plan = defineKind({
  kind: "plan",
  group: "fill",
  needs: ["plans"],
  reasons: ["plan_open"],
  doneWhen: "plan_confirmed",
  contact: null,
  fields: [],
  spreads: true,
  find({ plans }, clock) {
    return plans.map((p): DutyDraft => ({
      target: "",
      ...fillBy(p.madeOn, clock),
      reason: "plan_open",
      facts: { name: p.name, madeOn: p.madeOn },
      ref: { kind: "plan", id: p.id },
      version: p.version,
    }));
  },
});

export const link = defineKind({
  kind: "link",
  group: "fill",
  needs: ["journeys"],
  reasons: ["record_elsewhere"],
  doneWhen: "linked",
  contact: "phone",
  fields: [],
  spreads: true,
  find(facts, clock) {
    return facts.journeys.flatMap((row): DutyDraft[] =>
      row.linkHint === null
        ? []
        : [
            {
              ...ofPolicy(row),
              ...fillBy(row.firstSeenOn, clock),
              spread: mayWait(facts),
              reason: "record_elsewhere",
              ref: { kind: "outcome", id: row.linkHint },
            },
          ],
    );
  },
});

export const proof = defineKind({
  kind: "proof",
  group: "fill",
  needs: ["proofs"],
  reasons: ["proof_redo", "proof_amount"],
  doneWhen: "proof_matched",
  contact: "docs",
  fields: [],
  find({ proofs }, { isDayOff }) {
    return proofs.map((p): DutyDraft => ({
      target: p.key,
      since: p.readOn,
      dueOn: addBusinessDays(p.readOn, DUTY_LIMITS.proofWorkdays, isDayOff),
      reason: p.redo ? "proof_redo" : "proof_amount",
      facts: { name: p.name, readOn: p.readOn },
      ref: { kind: "proof", id: p.key },
      version: p.version,
      oldMarks: [p.key],
    }));
  },
});

export const lookBack = defineKind({
  kind: "look_back",
  group: "fill",
  needs: ["journeys"],
  reasons: ["not_reviewed", ...WAIT_REASONS],
  doneWhen: "reviewed",
  contact: null,
  fields: [],
  spreads: true,
  find({ journeys }) {
    return journeys.flatMap((row): DutyDraft[] => {
      const place = placeOf(row);
      if ((place !== "lost" && place !== "won") || row.reviewed) return [];
      const day = row.closedOn ?? kstOn(row.decidedAt) ?? row.firstSeenOn;
      const base = { ...ofPolicy(row), since: day };
      if (row.followUpOn === null) {
        return [{ ...base, dueOn: day, spread: true, reason: "not_reviewed", facts: { closedOn: day } }];
      }
      const { reason, facts } = waitOf(row);
      return [{ ...base, dueOn: row.followUpOn, reason, facts: { closedOn: day, ...facts }, ...(row.laterAt && { stageAt: row.laterAt }) }];
    });
  },
});

const callDrafts = (calls: readonly CallFact[], clock: DutyClock): DutyDraft[] =>
  calls.map((call) => ({
    target: `c:${call.key}`,
    ...fillBy(call.on, clock),
    reason: call.trouble,
    facts: { calledOn: call.on },
    ref: { kind: "call", id: call.key },
  }));

export const callNote = defineKind({
  kind: "call_note",
  group: "fill",
  needs: ["calls"],
  reasons: ["no_text", "read_failed", "no_customer"],
  doneWhen: "note_saved",
  contact: null,
  fields: ["memo"],
  spreads: true,
  find: ({ calls }, clock) => callDrafts(calls, clock),
  loose: ({ calls }, clock) => callDrafts(calls, clock),
});

export const nextChance = defineKind({
  kind: "next_chance",
  group: "fill",
  needs: ["journeys", "turn"],
  reasons: ["finished", "all_closed"],
  doneWhen: "new_guide",
  contact: "phone",
  fields: ["memo"],
  spreads: true,
  find(facts, { today }) {
    const { customer, journeys, turn } = facts;
    const allClosed =
      journeys.length > 0 &&
      !journeys.some((row) => {
        const place = placeOf(row);
        if (place === "go" || place === "applied") return true;
        return isLive(row, today) && (place === "found" || place === "guided" || place === "hold");
      });
    if (!customer.finished && !allClosed) return [];
    const days = [
      customer.finishedOn,
      ...journeys.flatMap((row) => [row.closedOn, kstOn(row.decidedAt), kstOn(row.guidedAt), row.applyEnd]),
    ];
    // 아직 오지 않은 접수 마감에서 세면 기한이 날마다 밀린다.
    const since = days.filter((day): day is string => day !== null && day <= today).sort().at(-1) ?? customer.startedOn ?? today;
    const { nextOpenOn } = turn;
    return [
      {
        target: "",
        // 저장이 고객사 연락 상태를 고친다.
        version: customer.version,
        since,
        dueOn: nextOpenOn !== null && nextOpenOn > since ? nextOpenOn : addDays(since, DUTY_LIMITS.nextChanceDays),
        reason: customer.finished ? "finished" : "all_closed",
        spread: mayWait(facts),
      },
    ];
  },
});
