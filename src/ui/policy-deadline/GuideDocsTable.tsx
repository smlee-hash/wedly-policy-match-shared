"use client";

// 「서류 준비」 보기(NO.1061) — 신청하기로 한 업체 × 정책의 서류 마감과 남은 자료. 업체 이름을 누르면 아래에서 표시를 바로 남긴다.
import { Fragment, useEffect, useState } from "react";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideDocsRow } from "../../serve/policy-deadline/guide-types";
import { DOCS_DUE_RULES } from "../../serve/policy-deadline/docs-due";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { DocMarkLine, DocsListError } from "./DocsBits";
import { CellName, FLOW_TABLE, FOCUS, FULL_CELL, GuideEmpty, GuideLoadFailed, GuideLoading, pillClass, useGuideRead } from "./GuideStates";
import { sectionCardClass } from "./classes";
import { fetchGuideDocs } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { COMMON_COPY, DOCS_COPY, FILES_COPY, TABLE_COPY } from "./guide-copy";
import { docsBadge, docsFilterOf, monthDay, rowWithDocs, type DocsFilter } from "./guide-view";
import type { DocMarks, DocsMarking } from "./useDocMarks";

const FILTERS: { value: DocsFilter | ""; label: string }[] = [
  { value: "", label: TABLE_COPY.filters.all },
  { value: "late", label: TABLE_COPY.filters.late },
  { value: "soon", label: TABLE_COPY.filters.soon },
  { value: "ok", label: TABLE_COPY.filters.ok },
  { value: "ready", label: TABLE_COPY.filters.ready },
];
const HEADS = TABLE_COPY.heads;
const CELL = "border-t border-wedly-bg-gray px-3 py-2 align-middle";
const SMALL = "block text-wedly-hint text-wedly-t2";
const NAMES_SHOWN = 3;

const keyOf = (row: GuideDocsRow): string => JSON.stringify([row.customerKey, row.bucketKey]);
const dayOrAlways = (dateKey: string | null): string => (dateKey === null ? COMMON_COPY.always : monthDay(dateKey));

function leftNames(row: GuideDocsRow): string {
  const names = row.items.filter((item) => item.counted && !item.done).map((item) => item.label);
  if (names.length === 0) return TABLE_COPY.none;
  const rest = names.length - NAMES_SHOWN;
  return `${names.slice(0, NAMES_SHOWN).join(", ")}${rest > 0 ? TABLE_COPY.more(rest) : ""}`;
}

