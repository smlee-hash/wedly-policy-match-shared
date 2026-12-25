/**
 * 컨설턴트가 보는 글에서 「공고·원문을 직접 읽고 확인하라」는 말을 없앤다(통합 D 7번).
 * 조건을 읽고 따지는 일은 AI 의 몫이다.
 *
 * - `asksToReadNotice`: 그런 말이 들었는지 잰다. 막는 시험(`src/plain-words.test.ts`)이 쓴다.
 * - `plainCheckText`: 저장돼 있거나 `===`·`startsWith`·`Set.has` 로 견주는 옛 글을 **화면에 보일 때만** 새 글로
 *   바꾼다. 저장 값 자체는 바꾸지 않는다. 표에 없는 글은 그대로 돌려준다.
 * - `tellsReadState`: 고객에게 물을 조건이 아니라 「AI 가 어디까지 읽었나」를 적은 줄인지 가린다.
 *
 * 「AI가 다시 읽는 중」은 공고를 아직 못 읽었을 때만 쓴다. 다 읽은 공고에 남은 조건은 「아직 정해지지 않은」이다.
 */
import { ATTACHMENT_TO_CHECK, PRE_STRUCTURE_TO_CHECK, RAW_TO_CHECK } from "../funding/funding-map";
import { MACHINE_OFF_NOTE, UNREADABLE_STRUCTURE_NOTE } from "./match-engine";
import { AI_READ_STATE_NOTE_PREFIXES, ATTACHMENT_UNREAD_PREFIX } from "./structure-types";

/** 「네가 직접 읽어 보라」로 들리는 말. 낱말 사이가 벌어져도 잡는다(원문 뒤 12자·공고 뒤 14자 안). */
const ASKS_TO_READ: readonly RegExp[] = [
  /원문.{0,12}?(?:확인|대조|보세요|읽)/u,
  /공고.{0,14}?(?:확인하세요|확인해 주세요|직접 확인|읽어 보|살펴)/u,
  /공고(?:문|에서).{0,14}?확인 필요/u,
  /공고(?:문|에서|문에서)? 확인/u,
  /(?:원문|공고문?)(?:을|를|만)? ?(?:참조|참고)/u,
  /직접 확인/u,
  /사람이 확인/u,
];

export function asksToReadNotice(text: string): boolean {
  const flat = text.replace(/\s+/g, " ");
  return ASKS_TO_READ.some((pattern) => pattern.test(flat));
}

const READING_CONDITIONS = "AI가 자격 조건을 다시 읽는 중";

/** 못 읽은 첨부가 있다는 표시(`ATTACHMENT_TO_CHECK`)의 화면 말 — 단계 글(serve/policy-deadline/tier)도 이 말을 쓴다. */
export const UNREAD_ATTACHMENT_WHAT = "아직 못 읽은 첨부 조건";

const QUOTELESS_HEAD = "원문 없는 조건이 있음";
const UNREADABLE_HEAD = UNREADABLE_STRUCTURE_NOTE.split(" — ")[0];

/** 옛 저장 글 → 화면에 보일 글. 열쇠(왼쪽)는 저장 값이라 바꾸지 않는다. */
const SHOWN_AS: ReadonlyMap<string, string> = new Map([
  [PRE_STRUCTURE_TO_CHECK, READING_CONDITIONS],
  // 다 읽었는데 통과로 셀 조건이 없는 공고·상시 상품에도 붙는 표시라 「다시 읽는 중」이라고 하지 않는다.
  ["자격 조건 원문 확인", "자격 조건이 아직 정해지지 않음"],
  [ATTACHMENT_TO_CHECK, UNREAD_ATTACHMENT_WHAT],
  ["첨부를 다 읽지 못함 — 조건이 빠졌을 수 있습니다", "첨부를 다 읽지 못함 — AI가 다시 읽는 중입니다"],
  // ERP 정리 단계가 이미 저장해 둔 옛 안내 글 — 새 글은 ERP 의 지금 상수와 글자까지 같다.
  ["자격조건을 본문에서 못 찾음 — 원문·첨부 확인", "자격조건을 본문에서 못 찾음 — AI가 다시 읽는 중"],
  ["공고가 길어 AI 가 끝까지 읽지 못했습니다 — 원문을 직접 확인하세요", "공고가 길어 AI 가 끝까지 읽지 못했습니다 — 이어서 다시 읽는 중"],
  // 저장된 진행 단계 이름·서류 이름.
  ["공고 원문에서 자격 조건 확인", READING_CONDITIONS],
  ["공고 원문에서 제출 서류 확인", "기본 서류 준비"],
  ["공고 원문에서 필요한 서류 확인", "공고에 서류 목록이 없음 — 기본 서류부터 준비"],
]);

