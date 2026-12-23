"use client";

// 펼친 표 둘 — 공고 하나를 펼친 「업체 표」(정책별 고객사)와 업체 하나를 펼친 「공고 표」(연락 예정 업체·캘린더 고른 업체).
// 읽기·누르기 처리는 보드가 쥐고 이 표들은 받은 값을 그린다(그래서 그려서 잴 수 있다). 표가 갖는 상태는 줄마다 「확인할 것」·「자료」 펼침뿐이다.
import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { ACTION_COL, PROGRESS_HINT, TOUCH, DDayBadge, KindChip, PhoneLink, ProgressCell, SupportBadge } from "./DeadlineBits";
import { CheckList, CheckSummary, DismissControl, FoldGroup, TierCell } from "./TierBits";
import { FILES_NOTE, webHref } from "./brief-view";
import { buttonClass } from "./classes";
import { COMMON_COPY, LISTCARD_COPY } from "./guide-copy";
import { announcementsFor, companyLinesBySupport, dateLabel } from "./deadline-view";
import { amountLabel, dismissedTitle, hiddenHint, partitionLines, unstructuredTitle } from "./tier-view";
import type { BriefCompanyRow } from "../../serve/policy-deadline/brief-types";
import type { CheckField, DeadlineTier } from "../../serve/policy-deadline/tier";
import type { CompanyAnnouncementRow, CompanyMatchRow, DismissReason, SortOrder } from "../../serve/policy-deadline/types";

const TH = "bg-wedly-bg-gray px-2.5 py-2 text-left text-wedly-tablehead font-semibold text-wedly-t2";
const TD = "border-b border-wedly-bd px-2.5 py-2 align-top text-wedly-sub";
// 가로 밀기 상자 — relative 라야 안쪽 절대 위치 글자(「업무 현황」 머리 칸의 sr-only)가 이 상자를 기준으로 잡혀 상자 안에서 잘린다.
// 없으면 문서 전체를 기준으로 표 오른쪽 끝 자리에 놓여 좁은 화면의 문서 폭을 늘렸다(2026-11-16 390px 운영 QA — 문서 폭 932px).
const TABLE_BOX = "relative overflow-x-auto bg-white";

// 펼친 업체 표의 칸 — 맞을 확률 순 표와 「원문 확인 필요」·「해당 없음」 묶음 표가 같은 칸·같은 폭을 써서 위아래 줄이 맞는다.
// 마지막 내용 칸(다음 할 일)은 폭을 두지 않아 남는 폭을 가져간다. 확인할 것은 따로 칸을 두지 않고 이 칸 아래 줄에 둔다.
// 「진행상태」 칸은 두지 않는다(2026-11-16 사장님). 엑셀 내려받기 칸은 그대로 둔다.
// 「받을 자료」 칸은 공고 요약을 읽었을 때만 붙는다.
export function companyColumns(showConsultant = true, withDocs = false): { head: string; width: string }[] {
  return [
    { head: "고객사", width: "w-[18%]" },
    ...(showConsultant ? [{ head: "담당", width: "w-[9%]" }] : []),
    { head: "맞을 확률", width: "w-[22%]" },
    ...(withDocs ? [{ head: "받을 서류", width: "w-[136px]" }] : []),
    { head: "다음 할 일", width: "" },
  ];
}

/** 업체 표에 붙는 「자료」 칸의 재료 — 업체마다의 자료 수와, 줄을 펼쳤을 때 그릴 안쪽. */
export interface TableDocs {
  rows: readonly BriefCompanyRow[];
  render: (customerKey: string) => ReactNode;
}

// 펼친 줄 안쪽 — 표가 가로로 밀려도 보이는 폭 안에 남는다(표 상자가 @container).
const EXPANDED = "min-[861px]:sticky min-[861px]:left-2.5 min-[861px]:w-[calc(100cqw-1.25rem)]";

/** 좁은 화면에서는 표를 위아래로 편다 — 옆으로 밀지 않고 업체 하나를 한 덩어리로 읽는다. */
const STACK =
  "max-[861px]:block max-[861px]:[&>thead]:hidden max-[861px]:[&>tbody]:block max-[861px]:[&>tbody>tr]:block max-[861px]:[&>tbody>tr]:border-b max-[861px]:[&>tbody>tr]:border-wedly-bd max-[861px]:[&>tbody>tr]:py-3 max-[861px]:[&>tbody>tr:last-child]:border-b-0 max-[861px]:[&>tbody>tr>td]:block max-[861px]:[&>tbody>tr>td]:border-0 max-[861px]:[&>tbody>tr>td]:px-0 max-[861px]:[&>tbody>tr>td]:py-1 max-[861px]:[&>tbody>tr>td]:text-left";

