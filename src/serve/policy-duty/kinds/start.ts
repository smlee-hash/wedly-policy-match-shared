/** 「시작」 묶음 — 담당 정하기 · 첫 연락 · 기본 자료 · 첫 안내. */
import { quietOf } from "../silent";
import { assignedDue, awaitsOwner, defineKind, doneMark, FIRST_CONTACT_MARK, INTERVIEW_MARK, mayWait, ownerGap, WAIT_REASONS } from "./define";
import { guideDrafts, materialDrafts } from "./drafts";
import { hasEarned, interviewDrafts, interviewedOn, readsInterview } from "./meet";

export const owner = defineKind({
  kind: "owner",
  card: "talk",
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
    if (reason === null || !awaitsOwner(customer)) return [];
    const day = customer.startedOn ?? today;
    const { startedOn, intake } = customer;
    // 해피콜이 끝난 고객만 바로 담당을 정한다. null 은 읽지 못했다는 뜻이다.
    const happycall = intake && (intake.happycall ? "done" : "not_yet");
    return [{ target: "", since: day, dueOn: day, reason, facts: { startedOn, ...(happycall !== undefined && { happycall }) } }];
  },
});

export const firstContact = defineKind({
  kind: "first_contact",
  card: "talk",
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
  find(facts, clock) {
    const { customer, contacts, marks } = facts;
    const { today } = clock;
    if (customer.finished || ownerGap(customer) !== null || hasEarned(facts)) return [];
    const { talked, silentOn } = quietOf(facts);
    // 인터뷰가 첫 인사를 겸한다. 끊긴 고객에게만 인사를 먼저 한다.
    if (readsInterview(facts) && (talked !== null || interviewedOn(facts) !== null || interviewDrafts(facts, clock).length > 0)) return [];
    if (contacts.lastOn !== null) {
      // 우리가 보낸 글만 있는 고객은 답을 며칠 기다린 뒤에 첫 전화를 건다.
      if (talked !== null || (silentOn !== null && silentOn > today)) return [];
    }
    // 첫 연락을 적은 날은 표시 한 줄에만 있다. 연결된 연락이 없어 다시 나온 줄은 다른 자리에 적어 그날을 지키게 한다.
    const again = doneMark(marks, "first_contact") !== null;
    const oldMarks = [...(again ? [FIRST_CONTACT_MARK] : []), ...(readsInterview(facts) ? [INTERVIEW_MARK] : [])];
    const { startedOn, contractOn, assignedAt } = customer;
    // 시작한 지 오래인데 연결된 연락이 한 번도 없으면 새 배정이 아니라 밀린 일이다.
    const { since, dueOn, old } = assignedDue(customer, clock);
    const reason = old ? "never_linked" : "newly_assigned";
    return [
      {
        target: "",
        ...(again && { markTarget: "again" }),
        ...(oldMarks.length > 0 && { oldMarks }),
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
  card: "docs",
  group: "start",
  needs: ["contacts", "materials", "callDocs", "journeys"],
  uses: ["commonDocs"],
  reasons: ["common_docs", "materials_closing", "materials_stale", "materials_missing", "call_docs"],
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
  card: "talk",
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
