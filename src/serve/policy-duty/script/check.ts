// AI 가 쓴 글의 값 검사. 하나라도 걸리면 그 글은 버리고 문장 틀을 쓴다.
import { SCRIPT_SLOTS, type SlotName } from "./slots";
import { MUST_USE, mustUse, PLACEHOLDER, type ScriptBody, type ScriptKey } from "./types";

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
  "defer",
  "no-docs",
  "no-rush",
  "guarantee",
] as const;
type Code = (typeof CODES)[number];

const LIMITS: Record<Field, number> = { call: 160, q: 60, a: 160, sms: 420, missed: 160 };
/** 이보다 길면 길다는 것만 적고 다른 검사를 하지 않는다. 아주 긴 글이 검사를 붙잡지 못하게 한다. */
const TOO_LONG = 4;

// 우리말로 적은 수. 「궁금한 분」처럼 낱말 가운데 글자는 수로 보지 않는다.
const NATIVE = "열(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)?|스무|서너|두세|다섯|여섯|일곱|여덟|아홉|한|두|세|네|석|넉";
const DIGIT = "[일이삼사오육칠팔구]";
const SINO = `[수몇]?(?:${DIGIT}?[십백천만억])+${DIGIT}?`;
const UNIT = "원|만|억|퍼센트|프로|장|건|가지|개월|개|년|일|주|시간|분|배|달";
// 단위 뒤에 다른 낱말이 붙으면(「네 일단」) 수가 아니다.
const AFTER_UNIT =
  "을|를|은|는|이|가|의|에|도|만|씩|짜리|까지|부터|간|동안|정도|쯤|으로|로|이상|이하|안|내|뒤|후|전|마다|입니다|이에요|과|와|치|차|째|여";
const COUNTED = new RegExp(`(?<![가-힣])(?!한\\s*가지|만일)(?:${SINO}|${NATIVE})\\s*(?:${UNIT})(?=$|[^가-힣]|${AFTER_UNIT})`);
// 한 글자 수는 「사장」「구분」「이 일」과 헷갈려, 수로만 읽히는 자리에서만 본다.
const SPAN = "\\s*(?:정도|뒤|안(?!내)|이내|내(?!용|일)|후|동안|간)";
const COUNTED_SHORT = new RegExp(
  `(?<![가-힣])(?:${[
    `${DIGIT}\\s*(?:개월|퍼센트|프로|년)(?=$|[^가-힣]|${AFTER_UNIT})`,
    `${DIGIT}\\s*주(?:일|${SPAN})`,
    `[삼사오육칠팔구]\\s*일${SPAN}`,
    "[일이삼사오육칠팔구십백천수몇]+\\s*[억만]\\s*(?:까지|한도|이상|이하|정도|규모|안팎)",
    "[일이삼사오육칠팔구십백천수몇]+\\s*억(?=$|[^가-힣]|[을이은의])",
    "(?:일|삼|사|오|유|육|칠|팔|구|시|십일|십이)월(?=$|[^가-힣]|에|말|까지|초|중|부터)",
  ].join("|")})`,
);

const RELATIVE =
  /(?<![가-힣])(?:내일(?!\s*(?:배움|채움))|모레|어제|그저께|주말|이틀|사흘|나흘|닷새|열흘|보름|하루\s*만에|차주(?=에|까지|중)|월[말초]|연말(?!\s*정산)|연초)|(?:다음|이번|지난)\s*(?:주(?![소민문식제요])|달(?!라|리))|[월화수목금토일]요일|일주일|며칠\s*(?:안(?!내)|내|뒤|후)/;
const PROMISE =
  /보장|확정|무조건|반드시\s*(?:받|선정)|틀림\s*없|백\s*퍼센트|꼭\s*(?:받으실|선정)|받게\s*되십니다|선정(?:되실|될)\s*것(?:입니다|이에요|으로)/;
