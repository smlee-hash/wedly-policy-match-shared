// 공용 화면 부품 전부의 제목(<h1>~<h4>)과 표 머리(<thead>) 글자 크기가 앱의 글자 층을 따르는지 글자로 지킨다.
// 층 규칙은 ERP 의 글자 층 검사(src/lib/nav/text-tiers.ts 의 기대층)와 같다 — h1 page · h2 section · h3·h4 sub · thead tablehead.
// ERP 시험이 공용 부품까지 읽어 잡지만, 그건 핀을 옮긴 뒤라 공용 PR 에서 먼저 막는다
// (0.1.6 캘린더 달 제목 <h3> 이 text-wedly-section 을 써 ERP 에서야 걸린 자리.
//  NO.1092 정책 노하우 조각 열네 곳도 다른 폴더라 ERP 에서야 걸려, 폴더 하나가 아니라 src/ui 전부를 본다.
//  「전체」 화면의 표 머리도 핀을 올린 뒤 ERP 에서야 걸려, 표 머리도 여기서 함께 본다).
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FOLDER = fileURLToPath(new URL("./", import.meta.url));
const EXPECTED = { h1: "page", h2: "section", h3: "sub", h4: "sub", thead: "tablehead" } as const;
const TIERS = ["page", "section", "value", "sub", "hint", "label", "tablehead"];
// BoardUI Pro 공식 시맨틱 타이포그래피(NO.1107) — 층별 허용 토큰.
const BOARDUI_SIZE = /^text-(?:title-[1-3]|headline|body(?:-[23])?|caption-[12])-(?:regular|medium|semibold|bold)$/;
const BOARDUI_ALLOWED: Record<keyof typeof EXPECTED, RegExp> = {
  h1: /^text-title-[1-3]-(?:regular|medium|semibold|bold)$/,
  h2: /^text-title-[1-3]-(?:regular|medium|semibold|bold)$/,
  h3: /^text-(?:headline|body)-(?:regular|medium|semibold|bold)$/,
  h4: /^text-(?:headline|body)-(?:regular|medium|semibold|bold)$/,
  thead: /^text-body-2-(?:medium|semibold)$/,
};
// 층 밖 크기 — tailwind 기본 크기와 [..px] 같은 임의 크기.
const RAW_SIZE = /^text-(?:xs|sm|base|lg|[2-9]?xl|\[[^\]]+\])$/;
// 여는 태그 하나. 속성이 여러 줄이어도, 따옴표·중괄호 안에 「>」가 있어도 끝까지 읽는다.
const OPEN_TAG = /<(h[1-4]|thead)(?=[\s>])((?:"[^"]*"|\{[^}]*\}|[^>"{])*)>/g;

/** 앞에 붙는 조건(sm: · max-[861px]: · sm:hover: · @xl:)과 뒤의 줄간격(/6 · /[1.5])을 떼고 남는 이름. */
const bareClass = (token: string) =>
  token.replace(/^(?:(?:\[[^\]]*\]|[^:[\]])+:)+(?=!?[a-z])/, "").replace(/^!|!$/g, "").replace(/\/(?:\[[^\]]*\]|[^\]]*)$/, "");

/** 어긴 자리를 「N행 <hX> 받은 것 → 써야 할 것」 글로 돌려준다. 맞으면 빈 배열. */
function headingTierProblems(source: string): string[] {
  const problems: string[] = [];
  for (const match of source.matchAll(OPEN_TAG)) {
    const tag = match[1] as keyof typeof EXPECTED;
    const want = `text-wedly-${EXPECTED[tag]}`;
    const where = `${source.slice(0, match.index).split("\n").length}행 <${tag}>`;
    const literal = /className="([^"]*)"/.exec(match[2]);
    if (!literal) {
      problems.push(`${where} className 을 글자 그대로 적어라(검사가 읽을 수 있게)`);
      continue;
    }
    const sizes = literal[1].split(/\s+/).filter((token) => {
      const bare = bareClass(token);
      return RAW_SIZE.test(bare) || BOARDUI_SIZE.test(bare) || TIERS.some((tier) => bare === `text-wedly-${tier}`);
    });
    if (sizes.length === 1 && (sizes[0] === want || BOARDUI_ALLOWED[tag].test(sizes[0]))) continue;
    problems.push(`${where} ${sizes.length ? sizes.join(",") : "크기 없음"} → ${want}`);
  }
  return problems;
}

