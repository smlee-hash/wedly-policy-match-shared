// 「고객이 준비할 것 / 컨설턴트가 준비할 것」 두 칸의 순수 셈(NO.1061) — 나눔·남은 수·작은 한 줄·복사 글.
import type { ActionPlanView, ActionTodoView } from "../../engine/action-plan";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import { requestLines } from "./brief-view";
import { ACTION_COPY, DOCS_COPY } from "./guide-copy";
import { askDocs } from "./guide-view";

export type ActionRow = { kind: "doc"; item: TrackedDoc } | { kind: "todo"; todo: ActionTodoView };

/** 고객 = 받을 서류 → 고객 할 일. 컨설턴트 = 확인할 서류 → 우리가 쓸 서류 → 할 일 → 공고 안내. 가진 자료는 따로. */
export function actionColumns(
  items: readonly TrackedDoc[],
  plan: ActionPlanView | null,
): { client: ActionRow[]; consultant: ActionRow[]; have: TrackedDoc[] } {
  const of = (state: TrackedDoc["state"]): ActionRow[] => items.filter((item) => item.state === state).map((item) => ({ kind: "doc", item }));
  const todos = (list: readonly ActionTodoView[] = []): ActionRow[] => list.map((todo) => ({ kind: "todo", todo }));
  return {
    client: [...of("need"), ...todos(plan?.client)],
    consultant: [...of("check"), ...of("write"), ...todos(plan?.consultant), ...of("notice")],
    have: items.filter((item) => item.state === "have"),
  };
}

/** 한 칸의 줄을 「서류」와 「할 일」로 — 빈 무리는 빼고, 공고 안내는 서류 무리의 끝에 둔다. */
export function rowGroups(rows: readonly ActionRow[], names: { docs: string; todos: string }): { name: string; rows: ActionRow[] }[] {
  return [
    { name: names.docs, rows: rows.filter((row) => row.kind === "doc") },
    { name: names.todos, rows: rows.filter((row) => row.kind === "todo") },
  ].filter((group) => group.rows.length > 0);
}

/** 아직 안 끝난 줄 수 — 공고 안내 줄은 할 일이 아니라 세지 않는다. */
export const leftCount = (rows: readonly ActionRow[]): number =>
  rows.filter((row) => {
    if (row.kind === "todo") return !row.todo.done;
    return !row.item.done && row.item.state !== "notice";
  }).length;

/** 서류 줄의 작은 한 줄. `known` = 가진 자료를 확인할 수 있는가(아니면 조건만). */
export function docNote(item: TrackedDoc, known: boolean): string {
  if (item.state === "notice") return [DOCS_COPY.groups.notice, item.note].filter(Boolean).join(" · ");
  if (!known) return item.when;
  if (item.state === "need" || item.state === "check") return [item.when, item.note].filter(Boolean).join(" · ");
  if (item.state === "write") return item.note || DOCS_COPY.weWrite;
  return item.note;
}

export const todoNote = (todo: ActionTodoView): string => ACTION_COPY.todoWhy(todo.why, ACTION_COPY.source[todo.source]);

/** 복사 글 — 받을 서류(다시 받을 것 포함)와 안 끝난 고객 할 일을 한 글로. 복사할 줄이 없으면 "". */
export function copyText(docs: BriefCompanyDocs | null, companyName: string, policyTitle: string, plan: ActionPlanView | null): string {
  const ask = docs && docs.files === "ok" ? askDocs(docs.items) : [];
  const lines = [
    ...requestLines(ask.map((item) => ({ ...item, state: "need" as const }))),
    ...(plan?.client ?? []).filter((todo) => !todo.done).map((todo) => DOCS_COPY.copyLine(todo.text, "")),
  ];
  return lines.length ? [DOCS_COPY.copyHead(companyName, policyTitle), ...lines].join("\n") : "";
}
