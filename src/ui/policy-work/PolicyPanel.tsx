"use client";

// 정책 한 건 — 머리 · 어디까지 갔나 다섯 칸 · 신청할 수 있는 고객사 · 노하우.
// 「정책」 탭의 왼쪽 줄과 같이 쓰는 조각(마감 칩 · 칸 · 읽지 못했다는 줄)도 여기에 둔다.
import { Fragment } from "react";
import { IoFlag } from "react-icons/io5";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { DutyLine } from "../../serve/policy-work/duty";
import type { WorkCase, WorkPolicy } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { BenchTop, IconTile } from "./BenchParts";
import { dutyText } from "./duty-text";
import { PolicyKnowhowFold } from "./KnowhowFolds";
import type { BenchProps, WorkView } from "./screen-types";
import { NoFitFold } from "./NoFitFold";
import { Chip, ListRow, PolicyKindTag, StageBar } from "./WorkBits";
import { type BitText, dueText, FIT_INFO, longDay, shortDay } from "./work-format";
import { askDuty, compareToday, hasReached, idleWhy, isSure, policyCases, type PolicyRow, seeksCompanies, waitsForMaterials } from "./work-rows";
import type { ReachKey } from "./work-state";

const REACH_LABEL: Record<ReachKey, string> = { all: "맞는 곳", told: "안내함", yes: "신청하기로 함", sent: "신청함", result: "결과 나옴" };
const REACH_KEYS: readonly ReachKey[] = ["all", "told", "yes", "sent", "result"];

