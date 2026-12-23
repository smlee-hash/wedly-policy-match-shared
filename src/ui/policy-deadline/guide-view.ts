// 「오늘 안내할 고객사」 화면의 순수 셈(NO.1061) — 날짜·까닭 문장·묶음·진행 문장·서류 준비 문장·통화 결과 임시 값·저장할 몸·저장 뒤 바꿀 줄.
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import { afterCall, DAILY_PLAN_RULES, type GuideAnswer, type PlanReason } from "../../serve/policy-deadline/daily-plan";
import { DOCS_DUE_RULES, type DocsPace } from "../../serve/policy-deadline/docs-due";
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
import { dDayLabel } from "./deadline-view";

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
const utc = (dateKey: string): Date => new Date(`${dateKey}T00:00:00Z`);

export const monthDay = (dateKey: string): string => `${utc(dateKey).getUTCMonth() + 1}월 ${utc(dateKey).getUTCDate()}일`;
export const dayName = (dateKey: string): string => `${monthDay(dateKey)} (${WEEKDAY[utc(dateKey).getUTCDay()]})`;
export const nextLabel = (dateKey: string | null): string => (dateKey === null ? "다음 바퀴 첫날부터" : dayName(dateKey));

/** 마감이 D-7 안이면 급하다 — 상시(null)는 아니다. */
export const isSoon = (dDay: number | null): boolean => dDay !== null && dDay < 8;

export function deadlineText(applyEnd: string | null, dDay: number | null): string {
  if (applyEnd === null) return "상시";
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
  if (days < 0) return { text: `서류 ${-days}일 지남`, past: true };
  return { text: days === 0 ? "서류 오늘 마감" : `서류 D-${days}`, past: false };
}

/** 서류 준비 배지 — 마감 없는 공고(open)는 점 없는 흰 칩. */
export function docsBadge(summary: DocsSummary): { tone: "default" | "blue" | "green" | "red" | "yellow"; label: string } {
  const left = `${summary.left}건 남음`;
  if (summary.pace === "ready") return { tone: "green", label: "모두 준비됨" };
  if (summary.pace === "late") return { tone: "red", label: `${left} · 기한 지남` };
  if (summary.pace === "soon") return { tone: "yellow", label: `${left} · 임박` };
  return { tone: summary.pace === "ok" ? "blue" : "default", label: left };
}

export const docsDueLine = (due: string | null): string =>
  due === null ? "상시 접수라 서류 마감이 없습니다" : `서류 준비 마감 ${dayName(due)} · 공고 마감 ${DOCS_DUE_RULES.leadDays}일 전`;

export const docsLeftText = (summary: DocsSummary): string => (summary.left > 0 ? `서류 ${summary.left}건 남음` : "서류 준비됨");

export type DocsFilter = "late" | "soon" | "ok" | "ready";
/** 거르기 단추의 무리 — 마감 없는 공고(open)는 여유로 센다. */
export const docsFilterOf = (pace: DocsPace): DocsFilter => (pace === "open" ? "ok" : pace);

/** 서류를 챙겨야 해서 오른 업체의 그 정책 — 신청하기로 한 것 가운데 남은 서류가 있고 마감이 있는 것부터. */
export function chaseOf(row: GuideTodayRow): GuidePolicyView | undefined {
  const applying = row.policies.filter((p) => p.applying && p.docs);
  return applying.find((p) => p.docs!.due !== null && p.docs!.left > 0) ?? applying[0];
}

function docsWhy(row: GuideTodayRow, dateKey: string): string {
  const policy = chaseOf(row);
  const docs = policy?.docs;
  if (!docs) return "신청하기로 한 정책입니다. 서류를 챙겨 주세요.";
  if (docs.left === 0) return "신청하기로 한 정책입니다. 서류가 모두 준비됐습니다.";
  if (docs.due !== null && docs.due < dateKey) {
    const end = policy.applyEnd ? ` 공고 마감은 ${monthDay(policy.applyEnd)}입니다.` : "";
    return `서류 준비 마감이 ${monthDay(docs.due)}이었습니다. ${docs.left}건이 아직 남았습니다.${end}`;
  }
  const until = docs.due === null ? "" : ` ${monthDay(docs.due)}까지 서류를 모두 받아야 합니다.`;
  return `신청하기로 한 정책입니다.${until} ${docs.left}건이 남았습니다.`;
}