/** 「받을 서류」 칸 — 서류를 셀 수 있으면 받을 수를 적은 단추, 아니면 까닭. 이름은 단추를 눌러 펼친 줄에 있다. */
function DocsCell({ name, row, open, controls, onToggle }: { name: string; row: BriefCompanyRow | undefined; open: boolean; controls: string; onToggle: () => void }) {
  if (!row) return <span className="text-wedly-muted">-</span>;
  const known = row.files === "ok";
  const label = known ? `받을 서류 ${row.counts.need}개` : "필요한 서류 보기";
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={controls} aria-label={known ? `${name} ${label}, 가진 서류 ${row.counts.have}개` : `${name} ${label}`} className={buttonClass("secondary", "xs", `whitespace-nowrap ${TOUCH}`)} onClick={onToggle}>
        {label}
        <ChevronDown aria-hidden className={`ml-1 h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-out ${open ? "rotate-180" : ""}`} />
      </button>
      {row.files !== "ok" && <span className="mt-1 block break-keep text-wedly-hint text-wedly-t2">{FILES_NOTE[row.files]}</span>}
      {known && row.counts.check > 0 && <span className="mt-1 block text-wedly-hint text-wedly-t1">{`다시 확인할 서류 ${row.counts.check}개`}</span>}
    </>
  );
}

