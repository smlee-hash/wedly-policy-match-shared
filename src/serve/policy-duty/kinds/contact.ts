/** 「연락」 묶음 — 약속 · 날짜 정하기 · 안부(목록의 맨 뒤). */
import { daysBetween } from "../../../customer-outcome/judgment";
import { addBusinessDays, type IsDayOff } from "../../policy-deadline/business-days";
import type { PromiseFact } from "../facts";
import { joinKey } from "../id";
import { DUTY_LIMITS } from "../limits";
import { firstWork, isSilent, quietOf } from "../silent";
import { awaited, defineKind, firstContactOn, keptSameDay, oldPromiseMark, redated, settled, workdayFrom, type DutyDraft } from "./define";
import { interviewPromise, lastSeenOn, refused } from "./meet";

const firstMade = (a: PromiseFact, b: PromiseFact): number => (a.madeOn === b.madeOn ? (a.id < b.id ? -1 : 1) : a.madeOn < b.madeOn ? -1 : 1);

/** 고객이 있든 없든 약속 줄이 함께 갖는 것. */
const promiseDraft = (p: PromiseFact) => ({
  target: `m:${p.id}`,
  ref: { kind: "promise" as const, id: p.id },
  since: p.madeOn,
  reason: p.kind === "contact" ? "promised_contact" : "promised_work",
  facts: { what: p.what, madeOn: p.madeOn, dueTime: p.dueTime },
  oldMarks: [oldPromiseMark(p)],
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
  card: "talk",
  group: "contact",
  needs: ["promises", "contacts"],
  reasons: ["promised_contact", "promised_work", "promised_care"],
  doneWhen: "call_after_promise",
  contact: "phone",
  fields: ["memo", "date"],
  raises: true,
  agrees: true,
  recalls: true,
  decidesPolicy: true,
  find(facts, clock) {
    const { isDayOff } = clock;
    const { customer, promises } = facts;
    const isAwaited = (p: PromiseFact): boolean => awaited(p, lastSeenOn(facts, p), isDayOff);
    const firstOn = firstContactOn(facts);
    const taken = interviewPromise(facts, clock);
    // 인터뷰를 안 하기로 한 고객과 정한 날은 안부를 묻는 날이다.
    const care = refused(facts);
    // 새로 정한 날이 통화에서 다시 읽혔으면 그 약속이 같은 전화다.
    const readAgain = (p: PromiseFact, next: PromiseFact): boolean =>
      next !== p && promises.some((one) => one.kind === "contact" && one.dueOn === next.dueOn && one.madeOn >= next.madeOn && !one.id.startsWith("next:") && isAwaited(one));
    return promises.flatMap((p): DutyDraft[] => {
      const next = redated(p, facts.marks);
      if (p.dueOn === null || p.id === taken?.id || !isAwaited(next) || readAgain(p, next)) return [];
      const draft = promiseDraft(p);
      return [
        {
          ...draft,
          ...(care && p.kind === "contact" && !p.retry && { reason: "promised_care" }),
          dueOn: shownOn(p, p.dueOn, isDayOff),
          facts: { ...draft.facts, firstOn, ...(p.retry && { missedOn: p.madeOn }) },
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
  card: "talk",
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
        oldMarks: [oldPromiseMark(p), joinKey("set_date", `m:${p.id}`, 1)],
      }));
  },
});

export const checkIn = defineKind({
  kind: "check_in",
  card: "talk",
  group: "contact",
  needs: ["contacts"],
  uses: ["alarm"],
  reasons: ["silent"],
  doneWhen: "call_linked",
  contact: "talk",
  fields: ["memo", "date"],
  last: true,
  raises: "always",
  decidesPolicy: true,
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
