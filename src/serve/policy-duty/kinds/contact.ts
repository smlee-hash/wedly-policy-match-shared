/** 「연락」 묶음 — 약속 · 날짜 정하기 · 안부(목록의 맨 뒤). */
import { daysBetween } from "../../../customer-outcome/judgment";
import { addBusinessDays, subBusinessDays, type IsDayOff } from "../../policy-deadline/business-days";
import type { PromiseFact } from "../facts";
import { joinKey } from "../id";
import { DUTY_LIMITS } from "../limits";
import { firstWork, isSilent, quietOf } from "../silent";
import { defineKind, firstContactOn, workdayFrom, type DutyDraft } from "./define";

const oldMark = (p: PromiseFact): string[] => [`promise:${p.id}`];

/** 취소됐거나, 다시 연락하기로 한 약속이 지킨 것으로 읽힌 약속은 끝났다. */
const settled = (p: PromiseFact): boolean => p.state === "closed" || (p.state === "kept" && p.kind === "contact");

const firstMade = (a: PromiseFact, b: PromiseFact): number => (a.madeOn === b.madeOn ? (a.id < b.id ? -1 : 1) : a.madeOn < b.madeOn ? -1 : 1);

const keptSameDay = (p: PromiseFact): boolean => p.state === "kept" && p.dueOn === p.madeOn;

/** 고객이 있든 없든 약속 줄이 함께 갖는 것. */
const promiseDraft = (p: PromiseFact) => ({
  target: `m:${p.id}`,
  ref: { kind: "promise" as const, id: p.id },
  since: p.madeOn,
  reason: p.kind === "contact" ? "promised_contact" : "promised_work",
  facts: { what: p.what, madeOn: p.madeOn, dueTime: p.dueTime },
  oldMarks: oldMark(p),
  ...(p.dueOn !== null && p.dueTime && { time: { on: p.dueOn, at: p.dueTime } }),
});

/** 「다음 주쯤」처럼 앞날의 범위로 말했으면 그 첫 근무일. 「열흘 안에」처럼 말한 날부터 시작하는 범위는 마지막 날 그대로다. */
function shownOn({ madeOn, fromOn }: PromiseFact, dueOn: string, isDayOff: IsDayOff): string {
  if (fromOn === null || fromOn <= madeOn) return dueOn;
  const first = workdayFrom(fromOn, isDayOff);
  return first < dueOn ? first : dueOn;
}

export const promise = defineKind({
  kind: "promise",
  group: "contact",
  needs: ["promises", "contacts"],
  reasons: ["promised_contact", "promised_work"],
  doneWhen: "call_after_promise",
  contact: "phone",
  fields: ["memo", "date"],
  raises: true,
  agrees: true,
  recalls: true,
  find(facts, { isDayOff }) {
    const { customer, promises } = facts;
    const { lastOn } = facts.contacts;
    const firstOn = firstContactOn(facts);
    return promises.flatMap((p): DutyDraft[] => {
      if (settled(p) || p.state === "no_date" || p.dueOn === null) return [];
      // 하기로 한 일은 저장된 「지킴」을 그대로 믿지 않고 약속한 날 뒤의 연락을 본다.
      // 같은 날 하기로 한 일은 뒤의 연락이 있을 수 없어 저장된 판단을 받는다.
      if (keptSameDay(p)) return [];
      if (lastOn !== null && lastOn > p.madeOn && lastOn >= (p.fromOn ?? subBusinessDays(p.dueOn, 1, isDayOff))) return [];
      const draft = promiseDraft(p);
      return [
        {
          ...draft,
          dueOn: shownOn(p, p.dueOn, isDayOff),
          facts: { ...draft.facts, firstOn },
          // 저장하면 고객사의 연락 상태도 함께 바뀐다.
          version: p.version + customer.version,
          ...(p.retry ? { actedOn: p.madeOn } : { agreed: "customer" }),
        },
      ];
    });
  },
  // 누구인지 몰라 뒤의 연락은 볼 수 없다. 날짜 없는 약속도 「날짜 정하기」 없이 여기서 한 줄만 낸다.
  loose({ promises }, { isDayOff }) {
    return promises
      .filter((p) => !settled(p) && !keptSameDay(p))
      .map((p): DutyDraft => ({
        ...promiseDraft(p),
        dueOn:
          p.state === "no_date" || p.dueOn === null
            ? addBusinessDays(p.madeOn, DUTY_LIMITS.setDateWorkdays, isDayOff)
            : shownOn(p, p.dueOn, isDayOff),
        version: p.version,
      }));
  },
});

