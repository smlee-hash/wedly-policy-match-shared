"use client";

// 오늘 안내 상세의 공고 내용(NO.1061) — 원문 단추 · 라벨-값 목록 · 통화에서 확인할 것, 오른쪽에 업체 자료(`aside`).
import { useId, useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { PolicyAttachment } from "../../engine/types";
import type { PolicyBrief } from "../../serve/policy-deadline/brief-types";
import type { GuidePolicyView } from "../../serve/policy-deadline/guide-types";
import { fileHref, isLongText, webHref } from "./brief-view";
import { buttonClass } from "./classes";
import { burdenText, deadlineText } from "./guide-view";

/** 오늘 안내 탭이 `PolicyBriefCard` 에 넘기는 값 — 넘기지 않으면 카드는 원래 모양이다. */
export interface GuideBriefExtra {
  amountText: string;
  supportType: GuidePolicyView["supportType"];
  /** 오른쪽 칸 — 업체의 자료 상태. */
  aside: ReactNode;
}

const BUTTON = "h-9 max-[861px]:min-h-10";

function Clamp({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const long = isLongText(text);
  return (
    <>
      <span id={id} className={`whitespace-pre-line ${long && !open ? "line-clamp-4" : "block"}`}>
        {text}
      </span>
      {long && (
        <button
          type="button"
          className="min-h-10 rounded-sm text-wedly-hint font-semibold text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${label} ${open ? "접기" : "더 보기"}`}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "접기" : "더 보기"}
        </button>
      )}
    </>
  );
}

/** 신청 조건은 목록으로 — 긴 것은 줄마다 접는다. */
function Conditions({ lines }: { lines: string[] }) {
  return (
    <ul className="grid gap-1">
      {lines.map((line, index) => (
        <li key={`${index}-${line}`} className="flex gap-1">
          <span aria-hidden>·</span>
          <span className="min-w-0">
            <Clamp label={`신청 조건 ${index + 1}`} text={line} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 첨부가 하나면 바로 열고, 여럿이면 눌러서 목록을 편다. */
function Files({ files }: { files: PolicyAttachment[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const links = files.map((file) => ({ href: fileHref(file.url), name: file.name || "첨부 파일" })).filter((file) => file.href);
  if (links.length === 0) return null;
  if (links.length === 1) {
    return (
      <a href={links[0].href} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm", BUTTON)}>
        첨부 공고문
      </a>
    );
  }
  return (
    <>
      <button type="button" className={buttonClass("secondary", "sm", BUTTON)} aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        {`첨부 공고문 ${links.length}개`}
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

export function GuideBriefContent({ brief, extra }: { brief: PolicyBrief; extra: GuideBriefExtra }) {
  const title = brief.title || "이름 없는 공고";
  const origin = webHref(brief.url);
  const receipt = webHref(brief.receiptUrl);
  const conditions = [brief.target, ...brief.conditions.map((c) => `${c.label}: ${c.text}`)].filter((line) => line.trim());
  const burden = burdenText({ category: brief.category, supportType: extra.supportType }, brief.burden);
  const rows: { label: string; value: ReactNode; strong?: boolean }[] = [
    { label: "지원 금액", value: brief.amount || extra.amountText || "지원 금액은 공고에서 확인", strong: true },
    { label: "무엇을 지원하나", value: brief.benefit || brief.purpose ? <Clamp label="무엇을 지원하나" text={brief.benefit || brief.purpose} /> : null },
    { label: "신청 조건", value: conditions.length ? <Conditions lines={conditions} /> : null },
    { label: "기업 부담", value: burden },
    { label: "신청 마감", value: deadlineText(brief.applyEnd, brief.dDay), strong: true },
    { label: "신청 방법", value: brief.applyMethod ? <Clamp label="신청 방법" text={brief.applyMethod} /> : null },
    { label: "문의처", value: [brief.agency, brief.contact].filter(Boolean).join(" ") },
  ];
  return (
    <section aria-label={`${title} 공고 요약`} className="min-w-0 text-left break-keep">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 text-wedly-section font-semibold text-wedly-t1 [overflow-wrap:anywhere]">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {origin && (
            <a href={origin} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm", BUTTON)}>
              <ExternalLink size={14} aria-hidden />
              공고 원문 열기
            </a>
          )}
          <Files files={brief.attachments} />
          {receipt && (
            <a href={receipt} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm", BUTTON)}>
              접수 사이트
            </a>
          )}
        </div>
      </div>
      <div className={`mt-3 grid gap-4 ${extra.aside ? "min-[861px]:@xl:grid-cols-2" : ""}`}>
        <div className="min-w-0">
          <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-2xl border border-wedly-bd bg-wedly-bg-gray p-4 text-wedly-sub max-[861px]:grid-cols-[80px_minmax(0,1fr)]">
            {rows
              .filter((row) => row.value)
              .map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-wedly-hint text-wedly-t2">{row.label}</dt>
                  <dd className={`min-w-0 text-wedly-t1 [overflow-wrap:anywhere] ${row.strong ? "font-semibold" : ""}`}>{row.value}</dd>
                </div>
              ))}
          </dl>
          {brief.humanCheck.length > 0 && (
            <div className="mt-3">
              <h3 className="text-wedly-sub font-semibold text-wedly-t1">통화에서 확인할 것</h3>
              <ul className="mt-2 grid gap-2 text-wedly-sub text-wedly-t1">
                {brief.humanCheck.map((line, index) => (
                  <li key={`${index}-${line}`} className="flex items-start gap-2">
                    <span aria-hidden className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-wedly-gold text-wedly-label font-bold text-wedly-navy">
                      ?
                    </span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {extra.aside && <div className="min-w-0">{extra.aside}</div>}
      </div>
    </section>
  );
}
