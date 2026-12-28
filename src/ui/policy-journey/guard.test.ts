// 이 폴더의 약속 — 앱 이름을 비교하지 않는다 · 날것 색을 쓰지 않는다 · 서버 폴더에서는 정해 둔 순수 파일만 값으로 가져온다.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveSpec, SRC, valueImports } from "../import-kit";

const dir = new URL(".", import.meta.url).pathname;
const sources = readdirSync(dir, { recursive: true, encoding: "utf8" })
  .filter((name) => /\.tsx?$/.test(name) && !/\.(?:test|fixture)\.tsx?$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

const APP = [["er", "p"].join(""), ["ill", "ua"].join("")].join("|");
const APP_COMPARISON = new RegExp(`(?:[!=]==?\\s*|\\bcase\\s+)["'\`](?:${APP})["'\`]|["'\`](?:${APP})["'\`]\\s*[!=]==?`, "i");
const RAW_COLOR = /(?:bg|text|border|ring|fill|stroke|divide|outline|shadow|from|to|via)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+|\[#)|#[0-9a-f]{3,8}\b/i;

/** 값(상수 · 셈)만 들어 있어 브라우저에 실려도 되는 서버 폴더의 파일. */
const PURE = ["serve/policy-deadline/docs-status.ts", "serve/policy-deadline/kst.ts", "serve/policy-deadline/types.ts", "serve/policy-journey/codes.ts"];
const serveValues = (text: string, name: string): string[] =>
  valueImports(text, name)
    .map((spec) => (spec === "?" ? "?" : relative(SRC, resolveSpec(join(dir, name), spec) ?? "")))
    .filter((path) => path === "?" || (path.startsWith("serve/") && !PURE.includes(path)));

/** 화면이 가져와도 되는 바깥 꾸러미. 여기 없는 것은 서버 모듈로 보고 막는다. */
const BROWSER = /^(?:react|lucide-react|@remixicon\/react|react-icons\/io5|@wedly\/ui-shared\/(?:ui(?:\/cn)?|design(?:\/(?!app-gate|static-)[a-z0-9-]+)*))$/;
/** 이 파일이 브라우저로 끌고 오는 꾸러미 안 파일과 바깥 꾸러미. */
function reach(start: string): { files: string[]; outside: string[] } {
  const files = new Set<string>();
  const outside = new Set<string>();
  const walk = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);
    for (const spec of valueImports(readFileSync(file, "utf8"), file)) {
      const next = resolveSpec(file, spec);
      if (next) walk(next);
      else outside.add(spec);
    }
  };
  walk(start);
  return { files: [...files], outside: [...outside] };
}

describe("policy-journey 폴더", () => {
  it("하위 폴더까지 검사한다", () => {
    expect(new Set(sources.map(({ name }) => name.split("/").slice(0, -1).join("/")))).toEqual(new Set(["", "apply", "ask", "docs", "log", "result", "review"]));
  });

  it.each(sources)("$name", ({ name, text }) => {
    expect(text).not.toMatch(APP_COMPARISON);
    expect(text).not.toMatch(RAW_COLOR);
    expect(serveValues(text, name)).toEqual([]);
  });

  // 서버 모듈이 하나라도 딸려 오면 화면 빌드가 깨진다.
  it("끌고 오는 파일을 끝까지 따라가도 서버 모듈이 없다", () => {
    const { files, outside } = reach(join(dir, "index.ts"));
    expect(files.length).toBeGreaterThan(sources.length);
    expect(outside.filter((spec) => !BROWSER.test(spec))).toEqual([]);
  });

  it("검사 자체가 잡는다", () => {
    expect(`if (app === "${["er", "p"].join("")}") {}`).toMatch(APP_COMPARISON);
    expect('className="bg-red-500"').toMatch(RAW_COLOR);
    expect(serveValues('import { x } from "../../serve/policy-journey/read";\nexport const used = () => x;', "stages.tsx")).toEqual(["serve/policy-journey/read.ts"]);
    expect(serveValues('import type { x } from "../../serve/policy-journey/read";', "stages.tsx")).toEqual([]);
    expect(reach(join(SRC, "serve/policy-deadline/step-ids.ts")).outside).toContain("node:crypto");
    expect(["node:crypto", "crypto", "fs/promises", "pg", "sharp", "react-dom/server", "?"].filter((spec) => BROWSER.test(spec))).toEqual([]);
    expect(["@wedly/ui-shared/design", "@wedly/ui-shared/design/data-table", "@wedly/ui-shared/ui/cn"].every((spec) => BROWSER.test(spec))).toBe(true);
    expect(["@wedly/ui-shared/boardui/button", "@wedly/ui-shared/sources/kit/button", "@wedly/ui-shared/design/static-gate", "@wedly/ui-shared/design/app-gate"].filter((spec) => BROWSER.test(spec))).toEqual([]);
    expect(serveValues("export const load = (path: string) => import(path);", "stages.tsx")).toEqual(["?"]);
  });
});
