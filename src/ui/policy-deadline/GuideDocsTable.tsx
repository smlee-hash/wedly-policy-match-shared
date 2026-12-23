"use client";

// 「서류 준비」 보기(NO.1061) — 신청하기로 한 업체 × 정책의 서류 마감과 남은 자료. 업체 이름을 누르면 아래에서 표시를 바로 남긴다.
import { Fragment, useEffect, useState } from "react";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideDocsRow } from "../../serve/policy-deadline/guide-types";
import type { ScopeFilter } from "../../serve/policy-deadline/types";
import { Badge } from "../Badge";
import { DOCS_SAVE_NOTE, DocMarkLine, DocsListError } from "./DocsBits";
import { FOCUS, GuideEmpty, GuideLoadFailed, GuideLoading, pillClass, useGuideRead } from "./GuideStates";
import { FILES_NOTE } from "./brief-view";
import { sectionCardClass } from "./classes";
import { fetchGuideDocs } from "./deadline-api";
import type { DeadlineEndpoints } from "./endpoints";
import { docsBadge, docsFilterOf, monthDay, rowWithDocs, type DocsFilter } from "./guide-view";
import type { DocMarks, DocsMarking } from "./useDocMarks";

const FILTERS: { value: DocsFilter | ""; label: string }[] = [
  { value: "", label: "전체" },
  { value: "late", label: "기한 지남" },
  { value: "soon", label: "임박" },
  { value: "ok", label: "여유" },
  { value: "ready", label: "준비 끝" },
];
const HEADS = ["고객사", "정책", "공고 마감", "서류 마감", "준비", "남은 서류", "담당", "상태"];
const CELL = "border-t border-wedly-bg-gray px-3 py-2 align-middle";
const NAMES_SHOWN = 3;

const keyOf = (row: GuideDocsRow): string => JSON.stringify([row.customerKey, row.bucketKey]);
const dayOrAlways = (dateKey: string | null): string => (dateKey === null ? "상시" : monthDay(dateKey));

function leftNames(row: GuideDocsRow): string {
  const names = row.items.filter((item) => item.counted && !item.done).map((item) => item.label);
  if (names.length === 0) return "없음";
  const rest = names.length - NAMES_SHOWN;
  return `${names.slice(0, NAMES_SHOWN).join(", ")}${rest > 0 ? ` 외 ${rest}건` : ""}`;
}

function Line({ row, open, onToggle, marks }: { row: GuideDocsRow; open: boolean; onToggle: () => void; marks: DocsMarking }) {
  const badge = docsBadge(row.ready);
  return (
    <Fragment>
      <tr>
        <td className={CELL}>
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={`min-h-[26px] rounded-wedly-btn text-left font-semibold text-wedly-accent-ink underline transition-colors duration-150 max-[861px]:min-h-10 ${FOCUS}`}
          >
            {row.companyName}
          </button>
        </td>
        <td className={CELL}>{row.title}</td>
        <td className={`${CELL} whitespace-nowrap`}>{dayOrAlways(row.applyEnd)}</td>
        <td className={`${CELL} whitespace-nowrap`}>{dayOrAlways(row.ready.due)}</td>
        <td className={`${CELL} whitespace-nowrap tabular-nums`}>{`${row.ready.done}/${row.ready.total}`}</td>
        <td className={CELL}>{leftNames(row)}</td>
        <td className={`${CELL} whitespace-nowrap`}>{row.owner || "담당 없음"}</td>
        <td className={`${CELL} whitespace-nowrap`}>
          <Badge variant={badge.tone}>{badge.label}</Badge>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={HEADS.length} className="border-t border-wedly-bg-gray px-3 py-2">
            {/* 표를 가로로 밀어도 자료 목록은 왼쪽에 남는다. */}
            <div className="sticky left-3 max-w-xs sm:max-w-xl">
              {row.files !== "ok" && <p className="text-wedly-sub text-wedly-t1">{FILES_NOTE[row.files]}</p>}
              <p className="text-wedly-hint text-wedly-t2">{row.items.length > 0 ? DOCS_SAVE_NOTE : "남은 서류가 없습니다."}</p>
              <ul>
                {row.items.map((item) => (
                  <li key={item.docKey} className="min-w-0 border-t border-wedly-bg-gray py-2 [overflow-wrap:anywhere]">
                    <span className={item.done ? "text-wedly-t2" : "font-semibold"}>{item.label}</span>
                    <DocMarkLine item={item} marks={marks} />
                  </li>
                ))}
              </ul>
              <DocsListError message={marks.listError} />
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
  if (!read.data) return <GuideLoading label="서류 준비 현황을 불러오는 중입니다." />;
  const { view, since } = read.data;
  const rows = view.rows.map((row) => {
    const source = { customerKey: row.customerKey, companyName: row.companyName, files: row.files, items: row.items, unknownFiles: 0, ready: row.ready };
    const docs = marks.resolve(row.customerKey, row.bucketKey, source, since);
    return docs === source ? row : rowWithDocs(row, docs);
  });
  if (rows.length === 0) {
    return <GuideEmpty title="서류를 준비할 정책이 없습니다" note="고객이 신청하기로 하면 여기에 서류 준비 마감과 남은 자료가 나옵니다." />;
  }
  const matching = (value: DocsFilter | "") => (value ? rows.filter((row) => docsFilterOf(row.ready.pace) === value) : rows);
  const shown = filter.value ? rows.filter((row) => filter.pinned.includes(keyOf(row)) || docsFilterOf(row.ready.pace) === filter.value) : rows;
  return (
    <>
      <div role="group" aria-label="서류 상태로 거르기" className="flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.value || "all"}
            type="button"
            aria-pressed={filter.value === item.value}
            className={pillClass(filter.value === item.value)}
            onClick={() => setFilter({ value: item.value, pinned: matching(item.value).map(keyOf) })}
          >
            {`${item.label} ${matching(item.value).length}`}
          </button>
        ))}
      </div>
      <div className={sectionCardClass("none", "min-w-0 break-keep")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-wedly-sub text-wedly-t1">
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
                    이 상태의 정책이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
