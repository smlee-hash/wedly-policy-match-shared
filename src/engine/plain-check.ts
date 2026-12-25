/**
 * 컨설턴트가 보는 글에서 「공고·원문을 직접 읽고 확인하라」는 말을 없앤다(통합 D 7번).
 * 조건을 읽고 따지는 일은 AI 의 몫이다.
 *
 * - `asksToReadNotice`: 그런 말이 들었는지 잰다. 막는 시험(`src/plain-words.test.ts`)이 쓴다.
 * - `plainCheckText`: 저장돼 있거나 `===`·`startsWith`·`Set.has` 로 견주는 옛 글을 **화면에 보일 때만** 새 글로
 *   바꾼다. 저장 값 자체는 바꾸지 않는다. 표에 없는 글은 그대로 돌려준다.
 */
import { ATTACHMENT_TO_CHECK, PRE_STRUCTURE_TO_CHECK } from "../funding/funding-map";
import { UNREADABLE_STRUCTURE_NOTE } from "./match-engine";
import { ATTACHMENT_UNREAD_PREFIX } from "./structure-types";

/** 「네가 직접 읽어 보라」로 들리는 말. 낱말 사이가 벌어져도 잡는다(원문 뒤 12자·공고 뒤 14자 안). */
const ASKS_TO_READ: readonly RegExp[] = [
  /원문.{0,12}?(?:확인|대조|보세요|읽)/u,
  /공고.{0,14}?(?:확인하세요|확인해 주세요|직접 확인|읽어 보|살펴)/u,
  /공고(?:문|에서).{0,14}?확인 필요/u,
  /직접 확인/u,
  /사람이 확인/u,
];

export function asksToReadNotice(text: string): boolean {
  const flat = text.replace(/\s+/g, " ");
  return ASKS_TO_READ.some((pattern) => pattern.test(flat));
}

const READING_CONDITIONS = "AI가 자격 조건을 다시 읽는 중";

/** 옛 저장 글 → 화면에 보일 글. 열쇠(왼쪽)는 저장 값이라 바꾸지 않는다. */
const SHOWN_AS: ReadonlyMap<string, string> = new Map([
  [PRE_STRUCTURE_TO_CHECK, READING_CONDITIONS],
  ["자격 조건 원문 확인", READING_CONDITIONS],
  [ATTACHMENT_TO_CHECK, "첨부 속 조건을 AI가 다시 읽는 중"],
  [UNREADABLE_STRUCTURE_NOTE, "정리한 내용을 읽지 못했습니다 — AI가 다시 읽는 중입니다"],
  ["첨부를 다 읽지 못함 — 조건이 빠졌을 수 있습니다", "첨부를 다 읽지 못함 — AI가 다시 읽는 중입니다"],
  // 옛 보증 상품 저장 글(지원대상을 못 읽었을 때).
  ["지원대상 원문을 읽지 못했습니다 — 기관 안내에서 직접 확인하세요", "지원대상 글을 아직 모으지 못했습니다"],
  // ERP 정리 단계가 이미 저장해 둔 옛 안내 글 — 새 글은 ERP 의 지금 상수와 글자까지 같다.
  ["자격조건을 본문에서 못 찾음 — 원문·첨부 확인", "자격조건을 본문에서 못 찾음 — AI가 다시 읽는 중"],
  ["공고가 길어 AI 가 끝까지 읽지 못했습니다 — 원문을 직접 확인하세요", "공고가 길어 AI 가 끝까지 읽지 못했습니다 — 이어서 다시 읽는 중"],
  ["원문 없는 조건이 있음 — 공고문에서 자격 확인 필요", "원문 없는 조건이 있음 — AI가 다시 읽는 중"],
  // 저장된 진행 단계 이름·서류 이름.
  ["공고 원문에서 자격 조건 확인", READING_CONDITIONS],
  ["공고 원문에서 제출 서류 확인", "기본 서류 준비"],
  ["공고 원문에서 필요한 서류 확인", "공고에 서류 목록이 없음 — 기본 서류부터 준비"],
]);

/** ERP 정리 단계가 못 읽은 첨부마다 남기는 줄(「첨부 원문 확인 필요: 공고문.hwp」). */
const UNREAD_ATTACHMENT_LINE = new RegExp(`^${ATTACHMENT_UNREAD_PREFIX}\\s*:\\s*`, "u");

export function plainCheckText(label: string): string {
  if (UNREAD_ATTACHMENT_LINE.test(label)) return label.replace(UNREAD_ATTACHMENT_LINE, "아직 못 읽은 첨부: ");
  return SHOWN_AS.get(label) ?? label;
}
