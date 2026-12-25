// 이 폴더의 약속 셋 — 앱 이름을 비교하지 않는다 · 날것 색을 쓰지 않는다 · src/serve 에서는 타입만 가져온다.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = new URL(".", import.meta.url).pathname;
const sources = readdirSync(dir)
  .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

const APP = [["er", "p"].join(""), ["ill", "ua"].join("")].join("|");
const APP_COMPARISON = new RegExp(`(?:[!=]==?\\s*|\\bcase\\s+)["'\`](?:${APP})["'\`]|["'\`](?:${APP})["'\`]\\s*[!=]==?`, "i");
const RAW_COLOR = /(?:bg|text|border|ring|fill|stroke|divide|outline|shadow|from|to|via)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|\[#)|["'`]#[0-9a-fA-F]{3,8}\b/;
const SERVE_VALUE = /^(?!\s*import type\b).*\bfrom\s+["'][./]*\/serve\/|\bimport\(\s*["'][./]*\/serve\//m;

describe("policy-case 폴더", () => {
  it("검사할 파일이 있다", () => {
    expect(sources.length).toBeGreaterThanOrEqual(11);
  });
  it.each(sources)("$name", ({ text }) => {
    expect(text).not.toMatch(APP_COMPARISON);
    expect(text).not.toMatch(RAW_COLOR);
    expect(text).not.toMatch(SERVE_VALUE);
  });
  it("검사 자체가 잡는다", () => {
    expect(`if (app === "${["er", "p"].join("")}") {}`).toMatch(APP_COMPARISON);
    expect('className="bg-red-500"').toMatch(RAW_COLOR);
    expect('import { x } from "../../serve/policy-case/tips";').toMatch(SERVE_VALUE);
    expect('import type { x } from "../../serve/policy-case/tips";').not.toMatch(SERVE_VALUE);
  });
});
