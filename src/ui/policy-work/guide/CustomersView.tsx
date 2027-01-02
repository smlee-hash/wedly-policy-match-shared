"use client";

// 고객사 탭. 왼쪽은 내 고객, 오른쪽은 고른 고객의 내용(길잡이를 열면 길잡이).
import { useState, type ReactNode } from "react";
import { RiArrowRightSLine, RiRobot2Line, RiSearchLine } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { Counter } from "@wedly/ui-shared/design/counter";
import { cx } from "@wedly/ui-shared/design/cx";
import { SearchField } from "@wedly/ui-shared/design/search-field";
import { longDay } from "../work-format";
import { Empty, Panel, Sheet, Stages } from "../kit";
import { NONE } from "./guide-format";
import type { CustomerLine, CustomerPage, Day, GuideActions, Load } from "./guide-types";
import { PolicyList } from "./PolicyList";
import { PickRow, SaveListButton, Split, useFold, useNarrow, Waiting, type SaveList } from "./Split";

/** 이름과 하는 일에서 찾는다. */
export function findCustomers(customers: CustomerLine[], word: string): CustomerLine[] {
  const key = word.trim().toLowerCase();
  return customers.filter((c) => `${c.name} ${c.field ?? ""}`.toLowerCase().includes(key));
}

/** 목록에 줄이 없을 때 적을 말. 줄이 있으면 null. */
export function emptyList(total: number, found: number): { title: string; text: string } | null {
  if (total === 0) return { title: "맡은 고객이 없습니다", text: "담당으로 정해지면 여기에 나옵니다." };
  return found === 0 ? { title: "찾는 고객이 없습니다", text: "회사 이름을 다시 적어 보세요." } : null;
}

export function nextLine({ today, next, unread }: Pick<CustomerLine, "today" | "next" | "unread">): { when: string | null; what: string } {
  if (today) return { when: "오늘", what: today.title };
  if (next) return { when: next.day && longDay(next.day), what: next.text };
  return { when: null, what: unread ? "할 일을 읽지 못했습니다" : "정해진 일이 없습니다" };
}

export const peopleText = ({ people, beforeInterview }: Pick<CustomerPage, "people" | "beforeInterview">): string =>
  beforeInterview ? "인터뷰에서 묻기" : people === null ? NONE : `${people}명`;

function Next({ line, strong }: { line: CustomerLine; strong?: boolean }) {
  const n = nextLine(line);
  return (
    <span className="flex min-w-0 items-start gap-2">
      {n.when && (
        <Chip variant="caption" color={n.when === "오늘" ? "blue" : "neutral"} className="shrink-0 tabular-nums">
          {n.when}
        </Chip>
      )}
      <span className={cx("min-w-0 break-keep", strong ? "text-body-semibold text-text-primary" : "text-body-2-regular text-text-secondary")}>{n.what}</span>
    </span>
  );
}

