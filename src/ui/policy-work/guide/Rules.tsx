// AI가 읽은 문서와 신청 조건. 받은 값만 그리고, 없는 문장·쪽 수·주소는 없다고 적는다.
import { useState } from "react";
import { RiAlarmWarningLine, RiArrowDownSLine, RiCheckboxCircleFill, RiCheckLine, RiExternalLinkLine, RiFileTextLine, RiQuestionLine } from "@remixicon/react";
import { ButtonLink } from "@wedly/ui-shared/design/button";
import { Chip } from "@wedly/ui-shared/design/chip";
import { cx } from "@wedly/ui-shared/design/cx";
import { FOCUS, type KitIcon, Sheet } from "../kit";
import { NONE, fullText, webUrl } from "./guide-format";
import type { GuideRule, GuideSource, SourceKind } from "./guide-types";

const KIND_COLOR: Record<SourceKind, "blue" | "purple" | "neutral"> = { 공고: "blue", 지침: "purple", 법: "neutral" };

/** 모르는 조건이 맨 위, 맞지 않는 조건이 그다음. */
const STATE: Record<GuideRule["state"], { rank: number; icon: KitIcon; tile: string; tone: string }> = {
  ask: { rank: 0, icon: RiQuestionLine, tile: "bg-status-orange-background text-status-orange-text", tone: "text-status-orange-text" },
  no: { rank: 1, icon: RiAlarmWarningLine, tile: "bg-status-rose-background text-status-rose-text", tone: "text-status-rose-text" },
  ok: { rank: 2, icon: RiCheckLine, tile: "bg-accent-50 text-accent-600", tone: "text-text-secondary" },
};

const VALUE_FROM: Record<NonNullable<GuideRule["valueFrom"]>, string> = { sheet: "기업상태표에서 확인", paper: "받은 서류에서 확인", call: "통화에서 확인" };

