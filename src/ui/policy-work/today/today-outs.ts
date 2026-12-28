// 「오늘 할 일」의 결과 고르기 — 종류마다 고를 수 있는 결과와, 고르면 저장할 것과, 저장한 뒤 알릴 글을 함께 정한다.
import { FAILURE_CATEGORIES, isFailureCategory } from "../../../customer-outcome/failure";
import { isValidDate, type OutcomeKind } from "../../../customer-outcome/judgment";
import { addBusinessDays, addDays } from "../../../serve/policy-deadline/business-days";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import { DUTY_LIMITS } from "../../../serve/policy-duty/limits";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { particle } from "../duty/duty-form";
import { followUpAt, followUpOn, type BlockReason, type DutySave, type DutyValues, type JourneySave } from "../work-api";
import { dutyDelayAt, lastDelayDay, whenDays, workFrom } from "../work-days";
import { longDay } from "../work-format";
import type { TodayIconName } from "./TodayIcon";
import { clockText, longDayWeek, wonText } from "./today-text";

type IsDayOff = (day: string) => boolean;

/** 결과를 고를 자리. `staged` 는 정책 단계로 저장할 수 있는 건이라는 뜻이다. */
export interface OutPlace {
  line: DutyLine;
  staged: boolean;
  today: string;
  isDayOff: IsDayOff;
}

/** 양식에 적은 값. 날짜는 YYYY-MM-DD, 시각은 HH:MM, 금액은 만 원 단위로 적은 글자다. */
export interface OutInput {
  day: string;
  time: string;
  memo: string;
  amount: string;
  /** 돈으로 받는 지원이 아니다. */
  noMoney: boolean;
  reason: string;
  receipt: string;
  kind: OutcomeKind | null;
}
export const BLANK: OutInput = { day: "", time: "10:00", memo: "", amount: "", noMoney: false, reason: "", receipt: "", kind: null };

export type SavePlan = ({ via: "duty"; save: DutySave } | { via: "journey"; save: JourneySave }) & {
  /** 알림 첫 줄에서 상호 뒤에 붙는 글. */
  label: string;
  /** 알림 둘째 줄 — 다음에 무슨 일이 생기는가. */
  after: string;
};
export interface Miss {
  error: string;
  field: keyof OutInput;
}
export const isMiss = (made: SavePlan | Miss): made is Miss => "error" in made;

/** `missed` 는 남길 글만 있는 칸이다. 글이 있을 때만 화면이 연다. */
export type OutForm = "when" | "memo" | "reason" | "won" | "lost" | "money" | "day" | "missed";
export interface Out {
  id: string;
  tone: "good" | "wait" | "stop";
  icon: TodayIconName;
  title: string;
  note: string;
  /** 저장하기 전에 적을 것. 없으면 누르는 대로 저장한다. */
  form?: OutForm;
  /** 저장하지 않고 고객에게 할 말을 연다. */
  ask?: true;
  save: (input: OutInput) => SavePlan | Miss;
}

const MEMO_LIMIT = 1000;
const NEXT_COMES = "다음 할 일은 할 때가 되면 여기에 나와요.";
const PART_LEFT = "덜 들어온 돈은 할 일로 남아요.";

/** 「내일」 또는 「12월 29일(화)에」. */
const againDay = (day: string, today: string): string => (day === addDays(today, 1) ? "내일" : `${longDayWeek(day)}에`);
const whenWord = (day: string, time: string): string => `${longDayWeek(day)} ${clockText(time)}`;

const MAN = 10_000;
/** 만 원 단위로 적은 글을 원으로. 숫자가 아니면 null. */
export function wonOf(typed: string): number | null {
  const plain = typed.replace(/[,\s]/g, "");
  if (!/^\d{1,8}(\.\d{1,4})?$/.test(plain)) return null;
  return Math.round(Number(plain) * MAN);
}
/** 원을 만 원 칸에 넣을 글로. */
export const manText = (won: number): string => (won / MAN).toLocaleString("ko-KR", { maximumFractionDigits: 4 });

