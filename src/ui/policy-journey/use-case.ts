"use client";
// 한 건의 읽기와 저장. 조각마다 다시 만들지 않도록 단계 하나가 이 훅 하나를 부르고 `ctx` 로 내려 준다.
import { useEffect, useRef, useState } from "react";
import type { JourneyView } from "../../serve/policy-journey/read";
import type { WorkCase } from "../../serve/policy-work/types";
import type { SlotProps, WorkMain } from "../policy-work/screen-types";
import { readJourney, WorkRequestError } from "../policy-work/work-api";
import { LATEST, useDraft } from "../policy-work/work-drafts";
import { COPY } from "./copy";
import { saveSlot, type SlotAction } from "./journey-api";
import type { CaseCtx, CaseRead, JourneyUrls, LastSave, SaveDone, SaveFrom, SaveProblem, Saver } from "./types";

/** 적던 글을 맡기는 열쇠. 다시 도전하면 지난 도전에서 적던 글을 물려받지 않게 도전 번호를 넣는다. */
export const draftKeyOf = (item: Pick<WorkCase, "id" | "attempt">, stage: number, part = ""): string =>
  `slot:${item.id}:${item.attempt}:${stage}${part && `:${part}`}`;
/** 「되돌리기」로 적는 칸에 돌아온다는 표시. */
export const returnKeyOf = (item: Pick<WorkCase, "id" | "attempt">, stage: number): string => draftKeyOf(item, stage, "undone");
const savedKeyOf = (item: Pick<WorkCase, "id">): string => `slot-saved:${item.id}`;

interface Held {
  customerKey: string;
  status: CaseRead["status"];
  view: JourneyView | null;
  behind?: boolean;
}

/** 고객사 한 곳의 정책 줄. `version` 이 오르면 다시 읽고, 다시 읽는 동안과 실패했을 때는 보이던 것을 그대로 둔다. */
export function useCaseRead(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey">, version: number): CaseRead {
  const { customerKey, bucketKey } = item;
  const [held, setHeld] = useState<Held>({ customerKey, status: "loading", view: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const keep = (previous: Held, next: Held): Held => (previous.customerKey === customerKey && previous.view && next.status !== "denied" ? { ...previous, behind: true } : next);
    // 함께 그려진 조각들은 `readJourney` 가 요청 하나로 묶는다. 저장 전에 떠난 읽기에 붙었으면 옛 판이 오므로 한 번만 더 읽는다.
    const old = (view: JourneyView) => (view.rows.find((row) => row.bucketKey === bucketKey)?.version ?? 0) < version;
    const fresh = readJourney(url, customerKey).then((view) => (live && old(view) ? readJourney(url, customerKey) : view));
    fresh.then(
      (view) => {
        if (live) setHeld({ customerKey, status: "ready", view });
      },
      (error: unknown) => {
        const denied = error instanceof WorkRequestError && (error.status === 403 || error.status === 404);
        if (live) setHeld((previous) => keep(previous, { customerKey, status: denied ? "denied" : "error", view: null }));
      },
    );
    return () => {
      live = false;
    };
  }, [url, customerKey, bucketKey, version, tick]);

  const mine = held.customerKey === customerKey ? held : null;
  const view = mine?.view ?? null;
  return {
    status: mine?.status ?? "loading",
    view,
    row: view?.rows.find((row) => row.bucketKey === bucketKey) ?? null,
    behind: mine?.behind ?? false,
    reload: () => {
      setHeld((previous) => (previous.view ? previous : { customerKey, status: "loading", view: null }));
      setTick((count) => count + 1);
    },
  };
}

const problemOf = (error: unknown, from: SaveFrom, again: () => void): SaveProblem => {
  const stale = error instanceof WorkRequestError && error.status === 409;
  return { text: error instanceof WorkRequestError ? error.message : COPY.saveFailed, from, stale, again: stale ? null : again };
};

/** 적는 칸이 아니라 단추 하나로 하는 저장. 견줄 글이 없어 화면이 읽은 가장 새 판으로 보낸다. */
const PLAIN: ReadonlySet<SlotAction["action"]> = new Set(["link", "unlink", "dismiss-suggestion", "undo"]);
/** 되돌리면 성과까지 바뀌는 저장. */
const OUTCOME: ReadonlySet<SlotAction["action"]> = new Set(["apply", "result", "link-outcome"]);

