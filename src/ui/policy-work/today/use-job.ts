// 가운데 카드의 저장과 금액 읽기. 저장은 한 번에 하나만 보내고, 못 했으면 적던 값을 그대로 둔다.
import { useEffect, useRef, useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCase } from "../../../serve/policy-work/types";
import type { WorkView } from "../screen-types";
import { readDutyMoney, WorkRequestError, type DutyMoney } from "../work-api";
import { draftKey } from "./job-desk";
import type { SavePlan } from "./today-outs";
import { sendPlan, type Undo } from "./today-save";

export interface JobSave {
  saving: boolean;
  /** 저장하지 못한 일과 까닭. */
  problem: { id: string; text: string; stale: boolean } | null;
  save: (line: DutyLine, item: WorkCase | null, plan: SavePlan) => Promise<void>;
}

/** `settle` 은 저장했을 때(줄을 빼고 다음 일로)와 되돌렸을 때(줄을 다시 넣고) 부른다. */
export function useJobSave(view: WorkView, settle: (line: DutyLine, undone: boolean) => void): JobSave {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<JobSave["problem"]>(null);
  // 되돌리기는 저장한 지 몇 초 뒤에 눌린다. 그때의 화면으로 부른다.
  const latest = useRef({ view, settle });
  useEffect(() => {
    latest.current = { view, settle };
  });

  const takeBack = async (line: DutyLine, kept: unknown, undo: NonNullable<Undo>) => {
    try {
      await undo();
    } catch (error) {
      return latest.current.view.notify({ text: "되돌리지 못했어요", note: (error as Error).message, tone: "error" });
    }
    const { view: now, settle: put } = latest.current;
    now.drafts.set(draftKey(line.id), kept);
    put(line, true);
    now.notify({ text: `${line.companyName} 되돌렸어요`, note: "다시 할 차례에 넣었어요. 적었던 것도 그대로 있어요." });
    await now.reload();
    latest.current.view.go({ dutyId: line.id });
  };

  const save: JobSave["save"] = async (line, item, plan) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setProblem(null);
    try {
      const undo = await sendPlan(view.endpoints, line, item, plan);
      const { view: now, settle: put } = latest.current;
      const key = draftKey(line.id);
      const kept = now.drafts.get(key);
      now.drafts.set(key, undefined);
      put(line, false);
      // 저장하는 동안 다른 고객을 골랐으면 그 고객에 머문다.
      if (!now.state.dutyId || now.state.dutyId === line.id) now.go({ dutyId: null });
      now.notify({ text: `${line.companyName} · ${plan.label}`, note: plan.after, undo: undo ? () => void takeBack(line, kept, undo) : undefined });
      // 새로 읽는 동안에도 다음 일은 바로 할 수 있다.
      void now.reload();
    } catch (error) {
      setProblem({ id: line.id, text: (error as Error).message, stale: error instanceof WorkRequestError && error.status === 409 });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return { saving, problem, save };
}

const MONEY_KINDS: ReadonlySet<string> = new Set(["received", "invoice", "paid"]);

/** 입금 · 청구 일을 열 때만 금액을 읽는다. 못 읽어도 일은 할 수 있다. */
export function useMoney(url: string | undefined, line: DutyLine): { money: DutyMoney | null; failed: boolean } {
  const [got, setGot] = useState<{ money: DutyMoney | null; failed: boolean }>({ money: null, failed: false });
  const { id, version } = line;
  const read = url !== undefined && MONEY_KINDS.has(line.kind);
  useEffect(() => {
    if (!read) return;
    const stop = new AbortController();
    readDutyMoney(url, id, stop.signal).then(
      (money) => !stop.signal.aborted && setGot({ money, failed: false }),
      () => !stop.signal.aborted && setGot({ money: null, failed: true }),
    );
    return () => stop.abort();
  }, [read, url, id, version]);
  return got;
}
