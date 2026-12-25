// 본문 제목 없음 — 실제 React 로 서버 쪽에서 한 번 그려 본다(훅 실행기 없이). 화면 이름(제목)은 앱 위 띠가 그린다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PolicyCompaniesScreen from "./PolicyCompaniesScreen";
import { DEADLINE_ENDPOINTS } from "./endpoints";

describe("PolicyCompaniesScreen 본문에는 화면 제목이 없다", () => {
  const html = renderToStaticMarkup(<PolicyCompaniesScreen endpoints={DEADLINE_ENDPOINTS} />);

  it("h1 이 하나도 없고 「정책별 고객사·연락 예정」 제목 글자도 없다", () => {
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("<h2");
    expect(html).not.toContain("정책별 고객사·연락 예정");
  });

  it("맨 위는 탭 줄이다 — 설명 한 줄과 요약 카드는 두지 않는다(NO.1061)", () => {
    expect(html).toMatch(/^<div class="group\/screen min-w-0[^"]*"><div class="[^"]*"><div role="tablist" aria-label="보는 화면"/);
    expect(html).not.toContain("<p");
    expect(html).not.toContain("요약 카드");
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
    expect(tabs).toEqual(["정책별 고객사", "고객사별 정책"]);
  });

  it("움직임 줄이기 설정이면 화면 맨 바깥 한 줄이 세 탭의 막대와 색 전환을 모두 끈다", () => {
    expect(html.match(/^<div class="([^"]*)"/)?.[1]).toContain("motion-reduce:[&amp;_*]:transition-none");
  });

  it("scopeToggle 이 켜진 첫 그림에는 「담당: 내 담당·전체」 단추가 있고, 꺼진 앱에는 없다", () => {
    const toggled = renderToStaticMarkup(<PolicyCompaniesScreen endpoints={DEADLINE_ENDPOINTS} scopeToggle />);
    expect(toggled).toContain('aria-label="담당"');
    expect(html).not.toContain('aria-label="담당"');
  });
});