function moneyMiss(typed: string): Miss | null {
  if (!typed.trim()) return { error: "금액을 적어 주세요.", field: "amount" };
  const won = wonOf(typed);
  if (won === null) return { error: "금액은 숫자로 적어 주세요.", field: "amount" };
  return won === 0 ? { error: "금액을 적어 주세요.", field: "amount" } : null;
}

/** 오늘이나 지난 날만 고르는 칸. */
function pastMiss(day: string, today: string, empty: string): Miss | null {
  if (!isValidDate(day)) return { error: empty, field: "day" };
  return day > today ? { error: "오늘까지만 고를 수 있어요.", field: "day" } : null;
}

/** 미룰 수 있는 마지막 날. 접수 마감을 넘기지 못하며, 남은 날이 없으면 `max` 가 오늘이거나 그 앞이다. */
export function lastDay({ line, today, isDayOff }: OutPlace): { max: string; closesOn: string | null } {
  return lastDelayDay(dutyDelayAt(line, today), today, isDayOff);
}

export interface QuickWhen {
  key: string;
  name: string;
  day: string;
  time: string;
}
/** 「언제 다시 할까요?」의 빠른 단추. 고를 수 없는 날은 빼고 준다. */
export function quickWhens(place: OutPlace): QuickWhen[] {
  const { today, isDayOff } = place;
  const next = addBusinessDays(today, 1, isDayOff);
  const word = next === addDays(today, 1) ? "내일" : "다음 근무일";
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const monday = addDays(today, (8 - weekday) % 7 || 7);
  const week = workFrom(monday, isDayOff);
  const far = week <= next ? { name: "일주일 뒤", day: workFrom(addDays(today, 7), isDayOff) } : { name: week === monday ? "다음 월요일" : "다음 주 첫날", day: week };
  const { max } = lastDay(place);
  return [
    { key: "am", name: `${word} 오전`, day: next, time: "10:00" },
    { key: "pm", name: `${word} 오후`, day: next, time: "14:00" },
    { key: "week", ...far, time: "10:00" },
  ].filter(({ day }) => day <= max);
}

/** 고른 날짜와 시각을 저장해도 되는가. */
export function whenMiss(place: OutPlace, { day, time }: Pick<OutInput, "day" | "time">): Miss | null {
  const { today, isDayOff } = place;
  if (!isValidDate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "날짜와 시각을 모두 적어 주세요.", field: isValidDate(day) ? "time" : "day" };
  if (day <= today) return { error: "내일부터 고를 수 있어요.", field: "day" };
  if (isDayOff(day)) return { error: `${longDay(day)}은 쉬는 날이에요. 다른 날을 골라 주세요.`, field: "day" };
  const { max, closesOn } = lastDay(place);
  if (day <= max) return null;
  if (!closesOn) return { error: `${longDay(max)}까지만 고를 수 있어요.`, field: "day" };
  return { error: max <= today ? "신청 마감이 코앞이라 뒤로 미룰 수 없어요." : `신청 마감 전인 ${longDay(max)}까지만 고를 수 있어요.`, field: "day" };
}

const duty = (save: DutySave, label: string, after: string): SavePlan => ({ via: "duty", save, label, after });
const journey = (save: JourneySave, label: string, after: string): SavePlan => ({ via: "journey", save, label, after });

type WhenLook = Pick<Out, "id" | "title" | "note"> & Partial<Pick<Out, "tone" | "icon">>;
/** 날짜와 시각을 고르면 그때 다시 알리는 결과. 같은 할 일을 그날로 옮긴다. `delay` 는 우리가 미룬 날, `callback` 은 고객이 정한 날이다. */
function whenOut(place: OutPlace, action: "delay" | "callback", look: WhenLook): Out {
  return {
    tone: "wait",
    icon: "clock",
    form: "when",
    ...look,
    save: (input) => {
      const miss = whenMiss(place, input);
      if (miss) return miss;
      const at = whenWord(input.day, input.time);
      return duty({ action, values: { date: input.day, time: input.time } }, `${look.title} · ${at}`, `${at}에 다시 알려 드려요.`);
    },
  };
}
const later = (place: OutPlace, look: WhenLook): Out => whenOut(place, "delay", look);
const agreed = (place: OutPlace, look: WhenLook): Out => whenOut(place, "callback", look);

