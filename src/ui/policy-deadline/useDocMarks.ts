"use client";

// 서류 준비 표시의 저장(NO.1061) — 누르는 즉시 저장하고, 같은 업체×정책의 저장은 차례로 보낸다. 오늘 안내·서류 준비 표·고객사 카드가 함께 쓴다.
// 실행 계획의 할 일(「todo:번호」)도 같은 통로로 저장한다.
import { useRef, useState } from "react";
import { todoDocKey, type ActionPlanView, type ActionTodoView } from "../../engine/action-plan";
import type { BriefCompanyDocs, PolicyBrief } from "../../serve/policy-deadline/brief-types";
import type { DocsSummary, TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { DocMark } from "../../serve/policy-deadline/types";
import { GuideError, fetchPolicyBrief, postGuideDocs } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { ERROR_COPY } from "./guide-copy";
import { guideErrorText } from "./useGuideToday";

/** 서류 목록 하나에 붙는 저장 상태와 누름 — 이것이 없으면 화면은 표시 단추를 그리지 않는다. */
export interface DocsMarking {
  /** 저장 중인 서류. */
  pending: ReadonlySet<string>;
  /** 서류마다의 저장 실패 알림. */
  errors: Record<string, string>;
  /** 한 서류 자리에 붙일 수 없는 알림(묶음 저장 실패·목록이 바뀜). */
  listError: string;
  mark(docKeys: string[], mark: DocMark | null, bulk?: boolean): void;
}

interface Op {
  docKeys: string[];
  mark: DocMark | null;
}

interface Entry {
  /** 저장 응답(또는 409 뒤 다시 읽은 것). `at` 보다 먼저 읽기 시작한 자료만 이것으로 덮는다. */
  saved: { docs: BriefCompanyDocs; at: number } | null;
  /** 409 뒤 다시 읽은 목록이 어디에서 왔는지. 저장 응답에는 이 값이 없다. */
  from: { value: PolicyBrief["docsFrom"]; at: number } | null;
  /** 저장 응답·만들기·다시 읽기로 받은 실행 계획. 덮는 규칙은 `saved` 와 같다. */
  plan: { view: ActionPlanView; at: number } | null;
  ops: Op[];
  errors: Record<string, string>;
  listError: string;
}

const EMPTY: Entry = { saved: null, from: null, plan: null, ops: [], errors: {}, listError: "" };
const idOf = (customerKey: string, bucketKey: string): string => JSON.stringify([customerKey, bucketKey]);
const lockOf = (id: string, docKey: string): string => JSON.stringify([id, docKey]);

const lastOp = (ops: readonly Op[], docKey: string): Op | null =>
  ops.reduce<Op | null>((found, next) => (next.docKeys.includes(docKey) ? next : found), null);
const isDone = (mark: DocMark | null): boolean => mark === "ready" || mark === "skip";

/** 저장 중인 표시를 먼저 보인다 — 요약 수는 저장 응답이 올 때 바뀐다. */
const overlay = (items: readonly TrackedDoc[], ops: readonly Op[]): TrackedDoc[] =>
  items.map((item) => {
    const op = lastOp(ops, item.docKey);
    return op ? { ...item, mark: op.mark, done: item.state === "have" || isDone(op.mark) } : item;
  });

const overlayPlan = (plan: ActionPlanView, ops: readonly Op[]): ActionPlanView => {
  const apply = (todos: ActionTodoView[]) =>
    todos.map((todo) => {
      const op = lastOp(ops, todoDocKey(todo.id));
      return op ? { ...todo, done: isDone(op.mark) } : todo;
    });
  return { ...plan, client: apply(plan.client), consultant: apply(plan.consultant) };
};

const without = (record: Record<string, string>, keys: readonly string[]): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));

