"use client";

// 지금 할 일 카드 — 고객 머리말, 고객 단계, 지난번 이야기, 일의 본문, 신청할 수 있는 정책, 나눈 이야기를 차례로 담는다.
import { Fragment, type ReactNode } from "react";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { CUSTOMER_STAGES } from "../../../serve/policy-duty/today-types";
import { KindTile, LastTalk, Sheet, Stages, Talks } from "../kit";
import type { DayHead } from "./day-types";
import { OwnerActs } from "./DayNeeds";

const PILL = { now: "blue", late: "rose", soon: "yellow", plain: "neutral", new: "blue" } as const;

/** 이야기를 읽는 동안의 칸. 아직 모르는 것을 「이야기 없음」으로 보이지 않는다. */
function TalkWait({ promise }: { promise: string | null }) {
  return (
    <Sheet>
      <dl className={cx("grid gap-x-8 gap-y-3", promise && "sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
        <div className="min-w-0">
          <dt className="text-body-2-regular text-text-secondary">지난번 이야기</dt>
          <dd className="mt-1 break-keep text-body-regular text-text-secondary">
            <span role="status">불러오는 중입니다.</span>
          </dd>
        </div>
        {promise && (
          <div className="min-w-0">
            <dt className="text-body-2-regular text-text-secondary">고객과 한 약속</dt>
            <dd className="mt-1 break-keep text-body-semibold text-text-primary">{promise}</dd>
          </div>
        )}
      </dl>
    </Sheet>
  );
}

export interface DayCardProps {
  head: DayHead;
  /** 한국 날짜 `YYYY-MM-DD`. */
  today: string;
  /** 본문이 여덟 단계 지도를 직접 그리는 일. 그때는 고객 단계를 그리지 않는다. */
  road?: boolean;
  /** 같은 고객의 다른 열린 할 일 전환 줄. */
  siblings?: ReactNode;
  /** 일의 본문. */
  children: ReactNode;
  /** 이 고객이 신청할 수 있는 정책 자리 — 정책 중심으로 첫 화면 상단에 배치한다. */
  policies: ReactNode;
}

export function DayCard({ head, today, road = false, siblings, children, policies }: DayCardProps) {
  // 직원 수는 기업상태표 인터뷰에서 묻는다. 그 단계를 지나기 전에는 받은 값이 있어도 적지 않는다.
  const people = head.stage === "assigned" || head.stage === "interview" ? null : head.people;
  return (
    <div id="job" className="flex min-w-0 flex-col gap-4 lg:gap-5">
      <article aria-label="지금 할 일" className="flex min-w-0 flex-col gap-2.5 rounded-2-5xl border border-border-card bg-background-secondary-default p-2.5">
        <header className="px-1.5 pb-1 pt-1.5">
          <div className="flex items-start gap-3">
            <KindTile kind={head.kind} big />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap gap-x-2 text-body-medium text-text-secondary">
                <span className="text-body-semibold text-text-primary">{head.name}</span>
                {(head.field || people !== null) && (
                  <span>
                    {head.field}
                    {people !== null && (
                      <>
                        {head.field && ", "}직원 <span className="tabular-nums">{people}명</span>
                      </>
                    )}
                  </span>
                )}
              </p>
              <h2 className="mt-0.5 break-keep text-title-1-semibold tracking-tight text-text-primary">{head.title}</h2>
            </div>
            {head.pill && (
              <Chip variant="caption" color={PILL[head.pill.tone]} className="shrink-0 tabular-nums">
                {head.pill.text}
              </Chip>
            )}
          </div>
          <p className="mt-1.5 break-keep text-body-regular text-text-secondary sm:mt-1 sm:pl-[52px]">{head.why}</p>
        </header>
        {siblings}
        {!road && head.stage && (
          <Sheet>
            <Stages now={CUSTOMER_STAGES.indexOf(head.stage) + 1} />
          </Sheet>
        )}
        {policies}
        {head.talksState === "loading" ? (
          <TalkWait promise={head.promise} />
        ) : (
          <LastTalk talks={head.talks} promise={head.promise} today={today} blank={head.talksState === "ready" ? undefined : head.talksState} />
        )}
        {/* 일이 바뀌면 본문을 새로 세워 앞 일에서 고른 것이 남지 않게 한다. */}
        <Fragment key={head.id}>{children}</Fragment>
        {head.owner && <OwnerActs {...head.owner} />}
      </article>
      {head.talks.length > 1 && <Talks talks={head.talks} promise={head.promise} today={today} />}
    </div>
  );
}
