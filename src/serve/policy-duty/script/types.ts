// 전화 할 말·보낼 글의 모양. 채우기 전 글에는 고객 값이 없고 자리표시만 있다.
export const SCRIPT_CALL_LABELS = ["첫인사", "용건", "부탁", "마무리"] as const;

/** 채우기 전(자리표시 그대로)과 채운 뒤가 같은 모양이다. */
export interface ScriptBody {
  call: string[];
  asks: { q: string; a: string }[];
  sms: string;
  missed: string;
}

export interface DutyScriptView {
  call: { label: string; text: string }[];
  asks: { q: string; a: string }[];
  sms: string;
  missed: string;
  made: boolean;
}

export interface ScriptKey {
  bucketKey: string;
  kind: string;
  reason: string;
  /** 자리표시 이름을 정렬해 쉼표로 이은 글 */
  slots: string;
  /** 이미 한 번 부탁한 일 — 글이 달라진다 */
  again: boolean;
}

export interface ScriptMaterial {
  kind: string;
  reason: string;
  say: string;
  get: string;
  /** 고객이 되물을 때 그 자리에서 답할 수 있는 사실 */
  facts: readonly string[];
  /** 공개된 공고 글. 숫자는 ○ 로 가린다. */
  policy: { title: string; about: string } | null;
  slots: { name: string; mean: string; callOnly: boolean }[];
  mustUse: string[];
  again: boolean;
}

/** 답을 기다리는 종류 — 이미 부탁했으면 다시 부탁하는 글을 쓴다. */
export const AGAIN_KINDS: readonly string[] = ["basics", "docs", "proof", "contract", "review", "received", "paid"];

/** 꼭 써야 하는 자리표시와 그 자리. AI 재료와 값 검사가 같은 표를 읽는다. */
interface MustUse {
  name: string;
  where: "either" | "both" | "call" | "sms";
  /** 이 종류의 일에서만 꼭 쓴다. 없으면 값이 있을 때마다 쓴다. */
  kind?: string;
}
export const MUST_USE: readonly MustUse[] = [
  { name: "담당자", where: "either" },
  { name: "받을 서류", where: "both" },
  { name: "지원금 이름", where: "call" },
  { name: "입금된 금액", where: "sms", kind: "invoice" },
  { name: "성공보수 비율", where: "sms", kind: "invoice" },
];
export const mustUse = (must: MustUse, kind: string, slots: readonly string[]): boolean =>
  must.name === "담당자" || (slots.includes(must.name) && (must.kind === undefined || must.kind === kind));

/** `{{이름}}` 하나. */
export const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
