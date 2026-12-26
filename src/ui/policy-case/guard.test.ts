// 이 폴더의 약속 셋 — 앱 이름을 비교하지 않는다 · 날것 색을 쓰지 않는다 · src/serve 에서는 타입만 가져온다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, resolveSpec, valueImports } from "../import-kit";

const dir = new URL(".", import.meta.url).pathname;
const sources = readdirSync(dir)
  .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

const APP = [["er", "p"].join(""), ["ill", "ua"].join("")].join("|");
const APP_COMPARISON = new RegExp(`(?:[!=]==?\\s*|\\bcase\\s+)["'\`](?:${APP})["'\`]|["'\`](?:${APP})["'\`]\\s*[!=]==?`, "i");
const RAW_COLOR = /(?:bg|text|border|ring|fill|stroke|divide|outline|shadow|from|to|via)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|\[#)|["'`]#[0-9a-fA-F]{3,8}\b/;
/** 늘 둥근 모서리를 가진 `<li>` 여는 태그. `focus-visible:` 처럼 조건이 붙은 것은 뺀다. */
const roundedRows = (text: string) => (text.match(/<li\b[^\n]*?className=[^\n]*/g) ?? []).filter((line) => /[\s"'`]rounded-/.test(line));

/** 브라우저 코드에 남는 `src/serve` 가져오기. 어디로 가는지 알 수 없는 것(`?`)도 막는다. */
const serveValues = (text: string, name: string) =>
  valueImports(text, name).filter((spec) => spec === "?" || resolveSpec(join(dir, name), spec)?.startsWith(join(SRC, "serve/")));

describe("policy-case 폴더", () => {
  it("검사할 파일이 있다", () => {
    expect(sources.length).toBeGreaterThanOrEqual(11);
  });
  it.each(sources)("$name", ({ name, text }) => {
    expect(text).not.toMatch(APP_COMPARISON);
    expect(text).not.toMatch(RAW_COLOR);
    expect(serveValues(text, name)).toEqual([]);
  });
  // 줄 사이 선은 줄의 밑선이라, 줄에 둥근 모서리를 늘 두면 선의 양 끝이 말려 올라간다. 초점을 받을 때만 둥글린다.
  it.each(sources)("구분선이 있는 줄은 늘 둥글지 않다 — $name", ({ text }) => {
    expect(roundedRows(text)).toEqual([]);
  });
  it("검사 자체가 잡는다", () => {
    expect(roundedRows('<li id={a} className={`grid rounded-wedly-input ${FOCUS}`}>')).toHaveLength(1);
    expect(roundedRows('<li className="flex rounded-xl">')).toHaveLength(1);
    expect(roundedRows('<li className="grid focus-visible:rounded-wedly-input">')).toEqual([]);
    expect(`if (app === "${["er", "p"].join("")}") {}`).toMatch(APP_COMPARISON);
    expect('className="bg-red-500"').toMatch(RAW_COLOR);
  });
  const TIPS = "../../serve/policy-case/tips";
  const PACKAGE = "@wedly/policy-match-shared/serve/policy-case/tips";
  it.each([
    [`import { x } from "${TIPS}";`],
    [`import {\n  x,\n} from "${TIPS}";`],
    [`import { type T, x } from "${TIPS}";`],
    [`import { x } from "${PACKAGE}";`],
    [`import "${TIPS}";`],
    [`export * from "${TIPS}";`],
    [`export const load = () => import("${TIPS}");`],
    [`export const load = () => import(\`${TIPS}\`);`],
    [`const x = require("${TIPS}");`],
    [`const path = "${TIPS}"; export const load = () => import(path);`],
  ])("서버 코드를 값으로 가져오면 잡는다 — %s", (line) => {
    expect(serveValues(`${line}\nexport const used = () => x;`, "CaseHelp.tsx")).toHaveLength(1);
  });
  it.each([
    [`import type { x } from "${TIPS}";`],
    [`import { type x } from "${PACKAGE}";`],
    [`export type T = import("${TIPS}").TipView;`],
    [`// import { x } from "${TIPS}";`],
    [`import { x } from "./parts";\nexport const used = () => x;`],
  ])("타입만 가져오거나 다른 파일이면 두고 — %s", (line) => {
    expect(serveValues(line, "CaseHelp.tsx")).toEqual([]);
  });
});