const COMMIT = /환불|할인|무료|공짜|보상|책임\s*[지져]|면제|위약금|법적|(?:비용|수수료|금액|돈)[을은도]?\s*(?:돌려|안\s*받)/;
// 회사 안에서 쓰는 말과, 실제로 가지 않는 길(글은 카카오톡으로 간다).
const INSIDE =
  /(?<![가-힣])할\s*일(?=$|[^가-힣]|이|을|은|도|만|로|에|부터|까지|목록|입니다)|판정|점수|등급|담당\s*배정|마감\s*지남|(?<![A-Za-z])AI(?![A-Za-z])|인공\s*지능|자동으로|제미나이|문자\s*(?:로|를|메시지|보내|남겨|드리)|(?<![A-Za-z])SMS(?![A-Za-z])/i;

// 묻거나 조건을 다는 말은 앞선 단정이 아니다.
const ASKING = "는지|는가|나요|으면|다면|면|을까|을지|던지|냐|습니까|으신|을\\s*때|더라도|어도";
const stated = (stem: string): RegExp => new RegExp(`(?:${stem})(?!${ASKING})`);
// 「완료되어야」는 아직 아니라는 말이다.
const FINISHED = "완료\\s*(?:되어|돼)(?!야)";
const APPLIED = stated(
  `(?:신청|접수)(?:[이을]|가|를)?\\s*(?:(?:완료\\s*)?(?:했|하였|하셨|됐|되었|되셨)|해\\s*(?:드렸|주셨)|${FINISHED}|마쳤|마치셨|끝났|끝냈)`,
);
const SELECTED = stated("선정(?:됐|되었|되셨)|합격(?:했|하셨|됐|되었|되셨)|(?:선정|합격)(?:을|되신\\s*것을)?\\s*축하");
const PAID_OUT = stated("지급(?:됐|되었|되셨)");
const DEPOSITED = stated(
  `입금(?:[이을])?\\s*(?:(?:확인|완료)?\\s*(?:됐|되었|되셨)|${FINISHED})|들어왔|(?:입금된|들어온|들어오신)\\s*것을\\s*(?:진심으로\\s*)?축하|입금을?\\s*축하`,
);
const BEFORE_APPLY = [
  "first_contact",
  "interview",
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
  link: [APPLIED, SELECTED, PAID_OUT, DEPOSITED],
  contract: [PAID_OUT, DEPOSITED],
  received: [PAID_OUT, DEPOSITED],
  invoice: [
    stated("청구서(?:를)?\\s*(?:보냈|(?:보내|발송해|전달해)\\s*드렸|발송(?:했|하였|됐|되었))|청구했"),
    stated("성공보수[^.!?\\n]*입금(?:[이을])?\\s*(?:확인|완료)?\\s*(?:됐|되었|되셨|했|하셨)"),
  ],
  paid: [stated("입금(?:[이을])?\\s*(?:확인|완료)\\s*(?:됐|되었|되셨|했|하였|하셨)|잘\\s*받았")],
};