const files = readdirSync(FOLDER, { recursive: true, encoding: "utf8" }).filter(
  (name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"),
);

describe("화면 부품 제목의 글자 층", () => {
  it("시험이 실제 부품 파일을 읽고 있다(빈 폴더로 통과하지 않는다)", () => {
    for (const name of ["policy-deadline/ContactsCalendar.tsx", "policy-deadline/Scorecard.tsx", "policy-case/PolicyKnowhow.tsx"]) {
      expect(files).toContain(path.normalize(name));
    }
  });

  it("모든 <h1>~<h4> 와 <thead> 가 제 층 크기 하나만 쓴다", () => {
    const found = files.flatMap((file) =>
      headingTierProblems(readFileSync(path.join(FOLDER, file), "utf8")).map((problem) => `${file} ${problem}`),
    );
    expect(found).toEqual([]);
  });

  it("검사 식이 층을 어긴 제목을 잡는다(검사 자체의 시험)", () => {
    expect(headingTierProblems(`<h3 className="text-wedly-section font-semibold">가</h3>`))
      .toEqual(["1행 <h3> text-wedly-section → text-wedly-sub"]);
    expect(headingTierProblems(`<h2 className="text-lg">가</h2>`)).toEqual(["1행 <h2> text-lg → text-wedly-section"]);
    expect(headingTierProblems(`<h4 className="font-bold">가</h4>`)).toEqual(["1행 <h4> 크기 없음 → text-wedly-sub"]);
    expect(headingTierProblems(`<h2 className="text-wedly-section sm:text-xl">가</h2>`))
      .toEqual(["1행 <h2> text-wedly-section,sm:text-xl → text-wedly-section"]);
    expect(headingTierProblems(`<h3 className={cls}>가</h3>`))
      .toEqual(["1행 <h3> className 을 글자 그대로 적어라(검사가 읽을 수 있게)"]);
    expect(headingTierProblems(`<h3 className="text-wedly-sub font-semibold text-wedly-navy">가</h3>`)).toEqual([]);
    expect(headingTierProblems(`<h2 className="text-title-2-semibold text-text-primary">가</h2>`)).toEqual([]);
    expect(headingTierProblems(`<h3 className="text-headline-semibold text-text-primary">가</h3>`)).toEqual([]);
    expect(headingTierProblems(`<h3 className="text-title-1-semibold text-text-primary">가</h3>`))
      .toEqual(["1행 <h3> text-title-1-semibold → text-wedly-sub"]);
    expect(headingTierProblems(`<header className="text-xl">가</header>`)).toEqual([]);
    expect(headingTierProblems(`<thead className="text-body-2-regular"><tr/></thead>`))
      .toEqual(["1행 <thead> text-body-2-regular → text-wedly-tablehead"]);
    expect(headingTierProblems(`<thead className="text-body-2-medium"><tr/></thead>`)).toEqual([]);
    expect(headingTierProblems(`<thead className="text-wedly-tablehead"><tr/></thead>`)).toEqual([]);
  });

  it("여러 줄 태그 · 조건이 붙은 크기 · 줄간격이 붙은 크기도 잡는다", () => {
    expect(headingTierProblems(`<div>\n<h2\n  id="title"\n  className="text-lg"\n>가</h2></div>`))
      .toEqual(["2행 <h2> text-lg → text-wedly-section"]);
    expect(headingTierProblems(`<h3\n  onClick={() => go()}\n  className={HEAD}\n>가</h3>`))
      .toEqual(["1행 <h3> className 을 글자 그대로 적어라(검사가 읽을 수 있게)"]);
    for (const extra of [
      "max-[861px]:text-base", "min-[861px]:text-wedly-hint", "@xl:text-xl", "sm:hover:text-xl",
      "text-lg/6", "text-[16px]/6", "max-[861px]:text-[16px]", "!text-lg", "[&>p]:text-sm", "text-lg/[1.5]", "text-[calc(1rem/2)]",
    ]) {
      expect(headingTierProblems(`<h2 className="text-wedly-section ${extra}">가</h2>`))
        .toEqual([`1행 <h2> text-wedly-section,${extra} → text-wedly-section`]);
    }
    expect(headingTierProblems(`<h3\n  className="text-wedly-sub max-[861px]:font-bold text-wedly-t2/80"\n>가</h3>`)).toEqual([]);
  });
});