/** 업체 한 줄 — 「확인할 것」·「자료」를 펼쳤는지는 줄마다 갖는다(다른 줄을 펼쳐도 그대로). */
function CompanyLine({
  row,
  busyKey,
  bucketKey,
  showConsultant,
  canProgress,
  onDetail,
  onProgress,
  onDismiss,
  docs,
}: {
  docs?: TableDocs;
  row: CompanyMatchRow;
  busyKey: string;
  bucketKey: string;
  showConsultant: boolean;
  canProgress: boolean;
  onDetail?: (row: CompanyMatchRow, field?: CheckField) => void;
  onProgress: (row: CompanyMatchRow) => void;
  onDismiss?: (row: CompanyMatchRow, reason: DismissReason | null) => void | Promise<unknown>;
}) {
  const [checkOpen, setCheckOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const docsId = useId();
  // 「업무 현황에 추가」와 「해당 없음」은 같은 업체·공고를 누르므로 바쁜 값이 같다.
  const busy = busyKey === `${row.customerKey}|${bucketKey}`;
  const dismiss = onDismiss ? (reason: DismissReason | null) => onDismiss(row, reason) : undefined;
  const line = (
    <tr>
      <td className={TD}>
        {onDetail ? (
          <button
            type="button"
            title="고객사 상세 열기"
            onClick={() => onDetail(row)}
            className="break-keep rounded-sm text-left font-semibold text-wedly-navy underline-offset-2 hover:text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent"
          >
            {row.companyName}
          </button>
        ) : (
          <span className="break-keep font-semibold text-wedly-navy">{row.companyName}</span>
        )}
        {row.phone && <div className="mt-0.5"><PhoneLink name={row.companyName} phone={row.phone} /></div>}
      </td>
      {showConsultant && <td className={TD}><span className="text-wedly-muted min-[861px]:hidden">담당 </span>{row.consultant || <span className="text-wedly-red-ink">담당 없음</span>}</td>}
      <td className={TD}>
        <TierCell tier={row.tier} unstructured={row.unstructured} tierReason={row.tierReason} />
      </td>
      {docs && (
        <td className={TD}>
          <DocsCell
            name={row.companyName}
            row={docs.rows.find((d) => d.customerKey === row.customerKey)}
            open={docsOpen}
            controls={docsId}
            onToggle={() => setDocsOpen((v) => !v)}
          />
        </td>
      )}
      <td className={TD}>
        {row.nextAction && <p className="break-keep text-wedly-t1">{row.nextAction}</p>}
        {row.checkCount > 0 && (
          <div className="mt-1">
            <CheckSummary checkItems={row.checkItems} checkCount={row.checkCount} said={row.nextAction} open={checkOpen} onToggle={() => setCheckOpen((v) => !v)} />
          </div>
        )}
        {checkOpen && (
          <div className="mt-2">
            <CheckList items={row.checkItems} onField={onDetail ? (field) => onDetail(row, field) : undefined} />
          </div>
        )}
      </td>
      <td className={`${TD} text-right`}>
        <div className="flex flex-wrap items-center gap-1.5 min-[861px]:justify-end">
          {row.dismissed ? (
            <DismissControl dismissed={row.dismissed} busy={busy} onDismiss={dismiss} />
          ) : (
            <>
              <ProgressCell inProgress={!!row.progress} busy={busy} canProgress={canProgress} onProgress={() => onProgress(row)} />
              <DismissControl dismissed={null} busy={busy} onDismiss={dismiss} />
            </>
          )}
        </div>
      </td>
    </tr>
  );
  return (
    <>
      {line}
      {docs && docsOpen && (
        <tr id={docsId}>
          <td colSpan={companyColumns(showConsultant, true).length + 1} className={`${TD} bg-wedly-bg-page`}>
            <div className={EXPANDED}>{docs.render(row.customerKey)}</div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * 공고 하나의 업체 표 — 맞을 확률 순(받은 순서 그대로)으로 줄마다 단계 딱지·근거·다음 할 일·확인할 것을 보인다.
 * 상호명을 누르면 업체 상세(`onDetail` 이 있을 때만 단추, 없으면 글자). 「원문 확인 필요」·「해당 없음」 묶음도 같은 표 모양이다.
 */
export function CompanyTable({
  rows,
  busyKey,
  bucketKey,
  showConsultant = true,
  canProgress = true,
  onDetail,
  onProgress,
  onDismiss,
  docs,
}: {
  rows: CompanyMatchRow[];
  /** 있으면 「자료」 칸을 그린다 — 공고 요약을 읽기 전에는 넘기지 않는다. */
  docs?: TableDocs;
  busyKey: string;
  bucketKey: string;
  showConsultant?: boolean;
  /** 끄면 「업무 현황에 추가」 단추를 그리지 않는다(업무 현황을 만들 권한이 없는 사람). 기본은 켬. */
  canProgress?: boolean;
  /** 상호명은 칸 없이, 확인할 것의 업체 항목 이름은 그 칸(`field`)과 함께 부른다. */
  onDetail?: (row: CompanyMatchRow, field?: CheckField) => void;
  onProgress: (row: CompanyMatchRow) => void;
  /** 없으면 「해당 없음」 단추를 그리지 않는다(남긴 기록은 그대로 보인다). reason 이 null 이면 되돌리기. */
  onDismiss?: (row: CompanyMatchRow, reason: DismissReason | null) => void | Promise<unknown>;
}) {
  const cols = companyColumns(showConsultant, !!docs);
  return (
    <div className={docs ? `${TABLE_BOX} @container` : TABLE_BOX}>
      <table className={`w-full ${docs ? "min-[861px]:min-w-[960px]" : "min-[861px]:min-w-[820px]"} ${STACK} table-fixed border-collapse [&_tr:last-child>td]:border-b-0`}>
        <colgroup>
          {cols.map((c) => <col key={c.head} className={c.width} />)}
          <col className={ACTION_COL} />
        </colgroup>
        <thead className="text-wedly-tablehead">
          <tr>
            {cols.map((c) => <th key={c.head} className={TH}>{c.head}</th>)}
            <th className={TH}><span className="sr-only">업무 현황</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <CompanyLine
              key={row.customerKey}
              row={row}
              busyKey={busyKey}
              bucketKey={bucketKey}
              showConsultant={showConsultant}
              canProgress={canProgress}
              onDetail={onDetail}
              onProgress={onProgress}
              onDismiss={onDismiss}
              docs={docs}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 업체 하나를 펼쳐 읽은 공고의 읽기 상태 — rows 는 서버가 세운 순서(맞을 확률 순·마감 순), dismissed 는 「해당 없음」 줄(마감 가까운 순). */
export type CompanyState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; rows: CompanyAnnouncementRow[]; dismissed: CompanyAnnouncementRow[] };

// 펼친 공고 표의 칸 — 맞을 확률 순 표와 「원문 확인 필요」·「해당 없음」 묶음 표가 같은 칸·같은 폭을 써서 위아래 줄이 맞는다.
// 공고명은 폭을 두지 않아 남는 폭을 가져간다. 종류는 공고명 아래 줄, 확인할 것은 「다음 할 일」 칸 아래 줄에 있다.
// 줄 높이가 있어 처리 단추는 세로로 쌓는다 — 그만큼 마지막 칸이 좁다.
const CONTACT_ACTION_COL = "w-[150px]";
const CONTACT_COLUMNS: { head: string; width: string }[] = [
  { head: "정책", width: "" },
  { head: "마감", width: "w-[104px]" },
  { head: "맞을 확률", width: "w-[22%]" },
  { head: "다음 할 일", width: "w-[24%]" },
];

/** 공고 한 줄 — 「확인할 것」을 펼쳤는지는 줄마다 갖는다. 펼치면 바로 아래에 표 폭 전체 줄이 하나 더 붙는다. */
function AnnouncementLine({
  a,
  busy,
  canProgress,
  onProgress,
  onField,
  onDismiss,
  renderBrief,
}: {
  renderBrief?: (announcement: CompanyAnnouncementRow) => ReactNode;
  a: CompanyAnnouncementRow;
  busy: boolean;
  canProgress: boolean;
  onProgress: (announcement: CompanyAnnouncementRow) => void;
  onField?: (field: CheckField) => void;
  onDismiss?: (announcement: CompanyAnnouncementRow, reason: DismissReason | null) => void | Promise<unknown>;
}) {
  const [checkOpen, setCheckOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const briefId = useId();
  const title = a.title || COMMON_COPY.untitled;
  const source = webHref(a.url);
  const amount = amountLabel(a.amountMaxWon);
  const dismiss = onDismiss ? (reason: DismissReason | null) => onDismiss(a, reason) : undefined;
  return (
    <>
      <tr>
        <td className={TD}>
          {source ? (
            <a href={source} target="_blank" rel="noopener noreferrer" aria-label={`${title} 공고 원문 열기`} className="font-semibold text-wedly-navy hover:underline">
              {title}
              <span className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap align-middle text-wedly-hint font-normal text-wedly-accent-ink">
                <ExternalLink size={11} aria-hidden />원문
              </span>
            </a>
          ) : (
            <span className="font-semibold text-wedly-navy">{title}</span>
          )}
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-wedly-hint text-wedly-t2">
            {a.supportType ? <SupportBadge type={a.supportType} /> : <KindChip category={a.category} />}
            {a.agency && <span>{a.agency}</span>}
            {amount && <span>{`지원 금액 ${amount}`}</span>}
          </span>
          {renderBrief && (
            <button
              type="button"
              aria-expanded={briefOpen}
              aria-controls={briefId}
              aria-label={`${title} 정책 내용·받을 서류 ${briefOpen ? "접기" : "보기"}`}
              className={buttonClass("secondary", "xs", `mt-1.5 ${TOUCH}`)}
              onClick={() => setBriefOpen((v) => !v)}
            >
              {briefOpen ? LISTCARD_COPY.briefClose : LISTCARD_COPY.briefOpen}
            </button>
          )}
        </td>
        <td className={`${TD} whitespace-nowrap`}>
          <span className="flex items-center gap-2 min-[861px]:flex-col min-[861px]:items-start min-[861px]:gap-1">
            <DDayBadge dDay={a.dDay} />
            {a.applyEnd && <span className="text-wedly-hint text-wedly-t2">{dateLabel(a.applyEnd)}</span>}
          </span>
        </td>
        <td className={TD}>
          <TierCell tier={a.tier} unstructured={a.unstructured} tierReason={a.tierReason} />
        </td>
        <td className={TD}>
          {a.nextAction && <p className="break-keep text-wedly-t1">{a.nextAction}</p>}
          {a.checkCount > 0 && (
            <div className="mt-1">
              <CheckSummary checkItems={a.checkItems} checkCount={a.checkCount} said={a.nextAction} open={checkOpen} onToggle={() => setCheckOpen((v) => !v)} />
            </div>
          )}
        </td>
        <td className={`${TD} text-right`}>
          <div className="flex flex-wrap gap-1.5 min-[861px]:flex-col min-[861px]:items-end">
            {a.dismissed ? (
              <DismissControl dismissed={a.dismissed} busy={busy} onDismiss={dismiss} />
            ) : (
              <>
                <ProgressCell inProgress={!!a.progress} busy={busy} canProgress={canProgress} onProgress={() => onProgress(a)} />
                <DismissControl dismissed={null} busy={busy} onDismiss={dismiss} />
              </>
            )}
          </div>
        </td>
      </tr>
      {/* 연락 예정 표는 칸이 좁아 좁은 칸 안에 목록을 넣지 않고 표 폭 전체를 쓴다. */}
      {checkOpen && (
        <tr>
          <td colSpan={CONTACT_COLUMNS.length + 1} className={`${TD} bg-wedly-bg-page`}>
            <CheckList items={a.checkItems} onField={onField} />
          </td>
        </tr>
      )}
      {renderBrief && briefOpen && (
        <tr id={briefId}>
          <td colSpan={CONTACT_COLUMNS.length + 1} className={`${TD} bg-wedly-bg-page`}>
            <div className={EXPANDED}>{renderBrief(a)}</div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * 업체 하나의 공고 표 — 받은 순서 그대로(맞을 확률 순·마감 순) 줄마다 마감·단계 딱지와 근거·다음 할 일·확인할 것·업무 현황을 보인다.
 * 공고명 아래에 종류·기관·지원 금액을 두고, 「해당 없음」 줄은 사유 기록과 「되돌리기」만 보인다(`onDismiss` 가 없으면 기록만).
 * 「원문 확인 필요」·「해당 없음」 묶음도 같은 표 모양이다.
 */
export function ContactAnnouncementTable({
  rows,
  customerKey,
  busyKey,
  canProgress = true,
  onProgress,
  onField,
  onDismiss,
  renderBrief,
}: {
  /** 있으면 공고 줄마다 「자료·내용」 단추를 그리고, 누르면 그 줄 아래에 그 값을 편다. */
  renderBrief?: (announcement: CompanyAnnouncementRow) => ReactNode;
  rows: CompanyAnnouncementRow[];
  customerKey: string;
  busyKey: string;
  /** 끄면 「업무 현황에 추가」 단추를 그리지 않는다(업무 현황을 만들 권한이 없는 사람). 기본은 켬. */
  canProgress?: boolean;
  onProgress: (announcement: CompanyAnnouncementRow) => void;
  /** 확인할 것의 업체 항목 이름을 누르면 그 칸(`field`)을 부른다. 없으면 이름은 글자다. */
  onField?: (field: CheckField) => void;
  /** 없으면 「해당 없음」 단추를 그리지 않는다(남긴 기록은 그대로 보인다). reason 이 null 이면 되돌리기. */
  onDismiss?: (announcement: CompanyAnnouncementRow, reason: DismissReason | null) => void | Promise<unknown>;
}) {
  return (
    <div className={renderBrief ? `${TABLE_BOX} @container` : TABLE_BOX}>
      <table className={`w-full min-[861px]:min-w-[1060px] ${STACK} table-fixed border-collapse lg:min-w-[840px] [&_tr:last-child>td]:border-b-0`}>
        <colgroup>
          {CONTACT_COLUMNS.map((c) => <col key={c.head} className={c.width} />)}
          <col className={CONTACT_ACTION_COL} />
        </colgroup>
        <thead className="text-wedly-tablehead">
          <tr>
            {CONTACT_COLUMNS.map((c) => <th key={c.head} className={TH}>{c.head}</th>)}
            <th className={TH}><span className="sr-only">업무 현황</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <AnnouncementLine
              key={a.bucketKey}
              a={a}
              busy={busyKey === `${customerKey}|${a.bucketKey}`}
              canProgress={canProgress}
              onProgress={onProgress}
              onField={onField}
              onDismiss={onDismiss}
              renderBrief={renderBrief}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 펼친 업체의 안쪽 — 읽는 중 · 오류(다시 불러오기) · 「업체 상세 열기」 · 맞을 확률 순 공고 표 · 고르지 않은 단계라 숨긴 공고 수 ·
 * 「원문 확인 필요」·「해당 없음」 접힌 묶음. 종류 거르기(kind)에 맞는 공고만 보이고, 고른 단계(tiers)에 없는 공고는 숨기고 몇 건인지만 알린다.
 * 연락 예정 업체 목록의 펼친 줄과 캘린더의 「고른 업체」 판이 같은 안쪽을 쓴다.
 */
export function CompanyAnnouncementsPanel({
  state,
  kind,
  sort = "tier",
  customerKey,
  busyKey,
  tiers,
  canProgress = true,
  onProgress,
  onField,
  onDismiss,
  onOpenCompany,
  onRetry,
  renderBrief,
  name = "",
  phone,
}: {
  /** 전화 단추가 읽어 줄 상호와 대표 전화. */
  name?: string;
  phone?: string | null;
  /** 공고 줄을 펼친 「자료·내용」 — 없으면 단추를 그리지 않는다. */
  renderBrief?: (announcement: CompanyAnnouncementRow) => ReactNode;
  state: CompanyState | undefined;
  kind: string;
  /** 지금 순서 — 지원 형태로 다시 앉힐지 정한다(companyLinesBySupport). */
  sort?: SortOrder;
  customerKey: string;
  busyKey: string;
  /** 고른 맞을 확률 단계 — 이 밖의 단계 공고는 표에서 숨긴다. */
  tiers: readonly DeadlineTier[];
  /** 끄면 「업무 현황에 추가」 단추를 그리지 않는다(업무 현황을 만들 권한이 없는 사람). 기본은 켬. */
  canProgress?: boolean;
  onProgress: (announcement: CompanyAnnouncementRow) => void;
  /** 확인할 것의 업체 항목 이름을 누르면 그 칸(`field`)을 부른다. 없으면 이름은 글자다. */
  onField?: (field: CheckField) => void;
  /** 없으면 「해당 없음」 단추를 그리지 않는다(남긴 기록은 그대로 보인다). reason 이 null 이면 되돌리기. */
  onDismiss?: (announcement: CompanyAnnouncementRow, reason: DismissReason | null) => void;
  /** 있으면 표 위에 「업체 상세 열기」 단추를 그린다 — 칸 없이 그 업체 상세를 연다. */
  onOpenCompany?: () => void;
  onRetry: () => void;
}) {
  if (!state || state.status === "loading") {
    return <p className="py-2 text-wedly-sub text-wedly-muted" role="status">정책을 불러오고 있습니다.</p>;
  }
  if (state.status === "error") {
    return (
      <p className="flex flex-wrap items-center gap-2 py-2 text-wedly-sub text-wedly-red-ink" role="alert">
        {state.message}
        <button type="button" className={buttonClass("secondary", "xs")} onClick={onRetry}>다시 불러오기</button>
      </p>
    );
  }
  const rows = announcementsFor(state.rows, kind);
  const parts = partitionLines(rows, tiers);
  const dismissed = [...parts.dismissed, ...announcementsFor(state.dismissed, kind)];
  const hint = hiddenHint(parts.hidden, "정책", tiers);
  const table = (list: CompanyAnnouncementRow[]) => (
    <ContactAnnouncementTable
      rows={list}
      customerKey={customerKey}
      busyKey={busyKey}
      canProgress={canProgress}
      onProgress={onProgress}
      onField={onField}
      onDismiss={onDismiss}
      renderBrief={renderBrief}
    />
  );
  return (
    <>
      <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <p className="text-wedly-sub font-semibold text-wedly-navy">
          {LISTCARD_COPY.policies} <span className="tabular-nums">{parts.main.length}건</span>
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <PhoneLink name={name} phone={phone} className="text-wedly-sub font-semibold" />
          {onOpenCompany && (
            <button type="button" className={buttonClass("secondary", "xs", TOUCH)} onClick={onOpenCompany}>고객사 상세 열기</button>
          )}
        </div>
      </div>
      {parts.main.length > 0 && table(companyLinesBySupport(parts.main, kind, sort))}
      {canProgress && rows.length > 0 && <p className="mt-2 text-wedly-hint text-wedly-t2">{PROGRESS_HINT}.</p>}
      {hint && <p className="mt-1 text-wedly-hint text-wedly-t2">{hint}.</p>}
      {parts.unstructured.length > 0 && (
        <div className="mt-2.5">
          <FoldGroup key="unstructured" title={unstructuredTitle(parts.unstructured.length, "정책")} defaultOpen={parts.main.length === 0}>
            {table(companyLinesBySupport(parts.unstructured, kind, sort))}
          </FoldGroup>
        </div>
      )}
      {dismissed.length > 0 && (
        <div className="mt-2.5">
          <FoldGroup key="dismissed" title={dismissedTitle(dismissed.length, "정책")}>
            {table(dismissed)}
          </FoldGroup>
        </div>
      )}
      {rows.length === 0 && dismissed.length === 0 && <p className="py-2 text-wedly-sub text-wedly-t2">지금 고른 필터에 맞는 정책이 없습니다.</p>}
    </>
  );
}
