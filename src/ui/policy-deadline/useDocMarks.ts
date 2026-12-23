"use client";

// 서류 준비 표시의 저장(NO.1061) — 누르는 즉시 저장하고, 같은 업체×정책의 저장은 차례로 보낸다. 오늘 안내·서류 준비 표·고객사 카드가 함께 쓴다.
import { useRef, useState } from "react";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { DocsSummary, TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { DocMark } from "../../serve/policy-deadline/types";
import { GuideError, fetchPolicyBrief, postGuideDocs } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { guideErrorText } from "./useGuideToday";

const SAVE_FAILED = "저장하지 못했습니다. 다시 눌러 주세요.";
const CHANGED_RELOADED = "서류 목록이 바뀌어 새로 불러왔습니다. 확인한 뒤 다시 눌러 주세요.";
const CHANGED_STALE = "서류 목록이 바뀌었습니다. 화면을 새로 고친 뒤 다시 눌러 주세요.";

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
  ops: Op[];
  errors: Record<string, string>;
  listError: string;
}

const EMPTY: Entry = { saved: null, ops: [], errors: {}, listError: "" };
const idOf = (customerKey: string, bucketKey: string): string => JSON.stringify([customerKey, bucketKey]);
const lockOf = (id: string, docKey: string): string => JSON.stringify([id, docKey]);

/** 저장 중인 표시를 먼저 보인다 — 요약 수는 저장 응답이 올 때 바뀐다. */
const overlay = (items: readonly TrackedDoc[], ops: readonly Op[]): TrackedDoc[] =>
  items.map((item) => {
    const op = ops.reduce<Op | null>((found, next) => (next.docKeys.includes(item.docKey) ? next : found), null);
    return op ? { ...item, mark: op.mark, done: item.state === "have" || op.mark === "ready" || op.mark === "skip" } : item;
  });

const without = (record: Record<string, string>, keys: readonly string[]): Record<string, string> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));

export function useDocMarks(endpoints: DeadlineEndpoints) {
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
        const result = await postGuideDocs(endpoints, { customerKey, bucketKey, docKeys: keys, mark: value });
        const saved = { docs: result.docs, at: ++clock.current };
        change(id, (entry) => ({ ...entry, saved, ops: entry.ops.filter((o) => o !== op) }));
        after?.(result.docs);
      } catch (cause) {
        const conflict = cause instanceof GuideError && cause.status === 409;
        const fresh = conflict
          ? await fetchPolicyBrief(endpoints, { bucketKey, customerKey }).then(
              (view) => view.company,
              () => null,
            )
          : null;
        const saved = fresh ? { docs: fresh, at: ++clock.current } : null;
        const message = conflict ? (fresh ? CHANGED_RELOADED : CHANGED_STALE) : guideErrorText(cause, SAVE_FAILED);
        change(id, (entry) => ({
          ...entry,
          saved: saved ?? entry.saved,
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
    /** 읽기를 시작하는 때에 받아 둔다. */
    stamp: (): number => clock.current,
    /** `since`(읽기를 시작한 때)보다 뒤에 저장한 것이 있으면 그것으로, 저장 중인 표시는 늘 얹어서 돌려준다. */
    resolve(customerKey: string, bucketKey: string, source: BriefCompanyDocs, since: number): BriefCompanyDocs {
      const entry = entries[idOf(customerKey, bucketKey)];
      if (!entry) return source;
      const base = entry.saved && entry.saved.at > since ? entry.saved.docs : source;
      return entry.ops.length ? { ...base, items: overlay(base.items, entry.ops) } : base;
    },
    summaryOf(customerKey: string, bucketKey: string, summary: DocsSummary, since: number): DocsSummary {
      const saved = entries[idOf(customerKey, bucketKey)]?.saved;
      return saved && saved.at > since ? saved.docs.ready : summary;
    },
    controls(customerKey: string, bucketKey: string, after?: (docs: BriefCompanyDocs) => void): DocsMarking {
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
