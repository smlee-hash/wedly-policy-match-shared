// 적은 값 → 저장 값과 오류 글. 어떤 칸을 그릴지는 `line.fields` 가 정하고, 종류별 표는 이름 · 꼭 적기 · 날짜 범위만 덮는다.
// 표에 없는 종류는 기본값으로 돌고, 날짜 범위는 서버가 판단한다.
import { isValidDate } from "../../../customer-outcome/judgment";
import { addDays } from "../../../serve/policy-deadline/business-days";
import { NO_DAY_TO_RECEIVE } from "../../../serve/policy-duty/kinds/define";
import type { DutyField, DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCompany } from "../../../serve/policy-work/types";
import type { DutySave, DutyValues } from "../work-api";
import { dayWithWeek, RESULT_TEXT } from "../work-format";

export interface DutyDraft {
  memo: string;
  date: string;
  owner: string;
  when: string;
  result: string;
  /** 「고객이 말한 때」에서 고르지 않고 직접 적은 날짜. */
  whenDate: string;
}

export interface FieldSpec {
  name: DutyField;
  label: string;
  required: boolean;
}

/** 날짜 셈은 서버가 한다 — 화면은 고른 말의 열쇠만 보낸다. */
export const WHEN_CHOICES = [
  { value: "next_week", label: "다음 주쯤" },
  { value: "next_month", label: "다음 달쯤" },
  { value: "unknown", label: "날짜를 말하지 않음" },
] as const;

export const RESULT_CHOICES = Object.entries(RESULT_TEXT).map(([value, { text }]) => ({ value, label: text }));

const LABELS: Record<DutyField, string> = { memo: "고객이 말한 것", date: "날짜", owner: "맡을 사람", when: "고객이 말한 때", result: "심사 결과" };

interface KindRule {
  labels?: Partial<Record<DutyField, string>>;
  memoRequired?: boolean;
  dateOptional?: boolean;
  dates?: "future" | "past";
  /** 접수 마감 전에 다시 봐야 하는 날짜인가. */
  beforeClose?: boolean;
  todayByDefault?: boolean;
}

const contactRule: KindRule = { labels: { date: "다음 연락 날짜" }, memoRequired: true, dateOptional: true, dates: "future" };
const docsRule: KindRule = { labels: { date: "보내 주기로 한 날" }, dates: "future", beforeClose: true };
const past = (date: string): KindRule => ({ labels: { date }, dates: "past" });

const BY_KIND: Record<string, KindRule> = {
  first_contact: contactRule,
  promise: contactRule,
  basics: docsRule,
  docs: docsRule,
  check_in: { labels: { memo: "달라진 것", date: "다음 연락 날짜" }, dates: "future" },
  contract: past("약정한 날이나 보증서 받은 날"),
  received: past("자금이 들어온 날"),
  invoice: { ...past("청구한 날"), todayByDefault: true },
  paid: past("입금된 날"),
  fill: { dates: "past" },
  call_note: { labels: { memo: "통화 내용" }, memoRequired: true },
};

const ruleOf = (kind: string): KindRule => (Object.hasOwn(BY_KIND, kind) ? BY_KIND[kind]! : {});

/** 이 화면이 그릴 수 있는 칸만, 보낸 차례대로. */
export function fieldSpecs(line: Pick<DutyLine, "kind" | "fields">): FieldSpec[] {
  const rule = ruleOf(line.kind);
  return line.fields
    .filter((name) => Object.hasOwn(LABELS, name))
    .map((name) => ({
      name,
      label: rule.labels?.[name] ?? LABELS[name],
      required: name === "memo" ? !!rule.memoRequired : name === "date" ? !rule.dateOptional : true,
    }));
}

export function dateRange(field: "date" | "when", kind: string, today: string): { min?: string; max?: string } {
  const side = field === "when" ? "future" : ruleOf(kind).dates;
  if (side === "future") return { min: addDays(today, 1) };
  return side === "past" ? { max: today } : {};
}

export const emptyDraft = (kind: string, today: string): DutyDraft => ({
  memo: "",
  date: ruleOf(kind).todayByDefault ? today : "",
  owner: "",
  when: "",
  result: "",
  whenDate: "",
});

export const particle = (word: string): string => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? "을" : "를";
};

function missingText({ name, label }: FieldSpec): string {
  if (name === "date" || name === "when") return "날짜를 골라 주세요.";
  return `${label}${particle(label)} ${name === "memo" ? "적어" : "골라"} 주세요.`;
}

