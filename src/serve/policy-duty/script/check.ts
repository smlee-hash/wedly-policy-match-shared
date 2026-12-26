// AI 가 쓴 글의 값 검사. 하나라도 걸리면 그 글은 버리고 문장 틀을 쓴다.
import { SCRIPT_SLOTS, type SlotName } from "./slots";
import { MUST_USE, PLACEHOLDER, type ScriptBody, type ScriptKey } from "./types";

type Field = "call" | "q" | "a" | "sms" | "missed";

const CODES = [
  "shape",
  "digit",
  "counted",
  "relative-date",
  "unknown-slot",
  "brace",
  "call-only",
  "promise",
  "ahead",
  "commit",
  "inside",
  "tone",
  "long",
  "missing",
  "contact",
] as const;
type Code = (typeof CODES)[number];

const LIMITS: Record<Field, number> = { call: 160, q: 60, a: 160, sms: 420, missed: 160 };

// 우리말로 적은 수. 「궁금한 분」처럼 낱말 가운데 글자는 수로 보지 않는다.
const NATIVE = "열(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)?|스무|서너|두세|다섯|여섯|일곱|여덟|아홉|한|두|세|네";
const SINO = "[수몇]?(?:[일이삼사오육칠팔구]?[십백천만억])+";
const UNIT = "원|만|억|퍼센트|프로|장|건|가지|개월|개|년|일|주|시간|분|배";
// 단위 뒤에 다른 낱말이 붙으면(「네 일단」) 수가 아니다.
const AFTER_UNIT =
  "을|를|은|는|이|가|의|에|도|만|씩|짜리|까지|부터|간|동안|정도|쯤|으로|로|이상|이하|안|내|뒤|후|전|마다|입니다|이에요|과|와|치|차|째|여";
const COUNTED = new RegExp(`(?<![가-힣])(?!한\\s*가지|만일)(?:${SINO}|${NATIVE})\\s*(?:${UNIT})(?=$|[^가-힣]|${AFTER_UNIT})`);

const RELATIVE =
  /(?<![가-힣])(?:내일(?!\s*(?:배움|채움))|모레|어제|그저께|주말|사흘|나흘|닷새|열흘|보름)|(?:다음|이번|지난)\s*(?:주(?![소민문식제요])|달(?!라|리))|[월화수목금토일]요일|일주일|며칠\s*(?:안|내)/;
const PROMISE = /보장|확정|무조건|반드시\s*받|틀림\s*없|백\s*퍼센트|꼭\s*받으실|받게\s*되십니다/;
const COMMIT = /환불|할인|무료|공짜|보상|책임\s*[지져]|면제|위약금|법적/;
// 회사 안에서 쓰는 말과, 실제로 가지 않는 길(글은 카카오톡으로 간다).
const INSIDE =
  /(?<![가-힣])할\s*일(?=$|[^가-힣]|이|을|은|도|만|로|에|부터|까지|목록|입니다)|판정|점수|등급|담당\s*배정|마감\s*지남|(?<![A-Za-z])AI(?![A-Za-z])|인공\s*지능|자동으로|제미나이|문자\s*(?:로|를|메시지)/i;

// 묻거나 조건을 다는 말은 앞선 단정이 아니다.
const ASKING = "는지|는가|나요|으면|다면|면|을까|을지|던지|냐|습니까|으신|을\\s*때";
const stated = (stem: string): RegExp => new RegExp(`(?:${stem})(?!${ASKING})`);
const APPLIED = /(?:신청(?:했|하셨|됐|되었|되셨)|접수(?:됐|되었|되셨))습니다/;
const SELECTED = stated("선정(?:됐|되었|되셨)");
const PAID_OUT = stated("지급(?:됐|되었|되셨)");
const DEPOSITED = stated("입금(?:됐|되었|되셨)");
const BEFORE_APPLY = [
  "first_contact",
  "basics",
  "docs",
  "first_guide",
  "guide",
  "answer",
  "apply",
  "promise",
  "set_date",
  "check_in",
  "next_chance",
];
const AHEAD: Readonly<Record<string, readonly RegExp[]>> = {
  ...Object.fromEntries(BEFORE_APPLY.map((kind) => [kind, [APPLIED, SELECTED, PAID_OUT, DEPOSITED]])),
  review: [SELECTED, PAID_OUT, DEPOSITED],
  contract: [PAID_OUT, DEPOSITED],
  received: [PAID_OUT, DEPOSITED, /들어왔(?:습니다|어요)/],
  invoice: [stated("청구서를\\s*보내\\s*드렸|청구했")],
  paid: [stated("입금(?:이)?\\s*확인(?:됐|되었)|잘\\s*받았")],
};

