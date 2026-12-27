// 기록의 서버 답을 화면에 보일 글로 바꾼다. 화면 부품은 줄의 글을 만들지 않는다.
import { daysBetween } from "../../../customer-outcome/judgment";
import type { ReadingKind } from "../../../serve/policy-journey/codes";
import type { AheadLine, HistoryLine, JourneyHistory, UnsortedLine } from "../../../serve/policy-journey/history";
import { kstDateKey } from "../../../serve/policy-deadline/kst";
import { particle } from "../../policy-work/duty/duty-form";
import { dueText, shortDay } from "../../policy-work/work-format";
import { BLOCKER_NAMES } from "../review/blocker-names";
import { knownKinds } from "../review/review-check";

type EventLine = Extract<HistoryLine, { kind: "event" }>;

export interface LogEntry {
  id: string;
  /** 한국 날짜 YYYY-MM-DD. */
  day: string;
  /** 한국 시각 HH:MM. */
  time: string;
  /** 시스템이 남긴 줄. */
  auto: boolean;
  title: string;
  byName: string;
  sub: string;
  canUndo: boolean;
}

export interface LogDay {
  key: string;
  name: string;
  people: LogEntry[];
  autos: LogEntry[];
}

const FIRST = 5;
const KST_MS = 9 * 60 * 60 * 1000;
const STEP_NAMES: Record<string, string> = { found: "안내", guided: "고객 답", decided: "신청", applied: "결과", closed: "결과" };
const DECISION_NAMES: Record<string, string> = { go: "신청하기로 함", hold: "생각해 봄", exclude: "신청 안 함" };
const RESULT_NAMES: Record<string, string> = { approved: "선정", rejected: "탈락", dropped: "포기" };
const FIELD_NAMES: Record<string, string> = {
  kind: "종류",
  policyName: "정책 이름",
  stage: "단계",
  appliedAt: "신청일",
  selectedAt: "선정일",
  guaranteedAt: "보증 완료일",
  receivedAt: "수령일",
  failedAt: "안 된 날",
  amount: "금액",
  files: "파일",
  memo: "메모",
};

const clockOf = (at: Date): string => new Date(at.getTime() + KST_MS).toISOString().slice(11, 16);
const momentText = (value: Date): string => {
  const at = new Date(value);
  return `${shortDay(kstDateKey(at))} ${clockOf(at)}`;
};

const contactTitle = (sourceKind: string, seconds?: number): string => {
  if (sourceKind === "email") return "메일";
  if (sourceKind === "linktalk") return "카카오톡 대화";
  return seconds === undefined ? "통화" : `통화 ${Math.max(1, Math.round(seconds / 60))}분`;
};

const headOf = (note: string): string => note.split(" · ")[0];
const tailOf = (note: string): string => note.split(" · ").slice(1).join(" · ");
/** 제목과 같은 머리는 빼고, 다른 화면이 제 말로 적은 글은 통째로 둔다. */
const restOf = (note: string, name: string): string => (headOf(note) === name ? tailOf(note) : note);
const decisionName = (line: EventLine): string => DECISION_NAMES[line.decision ?? ""] ?? headOf(line.note);
const blockerText = (kinds: string[]): string => knownKinds(kinds).map((kind) => BLOCKER_NAMES[kind]).join(" · ");

function eventTitle(line: EventLine): string {
  switch (line.action) {
    case "guide":
      return "안내";
    case "decide":
      return ["고객 답", decisionName(line)].filter(Boolean).join(" · ");
    case "apply":
      return "신청함";
    case "link":
      return "신청 기록 이음";
    case "result":
      return ["결과", RESULT_NAMES[line.result ?? ""]].filter(Boolean).join(" · ");
    case "retry":
      return `${line.attempt}번째 도전 · 다시 도전하기로 함`;
    case "delay":
      return "미룸";
    case "stuck":
      return line.why === "방법을 모르겠음" ? "강사 답을 기다리는 중" : "막힘";
    case "missed":
      return "전화를 안 받음";
    // 다른 화면의 저장을 따라 움직인 줄은 저장된 글이 없을 수 있다.
    case "reopen":
      return "다시 열기";
    case "settle": {
      const to = STEP_NAMES[line.toStage ?? ""];
      return to ? `「${to}」 단계로 되돌림` : "단계를 되돌림";
    }
    default:
      return headOf(line.note) || "단계가 바뀜";
  }
}

