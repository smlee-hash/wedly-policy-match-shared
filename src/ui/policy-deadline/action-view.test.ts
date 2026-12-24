// 두 칸의 순수 셈(NO.1061) — 나눔·남은 수·작은 한 줄·복사 글.
import { describe, expect, it } from "vitest";
import type { ActionPlanView, ActionTodoView } from "../../engine/action-plan";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { TrackedDoc } from "../../serve/policy-deadline/docs-status";
import { actionColumns, copyText, docNote, leftCount, todoNote } from "./action-view";
import { DOCS_COPY } from "./guide-copy";

const doc = (docKey: string, state: TrackedDoc["state"], over: Partial<TrackedDoc> = {}): TrackedDoc => ({
  docKey, label: docKey, state, when: "", note: "", mark: null, counted: state !== "notice", done: state === "have", ...over,
});
const todo = (id: string, over: Partial<ActionTodoView> = {}): ActionTodoView => ({ id, text: id, why: "", source: "coach", done: false, ...over });
const plan: ActionPlanView = { state: "ready", client: [todo("c1"), todo("c2", { done: true })], consultant: [todo("s1")], writtenAt: null };
const items = [doc("have", "have"), doc("need", "need"), doc("done", "need", { done: true, mark: "skip" }), doc("check", "check"), doc("write", "write"), doc("notice", "notice")];
const docs = (files: BriefCompanyDocs["files"] = "ok"): BriefCompanyDocs => ({
  customerKey: "cA", companyName: "가나상사", files, unknownFiles: 0, items, ready: { due: null, pace: "open", total: 5, done: 2, left: 3 },
});
const names = (rows: ReturnType<typeof actionColumns>["client"]) =>
  rows.map((row) => (row.kind === "doc" ? row.item.docKey : row.todo.id));

describe("actionColumns", () => {
  it("고객 = 받을 서류 + 고객 할 일, 컨설턴트 = 확인 → 작성 → 할 일 → 공고 안내, 가진 자료는 따로", () => {
    const columns = actionColumns(items, plan);
    expect(names(columns.client)).toEqual(["need", "done", "c1", "c2"]);
    expect(names(columns.consultant)).toEqual(["check", "write", "s1", "notice"]);
    expect(columns.have.map((i) => i.docKey)).toEqual(["have"]);
  });

  it("남은 수 — 끝난 것과 공고 안내는 세지 않는다", () => {
    const columns = actionColumns(items, plan);
    expect(leftCount(columns.client)).toBe(2);
    expect(leftCount(columns.consultant)).toBe(3);
  });

  it("계획이 없으면 서류만", () => {
    expect(names(actionColumns(items, null).client)).toEqual(["need", "done"]);
  });
});

describe("작은 한 줄", () => {
  it("서류 — 받을 것·확인할 것은 조건·안내, 작성은 안내가 없으면 기본 글, 파일을 못 보면 조건만", () => {
    expect(docNote(doc("a", "need", { when: "태양광", note: "3개월 이내" }), true)).toBe("태양광 · 3개월 이내");
    expect(docNote(doc("a", "write"), true)).toBe(DOCS_COPY.weWrite);
    expect(docNote(doc("a", "need", { when: "태양광", note: "3개월 이내" }), false)).toBe("태양광");
  });

  it("할 일 — 까닭 뒤에 출처, 까닭이 없으면 출처만으로 한 문장", () => {
    expect(todoNote(todo("a", { why: "매출이 줄어서" }))).toBe("매출이 줄어서 (강사 피드백)");
    expect(todoNote(todo("a"))).toBe("강사 피드백에 있는 내용입니다.");
  });
});

describe("copyText", () => {
  it("서류와 안 끝난 고객 할 일을 한 글로", () => {
    expect(copyText(docs(), "가나상사", "지원", plan)).toBe(["가나상사 · 지원", "- need", "- check", "- c1"].join("\n"));
  });

  it("가진 자료를 볼 수 없으면 서류는 넣지 않고, 복사할 것이 없으면 빈 글", () => {
    expect(copyText(docs("off"), "가나상사", "지원", plan)).toBe(["가나상사 · 지원", "- c1"].join("\n"));
    expect(copyText(docs("off"), "가나상사", "지원", null)).toBe("");
    expect(copyText(null, "가나상사", "지원", plan)).toBe(["가나상사 · 지원", "- c1"].join("\n"));
  });
});
