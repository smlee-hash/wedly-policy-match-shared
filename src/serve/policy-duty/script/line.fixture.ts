// 전화 할 말·보낼 글 시험 자료 — 할 일 한 줄과 맞는 글 한 벌.
import type { DutyAsk } from "../types";
import type { ScriptLine, SlotName, SlotValues } from "./slots";
import type { ScriptBody, ScriptKey } from "./types";

export const line = (over: Partial<ScriptLine> = {}): ScriptLine => ({
  id: "c1|docs||1",
  kind: "docs",
  reason: "materials_missing",
  customerKey: "c1",
  companyName: "가나상사",
  ownerName: "김담당",
  bucketKey: null,
  policyTitle: null,
  ref: null,
  facts: {},
  applyEnd: null,
  asks: [],
  ...over,
});

export const ask = (label: string, doc = "", got = false): DutyAsk => ({
  factKey: `k:${label}:${doc}`,
  label,
  doc,
  ask: "",
  policyCount: 1,
  got,
});

export const values = (entries: Partial<Record<SlotName, string>>): SlotValues =>
  new Map(Object.entries(entries).map(([name, value]) => [name as SlotName, { call: value, text: value }]));

export const key = (over: Partial<ScriptKey> = {}): ScriptKey => ({
  bucketKey: "b1",
  kind: "docs",
  reason: "materials_missing",
  slots: "담당자,받을 서류,상호,약속한 일,지원금 이름",
  again: false,
  ...over,
});

export const good = (): ScriptBody => ({
  call: [
    "안녕하세요, {{상호}} 대표님 맞으실까요? {{담당자}}입니다.",
    "{{지원금 이름}} 준비에 필요한 자료 때문에 연락드렸습니다.",
    "{{받을 서류}}을 보내 주실 수 있을까요?",
    "편하신 때를 여쭙고 마치겠습니다.",
  ],
  asks: [
    { q: "어디에서 떼나요?", a: "받는 곳을 글로 함께 보내 드리겠습니다." },
    { q: "사진으로 보내도 돼요?", a: "네, 글씨가 보이면 사진도 괜찮습니다." },
    { q: "왜 필요해요?", a: "신청할 수 있는지 확인하는 데 씁니다." },
  ],
  sms: "{{상호}} 대표님, {{담당자}}입니다.\n필요한 자료를 알려 드립니다.\n\n{{받을 서류}}\n\n준비되시면 보내 주시면 감사하겠습니다.",
  missed: "{{담당자}}입니다. 전화를 드렸는데 연결되지 않아 글을 남깁니다.",
});
