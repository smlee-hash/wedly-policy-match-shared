"use client";

// 「내가 할 일」 — 고른 지표를 올리려면 지금 손대야 할 본인 고객. 줄을 누르면 앱이 고객을 연다.
import { StatusBox } from "@wedly/ui-shared/ui";
import type { KpiTodoItem } from "../../serve/consulting-kpi/types";
import { keepNumbers } from "../keep-numbers";

export type TodoState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: readonly KpiTodoItem[] };

const ROW = "flex w-full min-h-10 items-center gap-3 px-1 py-2 text-left";

function Row({ item, onOpenCompany }: { item: KpiTodoItem; onOpenCompany?: (customerKey: string) => void }) {
  const body = (
    <span className="min-w-0 flex-1">
      <span className="block text-wedly-sub font-semibold text-wedly-t1 break-keep">{item.companyName}</span>
      <span className="block text-wedly-sub text-wedly-t2 break-keep">{keepNumbers(item.text)}</span>
    </span>
  );
  if (!onOpenCompany) {
    return (
      <div data-todo="" className={ROW}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-todo=""
      onClick={() => onOpenCompany(item.customerKey)}
      className={`${ROW} hover:bg-wedly-bg-page`}
    >
      {body}
      <span className="shrink-0 text-wedly-sub text-wedly-t2">열기 ›</span>
    </button>
  );
}

export default function TodoList({
  label,
  state,
  onOpenCompany,
  onRetry,
}: {
  label: string;
  state: TodoState;
  onOpenCompany?: (customerKey: string) => void;
  onRetry: () => void;
}) {
  const count = state.status === "ready" ? ` ${state.items.length}건` : "";
  return (
    <section className="rounded-wedly-card border border-wedly-bd bg-white p-4 shadow-wedly-resting">
      <h2 className="text-wedly-section font-semibold text-wedly-t1">{`${label} — 내가 지금 할 일${count}`}</h2>
      {state.status === "loading" && <p className="mt-2 text-wedly-sub text-wedly-t2">할 일을 불러오는 중입니다</p>}
      {state.status === "error" && (
        <StatusBox
          tone="error"
          title={state.message || "할 일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요."}
          className="mt-2"
          actions={
            <button
              type="button"
              onClick={onRetry}
              className="min-h-9 rounded-wedly-btn bg-wedly-accent px-4 text-wedly-sub font-semibold text-white max-[820px]:min-h-10"
            >
              다시 불러오기
            </button>
          }
        />
      )}
      {state.status === "ready" && state.items.length === 0 && (
        <p className="mt-2 text-wedly-sub text-wedly-t2">지금 할 일이 없습니다</p>
      )}
      {state.status === "ready" && state.items.length > 0 && (
        <ul className="mt-2 divide-y divide-wedly-bd/70">
          {state.items.map((item) => (
            <li key={item.customerKey}>
              <Row item={item} onOpenCompany={onOpenCompany} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
