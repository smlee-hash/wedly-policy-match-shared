import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, resolveSpec, valueImports } from "./import-kit";

/**
 * 화면 부품(src/ui)이 수집원 정본 명부를 **값으로** 가져오지 않는지 — 2026-10-05 랩 리뷰 P1.
 * 화면 부품은 브라우저 코드로 실리므로, 명부(상태·주소·메모)가 닿으면 어느 앱에서든 읽힌다.
 * `import type`·`export type` 은 지워지므로 허용한다. 명부·묶음 입구(꾸러미 루트·funding/index·serve)는
 * 화면에서 닿지 않아야 한다. 상대 경로(.js 확장자 포함)·꾸러미 자기 이름(package.json exports)·
 * 동적 import·부작용 import 를 모두 따라간다 — 같은 날 꾸러미 리뷰 P2 두 차례(글자 패턴은 반례가 끝없어 컴파일러로 바꿈).
 */
const FORBIDDEN = ["index.ts", "funding/source-directory.ts", "funding/index.ts", "serve/sources-summary.ts", "serve/index.ts"];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return filesUnder(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

/** start 에서 값 import 를 따라가 금지 파일에 닿는 길을 모은다. override 는 시험용 가짜 본문. */
export function forbiddenPaths(start: string, override: Record<string, string> = {}): string[] {
  const hits: string[] = [];
  const seen = new Set<string>();
  const stack: Array<[string, string[]]> = [[start, [relative(SRC, start)]]];
  while (stack.length) {
    const [f, path] = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    const rel = relative(SRC, f);
    if (FORBIDDEN.includes(rel)) {
      hits.push(path.join(" → "));
      continue;
    }
    // CSS는 실행 코드가 아니다. 선택자의 import 글자를 TypeScript 호출로 해석하지 않는다.
    if (f.endsWith(".css")) continue;
    const text = override[f] ?? readFileSync(f, "utf8");
    for (const spec of valueImports(text, f)) {
      if (spec === "?") {
        hits.push([...path, "(글자가 아닌 import 경로)"].join(" → "));
        continue;
      }
      const next = resolveSpec(f, spec);
      if (next && next.startsWith(SRC)) stack.push([next, [...path, relative(SRC, next)]]);
    }
  }
  return hits;
}

describe("화면 부품은 수집원 명부를 브라우저 코드로 싣지 않는다", () => {
  it("src/ui 의 어느 파일에서 값 import 를 따라가도 명부·묶음 입구에 닿지 않는다", () => {
    const hits = filesUnder(join(SRC, "ui")).flatMap((f) => forbiddenPaths(f));
    expect(hits).toEqual([]);
  }, 60_000); // 화면 파일마다 컴파일러로 바꿔 보므로 바쁜 기계에서 5초를 넘는다.

  it("검사기가 우회 import 방식을 모두 잡는다", () => {
    const drawer = join(SRC, "ui", "FundingDrawer.tsx");
    // 묶음 도구처럼 쓰지 않는 import 는 지워지므로, 가져온 이름을 실제로 쓰는 줄을 붙여 본다.
    const caught = (line: string) =>
      forbiddenPaths(drawer, { [drawer]: `${line}\nexport const __use = () => SOURCE_DIRECTORY;` }).length > 0;
    expect(caught(`import { SOURCE_DIRECTORY } from "../funding/source-directory";`)).toBe(true);
    expect(caught(`import { SOURCE_DIRECTORY } from "../funding/source-directory.js";`)).toBe(true);
    expect(caught(`import { SOURCE_DIRECTORY } from "@wedly/policy-match-shared/source-directory";`)).toBe(true);
    expect(caught(`import { SOURCE_DIRECTORY } from "@wedly/policy-match-shared";`)).toBe(true);
    expect(caught(`export * from "@wedly/policy-match-shared/source-directory";`)).toBe(true);
    expect(caught(`export * from "../funding/source-directory";`)).toBe(true);
    expect(caught(`const m = await import ( "../funding/source-directory" );`)).toBe(true);
    expect(caught(`import "../funding/source-directory";`)).toBe(true);
    expect(caught(`import {\n  SOURCE_DIRECTORY,\n} from "../funding/source-directory";`)).toBe(true);
    expect(caught(`import { type X, SOURCE_DIRECTORY } from "../funding/source-directory";`)).toBe(true);
    expect(caught(`import/* d */{ SOURCE_DIRECTORY as r } from "../funding/source-directory";\nexport const n = r.length;`)).toBe(true);
    expect(caught(`export{SOURCE_DIRECTORY}from"../funding/source-directory";`)).toBe(true);
    expect(caught(`export async function f() { return (await import(("../funding/source-directory"))).SOURCE_DIRECTORY; }`)).toBe(true);
    expect(caught(`const r = require("../funding/source-directory");`)).toBe(true);
    expect(caught(`export const d = (require)("../funding/source-directory").SOURCE_DIRECTORY;`)).toBe(true);
    expect(caught(`const q = require; export const d = q("../funding/source-directory");`)).toBe(true);
    expect(caught(`export const d = (import)("../funding/source-directory" as string);`.replace("(import)", "import"))).toBe(true);
    expect(caught(`const p = "../funding/" + "source-directory"; export const f = () => import(p);`)).toBe(true);
    expect(caught(`import type { SourceEntry } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`import { type DirectoryStatus } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`export { type DirectoryStatus } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`export type S = import("../funding/source-directory").DirectoryStatus;`)).toBe(false);
    expect(caught(`import\n  type { DirectoryStatus } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`export type { SourceEntry } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`// import { SOURCE_DIRECTORY } from "../funding/source-directory";`)).toBe(false);
    expect(caught(`import { ANNOUNCEMENT_SOURCE_LABELS } from "../funding/source-labels";`)).toBe(false);
    expect(caught(`import "./policy/ProfileForm.css";`)).toBe(false);
    expect(caught(`import "./policy/ProfileForm.css"; import "../funding/source-directory";`)).toBe(true);
  });
});
