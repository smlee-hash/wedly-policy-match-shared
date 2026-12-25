import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { EditionInfo, EditionRow } from "../../serve/edition";
import { EditionCompareTable, EditionOutdatedLine } from "./EditionNotice";

/** DetailPanel 은 공고를 불러온 뒤에야 본문을 그린다(jsdom 없음) — 조각은 그려서 재고, 배선은 소스 글자로 잰다. */
const RAW색 =
  /(?:^|["\s])(?:bg|text|border|from|to)-(?:green|amber|red|sky|blue|indigo|violet|pink|gray|slate|zinc|orange|yellow|lime|emerald|teal|cyan|rose|fuchsia)-(?:50|100|200|300|400|500|600|700|800|900)\b/;
const 이모지 = /\p{Extended_Pictographic}/u;

const 줄 = (change: EditionRow["change"], label = "한도"): EditionRow => ({ label, before: "작년 글", after: "올해 글", change });

const 판 = (over: Partial<EditionInfo> = {}): EditionInfo => ({
  role: "current",
  year: 2027,
  counterpart: {
    id: "prev",
    title: "2026년 중소기업 정책자금 융자계획 변경 공고",
    agency: "중소벤처기업부",
    url: "https://example.kr/a/2026",
    year: 2026,
    applyPeriodText: "",
  },
  rows: [줄("changed")],
  conditionsReady: true,
  ...over,
});
const 작년판 = (url = "https://example.kr/a/2027"): EditionInfo =>
  판({
    role: "outdated",
    year: 2026,
    rows: [줄("changed", "업력"), 줄("same", "금리")],
    counterpart: { ...판().counterpart, title: "2027년도 중소기업 정책자금 융자계획 공고", year: 2027, url },
  });

const 이공고 = "2026년 이 공고의 이름";
const 갱신줄 = (edition: EditionInfo, open = false) =>
  renderToStaticMarkup(<EditionOutdatedLine edition={edition} title={이공고} defaultOpen={open} />);
const 대조표 = (edition: EditionInfo) => renderToStaticMarkup(<EditionCompareTable edition={edition} />);
const 줄수 = (html: string) => (html.match(/<th scope="row"/g) ?? []).length;

describe("EditionOutdatedLine — 작년 공고의 갱신 필요 줄", () => {
  it("새 공고 연도·제목을 알리고, 비교는 접어 둔다", () => {
    const html = 갱신줄(작년판());
    expect(html).toContain("2027년 공고가 나왔습니다. 이 공고는 2026년 것이라 갱신이 필요합니다.");
    expect(html).toContain("2027년도 중소기업 정책자금 융자계획 공고");
    expect(html).toContain("bg-wedly-bg-yellow");
    expect(html).toMatch(/aria-expanded="false"[^>]*>새 공고 보기</);
    expect(html).not.toContain("작년 공고와 달라진 점");
    expect(html).not.toContain("<a ");
  });

  it("펼치면 이 공고(왼쪽)와 새 공고(오른쪽)를 견주고, 단추는 「접기」가 된다", () => {
    const html = 갱신줄(작년판(), true);
    expect(html).toMatch(/aria-expanded="true"[^>]*>접기</);
    expect(html.indexOf("작년 공고와 달라진 점")).toBeGreaterThan(html.indexOf("접기"));
    expect(html).toContain(`2026년: ${이공고}`);
    expect(html.indexOf(">2026년<")).toBeGreaterThan(-1);
    expect(html.indexOf(">2027년<")).toBeGreaterThan(html.indexOf(">2026년<"));
    expect(html).toContain("같은 항목 1개");
    expect(html).toContain('href="https://example.kr/a/2027" target="_blank" rel="noreferrer"');
    expect(html).toContain("새 공고 원문 열기");
  });

  it("주소가 http(s) 가 아니면 링크를 만들지 않는다", () => {
    const html = 갱신줄(작년판("javascript:alert(1)"), true);
    expect(html).not.toContain("<a ");
    expect(html).toContain("갱신이 필요합니다");
  });

  it("새 공고(current)에는 그리지 않는다", () => {
    expect(갱신줄(판(), true)).toBe("");
  });
});

describe("EditionCompareTable — 새 공고의 대조표", () => {
  it("머리 연도·작년 공고 링크·바뀜 낱말을 그리고, 같은 줄은 개수만 센다", () => {
    const html = 대조표(판({ rows: [줄("same", "금리"), 줄("changed"), 줄("added"), 줄("removed")] }));
    for (const 글 of [
      "작년 공고와 달라진 점", "2026년: 2026년 중소기업 정책자금 융자계획 변경 공고", ">항목<", ">2026년<", ">2027년<",
      ">바뀜<", "올해 새로 적힘", ">올해 공고에 없음<", "같은 항목 1개", "「올해 공고에 없음」은 본문에서 찾지 못했다는 뜻입니다. 첨부에만 적혀 있을 수 있습니다.",
    ]) {
      expect(html).toContain(글);
    }
    expect(html).toContain('href="https://example.kr/a/2026"');
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("whitespace-pre-line");
    expect(줄수(html)).toBe(3);
  });

  it("달라진 줄이 없으면 표 대신 안내", () => {
    const html = 대조표(판({ rows: [줄("same")] }));
    expect(html).not.toContain("<table");
    expect(html).toContain("달라진 점을 찾지 못했습니다.");
    expect(html).not.toContain("첨부에만 적혀 있을 수 있습니다");
  });

  it("조건 정리 전이면 비교하지 않았다고 알리고, 못 찾았다고는 말하지 않는다", () => {
    const html = 대조표(판({ rows: [], conditionsReady: false }));
    expect(html).toContain("두 공고의 조건을 아직 다 정리하지 못해 조건·서류는 비교하지 않았습니다.");
    expect(html).not.toContain("달라진 점을 찾지 못했습니다");
  });

  it("12줄을 넘으면 12줄만 보이고 펼치기 단추를 둔다", () => {
    const html = 대조표(판({ rows: Array.from({ length: 15 }, () => 줄("changed")) }));
    expect(줄수(html)).toBe(12);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("나머지 3개 보기");
    expect(대조표(판({ rows: Array.from({ length: 12 }, () => 줄("changed")) }))).not.toContain("<button");
  });

  it("작년 공고(outdated)에는 그리지 않는다", () => {
    expect(대조표(작년판())).toBe("");
  });
});

describe("이상한 응답·글자 계약", () => {
  it.each([
    ["rows 가 배열이 아님", { rows: "아님" }],
    ["rows 안에 빈 값", { rows: [null] }],
    ["모르는 바뀜 값", { rows: [{ ...줄("changed"), change: "moved" }] }],
    ["짝 공고가 없음", { counterpart: undefined }],
  ])("%s 이면 둘 다 그리지 않는다", (_name, over) => {
    const 이상 = over as unknown as Partial<EditionInfo>;
    expect(대조표(판(이상))).toBe("");
    expect(갱신줄({ ...작년판(), ...이상 })).toBe("");
  });

  it("WEDLY 토큰 색만, 이모지 없음", () => {
    const html = 갱신줄(작년판(), true) + 대조표(판({ rows: [줄("changed"), 줄("added"), 줄("removed")] }));
    expect(html).not.toMatch(RAW색);
    expect(html).not.toMatch(이모지);
  });

  it("DetailPanel 은 edition 이 있을 때만 — 갱신 줄은 모든 탭 위, 대조표는 공고 정보 탭 첫 줄", () => {
    const panel = readFileSync(new URL("./DetailPanel.tsx", import.meta.url), "utf8");
    const 갱신 = panel.indexOf("{detail.edition && <EditionOutdatedLine key={detail.id} edition={detail.edition} title={detail.title} />}");
    const 대조 = panel.indexOf("{detail.edition && <EditionCompareTable edition={detail.edition} />}");
    expect(갱신).toBeGreaterThan(-1);
    expect(갱신).toBeLessThan(panel.indexOf('{tab === "match" && ('));
    expect(대조).toBeGreaterThan(panel.indexOf('{tab === "info" && ('));
    expect(대조).toBeLessThan(panel.indexOf('title="사업개요"'));
  });
});
