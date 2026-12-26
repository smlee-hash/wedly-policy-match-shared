// 「오늘 안내할 고객사」 화면의 순수 셈(NO.1061) — 날짜·까닭 문장·묶음·진행 문장·서류 준비 문장·통화 결과 임시 값·저장할 몸·저장 뒤 바꿀 줄.
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import { addBusinessDays, addDays, isWeekend, type IsDayOff } from "../../serve/policy-deadline/business-days";
import { afterCall, GUIDE_AHEAD_DAYS, type GuideAnswer, type PlanReason } from "../../serve/policy-deadline/daily-plan";
import { type DocsPace } from "../../serve/policy-deadline/docs-due";
import { UNLISTED_DOC, type DocsSummary, type TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type {
  GuideDocsRow,
  GuidePolicyView,
  GuideRoundRow,
  GuideRoundView,
  GuideSaveInput,
  GuideSaveResult,
  GuideTodayRow,
  GuideTodayView,
} from "../../serve/policy-deadline/guide-types";
import type { DismissReason } from "../../serve/policy-deadline/types";
import { dDayLabel, dDayTone } from "./deadline-view";
import { BRIEF_COPY, CARDS_COPY, COMMON_COPY, DATE_COPY, DOCS_COPY, LIST_COPY, PROGRESS_COPY, RESULT_COPY, ROUND_COPY, TASK_COPY, WHY_COPY } from "./guide-copy";

const utc = (dateKey: string): Date => new Date(`${dateKey}T00:00:00Z`);

export const monthDay = (dateKey: string): string => DATE_COPY.monthDay(utc(dateKey).getUTCMonth() + 1, utc(dateKey).getUTCDate());
export const dayName = (dateKey: string): string => DATE_COPY.dayName(monthDay(dateKey), DATE_COPY.weekdays[utc(dateKey).getUTCDay()]);
/** 날짜 칸 옆에는 요일만 — 날짜를 두 번 적지 않는다. */
export const weekdayName = (dateKey: string): string => DATE_COPY.weekday(DATE_COPY.weekdays[utc(dateKey).getUTCDay()]);
export const nextLabel = (dateKey: string | null): string => (dateKey === null ? DATE_COPY.nextRound : dayName(dateKey));

/** 3일 안에 마감하면 급하다 — 상시(null)는 아니다. */
export const isSoon = (dDay: number | null): boolean => dDay !== null && dDay <= 3;

const DDAY_INK = { today: "text-wedly-red-ink", soon: "text-wedly-gold-ink", later: "text-wedly-t2", always: "text-wedly-t2" } as const;
/** 남은 날 글자색 — 두 게시판의 딱지와 같은 구간(3일 안 빨강 · 7일 안 금색). */
export const dDayInk = (dDay: number | null): string => DDAY_INK[dDayTone(dDay)];

/** 가장 이른 신청 마감까지 남은 날 — 모두 상시면 null. */
export const nearestDDay = (policies: readonly Pick<GuidePolicyView, "dDay">[]): number | null =>
  policies.reduce<number | null>((least, { dDay }) => (dDay !== null && (least === null || dDay < least) ? dDay : least), null);

/** 목록 한 줄에 이름과 날짜를 보일 정책 — 7일 안에 마감하는 것이 있으면 가장 이른 것, 없으면 먼저 안내할 것. */
export function leadPolicy(policies: readonly GuidePolicyView[]): GuidePolicyView | undefined {
  const nearest = nearestDDay(policies);
  return nearest !== null && nearest <= 7 ? policies.find((policy) => policy.dDay === nearest) : policies[0];
}

/** 오늘이나 내일 신청이 마감되는 정책이 있는 고객사 — 오늘 못 하면 끝이라 까닭과 상관없이 목록 맨 위에 둔다. */
export const isClosing = ({ policies }: Pick<GuideTodayRow, "policies">): boolean => {
  const nearest = nearestDDay(policies);
  return nearest !== null && nearest <= 1;
};

/** 목록 줄에 보이고, 고객사를 열면 처음 보이는 정책 — 서류를 챙기러 오른 곳은 그 서류의 정책이다. */
export function firstPolicy(row: GuideTodayRow): GuidePolicyView | undefined {
  const lead = leadPolicy(row.policies);
  return row.reason === "docs" && !isClosing(row) ? (chaseOf(row) ?? lead) : lead;
}

/** 처음 볼 정책을 맨 앞으로 — 목록 줄, 정책 순서, 「먼저 안내」 표시가 모두 같은 정책을 가리킨다. */
export function leadFirst(row: GuideTodayRow): GuideTodayRow {
  const first = firstPolicy(row);
  return first === undefined || first === row.policies[0] ? row : { ...row, policies: [first, ...row.policies.filter((policy) => policy !== first)] };
}

/** 다음 연락일이 신청 마감 당일이거나 그 뒤면 오늘 할 일을 말한다. 신청 안 하기로 한 정책과 상시 정책은 없다. */
export function closeNote(policy: Pick<GuidePolicyView, "applyEnd" | "applying" | "retry">, date: string, answer: GuideAnswer | undefined, missed: boolean): string | null {
  if (!date || policy.applyEnd === null || policy.applyEnd > date || answer === "no") return null;
  if (missed) return RESULT_COPY.close.missed;
  // 담당자가 다시 도전하기로 한 정책은 이번 도전의 고객 답이 아직 없다.
  return (policy.applying && !policy.retry) || answer === "go" ? RESULT_COPY.close.go : RESULT_COPY.close.ask;
}

export function deadlineText(applyEnd: string | null, dDay: number | null): string {
  if (applyEnd === null) return COMMON_COPY.always;
  return dDay === null ? monthDay(applyEnd) : `${monthDay(applyEnd)} (${dDayLabel(dDay)})`;
}

export function phoneText(phone: string): string {
  const d = phone.replace(/\D/g, "");
  const head = d.startsWith("02") ? 2 : 3;
  if (d.length <= head + 4) return d;
  return `${d.slice(0, head)}-${d.slice(head, -4)}-${d.slice(-4)}`;
}
export const telHref = (phone: string): string => `tel:${phone.replace(/\D/g, "")}`;

/** 서류 마감까지 — 지났으면 past. */
export function docsDaysText(due: string, dateKey: string): { text: string; past: boolean } {
  const days = Math.round((utc(due).getTime() - utc(dateKey).getTime()) / 86_400_000);
  if (days < 0) return { text: DOCS_COPY.daysPast(-days), past: true };
  return { text: days === 0 ? DOCS_COPY.dueToday : DOCS_COPY.daysLeft(days), past: false };
}

/** 서류 준비 배지 — 마감까지의 여유만 말한다(남은 수는 표의 다른 칸에 있다). 마감 없는 공고(open)는 점 없는 흰 칩. */
export function docsBadge(summary: DocsSummary): { tone: "default" | "blue" | "green" | "red" | "yellow"; label: string } {
  const tones = { ready: "green", late: "red", soon: "yellow", ok: "blue", open: "default" } as const;
  return { tone: tones[summary.pace], label: DOCS_COPY.paces[summary.pace] || DOCS_COPY.noDueShort };
}

export const docsLeftText = (summary: DocsSummary): string => (summary.left > 0 ? DOCS_COPY.leftLine(summary.left) : DOCS_COPY.leftNone);

export type DocsFilter = "late" | "soon" | "ok" | "ready";
/** 거르기 단추의 무리 — 마감 없는 공고(open)는 여유로 센다. */
export const docsFilterOf = (pace: DocsPace): DocsFilter => (pace === "open" ? "ok" : pace);

/** 서류를 챙겨야 해서 오른 업체의 그 정책 — 신청하기로 한 것 가운데 남은 서류가 있고 마감이 있는 것부터. */
export function chaseOf(row: GuideTodayRow): GuidePolicyView | undefined {
  const applying = row.policies.filter((p) => p.applying && p.docs);
  return applying.find((p) => p.docs!.due !== null && p.docs!.left > 0) ?? applying[0];
}

/** 오늘 목록에 오른 까닭 한 줄. */
export function whyText(row: GuideTodayRow): string {
  const { reason, state, policies } = row;
  // 서류를 챙기는 곳은 바로 아래 정책 줄이 어느 정책인지 말하므로 까닭을 따로 적지 않는다.
  if (reason === "docs") return "";
  if (reason === "urgent") {
    const end = policies
      .filter((p) => p.supportType === "cashFree" && p.applyEnd !== null)
      .map((p) => p.applyEnd as string)
      .sort()[0];
    return end ? WHY_COPY.urgentOn(monthDay(end)) : WHY_COPY.urgent;
  }
  if (reason === "turn") {
    if (policies.length === 0) return WHY_COPY.turn;
    const end = policies.flatMap((policy) => policy.applyEnd ?? []).sort()[0];
    return end ? WHY_COPY.turnOn(monthDay(end)) : WHY_COPY.turnAlways;
  }
  if (state.missed > 0 && state.lastContact) return WHY_COPY.missed(monthDay(state.lastContact));
  const on = state.guidedOn ?? state.lastContact;
  const follow = policies.filter((p) => p.state === "follow");
  // 다시 도전의 go 는 담당자가 정한 것이라 고객 답으로 세지 않는다.
  const agreed = follow.some((p) => p.decision === "go" && !p.retry);
  const retry = follow.find((p) => p.retry)?.retry;
  if (retry && !agreed) return WHY_COPY.retry(retry.reason, retry.by);
  if (on && agreed) return WHY_COPY.go(monthDay(on));
  if (on && follow.some((p) => p.decision === "hold")) return WHY_COPY.hold(monthDay(on));
  return WHY_COPY.promised;
}

/** 답을 기다리는 정책 이름 옆의 짧은 상태 — 다시 도전은 고객이 「신청하기로 함」이라 한 것이 아니다. */
export function followNote({ applying, retry }: Pick<GuidePolicyView, "applying" | "retry">): string {
  if (retry) return CARDS_COPY.retry;
  return applying ? CARDS_COPY.applying : CARDS_COPY.waiting;
}

/** 이 업체에 오늘 할 일 한 줄과 그 까닭 — 색은 어디서나 같은 뜻이다(빨강 = 3일 안 마감·기한 지남, 금색 = 챙길 것, 파랑 = 통화). */
export function todayTask(row: GuideTodayRow, dateKey: string): { tone: "blue" | "gold" | "red"; title: string; note: string } {
  const note = whyText(row);
  if (row.reason === "docs") {
    const docs = chaseOf(row)?.docs;
    if (!docs) return { tone: "gold", title: TASK_COPY.docsUnknown, note };
    if (docs.left === 0) return { tone: "gold", title: TASK_COPY.docsReady, note };
    if (docs.due === null) return { tone: "gold", title: TASK_COPY.docs, note };
    if (docs.due < dateKey) return { tone: "red", title: TASK_COPY.docsLate, note };
    return { tone: "gold", title: docs.due === dateKey ? TASK_COPY.docsToday : TASK_COPY.docsUntil(monthDay(docs.due)), note };
  }
  // 약속한 까닭을 따로 모르면 같은 말을 두 번 하지 않는다.
  const said = row.reason === "promise" && note !== WHY_COPY.promised ? note : "";
  // 오늘·내일 끝나는 곳은 제목이 까닭까지 말한다 — 다른 정책의 마감일을 옆에 적으면 헷갈린다. 지난 통화 내용만 남긴다.
  if (isClosing(row)) return { tone: "red", title: TASK_COPY.closing(nearestDDay(row.policies) === 0), note: said };
  if (row.reason === "urgent") {
    const soon = row.policies.some((p) => p.supportType === "cashFree" && isSoon(p.dDay));
    return { tone: soon ? "red" : "gold", title: TASK_COPY.urgent, note };
  }
  if (row.reason === "promise") return { tone: "blue", title: TASK_COPY.promise, note: said };
  return { tone: "blue", title: TASK_COPY.turn(row.policies.length), note };
}

export interface GuideGroup {
  reason: PlanReason;
  label: string;
  rows: GuideTodayRow[];
}

/** 마감이 이른 고객사부터 — 상시만 있으면 뒤로, 같으면 서버가 준 순서. */
const byNearest = (a: GuideTodayRow, b: GuideTodayRow): number =>
  (nearestDDay(a.policies) ?? Number.MAX_SAFE_INTEGER) - (nearestDDay(b.policies) ?? Number.MAX_SAFE_INTEGER);

/** 까닭별 묶음 — 급한 묶음이 맨 위이고 오늘·내일 마감하는 곳도 여기 모은다. 약속·급한 묶음은 마감이 이른 순, 서류·차례 묶음은 서버가 준 순서. 빈 묶음은 뺀다. */
export function groupRows(rows: readonly GuideTodayRow[], late: number): GuideGroup[] {
  const groups: [PlanReason, string][] = [
    ["urgent", LIST_COPY.groups.urgent],
    ["promise", LIST_COPY.groups.promise],
    ["docs", LIST_COPY.groups.docs],
    ["turn", late > 0 ? LIST_COPY.groups.turnLate : LIST_COPY.groups.turn],
  ];
  return groups
    .map(([reason, label]) => {
      const own = rows.filter((row) => (isClosing(row) ? "urgent" : row.reason) === reason);
      return { reason, label, rows: reason === "promise" || reason === "urgent" ? own.sort(byNearest) : own };
    })
    .filter((group) => group.rows.length > 0);
}

/** 남은 곳은 「전체 − 연락한 곳」 — 위에 적힌 「25곳 중 4곳 연락함」과 셈이 맞아야 한다. */
export function roundWaitText(round: GuideRoundView): string {
  const left = round.total - round.done;
  if (left <= 0) return PROGRESS_COPY.noWaiting;
  return PROGRESS_COPY.waiting(left, monthDay(round.endsOn));
}

/** 예정보다 늦어진 곳이 있을 때의 두 문장 — 끝나는 날이 늦어지지 않으면 곳 수만 말한다. */
export function lateText(round: GuideRoundView): [string, string] | null {
  if (round.late <= 0) return null;
  const first = round.lateDays > 0 ? PROGRESS_COPY.lateDays(round.late, round.lateDays) : PROGRESS_COPY.late(round.late);
  return [first, PROGRESS_COPY.lateFirst];
}

const ROUND_ORDER: readonly GuideRoundRow["status"][] = ["today", "waiting", "done", "empty"];

/** 전체 진행 표의 순서 — 오늘 할 곳 → 안내 전 → 끝 → 안내할 정책 없음. 같은 상태는 다음 연락일이 이른 곳부터, 날짜가 없으면 뒤로. */
export const sortRoundRows = (rows: readonly GuideRoundRow[]): GuideRoundRow[] =>
  [...rows].sort((a, b) => {
    const byStatus = ROUND_ORDER.indexOf(a.status) - ROUND_ORDER.indexOf(b.status);
    if (byStatus !== 0 || a.nextOn === b.nextOn) return byStatus;
    if (a.nextOn === null || b.nextOn === null) return a.nextOn === null ? 1 : -1;
    return a.nextOn < b.nextOn ? -1 : 1;
  });

export function roundCells(row: GuideRoundRow): { lastGuided: string; guided: string; next: string } {
  const { cells } = ROUND_COPY;
  const next =
    row.status === "today"
      ? cells.today
      : row.nextOn !== null
        ? dayName(row.nextOn)
        : row.status === "done"
          ? cells.nextRound
          : row.status === "empty"
            ? cells.newPolicy
            : cells.none;
  return { lastGuided: row.guidedOn ? monthDay(row.guidedOn) : cells.never, guided: row.guided.join(", ") || cells.none, next };
}

/** 오늘 결과를 물을 정책 — 끝났거나 마감이 지난 것은 뺀다. */
export const askablePolicies = (policies: readonly GuidePolicyView[], dateKey: string): GuidePolicyView[] =>
  policies.filter((p) => p.state !== "closed" && (p.applyEnd === null || p.applyEnd >= dateKey));


/** 서버가 알려 준 평일 공휴일로 만든 쉬는 날 판정 — 저장할 때 서버가 쓰는 달력과 같다. */
export function dayOffOf(offDays: readonly string[]): IsDayOff {
  const off = new Set(offDays);
  return (dateKey) => isWeekend(dateKey) || off.has(dateKey);
}

/** 다음 연락일 입력 칸의 범위 — 내일 이후 첫 영업일부터 1년. */
export const dateRange = (today: string, isDayOff: IsDayOff): { min: string; max: string } => ({
  min: addBusinessDays(today, 1, isDayOff),
  max: addDays(today, GUIDE_AHEAD_DAYS),
});

/** 저장하면 잡힐 다음 연락일 — 서버와 같은 셈. null = 모든 고객사 안내를 마친 뒤. */
export function previewNext(input: {
  today: string;
  state: GuideTodayRow["state"];
  policies: readonly GuidePolicyView[];
  reached: boolean;
  answers: readonly { bucketKey: string; answer: GuideAnswer }[];
  isDayOff: IsDayOff;
}): string | null {
  const { today, state, policies, reached, answers, isDayOff } = input;
  const answered = new Set(answers.map((a) => a.bucketKey));
  // 묻지 않은 답 대기 정책은 서버가 「생각해 봄」으로 친다.
  const unasked = askablePolicies(policies, today).filter((p) => p.state === "follow" && !answered.has(p.bucketKey));
  const kept = new Set(answers.filter((a) => a.answer !== "no").map((a) => a.bucketKey));
  const closing = [...policies.filter((p) => kept.has(p.bucketKey)), ...unasked].map((p) => p.applyEnd);
  const missed = reached ? 0 : state.lastContact === today ? Math.max(state.missed, 1) : state.missed + 1;
  return afterCall({
    today,
    reached,
    answers: [...answers.map((a) => a.answer), ...unasked.map((): GuideAnswer => "hold")],
    missed,
    closing,
    isDayOff,
  }).nextContact;
}

/** 저장 전의 통화 결과 — 업체마다 하나. */
export interface GuideDraft {
  missed: boolean;
  answers: Record<string, { answer: GuideAnswer; reason: DismissReason | null } | undefined>;
  /** 담당이 날짜 칸에 고른 값. null = 안 건드림. */
  picked: string | null;
}
export const EMPTY_DRAFT: GuideDraft = { missed: false, answers: {}, picked: null };

const answersOf = (row: GuideTodayRow, draft: GuideDraft, dateKey: string) =>
  draft.missed
    ? []
    : askablePolicies(row.policies, dateKey).flatMap((p) => {
        const given = draft.answers[p.bucketKey];
        return given ? [{ bucketKey: p.bucketKey, answer: given.answer, reason: given.answer === "no" ? given.reason : null, version: p.version }] : [];
      });

/** 화면이 보일 다음 연락일과 저장해도 되는지. `ready` 거짓 = 아직 고른 결과가 없다. */
export function draftStatus(
  row: GuideTodayRow,
  draft: GuideDraft,
  dateKey: string,
  isDayOff: IsDayOff,
): { ready: boolean; computed: string | null; canSave: boolean } {
  const answers = answersOf(row, draft, dateKey);
  const required = askablePolicies(row.policies, dateKey).length > 0;
  const ready = draft.missed || !required || answers.length > 0;
  const computed = ready ? previewNext({ today: dateKey, state: row.state, policies: row.policies, reached: !draft.missed, answers, isDayOff }) : null;
  return { ready, computed, canSave: ready && answers.every((a) => a.answer !== "no" || a.reason !== null) };
}

/** 저장할 몸 — 날짜를 바꾸지 않았으면 nextContact 는 null(서버가 규칙대로 정한다). */
export function saveInput(row: GuideTodayRow, draft: GuideDraft, dateKey: string, isDayOff: IsDayOff): GuideSaveInput {
  const { computed } = draftStatus(row, draft, dateKey, isDayOff);
  return {
    customerKey: row.customerKey,
    version: row.version,
    reached: !draft.missed,
    answers: answersOf(row, draft, dateKey),
    nextContact: draft.picked && draft.picked !== computed ? draft.picked : null,
  };
}

/** 오늘 전화를 받지 않아 다시 걸기로 한 곳 — 같은 날 연결되면 결과를 다시 입력할 수 있다. */
export const missedToday = (row: GuideTodayRow, dateKey: string): boolean =>
  row.handledToday && row.state.missed > 0 && row.state.lastContact === dateKey && row.state.guidedOn !== dateKey;

/** 통화 결과 없이 서류를 다 모아서 끝난 곳 — 다른 정책의 통화 결과는 더 입력할 수 있다. */
export const docsOnlyDone = (row: GuideTodayRow, dateKey: string): boolean =>
  row.reason === "docs" && row.handledToday && row.state.lastContact !== dateKey;

/** 끝난 줄의 다음 연락 한 줄 — 서류만 모아 끝난 곳은 아직 차례가 안 왔을 수 있어 모두 안내한 뒤라고 하지 않는다. */
export const afterLabel = (row: GuideTodayRow, dateKey: string): string =>
  docsOnlyDone(row, dateKey) && row.state.nextContact === null ? LIST_COPY.docsReady : LIST_COPY.nextContact(nextLabel(row.state.nextContact));

/** 저장한 업체의 줄과 진행 수만 바꾼다 — 목록 전체를 다시 읽어 비우지 않는다. */
export function withResult(view: GuideTodayView, result: GuideSaveResult, reached: boolean): GuideTodayView {
  const row = view.rows.find((r) => r.customerKey === result.customerKey);
  if (!row) return view;
  const rows = view.rows.map((r) => (r === row ? { ...r, state: result.state, version: result.version, handledToday: true } : r));
  if (!view.round) return { ...view, rows };
  const doneBefore = row.state.guidedOn !== null && row.state.guidedOn >= view.round.startedOn;
  const wasLate = !row.handledToday && row.state.openSince !== null && row.state.openSince < view.dateKey;
  const round = {
    ...view.round,
    done: view.round.done + (reached && !doneBefore ? 1 : 0),
    late: Math.max(0, view.round.late - (wasLate ? 1 : 0)),
    // 오늘 못 받은 곳을 다시 저장하면 이미 「기다리는 곳」에 들어 있다.
    waiting: Math.max(0, view.round.waiting + (doneBefore ? 0 : (reached ? 0 : 1) - (missedToday(row, view.dateKey) ? 1 : 0))),
  };
  return { ...view, rows, round };
}

/** 저장 충돌 뒤 — 새로 읽은 값에서 그 업체 줄과 진행 수만 가져온다. */
export function withFreshRow(view: GuideTodayView, fresh: GuideTodayView, customerKey: string): GuideTodayView {
  const next = fresh.rows.find((r) => r.customerKey === customerKey);
  const rows = view.rows.flatMap((r) => (r.customerKey !== customerKey ? [r] : next ? [next] : []));
  return { ...view, rows, round: fresh.round };
}

/** 저장한 곳 다음의 아직 안 끝난 업체 — 화면에 보이는 묶음 순서대로, 끝까지 가면 처음부터. 없으면 "". */
export function nextOpenKey(list: readonly GuideTodayRow[], after: string): string {
  const rows = groupRows(list, 0).flatMap((group) => group.rows);
  const at = rows.findIndex((r) => r.customerKey === after);
  const order = [...rows.slice(at + 1), ...rows.slice(0, Math.max(at, 0))];
  return order.find((r) => !r.handledToday)?.customerKey ?? "";
}

/** 고객에게 달라고 할 자료 — 없는 것과 다시 받아야 하는 것. 다 된 것과 「공고 원문 확인」 안내 줄은 뺀다. */
export const askDocs = (items: readonly TrackedDoc[]): TrackedDoc[] =>
  items.filter((i) => (i.state === "need" || i.state === "check") && !i.done && i.docKey !== UNLISTED_DOC.docKey);

/** 「받을 자료 모두 요청함」이 표시할 서류 — 아직 아무 표시가 없는 것. */
export const unaskedKeys = (items: readonly TrackedDoc[]): string[] => askDocs(items).filter((i) => i.mark === null).map((i) => i.docKey);

/**
 * 서류 준비 표의 한 줄에 저장 뒤의 서류 상태를 얹는다.
 * 서버는 덜 된 서류만 주므로, 방금 된 것은 남겨 두고(바로 풀 수 있게) 목록에 없는 덜 된 것은 덧붙인다.
 */
export function rowWithDocs(row: GuideDocsRow, docs: BriefCompanyDocs): GuideDocsRow {
  const latest = new Map(docs.items.map((item) => [item.docKey, item]));
  const listed = new Set(row.items.map((item) => item.docKey));
  const items = [
    ...row.items.flatMap((item) => latest.get(item.docKey) ?? []),
    ...docs.items.filter((item) => item.counted && !item.done && !listed.has(item.docKey)),
  ];
  return { ...row, ready: docs.ready, files: docs.files, items };
}

/** 기업 부담 한 줄 — 서버가 공고에서 옮긴 줄만 쓰고 비율을 지어내지 않는다. */
export function burdenText(policy: { category: string; supportType: GuidePolicyView["supportType"] }, burden: string): string {
  if (policy.supportType === "cashFree") return BRIEF_COPY.burdenNone;
  if (policy.category === "정책자금" || policy.supportType === "nonCash") return BRIEF_COPY.burdenNa;
  if (policy.supportType !== "cashShared") return BRIEF_COPY.burdenCheck;
  return burden.trim() || BRIEF_COPY.burdenShared;
}