function Detail({ today, page, actions }: { today: Day; page: CustomerPage; actions: GuideActions }) {
  const { line, policies, checking, noFits } = page;
  const others = useFold(noFits ?? []);
  const job = line.today;
  const noPolicy =
    policies === null
      ? { title: "맞는 정책을 읽지 못했습니다", text: "잠시 뒤 다시 열어 보세요." }
      : checking
        ? { title: "AI가 맞는 정책을 확인하고 있습니다", text: "확인이 끝나면 오늘 할 일에 나옵니다." }
        : { title: "아직 맞는 정책을 찾기 전입니다", text: "인터뷰와 피드백을 마치면 마감이 가까운 차례로 나옵니다." };
  return (
    <>
      <Panel label={`${line.name} 정보`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-title-2-semibold tracking-tight text-text-primary">{line.name}</h2>
            <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-body-regular">
              <div className="flex gap-1.5">
                <dt className="text-text-secondary">하는 일</dt>
                <dd className="text-text-primary">{line.field ?? NONE}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="text-text-secondary">직원</dt>
                <dd className="tabular-nums text-text-primary">{peopleText(page)}</dd>
              </div>
            </dl>
          </div>
          {job && (
            <Button size="medium" variant="primary" trailingIcon={RiArrowRightSLine} onClick={() => actions.openJob(job.jobId)} className="max-sm:h-11 max-sm:w-full">
              오늘 할 일 열기
            </Button>
          )}
        </div>
        <div className="mt-5">
          {line.stage === null ? (
            <p className="text-body-regular text-text-secondary">{line.unread ? "지금 단계를 읽지 못했습니다." : "지금 진행 중인 단계가 없습니다."}</p>
          ) : (
            <Stages now={line.stage} />
          )}
        </div>
        <div className="mt-5 flex items-baseline gap-2 border-t border-separator-border pt-4">
          <span className="shrink-0 text-body-regular text-text-secondary">다음에 할 일</span>
          <Next line={line} strong />
        </div>
      </Panel>
      <Panel title="신청할 수 있는 정책" note="종류마다 마감이 가까운 정책이 위에 있습니다." right={policies?.length ? <Counter color="neutral">{policies.length}</Counter> : undefined}>
        {policies?.length ? (
          <>
            <div className="-my-4">
              <PolicyList policies={policies} today={today} actions={actions} />
            </div>
          </>
        ) : (
          <Empty icon={RiRobot2Line} title={noPolicy.title} text={noPolicy.text} />
        )}
      </Panel>
      {noFits !== undefined && noFits?.length !== 0 && (
        <Panel title="맞지 않는 정책" right={others.fold && <Counter color="neutral">{noFits?.length}</Counter>}>
          {noFits ? (
            <>
              <ul className="divide-y divide-separator-border">
                {others.shown.map((m) => (
                  <li key={m.bucketKey} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
                    <span className="shrink-0 text-body-semibold text-text-primary sm:w-44">{m.name}</span>
                    <span className="min-w-0 break-keep text-body-regular text-text-secondary">{m.why ?? NONE}</span>
                  </li>
                ))}
              </ul>
              {others.fold}
            </>
          ) : (
            <p className="text-body-regular text-text-secondary">맞지 않는 정책을 읽지 못했습니다.</p>
          )}
        </Panel>
      )}
    </>
  );
}

export function CustomersView({
  today,
  customers,
  picked,
  onPick,
  onBack,
  page,
  guide,
  talks,
  actions,
  startOpen = false,
  saveList,
}: {
  today: Day;
  customers: CustomerLine[];
  picked: string | null;
  onPick: (key: string) => void;
  /** 고른 것을 지워 목록으로 돌아간다. 없으면 고른 채 목록만 보인다. */
  onBack?: () => void;
  page: Load<CustomerPage>;
  guide?: ReactNode;
  talks?: ReactNode;
  actions: GuideActions;
  /** 다른 탭에서 이 고객을 보려고 넘어왔다. 좁은 화면에서 내용부터 보인다. */
  startOpen?: boolean;
  /** 이 목록을 엑셀로 내려받는다. 없으면 단추를 그리지 않는다. */
  saveList?: SaveList;
}) {
  const [word, setWord] = useState("");
  const { open, back, show } = useNarrow(picked, startOpen, Boolean(guide));
  const found = findCustomers(customers, word);
  const none = emptyList(customers.length, found.length);
  return (
    <Split
      open={open}
      back={onBack ?? back}
      backLabel="고객 목록"
      list={
        <Panel
          title="내 고객"
          right={
            <span className="flex items-center gap-2">
              <Counter color="neutral">{customers.length}</Counter>
              {saveList && <SaveListButton save={saveList} />}
            </span>
          }
          flat
        >
          <SearchField aria-label="고객 찾기" placeholder="회사 이름으로 찾기" clearLabel="지우기" shape="rounded" value={word} onChange={setWord} />
          {none ? (
            <Sheet>
              <Empty icon={RiSearchLine} title={none.title} text={none.text} />
            </Sheet>
          ) : (
            <ul className="flex flex-col gap-2 lg:max-h-[760px] lg:overflow-y-auto">
              {found.map((x) => (
                <PickRow
                  key={x.key}
                  on={x.key === picked}
                  onClick={() => {
                    show();
                    onPick(x.key);
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-body-semibold text-text-primary">{x.name}</span>
                      <span className="shrink-0 text-body-2-regular text-text-secondary">{x.stageName ?? NONE}</span>
                    </span>
                    <span className="mt-1 block">
                      <Next line={x} />
                    </span>
                  </span>
                </PickRow>
              ))}
            </ul>
          )}
        </Panel>
      }
      detail={
        guide ? (
          guide
        ) : picked === null ? (
          customers.length > 0 && <Waiting text="왼쪽에서 고객을 고르세요" />
        ) : (
          <>
            {page.state === "ready" ? (
              <Detail key={`detail:${page.value.line.key}`} today={today} page={page.value} actions={actions} />
            ) : page.state === "loading" ? (
              <Waiting text="불러오는 중입니다" />
            ) : (
              <Waiting text="내용을 읽지 못했습니다" retry={page.retry} />
            )}
            {talks}
          </>
        )
      }
    />
  );
}
