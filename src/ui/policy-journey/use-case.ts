"use client";
// 한 건의 읽기와 저장. 조각마다 다시 만들지 않도록 단계 하나가 이 훅 하나를 부르고 `ctx` 로 내려 준다.
import { useEffect, useRef, useState } from "react";
import type { JourneyView } from "../../serve/policy-journey/read";
import type { WorkCase } from "../../serve/policy-work/types";
import type { WorkMain } from "../policy-work/screen-types";
import { readJourney, WorkRequestError } from "../policy-work/work-api";
import { LATEST } from "../policy-work/work-drafts";
import { COPY } from "./copy";
import { saveSlot, type SlotAction } from "./journey-api";
import type { CaseCtx, CaseRead, JourneySlotProps, JourneyUrls, LastSave, SaveDone, SaveFrom, SaveProblem, Saver } from "./types";

/** 적던 글을 맡기는 열쇠. */
export const draftKeyOf = (item: Pick<WorkCase, "id">, stage: number, part = ""): string => `slot:${item.id}:${stage}${part && `:${part}`}`;
const savedKeyOf = (item: Pick<WorkCase, "id">): string => `slot-saved:${item.id}`;

interface Held {
  customerKey: string;
  status: CaseRead["status"];
  view: JourneyView | null;
}

/** 고객사 한 곳의 정책 줄. `version` 이 오르면 다시 읽고, 다시 읽는 동안과 실패했을 때는 보이던 것을 그대로 둔다. */
export function useCaseRead(url: string, item: Pick<WorkCase, "customerKey" | "bucketKey">, version: number): CaseRead {
  const { customerKey, bucketKey } = item;
  const [held, setHeld] = useState<Held>({ customerKey, status: "loading", view: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const keep = (previous: Held, next: Held): Held => (previous.customerKey === customerKey && previous.view && next.status !== "denied" ? previous : next);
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

/** 단계 조각 하나가 쓰는 읽기 · 저장 · 되돌리기. */
export function useCase(slot: JourneySlotProps, urls: JourneyUrls): CaseCtx {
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

  const save = (action: SlotAction | (() => Promise<SlotAction>), done: SaveDone): Promise<boolean> =>
    run(
      async () => {
        const body = typeof action === "function" ? await action() : action;
        const result = await saveSlot(urls.journey, { ...target, version }, body);
        const undone = body.action === "undo";
        // 되돌린 것은 서버가 다시 되돌려 주지 않는다.
        const eventId = undone ? undefined : result.eventIds?.[0];
        const last: LastSave | null =
          eventId && result.version !== undefined
            ? {
                body,
                stage: slot.stage,
                from: done.from ?? "form",
                eventId,
                version: result.version,
                draft: done.draftKey ? { key: done.draftKey, value: drafts.get(done.draftKey) } : null,
              }
            : null;
        drafts.set(savedKey, last ?? undefined);
        if (done.draftKey) drafts.set(done.draftKey, undefined);
        if (done.leaves) setLeftAt(item.version);
        settle(result.version);
        slot.onSaved(undone ? { text: named(done.text), undone } : { text: named(done.text), undo: last ? () => undoSave(last) : undefined });
      },
      (error) => setProblem(problemOf(error, done.from ?? "form", () => void save(action, done))),
    );

  function undoSave(last: LastSave): void {
    void run(
      async () => {
        const result = await saveSlot(urls.journey, { ...target, version: last.version }, { action: "undo", eventId: last.eventId });
        // 되돌리면 적던 글도 돌아온다. 그 뒤에 새로 적은 것은 덮지 않는다.
        if (last.draft && drafts.get(last.draft.key) === undefined) drafts.set(last.draft.key, last.draft.value);
        drafts.set(savedKey, undefined);
        setLeftAt(null);
        settle(result.version);
        slot.onSaved({ text: named(COPY.undone), undone: true });
      },
      (error) => {
        const failed = problemOf(error, last.from, () => undoSave(last));
        // 알림의 「되돌리기」는 다른 건으로 옮긴 뒤에도 눌린다. 그때는 이 조각이 없어 알림으로 알린다.
        if (mounted.current) setProblem(failed);
        else slot.onNotice?.({ text: failed.text, tone: "error" });
      },
    );
  }

  const latest = drafts.get<string>(LATEST);
  const kept = drafts.get<LastSave>(savedKey);
  const last = kept && kept.version === version && (latest === `case:${item.id}` || latest === `top:${item.id}`) ? kept : null;
  const saver: Saver = {
    busy,
    problem,
    // 목록이 새 판이 돼도 이 건의 줄을 다 읽기 전에는 끝난 줄을 그릴 수 없다.
    left: leftAt !== null && (leftAt === item.version || (read.row?.version ?? 0) < known),
    save,
    last,
    undo: () => {
      if (last) undoSave(last);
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

/** 빠진 칸이 있는 채로 눌렀다고 알려 주는 단추. 화면 틀이 모르면 부르지 않을 뿐이다. */
type MissableMain = WorkMain & { onMissed?: () => void };

/**
 * 맨 아래 파란 단추를 올린다. 값이 그대로면 다시 올리지 않고, 누를 때는 늘 지금 그려진 것을 저장한다.
 * 돌려주는 값은 빠진 칸이 있는 채로 그 단추를 눌렀는가. 다른 까닭으로 바뀌면 풀린다.
 */
export function useMain(onMain: (main: WorkMain | null) => void, main: WorkMain | null): boolean {
  const run = useRef<(() => void) | null>(null);
  useEffect(() => {
    run.current = main?.run ?? null;
  });
  const shown = main !== null;
  const { label = "", on = false, why = "", busy = false, quiet = false } = main ?? {};
  const [missed, setMissed] = useState("");
  useEffect(() => {
    const button: MissableMain = { label, on, why, busy, quiet, run: () => run.current?.(), onMissed: () => setMissed(why) };
    onMain(shown ? button : null);
  }, [onMain, shown, label, on, why, busy, quiet]);
  useEffect(() => () => onMain(null), [onMain]);
  useEffect(() => setMissed(""), [why]);
  return why !== "" && missed === why;
}
