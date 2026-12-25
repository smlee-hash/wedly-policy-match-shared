import { expect, it } from "vitest";
import { viewOf } from "../view.fixture";
import { company, policy, state, work, workCase } from "../work.fixture";
import { workSheet } from "./sheet";

it("정책 엑셀은 마감일 · 상시 접수 · 접수 목록에서 빠진 정책을 가려 적는다", () => {
  const data = work({
    companies: [company("c1", "가나다식품", "김담당")],
    policies: [policy("dated", { applyEnd: "2026-12-30" }), policy("open", { applyEnd: null }), policy("gone", { applyEnd: null, gone: true })],
    cases: ["dated", "open", "gone"].map((key) => workCase("c1", key, 2, "guided")),
  });
  const sheet = workSheet(viewOf({ data, state: state({ tab: "policy" }) }));
  const title = (key: string) => policy(key).title;

  expect(new Map(sheet.body.map(([name, , end]) => [name, end]))).toEqual(
    new Map([
      [title("dated"), "2026-12-30"],
      [title("open"), "상시 접수"],
      [title("gone"), ""],
    ]),
  );
});