/** `canWrite` 가 꺼지면(저장 통로의 권한이 없음) 누를 것을 주지 않는다 — 읽은 표시는 그대로 보인다. */
export function useDocMarks(endpoints: DeadlineEndpoints, canWrite = true) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  // 「읽기 시작」과 「저장 응답」의 앞뒤를 가리는 번호.
  const clock = useRef(0);
  const queue = useRef(new Map<string, Promise<void>>());
  const busy = useRef(new Set<string>());

  const change = (id: string, next: (entry: Entry) => Entry) => setEntries((current) => ({ ...current, [id]: next(current[id] ?? EMPTY) }));

  const send = (customerKey: string, bucketKey: string, docKeys: string[], value: DocMark | null, bulk: boolean, after?: (docs: BriefCompanyDocs) => void) => {
    const id = idOf(customerKey, bucketKey);
    const keys = docKeys.filter((docKey) => !busy.current.has(lockOf(id, docKey)));
    if (keys.length === 0) return;
    for (const docKey of keys) busy.current.add(lockOf(id, docKey));
    const op: Op = { docKeys: keys, mark: value };
    change(id, (entry) => ({ ...entry, ops: [...entry.ops, op], errors: without(entry.errors, keys), listError: "" }));

    const run = async () => {
      try {
        const result = await postGuideDocs(endpoints, { customerKey, bucketKey, docKeys: keys, mark: value, ...(bulk && { bulk }) });
        const at = ++clock.current;
        const saved = { docs: result.docs, at };
        const plan = result.plan ? { view: result.plan, at } : null;
        change(id, (entry) => ({ ...entry, saved, plan: plan ?? entry.plan, ops: entry.ops.filter((o) => o !== op) }));
        after?.(result.docs);
      } catch (cause) {
        const conflict = cause instanceof GuideError && cause.status === 409;
        const view = conflict ? await fetchPolicyBrief(endpoints, { bucketKey, customerKey }).catch(() => null) : null;
        const fresh = view?.company ?? null;
        const at = ++clock.current;
        const saved = fresh ? { docs: fresh, at } : null;
        const from = view && fresh ? { value: view.brief.docsFrom, at } : null;
        const plan = view?.plan ? { view: view.plan, at } : null;
        const message = conflict ? (fresh ? ERROR_COPY.docsReloaded : ERROR_COPY.docsStale) : guideErrorText(cause, ERROR_COPY.docsSave);
        change(id, (entry) => ({
          ...entry,
          saved: saved ?? entry.saved,
          from: from ?? entry.from,
          plan: plan ?? entry.plan,
          ops: entry.ops.filter((o) => o !== op),
          errors: bulk || conflict ? entry.errors : { ...entry.errors, ...Object.fromEntries(keys.map((docKey) => [docKey, message])) },
          listError: bulk || conflict ? message : entry.listError,
        }));
      } finally {
        for (const docKey of keys) busy.current.delete(lockOf(id, docKey));
      }
    };
    queue.current.set(id, (queue.current.get(id) ?? Promise.resolve()).then(run));
  };

  return {
    canWrite,
    /** 읽기를 시작하는 때에 받아 둔다. */
    stamp: (): number => clock.current,
    /** `since`(읽기를 시작한 때)보다 뒤에 저장한 것이 있으면 그것으로, 저장 중인 표시는 늘 얹어서 돌려준다. */
    resolve(customerKey: string, bucketKey: string, source: BriefCompanyDocs, since: number): BriefCompanyDocs {
      const entry = entries[idOf(customerKey, bucketKey)];
      if (!entry) return source;
      const base = entry.saved && entry.saved.at > since ? entry.saved.docs : source;
      return entry.ops.length ? { ...base, items: overlay(base.items, entry.ops) } : base;
    },
    /** 서류와 같은 규칙으로 목록이 어디에서 왔는지 돌려준다. */
    fromOf(customerKey: string, bucketKey: string, source: PolicyBrief["docsFrom"], since: number): PolicyBrief["docsFrom"] {
      const from = entries[idOf(customerKey, bucketKey)]?.from;
      return from && from.at > since ? from.value : source;
    },
    /** 서류와 같은 규칙으로 실행 계획을 돌려준다. `source` 가 없으면(이 앱에 없는 기능) null. */
    planOf(customerKey: string, bucketKey: string, source: ActionPlanView | null, since: number): ActionPlanView | null {
      const entry = entries[idOf(customerKey, bucketKey)];
      if (!source || !entry) return source;
      const base = entry.plan && entry.plan.at > since ? entry.plan.view : source;
      return entry.ops.length ? overlayPlan(base, entry.ops) : base;
    },
    /** 만들기·다시 읽기로 받은 계획 — 읽기 시작(`since`)보다 뒤에 저장한 것이 있으면 버린다. */
    putPlan(customerKey: string, bucketKey: string, view: ActionPlanView, since: number): void {
      const at = ++clock.current;
      change(idOf(customerKey, bucketKey), (entry) => (entry.plan && entry.plan.at > since ? entry : { ...entry, plan: { view, at } }));
    },
    summaryOf(customerKey: string, bucketKey: string, summary: DocsSummary, since: number): DocsSummary {
      const saved = entries[idOf(customerKey, bucketKey)]?.saved;
      return saved && saved.at > since ? saved.docs.ready : summary;
    },
    controls(customerKey: string, bucketKey: string, after?: (docs: BriefCompanyDocs) => void): DocsMarking | undefined {
      if (!canWrite) return undefined;
      const entry = entries[idOf(customerKey, bucketKey)] ?? EMPTY;
      return {
        pending: new Set(entry.ops.flatMap((op) => op.docKeys)),
        errors: entry.errors,
        listError: entry.listError,
        mark: (docKeys, mark, bulk = false) => send(customerKey, bucketKey, docKeys, mark, bulk, after),
      };
    },
  };
}

export type DocMarks = ReturnType<typeof useDocMarks>;
