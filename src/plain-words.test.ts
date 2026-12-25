/**
 * 컨설턴트가 보는 글에 「공고·원문을 직접 읽고 확인하라」가 다시 생기지 않게 막는다(통합 D 7번).
 * 조건을 읽고 따지는 일은 AI 의 몫이다. 무엇이 걸리는지는 `engine/plain-check.ts` 의 `asksToReadNotice` 가 정한다.
 *
 * 걸렸다면 셋 중 하나다.
 *  1) 화면에 새로 쓰는 글 → 글을 고친다. 고객 자료가 없어 못 정하면 무엇을 받으면 정해지는지를 쓰고,
 *     「AI가 다시 읽는 중」은 공고를 아직 못 읽었을 때만 쓴다.
 *  2) 저장되거나 견주는 값 → 값은 두고 `plainCheckText` 표에 넣어 화면에서만 바꾼 뒤, 아래 표에 적는다.
 *  3) 아래 표의 글이 코드에서 사라졌다 → 표에서 그 줄을 지운다.
 *
 * 글자 값(문자열·템플릿·`+` 로 이은 글·JSX 글)만 본다. 조건식(`a ? "…" : "…"`)이 끼면 양쪽을 따로 이어 본다.
 * 주석과 정규식 글자는 글 값이 아니라서 보지 않는다.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { asksToReadNotice } from "./engine/plain-check";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const FOLDERS = ["ui", "serve", "engine", "funding", "build", "collect", "customer-outcome", "documents", "ai"];
/** 글이 아닌 자리(값이 끼는 곳)를 이어 붙일 때 넣는 표시. */
const HOLE = "○";

/** 놓아두는 글 — [파일, 글자 그대로, 까닭]. 코드에서 사라진 줄이 남아 있으면 시험이 실패한다. */
const ALLOWED: ReadonlyArray<readonly [string, string, string]> = [
  ["engine/match-engine.ts", "구조화 결과를 읽지 못했습니다 — 공고 원문을 직접 확인하세요", "저장·비교에 쓰는 값 — 화면에는 plainCheckText 로 바꿔 보인다"],
  ["engine/structure-types.ts", "첨부 원문 확인 필요", "저장·비교에 쓰는 값 — 화면에는 plainCheckText 로 바꿔 보인다"],
  ["engine/eligibility-review.ts", "자격 조건 원문 확인", "저장·비교에 쓰는 값 — 화면에는 plainCheckText 로 바꿔 보인다"],
  ["funding/funding-map.ts", "공고 원문 확인(조건 정리 전)", "저장·비교에 쓰는 값 — 화면에는 plainCheckText 로 바꿔 보인다"],
  ["funding/funding-map.ts", "자격 조건 원문 확인", "저장·비교에 쓰는 값 — 화면에는 plainCheckText 로 바꿔 보인다"],
  ["ui/policy/DetailPanel.tsx", "첨부 원문 확인 필요", "저장된 줄의 머리를 견주는 값 — 화면에는 파일 이름만 보인다"],
  ["serve/policy-deadline/tier.ts", "공고 원문에서 자격 먼저 확인", "저장된 설정의 옛 기본 글을 알아보는 값"],
  ["serve/policy-deadline/tier.ts", "공고 원문에서 자격 확인 후 연락", "저장된 설정의 옛 기본 글을 알아보는 값"],
  ["engine/plain-check.ts", "자격 조건 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "자격조건을 본문에서 못 찾음 — 원문·첨부 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "공고가 길어 AI 가 끝까지 읽지 못했습니다 — 원문을 직접 확인하세요", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "지원대상 원문을 읽지 못했습니다", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "공고 원문에서 자격 조건 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "공고 원문에서 제출 서류 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "공고 원문에서 필요한 서류 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "기계로 판정할 수 없는 조건 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "비교 방식이 조건과 맞지 않음 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "소재지가 「전국」 — 지역 조건은 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "같은 시도 — 시군구는 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "소재지의 시도를 못 읽음 — 시군구는 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "지역 표기를 확정하지 못해 원문 확인 필요", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "분야 이름을 사전에서 못 찾음 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "업종을 분야로 못 읽음 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "이웃 분야라 원문 확인 — 대상 분야", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "대상 유형을 사전에서 못 찾음 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["engine/plain-check.ts", "기업 형태를 유형으로 못 읽음 — 원문 확인", "plainCheckText 가 알아보는 옛 저장 값"],
  ["ai/verdict.ts", "[사람이 직접 확인해야 하는 조건]", "AI 에게 주는 자료의 제목 — 화면에 보이지 않는다"],
  ["ui/policy-deadline/guide-copy.ts", "공고에서 직접 확인할 안내", "다른 세션이 고치는 중 — 합친 뒤 지움"],
  ["ui/policy-deadline/guide-copy.ts", "공고에 서류 목록이 없어 보통 필요한 기본 서류를 보여 드립니다. 신청 전에 원문을 확인해 주세요", "다른 세션이 고치는 중 — 합친 뒤 지움"],
  ["ui/policy-deadline/guide-copy.ts", "직접 확인하고, 끝난 일은 체크하세요", "다른 세션이 고치는 중 — 합친 뒤 지움"],
  ["ui/policy-deadline/guide-copy.ts", "직접 확인하세요", "다른 세션이 고치는 중 — 합친 뒤 지움"],
  ["engine/required-docs.ts", "담당 기관이 직접 확인", "다른 세션이 고치는 중 — 합친 뒤 지움"],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|\.d\.ts$/.test(name) ? [full] : [];
  });
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const isPlus = (node: ts.Node): node is ts.BinaryExpression =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** 이어져 한 글로 보이는 마디의 조각들. 이어 붙는 마디가 아니면 null. */
function partsOf(node: ts.Node): readonly ts.Node[] | null {
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return node.children;
  if (ts.isTemplateExpression(node)) return [node.head, ...node.templateSpans.flatMap((span) => [span.expression, span.literal])];
  if (isPlus(node)) return [node.left, node.right];
  return null;
}

