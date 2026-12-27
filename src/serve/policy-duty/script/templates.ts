// AI 글이 없을 때 쓰는 문장 틀을 고른다. 글 자료는 `templates.data.ts`.
import { SCRIPT_TEMPLATES } from "./templates.data";
import { PLACEHOLDER, type ScriptBody, type ScriptKey } from "./types";

// 글 자료가 비거나 바뀌어도 늘 내놓을 수 있는 마지막 글.
const LAST: ScriptBody = {
  call: [
    "안녕하세요, {{상호}} 대표님 맞으실까요? {{담당자}}입니다.",
    "확인드릴 것이 있어 연락드렸습니다.",
    "지금 잠시 통화가 괜찮으실까요?",
    "감사합니다.",
  ],
  asks: [
    { q: "무슨 일로 전화하셨어요?", a: "진행 상황을 확인하려고 연락드렸습니다." },
    { q: "지금은 통화가 어려워요.", a: "편하신 때에 다시 연락드리겠습니다." },
    { q: "글로 받을 수 있나요?", a: "네, 글로 보내 드리겠습니다." },
  ],
  sms: "{{상호}} 대표님, {{담당자}}입니다. 확인드릴 것이 있어 글을 남깁니다.",
  missed: "{{담당자}}입니다. 전화를 드렸는데 연결되지 않아 글을 남깁니다.",
};

const ASKS = 3;

/** 틀의 되묻는 말은 후보다. 값이 있는 앞의 셋을 쓴다. 셋이 안 되거나 본문에 쓸 값이 없으면 null. */
function fitting(body: ScriptBody, have: ReadonlySet<string>): ScriptBody | null {
  const ready = (...texts: string[]): boolean =>
    texts.every((text) => [...text.matchAll(PLACEHOLDER)].every((found) => have.has(found[1]!)));
  const asks = body.asks.filter(({ q, a }) => ready(q, a)).slice(0, ASKS);
  return asks.length === ASKS && ready(...body.call, body.sms, body.missed) ? { ...body, asks } : null;
}

export function templateOf({ kind, reason, slots, again }: ScriptKey): ScriptBody {
  const have = new Set(slots.split(","));
  const names = [...(again ? [`${kind}.${reason}.again`, `${kind}.again`] : []), `${kind}.${reason}`, kind, "바탕"];
  for (const body of names.flatMap((name) => (Object.hasOwn(SCRIPT_TEMPLATES, name) ? SCRIPT_TEMPLATES[name]! : []))) {
    const found = fitting(body, have);
    if (found) return found;
  }
  return LAST;
}
