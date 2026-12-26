"use client";

// 신청하기 전에 보는 조건 — AI가 고객 자료로 확인한 것과, 아직 확인한 것이 아닌 것을 나눠 보인다.
import type { PolicyConds } from "../work-api";
import { Check, Fold } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";

const WHO = { plan: "신청하면서 맞출 것", agency: "기관이 심사에서 정할 것" } as const;

function headOf({ fit, allRead, conds }: PolicyConds): { good: boolean; text: string } {
  const off = conds.filter(({ ok }) => !ok).length;
  // 안 맞는 정책도 조건은 다 확인했을 수 있다. 안 맞는 것부터 말한다.
  if (off > 0) return { good: false, text: `맞지 않는 조건이 ${off}개 있어요. 신청하기 전에 팀장에게 물어보세요.` };
  if (!allRead) return { good: false, text: `AI가 조건 ${conds.length}개를 확인했어요. 아직 확인하지 못한 조건이 있어요.` };
  return { good: true, text: `AI가 조건 ${conds.length}개를 모두 확인했어요.${fit === "can-apply" ? " 신청할 수 있어요." : ""}` };
}

export function CondsBox({ conds }: { conds: PolicyConds }) {
  const { good, text } = headOf(conds);
  const later = conds.assumed ?? [];
  return (
    <section aria-label="신청 조건" className={`mt-4 rounded-wedly-inner border bg-white px-4 py-3 ${good ? "border-wedly-bd-green" : "border-wedly-bd"}`}>
      <p className="flex items-start gap-2.5 text-wedly-sub font-semibold text-wedly-t1">
        {good ? (
          <Check on className="size-[22px]" />
        ) : (
          <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-wedly-bg-yellow text-wedly-t1">
            <TodayIcon name="warn" size={14} />
          </span>
        )}
        <span className="min-w-0 break-keep pt-0.5">{text}</span>
      </p>
      <Fold title="확인한 조건 보기">
        <ul className="pt-1">
          {/* 안 맞는 조건을 먼저 보인다. */}
          {[...conds.conds].sort((a, b) => Number(a.ok) - Number(b.ok)).map((one, at) => (
            <li key={at} className="flex items-start gap-2 border-b border-wedly-bd/60 py-1.5 text-wedly-sub text-wedly-t1 last:border-b-0">
              <span className={`w-16 shrink-0 font-semibold ${one.ok ? "text-wedly-green-ink" : "text-wedly-red-ink"}`}>{one.ok ? "맞음" : "맞지 않음"}</span>
              <span className="min-w-0 flex-1 break-keep [overflow-wrap:anywhere]">{one.text}</span>
            </li>
          ))}
        </ul>
        {(["plan", "agency"] as const).map((by) => {
          const rows = later.filter((one) => one.by === by);
          return rows.length === 0 ? null : (
            <div key={by} className="mt-2">
              <p className="text-wedly-tablehead font-semibold text-wedly-t2">{WHO[by]}</p>
              <ul>
                {rows.map((one, at) => (
                  <li key={at} className="break-keep py-1 text-wedly-sub text-wedly-t1 [overflow-wrap:anywhere]">
                    {[one.label, one.text].filter(Boolean).join(" — ")}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </Fold>
    </section>
  );
}