/** 어디까지 갔나 — 고객사 수 칸. 0인 칸은 눌리지 않는다. */
export function ReachBar({
  keys,
  counts,
  active,
  onPick,
  name,
}: {
  keys: readonly ReachKey[];
  counts: Record<ReachKey, number>;
  active?: ReachKey;
  onPick: (key: ReachKey) => void;
  /** 줄마다 같은 칸이 있는 목록에서는 어느 정책의 칸인지 붙인다. */
  name?: string;
}) {
  return (
    // 한 상자를 1px 선으로 나눈다 — 바탕의 선 색이 칸 사이로 비친다.
    <div role="group" aria-label="어디까지 갔나" className={cn("grid w-full gap-px overflow-hidden rounded-xl border border-wedly-bd bg-wedly-bd", keys.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
      {keys.map((key) => {
        const none = !counts[key];
        return (
          <button
            key={key}
            type="button"
            disabled={none}
            aria-pressed={active === undefined ? undefined : active === key}
            aria-label={name && `${name} ${REACH_LABEL[key]} ${counts[key]}곳`}
            onClick={() => onPick(key)}
            className={cn(
              "grid min-h-11 content-center justify-items-center break-keep px-1 py-1.5 text-wedly-hint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent",
              active === key
                ? "bg-wedly-bg-blue text-wedly-accent-ink shadow-[inset_0_0_0_2px_var(--wedly-accent)]"
                : none
                  ? "bg-wedly-bg-page text-wedly-muted"
                  : "bg-white text-wedly-t2 hover:bg-wedly-bg-page",
            )}
          >
            <b className={`text-wedly-section tabular-nums ${none ? "font-normal" : "font-semibold text-wedly-t1"}`}>{counts[key]}</b>
            {REACH_LABEL[key]}
          </button>
        );
      })}
    </div>
  );
}

/** 접수 마감 칩. 접수 목록에서 빠진 정책은 마감일을 모르므로 그리지 않는다 — 「상시 접수」가 아니다. `lead` 는 정책 이름만 있는 자리에서 무슨 마감인지 함께 적는다. */
export function PolicyDue({ policy, dDay, lead = false }: { policy: WorkPolicy; dDay: number | null; lead?: boolean }) {
  if (policy.gone) return null;
  if (policy.applyEnd === null || dDay === null) return <Chip text="상시 접수" tone="gray" />;
  if (dDay < 0) return <Chip text="마감 지남" tone="red" />;
  const day = shortDay(policy.applyEnd);
  return <Chip text={lead ? `신청 마감 ${day}` : `${day} 마감`} tone={dDay <= 7 ? "yellow" : "gray"} />;
}

export function ReadNotice({ text, reload }: { text: string; reload: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-wedly-bg-gray bg-wedly-bg-yellow px-4 py-2">
      <p className="break-keep text-wedly-sub text-wedly-gold-ink">{text}</p>
      <button type="button" onClick={reload} className={buttonClass("secondary", "sm", TOUCH)}>
        다시 불러오기
      </button>
    </div>
  );
}

function CaseRow({ view, item, duty, unread }: { view: WorkView; item: WorkCase; duty: DutyLine | undefined; unread: boolean }) {
  const company = view.index.companies.get(item.customerKey)!;
  const waiting = waitsForMaterials(item);
  const ask = askDuty(view.index, item);
  const why = item.finished
    ? item.result
      ? "돌아보기까지 끝냈습니다"
      : "신청하지 않고 끝냈습니다"
    : duty
      ? dutyText(duty, view.today).why
      : unread
        ? "할 일을 읽지 못했습니다"
        : waiting && ask
          ? `자료 ${ask.asks.filter((entry) => !entry.got).length}개를 받으면 신청할 수 있는지 정해집니다`
          : idleWhy(item);
  const chip: BitText | null = item.finished
    ? null
    : duty
      ? dueText(duty.dueOn, view.today)
      : unread || !(waiting || isSure(item))
        ? null
        : ask
          ? { text: `자료 ${shortDay(ask.dueOn)}까지`, tone: ask.dueOn < view.today ? "red" : "gray" }
          : { text: waiting ? "자료 받은 뒤" : "기한 없음", tone: "gray" };
  return (
    <ListRow
      name={company.companyName}
      right={chip && <Chip {...chip} />}
      onOpen={() => view.go({ company: item.customerKey, bucket: item.bucketKey }, view.wide ? "replace" : "push")}
    >
      <span className="block">
        {why}
        {view.viewer.manager && company.owner && <span className="text-wedly-hint text-wedly-muted"> {company.owner}</span>}
      </span>
      <span className="block">
        <StageBar item={item} today={view.today} />
      </span>
    </ListRow>
  );
}

export function PolicyPanel({ view, row, nav, back }: { view: WorkView; row: PolicyRow } & Pick<BenchProps, "nav" | "back">) {
  const { index, data, state, viewer, wide, go } = view;
  const { policy, dDay } = row;
  const { sure, materials, reading, notFit } = policyCases(index, state, policy.bucketKey);
  const checking = sure.length === 0 && seeksCompanies(index, policy.bucketKey);
  const reach = row.reach[state.reach] ? state.reach : "all";
  const mine = viewer.manager ? "" : "내 담당 가운데 ";
  const failed = new Set(data.duties?.failed.map((entry) => entry.customerKey));
  /** 「돌아보기 남기기」로 들어오면 돌아보기가 남은 건만 보인다. */
  const shown = (list: readonly WorkCase[]) => (state.noReview ? list.filter((item) => item.stage === 6 && !item.finished) : list);
  /** 맞는 곳이 아닌 고객사들 — 글은 한 건을 열었을 때 나오는 말과 같다. */
  const others = [
    { name: "자료 받으면 정해지는 고객사", note: "나머지 조건은 AI가 다 확인했습니다. 줄을 누르면 받을 자료가 나옵니다.", list: materials },
    { name: "AI가 조건을 확인하는 고객사", note: FIT_INFO.reading.sub, list: reading },
    { name: "지금 조건으로는 맞지 않는 고객사", note: FIT_INFO["not-fit"].sub, list: notFit },
  ].filter(({ list }) => shown(list).length > 0);

  /** 기한이 빠른 차례, 기한이 없는 건은 그 뒤, 끝난 건은 맨 끝. */
  const rows = (list: readonly WorkCase[]) =>
    list
      .map((item) => ({
        item,
        duty: item.finished
          ? undefined
          : (index.dutiesByCompany.get(item.customerKey) ?? [])
              .filter((line) => line.bucketKey === item.bucketKey)
              .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || compareToday(a, b))[0],
        name: index.companies.get(item.customerKey)?.companyName ?? "",
      }))
      .sort(
        (a, b) =>
          (a.item.finished ? 2 : a.duty ? 0 : 1) - (b.item.finished ? 2 : b.duty ? 0 : 1) ||
          (a.duty?.dueOn ?? "").localeCompare(b.duty?.dueOn ?? "") ||
          a.name.localeCompare(b.name, "ko"),
      )
      .map(({ item, duty }) => (
        <CaseRow key={item.id} view={view} item={item} duty={duty} unread={data.duties === null || failed.has(item.customerKey)} />
      ));

  return (
    <section aria-label={policy.title} className={sectionCardClass("none", "min-w-0")}>
      <BenchTop back={back} nav={nav} wide={wide} />
      <div className="flex min-w-0 items-start gap-3 p-4">
        <IconTile>
          <IoFlag className="size-5" />
        </IconTile>
        <div className="min-w-0">
          <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{policy.title}</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-wedly-sub text-wedly-t2">
            {policy.agency && <span className="break-keep text-wedly-hint text-wedly-muted">{policy.agency}</span>}
            {(policy.supportType || policy.category) && <PolicyKindTag policy={policy} />}
            <PolicyDue policy={policy} dDay={dDay} />
            {!policy.gone && dDay !== null && dDay >= 0 && <span className="text-wedly-hint text-wedly-muted">{dDay}일 남음</span>}
          </div>
        </div>
      </div>

      {(policy.summary || policy.amountText || !policy.gone) && (
        <div className="grid gap-2 border-t border-wedly-bg-gray p-4 text-wedly-sub">
          {policy.summary && <p className="whitespace-pre-line break-keep text-wedly-t1">{policy.summary}</p>}
          {(policy.amountText || !policy.gone) && (
            <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-gray p-4 max-[861px]:grid-cols-[80px_minmax(0,1fr)]">
              {policy.amountText && (
                <>
                  <dt className="text-wedly-tablehead text-wedly-t2">받는 돈</dt>
                  <dd className="min-w-0 break-keep font-semibold text-wedly-t1">{policy.amountText}</dd>
                </>
              )}
              {/* 내려간 공고는 마감일을 알 수 없어 적지 않는다. */}
              {!policy.gone && (
                <>
                  <dt className="text-wedly-tablehead text-wedly-t2">신청 마감</dt>
                  <dd className="min-w-0 break-keep font-semibold text-wedly-t1">{policy.applyEnd ? longDay(policy.applyEnd) : "상시 접수"}</dd>
                </>
              )}
            </dl>
          )}
        </div>
      )}

      {data.duties === null && <ReadNotice text="할 일을 읽지 못했습니다" reload={view.reload} />}

      {(sure.length > 0 || materials.length + reading.length === 0) && (
        <div className="border-t border-wedly-bg-gray">
          <div className="grid justify-items-start gap-2 p-4">
            <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">
              {mine}신청할 수 있는 고객사{checking ? "" : ` ${sure.length}곳`}
            </h2>
            {sure.length > 0 ? (
              <ReachBar keys={REACH_KEYS} counts={row.reach} active={reach} onPick={(key) => go({ reach: key })} />
            ) : (
              <>
                <p className="break-keep text-wedly-sub text-wedly-t2">{checking ? "AI가 이 정책에 맞는 고객사를 확인하고 있습니다." : "이 정책에 맞는 고객사가 아직 없습니다. 새벽마다 다시 찾습니다."}</p>
                <button type="button" onClick={() => go({ tab: "company", company: null, bucket: null })} className={buttonClass("secondary", "sm", TOUCH)}>
                  고객사 보기
                </button>
              </>
            )}
          </div>
          {rows(shown(sure).filter((item) => hasReached(item, reach)))}
        </div>
      )}

      {others.map(({ name, note, list }) => (
        <Fragment key={name}>
          <div className="grid gap-2 border-t border-wedly-bg-gray p-4">
            <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">
              {mine}
              {name} {list.length}곳
            </h2>
            <p className="break-keep text-wedly-sub text-wedly-t2">{note}</p>
          </div>
          {rows(shown(list))}
        </Fragment>
      ))}

      <NoFitFold view={view} target={{ bucket: policy.bucketKey }} />

      {view.endpoints.knowhow && <PolicyKnowhowFold key={policy.bucketKey} view={view} endpoint={view.endpoints.knowhow} bucketKey={policy.bucketKey} />}
    </section>
  );
}