/** 이름과 값. 여러 개를 한 줄에 이어 적을 때 쓴다. */
function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-body-2-regular">
      {items.map(([name, value]) => (
        <div key={name} className="flex gap-1.5">
          <dt className="shrink-0 text-text-secondary">{name}</dt>
          <dd className="break-keep tabular-nums text-text-primary">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OpenSource({ url, className }: { url: string | null; className: string }) {
  const href = webUrl(url);
  if (!href) return <p className={cx("text-body-2-regular text-text-secondary", className)}>자료에 주소 없음</p>;
  return (
    <ButtonLink href={href} target="_blank" rel="noreferrer" size="small" variant="ghost" trailingIcon={RiExternalLinkLine} className={cx("max-sm:h-10", className)}>
      원문 열기
    </ButtonLink>
  );
}

/** AI가 읽은 문서 한 줄. 담당자가 원문을 찾아볼 수 있게 이름과 번호를 줄이지 않는다. `used` 가 null 이면 조건 자료가 없어 세지 않는다. */
function DocRow({ doc, used }: { doc: GuideSource; used: number | null }) {
  const facts: [string, string][] = [
    ["낸 곳", doc.by ?? NONE],
    ["번호", doc.no ?? NONE],
    [doc.kind === "공고" ? "발표일" : "시행일", doc.day ? fullText(doc.day) : NONE],
    ["읽은 곳", doc.read ?? NONE],
  ];
  if (doc.checkedOn) facts.push(["마지막으로 확인한 날", fullText(doc.checkedOn)]);
  return (
    <li className="flex items-start gap-3 py-3.5">
      <Chip variant="caption" color={KIND_COLOR[doc.kind]} className="mt-0.5 w-10 shrink-0 justify-center">
        {doc.kind}
      </Chip>
      <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="break-keep text-body-semibold text-text-primary">{doc.name}</p>
          <Facts items={facts} />
          {used !== null && <p className="mt-1 break-keep text-body-2-regular text-text-secondary">{used ? `신청 조건 ${used}가지가 이 문서에서 나왔습니다.` : "이 문서에는 이 고객이 걸리는 내용이 없습니다."}</p>}
        </div>
        <OpenSource url={doc.url} className="shrink-0 max-sm:mt-2" />
      </div>
    </li>
  );
}

/** 읽은 범위. 못 읽은 쪽이나 첨부 파일을 문서 하나라도 세지 못했으면 0 이라고 적지 않는다. */
function Documents({ sources, rules }: { sources: GuideSource[]; rules: GuideRule[] }) {
  const unread = sources.reduce<number | null>((sum, s) => (sum === null || s.unread === null ? null : sum + s.unread), 0);
  const files = sources.reduce((sum, s) => sum + (s.unreadFiles ?? 0), 0);
  const where = sources.flatMap((s) => (s.unread ? [`${s.name} ${s.unread}쪽`] : [])).join(", ");
  const filesKnown = sources.every((s) => s.unreadFiles !== null);
  const clean = unread === 0 && files === 0 && filesKnown;
  const left: string[] = [];
  if (clean) left.push("읽지 못한 쪽은 0쪽입니다. 못 읽은 쪽이 있으면 여기에 몇 쪽인지 나옵니다.");
  if (unread === null) left.push("읽지 못한 쪽이 몇 쪽인지 아직 세지 못했습니다. AI가 다시 읽을 예정입니다.");
  if (unread) left.push(`읽지 못한 쪽은 ${unread}쪽입니다. (${where})`);
  if (files) left.push(`읽지 못한 첨부 파일이 ${files}개 있습니다. AI가 다시 읽을 예정입니다.`);
  else if (!filesKnown) left.push("읽지 못한 첨부 파일이 있는지 아직 확인하지 못했습니다. AI가 다시 읽을 예정입니다.");
  return (
    <Sheet>
      <h3 className="text-headline-semibold text-text-primary">AI가 읽은 문서 {sources.length}개</h3>
      {sources.length === 0 ? (
        <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">읽은 문서가 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.</p>
      ) : (
        <>
          {(clean || Boolean(unread)) && (
            <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">
              {clean ? "공고와 지침은 처음부터 끝까지 읽었습니다. 법은 이 정책과 이어진 조항을 읽었습니다." : "아직 읽지 못한 쪽이 있어 AI가 다시 읽고 있습니다."}
            </p>
          )}
          <ul className="mt-1 divide-y divide-separator-border">
            {sources.map((d) => (
              <DocRow key={d.key} doc={d} used={rules.length ? rules.filter((r) => r.cite?.source === d.key).length : null} />
            ))}
          </ul>
          <div className={cx("flex flex-col gap-1 border-t border-separator-border pt-3 text-body-2-regular", clean ? "text-text-secondary" : "text-status-orange-text")}>
            {left.map((line) => (
              <p key={line} className="flex items-start gap-1.5 break-keep">
                {clean ? <RiCheckboxCircleFill aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-500" /> : <RiAlarmWarningLine aria-hidden className="mt-0.5 size-4 shrink-0" />}
                {line}
              </p>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** 쉬운 뜻을 AI가 풀어 썼을 때 그 뒤에 붙인다. */
export const ByAi = () => <span className="ml-1.5 whitespace-nowrap text-caption-1-medium text-text-tertiary">AI가 쉽게 푼 글</span>;

export function RuleRow({ rule, source, open, onToggle }: { rule: GuideRule; source: GuideSource | null; open: boolean; onToggle: () => void }) {
  const { icon: StateIcon, tile, tone } = STATE[rule.state];
  const at = rule.cite?.at ?? null;
  const short = source && (source.kind === "법" ? source.name : (source.short ?? source.name));
  const from = rule.value !== null && <span className="block text-caption-1-medium text-text-tertiary">{rule.valueFrom ? VALUE_FROM[rule.valueFrom] : `출처는 ${NONE}`}</span>;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className={cx("-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-2lg px-2 py-3 text-left transition-colors duration-150 ease-out hover:bg-background-primary-hover", FOCUS)}>
        <span aria-hidden className={cx("flex size-7 shrink-0 items-center justify-center rounded-full", tile)}>
          <StateIcon className="size-4" />
        </span>
        <span className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-4">
          <span className="block min-w-0">
            <span className="block break-keep text-body-semibold text-text-primary">{rule.q}</span>
            <span className="block text-body-2-regular tabular-nums text-text-secondary">근거: {short ? [short, at].filter(Boolean).join(" ") : NONE}</span>
          </span>
          <span className={cx("block shrink-0 break-keep text-body-2-regular sm:max-w-[45%] sm:text-right", tone)}>
            {rule.state === "ask" ? (
              "대표님께 물어보세요"
            ) : rule.state === "no" ? (
              <>
                <span className="block">조건에 맞지 않습니다</span>
                <span className="block">{rule.value ?? NONE}</span>
                {from}
              </>
            ) : (
              <>
                <span className="sr-only">맞음: </span>
                {rule.value ?? NONE}
                {from}
              </>
            )}
          </span>
        </span>
        <RiArrowDownSLine aria-hidden className={cx("size-5 shrink-0 text-text-secondary transition-transform duration-200 ease-out", open && "rotate-180")} />
      </button>
      {open && (
        <div className="pb-3 pl-10">
          {/* 쉬운 뜻이 없어도 아래 상자에 원문이 나오면 「자료에 없음」을 따로 적지 않는다. */}
          {(rule.plain || !(source && rule.cite?.quote)) && (
            <p className="break-keep text-body-regular text-text-primary">
              {rule.plain ?? NONE}
              {rule.plain && rule.plainByAi && <ByAi />}
            </p>
          )}
          <div className="mt-2 rounded-2lg bg-background-secondary-default p-3">
            {source ? (
              <>
                <p className="flex items-start gap-1.5 break-keep text-body-2-semibold text-text-primary">
                  <RiFileTextLine aria-hidden className="mt-0.5 size-4 shrink-0 text-text-secondary" />
                  {source.name}
                </p>
                <Facts
                  items={[
                    ["낸 곳", source.by ?? NONE],
                    ["번호", source.no ?? NONE],
                    ["적힌 곳", at ?? NONE],
                  ]}
                />
                <p className="mt-1.5 break-keep text-body-regular text-text-primary">{rule.cite?.quote ? `「${rule.cite.quote}」` : "문서에 적힌 문장은 아직 자료에 없음"}</p>
                <OpenSource url={source.url} className="mt-2" />
              </>
            ) : (
              <p className="text-body-2-regular text-text-secondary">근거: {NONE}</p>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function OpenableRule({ rule, source }: { rule: GuideRule; source: GuideSource | null }) {
  const [open, setOpen] = useState(false);
  return <RuleRow rule={rule} source={source} open={open} onToggle={() => setOpen(!open)} />;
}

export function Rules({ sources, rules }: { sources: GuideSource[]; rules: GuideRule[] }) {
  const lines = [...rules].sort((a, b) => STATE[a.state].rank - STATE[b.state].rank);
  const total = (state: GuideRule["state"]) => rules.filter((r) => r.state === state).length;
  const ask = total("ask");
  const no = total("no");
  return (
    <div className="flex flex-col gap-2.5">
      <Documents sources={sources} rules={rules} />
      <Sheet>
        {rules.length === 0 ? (
          <>
            <h3 className="text-headline-semibold text-text-primary">신청 조건</h3>
            <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">신청 조건이 아직 자료에 없습니다. AI가 읽기를 마치면 여기에 나옵니다.</p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h3 className="text-headline-semibold text-text-primary">신청 조건 {rules.length}가지</h3>
              <p className="text-body-2-regular tabular-nums text-text-secondary">
                맞음 {total("ok")}가지{ask > 0 && `, 더 물어볼 것 ${ask}가지`}
                {no > 0 && `, 맞지 않음 ${no}가지`}
              </p>
            </div>
            <p className="mt-0.5 break-keep text-body-2-regular text-text-secondary">누르면 쉬운 뜻과 문서에 적힌 문장이 나옵니다.</p>
            <ul className="mt-1 divide-y divide-separator-border">
              {lines.map((r) => (
                <OpenableRule key={r.id} rule={r} source={sources.find((s) => s.key === r.cite?.source) ?? null} />
              ))}
            </ul>
          </>
        )}
      </Sheet>
    </div>
  );
}