function Line({ row, open, onToggle, marks }: { row: GuideDocsRow; open: boolean; onToggle: () => void; marks?: DocsMarking }) {
  const badge = docsBadge(row.ready);
  return (
    <Fragment>
      <tr>
        <td className={`${CELL} whitespace-nowrap`}>
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={`min-h-[26px] rounded-wedly-btn text-left font-semibold text-wedly-accent-ink underline transition-colors duration-150 max-[861px]:min-h-10 ${FOCUS}`}
          >
            {row.companyName}
          </button>
          <span className={SMALL}>{row.owner ? TABLE_COPY.ownerLine(row.owner) : TABLE_COPY.noOwner}</span>
        </td>
        <td className={`${CELL} whitespace-nowrap`}>
          <Badge variant={badge.tone}>{badge.label}</Badge>
        </td>
        <td className={`${CELL} whitespace-nowrap font-semibold tabular-nums`}>
          <CellName>{HEADS[2]}</CellName>
          {dayOrAlways(row.ready.due)}
        </td>
        <td className={`${CELL} whitespace-nowrap tabular-nums`}>
          <CellName>{HEADS[3]}</CellName>
          {`${row.ready.done}/${row.ready.total}`}
        </td>
        <td className={`${CELL} ${FULL_CELL}`}>
          <CellName>{HEADS[4]}</CellName>
          {leftNames(row)}
          {row.ready.pace === "late" && row.ready.left > 0 && <span className="block text-wedly-hint font-semibold text-wedly-red-ink">{TABLE_COPY.lateDo}</span>}
        </td>
        <td className={`${CELL} ${FULL_CELL}`}>
          <CellName>{HEADS[5]}</CellName>
          {row.title}
          <span className={SMALL}>{TABLE_COPY.endLine(dayOrAlways(row.applyEnd))}</span>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={HEADS.length} className={`border-t border-wedly-bg-gray px-3 py-2 ${FULL_CELL}`}>
            <div className="max-w-xl">
              {row.files !== "ok" && <p className="text-wedly-sub text-wedly-t1">{FILES_COPY[row.files]}</p>}
              {(marks || row.items.length === 0) && (
                <p className="text-wedly-hint text-wedly-t2">{row.items.length > 0 ? DOCS_COPY.saveNote : TABLE_COPY.noneLeft}</p>
              )}
              <ul>
                {row.items.map((item) => (
                  <li key={item.docKey} className="min-w-0 border-t border-wedly-bg-gray py-2 [overflow-wrap:anywhere]">
                    <span className={item.done ? "text-wedly-t2" : "font-semibold"}>{item.label}</span>
                    {marks && <DocMarkLine item={item} marks={marks} className="mt-1" />}
                  </li>
                ))}
              </ul>
              {marks && <DocsListError message={marks.listError} />}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export default function GuideDocsTable({
  endpoints,
  scope,
  owner,
  revision,
  onOwners,
  marks,
  afterMark,
}: {
  endpoints: DeadlineEndpoints;
  scope?: ScopeFilter;
  owner: string;
  revision: number;
  /** 담당 고르기 칸에 쓸 이름 — 읽은 뒤 위로 올린다. */
  onOwners: (owners: string[]) => void;
  marks: DocMarks;
  /** 저장이 끝난 뒤 — 오늘 목록의 줄을 맞춘다. */
  afterMark: (customerKey: string) => (docs: BriefCompanyDocs) => void;
}) {
  // 거르기를 고른 때에 들어 있던 줄은 상태가 바뀌어도 그 자리에 남긴다.
  const [filter, setFilter] = useState<{ value: DocsFilter | ""; pinned: string[] }>({ value: "", pinned: [] });
  const [openKey, setOpenKey] = useState("");
  const read = useGuideRead(
    (signal) => {
      const since = marks.stamp();
      return fetchGuideDocs(endpoints, { scope, owner }, signal).then((view) => ({ view, since }));
    },
    JSON.stringify([scope ?? "", owner, revision]),
  );
  const owners = read.data?.view.owners;

  useEffect(() => {
    if (owners) onOwners(owners);
  }, [owners]);

  if (read.error) return <GuideLoadFailed message={read.error} onRetry={read.retry} />;
  if (!read.data) return <GuideLoading label={TABLE_COPY.loading} />;
  const { view, since } = read.data;
  const rows = view.rows.map((row) => {
    const source = { customerKey: row.customerKey, companyName: row.companyName, files: row.files, items: row.items, unknownFiles: 0, ready: row.ready };
    const docs = marks.resolve(row.customerKey, row.bucketKey, source, since);
    return docs === source ? row : rowWithDocs(row, docs);
  });
  if (rows.length === 0) {
    return <GuideEmpty title={TABLE_COPY.emptyTitle} note={TABLE_COPY.emptyNote} />;
  }
  const matching = (value: DocsFilter | "") => (value ? rows.filter((row) => docsFilterOf(row.ready.pace) === value) : rows);
  const shown = filter.value ? rows.filter((row) => filter.pinned.includes(keyOf(row)) || docsFilterOf(row.ready.pace) === filter.value) : rows;
  return (
    <div className={sectionCardClass("none", "min-w-0 overflow-hidden break-keep")}>
      <p className="px-4 pt-4 text-wedly-sub text-wedly-t1">{DOCS_COPY.dueRule(DOCS_DUE_RULES.leadDays, marks.canWrite)}</p>
      <div role="group" aria-label={TABLE_COPY.filterLabel} className="flex flex-wrap gap-1.5 px-4 py-3">
        {FILTERS.map((item) => (
          <button
            key={item.value || "all"}
            type="button"
            aria-pressed={filter.value === item.value}
            className={pillClass(filter.value === item.value)}
            onClick={() => setFilter({ value: item.value, pinned: matching(item.value).map(keyOf) })}
          >
            {TABLE_COPY.filterCount(item.label, matching(item.value).length)}
          </button>
        ))}
      </div>
        <div className="overflow-x-auto">
          <table className={`w-full min-[861px]:min-w-[760px] ${FLOW_TABLE} border-collapse text-left text-wedly-sub text-wedly-t1`}>
            <thead className="bg-wedly-accent text-wedly-tablehead text-white">
              <tr>
                {HEADS.map((head) => (
                  <th key={head} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-semibold">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const key = keyOf(row);
                return (
                  <Line
                    key={key}
                    row={row}
                    open={openKey === key}
                    onToggle={() => setOpenKey(openKey === key ? "" : key)}
                    marks={marks.controls(row.customerKey, row.bucketKey, afterMark(row.customerKey))}
                  />
                );
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={HEADS.length} className={`${CELL} text-wedly-t2`}>
                    {TABLE_COPY.emptyFilter}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
    </div>
  );
}
