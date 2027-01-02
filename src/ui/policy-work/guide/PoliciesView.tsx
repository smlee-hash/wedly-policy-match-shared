"use client";

// 정책 탭. 왼쪽은 마감 순 정책, 오른쪽은 고른 정책의 돈 · 서류 · 조건 · 맞는 고객.
import { RiRobot2Line } from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Chip, type ChipColor } from "@wedly/ui-shared/design/chip";
import { Counter } from "@wedly/ui-shared/design/counter";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { CloseChip, dayText, Empty, LONG_CHIP, Panel, Sheet } from "../kit";
import { NONE } from "./guide-format";
import type { Day, GuideActions, GuideCite, GuidePolicy, GuideSource, Load, PolicyLine, PolicyPage } from "./guide-types";
import { ByAi } from "./Rules";
import { PickRow, SaveListButton, Split, useFold, useNarrow, Waiting, type SaveList } from "./Split";
import { readiness, readyFirst, unopened } from "./verdict";

export function statusOf(p: Pick<GuidePolicy, "blocked" | "step" | "stepName" | "lacks" | "allRead" | "total">): { text: string; color: ChipColor } {
  if (p.blocked) return { text: "신청 못 함", color: "rose" };
  if (p.step >= 5) return { text: p.stepName, color: "lime" };
  if (p.lacks.length) return { text: `${p.lacks.length}가지 더 필요`, color: "neutral" };
  // 다 읽지 않은 공고나 조건 자료가 없는 정책을 「신청할 차례」라고 하면 거짓이 된다.
  return p.allRead && p.total ? { text: "신청할 차례", color: "blue" } : { text: "조건 확인 필요", color: "yellow" };
}

export function citeText(cite: GuideCite | null, sources: GuideSource[]): string {
  const doc = cite && sources.find((s) => s.key === cite.source);
  if (!doc) return NONE;
  return cite.at ? `${doc.name} ${cite.at}` : doc.name;
}

function CustomerRow({ row, actions }: { row: NonNullable<PolicyPage["customers"]>[number]; actions: GuideActions }) {
  const ready = readiness(row);
  const status = statusOf(row);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0">
      <span className="min-w-0 flex-1 basis-32">
        <span className="block text-body-semibold text-text-primary">{row.customerName}</span>
        <span className="block text-body-2-regular text-text-secondary">{row.field ?? NONE}</span>
      </span>
      <span className="w-28 shrink-0">
        {ready?.total ? (
          <>
            <span className="flex justify-between text-caption-1-medium text-text-secondary">
              준비된 것
              <span className="tabular-nums text-text-primary">{`${ready.done}/${ready.total}`}</span>
            </span>
            <ProgressTrack className="mt-1.5" percentage={(ready.done / ready.total) * 100} size="sm" />
          </>
        ) : (
          <span className="block break-keep text-caption-1-medium text-text-tertiary">{ready ? "조건이 아직 자료에 없음" : unopened(row) && !row.blocked ? "자세히 보기에서 확인" : NONE}</span>
        )}
      </span>
      <span className="w-28 shrink-0">
        <Chip variant="caption" color={status.color}>
          {status.text}
        </Chip>
      </span>
      <Button
        size="small"
        variant="secondary"
        onClick={() => actions.openPath(row.customerKey, row.bucketKey)}
        className="shrink-0 max-sm:h-10"
        aria-label={`${row.customerName} 자세히 보기`}
      >
        자세히 보기
      </Button>
    </li>
  );
}

