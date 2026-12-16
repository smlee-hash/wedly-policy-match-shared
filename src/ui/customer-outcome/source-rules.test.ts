// 두 새 폴더(`customer-outcome`·`ui/customer-outcome`)의 코드 글 규칙 — 앱마다 다른 것은 받은 값으로만 푼다.
//   · 통로 주소(`/api/…`)를 박지 않는다 — 앱이 endpoints 로 넘긴다.
//   · 「어느 앱인지」 묻는 비교가 없다 — partnerView·access·scopeLabel 로 푼다.
//   · 앱 안쪽 길(`@/…`)을 불러오지 않는다.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bezelCoreClass, bezelShellClass } from "../policy-deadline/classes";
import { Card } from "./Card";

const FOLDERS = [new URL("../../customer-outcome/", import.meta.url), new URL("./", import.meta.url)];
const QUOTE = "[\"'`]";
const APPS = ["erp", "illua", "hive", "하이브", "일루아"].join("|");
const APP_COMPARISON = new RegExp(`(?:[!=]==?\\s*|\\bcase\\s+)${QUOTE}(?:${APPS})${QUOTE}|${QUOTE}(?:${APPS})${QUOTE}\\s*[!=]==?`);
const FIXED_PATH = new RegExp(`${QUOTE}/api/`);
const APP_IMPORT = new RegExp(`(?:from|import\\()\\s*${QUOTE}@/`);

const codeFiles = FOLDERS.flatMap((folder) =>
  readdirSync(folder)
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "test-fixture.ts")
    .map((name) => fileURLToPath(new URL(name, folder))),
);
const matching = (rule: RegExp) => codeFiles.filter((file) => rule.test(readFileSync(file, "utf8")));

describe("고객사 성과 화면 코드 규칙", () => {
  it("실제 코드 파일을 읽고 있다", () => {
    for (const name of ["judgment.ts", "dashboard-view.ts", "CustomerOutcomesScreen.tsx", "CustomerOutcomeDrawer.tsx", "SummaryView.tsx", "RatesView.tsx"]) {
      expect(codeFiles.some((file) => file.endsWith(name))).toBe(true);
    }
  });

  it("통로 주소·앱 이름 비교·앱 안쪽 불러오기가 없다", () => {
    expect(matching(FIXED_PATH)).toEqual([]);
    expect(matching(APP_COMPARISON)).toEqual([]);
    expect(matching(APP_IMPORT)).toEqual([]);
  });

  it("검사 식이 진짜 어긴 꼴을 잡는다", () => {
    expect(FIXED_PATH.test('fetch("/api/x")')).toBe(true);
    expect(APP_COMPARISON.test('if (app === "hive") {}')).toBe(true);
    expect(APP_COMPARISON.test('const SALES_OWNER_ORDER = ["위들리", "하이브"];')).toBe(false);
    expect(APP_IMPORT.test('import x from "@/lib/x"')).toBe(true);
  });
});

describe("Card", () => {
  it("바깥·안쪽 두 겹 카드이고 속성은 바깥에 붙는다", () => {
    const shell = Card({ padding: "none", className: "mt-2", id: "c", children: "안" });
    expect(shell.props.className).toBe(bezelShellClass("mt-2"));
    expect(shell.props.id).toBe("c");
    expect(shell.props.children.props.className).toBe(bezelCoreClass("none", true));
    expect(shell.props.children.props.children).toBe("안");
  });
});
