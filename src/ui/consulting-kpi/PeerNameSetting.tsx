"use client";

// 관리자 「설정」의 「다른 사람 이름」 — 동료 성과를 실명으로 볼지 별칭으로 볼지 고르면 바로 저장한다.
import { useEffect, useState } from "react";
import type { KpiPeerNames } from "../../serve/consulting-kpi/types";
import { buttonClass } from "../policy-deadline/classes";
import KpiPills from "./KpiPills";
import { failureOf, readPeerNames, savePeerNames } from "./kpi-api";
import { PEER_NAMES } from "./kpi-view";

export default function PeerNameSetting({ endpoint }: { endpoint: string }) {
  const [names, setNames] = useState<KpiPeerNames | null>(null);
  const [unread, setUnread] = useState(false);
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    readPeerNames(endpoint, controller.signal).then(
      (value) => setNames(value),
      () => {
        if (!controller.signal.aborted) setUnread(true);
      },
    );
    return () => controller.abort();
  }, [endpoint, round]);

  const save = async (next: KpiPeerNames) => {
    if (saving || next === names) return;
    setSaving(true);
    try {
      await savePeerNames(endpoint, next);
      setNames(next);
      setNote(PEER_NAMES.saved);
    } catch (error) {
      setNote(failureOf(error).message || PEER_NAMES.failed);
    } finally {
      setSaving(false);
    }
  };

  if (unread) {
    return (
      <span className="flex flex-wrap items-center justify-end gap-2 text-wedly-sub text-wedly-t2">
        지금 값을 읽지 못했습니다
        <button
          type="button"
          onClick={() => {
            setUnread(false);
            setRound((value) => value + 1);
          }}
          className={buttonClass("secondary", "sm")}
        >
          다시 불러오기
        </button>
      </span>
    );
  }
  if (!names) return <span className="text-wedly-sub text-wedly-t2">불러오는 중입니다</span>;
  return (
    <span className="grid justify-items-end gap-1">
      <KpiPills label="다른 사람 이름" variant="seg" options={PEER_NAMES.options} value={names} onChange={(next) => void save(next)} />
      <span role="status" className="break-keep text-wedly-hint text-wedly-t2">
        {note}
      </span>
    </span>
  );
}