/** 오늘 목록에 오른 까닭 한 줄. */
export function whyText(row: GuideTodayRow, dateKey: string): string {
  const { reason, state, policies } = row;
  if (reason === "docs") return docsWhy(row, dateKey);
  if (reason === "urgent") {
    const end = policies
      .filter((p) => p.supportType === "cashFree" && p.applyEnd !== null)
      .map((p) => p.applyEnd as string)
      .sort()[0];
    return end
      ? `자부담 없는 지원금이 ${monthDay(end)}에 마감됩니다. 이번 바퀴 순서보다 먼저 안내합니다.`
      : "곧 마감되는 지원금이 있어 이번 바퀴 순서보다 먼저 안내합니다.";
  }
  if (reason === "turn") {
    const first = policies[0];
    if (!first) return "이번 바퀴 순서입니다.";
    return first.applyEnd === null
      ? "이번 바퀴 순서입니다. 1순위 정책은 상시 접수입니다."
      : `이번 바퀴 순서입니다. 1순위 정책이 ${monthDay(first.applyEnd)}에 마감됩니다.`;
  }
  if (state.missed > 0 && state.lastContact) return `${monthDay(state.lastContact)}에 전화를 받지 않으셔서 오늘 다시 연락하기로 했습니다.`;
  const on = state.guidedOn ?? state.lastContact;
  const follow = policies.filter((p) => p.state === "follow");
  if (on && follow.some((p) => p.decision === "go")) return `${monthDay(on)}에 신청하기로 하셔서 오늘 자료를 받기로 했습니다.`;
  if (on && follow.some((p) => p.decision === "hold")) return `${monthDay(on)}에 「생각해 보겠다」고 하셔서 오늘 다시 연락하기로 했습니다.`;
  return "오늘 다시 연락하기로 한 날입니다.";
}

export interface GuideGroup {
  reason: PlanReason;
  label: string;
  rows: GuideTodayRow[];
}

/** 까닭별 묶음 — 서버가 준 순서를 지키고 빈 묶음은 뺀다. */
export function groupRows(rows: readonly GuideTodayRow[], late: number): GuideGroup[] {
  const groups: [PlanReason, string][] = [
    ["promise", "다시 연락하기로 한 곳"],
    ["docs", "서류 챙기기"],
    ["urgent", "곧 마감되는 지원금"],
    ["turn", late > 0 ? "이번 바퀴 순서 · 밀린 곳 먼저" : "이번 바퀴 순서"],
  ];
  return groups
    .map(([reason, label]) => ({ reason, label, rows: rows.filter((row) => row.reason === reason) }))
    .filter((group) => group.rows.length > 0);
}

export const todayLeftText = (left: number): string => (left > 0 ? `${left}곳 남았습니다.` : "오늘 할 일을 모두 마쳤습니다.");

/** `merged` 는 담당 여럿을 합친 값 — 하루 몫은 담당마다 달라 말하지 않는다. */
export function roundWaitText(round: GuideRoundView, merged: boolean): string {
  if (round.waiting === 0) return "순서를 기다리는 곳이 없습니다.";
  const perDay = merged ? "" : `하루 ${Math.ceil(round.total / DAILY_PLAN_RULES.cycleDays)}곳이면 `;
  return `순서를 기다리는 곳 ${round.waiting}곳. ${perDay}${monthDay(round.endsOn)}에 모두 끝납니다.`;
}

/** 밀린 곳이 있을 때의 두 문장 — 끝나는 날이 늦어지지 않으면 곳 수만 말한다. */
export function lateText(round: GuideRoundView): [string, string] | null {
  if (round.late <= 0) return null;
  const first = round.lateDays > 0 ? `${round.late}곳이 밀려 ${round.lateDays}영업일 늦게 끝납니다.` : `${round.late}곳이 밀려 있습니다.`;
  return [first, "오늘 목록에 밀린 곳을 먼저 넣었습니다."];
}