function missed(place: OutPlace): Out {
  const next = addBusinessDays(place.today, 1, place.isDayOff);
  const again = `${againDay(next, place.today)} 다시 알려 드려요`;
  const stage = place.staged && ANSWERABLE.includes(place.line.kind);
  return {
    id: "missed",
    tone: "wait",
    icon: "missed",
    title: "전화를 안 받음",
    note: again,
    save: () =>
      stage
        ? journey({ action: "later", kind: "missed", followUpAt: followUpAt(next, "am") }, "전화를 안 받음", `${again}.`)
        : duty({ action: "missed", values: {} }, "전화를 안 받음", `${again}.`),
  };
}

/** 혼자 풀 수 없는 일. 끝나지 않고 다음 근무일에 다시 뜨며 팀장 화면에도 보인다. */
function blocked(place: OutPlace, reason: BlockReason, look: Pick<Out, "id" | "icon" | "title" | "note"> & Partial<Pick<Out, "tone">>, memo?: string): Out {
  const next = addBusinessDays(place.today, 1, place.isDayOff);
  const after = `팀장 화면에도 보여요. ${againDay(next, place.today)} 다시 알려 드려요.`;
  return { tone: "stop", ...look, save: () => duty({ action: "blocked", values: memo ? { reason, memo } : { reason } }, look.title, after) };
}

const wrongNumber = (place: OutPlace): Out => blocked(place, "wrong_number", { id: "wrong", icon: "user", title: "번호가 틀림", note: "팀장에게 맞는 번호를 물어봐 둬요" });

/** 고객이 안 하겠다고 한 정책을 닫는다. 까닭 하나를 고른다. */
const declined = (title: string): Out => ({
  id: "no",
  tone: "stop",
  icon: "no",
  title,
  note: "이 지원금은 닫아요. 맞는 다른 지원금이 있으면 다시 나와요",
  form: "reason",
  save: ({ reason, memo }) => {
    const dismissReason = DISMISS_REASONS.find((one) => one === reason);
    if (!dismissReason) return { error: "이유를 하나 골라 주세요.", field: "reason" };
    return journey({ action: "decide", decision: "exclude", dismissReason, ...memoOf(memo) }, `${title} · ${dismissReason}`, "맞는 다른 지원금이 있으면 할 일로 나와요.");
  },
});

const memoOf = (memo: string): { memo?: string } => {
  const text = memo.trim().slice(0, MEMO_LIMIT);
  return text ? { memo: text } : {};
};

/** 고객이 답을 정하는 정책 안내. 단계로 저장할 수 있으면 단계에 남긴다. */
const ANSWERABLE: readonly string[] = ["guide", "first_guide", "answer"];

/** 통화 결과를 적고 끝낸다. 날짜를 받는 종류면 그날 다시 나오게 한다. */
function noted({ line }: OutPlace, title: string, day: string, time: string, dated = line.fields.includes("date")): SavePlan {
  const values: DutyValues = { memo: `통화 결과: ${title}`, ...(dated && { date: day, time }) };
  return duty({ action: "save", values }, title, dated ? `${whenWord(day, time)}에 다시 알려 드려요.` : NEXT_COMES);
}

/**
 * 걸린 정책 없이 안 하겠다고 한 고객. 일주일 뒤에 다시 연락한다.
 * 인터뷰는 저장에 날짜가 들면 서버가 「인터뷰하기로 한 날」로 적어(save.ts) 날짜를 넣지 않는다.
 */
function refused(place: OutPlace): Out {
  const dated = place.line.fields.includes("date") && place.line.kind !== "interview";
  return {
    id: "no",
    tone: "stop",
    icon: "no",
    title: "안 하겠다고 함",
    note: dated ? "일주일 뒤에 다시 연락하도록 잡아 둬요" : "통화 결과를 적어 둬요",
    save: () => noted(place, "안 하겠다고 함", workFrom(addDays(place.today, 7), place.isDayOff), "10:00", dated),
  };
}

