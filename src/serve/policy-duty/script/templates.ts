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

function slotsUsed({ call, asks, sms, missed }: ScriptBody): string[] {
  const text = [...call, ...asks.flatMap(({ q, a }) => [q, a]), sms, missed].join("\n");
  return [...text.matchAll(PLACEHOLDER)].map((found) => found[1]!);
}

export function templateOf({ kind, reason, slots, again }: ScriptKey): ScriptBody {
  const have = new Set(slots.split(","));
  const names = [...(again ? [`${kind}.${reason}.again`, `${kind}.again`] : []), `${kind}.${reason}`, kind, "바탕"];
  const bodies = names.flatMap((name) => SCRIPT_TEMPLATES[name] ?? []);
  return bodies.find((body) => slotsUsed(body).every((slot) => have.has(slot))) ?? LAST;
}
