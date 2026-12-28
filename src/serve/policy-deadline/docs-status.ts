/**
 * 서류 준비 상태(NO.1061) — 필요한 서류마다 담당자가 남긴 표시를 붙이고, 업체×정책마다 남은 수를 센다.
 */
import type { DocStatus } from "../../engine/required-docs";
import type { IsDayOff } from "./business-days";
import type { BriefDocsFrom } from "./brief-types";
import { docsPaceOf, type DocsPace } from "./docs-due";
import { isOwnRow } from "./owner-name";
import type { DocMark, StoredDocMark } from "./types";

/** 표시까지 붙은 서류 한 줄. */
export type TrackedDoc = DocStatus & {
  mark: DocMark | null;
  /** 서류 마감까지 준비할 것으로 세나 — 안내 줄과 선정 뒤 내는 서류는 세지 않는다. */
  counted: boolean;
  done: boolean;
};

/** 업체×정책 하나의 서류 요약. due 는 서류 준비 마감일(상시는 null). */
export interface DocsSummary {
  due: string | null;
  pace: DocsPace;
  total: number;
  done: number;
  left: number;
}

/** 공고에서 서류 이름을 찾지 못했을 때 넣는 일 — 목록이 비었다고 「준비 끝」으로 보이지 않게 한다. */
export const UNLISTED_DOC: DocStatus = { docKey: "source", label: "공고에 서류 목록이 없음 — 기본 서류부터 준비", state: "check", when: "", note: "" };

const isCounted = (doc: DocStatus): boolean => doc.state !== "notice" && !doc.when.includes("선정 뒤 제출");

export function trackDocs(input: { items: readonly DocStatus[]; marks: ReadonlyMap<string, DocMark>; from: BriefDocsFrom }): TrackedDoc[] {
  const { items, marks, from } = input;
  const listed = from === "none-needed" || items.some(isCounted) ? items : [UNLISTED_DOC, ...items];
  return listed.map((doc) => {
    const mark = marks.get(doc.docKey) ?? null;
    return { ...doc, mark, counted: isCounted(doc), done: doc.state === "have" || mark === "ready" || mark === "skip" };
  });
}

export function docsSummaryOf(input: { items: readonly TrackedDoc[]; due: string | null; today: string; isDayOff: IsDayOff }): DocsSummary {
  const counted = input.items.filter((doc) => doc.counted);
  const done = counted.filter((doc) => doc.done).length;
  const left = counted.length - done;
  return { due: input.due, pace: docsPaceOf({ due: input.due, left, today: input.today, isDayOff: input.isDayOff }), total: counted.length, done, left };
}

/** DB 가 주는 서류 표시 한 줄. 표에는 `state` 가 글자로만 정해져 있다. */
export type DocMarkRow = Omit<StoredDocMark, "state"> & { state: string };

/** 저장한 줄을 지금 업체에 맞춘다 — 별칭 열쇠의 줄도 본 열쇠로 모으고, 업체×정책×서류마다 가장 나중 것만 남긴다. */
export function mergeDocMarks<Row extends DocMarkRow>(
  companies: readonly { customerKey: string; aliases: readonly string[]; companyName: string }[],
  rows: readonly Row[],
): Row[] {
  const byKey = new Map<string, Row[]>();
  for (const row of rows) byKey.set(row.customerKey, [...(byKey.get(row.customerKey) ?? []), row]);
  return companies.flatMap((company) => {
    const own = [...new Set([company.customerKey, ...company.aliases])]
      .flatMap((key) => byKey.get(key) ?? [])
      .filter((row) => isOwnRow(row, company));
    const latest = new Map<string, Row>();
    for (const row of own) {
      const id = JSON.stringify([row.bucketKey, row.docKey]);
      const before = latest.get(id);
      if (!before || before.updatedAt < row.updatedAt) latest.set(id, row);
    }
    return [...latest.values()].filter((row) => row.state !== "none").map((row) => ({ ...row, customerKey: company.customerKey }));
  });
}