export const setDate = defineKind({
  kind: "set_date",
  group: "contact",
  needs: ["promises", "contacts"],
  reasons: ["no_date"],
  doneWhen: "date_set",
  contact: "phone",
  fields: ["when"],
  recalls: true,
  find({ promises, contacts }, { isDayOff }) {
    const { lastOn } = contacts;
    // 날짜가 빈 약속은 저장된 상태가 무엇이든 여기서 받는다 — 어느 쪽에도 안 나오면 말없이 빠진다.
    // 고객에게 물어볼 것은 하나라 약속이 여럿이어도 한 줄이다.
    return promises
      .filter((p) => !settled(p) && (p.state === "no_date" || p.dueOn === null) && (lastOn === null || lastOn <= p.madeOn))
      .sort(firstMade)
      .map((p): DutyDraft => ({
        target: "",
        ref: { kind: "promise", id: p.id },
        promise: { id: p.id, what: p.what, madeOn: p.madeOn },
        since: p.madeOn,
        dueOn: addBusinessDays(p.madeOn, DUTY_LIMITS.setDateWorkdays, isDayOff),
        reason: "no_date",
        facts: { what: p.what, madeOn: p.madeOn },
        version: p.version,
        // 표시의 열쇠가 약속이 아니라 고객 것이라, 표시를 남긴 뒤에 적힌 약속에는 걸지 않는다.
        stageAt: p.createdAt,
        // 약속마다 한 줄이던 때 남긴 표시.
        oldMarks: [...oldMark(p), joinKey("set_date", `m:${p.id}`, 1)],
      }));
  },
});

export const checkIn = defineKind({
  kind: "check_in",
  group: "contact",
  needs: ["contacts"],
  uses: ["alarm"],
  reasons: ["silent"],
  doneWhen: "call_linked",
  contact: "talk",
  fields: ["memo", "date"],
  last: true,
  raises: "always",
  find(facts, { today }, open) {
    const { customer, alarm } = facts;
    const quiet = quietOf(facts);
    const { since, silentOn, talked: lastOn } = quiet;
    if (customer.finished || since === null || silentOn === null) return [];
    const base = { target: "", since, reason: "silent", version: customer.version };
    if (isSilent(customer.finished, quiet, open, today)) {
      // 지금 단계에 맞는 할 일이 있으면 그 일이 안부를 겸한다.
      if (firstWork(open, today) !== null) return [];
      return [{ ...base, dueOn: silentOn, backlog: true, facts: { days: daysBetween(since, today), lastOn } }];
    }
    // 관제실 경보 — 다음 일정이 있어도 켜져 있다. 경보 뒤에 주고받았으면 끝난 경보다.
    if (alarm?.on && (lastOn === null || lastOn < alarm.on)) {
      // 오늘까지 전화할 일이 이미 있으면 그 전화가 경보를 겸한다.
      if (open.some(({ line }) => line.contact === "phone" && line.dueOn <= today)) return [];
      return [{ ...base, dueOn: alarm.on, facts: { days: alarm.days, lastOn } }];
    }
    // 「다음 기회」 줄은 먼 날짜라 안부 연락을 대신하지 못한다.
    if (open.some(({ line }) => line.kind !== "next_chance")) return [];
    return [{ ...base, dueOn: silentOn, backlog: true, facts: { days: DUTY_LIMITS.silentDays, lastOn } }];
  },
});