/** ERP 정리 단계가 못 읽은 첨부마다 남기는 줄(「첨부 원문 확인 필요: 공고문.hwp」). */
const UNREAD_ATTACHMENT_LINE = new RegExp(`^${ATTACHMENT_UNREAD_PREFIX}\\s*:\\s*`, "u");

/** 머리로 알아보는 옛 저장 글 — 확인할 것 이름표는 22자에서 잘려 저장돼 뒤가 다를 수 있다. */
const SHOWN_BY_HEAD: readonly (readonly [string, string])[] = [
  [UNREADABLE_HEAD, "정리한 내용을 아직 읽지 못했습니다"],
  [`${QUOTELESS_HEAD} — 공고문`, `${QUOTELESS_HEAD} — AI가 다시 읽는 중`],
  // 옛 보증 상품 저장 글(지원대상을 못 읽었을 때).
  ["지원대상 원문을 읽지 못했습니다", "지원대상 글을 아직 모으지 못했습니다"],
];

const NEED_ADDRESS = "사업장 주소를 받으면 정해짐";
const NEED_INDUSTRY = "업종 번호를 받으면 정해짐";

/** 옛 대조 메모 → 지금 메모. 「지역: 같은 시도 — …」처럼 앞에 조건 이름이 붙어 저장되므로 글 속에서 찾는다. */
const OLD_NOTES: readonly (readonly [string, string])[] = [
  ["기계로 판정할 수 없는 조건 — 원문 확인", MACHINE_OFF_NOTE],
  ["비교 방식이 조건과 맞지 않음 — 원문 확인", MACHINE_OFF_NOTE],
  ["소재지가 「전국」 — 지역 조건은 원문 확인", `소재지가 「전국」으로 적혀 있음 — ${NEED_ADDRESS}`],
  ["같은 시도 — 시군구는 원문 확인", "같은 시도 — 사업장 시군구를 받으면 정해짐"],
  ["소재지의 시도를 못 읽음 — 시군구는 원문 확인", `소재지의 시도를 못 읽음 — ${NEED_ADDRESS}`],
  ["지역 표기를 확정하지 못해 원문 확인 필요", NEED_ADDRESS],
  ["업종 표기가 달라 확인 필요", NEED_INDUSTRY],
  ["분야 이름을 사전에서 못 찾음 — 원문 확인", "대상 분야가 아직 정해지지 않음"],
  ["업종을 분야로 못 읽음 — 원문 확인", NEED_INDUSTRY],
  ["이웃 분야라 원문 확인 — 대상 분야", `가까운 분야 — ${NEED_INDUSTRY} · 대상 분야`],
  ["대상 유형을 사전에서 못 찾음 — 원문 확인", "대상 유형이 아직 정해지지 않음"],
  ["기업 형태를 유형으로 못 읽음 — 원문 확인", "기업 형태를 받으면 정해짐"],
  ["공고가 요구하는 종류와 맞는지 확인", "가진 인증·특허의 종류를 받으면 정해짐"],
];

/** 규칙 추출이 조건 글 끝에 붙이던 꼬리(「[자동 인식] 성남시 대상으로 보임 — 원문 확인」). */
const OLD_TAIL = / — 원문 확인$/u;

export function plainCheckText(label: string): string {
  const head = RAW_TO_CHECK.exec(label)?.[0] ?? "";
  const text = label.slice(head.length);
  if (UNREAD_ATTACHMENT_LINE.test(text)) return head + text.replace(UNREAD_ATTACHMENT_LINE, "아직 못 읽은 첨부: ");
  const whole = SHOWN_AS.get(text) ?? SHOWN_BY_HEAD.find(([start]) => text.startsWith(start))?.[1];
  if (whole !== undefined) return head + whole;
  const note = OLD_NOTES.find(([old]) => text.includes(old));
  return head + (note ? text.replace(note[0], note[1]) : text).replace(OLD_TAIL, "");
}

/**
 * 조건이 아니라 읽기 상태를 적은 줄인가 — 고객에게 물을 것·할 일에 섞이지 않게 뺀다.
 * 판정·판본 비교가 함께 쓰는 `AI_READ_STATE_NOTE_PREFIXES` 에 머리를 더하면 판정이 바뀌므로, 보이는 글에서만 더 거른다.
 */
export function tellsReadState(line: string): boolean {
  const text = line.trim().replace(RAW_TO_CHECK, "");
  return [UNREADABLE_HEAD, QUOTELESS_HEAD, ...AI_READ_STATE_NOTE_PREFIXES].some((head) => text.startsWith(head));
}
