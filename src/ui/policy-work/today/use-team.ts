// 대표 · 팀장 화면이 따로 읽는 것과 누르는 것 — 받은 성공보수, 걸린 성공보수, 담당에게 알리기, 담당 정하기.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KpiFeeMonth, KpiPeerMetric, KpiResponse } from "../../../serve/consulting-kpi/types";
import { inSide } from "../../../serve/policy-work/side";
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

export type TeamFees = Omit<NonNullable<KpiFeeMonth["admin"]>, "total" | "sides"> & { total: number | null };

export interface TeamMoney {
  /** 이 앱이나 이 사람에게는 금액을 보이지 않는다. 읽지 못한 것과 다르다. */
  hidden: boolean;
  /** 입금 기록의 답이 아직 안 왔다. 읽지 못한 것과 다르다. */
  reading: boolean;
  /** 이번 달 받은 성공보수. null 이면 아직 모른다 — 0원과 다르다. 소속별 합계만 아직 안 모였으면 `total` 이 null 이다. */
  fees: TeamFees | null;
  /** 이름 → 성공보수 수령 비율. 이번 달 받은 돈이 아직 없을 때 성과를 견준다. 못 읽었으면 null. */
  rates: ReadonlyMap<string, KpiPeerMetric> | null;
  /** 고객마다 걸린 성공보수. null 이면 그 금액을 그리지 않는다. */
  stakes: DutyStake["customers"] | null;
}

export function useTeamMoney({ endpoints, data, state }: WorkView): TeamMoney {
  // 「성과」 탭에서 고른 기간과 상관없이 지금까지의 것으로 견준다.
  // 소속을 바꾸면 자료 묶음만 새로 만들어지므로, 다시 읽는 열쇠는 읽은 시각이다.
  const { value: kpi, reading } = useRead(endpoints.kpi && `${endpoints.kpi.read}?period=all&group=all`, readKpi, data.readAt);
  const { value: stake } = useRead(endpoints.dutyStake, readDutyStake, data.readAt);
  const admin = kpi?.feeMonth?.admin ?? null;
  const side = state.owner ? "all" : state.side;
  const fees = useMemo((): TeamFees | null => {
    if (!admin) return null;
    const { total, undated, rows, sides } = admin;
    if (side === "all") return { total, undated, rows };
    // 줄을 더하면 담당이 둘인 고객의 돈이 두 번 든다. 합계는 서버가 고객마다 한 번씩 센 것만 쓴다.
    return { total: sides?.[side].amount ?? null, undated: sides?.[side].undated ?? 0, rows: rows.filter((row) => inSide(side, row.name)) };
  }, [admin, side]);
  const peers = kpi?.peers;
  const rates = useMemo(() => (peers ? new Map(peers.flatMap(({ label, metrics }) => (label && metrics.feeAll ? [[label, metrics.feeAll] as const] : []))) : null), [peers]);
  return { hidden: !endpoints.kpi || (kpi !== null && kpi.feeMonth === undefined), reading, fees, rates, stakes: stake?.customers ?? null };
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

/** 방금 담당을 정한 고객. 되돌렸으면 `name` 이 null 이다. */
interface Given {
  line: DutyLine;
  name: string | null;
  /** 저장한 뒤 이 고객을 다시 읽는 중이다. 그동안 오는 다른 답에는 이 고객의 새 담당이 없을 수 있다. */
  reading: boolean;
}

export interface Assign {
  /** 담당을 골라야 하는 고객. */
  left: DutyLine[];
  /** 방금 정한 고객과 담당. */
  given: { line: DutyLine; name: string }[];
  busy: string | null;
  give: (line: DutyLine, name: string) => Promise<void>;
}

/** `lines` 는 지금 자료에서 담당이 없는 고객이다. */
export function useAssign(view: WorkView, lines: readonly DutyLine[]): Assign {
  const { data, endpoints, notify, reload } = view;
  const [done, setDone] = useState<ReadonlyMap<string, Given>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const isIn = (key: string): boolean => lines.some((line) => line.customerKey === key);
  // 다시 읽은 자료에도 나온 고객은 담당이 또 빠진 것이다. 앞서 정한 이름은 새 자료가 올 때만 잊는다.
  const [read, setRead] = useState(data);
  if (read !== data) {
    setRead(data);
    setDone(new Map([...done].filter(([key, { name, reading }]) => reading || (name !== null && !isIn(key)))));
  }
  const latest = useRef({ data, isIn });
  useEffect(() => {
    latest.current = { data, isIn };
  });
  // 알림의 「되돌리기」는 저장하던 때의 함수를 부르므로, 지금 저장 중인지는 ref 로 본다.
  const running = useRef<Promise<unknown> | null>(null);
  const save = async (line: DutyLine, name: string | null, post: () => Promise<unknown>, tell: () => void) => {
    const key = line.customerKey;
    const before = latest.current.data;
    setBusy(line.id);
    running.current = post();
    try {
      await running.current;
    } catch (error) {
      return notify({ text: (error as Error).message, tone: "error" });
    } finally {
      running.current = null;
      setBusy(null);
    }
    const mine: Given = { line, name, reading: true };
    setDone((now) => new Map([...now, [key, mine]]));
    tell();
    // 새로 읽는 동안에도 「되돌리기」와 다른 고객의 담당 정하기는 눌린다.
    await reload(key);
    const { data: after, isIn: still } = latest.current;
    setDone((now) => {
      // 그사이 되돌렸거나 다시 정했으면 나중 것이 맡는다.
      if (now.get(key) !== mine) return now;
      const next = new Map(now);
      if (after !== before && (name === null || still(key))) next.delete(key);
      else next.set(key, { ...mine, reading: false });
      return next;
    });
  };
  const give = async (line: DutyLine, name: string) => {
    const url = endpoints.duty;
    if (url === undefined || running.current) return;
    const undo = async () => {
      // 누르면 알림이 닫히므로, 다른 고객을 저장하는 중이면 그것이 끝난 뒤에 되돌린다.
      while (running.current) await running.current.catch(() => {});
      await save(line, null, () => saveDuty(url, line, { action: "undo", values: {} }), () =>
        notify({ text: "담당 정한 것을 되돌렸어요", note: listName(line) }),
      );
    };
    await save(line, name, () => saveDuty(url, line, { action: "save", values: { owner: name } }), () =>
      notify({ text: "담당을 정했어요", note: `${listName(line)} · ${name}`, undo: () => void undo() }),
    );
  };
  const marked = [...done.values()];
  return {
    left: [...lines.filter((line) => !done.get(line.customerKey)?.name), ...marked.flatMap(({ line, name }) => (name === null && !isIn(line.customerKey) ? [line] : []))],
    given: marked.flatMap(({ line, name }) => (name === null ? [] : [{ line, name }])),
    busy,
    give,
  };
}