/** 흐린 저장 단추를 눌렀을 때의 말 — 단추 옆 한 줄보다 무엇을 하면 되는지 자세하다. */
function pressedText({ name, label }: FieldSpec): string {
  if (name === "when") return "고객이 말한 때를 고르거나 날짜를 적어 주세요.";
  const verb = name === "memo" ? "한 줄 적어" : name === "date" ? "적어" : "골라";
  return `${label}${particle(label)} ${verb} 주세요.`;
}

/** 저장을 막은 첫 칸. */
export interface FieldMiss {
  name: DutyField;
  say: string;
}

function rangeError(day: string, { min, max }: { min?: string; max?: string }): string | null {
  if (!isValidDate(day)) return "날짜를 다시 적어 주세요.";
  if (min && day < min) return "내일부터 고를 수 있습니다.";
  return max && day > max ? "오늘이나 지난 날짜를 골라 주세요." : null;
}

export const NOTHING_TO_WRITE = "이 화면에서 적을 수 없는 칸만 있어 저장할 수 없습니다. 화면을 새로 고친 뒤 다시 열어 주세요.";

/** 저장 값과, 저장하면 안 되는 까닭(없으면 null). `miss` 는 그 까닭이 적는 칸에 있을 때만 있다. */
export function dutyValues(
  line: Pick<DutyLine, "kind" | "fields">,
  draft: DutyDraft,
  today: string,
  /** 접수 마감 전에 다시 볼 날이 오늘 뒤로 없는가(서버의 `noDayLeft`). */
  lastDay = false,
): { values: DutyValues; error: string | null; miss?: FieldMiss } {
  const specs = fieldSpecs(line);
  const values: DutyValues = {};
  let error: string | null = specs.length === 0 && line.fields.length > 0 ? NOTHING_TO_WRITE : null;
  let miss: FieldMiss | undefined;
  for (const spec of specs) {
    const { name } = spec;
    const typedWhen = name === "when" && draft.whenDate !== "";
    const value = typedWhen ? draft.whenDate : draft[name].trim();
    if (!value) {
      if (spec.required && error === null) {
        error = missingText(spec);
        miss = { name, say: pressedText(spec) };
      }
      continue;
    }
    if ((name === "date" || typedWhen) && error === null) {
      error = rangeError(value, dateRange(typedWhen ? "when" : "date", line.kind, today)) ?? (lastDay && ruleOf(line.kind).beforeClose ? NO_DAY_TO_RECEIVE : null);
      if (error !== null) miss = { name, say: error };
    }
    values[typedWhen ? "date" : name] = value;
  }
  return { values, error, miss };
}

/** 끝낸 뒤 판에 남는 한 줄 — 방금 적은 것을 다시 보인다. */
export function savedSay(line: Pick<DutyLine, "kind" | "fields">, { values }: { values: DutyValues }): string {
  if (values.owner) return `${values.owner}에게 맡겼습니다.`;
  if (!values.date) return "저장했습니다.";
  const label = fieldSpecs(line).find((spec) => spec.name === "date")?.label ?? "다음 연락 날짜";
  return `${label} ${dayWithWeek(values.date)}`;
}

/** 뒤 날짜로 간 할 일의 한 줄. */
export function movedSay(line: Pick<DutyLine, "dueOn" | "asks">, action: DutySave["action"]): string {
  const day = dayWithWeek(line.dueOn);
  if (action === "missed") return `전화를 안 받아 ${day}에 다시 나옵니다.`;
  return action === "save" && line.asks.some((ask) => !ask.got) ? `${day}에 자료가 왔는지 다시 봅니다.` : `${day}에 다시 나옵니다.`;
}

/** 이어서 할 고객 할 일이 언제 나오는지. */
export function nextSay(dueOn: string, today: string, owner: string | null): string {
  const day = dayWithWeek(dueOn);
  if (dueOn > today) return `${day}까지입니다. 그날이 되면 「오늘 할 일」에 스스로 나옵니다.`;
  return `${dueOn === today ? "오늘까지입니다" : `${day}까지였습니다`}. ${owner ? `${owner}의 ` : ""}「오늘 할 일」에 들어갔습니다.`;
}

/** 맡길 수 있는 사람과 맡은 고객 수. 화면이 받은 고객 목록에 있는 담당만 나온다. */
export function ownerChoices(companies: readonly Pick<WorkCompany, "owner">[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { owner } of companies) if (owner) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
}
