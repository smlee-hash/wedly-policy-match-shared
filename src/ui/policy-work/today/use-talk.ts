// 가운데 카드가 여는 동안 읽는 것: 고객에게 전할 말, 신청 조건, 보내기가 켜졌는지.
// 못 읽어도 일은 할 수 있다. 말은 정해 둔 글을, 조건은 상자를 안 그리고, 보내기는 복사로 바꾼다.
import { useEffect, useMemo, useRef, useState } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import { readConds, readDutyScript, readJourney, readSendOn, type LostLetter, type PolicyConds, type SendOn } from "../work-api";
import { NO_PAST, plainTalk, type PastTalk, type Talk } from "./today-talk";

/** 고객에게 전할 말이 따로 없는 일. 신청과 결과는 알릴 글을 화면이 만든다. */
const NO_SCRIPT: ReadonlySet<string> = new Set(["apply", "review", "fill", "call_note", "deal", "plan", "owner", "link", "look_back"]);
/** 이 시간이 지나면 기다리지 않고 정해 둔 글을 보인다. */
const LONGEST = 5_000;
/** 금액을 적는 동안에는 글자마다 부르지 않는다. */
const PAUSE = 400;

export interface Script {
  talk: Talk;
  /** 처음 읽는 중. */
  reading: boolean;
  /** 금액을 고쳐 글을 다시 받는 중. 그동안에는 보내지 않는다. */
  fixing: boolean;
}

/** `hold` 는 청구할 금액을 아직 읽는 중이라는 뜻이다. 금액 없는 글을 먼저 받지 않는다. */
export function useScript(url: string | undefined, line: DutyLine, won: number | null, hold: boolean): Script {
  const base = useMemo(() => plainTalk(line), [line]);
  const [got, setGot] = useState<{ version: number; won: number | null; talk: Talk | null } | null>(null);
  const asked = useRef(false);
  const { id, version } = line;
  const reads = url !== undefined && !NO_SCRIPT.has(line.kind);
  const amount = line.kind === "invoice" ? won : null;
  useEffect(() => {
    if (!reads || hold) return;
    const stop = new AbortController();
    let late: ReturnType<typeof setTimeout> | undefined;
    const put = (talk: Talk | null): void => {
      if (stop.signal.aborted) return;
      clearTimeout(late);
      setGot({ version, won: amount, talk });
    };
    const start = setTimeout(
      () => {
        asked.current = true;
        late = setTimeout(() => {
          put(null);
          stop.abort();
        }, LONGEST);
        readDutyScript(url, id, amount, stop.signal).then(put, () => put(null));
      },
      asked.current ? PAUSE : 0,
    );
    return () => {
      clearTimeout(start);
      clearTimeout(late);
      stop.abort();
    };
  }, [reads, hold, url, id, version, amount]);
  if (!reads) return { talk: base, reading: false, fixing: false };
  const now = got?.version === version ? got : null;
  return { talk: now?.talk ?? base, reading: !now, fixing: !!now && now.won !== amount };
}

/** 전화하기 전에 볼 지난 통화와, 결과를 찾아볼 때 쓸 접수 번호. */
export function usePast(url: string | undefined, line: DutyLine): PastTalk {
  const [got, setGot] = useState<PastTalk>(NO_PAST);
  const { kind, version, customerKey, bucketKey } = line;
  const reads = url !== undefined && !!customerKey && (kind === "review" || !NO_SCRIPT.has(kind));
  useEffect(() => {
    if (!reads) return;
    const stop = new AbortController();
    readJourney(url, customerKey, stop.signal)
      .then(({ lastCalls = [], rows = [] }): PastTalk => {
        const row = bucketKey ? rows.find((one) => one.bucketKey === bucketKey) : undefined;
        return { call: lastCalls.find(({ result }) => result === "통화함") ?? lastCalls[0] ?? null, quote: row?.said?.quote ?? null, receiptNo: row?.outcome?.receiptNo ?? null, failed: false };
      })
      .catch((): PastTalk => ({ ...NO_PAST, failed: true }))
      .then((past) => !stop.signal.aborted && setGot(past));
    return () => stop.abort();
  }, [reads, url, version, customerKey, bucketKey]);
  return got;
}

/** 신청하는 일을 열 때만 읽는다. */
export function useConds(url: string | undefined, line: DutyLine): { conds: PolicyConds | null; reading: boolean } {
  const [got, setGot] = useState<{ conds: PolicyConds | null } | null>(null);
  const { customerKey, bucketKey } = line;
  const reads = url !== undefined && line.kind === "apply" && !!bucketKey;
  useEffect(() => {
    if (!reads || !bucketKey) return;
    const stop = new AbortController();
    readConds(url, { customerKey, bucketKey }, stop.signal).then(
      (conds) => !stop.signal.aborted && setGot({ conds }),
      () => !stop.signal.aborted && setGot({ conds: null }),
    );
    return () => stop.abort();
  }, [reads, url, customerKey, bucketKey]);
  return { conds: got?.conds ?? null, reading: reads && !got };
}

export interface SendDesk {
  /** 이 화면에서 바로 보낼 수 있다. */
  on: boolean;
  /** 곧바로 가지 않을 때만, 지금 누르면 가는 시각. */
  at: string | null;
  /** 앞서 보냈는데 가지 않은 글. */
  failed: readonly LostLetter[];
  /** 물어봤더니 이 화면에서는 보낼 수 없다. 아직 못 물어봤으면 거짓이다. */
  off: boolean;
  turnOff: () => void;
}

const NOTHING_LOST: readonly LostLetter[] = [];

/** 가는 시각은 오래 열어 두면 낡는다. `turn` 이 바뀌거나 화면으로 돌아오면 다시 읽는다. */
export function useSendOn(url: string | undefined, turn: string): SendDesk {
  const [got, setGot] = useState<SendOn | null>(null);
  const [back, setBack] = useState(0);
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && setBack((now) => now + 1);
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  useEffect(() => {
    if (url === undefined) return;
    const stop = new AbortController();
    readSendOn(url, stop.signal).then(
      (value) => !stop.signal.aborted && setGot(value),
      () => !stop.signal.aborted && setGot((now) => now ?? { on: false }),
    );
    return () => stop.abort();
  }, [url, turn, back]);
  const on = url !== undefined && got?.on === true;
  return {
    on,
    off: !on && (url === undefined || got !== null),
    at: got?.state === "scheduled" ? (got.at ?? null) : null,
    failed: got?.failed ?? NOTHING_LOST,
    turnOff: () => setGot((now) => ({ ...now, on: false })),
  };
}