// 시킴말과 해요체. 「안녕하세요」와 묻는 「~까요」는 격식 있는 말에서도 쓴다.
const ORDER = /(?:보내\s*주세요|알려\s*주세요|(?<!안녕)하세요)(?=$|[^가-힣])/;
// 「필요」「주요」처럼 낱말 끝의 「요」는 말끝이 아니다.
const CASUAL = /(?<=[가-힣□])(?:(?<!안녕하세|아니|까|필|수|개|중|주|소|강)요|죠)(?=[ \t]*(?:$|[.,!?~…\n)\]」』"']))/;
// 나중에 답하겠다는 말. 고객이 보내 준 서류를 살피고 연락하는 것은 다음 순서이지 미루는 답이 아니다.
const LATER =
  /(?:확인(?:한\s*(?:뒤|후|다음)|하고|하여|해서|해(?=\s*드리겠)|해\s*보고|해\s*본\s*(?:뒤|후)|\s*(?:후|뒤)|(?:이)?\s*되는\s*대로)|검토(?:한\s*(?:뒤|후|다음)|하고|하여|해서|해(?=\s*드리겠)|해\s*보고|\s*(?:후|뒤))|살펴(?:보고|본\s*(?:뒤|후|다음))|알아(?:보고|봐서|본\s*(?:뒤|후|다음)))[^.!?\n]*(?:드리겠|드릴게|드립니다|(?:연락|안내|답변|회신|말)하겠)/;
const AFTER_SENT = /보내\s*주(?:시면|신)|받(?:으면|은\s*(?:뒤|후)|는\s*대로)/;
// 「확인」 앞에 무엇을 확인하는지가 없거나 「그 부분」처럼 막연한 말뿐이다.
const EMPTY_WORD =
  /^(?:네|예|아니요|알겠습니다|대표님|잠시|내부|내부에서|내부적으로|제가|저희가|담당자가|정확히|정확하게|자세히|꼼꼼히|바로|다시|먼저|우선|한번|한|번|더|그|이|해당|관련|말씀하신|문의하신|여쭤보신|자세한|구체적인|부분|내용|내역|사항|점|것)?(?:을|를|은|는|이|도)?$/;
const DEFER_LIMIT = 1;
const CONTACT =
  /(?<!\d)(?:0\d{1,2}[-.\s)]{0,2}\d{3,4}[-.\s]?\d{4}|1[5-9]\d{2}[-.\s]\d{4})(?!\d)|[^\s@]+@[^\s@]+\.[A-Za-z]{2,}|https?:\/\/|www\.|(?<![\w@.-])(?:[a-z0-9-]{1,63}\.){1,5}(?:com|net|org|kr|io|me|ai|app|shop|biz|info)(?![a-z])/i;

// 같은 고객에게 서류를 부탁하는 일이 함께 열려 있을 수 있어, 없다거나 다 받았다고 단정하지 않는다.
const NO_DOCS =
  /(?:서류|자료|문서|(?:준비하실|준비할|챙기실|챙길|보내실|보낼|보내\s*주실)\s*것)[^.!?\n]*(?:없(?:습니다|으십니다|다(?![면고])|어요|고|으니)|필요\s*(?:없|하지\s*않))|(?:서류|자료)[^.!?\n]*(?:모두|다|전부)\s*(?:잘\s*)?받았/;
// 마감일이 없는 정책도 예산이 다 쓰이면 끝난다. 미뤄도 된다는 말 때문에 신청을 놓친다.
const NO_RUSH =
  /(?:바로|지금|당장)[^.!?\n]*않으셔도|서두르지\s*않으셔도|천천히\s*(?:정|생각|살펴|결정|답|준비|챙기)|회사\s*일정에\s*맞춰\s*정|언제든(?:지)?\s*(?:답|말씀|연락)|편하실\s*때\s*(?:답|말씀|살펴)/;
const NO_CLOSE = /마감(?:일|\s*(?:기한|날짜))?[이은도가는]?\s*(?:따로\s*)?(?:없|정해져\s*있지\s*않|정해지지\s*않)|상시(?:로)?\s*(?:접수|모집|신청)/;
const ENDS_EARLY = /일찍\s*(?:끝|마감)/;
const rushless = (text: string): boolean => NO_RUSH.test(text) || (NO_CLOSE.test(text) && !ENDS_EARLY.test(text));
// 약정과 보증서는 융자·보증에만 있는 순서다.
const GUARANTEE = /약정|보증서/;
const hasGuarantee = ({ kind, reason }: ScriptKey): boolean =>
  kind === "contract" || (kind === "received" && reason === "guaranteed_waiting");
/** 아직 신청하지 않아 접수가 먼저 끝날 수 있는 일. */
const mayClose = (known: ReadonlySet<string>, kind: string): boolean =>
  known.has("신청 마감일") || BEFORE_APPLY.includes(kind);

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