/** 이 저장을 되돌릴 때 보낼 것. 물음 닫기는 기록을 남기지 않아 같은 열쇠로 되살리고, 되돌린 것은 서버가 다시 되돌려 주지 않는다. */
function backOf(body: SlotAction, eventId: string | undefined): SlotAction | null {
  if (body.action === "undo") return null;
  if (body.action === "dismiss-suggestion" && !body.off) return { ...body, off: true };
  return eventId ? { action: "undo", eventId } : null;
}

/** 단계 조각 하나가 쓰는 읽기 · 저장 · 되돌리기. */
export function useCase(slot: SlotProps, urls: JourneyUrls): CaseCtx {
  const { item, company, drafts } = slot;
  // 저장은 됐는데 목록이 아직 옛 판일 때, 이어서 누른 저장이 자기 저장과 부딪히지 않게 받은 판 번호를 쓴다.
  const [known, setKnown] = useState(0);
  const version = Math.max(item.version, known);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [leftAt, setLeftAt] = useState<number | null>(null);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const read = useCaseRead(urls.journey, item, version);
  const target = { customerKey: item.customerKey, bucketKey: item.bucketKey };
  const savedKey = savedKeyOf(item);
  const named = (text: string) => `${company.companyName} ${text}`;

  const settle = (next: number | undefined) => {
    if (next !== undefined && next > version) setKnown(next);
    else read.reload();
  };

  async function run(work: () => Promise<void>, failed: (error: unknown) => void): Promise<boolean> {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      return true;
    } catch (error) {
      failed(error);
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  /** 4단계부터는 이 단계를 끝낸 저장만 틀에 알린다 — 틀은 그 알림에 파란 단추를 「다음 고객」으로 바꾼다. */
  const aside = (toast: Parameters<NonNullable<SlotProps["onNotice"]>>[0]) => {
    slot.onNotice?.(toast);
    void slot.onReload();
  };
  const staysHere = (leaves: boolean) => !leaves && slot.stage > 3;

  /** 알림의 단추는 다른 건으로 옮긴 뒤에도 눌린다. 그때는 이 조각이 없어 알림으로 알린다. */
  const failedAt = (failed: SaveProblem) => {
    if (mounted.current) setProblem(failed);
    else slot.onNotice?.({ text: named(failed.text), tone: "error" });
  };

  const save = (action: SlotAction | (() => Promise<SlotAction>), done: SaveDone): Promise<boolean> =>
    run(
      async () => {
        const body = typeof action === "function" ? await action() : action;
        const sentAt = PLAIN.has(body.action) ? Math.max(version, read.row?.version ?? 0) : version;
        const result = await saveSlot(urls.journey, { ...target, version: sentAt }, body);
        const { from = "form", leaves = false, draftKey } = done;
        done.then?.();
        if (body.action === "link" || body.action === "unlink") {
          // 앞에 한 저장의 「되돌리기」는 그대로 둔다. 붙인 것은 그 줄에서 뗀다.
          settle(result.version);
          return aside({ text: named(done.text) });
        }
        const eventId = result.eventIds?.[0];
        const back = backOf(body, eventId);
        const last: LastSave | null =
          back && result.version !== undefined
            ? {
                body,
                stage: slot.stage,
                attempt: item.attempt,
                from,
                leaves,
                eventId: eventId ?? null,
                back,
                version: result.version,
                draft: draftKey ? { key: draftKey, value: drafts.get(draftKey) } : null,
              }
            : null;
        drafts.set(savedKey, last ?? undefined);
        if (draftKey) drafts.set(draftKey, undefined);
        if (leaves) setLeftAt(item.version);
        settle(result.version);
        const text = named(done.text);
        if (body.action === "undo") return slot.onSaved({ text, undone: true });
        const undo = last ? () => undoSave(last) : undefined;
        if (!staysHere(leaves)) return slot.onSaved({ text, undo });
        // 앞 저장의 「되돌리기」는 이제 옛 판이라 거둔다.
        drafts.set(LATEST, `top:${item.id}`);
        aside({ text, undo });
      },
      (error) => failedAt(problemOf(error, done.from ?? "form", () => void save(action, done))),
    );

  function undoSave(last: LastSave, then?: () => void): void {
    void run(
      async () => {
        const result = await saveSlot(urls.journey, { ...target, version: last.version }, last.back);
        then?.();
        // 되돌리면 적던 글도 돌아온다. 그 뒤에 새로 적은 것은 덮지 않는다.
        if (last.draft && drafts.get(last.draft.key) === undefined) drafts.set(last.draft.key, last.draft.value);
        if (last.leaves) drafts.set(returnKeyOf({ id: item.id, attempt: last.attempt }, last.stage), true);
        drafts.set(savedKey, undefined);
        setLeftAt(null);
        settle(result.version);
        const text = named(last.back.action === "undo" ? COPY.undone : COPY.undoneAside);
        if (staysHere(last.leaves)) aside({ text });
        else slot.onSaved({ text, undone: true });
      },
      (error) => failedAt(problemOf(error, last.from, () => undoSave(last, then))),
    );
  }

  const latest = drafts.get<string>(LATEST);
  const kept = drafts.get<LastSave>(savedKey);
  const { view } = read;
  const mayUndo = kept && (!view || (view.saves && (view.savesOutcome || !OUTCOME.has(kept.body.action))));
  const last = mayUndo && kept.version === version && (latest === `case:${item.id}` || latest === `top:${item.id}`) ? kept : null;
  const saver: Saver = {
    busy,
    problem,
    // 목록이 새 판이 돼도 이 건의 줄을 다 읽기 전에는 끝난 줄을 그릴 수 없다.
    left: leftAt !== null && (leftAt === item.version || (read.row?.version ?? 0) < known),
    save,
    last,
    undo: (then) => {
      if (last) undoSave(last, then);
    },
    clearProblem: () => setProblem(null),
    showNow: () => {
      setProblem(null);
      read.reload();
      void slot.onReload();
    },
  };
  return { slot, urls, read, saver };
}

/** 단계의 적던 글. 고치면 실패한 때의 옛 값을 보내는 「다시 저장」을 거둔다. */
export function useStageDraft<Draft>({ slot, saver }: Pick<CaseCtx, "slot" | "saver">, stage: number, fresh: () => Draft) {
  const [draft, set] = useDraft(slot.drafts, draftKeyOf(slot.item, stage), fresh);
  const change: typeof set = (next) => {
    if (saver.problem?.from === "form" && !saver.problem.stale) saver.clearProblem();
    set(next);
  };
  return [draft, change] as const;
}

/** 되돌려서 이 단계로 돌아왔으면 `find` 가 찾은 칸에 한 번 초점을 준다. 칸이 아직 없으면 그려진 뒤에 준다. */
export function useReturned(slot: Pick<SlotProps, "item" | "stage" | "drafts">, find: () => { focus: () => void } | null | undefined): void {
  useEffect(() => {
    const mark = returnKeyOf(slot.item, slot.stage);
    const place = slot.drafts.get(mark) ? find() : null;
    if (!place) return;
    slot.drafts.set(mark, undefined);
    place.focus();
  });
}

/**
 * 맨 아래 파란 단추를 올린다. 값이 그대로면 다시 올리지 않고, 누를 때는 늘 지금 그려진 것을 저장한다.
 * 돌려주는 값은 빠진 칸이 있는 채로 그 단추를 눌렀을 때의 까닭. 누르지 않았거나 까닭이 바뀌었으면 빈 글이다.
 */
export function useMain(onMain: (main: WorkMain | null) => void, main: WorkMain | null): string {
  const run = useRef<(() => void) | null>(null);
  useEffect(() => {
    run.current = main?.run ?? null;
  });
  const shown = main !== null;
  const { label = "", on = false, why = "", busy = false, quiet = false } = main ?? {};
  const [missed, setMissed] = useState("");
  useEffect(() => {
    onMain(shown ? { label, on, why, busy, quiet, run: () => run.current?.(), onMissed: () => setMissed(why) } : null);
  }, [onMain, shown, label, on, why, busy, quiet]);
  useEffect(() => () => onMain(null), [onMain]);
  useEffect(() => setMissed(""), [why]);
  return missed === why ? why : "";
}
