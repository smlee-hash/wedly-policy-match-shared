// 한 건 화면이 보이는 줄 글(방금 저장한 것 · 지난 단계에 한 일)과 적던 글의 이름.
import type { WorkStage } from "../../../serve/policy-work/stage";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { WorkView } from "../screen-types";
import { type BitTone, RESULT_TEXT, RETRY_TAG, retryText, stageLabel } from "../work-format";
import { todayGroups } from "../work-rows";
import { answerName } from "./StageForm";

export type SavedKind = "guide" | "go" | "hold" | "exclude" | "missed" | "delay" | "stuck" | "ask" | "rewind" | "slot";

/** 방금 저장한 것. 「되돌리기」는 가장 최근 하나에만 있다. */
export interface Saved {
  id: string;
  /** 저장할 때의 판 번호 — 같으면 아직 다시 읽기 전이다. */
  version: number;
  kind: SavedKind;
  stage: WorkStage;
  day?: string;
  undo?: () => void;
}

/** 다시 볼 날을 잡아 그 건을 뒤로 보낸 저장. */
export const POSTPONED: ReadonlySet<SavedKind> = new Set(["hold", "missed", "delay", "stuck", "ask"]);
export const PAUSED: ReadonlySet<SavedKind> = new Set(["delay", "stuck", "ask"]);

export interface Line {
  tag: string;
  tone: BitTone;
  text: string;
  day?: string;
}

const NO_RECORD: Line = { tag: "기록 없음", tone: "gray", text: "이 단계는 적지 않고 다음 단계로 넘어갔습니다." };
const GUIDED: Line = { tag: "안내함", tone: "green", text: "통화에서 이 정책을 안내했습니다." };
const DECIDED_GO: Line = { tag: "신청하기로 함", tone: "green", text: "고객이 신청하기로 했습니다." };
const DECLINED: Line = { tag: "신청 안 함", tone: "yellow", text: "고객이 신청하지 않기로 했습니다." };

export function savedLine({ kind, stage }: Saved, item: WorkCase, here: WorkStage): Line | null {
  const kept = `「${stageLabel(stage)}」 단계는 그대로입니다.`;
  switch (kind) {
    case "guide":
      return GUIDED;
    case "go":
      return DECIDED_GO;
    case "exclude":
      return DECLINED;
    case "hold":
      return { tag: answerName("hold"), tone: "yellow", text: `다시 연락할 날입니다. ${kept}` };
    case "missed":
      return { tag: answerName("missed"), tone: "yellow", text: `다시 걸 날입니다. ${kept}` };
    case "delay":
      return { tag: "미룸", tone: "gray", text: `다시 볼 날입니다. ${kept}` };
    case "stuck":
      return { tag: "막힘", tone: "yellow", text: `다시 볼 날입니다. ${kept}` };
    case "ask":
      return { tag: "강사에게 물어봄", tone: "yellow", text: `다시 볼 날입니다. ${kept}` };
    case "rewind":
      return { tag: "되돌린 단계", tone: "yellow", text: `「${stageLabel(stage)}」부터 다시 적습니다. 앞서 적은 기록은 그대로 있습니다.` };
    case "slot":
      // 「돌아보기」에서 저장한 뒤 단계가 뒤로 갔으면 다시 연 것이다.
      if (stage !== 6) return null;
      if (here === 4) return { tag: `${item.attempt}번째 도전`, tone: "blue", text: "「신청」 단계부터 다시 합니다." };
      return here === 3 ? { tag: "다시 열었음", tone: "blue", text: "고객 답을 다시 적습니다." } : null;
  }
}

function pastFact(item: WorkCase, stage: WorkStage): Line | null {
  const declined = item.place === "declined";
  if (declined && stage === 3 && item.stoppedAt === 3) return DECLINED;
  if (declined && stage === 4) return { tag: "신청 안 함", tone: "yellow", text: "이 건은 신청하지 않고 끝났습니다." };
  if (declined && stage === 5) return { tag: "해당 없음", tone: "gray", text: "신청하지 않아 결과 단계가 없습니다." };
  if (item.blanks.includes(stage)) return NO_RECORD;
  if (stage === 2) return GUIDED;
  if (stage === 3) return item.retry ? { tag: RETRY_TAG, tone: "green", text: retryText(item.retry) } : DECIDED_GO;
  if (stage === 4) return { tag: "신청함", tone: "green", text: "신청을 마친 건입니다." };
  if (stage === 5 && item.result) return { tag: RESULT_TEXT[item.result].text, tone: RESULT_TEXT[item.result].tone, text: "결과를 남겼습니다." };
  return null;
}

/** 지난 단계의 한 일. 날짜는 아는 것만 붙인다. */
export function pastLine(item: WorkCase, stage: WorkStage): Line | null {
  const line = pastFact(item, stage);
  if (!line || line === NO_RECORD || !item.since) return line;
  // `since` 는 지금 단계가 시작된 날, 곧 바로 앞 단계의 일을 한 날이다. 거절한 건은 고객 답 줄만 안다.
  const known = item.place === "declined" ? stage === 3 && item.stoppedAt === 3 : stage === item.stage - 1;
  return known ? { ...line, day: item.since } : line;
}

export function lockText(item: WorkCase): string {
  const only = "끝난 건이라 여기서는 고치지 않습니다.";
  if (item.result === "approved" || item.place === "unknown") return only;
  return `${only} 다시 하려면 「돌아보기」 단계에서 ${item.place === "declined" ? "「다시 열기」를" : "「다시 도전」을"} 누릅니다.`;
}

/** 이 저장이 비우는 적던 글의 이름. 단계 조각의 글은 조각이 비운다. */
export function draftName(kind: SavedKind, id: string): string | null {
  if (kind === "delay") return `delay:${id}`;
  if (kind === "stuck" || kind === "ask") return `stuck:${id}`;
  return kind === "guide" || kind === "rewind" || kind === "slot" ? null : `case:${id}`;
}

/** 「오늘 할 일」에 남은 건이 모두 오늘 한 번 저장한 건인가. */
export function allSavedToday(view: WorkView, currentLine: string | null): boolean {
  const groups = todayGroups(view.index, view.state, view.today);
  if (!groups) return false;
  const rest = [...groups.late, ...groups.today.flatMap((group) => group.lines)].filter((line) => line.id !== currentLine);
  const saved = new Set(view.index.data.duties!.doneToday.map((done) => `${done.customerKey}|${done.bucketKey}`));
  return rest.length > 0 && rest.every((line) => saved.has(`${line.customerKey}|${line.bucketKey}`));
}
