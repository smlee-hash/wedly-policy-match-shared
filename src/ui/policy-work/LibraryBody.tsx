// 자료 카드 하나의 본문 — 「이런 회사만」 · 본문 조각 · 출처.
import type { BodyPiece } from "../../serve/policy-library/body";
import type { PolicyLibraryCard } from "../../serve/policy-library/read";
import { Tag } from "./WorkBits";

function TablePiece({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="표"
      className="overflow-x-auto rounded-lg border border-wedly-bd focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent"
    >
      <table className="w-full border-collapse text-left">
        {head.some(Boolean) && (
          <thead className="bg-wedly-accent text-white text-wedly-tablehead">
            <tr>
              {head.map((cell, i) => (
                <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, line) => (
            <tr key={line}>
              {row.map((cell, i) => (
                <td key={i} className="whitespace-pre-line border-t border-wedly-bg-gray px-3 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Piece({ piece }: { piece: BodyPiece }) {
  switch (piece.type) {
    case "heading":
      return (
        <h4 className="text-wedly-sub font-semibold text-wedly-t1">
          <span className="block text-wedly-sub">{piece.text}</span>
        </h4>
      );
    case "text":
    case "note":
      return <p className="whitespace-pre-line">{piece.text}</p>;
    case "list": {
      const List = piece.ordered ? "ol" : "ul";
      return (
        <List className={`flex flex-col gap-1 pl-5 ${piece.ordered ? "list-decimal" : "list-disc"}`}>
          {piece.items.map((item, i) => (
            <li key={i} className="whitespace-pre-line">
              {item}
            </li>
          ))}
        </List>
      );
    }
    case "table":
      return <TablePiece head={piece.head} rows={piece.rows} />;
    case "gap":
      return <p className="text-wedly-t2">{piece.text}</p>;
  }
}

function Source({ source }: { source: PolicyLibraryCard["source"] }) {
  const { name, ref: place, quote } = source;
  // 응답에서도 거르지만, 누르면 열리는 주소라 그리는 자리에서도 웹 주소만 받는다.
  const url = /^https?:\/\//i.test(source.url) ? source.url : "";
  if (!name && !place && !quote && !url) return null;
  const words = [name, place].filter(Boolean).join(" · ");
  return (
    <div className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-2 gap-y-1 border-t border-wedly-bg-gray pt-2.5 text-wedly-t2">
      <span>출처</span>
      {(words || url) && (
        <p>
          {words}
          {url && (
            <>
              {words && " · "}
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-wedly-accent-ink underline">
                원문 열기<span className="sr-only">(새 창)</span>
              </a>
            </>
          )}
        </p>
      )}
      {quote && <p className="col-start-2 whitespace-pre-line">{`“${quote}”`}</p>}
    </div>
  );
}

export function LibraryBody({ card }: { card: PolicyLibraryCard }) {
  return (
    // 본문에 그대로 적힌 긴 주소가 잘려 나가지 않게 break-words 를 함께 둔다.
    <div className="flex flex-col gap-2.5 break-keep break-words px-4 pb-4 pt-1 text-wedly-sub text-wedly-t1">
      {card.onlyFor && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
          <Tag tone="blue">이런 회사만</Tag>
          <p className="whitespace-pre-line">{card.onlyFor}</p>
        </div>
      )}
      {card.body.map((piece, i) => (
        <Piece key={i} piece={piece} />
      ))}
      <Source source={card.source} />
    </div>
  );
}
