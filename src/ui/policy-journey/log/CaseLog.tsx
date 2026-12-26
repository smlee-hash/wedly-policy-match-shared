"use client";
import { useState } from "react";
import type { SlotProps } from "../../policy-work/screen-types";
import { Fold } from "../../policy-work/case/Fold";
import type { JourneyUrls } from "../types";
import { headText, logEntries } from "./entries";
import { LogBody } from "./LogBody";
import { useLog } from "./use-log";

/** 「이 건의 기록」. 접힌 줄에 건수와 마지막 날을 보이려고 접혀 있어도 읽는다. */
export function CaseLog({ slot, urls }: { slot: SlotProps; urls: JourneyUrls }) {
  const log = useLog(slot, urls);
  const [open, setOpen] = useState(false);
  const entries = log.history.data && logEntries(log.history.data.lines);
  return (
    <Fold title={headText(entries)} open={open} onToggle={() => setOpen(!open)} keep>
      <LogBody log={log} entries={entries} today={slot.today} />
    </Fold>
  );
}
