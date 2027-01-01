// 고른 일을 카드가 그릴 값으로 바꾼다. 저장도 읽기도 하지 않는다 — 읽은 값과 부를 함수는 화면이 넘긴다.
import { daysBetween, isValidDate, KIND_LABEL, OUTCOME_KINDS } from "../../../customer-outcome/judgment";
import { kindOf } from "../../../customer-outcome/kind-of";
import { ownerActsOf } from "../../../serve/policy-duty/owner-acts";
import { closeSay, eul } from "../../../serve/policy-duty/words";
import { fallbackDocGuide } from "../../../serve/policy-duty/script/doc-source";
import { commonDocOf, type CustomerStage, type DutyOutcomeId, type FeedbackPoint, type PolicyBrief, type PolicyStep, type WordsPick } from "../../../serve/policy-duty/today-types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCompany } from "../../../serve/policy-work/types";
import { dutyWords, NO_TALK_NOTE, outcomeCards, withFee } from "../duty-say";
import { todayText } from "../duty-text";
import { lacksOf } from "../guide/from-work";
import { webUrl } from "../guide/guide-format";
import type { GuideLack } from "../guide/guide-types";
import { GOT } from "../guide/lack-state";
import type { CallWords, CheckItem } from "../kit/kit-types";
import type { DutyMoney } from "../work-api";
import { cardOf, pillOf } from "./day-build";
import { APPLIED, applyFields, askByOf, callMemoSupported, dayFields, dayMiss, NOT_APPLIED } from "./day-outs";
import type { FeedbackRead, TalkState } from "./day-read";
import type { DayAiWork, DayChecksWork, DayChoice, DayHead, DayPlanStep, DayValues, DayWork } from "./day-types";
import { applyClosed, type DueMoney, type OutPlace } from "./today-outs";
import { listName } from "./today-text";

/** 카드를 열고 따로 읽은 값. 아직 못 읽은 것은 null 이다. */
export interface DayLook {
  /** 고객이 지금 있는 단계. */
  stage: CustomerStage | null;
  /** 이 정책이 지금 있는 단계. 끝난 정책이거나 모르면 null. */
  step?: PolicyStep | null;
  /** 들은 답과 받은 서류. */
  marks: Readonly<Record<string, string>>;
  feedback: FeedbackRead | null;
  /** 돈을 볼 수 있는 사람에게만 온다. */
  money: DutyMoney | null;
  /** 신청서를 다 적었나. */
  wrote: boolean;
  /** 신청 화면 주소. */
  applyUrl: string | null;
  /** 정책 종류를 가리는 분류. */
  category: string | null;
  /** 고객과 마지막으로 통화한 날과 그 기록. 아직 읽는 중이면 없다. */
  said?: WordsPick["said"];
}

/** 나눈 이야기 가운데 고객과 마지막으로 통화한 것. 받지 않은 전화와 카톡은 뺀다. */
export function lastCall(talk: TalkState): NonNullable<DayLook["said"]> | null {
  const last = typeof talk === "string" ? undefined : talk.talks.find(({ missed }) => !missed);
  return last?.how === "phone" ? { on: last.day, text: last.text } : null;
}

/** 카드가 부를 함수. 부를 곳이 없으면 null 이다. */
export interface DayTools {
  onMark: ((id: string, value: string | null) => void) | null;
  runFeedback: (() => void) | null;
  onWrote: (() => void) | null;
}

const BENCH: DayWork = { type: "bench" };
const ALL_GOT = "모두 받았어요";
/** 새 카드로 그리지 않는 일 — 담당 정하기 · 다른 화면에서 끝내는 일 · 메모 정리. */
const OLD_KINDS: readonly string[] = ["owner", "link", "look_back", "deal", "plan", "proof", "call_note"];

/** 서류 받기로 보이는 신청. 다 받아도 카드가 바뀌지 않게 줄의 카드도 함께 본다. */
const lacksPapers = (line: DutyLine): boolean => line.kind === "apply" && (line.card === "docs" || line.asks.some((ask) => !ask.got));

// ---------------------------------------------------------------- 카드 머리

const filled = (value: string | null | undefined): string | null => value?.trim() || null;

function ownerOf(policy: PolicyBrief | null | undefined, step: PolicyStep | null | undefined): DayHead["owner"] {
  if (!policy || !step) return null;
  const acts = ownerActsOf(policy, step);
  return acts.length > 0 ? { policy: policy.name, acts } : null;
}