/** 저장된 「머리 · 설명」 글에서 제목이 말하지 않은 것. */
function noteSub(line: EventLine): string {
  switch (line.action) {
    case "guide":
      return restOf(line.note, "안내함");
    case "decide":
      return line.note === DECISION_NAMES.go ? "고객이 신청하기로 했습니다" : restOf(line.note, decisionName(line));
    case "apply":
    case "result":
    case "missed":
      return tailOf(line.note);
    case "link":
      return headOf(line.note) === "신청 기록 이음" ? tailOf(line.note) : line.note;
    case "delay":
    case "stuck":
      return line.note;
    case "rewind":
    case "settle": {
      const from = STEP_NAMES[line.fromStage ?? ""];
      return !from || from === STEP_NAMES[line.toStage ?? ""] ? "" : `「${from}」에서 되돌렸습니다`;
    }
    case "review":
      return blockerText(line.blockerKinds ?? []);
    default:
      return "";
  }
}

function eventSub(line: EventLine): string {
  const fileWord = line.confirmed || (line.action === "result" && line.result !== "approved") ? "첨부" : line.action === "result" ? "승인서" : "접수증";
  return [
    line.files?.length ? `${fileWord} ${line.files.join(", ")}` : "",
    line.receiptNo ? `접수 번호 ${line.receiptNo}` : "",
    noteSub(line),
    line.appliedOn ? `신청한 날 ${shortDay(line.appliedOn)}` : "",
    line.memo,
  ]
    .filter(Boolean)
    .join(" · ");
}

interface LineText {
  title: string;
  sub: string;
  /** 시스템이 남긴 줄이면 제목과 작은 글 대신 보일 한 문장. */
  auto?: string;
}

const AUTO_GUIDED: Record<string, string> = { "auto-call": "통화에서 이 정책을 안내했습니다", "auto-mail": "메일로 이 정책을 안내했습니다" };

/** 줄의 제목과 작은 글. 보일 것이 없는 줄은 null. */
function lineText(line: HistoryLine, byId: ReadonlyMap<string, HistoryLine>): LineText | null {
  switch (line.kind) {
    case "found":
      return { title: "찾음", sub: "조건에 맞는 정책으로 찾았습니다", auto: "조건에 맞는 정책으로 찾았습니다" };
    case "event": {
      if (line.action !== "undo") return { title: eventTitle(line), sub: eventSub(line), ...(line.action === "guide" && { auto: AUTO_GUIDED[line.via] }) };
      const target = byId.get(line.undid ?? "");
      return { title: target?.kind === "event" ? `${eventTitle(target)} 되돌림` : line.note, sub: "" };
    }
    case "reading":
      return { title: contactTitle(line.shows.sourceKind, line.seconds), sub: line.quote ?? "" };
    case "file":
      return { title: "파일 올림", sub: line.name };
    case "outcome": {
      const fields = Object.keys(line.changes).flatMap((field) => FIELD_NAMES[field] ?? []);
      return fields.length ? { title: `성과 고침 · ${fields.join(", ")}`, sub: "" } : null;
    }
    case "docs":
      return line.total === null
        ? { title: `준비 서류 ${line.done}개 준비됨`, sub: "" }
        : { title: `준비 서류 ${line.total}개 가운데 ${line.done}개 준비됨`, sub: line.done === line.total ? "받을 서류가 모두 모였습니다" : "" };
    case "work":
      // 지운 단계의 기록은 단계 이름이 없다.
      return { title: [line.step || "업무 현황", line.status].filter(Boolean).join(" → "), sub: line.body ?? "" };
    case "review":
      return { title: "돌아보기 남김", sub: blockerText(line.blockerKinds) };
  }
}