/** 통화한 뒤의 결과. 정책이 걸린 안내는 고객의 답을, 그 밖은 통화 결과와 다음 날짜를 남긴다. */
function callOuts(place: OutPlace): Out[] {
  const { line, staged, today, isDayOff } = place;
  const stage = staged && ANSWERABLE.includes(line.kind);
  const { max } = lastDay(place);
  const next = addBusinessDays(today, 1, isDayOff);
  // 서버(contact.ts)는 정책 단계 「생각해 보겠다고 함」(hold)만 마감 임박 시 다음 근무일을 허용한다.
  const thinkMax = stage && max < next ? next : max;
  const dated = line.fields.includes("date");
  const soon = addBusinessDays(today, 2, isDayOff);
  const wait = workFrom(addDays(today, 3), isDayOff);
  const think = wait > thinkMax ? thinkMax : wait;
  const thinkTime = "10:00";
  const thinking = "생각해 보겠다고 함";

  const newcomer = line.kind === "first_contact";
  const checkOn = newcomer ? `${longDayWeek(soon)}에 서류를` : `${whenWord(soon, "10:00")}에`;

  const yes: Out = {
    id: "yes",
    tone: "good",
    icon: "ok",
    title: newcomer ? "서류를 보내 주기로 함" : "하겠다고 함",
    note: stage ? "서류와 신청을 다음 할 일로 잡아 둬요" : dated ? `${checkOn} 확인하도록 잡아 둬요` : "통화 결과를 적어 둬요",
    save: () => (stage ? journey({ action: "decide", decision: "go" }, "하겠다고 함", "서류와 신청이 다음 할 일로 나와요.") : noted(place, yes.title, soon, "10:00")),
  };
  const maybe: Out = {
    id: "think",
    tone: "wait",
    icon: "think",
    title: thinking,
    note: `${whenWord(think, thinkTime)}에 다시 알려 드려요`,
    save: () => {
      const after = `${whenWord(think, thinkTime)}에 다시 알려 드려요.`;
      if (stage) return journey({ action: "decide", decision: "hold", followUpAt: followUpOn(think, thinkTime) }, thinking, after);
      // 생각해 보겠다는 답은 인터뷰 약속이 아니라서 인터뷰는 날짜만 뒤로 미룬다.
      return dated && line.kind !== "interview" ? noted(place, thinking, think, thinkTime) : duty({ action: "delay", values: { date: think, time: thinkTime } }, thinking, after);
    },
  };
  const no = stage ? declined("안 하겠다고 함") : refused(place);
  const again = agreed(place, { id: "again", title: "다시 걸어 달라고 함", note: "날짜와 시각을 고르면 그때 맨 위로 올려 드려요" });
  // 마감까지 남은 날이 없으면 뒤로 미루는 결과를 보이지 않는다(정책 단계 hold 는 다음 근무일 1회 허용).
  const waits = [...(thinkMax > today ? [maybe] : []), ...(max > today ? [again] : [])];
  const calls = [yes, ...waits, missed(place), no, wrongNumber(place)];
  if (line.reason !== "promised_work") return calls;
  const kept: Out = {
    id: "kept",
    tone: "good",
    icon: "ok",
    title: "약속한 일을 했음",
    note: "이 약속은 끝난 것으로 적어 둬요",
    save: () => duty({ action: "save", values: { memo: "약속한 일을 했음" } }, "약속한 일을 했음", NEXT_COMES),
  };
  return [kept, ...calls.filter(({ id }) => id !== "yes")];
}

