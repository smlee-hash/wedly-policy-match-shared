"use client";

// 연도가 바뀐 짝 공고를 알리는 두 조각 — 새 공고에는 작년과의 대조표, 작년 공고에는 갱신 필요 안내(누르면 같은 대조표).
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { EditionChange, EditionInfo, EditionRow } from "../../serve/edition";

/** 표에 처음 보이는 줄 수 — 넘치면 단추로 편다. */
const ROW_PREVIEW = 12;

const CHANGE_FACE: Record<Exclude<EditionChange, "same">, { word: string; cls: string }> = {
  changed: { word: "바뀜", cls: "text-wedly-gold-ink" },
  added: { word: "올해 새로 적힘", cls: "text-wedly-green-ink" },
  removed: { word: "올해 공고에 없음", cls: "text-wedly-red-ink" },
};

const LINK = "text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent";
const CELL_TEXT = "min-w-[160px] whitespace-pre-line break-keep break-words px-3 py-2.5";
const NOTE = "mt-2 break-keep text-xs leading-[18px] text-wedly-t2";

const isHttpUrl = (v: string): boolean => /^https?:\/\//i.test(v.trim());

const CHANGES: readonly unknown[] = ["same", ...Object.keys(CHANGE_FACE)];

function isRow(row: unknown): row is EditionRow {
  const r = row as Partial<EditionRow> | null | undefined;
  return (
    typeof r?.label === "string" && typeof r.before === "string" && typeof r.after === "string" &&
    CHANGES.includes(r.change)
  );
}

/** 응답은 믿지 못하는 JSON 이다 — 모양이 어긋나면 반쯤 그리지 않고 통째로 뺀다. */
function isReadable(edition: EditionInfo): boolean {
  const other = edition.counterpart;
  return (
    typeof edition.year === "number" && typeof other?.year === "number" &&
    typeof other.title === "string" && typeof other.url === "string" &&
    Array.isArray(edition.rows) && edition.rows.every(isRow)
  );
}

interface EditionOutdatedLineProps {
  edition: EditionInfo;
  /** 지금 보고 있는 작년 공고의 이름 — 대조표 위에 「2026년: …」로 적는다. */
  title: string;
  defaultOpen?: boolean;
}

export function EditionOutdatedLine({ edition, title, defaultOpen = false }: EditionOutdatedLineProps) {
  const [open, setOpen] = useState(defaultOpen);
  if (edition.role !== "outdated" || !isReadable(edition)) return null;
  const { counterpart, year, rows, conditionsReady } = edition;
  const notice = (
    <div className="flex items-start gap-2 rounded-xl border border-[var(--wedly-gold)]/30 bg-wedly-bg-yellow px-4 py-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-wedly-gold-ink" aria-hidden="true" />
      <div className="min-w-0 text-sm leading-[22px]">
        <p className="break-keep font-semibold text-wedly-t1">
          {`${counterpart.year}년 공고가 나왔습니다. 이 공고는 ${year}년 것이라 갱신이 필요합니다.`}
        </p>
        <p className="mt-1 break-keep break-words text-wedly-t2">{counterpart.title}</p>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`mt-1 ${LINK}`}>
          {open ? "접기" : "새 공고 보기"}
        </button>
      </div>
    </div>
  );
  if (!open) return notice;
  return (
    <div className="space-y-4">
      {notice}
      <div>
        <CompareSection
          prev={{ year, title, url: "" }}
          nextYear={counterpart.year}
          rows={rows}
          conditionsReady={conditionsReady}
        />
        {isHttpUrl(counterpart.url) && (
          <a href={counterpart.url} target="_blank" rel="noreferrer" className={`mt-2 inline-block text-sm leading-[22px] ${LINK}`}>
            새 공고 원문 열기
          </a>
        )}
      </div>
    </div>
  );
}

export function EditionCompareTable({ edition }: { edition: EditionInfo }) {
  if (edition.role !== "current" || !isReadable(edition)) return null;
  const { counterpart, year, rows, conditionsReady } = edition;
  return <CompareSection prev={counterpart} nextYear={year} rows={rows} conditionsReady={conditionsReady} />;
}

interface CompareSectionProps {
  /** 작년 공고 — 지금 보고 있는 공고가 작년 것이면 주소를 비운다(자기 자신으로 가는 링크를 만들지 않는다). */
  prev: { year: number; title: string; url: string };
  nextYear: number;
  rows: EditionRow[];
  conditionsReady: boolean;
}

function CompareSection({ prev, nextYear, rows, conditionsReady }: CompareSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const differing = rows.filter((r) => r.change !== "same");
  const sameCount = rows.length - differing.length;
  const hidden = differing.length - ROW_PREVIEW;
  const shown = expanded ? differing : differing.slice(0, ROW_PREVIEW);
  const prevName = `${prev.year}년: ${prev.title}`;
  return (
    <section className="min-w-0">
      <h3 className="text-wedly-sub font-semibold text-wedly-t1">작년 공고와 달라진 점</h3>
      <p className="mt-1 break-keep break-words text-xs leading-[18px] text-wedly-muted">
        {isHttpUrl(prev.url) ? (
          <a href={prev.url} target="_blank" rel="noreferrer" className={LINK}>{prevName}</a>
        ) : (
          prevName
        )}
      </p>
      {differing.length > 0 && (
        <div className="mt-2 overflow-x-auto rounded-[14px] border border-wedly-bd/60">
          <table className="w-full border-collapse text-left text-sm leading-[22px]">
            <thead className="text-wedly-tablehead">
              <tr className="bg-wedly-bg-gray text-wedly-t2">
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">항목</th>
                <th scope="col" className="px-3 py-2 font-semibold">{`${prev.year}년`}</th>
                <th scope="col" className="px-3 py-2 font-semibold">{`${nextYear}년`}</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">바뀜</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row, i) => {
                const face = CHANGE_FACE[row.change as Exclude<EditionChange, "same">];
                return (
                  <tr key={`${row.label}-${i}`} className="border-t border-wedly-bd/60 align-top">
                    <th scope="row" className="whitespace-nowrap px-3 py-2.5 font-semibold text-wedly-t1">{row.label}</th>
                    <td className={`${CELL_TEXT} text-wedly-t2`}>{row.before || "—"}</td>
                    <td className={`${CELL_TEXT} text-wedly-t1`}>{row.after || "—"}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-semibold leading-[18px] ${face.cls}`}>
                      {face.word}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className={`mt-2 text-xs font-semibold leading-[18px] ${LINK}`}
        >
          {expanded ? "접기" : `나머지 ${hidden}개 보기`}
        </button>
      )}
      {sameCount > 0 && <p className={NOTE}>{`같은 항목 ${sameCount}개`}</p>}
      {differing.some((r) => r.change === "removed") && (
        <p className={NOTE}>「올해 공고에 없음」은 본문에서 찾지 못했다는 뜻입니다. 첨부에만 적혀 있을 수 있습니다.</p>
      )}
      {differing.length === 0 && conditionsReady && (
        <p className={NOTE}>달라진 점을 찾지 못했습니다.</p>
      )}
      {!conditionsReady && <p className={NOTE}>두 공고의 조건을 아직 다 정리하지 못해 조건·서류는 비교하지 않았습니다.</p>}
    </section>
  );
}