const written = (text: string): number => [...text.replace(PLACEHOLDER, "$1")].length;

function pieceCodes(field: Field, text: string, known: ReadonlySet<string>, key: ScriptKey): Code[] {
  if (written(text) > LIMITS[field] * TOO_LONG) return ["long"];
  const { kind } = key;
  const outside = text.replace(PLACEHOLDER, "□");
  const plain = outside.normalize("NFKC");
  const names = [...text.matchAll(PLACEHOLDER)].map((found) => found[1]!);
  const callOnly = (name: string): boolean => Object.hasOwn(SCRIPT_SLOTS, name) && SCRIPT_SLOTS[name as SlotName].callOnly === true;
  const found: [Code, boolean][] = [
    ["digit", /\p{N}/u.test(outside)],
    ["counted", COUNTED.test(plain) || COUNTED_SHORT.test(plain)],
    ["relative-date", RELATIVE.test(plain)],
    ["unknown-slot", names.some((name) => !known.has(name))],
    ["brace", /[{}[\]]/.test(plain)],
    ["call-only", field !== "call" && names.some(callOnly)],
    ["promise", PROMISE.test(plain)],
    ["ahead", Object.hasOwn(AHEAD, kind) && AHEAD[kind]!.some((pattern) => pattern.test(plain))],
    ["commit", COMMIT.test(plain)],
    ["inside", INSIDE.test(plain)],
    ["tone", toneBroken(field, outside, plain)],
    ["long", written(text) > LIMITS[field]],
    ["contact", CONTACT.test(plain)],
    // 고객이 되묻는 말에는 「서류가 없는데요」처럼 고객의 말이 온다.
    ["no-docs", field !== "q" && NO_DOCS.test(plain)],
    ["no-rush", field !== "q" && mayClose(known, kind) && rushless(plain)],
    ["guarantee", !hasGuarantee(key) && GUARANTEE.test(plain)],
  ];
  return found.filter(([, broken]) => broken).map(([code]) => code);
}

/** 미루는 답이 한 벌에 둘 이상이거나, 무엇을 확인하는지 말하지 않는다. */
function defers({ asks }: ScriptBody): boolean {
  const short = asks.filter(({ a }) => written(a) <= LIMITS.a * TOO_LONG);
  const waiting = short.flatMap(({ a }) => {
    const said = a.split(/[.!?\n]/).map((sentence) => ({ sentence, at: sentence.search(LATER) }));
    const before = said.filter(({ at }) => at >= 0).map(({ sentence, at }) => sentence.slice(0, at).trim());
    const left = before.filter((text) => !AFTER_SENT.test(text));
    return left.length > 0 ? [left] : [];
  });
  return waiting.length > DEFER_LIMIT || waiting.flat().some((text) => text.split(/[\s,]+/).every((word) => EMPTY_WORD.test(word)));
}

function missingMust(body: ScriptBody, kind: string, known: ReadonlySet<string>): boolean {
  return MUST_USE.some((must) => {
    if (!mustUse(must, kind, [...known])) return false;
    const { name, where } = must;
    const inCall = body.call.some((text) => text.includes(`{{${name}}}`));
    const inSms = body.sms.includes(`{{${name}}}`);
    if (where === "both") return !(inCall && inSms);
    if (where === "sms") return !inSms;
    return where === "call" ? !inCall : !(inCall || inSms);
  });
}

export function scriptProblems(body: ScriptBody, key: ScriptKey): string[] {
  const known = new Set(key.slots.split(",").filter(Boolean));
  const pieces = piecesOf(body);
  const found = new Set<Code>(pieces.flatMap(({ field, text }) => pieceCodes(field, text, known, key)));
  if (body.call.length !== 4 || body.asks.length !== 3 || pieces.some(({ text }) => !text.trim())) found.add("shape");
  if (missingMust(body, key.kind, known)) found.add("missing");
  if (defers(body)) found.add("defer");
  return CODES.filter((code) => found.has(code));
}