/** 새것부터. */
export function logEntries(lines: HistoryLine[]): LogEntry[] {
  const byId = new Map(lines.map((line) => [line.id, line]));
  return [...lines].reverse().flatMap((line) => {
    const text = lineText(line, byId);
    if (!text) return [];
    // 통신을 지나며 날짜는 글이 된다.
    const at = new Date(line.at);
    const auto = !line.byName;
    return {
      id: line.id,
      day: kstDateKey(at),
      time: clockOf(at),
      auto,
      title: auto ? `자동 · ${text.auto ?? [text.title, text.sub].filter(Boolean).join(" · ")}` : text.title,
      byName: line.byName,
      sub: auto ? "" : text.sub,
      canUndo: line.canUndo,
    };
  });
}

export function headText(entries: LogEntry[] | null): string {
  if (!entries) return "이 건의 기록";
  const count = `이 건의 기록 ${entries.length}건`;
  if (entries.length === 0) return count;
  const [{ day, byName }] = entries;
  return `${count} · 마지막 ${shortDay(day)}${byName && ` ${byName}`}`;
}

/** 처음 보이는 줄. 같은 날의 자동 기록은 한 묶음이라 가르지 않는다. */
export function logPage(entries: LogEntry[], today: string, { peopleOnly, all }: { peopleOnly: boolean; all: boolean }): { days: LogDay[]; rest: number } {
  const list = peopleOnly ? entries.filter((entry) => !entry.auto) : entries;
  const autoDays = new Set(list.slice(0, FIRST).flatMap((entry) => (entry.auto ? entry.day : [])));
  const shown = all ? list : list.filter((entry, at) => at < FIRST || (entry.auto && autoDays.has(entry.day)));
  const days: LogDay[] = [];
  for (const entry of shown) {
    let day = days[days.length - 1];
    if (day?.key !== entry.day) {
      const ago = daysBetween(entry.day, today);
      day = { key: entry.day, name: ago === 0 ? "오늘" : ago === 1 ? "어제" : shortDay(entry.day), people: [], autos: [] };
      days.push(day);
    }
    (entry.auto ? day.autos : day.people).push(entry);
  }
  return { days, rest: list.length - shown.length };
}

export function aheadRows(ahead: AheadLine[], today: string) {
  return ahead.map((line) => ({
    key: line.id,
    title: line.kind === "follow" ? "다시 연락할 날" : line.what,
    due: dueText(line.on, today),
    small:
      line.kind === "follow"
        ? line.byName
        : [`${shortDay(line.madeOn)} ${line.sourceKind === "linktalk" ? "카카오톡" : contactTitle(line.sourceKind)}`, line.byName].filter(Boolean).join(" · "),
  }));
}

export function suggestedRows(suggested: JourneyHistory["suggested"]) {
  return suggested.map(({ sourceKind, sourceId, at, quote = "", seconds }) => {
    const title = contactTitle(sourceKind, seconds);
    return {
      key: `${sourceKind}:${sourceId}`,
      sourceKind: sourceKind as ReadingKind,
      sourceId,
      title,
      at: momentText(at),
      reason: quote,
      done: `${title}${particle(title)} 이 건의 기록에 붙였습니다.`,
    };
  });
}

export function unsortedRows(unsorted: UnsortedLine[]) {
  return unsorted.map((line) => ({
    key: line.id,
    title: line.kind === "contact" ? line.text : line.kind === "promise" ? `${line.what}(약속)` : contactTitle(line.sourceKind, line.seconds),
    at: momentText(line.at),
  }));
}
