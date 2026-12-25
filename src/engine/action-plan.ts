/**
 * 고객사 × 정책 실행 계획 — 고객이 준비할 것과 컨설턴트가 준비할 것(NO.1061).
 * AI 가 쓴 할 일을 그대로 믿지 않는다. 근거로 댄 글이 실제 자료에 있는 할 일만 남긴다.
 * 순수 계산만 둔다(화면·서버가 함께 쓴다).
 */
export const ACTION_SIDES = ["client", "consultant"] as const;
export type ActionSide = (typeof ACTION_SIDES)[number];

/** knowhow 는 그 정책의 「확인됨」인 요령이다. 이 업체의 사실이 아니다. */
export const ACTION_SOURCES = ["interview", "coach", "company", "policy", "knowhow"] as const;
export type ActionSource = (typeof ACTION_SOURCES)[number];

export const ACTION_SOURCE_LABEL: Record<ActionSource, string> = {
  interview: "인터뷰",
  coach: "강사 피드백",
  company: "고객 자료",
  policy: "공고",
  knowhow: "정책 노하우",
};

export const ACTION_PLAN_RULES = {
  /** 한쪽에 보이는 할 일 최대 수 — 이보다 많으면 바로 움직이기 어렵다. */
  perSide: 4,
  textMax: 50,
  whyMax: 70,
  /** 이보다 짧은 근거는 우연히 맞을 수 있어 세지 않는다(띄어쓰기를 뺀 글자 수). */
  quoteMin: 8,
} as const;

export interface ActionTodo {
  id: string;
  text: string;
  why: string;
  source: ActionSource;
  /** 자료에서 그대로 옮긴 근거. 저장만 하고 화면에는 내보내지 않는다. */
  quote: string;
}

export type ActionPlan = Record<ActionSide, ActionTodo[]>;

/** wanted 요청됨 · queued 쓰는 중 · ready 다 씀 · failed 못 씀. 다시 쓰는 동안에도 앞서 쓴 plan 은 남는다. */
export const ACTION_PLAN_STATUSES = ["wanted", "queued", "ready", "failed"] as const;
export type ActionPlanStatus = (typeof ACTION_PLAN_STATUSES)[number];

export interface StoredActionPlan {
  customerKey: string;
  bucketKey: string;
  status: ActionPlanStatus;
  plan: ActionPlan | null;
  writtenAt: Date | null;
}

export type ActionTodoView = Omit<ActionTodo, "quote"> & { done: boolean };

/** hidden 은 이 고객사의 상담 자료를 볼 권한이 없다는 뜻이다. */
export type ActionPlanState = "ready" | "making" | "failed" | "none" | "hidden";

export interface ActionPlanView {
  state: ActionPlanState;
  client: ActionTodoView[];
  consultant: ActionTodoView[];
  writtenAt: string | null;
}

const TODO_KEY = "todo:";

/** 할 일의 끝냄 표시는 서류 표시와 같은 표에 둔다. 서류 이름과 겹치지 않게 앞머리를 붙인다. */
export const todoDocKey = (id: string): string => `${TODO_KEY}${id}`;

const squash = (text: string): string => text.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** 같은 할 일이면 다시 써도 같은 번호 — 끝냄 표시가 이어진다. */
export function todoIdOf(side: ActionSide, text: string): string {
  const key = squash(text);
  return `${side}-${hash(key)}${hash(`${key}#`)}`;
}

const PRIVATE = /\[가림\]|\d{2,4}[-. ]\d{3,4}[-. ]\d{4}|\d{7,}|[\w.+-]+@[\w-]+\.\w+/;
const DOC_VERBS = /(?:최신|최근|새로|미리|발급|준비|제출|전달|요청|송부|작성)?(?:하기|받기|보내기|챙기기|내기|올리기|확인하기)$/;

const oneLine = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function namesOnlyDoc(text: string, docs: ReadonlySet<string>): boolean {
  const key = squash(text);
  return docs.has(key) || docs.has(key.replace(DOC_VERBS, ""));
}

export interface ActionEvidence {
  /** 출처마다 AI 에게 보여 준 글 그대로. 없는 출처는 빈 글자. 요령은 있을 때만 싣는다. */
  texts: Record<Exclude<ActionSource, "knowhow">, string> & { knowhow?: string };
  /** 이미 서류 목록에 있는 이름 — 고객 할 일에서 겹치는 줄을 뺀다. */
  docLabels: readonly string[];
}