/** 안부 전화. */
function checkInOuts(place: OutPlace): Out[] {
  const { line, today, isDayOff } = place;
  const day = workFrom(addDays(today, 21), isDayOff);
  const dated = line.fields.includes("date");
  const same = "달라진 점이 없음";
  return [
    {
      id: "changed",
      tone: "good",
      icon: "ok",
      title: "달라진 점이 있음",
      note: "적어 두면 다음에 전화할 때 바로 볼 수 있어요",
      form: "memo",
      save: ({ memo }) => {
        const text = memo.trim();
        if (!text) return { error: "달라진 점을 한 줄 적어 주세요.", field: "memo" };
        return duty({ action: "save", values: { memo: text.slice(0, MEMO_LIMIT) } }, "달라진 점이 있음", "적은 내용은 고객 기록에 남겼어요.");
      },
    },
    {
      id: "same",
      tone: "wait",
      icon: "clock",
      title: same,
      note: `${longDayWeek(day)}에 다시 안부를 묻게 해 드려요`,
      save: () => duty({ action: "save", values: { memo: `통화 결과: ${same}`, ...(dated && { date: day }) } }, same, `${longDayWeek(day)}에 다시 알려 드려요.`),
    },
    agreed(place, { id: "again", title: "다시 걸어 달라고 함", note: "날짜와 시각을 고르면 그때 맨 위로 올려 드려요" }),
    missed(place),
    refused(place),
    wrongNumber(place),
  ];
}

/** 다음에 연락할 날 정하기. */
function setDateOuts(place: OutPlace): Out[] {
  const { today, isDayOff } = place;
  const week = whenDays(today, isDayOff).next_week;
  const outs: Out[] = [
    {
      id: "set",
      tone: "good",
      icon: "clock",
      title: "날짜 적기",
      note: "고른 날에 다시 알려 드려요",
      form: "when",
      save: (input) => {
        const miss = whenMiss(place, input);
        if (miss) return miss;
        const at = whenWord(input.day, input.time);
        return duty({ action: "save", values: { date: input.day, time: input.time } }, `다음 연락 · ${at}`, `${at}에 다시 알려 드려요.`);
      },
    },
  ];
  if (week) {
    outs.push({
      id: "none",
      tone: "wait",
      icon: "call",
      title: "아직 날짜를 못 정함",
      note: `${longDayWeek(week)}에 다시 물어보게 해 드려요`,
      save: () => duty({ action: "save", values: { when: "next_week" } }, "아직 날짜를 못 정함", `${longDayWeek(week)}에 다시 알려 드려요.`),
    });
  }
  return [...outs, missed(place), wrongNumber(place)];
}

function docsOuts(place: OutPlace): Out[] {
  const { line, today } = place;
  const send = agreed(place, { id: "send", tone: "good", title: "보내 주기로 함", note: "받기로 한 날을 고르면 그날 다시 알려 드려요" });
  const cant = blocked(place, "no_docs", { id: "cant", icon: "no", title: "서류를 못 구한다고 함", note: "대신 낼 서류가 있는지 팀장에게 물어봐 둬요" });
  return [...(lastDay(place).max > today ? [line.fields.includes("date") ? { ...send, save: promised(place) } : send] : []), missed(place), cant];
}
/** 서류를 받기로 한 날. 미루기가 아니라 받기로 한 날로 적는다. */
const promised =
  (place: OutPlace): Out["save"] =>
  (input) => {
    const miss = whenMiss(place, input);
    if (miss) return miss;
    const at = whenWord(input.day, input.time);
    return duty({ action: "save", values: { date: input.day, time: input.time } }, `보내 주기로 함 · ${at}`, `${at}에 서류가 왔는지 확인하게 해 드려요.`);
  };

/** 받을 것을 다 받았다. */
export const docsDone = (line: Pick<DutyLine, "kind">): SavePlan =>
  duty({ action: "save", values: {} }, "서류를 다 받음", line.kind === "docs" ? "신청할 차례가 되면 바로 나와요." : NEXT_COMES);

/** 지난 날짜 하나를 적고 끝내는 결과. */
function dayOut(place: OutPlace, look: Pick<Out, "id" | "title" | "note">, empty: string, after: string): Out {
  return {
    tone: "good",
    icon: "ok",
    form: "day",
    ...look,
    save: ({ day }) => pastMiss(day, place.today, empty) ?? duty({ action: "save", values: { date: day } }, `${look.title} · ${longDayWeek(day)}`, after),
  };
}

