"use client";
// 결과를 고른 뒤의 칸. 저장과 통신을 모른다 — 다른 화면이 같은 칸을 쓴다.
import { useEffect, useState } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { categoryLabel, detailsOf, FAILURE_GROUPS, failureGroupOf } from "../../../customer-outcome/failure";
import { DISMISS_REASONS } from "../../../serve/policy-deadline/types";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import type { ResultDraft } from "../drafts";
import { DayField, Field, FilePick, INPUT, lackOf, Pills, TextField } from "../parts";
import { DATE_LABEL, OTHER_REASON, type ResultCheck } from "./result-check";

// 첫째(「고객이 따로 신청함」)는 우리가 신청한 뒤라 맞지 않는다.
const DROP_REASONS = DISMISS_REASONS.slice(1).map((name) => ({ key: name, name }));
const GROUPS = FAILURE_GROUPS.map(({ key, label }) => ({ key, name: label }));

export function ResultFields({
  draft,
  onChange,
  empty,
  missed = "",
  today,
  upload,
  focusAt = 0,
  askDay = true,
}: {
  draft: ResultDraft;
  onChange: (next: ResultDraft | ((now: ResultDraft) => ResultDraft)) => void;
  empty: ResultCheck["empty"];
  /** 흐린 저장 단추를 눌러 봤으면 빠진 까닭. 빠진 칸에 테두리를 보이고 화면 낭독기가 읽는다. */
  missed?: string;
  today: string;
  /** 이미 올라간 파일을 여는 주소의 앞부분. */
  upload: string;
  /** 오를 때마다 날짜 칸으로 초점을 옮긴다. */
  focusAt?: number;
  /** 탈락한 날이 이미 적힌 건에 까닭만 물을 때 false. */
  askDay?: boolean;
}) {
  // 「기타」를 방금 눌렀을 때만 적는 칸으로 초점을 옮긴다.
  const [askedOther, setAskedOther] = useState(false);
  useEffect(() => {
    if (askedOther) setAskedOther(false);
  }, [askedOther]);
  const { result, category, dropWhy } = draft;
  if (result === null) return null;
  const group = category && failureGroupOf(category);
  const details = group ? detailsOf(group) : [];
  const set = (over: Partial<ResultDraft>) => onChange((now) => ({ ...now, ...over }));

  return (
    <>
      {result === "rejected" && (
        <div className="grid min-w-0 gap-2">
          <Pills
            label="탈락한 이유"
            caption="탈락한 이유 *"
            options={GROUPS}
            on={(key) => key === group}
            empty={lackOf(empty === "reason", missed)}
            onPick={(key) => set({ category: key === group ? category : key })}
          />
          {group && details.length > 0 && (
            <Pills
              label="자세한 이유"
              options={details.map((key) => ({ key, name: categoryLabel(key) }))}
              on={(key) => key === category}
              onPick={(key) => set({ category: key === category ? group : key })}
            />
          )}
        </div>
      )}
      {result === "dropped" && (
        <Pills
          label="포기한 이유"
          caption="포기한 이유 (선택)"
          options={DROP_REASONS}
          on={(key) => key === dropWhy}
          onPick={(key) => {
            const next = key === dropWhy ? "" : key;
            setAskedOther(next === OTHER_REASON);
            set({ dropWhy: next });
          }}
        />
      )}
      {result === "dropped" && dropWhy === OTHER_REASON && (
        <TextField label="어떤 이유인가요? (선택)" value={draft.dropMemo} max={500} focusHere={askedOther} onChange={(dropMemo) => set({ dropMemo })} />
      )}
      {askDay && (
        <div className="flex flex-wrap items-start gap-3">
          <DayField
            label={`${DATE_LABEL[result]} *`}
            hint={result === "dropped" ? "오늘로 넣었습니다. 다르면 바꿔 주세요." : "오늘로 넣었습니다. 통보서에 적힌 날과 다르면 바꿔 주세요."}
            value={draft.day ?? today}
            max={today}
            empty={lackOf(empty === "day", missed)}
            focusAt={focusAt}
            onChange={(day) => set({ day })}
          />
          {result === "approved" && (
            <Field label="받는 금액 (선택)" empty={lackOf(empty === "amount", missed)}>
              {(ids) => (
                <input
                  {...ids}
                  type="text"
                  inputMode="numeric"
                  placeholder="원 단위 숫자"
                  value={draft.amount}
                  onChange={(event) => set({ amount: event.target.value })}
                  className={cn(INPUT, TOUCH)}
                />
              )}
            </Field>
          )}
        </div>
      )}
      {result === "approved" && <FilePick label="승인서나 선정 통보서 (선택)" picked={draft.file} upload={upload} onPick={(file) => set({ file })} />}
      {result === "rejected" && (
        <TextField label="기관이 말한 내용 (선택)" value={draft.said} max={500} placeholder="들은 그대로 적어 주세요" onChange={(said) => set({ said })} />
      )}
    </>
  );
}
