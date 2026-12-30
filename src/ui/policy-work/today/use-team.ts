// 대표 · 팀장 화면이 따로 읽는 것과 누르는 것 — 받은 성공보수, 걸린 성공보수, 담당에게 알리기, 담당 정하기.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KpiFeeMonth, KpiPeerMetric, KpiResponse } from "../../../serve/consulting-kpi/types";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { requestKpi } from "../../consulting-kpi/kpi-api";
import type { WorkView } from "../screen-types";
import { listName } from "./today-text";
import { nudgeOwner, readDutyStake, readNudgeOn, saveDuty, WorkRequestError, type DutyStake } from "../work-api";

/** 자료를 새로 읽을 때마다 함께 다시 읽는다. 못 읽으면 앞서 읽은 값을 지우고 null 로 둔다. */
function useRead<T>(url: string | undefined, read: (url: string, signal: AbortSignal) => Promise<T>, turn: unknown): T | null {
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
  return got && got.url === url ? got.value : null;
}

const readKpi = (url: string, signal: AbortSignal) => requestKpi<KpiResponse>(url, { signal, cache: "no-store" });

export interface TeamMoney {
  /** 이 앱이나 이 사람에게는 금액을 보이지 않는다. 읽지 못한 것과 다르다. */
  hidden: boolean;
  /** 이번 달 받은 성공보수. null 이면 아직 모른다 — 0원과 다르다. */
  fees: NonNullable<KpiFeeMonth["admin"]> | null;
  /** 이름 → 성공보수 수령 비율. 이번 달 받은 돈이 아직 없을 때 성과를 견준다. 못 읽었으면 null. */
  rates: ReadonlyMap<string, KpiPeerMetric> | null;
  /** 고객마다 걸린 성공보수. null 이면 그 금액을 그리지 않는다. */
  stakes: DutyStake["customers"] | null;
}

export function useTeamMoney({ endpoints, data }: WorkView): TeamMoney {
  // 「성과」 탭에서 고른 기간과 상관없이 지금까지의 것으로 견준다.
  const kpi = useRead(endpoints.kpi && `${endpoints.kpi.read}?period=all&group=all`, readKpi, data);
  const stake = useRead(endpoints.dutyStake, readDutyStake, data);
  const peers = kpi?.peers;
  const rates = useMemo(() => (peers ? new Map(peers.flatMap(({ label, metrics }) => (label && metrics.feeAll ? [[label, metrics.feeAll] as const] : []))) : null), [peers]);
  return { hidden: !endpoints.kpi || (kpi !== null && kpi.feeMonth === undefined), fees: kpi?.feeMonth?.admin ?? null, rates, stakes: stake?.customers ?? null };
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
  const on = useRead(url, readNudgeOn, null)?.on === true;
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
  /** 고객 열쇠 → 방금 정한 담당. 새로 읽기 전까지 체크로 보인다. */
  done: ReadonlyMap<string, string>;
  busy: string | null;
  give: (line: DutyLine, name: string) => Promise<void>;
}

export function useAssign(view: WorkView): Assign {
  const { endpoints, notify, reload } = view;
  const [done, setDone] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const give = async (line: DutyLine, name: string) => {
    if (endpoints.duty === undefined || busy !== null) return;
    setBusy(line.id);
    try {
      await saveDuty(endpoints.duty, line, { action: "save", values: { owner: name } });
      setDone((now) => new Map([...now, [line.customerKey, name]]));
      notify({ text: "담당을 정했어요", note: `${listName(line)} · ${name}` });
      await reload();
    } catch (error) {
      notify({ text: (error as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  return { done, busy, give };
}