export function dayHead(
  line: DutyLine,
  today: string,
  company: WorkCompany | null,
  { stage, step, money }: Pick<DayLook, "stage" | "step" | "money">,
  talk: TalkState,
): DayHead {
  const { title, why } = todayText(withFee(line, money), today);
  const read = typeof talk === "string" ? null : talk;
  return {
    id: line.id,
    kind: cardOf(line),
    name: listName(line),
    field: filled(company?.industry),
    people: company?.employees ?? null,
    phone: filled(company?.phone),
    title,
    why,
    pill: pillOf(line),
    stage,
    talks: read?.talks ?? [],
    talksState: typeof talk === "string" ? talk : "ready",
    // 방금 저장한 약속은 다시 읽은 이야기에 먼저 들어온다.
    promise: read ? read.promise : (line.brief?.promise ?? null),
    owner: ownerOf(line.brief?.policy, step),
  };
}

// ---------------------------------------------------------------- 연락 끊긴 고객의 차례

/** 무엇을 받을지 바로 알 수 있게 이름을 줄이지 않는다. */
const listed = (names: readonly string[]): string => names.join(", ");

function closeText(policy: PolicyBrief, today: string): string {
  if (!isValidDate(policy.closeOn)) return closeSay(policy) || "신청 마감 날짜가 자료에 없습니다.";
  const days = daysBetween(today, policy.closeOn);
  if (days < 0) return `${policy.name} 마감이 지났습니다.`;
  return days === 0 ? `오늘이 ${policy.name} 마감입니다.` : `${policy.name} 마감이 ${days}일 남았습니다.`;
}

function policyPlan(policy: PolicyBrief, today: string): DayPlanStep[] {
  const asks = policy.answers.map(({ name }) => name);
  const papers = policy.docs.filter(({ got }) => !got).map(({ name }) => name);
  const lacks = [
    asks.length > 0 && `${eul(listed(asks))} ${papers.length > 0 ? "묻고," : "묻습니다."}`,
    papers.length > 0 && `${eul(listed(papers))} 받습니다.`,
  ].filter(Boolean);
  const none = lacks.length === 0;
  return [
    { name: "신청할지 전화로 묻기", text: closeText(policy, today) },
    { name: "답과 서류 받기", text: none ? "더 묻거나 받을 것이 없습니다." : lacks.join(" ") },
    { name: "신청하기", text: none ? "신청하기로 하면 바로 이어집니다." : "서류를 다 받으면 이어집니다." },
  ];
}

const isMissed = (line: DutyLine): boolean => line.reason === "not_answered" || Boolean(line.missedCount);

/** 끊긴 고객을 어떤 차례로 챙기는가. 이미 끝난 단계는 차례에 넣지 않는다. */
function planOf(line: DutyLine, today: string, stage: CustomerStage | null): readonly DayPlanStep[] {
  if (!line.silent || !line.brief) return [];
  const { policy, interview } = line.brief;
  if (policy) return policyPlan(policy, today);
  const again: DayPlanStep = { name: "다시 전화하기", text: "안 받으면 통화할 시각을 묻는 카톡을 남깁니다." };
  const first: DayPlanStep = (line.kind === "first_contact" || interview?.greet) && !isMissed(line) ? { name: "첫 인사하고 인터뷰 날짜 잡기", text: "고객이 아직 담당자를 모릅니다." } : again;
  const feedback: DayPlanStep = { name: "AI·강사 피드백 받기", text: "인터뷰를 마치면 바로 이어집니다." };
  if (interview || line.reason === "promised_care" || stage === "assigned" || stage === "interview") {
    return [first, { name: "기업상태표 인터뷰 하기", text: "전화로 기업상태표의 빈칸을 채웁니다." }, feedback];
  }
  const guide: DayPlanStep = { name: "맞는 정책 안내하기", text: "맞는 정책을 마감이 가까운 차례로 안내합니다." };
  if (stage === "feedback") return [first, { ...feedback, text: "AI와 강사의 의견을 받아 할 일을 정합니다." }, guide];
  return [first, guide, { name: "답과 서류 받기", text: "고객이 신청하기로 하면 이어집니다." }];
}

// ---------------------------------------------------------------- 답과 서류

/** 카드를 열 때의 표시. 받은 서류는 자료에 이미 적혀 있다. 그 위에 저장된 표시를 덮는다. */
export function firstMarks(line: DutyLine, saved: Readonly<Record<string, string>> | null): Record<string, string> {
  const docs = line.brief?.policy?.docs.map(({ key, got }) => ({ id: key, got })) ?? line.asks.map(({ factKey, got }) => ({ id: factKey, got }));
  return { ...Object.fromEntries(docs.filter(({ got }) => got).map(({ id }) => [id, GOT])), ...saved };
}

/** 저장 답을 받은 뒤의 표시. 자료에는 받은 것으로 남은 서류라도 방금 끈 것은 되살리지 않는다. */
export function marksAfter(line: DutyLine, saved: Readonly<Record<string, string>>, shown: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(firstMarks(line, saved)).filter(([key]) => key in saved || key in shown));
}