// 시킴말과 해요체. 「안녕하세요」와 묻는 「~까요」는 격식 있는 말에서도 쓴다.
const ORDER = /(?:보내\s*주세요|알려\s*주세요|(?<!안녕)하세요)(?=$|[^가-힣])/;
// 「필요」「주요」처럼 낱말 끝의 「요」는 말끝이 아니다.
const CASUAL = /(?<=[가-힣□])(?:(?<!안녕하세|까|필|수|개|중|주|소|강)요|죠)(?=[ \t]*(?:$|[.!?~…\n)\]」』"']))/;
const CONTACT =
  /(?<!\d)(?:0\d{1,2}[-.\s)]{0,2}\d{3,4}[-.\s]?\d{4}|1[5-9]\d{2}[-.\s]\d{4})(?!\d)|[^\s@]+@[^\s@]+\.[A-Za-z]{2,}|https?:\/\/|www\./i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isAsk = (value: unknown): value is { q: string; a: string } => isRecord(value) && isText(value.q) && isText(value.a);

export function readScriptBody(raw: unknown): ScriptBody | null {
  if (!isRecord(raw)) return null;
  const { call, asks, sms, missed } = raw;
  if (!Array.isArray(call) || !call.every(isText) || !Array.isArray(asks) || !asks.every(isAsk)) return null;
  if (!isText(sms) || !isText(missed)) return null;
  return {
    call: call.map((text) => text.trim()),
    asks: asks.map(({ q, a }) => ({ q: q.trim(), a: a.trim() })),
    sms: sms.trim(),
    missed: missed.trim(),
  };
}

const piecesOf = (body: ScriptBody): { field: Field; text: string }[] => [
  ...body.call.map((text) => ({ field: "call" as const, text })),
  ...body.asks.flatMap(({ q, a }) => [
    { field: "q" as const, text: q },
    { field: "a" as const, text: a },
  ]),
  { field: "sms", text: body.sms },
  { field: "missed", text: body.missed },
];

/** 고객이 되묻는 말은 편한 말투가 자연스러워 말투를 보지 않는다. */
function toneBroken(field: Field, outside: string, plain: string): boolean {
  if (/\p{Extended_Pictographic}/u.test(outside) || (plain.match(/!/g)?.length ?? 0) >= 2) return true;
  return field !== "q" && (ORDER.test(plain) || CASUAL.test(plain));
}

function pieceCodes(field: Field, text: string, known: ReadonlySet<string>, kind: string): Code[] {
  const outside = text.replace(PLACEHOLDER, "□");
  const plain = outside.normalize("NFKC");
  const names = [...text.matchAll(PLACEHOLDER)].map((found) => found[1]!);
  const callOnly = (name: string): boolean => Object.hasOwn(SCRIPT_SLOTS, name) && SCRIPT_SLOTS[name as SlotName].callOnly === true;
  const found: [Code, boolean][] = [
    ["digit", /\p{N}/u.test(outside)],
    ["counted", COUNTED.test(plain)],
    ["relative-date", RELATIVE.test(plain)],
    ["unknown-slot", names.some((name) => !known.has(name))],
    ["brace", /[{}[\]]/.test(plain)],
    ["call-only", field !== "call" && names.some(callOnly)],
    ["promise", PROMISE.test(plain)],
    ["ahead", (AHEAD[kind] ?? []).some((pattern) => pattern.test(plain))],
    ["commit", COMMIT.test(plain)],
    ["inside", INSIDE.test(plain)],
    ["tone", toneBroken(field, outside, plain)],
    ["long", [...text.replace(PLACEHOLDER, "$1")].length > LIMITS[field]],
    ["contact", CONTACT.test(plain)],
  ];
  return found.filter(([, broken]) => broken).map(([code]) => code);
}

function missingMust(body: ScriptBody, known: ReadonlySet<string>): boolean {
  return MUST_USE.some(({ name, where }) => {
    if (name !== "담당자" && !known.has(name)) return false;
    const inCall = body.call.some((text) => text.includes(`{{${name}}}`));
    const inSms = body.sms.includes(`{{${name}}}`);
    if (where === "both") return !(inCall && inSms);
    return where === "call" ? !inCall : !(inCall || inSms);
  });
}

export function scriptProblems(body: ScriptBody, key: ScriptKey): string[] {
  const known = new Set(key.slots.split(",").filter(Boolean));
  const pieces = piecesOf(body);
  const found = new Set<Code>(pieces.flatMap(({ field, text }) => pieceCodes(field, text, known, key.kind)));
  if (body.call.length !== 4 || body.asks.length !== 3 || pieces.some(({ text }) => !text.trim())) found.add("shape");
  if (missingMust(body, known)) found.add("missing");
  return CODES.filter((code) => found.has(code));
}