/** 한 마디를 화면에 이어져 보이는 글로 편다. 값이 끼는 자리는 표시 하나, 조건식은 `yes` 쪽(또는 반대쪽)을 고른다. */
function textOf(node: ts.Node, yes: boolean): string {
  if (ts.isJsxText(node)) return node.text.replace(/\s*\n\s*/g, " ");
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) return node.text;
  if (ts.isParenthesizedExpression(node)) return textOf(node.expression, yes);
  if (ts.isJsxExpression(node)) return node.expression ? textOf(node.expression, yes) : "";
  if (ts.isConditionalExpression(node)) return textOf(yes ? node.whenTrue : node.whenFalse, yes);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return yes ? textOf(node.right, yes) : "";
  if (ts.isJsxSelfClosingElement(node)) return "";
  return partsOf(node)?.map((part) => textOf(part, yes)).join("") ?? HOLE;
}

/** 한 파일에서 걸리는 글을 모은다. */
function findings(fileName: string, code: string): string[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const found = new Set<string>();
  const check = (text: string) => {
    if (asksToReadNotice(text)) found.add(flat(text));
  };
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) check(node.text);
    const parts = partsOf(node);
    if (parts) {
      for (const yes of [true, false]) {
        // 조각 하나로는 안 걸리는데 이어 보면 걸리는 것만 더한다(같은 글을 두 번 세지 않는다).
        const inner = parts.some((part) => !ts.isTemplateHead(part) && !ts.isTemplateMiddleOrTemplateTail(part) && asksToReadNotice(textOf(part, yes)));
        if (!inner) check(textOf(node, yes));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found];
}

const files = FOLDERS.flatMap((folder) => sourceFiles(join(SRC, folder)));
const all = files.flatMap((file) => {
  const name = relative(SRC, file).split("\\").join("/");
  return findings(name, readFileSync(file, "utf8")).map((text) => ({ file: name, text }));
});
const keyOf = (file: string, text: string) => `${file} :: ${text}`;

describe("공고를 직접 읽으라는 글이 없다", () => {
  it("시험이 실제 글 파일을 읽고 있다(빈 폴더로 통과하지 않는다)", () => {
    expect(files.length).toBeGreaterThan(100);
    for (const folder of FOLDERS) expect(files.some((file) => relative(SRC, file).startsWith(folder))).toBe(true);
  });

  it("검사 자체가 문자열·템플릿·JSX 글을 잡고 주석은 지나친다", () => {
    expect(findings("a.ts", 'const a = "원문 확인 필요";')).toEqual(["원문 확인 필요"]);
    expect(findings("a.ts", "const a = `원문 ${n}건 확인`;")).toEqual(["원문 ○건 확인"]);
    expect(findings("a.tsx", "const a = <p>\n  공고 원문\n  <b>확인</b> 필요\n</p>;")).toEqual(["공고 원문 확인 필요"]);
    expect(findings("a.tsx", 'const a = <p title="원문 확인">원문 확인</p>;')).toEqual(["원문 확인"]);
    // 이어 붙인 글 — 조각마다 보면 멀쩡하지만 화면에서는 한 문장이다.
    expect(findings("a.ts", 'const a = "공고 원문" + (n ? " 확인" : " 열기");')).toEqual(["공고 원문 확인"]);
    expect(findings("a.ts", 'const a = `공고${n ? "문을" : " 원문을"} 참고하세요`;')).toEqual(["공고문을 참고하세요", "공고 원문을 참고하세요"]);
    expect(findings("a.tsx", 'const a = <p>공고 원문{n ? "에서 확인하세요" : " 열기"}</p>;')).toEqual(["공고 원문에서 확인하세요"]);
    expect(findings("a.tsx", 'const a = <p>공고 원문{n && <b>을 읽어 주세요</b>}</p>;')).toEqual(["공고 원문을 읽어 주세요"]);
    expect(findings("a.tsx", 'const a = <p>공고 원문{n ? " 열기" : " 닫기"}</p>;')).toEqual([]);
    expect(findings("a.ts", "// 원문 확인\n/* 직접 확인 */\nconst a = /원문 확인/;")).toEqual([]);
  });

  it("화면·서버가 만드는 글에 그런 말이 없다", () => {
    const allowed = new Set(ALLOWED.map(([file, text]) => keyOf(file, text)));
    expect(all.map(({ file, text }) => keyOf(file, text)).filter((key) => !allowed.has(key))).toEqual([]);
  });

  it("놓아두기 표에 낡은 줄이 없다", () => {
    const present = new Set(all.map(({ file, text }) => keyOf(file, text)));
    expect(ALLOWED.map(([file, text]) => keyOf(file, text)).filter((key) => !present.has(key))).toEqual([]);
  });
});
