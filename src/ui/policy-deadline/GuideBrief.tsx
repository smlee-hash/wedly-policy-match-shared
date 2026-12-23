"use client";

// 정책 핵심 내용(NO.1061) — 상자 없이 숫자 셋과 「지원 내용 / 확인할 것」만 보이고, 나머지는 접어 둔다.
import { useId, useState } from "react";
import { Check, ChevronDown, CircleHelp, ExternalLink, Gift, ListOrdered } from "lucide-react";
import type { PolicyAttachment } from "../../engine/types";
import type { PolicyBrief } from "../../serve/policy-deadline/brief-types";
import type { GuidePolicyView } from "../../serve/policy-deadline/guide-types";
import { SupportBadge } from "./DeadlineBits";
import { Block, RichList, type Fact } from "./GuideParts";
import { FOCUS } from "./GuideStates";
import { fileHref, webHref } from "./brief-view";
import { buttonClass } from "./classes";
import { BRIEF_COPY, CARD_COPY, COMMON_COPY, FACT_COPY, SAY_COPY } from "./guide-copy";
import { burdenText, deadlineText, isSoon } from "./guide-view";
import { conditionGroups, contactLines, dialOf, mergeLines, richLines } from "./rich-text";

const BUTTON = "h-9 max-[861px]:min-h-10";
/** 이보다 길면 「받는 돈」을 크게 쓰지 않는다 — 큰 글자가 여러 줄이 되면 숫자가 안 보인다. */
const BIG_AMOUNT = 16;