const contractOuts = (place: OutPlace): Out[] => [
  dayOut(place, { id: "signed", title: "계약서를 썼음", note: "계약한 날을 적으면 다음 일로 넘어가요" }, "계약한 날을 골라 주세요.", NEXT_COMES),
  agreed(place, { id: "send", title: "보내 주기로 함", note: "받기로 한 날을 고르면 그날 다시 알려 드려요" }),
  missed(place),
  blocked(place, "ask_lead", { id: "no", icon: "no", title: "계약을 안 하겠다고 함", note: "팀장에게 바로 알려 둬요" }, "계약을 안 하겠다고 함"),
];

function reviewOuts(place: OutPlace): Out[] {
  const { today, isDayOff } = place;
  const next = addBusinessDays(today, 1, isDayOff);
  const again = `${next === addDays(today, 1) ? `내일 ${clockText("14:00")}` : whenWord(next, "14:00")}에 다시 알려 드려요`;
  // 결과 확인은 서버가 할 일 번호로 정확한 성과 줄(ref.id)과 단계 상태(place === "applied")를 직접 확인해 저장한다.
  return [
    {
      id: "won",
      tone: "good",
      icon: "ok",
      title: "뽑힘",
      note: "뽑힌 금액을 적으면 입금을 확인하는 일로 넘어가요",
      form: "won",
      save: ({ amount, noMoney }) => {
        const miss = noMoney ? null : moneyMiss(amount);
        if (miss) return miss;
        const won = noMoney ? 0 : wonOf(amount);
        const label = noMoney || won === null ? "뽑힘" : `뽑힘 · ${wonText(won)}`;
        return duty(
          { action: "save", values: { result: "approved", ...(won !== null && { amount: String(won) }) } },
          label,
          noMoney ? "이 일은 다 끝났어요." : "지원금이 들어왔는지 확인하는 일이 다음에 나와요.",
        );
      },
    },
    {
      id: "wait",
      tone: "wait",
      icon: "clock",
      title: "아직 발표가 안 남",
      note: again,
      save: () => duty({ action: "delay", values: { date: next, time: "14:00" } }, "아직 발표가 안 남", `${again}.`),
    },
    {
      id: "lost",
      tone: "stop",
      icon: "no",
      title: "떨어짐",
      note: "떨어진 이유를 고르면 맞는 다른 지원금을 찾을 때 써요",
      form: "lost",
      save: ({ reason, memo }) => {
        if (!isFailureCategory(reason) || reason === "gaveup") return { error: "떨어진 이유를 하나 골라 주세요.", field: "reason" };
        const said = memo.trim().slice(0, MEMO_LIMIT);
        return duty(
          { action: "save", values: { result: "rejected", reason, ...(said && { memo: said }) } },
          "떨어짐",
          "맞는 다른 지원금이 있으면 할 일로 나와요.",
        );
      },
    },
  ];
}

/** 돈이 들어온 날과 금액. `label` 은 저장한 뒤 상호 뒤에 붙는 글, `due` 는 들어와야 할 금액(모르면 null). */
function moneyOut(place: OutPlace, look: Pick<Out, "id" | "title" | "note">, label: (day: string, won: number) => string, due: number | null, after: string): Out {
  return {
    tone: "good",
    icon: "ok",
    form: "money",
    ...look,
    save: ({ day, amount }) => {
      const miss = pastMiss(day, place.today, "들어온 날을 골라 주세요.") ?? moneyMiss(amount);
      if (miss) return miss;
      const won = wonOf(amount)!;
      return duty({ action: "save", values: { date: day, amount: String(won) } }, label(day, won), due !== null && won < due ? PART_LEFT : after);
    },
  };
}

/** 들어와야 할 돈. 모르면 null. */
export interface DueMoney {
  grant: number | null;
  /** 아직 덜 받은 성공보수. */
  fee: number | null;
}
const NO_MONEY: DueMoney = { grant: null, fee: null };

