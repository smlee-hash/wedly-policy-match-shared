// 「내 컨설팅 성과」 두 폴더(`serve/consulting-kpi`·`ui/consulting-kpi`)에 「어느 앱인지」를 묻는 비교를 두지 않는다
// (`ui/policy-deadline/no-app-word.test.ts` 와 같은 방식) — 앱 차이는 받는 값(endpoints·viewer·canSetNames…)으로만 푼다.
// 화면 코드의 색은 WEDLY 토큰 이름만 쓴다.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FOLDERS = [new URL("../../serve/consulting-kpi/", import.meta.url), new URL("./", import.meta.url)];
// 앱 이름 글자를 이어 붙여 만든다 — 이 시험 글이 스스로 걸리지 않게.
const APP = ["er", "p"].join("") + "|" + ["ill", "ua"].join("");
const QUOTE = "[\"'`]";
const COMPARISON = new RegExp(`(?:[!=]==?\\s*|\\bcase\\s+)${QUOTE}(?:${APP})${QUOTE}|${QUOTE}(?:${APP})${QUOTE}\\s*[!=]==?`);
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border|ring|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|\brgba?\(/;

const codeFiles = FOLDERS.flatMap((folder) =>
  readdirSync(folder)
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => fileURLToPath(new URL(name, folder))),
);

describe("내 컨설팅 성과 두 폴더의 코드", () => {
  it("시험이 실제 코드 파일을 읽고 있다(빈 폴더로 통과하지 않는다)", () => {
    for (const name of ["ConsultingMyScreen.tsx", "handler.ts", "build.ts", "todo.ts"]) {
      expect(codeFiles.some((file) => file.endsWith(name))).toBe(true);
    }
  });

  it("앱 이름 글자 비교가 없다", () => {
    expect(codeFiles.filter((file) => COMPARISON.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("토큰이 아닌 색이 없다", () => {
    expect(codeFiles.filter((file) => RAW_COLOR.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("검사 식이 진짜 꼴을 잡는다(검사 자체의 시험)", () => {
    const app = APP.split("|")[0];
    expect(COMPARISON.test(`if (kind === "${app}") {}`)).toBe(true);
    expect(RAW_COLOR.test('className="bg-blue-500"')).toBe(true);
    expect(RAW_COLOR.test('className="bg-wedly-bg-blue text-wedly-red-ink"')).toBe(false);
  });
});
