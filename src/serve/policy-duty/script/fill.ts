// 자리표시를 값으로 바꾸고 뒤따르는 조사를 값의 끝소리에 맞춘다. 한 번만 훑어 값 안은 다시 풀지 않는다.
import type { SlotName, SlotValues } from "./slots";
import { PLACEHOLDER, type ScriptBody } from "./types";

const LIMITS = { call: 260, a: 260, sms: 900, missed: 220 } as const;

// 조사 뒤에 다른 글자가 이어지면 낱말의 첫 글자(「은행」)라 건드리지 않는다.
const JOSA = [
  "(?:으로|로)(?=$|[^가-힣]|는|도|의|서|써|부터|만|요|까지)",
  "(?:이라|라)(?=$|[^가-힣]|고|는|서|면|도|며|니까)",
  "(?:이며|며|이고|고)(?=$|[^가-힣]|요)",
  "(?:을|를|은|는|이|가)(?=$|[^가-힣]|요|도)",
  "(?:과|와)(?=$|[^가-힣]|는|도|의|만)",
].join("|");
const FILLABLE = new RegExp(`${PLACEHOLDER.source}([」』’”"']?)(${JOSA})?`, "g");

/** [받침이 있을 때, 없을 때] */
const PAIRS = [
  ["으로", "로"],
  ["이라", "라"],
  ["이며", "며"],
  ["이고", "고"],
  ["을", "를"],
  ["은", "는"],
  ["이", "가"],
  ["과", "와"],
] as const;

// 끝소리는 한글 받침 번호(0 = 없음, 8 = ㄹ)로 센다. 숫자와 영문은 읽는 소리를 따른다.
const RIEUL = 8;
/** 조사를 고를 때 끝에서 보는 글자 수. */
const LOOK_BACK = 200;
const DIGIT_SOUNDS = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];
const LETTER_SOUNDS: Record<string, number> = { L: 8, M: 16, N: 4, R: 8 };

function numberSound(digits: string): number {
  const zeros = digits.length - digits.replace(/0+$/, "").length;
  if (zeros === 0 || zeros === digits.length) return DIGIT_SOUNDS[Number(digits.at(-1))]!;
  if (zeros === 1) return 17; // 십
  if (zeros === 2) return 1; // 백
  if (zeros < 8) return 4; // 천 · 만
  return zeros < 12 ? 1 : 0; // 억 · 조
}

function lastSound(value: string): number {
  // 괄호 안의 말은 조사를 바꾸지 않는다 — 「29일(화)」 뒤에는 「일」에 맞춘 「은」이 온다.
  const tail = value.slice(-LOOK_BACK);
  const spoken = tail.replace(/(?:\s*\([^()]*\))+\s*$/u, "");
  const text = (spoken || tail).replace(/[\s.,!?~…·)\]}」』’”"']+$/u, "");
  const last = text.at(-1) ?? "";
  if (/[가-힣]/.test(last)) return (last.charCodeAt(0) - 0xac00) % 28;
  if (/\d/.test(last)) return numberSound(/\d+$/.exec(text.replace(/,/g, ""))![0]);
  return LETTER_SOUNDS[last.toUpperCase()] ?? 0;
}

function josaFor(value: string, josa: string): string {
  const [closed, open] = PAIRS.find((pair) => (pair as readonly string[]).includes(josa))!;
  const sound = lastSound(value);
  const useOpen = sound === 0 || (open === "로" && sound === RIEUL);
  return useOpen ? open : closed;
}

function fillText(template: string, values: SlotValues, as: "call" | "text", limit: number): string | null {
  if (/\{\{|\}\}/.test(template.replace(PLACEHOLDER, ""))) return null;
  let lost = false;
  const made = template.replace(FILLABLE, (_, name: string, quote: string, josa: string | undefined) => {
    const value = values.get(name as SlotName)?.[as];
    if (value === undefined) lost = true;
    return value === undefined ? "" : value + quote + (josa ? josaFor(value, josa) : "");
  });
  // 「…안정자금」에 「자금이 들어온」이 이어지면 같은 말이 겹친다.
  const said = made.replace(/자금 자금(?=[이을은의에으])/g, "자금");
  return lost || [...said].length > limit ? null : said;
}

export function fillScript(body: ScriptBody, values: SlotValues): ScriptBody | null {
  let broken = false;
  const fill = (template: string, as: "call" | "text", limit = Number.POSITIVE_INFINITY): string => {
    const made = fillText(template, values, as, limit);
    if (made === null) broken = true;
    return made ?? "";
  };
  const filled: ScriptBody = {
    call: body.call.map((text) => fill(text, "call", LIMITS.call)),
    asks: body.asks.map(({ q, a }) => ({ q: fill(q, "call"), a: fill(a, "call", LIMITS.a) })),
    sms: fill(body.sms, "text", LIMITS.sms),
    missed: fill(body.missed, "text", LIMITS.missed),
  };
  return broken ? null : filled;
}