const receivedOuts = (place: OutPlace, due: DueMoney): Out[] => [
  moneyOut(place, { id: "in", title: "들어왔음", note: "들어온 날과 금액을 적으면 청구할 일로 넘어가요" }, (day, won) => `${longDayWeek(day)}에 ${wonText(won)} 들어옴`, due.grant, "성공보수를 청구하는 일이 다음에 나와요."),
  later(place, { id: "notyet", title: "아직 안 들어왔음", note: "언제 다시 볼지 고르면 그날 알려 드려요" }),
  missed(place),
];

/** 성공보수 입금 확인. 통장에 없으면 고객에게 여쭤보고(`asking`) 답을 고른다. */
function paidOuts(place: OutPlace, due: DueMoney, asking: boolean): Out[] {
  const paid = moneyOut(place, { id: "paid", title: "들어왔음", note: "들어온 날과 금액을 적으면 이번 일이 끝나요" }, (_day, won) => `성공보수 ${wonText(won)} 받음`, due.fee, "이 일은 다 끝났어요.");
  if (asking) return [paid, agreed(place, { id: "will", title: "보내 주기로 함", note: "보내기로 한 날을 고르면 그날 다시 알려 드려요" }), missed(place)];
  const ask: Out = { ...later(place, { id: "notpaid", title: "아직 안 들어왔음", note: "고객에게 여쭤볼 말을 바로 보여 드려요" }), form: undefined, ask: true };
  return [paid, ask];
}

/** 피드백은 고객에게 전화하지 않는 우리 일이라 한 것만 적어 끝낸다. 서버는 값을 받지 않는다(save.ts). */
function feedbackOuts({ line }: OutPlace): Out[] {
  const [title, note, after] =
    line.kind === "ai_feedback"
      ? ["AI 피드백을 확인했음", "강사에게 물어보는 일로 넘어가요", "다음은 강사에게 물어볼 차례예요."]
      : line.kind === "merge_feedback"
        ? ["할 일을 정했음", "할 일을 새로 넣지는 않고 이 일만 끝내요", NEXT_COMES]
        : line.reason === "coach_waiting"
          ? ["강사 답을 확인했음", "확인한 것으로 적어 둬요", NEXT_COMES]
          : ["강사에게 물어봤음", "물어본 것으로 적고 답을 기다려요", NEXT_COMES];
  return [{ id: "done", tone: "good", icon: "ok", title, note, save: () => duty({ action: "save", values: {} }, title, after) }];
}

/** 이 할 일에서 고를 수 있는 결과. 결과를 고르는 일이 아니면 빈 목록이다. */
export function outsOf(place: OutPlace, { due = NO_MONEY, asking = false }: { due?: DueMoney; asking?: boolean } = {}): Out[] {
  switch (place.line.kind) {
    case "check_in":
      return checkInOuts(place);
    case "set_date":
      return setDateOuts(place);
    case "docs":
    case "basics":
    case "proof":
      return docsOuts(place);
    case "contract":
      return contractOuts(place);
    case "review":
      return reviewOuts(place);
    case "received":
      return receivedOuts(place, due);
    case "paid":
      return paidOuts(place, due, asking);
    case "first_contact":
    case "interview":
    case "promise":
    case "first_guide":
    case "guide":
    case "answer":
    case "next_chance":
      return callOuts(place);
    case "ai_feedback":
    case "coach_feedback":
    case "merge_feedback":
      return feedbackOuts(place);
    default:
      return [];
  }
}

/** 신청을 못 했을 때. */
export const applyClosed = (line: DutyLine): boolean => line.kind === "apply" && line.reason === "apply_closed";

/** 접수가 끝났으면 서류를 더 받아도 신청할 수 없어, 못 한 까닭만 남긴다. */
export const applyStops = (place: OutPlace): Out[] => (applyClosed(place.line) ? [declined("신청하지 못했음")] : [
  blocked(place, "more_docs", { id: "more", tone: "wait", icon: "docs", title: "서류가 더 필요함", note: "팀장 화면에도 보이고, 다음 근무일에 다시 알려 드려요" }),
  declined("고객이 안 하겠다고 함"),
]);

