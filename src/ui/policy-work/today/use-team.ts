// 대표 · 팀장 화면이 따로 읽는 것과 누르는 것 — 받은 성공보수, 걸린 성공보수, 담당에게 알리기, 담당 정하기.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KpiFeeMonth, KpiPeerMetric, KpiResponse } from "../../../serve/consulting-kpi/types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { requestKpi } from "../../consulting-kpi/kpi-api";
import type { WorkView } from "../screen-types";
import { listName } from "./today-text";
import { nudgeOwner, readDutyStake, readNudgeOn, saveDuty, WorkRequestError, type DutyStake } from "../work-api";

/** 자료를 새로 읽을 때마다 함께 다시 읽는다. 못 읽으면 앞서 읽은 값을 지우고 null 로 둔다. */
function useRead<T>(url: string | undefined, read: (url: string, signal: AbortSignal) => Promise<T>, turn: unknown): { value: T | null; reading: boolean } {
  const [got, setGot] = useState<{ url: string; value: T | null } | null>(null);
  const how = useRef(read);
  useEffect(() => {
    if (url === undefined) return;
    const stop = new AbortController();
    how.current(url, stop.signal).then(
      (value) => !stop.signal.aborted && setGot({ url, value }),
      () => !stop.signal.aborted && setGot({ url, value: null }),
    );
    return () => stop.abort();
  }, [url, turn]);
  const own = got?.url === url ? got : null;
  // 다시 읽는 동안에는 앞서 읽은 값을 그대로 보인다.
  return { value: own?.value ?? null, reading: url !== undefined && own === null };
}

const readKpi = (url: string, signal: AbortSignal) => requestKpi<KpiResponse>(url, { signal, cache: "no-store" });

export interface TeamMoney {
  /** 이 앱이나 이 사람에게는 금액을 보이지 않는다. 읽지 못한 것과 다르다. */
  hidden: boolean;
  /** 입금 기록의 답이 아직 안 왔다. 읽지 못한 것과 다르다. */
  reading: boolean;
  /** 이번 달 받은 성공보수. null 이면 아직 모른다 — 0원과 다르다. */
  fees: NonNullable<KpiFeeMonth["admin"]> | null;
  /** 이름 → 성공보수 수령 비율. 이번 달 받은 돈이 아직 없을 때 성과를 견준다. 못 읽었으면 null. */
  rates: ReadonlyMap<string, KpiPeerMetric> | null;
  /** 고객마다 걸린 성공보수. null 이면 그 금액을 그리지 않는다. */
  stakes: DutyStake["customers"] | null;
}

export function useTeamMoney({ endpoints, data }: WorkView): TeamMoney {
  // 「성과」 탭에서 고른 기간과 상관없이 지금까지의 것으로 견준다.
  const { value: kpi, reading } = useRead(endpoints.kpi && `${endpoints.kpi.read}?period=all&group=all`, readKpi, data);
  const { value: stake } = useRead(endpoints.dutyStake, readDutyStake, data);
  const peers = kpi?.peers;
  const rates = useMemo(() => (peers ? new Map(peers.flatMap(({ label, metrics }) => (label && metrics.feeAll ? [[label, metrics.feeAll] as const] : []))) : null), [peers]);
  return { hidden: !endpoints.kpi || (kpi !== null && kpi.feeMonth === undefined), reading, fees: kpi?.feeMonth?.admin ?? null, rates, stakes: stake?.customers ?? null };
}

export interface Nudge {
  on: boolean;
  /** 이 할 일을 알릴 수 있는지. 꺼져 있거나 알릴 담당이 없으면 단추를 그리지 않는다. */
  can: (line: DutyLine) => boolean;
  told: ReadonlySet<string>;
  busy: string | null;
  tell: (line: DutyLine) => Promise<void>;
}

export function useNudge(view: WorkView): Nudge {
  const { endpoints, notify } = view;
  const url = endpoints.dutyNudge;
  const on = useRead(url, readNudgeOn, null).value?.on === true;
  const [told, setTold] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const tell = async (line: DutyLine) => {
    if (url === undefined || busy !== null) return;
    const done = () => setTold((now) => new Set([...now, line.id]));
    setBusy(line.id);
    try {
      await nudgeOwner(url, line.id);
      done();
      notify({ text: "담당에게 알렸어요", note: `${line.ownerName} 담당의 「오늘 할 일」에도 이 일이 있어요.` });
    } catch (error) {
      // 오늘 이미 알린 일이면 다시 누를 것이 없다.
      if (error instanceof WorkRequestError && error.code === "ALREADY") done();
      notify({ text: (error as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  return { on, can: (line) => on && !!line.ownerName, told, busy, tell };
}

export interface Assign {
  /** 고객 열쇠 → 방금 정한 줄과 담당, 그때 보던 자료. 그 자료에는 정하기 전 줄이 그대로 남아 있다. */
  done: ReadonlyMap<string, { line: DutyLine; name: string; from: WorkView["data"] }>;
  busy: string | null;
  give: (line: DutyLine, name: string) => Promise<void>;
}

export function useAssign(view: WorkView): Assign {
  const { data, endpoints, notify, reload } = view;
  const [done, setDone] = useState<Assign["done"]>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  // 알림의 「되돌리기」는 저장하던 때의 함수를 부르므로, 지금 저장 중인지는 ref 로 본다.
  const running = useRef<Promise<void> | null>(null);
  const save = async (line: DutyLine, run: () => Promise<void>) => {
    setBusy(line.id);
    running.current = run();
    try {
      await running.current;
    } catch (error) {
      return notify({ text: (error as Error).message, tone: "error" });
    } finally {
      running.current = null;
      setBusy(null);
    }
    // 새로 읽는 동안에도 「되돌리기」와 다른 고객의 담당 정하기는 눌린다. 정한 고객의 줄은 `from` 으로 가려 둔다.
    await reload();
  };
  const give = async (line: DutyLine, name: string) => {
    const url = endpoints.duty;
    if (url === undefined || running.current) return;
    const undo = async () => {
      // 누르면 알림이 닫히므로, 다른 고객을 저장하는 중이면 그것이 끝난 뒤에 되돌린다.
      while (running.current) await running.current.catch(() => {});
      await save(line, async () => {
        await saveDuty(url, line, { action: "undo", values: {} });
        setDone((now) => new Map([...now].filter(([key]) => key !== line.customerKey)));
        notify({ text: "담당 정한 것을 되돌렸어요", note: listName(line) });
      });
    };
    await save(line, async () => {
      await saveDuty(url, line, { action: "save", values: { owner: name } });
      setDone((now) => new Map([...now, [line.customerKey, { line, name, from: data }]]));
      notify({ text: "담당을 정했어요", note: `${listName(line)} · ${name}`, undo: () => void undo() });
    });
  };
  return { done, busy, give };
}
