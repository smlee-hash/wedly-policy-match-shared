// 옛 주소 → 합친 화면의 주소(NO.1092). 표의 줄마다 하나씩 굳힌다.
import { describe, expect, it } from "vitest";
import { workAddressOf } from "./old-address";

const manager = { manager: true };
const consultant = { manager: false };

/** `경로?값` 한 줄을 넣어 옮긴다. */
const move = (from: string, viewer = manager) => {
  const [path, query = ""] = from.split("?");
  return workAddressOf(path, new URLSearchParams(query), viewer);
};

describe("옛 「업무 현황」 주소", () => {
  it.each([
    ["/policy-track", "/policy-track?tab=company"],
    ["/policy-track?tab=control", "/policy-track?tab=company"],
    ["/policy-track?tab=consultants", "/policy-track?tab=owner"],
    ["/policy-track?attention=1", "/policy-track?tab=today&when=late"],
    ["/policy-track?company=b%3A1", "/policy-track?tab=company&company=b%3A1&open=steps"],
    ["/policy-track?scope=all", "/policy-track?tab=company&scope=all"],
    ["/policy-track?consultant=u7", "/policy-track?tab=company&consultant=u7"],
    ["/policy-track?tab=deadline", "/policy-track?tab=policy"],
    ["/policy-track?tab=contacts", "/policy-track?tab=company"],
  ])("%s → %s", (from, to) => {
    expect(move(from)).toBe(to);
  });

  it("탭이 없으면 컨설턴트는 「오늘 할 일」로 간다", () => {
    expect(move("/policy-track", consultant)).toBe("/policy-track?tab=today");
    expect(move("/policy-track?tab=control", consultant)).toBe("/policy-track?tab=today");
  });

  it.each(["/policy-track?tab=calendar", "/policy-track?tab=rooms"])("%s 는 그대로 둔다", (from) => {
    expect(move(from)).toBeNull();
  });

  it("겹친 값은 버리지 않는다", () => {
    expect(move("/policy-track?attention=1&scope=all")).toBe("/policy-track?tab=today&scope=all&when=late");
  });

  it("모르는 탭 값은 기본 탭으로 간다", () => {
    expect(move("/policy-track?tab=nope")).toBe("/policy-track?tab=company");
    expect(move("/policy-track?tab=constructor", consultant)).toBe("/policy-track?tab=today");
  });

  it("앱이 붙인 다른 값은 잃지 않는다", () => {
    expect(move("/policy-track?work=1&tab=consultants&consultant=u7")).toBe("/policy-track?tab=owner&work=1&consultant=u7");
  });
});

describe("옛 「정책별 고객사 · 연락 예정」 주소", () => {
  it.each([
    ["/policy-companies", "/policy-track?tab=today"],
    ["/policy-companies?tab=today", "/policy-track?tab=today"],
    ["/policy-companies?tab=companies", "/policy-track?tab=policy"],
    ["/policy-companies?tab=companies&bucket=A", "/policy-track?tab=policy&bucket=A"],
    ["/policy-companies?tab=contacts", "/policy-track?tab=company"],
    ["/policy-companies?tab=contacts&view=calendar", "/policy-track?tab=calendar"],
    ["/policy-companies?tab=today&view=round", "/policy-track?tab=company"],
    ["/policy-companies?tab=today&view=docs", "/policy-track?tab=today"],
    ["/policy-companies?tab=today&view=owners", "/policy-track?tab=owner"],
    ["/policy-companies?tab=nope&scope=all", "/policy-track?tab=today&scope=all"],
  ])("%s → %s", (from, to) => {
    expect(move(from)).toBe(to);
    expect(move(from, consultant)).toBe(to);
  });
});

describe("옛 「내 컨설팅」 주소와 옮기지 않는 주소", () => {
  it("담당자 탭으로 간다", () => {
    expect(move("/consulting-my")).toBe("/policy-track?tab=owner");
    expect(move("/consulting-my?consultant=u7", consultant)).toBe("/policy-track?tab=owner&consultant=u7");
  });

  it.each(["/policy-companies/open?bucket=A", "/consulting-my/open?id=1", "/policy-track/open", "/hr"])("%s 는 그대로 둔다", (from) => {
    expect(move(from)).toBeNull();
  });
});

describe("옮긴 주소", () => {
  it.each([
    "/policy-track",
    "/policy-track?attention=1&scope=all",
    "/policy-track?company=b%3A1",
    "/policy-track?tab=consultants",
    "/policy-companies?tab=contacts&view=calendar",
    "/policy-companies?tab=today&view=owners",
    "/consulting-my",
  ])("%s 를 옮긴 결과는 다시 옮기지 않는다", (from) => {
    expect(move(move(from)!)).toBeNull();
    expect(move(move(from, consultant)!, consultant)).toBeNull();
  });

  it("넘겨받은 값은 고치지 않는다", () => {
    const search = new URLSearchParams("attention=1&scope=all");
    workAddressOf("/policy-track", search, manager);
    expect(search.toString()).toBe("attention=1&scope=all");
  });
});