/** 신청을 마쳤다. 접수 번호가 있어야 저장한다. 접수가 끝난 뒤에 적으면 신청한 날도, 분야로 못 정하는 정책은 종류도 받는다. */
export function applyPlan(
  { today }: Pick<OutPlace, "today">,
  receipt: string,
  day: string = today,
  kind: OutcomeKind | null = null,
  askKind = false,
): SavePlan | Miss {
  const receiptNo = receipt.trim();
  if (!receiptNo) return { error: "접수 번호를 적으면 눌러져요.", field: "receipt" };
  if (!isValidDate(day)) return { error: "신청한 날을 고르면 눌러져요.", field: "day" };
  if (day > today) return { error: "신청한 날은 오늘까지만 고를 수 있어요.", field: "day" };
  if (askKind && !kind) return { error: "정책 종류를 고르면 눌러져요.", field: "kind" };
  return journey(
    { action: "apply", uploadId: null, receiptNo, appliedOn: day, kind: askKind ? kind : null },
    `신청 끝냄 · 접수 번호 ${receiptNo}`,
    "결과를 확인할 때가 되면 다시 알려 드려요.",
  );
}

/** 오늘 청구하면 돈이 들어왔는지 다시 볼 날. 서버가 입금 확인 할 일을 잡는 날과 같다. */
export const payDay = ({ today, isDayOff }: Pick<OutPlace, "today" | "isDayOff">): string => workFrom(addDays(today, DUTY_LIMITS.paidDays), isDayOff);

/** 성공보수 청구서를 보냈다. */
export const invoicePlan = (place: Pick<OutPlace, "today" | "isDayOff">, fee: number | null): SavePlan =>
  duty(
    { action: "save", values: { date: place.today, ...(fee !== null && { amount: String(fee) }) } },
    fee === null ? "청구서 보냄" : `청구서 보냄 · ${wonText(fee)}`,
    `${againDay(payDay(place), place.today)} 돈이 들어왔는지 다시 알려 드려요.`,
  );

/** 고객에게 글을 보냈다. 답을 기다리는 일이라 끝내지 않고 다음 근무일에 다시 본다. 미룰 날이 없으면 null. */
export function sentPlan(place: OutPlace, fee: number | null): SavePlan | null {
  const { line, today, isDayOff } = place;
  if (line.kind === "invoice") return invoicePlan(place, fee);
  const day = addBusinessDays(today, 1, isDayOff);
  if (day > lastDay(place).max) return null;
  const docs = line.kind === "docs" || line.kind === "basics";
  return duty({ action: "delay", values: { date: day, time: docs ? "13:00" : "10:00" } }, "문자 보냄", `${docs ? "서류가" : "답이"} 왔는지 ${againDay(day, today)} 다시 알려 드려요.`);
}

/** 정리할 기록 가운데 이 화면에서 바로 적는 것. */
export function recordOut(place: OutPlace, name: string): Out | null {
  const { kind } = place.line;
  if (kind === "fill") return dayOut(place, { id: "set", title: "날짜 적기", note: "" }, `${name}${particle(name)} 골라 주세요.`, NEXT_COMES);
  if (kind !== "call_note") return null;
  return {
    id: "note",
    tone: "good",
    icon: "ok",
    title: "통화 내용 적기",
    note: "",
    form: "memo",
    save: ({ memo }) => {
      const text = memo.trim();
      return text ? duty({ action: "save", values: { memo: text.slice(0, MEMO_LIMIT) } }, "통화 내용을 적음", "고객 기록에 남겼어요.") : { error: "통화 내용을 한 줄 적어 주세요.", field: "memo" };
    },
  };
}

/** 고르는 이유의 목록. */
export const DECLINE_CHOICES = DISMISS_REASONS.map((name) => ({ value: name as string, label: name as string }));
export const LOST_CHOICES = FAILURE_CATEGORIES.filter(({ key }) => key !== "gaveup").map(({ key, label }) => ({ value: key as string, label: label as string }));
