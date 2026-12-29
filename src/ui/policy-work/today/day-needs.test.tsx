// 카드에 덧붙는 두 목록 — 함께 부탁할 공통 서류와 대표님이 직접 하실 일. 이름을 줄이지 않고, 없으면 칸도 없다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ownerActsOf } from "../../../serve/policy-duty/owner-acts";
import type { NeedDoc } from "../../../serve/policy-duty/today-types";
import { DayPapers, OwnerActs } from "./DayNeeds";

const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const paper = (name: string, over: Partial<NeedDoc> = {}): NeedDoc => ({ key: name, name, got: false, source: null, how: [], look: [], tell: null, why: null, workdays: null, ...over });

describe("함께 부탁할 서류", () => {
  it("일곱 가지여도 이름을 모두 적고, 받는 곳과 까닭을 붙인다", () => {
    const names = ["사업자등록증", "법인 등기부등본", "중소기업(소상공인) 확인서", "국세 완납증명서", "지방세 완납증명서", "재무제표(최근 3년)", "4대보험 가입자 명부"];
    const text = plain(renderToStaticMarkup(<DayPapers papers={names.map((name) => paper(name, name === "국세 완납증명서" ? { source: "홈택스", why: "밀린 세금이 없는지 봐요." } : {}))} />));
    expect(text).toContain("이 통화에서 함께 부탁할 서류 7가지");
    for (const name of names) expect(text).toContain(name);
    expect(text).toContain("국세 완납증명서 받는 곳: 홈택스 · 밀린 세금이 없는지 봐요.");
    expect(text).toContain("지방세 완납증명서 받는 곳: 확인 필요");
  });

  it("부탁할 것이 없으면 아무것도 그리지 않는다", () => {
    expect(renderToStaticMarkup(<DayPapers papers={[]} />)).toBe("");
    expect(renderToStaticMarkup(<DayPapers />)).toBe("");
  });
});

describe("대표님이 직접 하실 일", () => {
  it("어느 정책의 일인지와 언제 무엇을 하는지 모두 적는다", () => {
    const acts = ownerActsOf({ pays: "loan", signs: ["개인정보 동의서"] }, "form");
    const text = plain(renderToStaticMarkup(<OwnerActs policy="운전자금 융자" acts={acts} />));
    expect(text).toContain(`대표님이 직접 하실 일 ${acts.length}가지`);
    expect(text).toContain("운전자금 융자 · 담당자가 대신할 수 없는 일이라 미리 말씀드립니다.");
    for (const { when, name } of acts) expect(text).toContain(`${when} ${name}`);
  });

  it("남은 일이 없으면 아무것도 그리지 않는다", () => {
    expect(renderToStaticMarkup(<OwnerActs policy="운전자금 융자" acts={[]} />)).toBe("");
  });
});
