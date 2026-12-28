"use client";

// 담당자가 기관에서 들은 날짜를 적는 칸. 적어 둔 날이 있으면 보여 주고, 「고치기」를 눌러야 칸을 연다.
import { useRef, useState } from "react";
import { Button } from "@wedly/ui-shared/design/button";
import { InputBase, Label, TextField } from "@wedly/ui-shared/design/input";
import { toast } from "@wedly/ui-shared/design/toast";
import { isValidDate } from "../../../customer-outcome/judgment";
import { dayText, Sheet, SIDE_BUTTON } from "../kit";
import type { Day } from "./guide-types";

export function DayNote({ label, day, onSave }: { label: string; day: Day | null; onSave: (day: Day) => Promise<unknown> }) {
  /** 적던 값. 고치는 중이 아니면 null. */
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 다시 그리기 전에 한 번 더 눌러도 두 번 보내지 않는다.
  const busy = useRef(false);

  async function save() {
    if (busy.current || !isValidDate(draft)) return;
    busy.current = true;
    setSaving(true);
    try {
      await onSave(draft);
      setDraft(null);
      toast.success("날짜를 적었습니다.");
    } catch {
      toast.error("날짜를 적지 못했습니다. 다시 눌러 주세요.");
    }
    busy.current = false;
    setSaving(false);
  }

  return (
    <Sheet>
      {day !== null && draft === null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="break-keep text-body-regular tabular-nums text-text-primary">{`${label} ${dayText(day)}`}</p>
          <Button size="small" variant="secondary" onClick={() => setDraft(day)} className={SIDE_BUTTON}>
            고치기
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <TextField value={draft ?? ""} onChange={setDraft} isDisabled={saving} className="sm:w-48" fieldClassName="max-sm:min-h-10">
            <Label>{label}</Label>
            <InputBase type="date" />
          </TextField>
          <Button size="small" disabled={saving || !isValidDate(draft)} onClick={() => void save()} className={SIDE_BUTTON}>
            {saving ? "저장하는 중" : "적어 두기"}
          </Button>
          {day !== null && (
            <Button size="small" variant="ghost" disabled={saving} onClick={() => setDraft(null)} className={SIDE_BUTTON}>
              그만두기
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}
