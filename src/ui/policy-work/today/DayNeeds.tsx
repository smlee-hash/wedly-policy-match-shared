"use client";

// 카드에 덧붙는 두 목록 — 이 통화에서 함께 부탁할 공통 서류, 대표님이 직접 하실 일. 이름을 줄이지 않고 모두 적는다.
import type { OwnerAct } from "../../../serve/policy-duty/owner-acts";
import type { NeedDoc } from "../../../serve/policy-duty/today-types";
import { Lead, Sheet } from "../kit";

const LIST = "mt-3 divide-y divide-separator-border border-t border-separator-border";
const NOTE = "mt-0.5 break-keep text-body-2-regular text-text-secondary";

/** 어느 지원을 신청해도 내는 서류. 전화로 할 말과 카톡 글에도 같은 이름이 적힌다. */
export function DayPapers({ papers = [] }: { papers?: readonly NeedDoc[] }) {
  if (papers.length === 0) return null;
  return (
    <Sheet>
      <Lead>이 통화에서 함께 부탁할 서류 {papers.length}가지</Lead>
      <p className={NOTE}>어느 지원을 신청해도 내는 서류입니다. 일을 시작할 때 미리 모두 받아 둡니다.</p>
      <ul aria-label="함께 부탁할 서류" className={LIST}>
        {papers.map(({ key, name, source, why }) => (
          <li key={key} className="py-2.5 last:pb-0">
            <p className="break-keep text-body-semibold text-text-primary">{name}</p>
            <p className={NOTE}>
              받는 곳: {source ?? "확인 필요"}
              {why && ` · ${why}`}
            </p>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** 담당자가 대신할 수 없는 일. 하는 차례대로 적는다. */
export function OwnerActs({ policy, acts }: { policy: string; acts: readonly OwnerAct[] }) {
  if (acts.length === 0) return null;
  return (
    <Sheet>
      <Lead>대표님이 직접 하실 일 {acts.length}가지</Lead>
      <p className={NOTE}>{policy} · 담당자가 대신할 수 없는 일이라 미리 말씀드립니다.</p>
      <dl aria-label="대표님이 직접 하실 일" className={LIST}>
        {acts.map(({ key, when, name }) => (
          <div key={key} className="grid gap-x-4 gap-y-0.5 py-2.5 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="break-keep text-body-regular text-text-secondary">{when}</dt>
            <dd className="break-keep text-body-medium text-text-primary">{name}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