function Detail({ today, page, actions }: { today: Day; page: PolicyPage; actions: GuideActions }) {
  const { line, amount, papers, rules, sources, customers } = page;
  const { shown, fold } = useFold(readyFirst(customers ?? []));
  return (
    <>
      <Panel label={`${line.name} 정보`}>
        <h2 className="text-title-2-semibold tracking-tight text-text-primary">{line.name}</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-[fit-content(40%)_auto_minmax(0,1fr)] sm:gap-8">
          <div>
            <dt className="text-body-2-regular text-text-secondary">받을 수 있는 돈</dt>
            <dd className="mt-1 text-headline-semibold text-text-primary">{amount ?? NONE}</dd>
          </div>
          <div>
            <dt className="text-body-2-regular text-text-secondary">신청 마감</dt>
            <dd className="mt-1 flex items-center gap-2 text-headline-semibold tabular-nums text-text-primary">
              {line.close ? (
                <>
                  {dayText(line.close)} <CloseChip day={line.close} today={today} />
                </>
              ) : (
                <span className="text-text-tertiary">{line.closeNote ?? NONE}</span>
              )}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-body-2-regular text-text-secondary">{papers.length ? `필요한 서류 ${papers.length}개` : "필요한 서류"}</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {papers.length ? (
                papers.map((x) => (
                  <Chip key={x} variant="caption" color="neutral" className={LONG_CHIP}>
                    {x}
                  </Chip>
                ))
              ) : (
                <span className="break-keep text-body-2-regular text-text-tertiary">필요한 서류가 아직 자료에 없습니다</span>
              )}
            </dd>
          </div>
        </dl>
      </Panel>
      <Panel
        title={rules.length ? `신청 조건 ${rules.length}가지` : "신청 조건"}
        note={rules.length && sources.length ? `AI가 문서 ${sources.length}개를 읽고 고객마다 하나씩 맞춰 봅니다. 조건마다 어느 문서의 어디에 적혀 있는지 함께 나옵니다.` : undefined}
      >
        {rules.length ? (
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {rules.map((r) => (
              <li key={r.id} className="border-t border-separator-border py-3">
                <p className="break-keep text-body-semibold text-text-primary">{r.q}</p>
                <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">
                  {r.plain ? (
                    <>
                      {r.plain}
                      {r.plainByAi && <ByAi />}
                    </>
                  ) : r.cite?.quote ? (
                    `「${r.cite.quote}」`
                  ) : (
                    NONE
                  )}
                </p>
                <p className="mt-1.5 break-keep text-body-2-regular tabular-nums text-text-secondary">근거: {citeText(r.cite, sources)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="break-keep text-body-regular text-text-secondary">신청 조건이 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.</p>
        )}
      </Panel>
      <Panel title="이 정책에 맞는 고객" note="준비가 많이 된 고객이 위에 있습니다." right={customers && <Counter color="neutral">{customers.length}</Counter>}>
        {customers?.length ? (
          <>
            <ul className="divide-y divide-separator-border">
              {shown.map((row) => (
                <CustomerRow key={row.customerKey} row={row} actions={actions} />
              ))}
            </ul>
            {fold}
          </>
        ) : (
          <p className="break-keep text-body-regular text-text-secondary">
            {customers ? "이 정책에 맞는 고객이 아직 없습니다. AI가 확인을 마치면 여기에 나옵니다. 그동안 다른 정책을 준비하세요." : "이 정책에 맞는 고객을 읽지 못했습니다. 잠시 뒤 다시 열어 보세요."}
          </p>
        )}
      </Panel>
    </>
  );
}

export function PoliciesView({
  today,
  policies,
  picked,
  onPick,
  onBack,
  page,
  actions,
  startOpen = false,
  saveList,
}: {
  today: Day;
  /** 받은 차례대로 보인다. */
  policies: PolicyLine[];
  picked: string | null;
  onPick: (key: string) => void;
  /** 고른 것을 지워 목록으로 돌아간다. 없으면 고른 채 목록만 보인다. */
  onBack?: () => void;
  page: Load<PolicyPage>;
  actions: GuideActions;
  /** 다른 탭에서 이 정책을 보려고 넘어왔다. 좁은 화면에서 내용부터 보인다. */
  startOpen?: boolean;
  /** 이 목록을 엑셀로 내려받는다. 없으면 단추를 그리지 않는다. */
  saveList?: SaveList;
}) {
  const { open, back, show } = useNarrow(picked, startOpen);
  return (
    <Split
      open={open}
      back={onBack ?? back}
      backLabel="정책 목록"
      list={
        <Panel title="정책" note="마감이 가까운 차례입니다." right={saveList && <SaveListButton save={saveList} />} flat>
          {policies.length ? (
            <ul className="flex flex-col gap-2 lg:max-h-[760px] lg:overflow-y-auto">
              {policies.map((x) => (
                <PickRow
                  key={x.bucketKey}
                  on={x.bucketKey === picked}
                  onClick={() => {
                    show();
                    onPick(x.bucketKey);
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-keep text-body-semibold text-text-primary">{x.name}</span>
                    <span className="mt-0.5 block text-body-2-regular tabular-nums text-text-secondary">{x.customers === null ? `맞는 고객 수 ${NONE}` : `맞는 고객 ${x.customers}곳`}</span>
                  </span>
                  {x.close ? (
                    <CloseChip day={x.close} today={today} />
                  ) : (
                    <span className="max-w-[40%] shrink-0 break-keep text-right text-body-2-regular text-text-tertiary">{x.closeNote ?? NONE}</span>
                  )}
                </PickRow>
              ))}
            </ul>
          ) : (
            <Sheet>
              <Empty icon={RiRobot2Line} title="고객에게 맞는 정책이 아직 없습니다" text="AI가 확인을 마치면 마감이 가까운 차례로 나옵니다." />
            </Sheet>
          )}
        </Panel>
      }
      detail={
        picked === null ? (
          <Waiting text="왼쪽에서 정책을 고르세요" />
        ) : page.state === "ready" ? (
          <Detail key={page.value.line.bucketKey} today={today} page={page.value} actions={actions} />
        ) : page.state === "loading" ? (
          <Waiting text="불러오는 중입니다" />
        ) : (
          <Waiting text="내용을 읽지 못했습니다" retry={page.retry} />
        )
      }
    />
  );
}