/** 첨부가 하나면 바로 열고, 여럿이면 눌러서 목록을 편다. */
function Files({ files }: { files: PolicyAttachment[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const links = files.map((file) => ({ href: fileHref(file.url), name: file.name || BRIEF_COPY.attachmentName })).filter((file) => file.href);
  if (links.length === 0) return null;
  if (links.length === 1) {
    return (
      <a href={links[0].href} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm", BUTTON)}>
        {BRIEF_COPY.attachment}
      </a>
    );
  }
  return (
    <>
      <button type="button" className={buttonClass("secondary", "sm", BUTTON)} aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        {BRIEF_COPY.attachments(links.length)}
      </button>
      {open && (
        <ul id={id} className="order-last flex w-full flex-col text-wedly-sub">
          {links.map((file) => (
            <li key={file.href} className="min-w-0">
              <a
                href={file.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 max-w-full items-center text-wedly-accent-ink underline [overflow-wrap:anywhere]"
              >
                {file.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** 받는 돈 · 고객 부담 · 신청 마감 — 크게 쓰는 값은 하나뿐이다. */
export function briefFacts(brief: PolicyBrief, amountText: string, supportType: GuidePolicyView["supportType"]): Fact[] {
  const amount = (brief.amount || amountText).trim();
  const big = amount !== "" && amount.length <= BIG_AMOUNT;
  const burden = burdenText({ category: brief.category, supportType }, brief.burden);
  return [
    { label: FACT_COPY.amount, value: amount || FACT_COPY.amountCheck, big, weak: amount === "" },
    { label: FACT_COPY.burden, value: burden, weak: burden === BRIEF_COPY.burdenCheck || burden === BRIEF_COPY.burdenNa },
    { label: FACT_COPY.end, value: deadlineText(brief.applyEnd, brief.dDay), big: !big, alert: isSoon(brief.dDay) },
  ];
}

function Contacts({ agency, contact }: { agency: string; contact: string }) {
  const rows = contactLines(contact);
  const named = rows.some((row) => row.name.includes(agency)) || agency === "" ? rows : [{ name: agency, phone: "" }, ...rows];
  return (
    <ul className="flex flex-col divide-y divide-wedly-bd/60">
      {named.map((row, index) => (
        <li key={`${index}-${row.name}`} className="flex min-w-0 flex-wrap items-baseline gap-x-3 py-1.5 text-wedly-sub text-wedly-t1 first:pt-0 last:pb-0">
          {row.name && <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>}
          {row.phone && (
            <a href={`tel:${dialOf(row.phone)}`} className={`rounded-sm font-semibold tabular-nums text-wedly-accent-ink hover:underline ${FOCUS}`}>
              {row.phone}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 공고 글을 다섯 묶음으로 나눈다 — 글이 없는 묶음은 null 이다. */
function blocksOf(brief: PolicyBrief) {
  const benefit = mergeLines(richLines(brief.benefit || brief.purpose));
  const period = brief.applyPeriod.trim();
  const how = [...(period ? [{ label: CARD_COPY.rows.applyPeriod, text: period, note: "" }] : []), ...mergeLines(richLines(brief.applyMethod))];
  const { ask, who, unread } = conditionGroups(brief);
  const asks = unread ? [...ask, { label: "", text: SAY_COPY.unread, note: "" }] : ask;
  const blue = "text-wedly-accent";
  return {
    benefit: benefit.length > 0 && (
      <Block title={SAY_COPY.benefit}>
        <RichList lines={benefit} icon={<Gift size={16} className={blue} />} />
      </Block>
    ),
    ask: asks.length > 0 && (
      <Block title={SAY_COPY.ask}>
        <RichList lines={asks} icon={<CircleHelp size={16} className={blue} />} />
      </Block>
    ),
    who: who.length > 0 && (
      <Block title={SAY_COPY.who}>
        <RichList lines={who} icon={<Check size={16} className="text-wedly-green" />} />
      </Block>
    ),
    how: how.length > 0 && (
      <Block title={SAY_COPY.how}>
        <RichList lines={how} icon={<ListOrdered size={16} className={blue} />} />
      </Block>
    ),
    contact: Boolean(brief.agency || brief.contact) && (
      <Block title={SAY_COPY.contact}>
        <Contacts agency={brief.agency} contact={brief.contact} />
      </Block>
    ),
  };
}

type Blocks = ReturnType<typeof blocksOf>;
const TWO = "grid gap-x-8 gap-y-6 @xl:grid-cols-2";
const COLUMN = "flex min-w-0 flex-col gap-6";

/** 통화에 꼭 필요하지 않은 것 — 신청 자격·방법·문의처. 궁금할 때만 편다. */
function MoreInfo({ blocks }: { blocks: Blocks }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!blocks.who && !blocks.how && !blocks.contact) return null;
  return (
    <div className="min-w-0 border-t border-wedly-bd/60 pt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className={`flex min-h-10 items-center gap-1 rounded-sm text-wedly-sub font-semibold text-wedly-accent-ink hover:underline ${FOCUS}`}
      >
        {SAY_COPY.moreInfo}
        <ChevronDown size={16} aria-hidden className={`transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={id} className={`${TWO} pt-2`}>
          <div className={COLUMN}>{blocks.who}</div>
          <div className={COLUMN}>
            {blocks.how}
            {blocks.contact}
          </div>
        </div>
      )}
    </div>
  );
}

/** 공고 원문·첨부·접수 단추. */
function BriefLinks({ brief }: { brief: PolicyBrief }) {
  const origin = webHref(brief.url);
  const receipt = webHref(brief.receiptUrl);
  const title = brief.title || COMMON_COPY.untitled;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {origin && (
        <a href={origin} target="_blank" rel="noopener noreferrer" aria-label={CARD_COPY.originLabel(title)} className={buttonClass("secondary", "sm", BUTTON)}>
          <ExternalLink size={14} aria-hidden />
          {BRIEF_COPY.origin}
        </a>
      )}
      <Files files={brief.attachments} />
      {receipt && (
        <a href={receipt} target="_blank" rel="noopener noreferrer" aria-label={CARD_COPY.receiptLabel(title)} className={buttonClass("secondary", "sm", BUTTON)}>
          {BRIEF_COPY.receipt}
        </a>
      )}
    </div>
  );
}

/** 숫자 셋을 상자 없이 한 줄로 — 위아래 선과 사이 선만 둔다. */
function FactLine({ facts }: { facts: Fact[] }) {
  return (
    <dl className="grid grid-cols-1 divide-y divide-wedly-bd/60 border-y border-wedly-bd/60 @md:grid-cols-3 @md:divide-x @md:divide-y-0">
      {facts.map((fact) => (
        <div key={fact.label} className="flex min-w-0 items-baseline justify-between gap-3 py-2 @md:block @md:px-4 @md:py-3 @md:first:pl-0">
          <dt className="shrink-0 text-wedly-hint text-wedly-t2">{fact.label}</dt>
          <dd
            className={`min-w-0 tabular-nums [overflow-wrap:anywhere] ${fact.big ? "text-wedly-value font-semibold" : fact.weak ? "text-wedly-sub" : "text-wedly-section font-semibold"} ${
              fact.alert ? "text-wedly-red" : fact.weak ? "text-wedly-t2" : "text-wedly-t1"
            }`}
          >
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 정책 핵심 내용 — `lead` 는 오늘 안내의 ① 단계가 쓰는 제목. 없으면 정책별 고객사의 「정책 핵심 내용」. */
export function GuideBriefContent({ brief, amountText, supportType, lead }: { brief: PolicyBrief; amountText: string; supportType: GuidePolicyView["supportType"]; lead?: string }) {
  const blocks = blocksOf(brief);
  return (
    <section aria-label={BRIEF_COPY.label(brief.title || COMMON_COPY.untitled)} className="grid min-w-0 gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 text-wedly-section font-semibold text-wedly-t1">{lead ?? CARD_COPY.core}</h2>
          {!lead && <SupportBadge type={supportType} />}
        </div>
        <BriefLinks brief={brief} />
      </div>
      <FactLine facts={briefFacts(brief, amountText, supportType)} />
      {(blocks.benefit || blocks.ask) && (
        <div className={TWO}>
          {blocks.benefit}
          {blocks.ask}
        </div>
      )}
      <MoreInfo key={brief.bucketKey} blocks={blocks} />
    </section>
  );
}