function lackItems(line: DutyLine): GuideLack[] {
  const policy = line.brief?.policy;
  if (policy) return lacksOf(policy.answers, policy.docs);
  const papers = new Map(line.brief?.papers?.map((paper) => [paper.key, paper]));
  return line.asks.flatMap(({ factKey, label, doc, ask, source, how, look, why, held }): GuideLack[] => {
    const paper = papers.get(commonDocOf(factKey) ?? "");
    if (paper) return lacksOf([], [{ ...paper, key: factKey }]);
    if (doc) {
      const fb = !source || !how?.length || !look?.length || !why ? fallbackDocGuide(doc, why) : null;
      const from = source ?? fb?.from ?? null;
      const steps = how && how.length > 0 ? [...how] : [...(fb?.how ?? [])];
      const checks = look && look.length > 0 ? [...look] : [...(fb?.look ?? [])];
      const reason = held ? `받아 둔 ${held}에 적혀 있으면 여쭤보지 않아도 됩니다.` : (why ?? fb?.why ?? null);
      return [{ id: factKey, short: label, name: doc, why: reason, kind: "paper", paper: { from, how: steps, look: checks } }];
    }
    const base = { id: factKey, short: label, name: label, why: held ? `받아 둔 ${held}에 적혀 있으면 여쭤보지 않아도 됩니다.` : (why ?? null) };
    return [{ ...base, kind: "ask", ask: { q: ask || `${eul(label)} 알려 주세요.`, more: null, good: "답 들음", bad: null } }];
  });
}

const markedKeys = (marks: Readonly<Record<string, string>>): string[] => Object.keys(marks).filter((key) => marks[key]);

// ---------------------------------------------------------------- 피드백

const FROM: Record<FeedbackPoint["from"], string> = { both: "AI·강사 같은 의견", ai: "AI 의견", coach: "강사 의견" };

function aiWork(line: DutyLine, { feedback }: DayLook, run: DayTools["runFeedback"], label: string): DayAiWork {
  const brief = line.brief?.feedback;
  const points = brief?.points.filter(({ from }) => from !== "coach").map(({ title }) => title) ?? [];
  return {
    type: "ai",
    state: feedback?.state ?? brief?.ai.state ?? "none",
    items: feedback?.items.length ? feedback.items : points,
    failure: feedback?.failure ?? null,
    run,
    label,
  };
}

function coachWork(line: DutyLine, { feedback }: DayLook, label: string): DayChecksWork {
  if (line.reason === "coach_waiting") {
    return { type: "coach", items: [], none: "강사 답이 아직 오지 않았습니다. 답이 오면 「강사 의견 보고 할 일 정하기」가 올라옵니다.", pass: label, label };
  }
  const points = (line.brief?.feedback?.points ?? []).filter(({ from }) => from !== "coach").map(({ id, title, why }): CheckItem => ({ id, name: title, ...(why && { text: why }) }));
  const read = feedback?.items.map((name, i): CheckItem => ({ id: `ai:${i}`, name })) ?? [];
  return { type: "coach", items: points.length > 0 ? points : read, none: "AI 피드백에 강사에게 물어볼 것이 없습니다.", pass: "물어볼 것이 없어요", label };
}

function mergeWork(line: DutyLine, label: string): DayChecksWork {
  const points = line.brief?.feedback?.points ?? [];
  // AI 피드백을 받지 않은 고객은 추린 의견이 없다 — 올라온 강사 피드백을 사람이 읽고 정한다.
  if (points.length === 0) return { type: "merge", items: [], none: "올라온 강사 피드백을 읽고, 이 고객에게 할 일을 정하세요.", read: "강사 피드백 열기", pass: "확인했어요", label };
  const items = points
    .filter(({ todo }) => todo !== null)
    .map(({ id, from, title, todo }): CheckItem => ({ id, name: title, text: todo === title ? FROM[from] : `${FROM[from]} · 넣을 일: ${todo}` }));
  return { type: "merge", items, none: "의견 가운데 할 일로 넣을 것이 없습니다.", pass: "확인했어요", label };
}

// ---------------------------------------------------------------- 카드 본문

const PICKS = {
  review: { now: 5, ask: "결과를 보고 하나만 누르세요" },
  received: { now: 7, ask: "대표님 답을 듣고 하나만 누르세요" },
  invoice: { now: 8, ask: "청구서를 보낸 뒤 하나만 누르세요" },
  paid: { now: 8, ask: "대표님 답을 듣고 하나만 누르세요" },
} as const;

