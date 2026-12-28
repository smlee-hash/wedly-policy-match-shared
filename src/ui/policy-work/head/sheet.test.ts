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

it("고객사 엑셀은 판정이 끝나기 전의 0건을 「확인 중」으로 적고, 끝난 0건만 0으로 적는다", () => {
  const data = work({
    companies: [
      company("c1", "가나다식품", "김담당", { checking: true }),
      company("c2", "라마바테크", "김담당"),
      company("c3", "바사물산", "김담당", { checking: true }),
    ],
    policies: [policy("p1")],
    cases: [workCase("c3", "p1", 2, "found")],
  });
  const { headers, body } = workSheet(viewOf({ data, state: state({ tab: "company" }) }));
  const at = headers.indexOf("맞는 정책");

  expect(at).toBeGreaterThan(-1);
  expect(new Map(body.map((row) => [row[0], row[at]]))).toEqual(new Map<unknown, unknown>([["가나다식품", "확인 중"], ["라마바테크", 0], ["바사물산", 1]]));
});