/** AI 답 → 보여 줄 할 일. 근거가 자료에 없거나 개인정보가 든 줄, 서류 목록과 겹치는 줄은 버린다. */
export function checkedActionPlan(raw: unknown, evidence: ActionEvidence): ActionPlan {
  const texts = Object.fromEntries(ACTION_SOURCES.map((s) => [s, squash(evidence.texts[s] ?? "")])) as Record<ActionSource, string>;
  const docs = new Set(evidence.docLabels.map(squash).filter(Boolean));
  const seen = new Set<string>();
  const read = (side: ActionSide): ActionTodo[] => {
    const rows = (raw as Partial<Record<ActionSide, unknown>> | null)?.[side];
    const out: ActionTodo[] = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (out.length === ACTION_PLAN_RULES.perSide) break;
      const item = (row ?? {}) as Record<string, unknown>;
      const text = oneLine(item.text).replace(/[.。]$/, "");
      const why = oneLine(item.why);
      const quote = oneLine(item.quote);
      const source = ACTION_SOURCES.find((s) => s === item.source);
      const key = squash(text);
      const proof = squash(quote);
      if (!source || !key || text.length > ACTION_PLAN_RULES.textMax || seen.has(key)) continue;
      if (proof.length < ACTION_PLAN_RULES.quoteMin || !texts[source].includes(proof)) continue;
      if (PRIVATE.test(text) || PRIVATE.test(why)) continue;
      if (side === "client" && namesOnlyDoc(text, docs)) continue;
      seen.add(key);
      out.push({ id: todoIdOf(side, text), text, why: why.length > ACTION_PLAN_RULES.whyMax ? "" : why, source, quote });
    }
    return out;
  };
  return { client: read("client"), consultant: read("consultant") };
}

/** 저장된 JSON 을 다시 읽을 때 — 모양이 다르면 null. */
export function storedActionPlan(value: unknown): ActionPlan | null {
  const isTodo = (t: unknown): t is ActionTodo => {
    const row = (t ?? {}) as Record<string, unknown>;
    return ["id", "text", "why", "quote"].every((k) => typeof row[k] === "string") && ACTION_SOURCES.some((s) => s === row.source);
  };
  const plan = value as Partial<Record<ActionSide, unknown>> | null;
  if (!plan || !ACTION_SIDES.every((side) => Array.isArray(plan[side]))) return null;
  return { client: (plan.client as unknown[]).filter(isTodo), consultant: (plan.consultant as unknown[]).filter(isTodo) };
}

/** 다시 썼을 때 이미 끝낸 일은 남긴다. 끝낸 일이 새 할 일 자리를 뺏지 않는다. */
export function keepDoneTodos(next: ActionPlan, before: ActionPlan | null, doneIds: ReadonlySet<string>): ActionPlan {
  const merge = (side: ActionSide): ActionTodo[] => {
    const fresh = new Set(next[side].map((t) => t.id));
    return [...next[side], ...(before?.[side] ?? []).filter((t) => doneIds.has(t.id) && !fresh.has(t.id))];
  };
  return { client: merge("client"), consultant: merge("consultant") };
}

/** 화면에 보낼 모양. 다시 쓰는 중이어도 앞서 쓴 할 일이 있으면 그대로 보여 준다. */
export function actionPlanView(stored: StoredActionPlan | "hidden" | null, isDone: (docKey: string) => boolean): ActionPlanView {
  const empty = (state: ActionPlanState): ActionPlanView => ({ state, client: [], consultant: [], writtenAt: null });
  if (stored === "hidden") return empty("hidden");
  if (!stored) return empty("none");
  if (!stored.plan || !stored.writtenAt) return empty(stored.status === "failed" ? "failed" : stored.status === "ready" ? "none" : "making");
  const view = ({ id, text, why, source }: ActionTodo): ActionTodoView => ({ id, text, why, source, done: isDone(todoDocKey(id)) });
  return {
    state: "ready",
    client: stored.plan.client.map(view),
    consultant: stored.plan.consultant.map(view),
    writtenAt: stored.writtenAt.toISOString(),
  };
}