/** 받기로 한 돈에서 이미 들어온 돈을 뺀다. */
const dueOf = (money: DutyMoney | null): DueMoney => ({ grant: money?.grant ?? null, fee: money?.fee == null ? null : Math.max(0, money.fee - (money.paid ?? 0)) });

export function dayWork(place: OutPlace, look: DayLook, tools: DayTools): DayWork {
  const { line, today, staged } = place;
  const { brief, kind, reason } = line;
  if (!brief || OLD_KINDS.includes(kind) || (kind === "fill" && reason === "no_stage")) return BENCH;

  const label = todayText(line, today).main;
  // 말과 글에 적히는 부탁 기한과 저장하는 날이 같아야 한다.
  const said = withFee({ ...line, brief: { ...brief, askBy: askByOf(place) } }, look.money);
  const wordsOf = (id: string | null, values: DayValues): CallWords | null =>
    dutyWords(said, { said: look.said ?? null, ...(id && { outcome: id as DutyOutcomeId }), ...(values.date && { date: values.date }), ...(values.time && { time: values.time }) });
  const due = dueOf(look.money);
  const cards = outcomeCards(said);
  const choices = cards.map(
    ({ id, title, note }): DayChoice => ({
      id,
      title,
      desc: note,
      fields: dayFields(place, id, due),
      ...(id === "interview_now" && { none: NO_TALK_NOTE }),
      // 이미 받은 돈을 청구하는 글은 보낼 까닭이 없다.
      ...(kind === "invoice" && id === "paid" && { noTalk: true }),
      ...(callMemoSupported(place, id) && { acceptsMemo: true }),
    }),
  );
  const miss = (id: string, values: DayValues): string | null => dayMiss(place, id, values);
  const hasPolicy = line.bucketKey !== null;

  const call = (): DayWork => {
    const first = wordsOf(null, {});
    if (!first || choices.length === 0) return BENCH;
    return { type: "call", plan: planOf(line, today, look.stage), papers: brief.papers, choices, missedId: "missed", words: (id, values) => wordsOf(id, values) ?? first, miss, label };
  };

  if (kind === "docs" || kind === "basics" || (lacksPapers(line) && !applyClosed(line))) {
    return {
      type: "docs",
      now: hasPolicy ? 2 : null,
      told: Boolean(line.follows),
      items: lackItems(line),
      marks: look.marks,
      onMark: tools.onMark,
      words: dutyWords(said, { heard: markedKeys(look.marks) }),
      // 신청 일의 끝내기 이름은 늘 「신청했어요」라, 서류 받기로 보일 때는 바꿔 적는다.
      label: kind === "apply" ? ALL_GOT : label,
    };
  }

  switch (kind) {
    case "interview": {
      // 이야기가 끊긴 고객은 묻기 전에 통화부터 잡는다.
      if (line.silent && cards.some(({ id }) => id === "interview_now")) return call();
      const words = dutyWords(said);
      if (!brief.interview || !words) return BENCH;
      const { filled, total } = brief.interview;
      return { type: "interview", filled, total, papers: brief.papers, words, label };
    }
    case "ai_feedback":
      return aiWork(line, look, tools.runFeedback, label);
    case "coach_feedback":
      return coachWork(line, look, label);
    case "merge_feedback":
      return mergeWork(line, label);
    case "apply": {
      if (!staged) return BENCH;
      const kinds = kindOf(look.category ?? "", null) === null ? OUTCOME_KINDS.map((value) => ({ value, label: KIND_LABEL[value] })) : [];
      const fields = applyFields(place, kinds);
      if (applyClosed(line)) {
        return {
          type: "pick",
          now: 4,
          ask: "신청했는지 확인하고 하나만 누르세요",
          choices: [
            { id: APPLIED, title: "신청했음", desc: "심사 결과를 확인할 일로 넣습니다.", fields },
            { id: NOT_APPLIED, title: "신청하지 못함", desc: "이 정책을 끝내고 다음 정책을 준비합니다.", fields: dayFields(place, NOT_APPLIED) },
          ],
          words: () => null,
          miss,
          label: "결과 저장",
        };
      }
      return { type: "apply", start: look.wrote ? 4 : 3, onWrote: tools.onWrote, words: wordsOf(null, {}), fields, url: webUrl(look.applyUrl), label };
    }
    case "contract":
      return { type: "step", now: hasPolicy ? 6 : null, words: wordsOf(null, {}), label };
    case "review":
    case "received":
    case "invoice":
    case "paid":
      return { type: "pick", now: hasPolicy ? PICKS[kind].now : null, ask: PICKS[kind].ask, choices, words: wordsOf, miss, label };
    case "fill":
      return { type: "fill", fields: dayFields(place, "got_all"), label };
    default:
      return call();
  }
}
