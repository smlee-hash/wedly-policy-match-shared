/** 「시작」 묶음 — 담당 정하기 · 첫 연락 · 기본 자료 · 첫 안내. */
import { addBusinessDays } from "../../policy-deadline/business-days";
import { kstDateKey } from "../../policy-deadline/kst";
import { DUTY_LIMITS } from "../limits";
import { quietOf } from "../silent";
import { defineKind, FIRST_CONTACT_MARK, mayWait, ownerGap, WAIT_REASONS } from "./define";
import { guideDrafts, materialDrafts } from "./drafts";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export const owner = defineKind({
  kind: "owner",
  group: "start",
  needs: [],
  reasons: ["no_owner", "no_account", "no_reviewer"],
  doneWhen: "owner_set",
  contact: null,
  fields: ["owner"],
  admin: true,
  raises: "always",
  find({ customer }, { today }) {
    const reason = ownerGap(customer);
    if (customer.finished || reason === null) return [];
    const day = customer.startedOn ?? today;
    return [{ target: "", since: day, dueOn: day, reason, facts: { startedOn: customer.startedOn } }];
  },
});

export const firstContact = defineKind({
  kind: "first_contact",
  group: "start",
  needs: ["contacts"],
  reasons: ["newly_assigned", "never_linked", "not_answered"],
  retries: true,
  doneWhen: "call_linked",
  contact: "phone",
  fields: ["memo", "date"],
  spreads: true,
  raises: "always",
  recalls: true,
  find(facts, { today, isDayOff }) {
    const { customer, contacts, marks } = facts;
    if (customer.finished || ownerGap(customer) !== null) return [];
    if (contacts.lastOn !== null) {
      // 우리가 보낸 글만 있는 고객은 답을 며칠 기다린 뒤에 첫 전화를 건다.
      const { talked, silentOn } = quietOf(facts);
      if (talked !== null || (silentOn !== null && silentOn > today)) return [];
    }
    // 첫 연락을 적은 날은 표시 한 줄에만 있다. 연결된 연락이 없어 다시 나온 줄은 다른 자리에 적어 그날을 지키게 한다.
    const again = marks?.some((mark) => mark.key === FIRST_CONTACT_MARK && mark.state === "done") ?? false;
    const { startedOn, contractOn, assignedAt } = customer;
    // 배정한 날 — 늦은 시각이거나 쉬는 날이면 다음 근무일.
    const since = assignedAt === null ? (startedOn ?? today) : kstDateKey(assignedAt);
    let dueOn = since;
    if (assignedAt !== null) {
      const hour = new Date(assignedAt.getTime() + KST_OFFSET_MS).getUTCHours();
      if (hour >= DUTY_LIMITS.lateAssignHour || isDayOff(since)) dueOn = addBusinessDays(since, 1, isDayOff);
    }
    // 시작한 지 오래인데 연결된 연락이 한 번도 없으면 새 배정이 아니라 밀린 일이다.
    const old = startedOn !== null && addBusinessDays(startedOn, DUTY_LIMITS.neverLinkedWorkdays, isDayOff) < today;
    const reason = old ? "never_linked" : "newly_assigned";
    return [
      {
        target: "",
        ...(again && { markTarget: "again", oldMarks: [FIRST_CONTACT_MARK] }),
        since,
        dueOn,
        reason,
        spread: old && mayWait(facts),
        version: customer.version,
        // `was` = 전화를 안 받아 까닭이 바뀌어도 새 고객인지 알게 남기는 원래 까닭.
        facts: { startedOn, contractOn, assignedOn: assignedAt === null ? null : since, was: reason },
      },
    ];
  },
});

export const basics = defineKind({
  kind: "basics",
  group: "start",
  needs: ["contacts", "materials", "callDocs", "journeys"],
  reasons: ["materials_closing", "materials_stale", "materials_missing", "call_docs"],
  doneWhen: "file_judged",
  contact: "docs",
  fields: ["date"],
  markAs: "docs",
  spreads: true,
  raises: true,
  find(facts, clock) {
    const { drafts, basic } = materialDrafts(facts, clock);
    return basic ? drafts : [];
  },
});

export const firstGuide = defineKind({
  kind: "first_guide",
  group: "start",
  needs: ["journeys", "turn"],
  reasons: ["guide_due", "guide_closing", "turn", ...WAIT_REASONS],
  doneWhen: "guided",
  contact: "phone",
  fields: ["memo"],
  markAs: "guide",
  find(facts, clock) {
    return facts.journeys.some((row) => row.guidedAt !== null) ? [] : guideDrafts(facts, clock);
  },
});
