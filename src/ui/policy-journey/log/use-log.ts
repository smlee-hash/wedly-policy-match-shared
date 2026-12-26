"use client";
// 기록 조각의 읽기와 저장 — 붙이기 · 떼기 · 되돌리기와 그 뒤에 초점이 갈 곳.
import { useEffect, useId, useRef, useState } from "react";
import type { SlotProps } from "../../policy-work/screen-types";
import { COPY } from "../copy";
import type { JourneyUrls } from "../types";
import { useCase } from "../use-case";
import type { suggestedRows } from "./entries";
import { LOG_COPY } from "./log-copy";
import { useHistory } from "./use-history";

export type Suggestion = ReturnType<typeof suggestedRows>[number];
/** 붙인 뒤의 줄에서 누른 것. */
export const LINKED = "linked";

export function useLog(slot: SlotProps, urls: JourneyUrls) {
  const prefix = useId();
  const ids = { body: `${prefix}-body`, list: `${prefix}-list`, linked: `${prefix}-linked`, link: (key: string) => `${prefix}-link-${key}` };
  const [saves, setSaves] = useState(0);
  const [attached, setAttached] = useState<Suggestion | null>(null);
  const [pressed, setPressed] = useState("");
  const [focusOn, setFocusOn] = useState<string | null>(null);
  // 저장에 성공한 다음에 할 일. 「다시 저장」으로 성공해도 한다.
  const after = useRef<(() => void) | null>(null);

  const { saver, read } = useCase(
    {
      ...slot,
      onSaved: (saved) => {
        setSaves((count) => count + 1);
        const sent = after.current;
        after.current = null;
        if (sent) sent();
        // 저장기나 알림의 「되돌리기」로 붙인 것을 되돌렸다.
        else if (saved.undone) setAttached(null);
        slot.onSaved(saved);
      },
    },
    urls,
  );
  // 붙이기 · 떼기는 판이 오르지 않을 수 있어 저장한 횟수도 함께 본다.
  const history = useHistory(urls.journey, slot.item, `${Math.max(slot.item.version, read.row?.version ?? 0)}:${saves}`);

  // 갈 자리가 아직 없으면(다시 읽는 중) 그려진 뒤에 옮긴다.
  useEffect(() => {
    const target = focusOn ? document.getElementById(focusOn) : null;
    if (!target) return;
    target.focus();
    setFocusOn(null);
  });

  const link = (row: Suggestion) => {
    setPressed(row.key);
    after.current = () => {
      setAttached(row);
      setFocusOn(ids.linked);
    };
    void saver.save({ action: "link", sourceKind: row.sourceKind, sourceId: row.sourceId }, { text: LOG_COPY.linkSaved, from: "band" });
  };

  const unlink = (row: Suggestion) => {
    setPressed(LINKED);
    after.current = () => {
      setAttached(null);
      setFocusOn(ids.link(row.key));
    };
    void saver.save({ action: "unlink", sourceKind: row.sourceKind, sourceId: row.sourceId }, { text: LOG_COPY.unlinkSaved, from: "band" });
  };

  const undo = (eventId: string) => {
    setPressed(eventId);
    if (saver.last?.eventId === eventId) {
      // 저장기의 되돌리기는 적던 글도 돌려놓는다.
      saver.undo();
      setFocusOn(ids.list);
      return;
    }
    after.current = () => setFocusOn(ids.list);
    void saver.save({ action: "undo", eventId }, { text: COPY.undone, from: "band" });
  };

  const reload = () => {
    history.reload();
    setFocusOn(ids.body);
  };

  return { ids, saver, history, attached, pressed, link, unlink, undo, reload, focus: setFocusOn };
}

export type Log = ReturnType<typeof useLog>;
