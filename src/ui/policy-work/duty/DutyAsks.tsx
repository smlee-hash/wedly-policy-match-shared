// 고객에게 받을 것. 서류가 있는 것만 파일을 올리고, 말로 답하는 것은 이름만 보인다.
import type { DutyAsk } from "../../../serve/policy-work/duty";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import { buttonClass } from "../../policy-deadline/classes";
import { Tag } from "../WorkBits";

export function DutyAsks({ asks, onFile }: { asks: readonly DutyAsk[]; onFile: (() => void) | null }) {
  return (
    <section aria-label="받을 자료" className="grid gap-2">
      <h4 className="text-wedly-sub font-semibold text-wedly-t1">받을 자료 {asks.length}개</h4>
      <ul className="grid">
        {asks.map((ask) => {
          const name = ask.doc || ask.label;
          const waiting = ask.policyCount > 1 ? `정책 ${ask.policyCount}건이 이 자료를 기다립니다` : "";
          const line = [ask.ask && `물어볼 말: ${ask.ask}`, waiting].filter(Boolean).join(" · ");
          return (
            <li key={ask.factKey} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-wedly-bg-gray py-2 first:border-t-0">
              <div className="min-w-0">
                <p className="break-keep text-wedly-sub font-semibold text-wedly-t1">{name}</p>
                {ask.label !== name && <p className="break-keep text-wedly-sub text-wedly-t2">{ask.label}</p>}
                {line && <p className="break-keep text-wedly-hint text-wedly-t2">{line}</p>}
              </div>
              {ask.got ? (
                <Tag tone="green">받음</Tag>
              ) : (
                ask.doc &&
                onFile && (
                  <button type="button" aria-label={`${name} 파일 올리기`} onClick={onFile} className={buttonClass("secondary", "sm", TOUCH)}>
                    파일 올리기
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