export function roundCells(row: GuideRoundRow): { lastGuided: string; guided: string; next: string } {
  const next =
    row.status === "today"
      ? "오늘"
      : row.nextOn !== null
        ? dayName(row.nextOn)
        : row.status === "done"
          ? "다음 바퀴"
          : row.status === "empty"
            ? "새 정책이 맞으면"
            : "-";
  return { lastGuided: row.guidedOn ? monthDay(row.guidedOn) : "아직 없음", guided: row.guided.join(", ") || "-", next };
}

/** 오늘 결과를 물을 정책 — 끝났거나 마감이 지난 것은 뺀다. */
export const askablePolicies = (policies: readonly GuidePolicyView[], dateKey: string): GuidePolicyView[] =>
  policies.filter((p) => p.state !== "closed" && (p.applyEnd === null || p.applyEnd >= dateKey));

const weekend = (dateKey: string): boolean => utc(dateKey).getUTCDay() % 6 === 0;
const shiftDays = (dateKey: string, n: number): string => new Date(utc(dateKey).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** 다음 연락일 입력 칸의 범위 — 내일 이후 첫 평일부터 1년. 공휴일은 서버가 저장할 때 다시 본다. */
export function dateRange(today: string): { min: string; max: string } {
  let min = shiftDays(today, 1);
  while (weekend(min)) min = shiftDays(min, 1);
  return { min, max: shiftDays(today, 366) };
}

/** 저장하면 잡힐 다음 연락일 — 서버와 같은 셈(쉬는 날은 주말만 안다). null = 다음 바퀴. */
export function previewNext(input: {
  today: string;
  state: GuideTodayRow["state"];
  policies: readonly GuidePolicyView[];
  reached: boolean;
  answers: readonly { bucketKey: string; answer: GuideAnswer }[];
}): string | null {
  const { today, state, policies, reached, answers } = input;
  const answered = new Set(answers.map((a) => a.bucketKey));
  // 묻지 않은 답 대기 정책은 서버가 「생각해 봄」으로 친다.
  const unasked: GuideAnswer[] = askablePolicies(policies, today)
    .filter((p) => p.state === "follow" && !answered.has(p.bucketKey))
    .map(() => "hold");
  const missed = reached ? 0 : state.lastContact === today ? Math.max(state.missed, 1) : state.missed + 1;
  return afterCall({ today, reached, answers: [...answers.map((a) => a.answer), ...unasked], missed, isDayOff: weekend }).nextContact;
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
export function draftStatus(row: GuideTodayRow, draft: GuideDraft, dateKey: string): { ready: boolean; computed: string | null; canSave: boolean } {
  const answers = answersOf(row, draft, dateKey);
  const required = askablePolicies(row.policies, dateKey).length > 0;
  const ready = draft.missed || !required || answers.length > 0;
  const computed = ready ? previewNext({ today: dateKey, state: row.state, policies: row.policies, reached: !draft.missed, answers }) : null;
  return { ready, computed, canSave: ready && answers.every((a) => a.answer !== "no" || a.reason !== null) };
}

/** 저장할 몸 — 날짜를 바꾸지 않았으면 nextContact 는 null(서버가 규칙대로 정한다). */
export function saveInput(row: GuideTodayRow, draft: GuideDraft, dateKey: string): GuideSaveInput {
  const { computed } = draftStatus(row, draft, dateKey);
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

/** 끝난 줄의 다음 연락 한 줄 — 서류만 모아 끝난 곳은 아직 순서가 안 왔을 수 있어 다음 바퀴라고 하지 않는다. */
export const afterLabel = (row: GuideTodayRow, dateKey: string): string =>
  docsOnlyDone(row, dateKey) && row.state.nextContact === null ? "서류 준비됨" : `다음 연락 ${nextLabel(row.state.nextContact)}`;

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
  if (policy.supportType === "cashFree") return "없음";
  if (policy.category === "정책자금" || policy.supportType === "nonCash") return "해당 없음";
  if (policy.supportType !== "cashShared") return "공고 원문에서 확인해 주세요.";
  return burden.trim() || "자부담이 있습니다. 비율은 공고 원문에서 확인해 주세요.";
}
