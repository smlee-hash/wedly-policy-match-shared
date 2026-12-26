"use client";
// 신청을 남기는 칸. 다른 화면도 같은 칸을 쓰도록 저장과 읽기는 모른다.
import { cn } from "@wedly/ui-shared/ui/cn";
import { KIND_LABEL, OUTCOME_KINDS, type OutcomeKind } from "../../../customer-outcome/judgment";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import type { PickedFile } from "../journey-api";
import { DayField, Field, FilePick, INPUT, lackOf, lackProps, TextField } from "../parts";
import type { ApplyMissing } from "./apply-check";

const RECEIPT_NO_MAX = 100;

export interface ApplyValue {
  file: PickedFile | null;
  receiptNo: string;
  /** 신청한 날. 미리 채운 날까지 넣어 받는다. */
  day: string;
  kind: OutcomeKind | null;
}

export function ApplyFields({
  value,
  onChange,
  empty,
  missed = false,
  upload,
  today,
  dayHint,
  askKind,
}: {
  value: ApplyValue;
  onChange: (patch: Partial<ApplyValue>) => void;
  /** 빠진 칸. 흐린 저장 단추를 누를 때 이 칸으로 간다. */
  empty: ApplyMissing | null;
  /** 그 단추를 눌러 봤는가. 빠진 칸에 테두리를 보인다. */
  missed?: boolean;
  /** 이미 올라간 파일을 여는 주소의 앞부분. */
  upload: string;
  today: string;
  dayHint: string;
  askKind: boolean;
}) {
  const lack = (field: ApplyMissing) => lackOf(empty === field, missed);
  return (
    <div className="grid min-w-0 gap-4">
      <FilePick label="접수증" picked={value.file} upload={upload} empty={lack("file")} onPick={(file) => onChange({ file })} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <TextField
            label="접수 번호"
            hint="접수증 파일이 없으면 번호를 적어 주세요."
            value={value.receiptNo}
            max={RECEIPT_NO_MAX}
            rows={1}
            onChange={(receiptNo) => onChange({ receiptNo })}
          />
        </div>
        <DayField label="신청한 날 *" hint={dayHint} value={value.day} max={today} empty={lack("day")} onChange={(day) => onChange({ day })} />
        {askKind && (
          <Field label="정책 종류 *">
            {(ids) => (
              <select
                {...ids}
                value={value.kind ?? ""}
                {...lackProps(lack("kind"))}
                onChange={(event) => onChange({ kind: OUTCOME_KINDS.find((kind) => kind === event.target.value) ?? null })}
                className={cn(INPUT, "w-auto", TOUCH)}
              >
                <option value="">고르세요</option>
                {OUTCOME_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_LABEL[kind]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </div>
    </div>
  );
}
