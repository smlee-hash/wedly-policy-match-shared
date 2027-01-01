import { describe, expect, it } from "vitest";
import { arrange } from "./arrange";
import { firstWork } from "./silent";
import { todayWork } from "./today-work";
import { dutyWords } from "./words";
import type { DutyBrief } from "./today-types";
import type { DutyLine } from "./types";

const TODAY = "2027-01-01";

function baseLine(patch: Partial<DutyLine>): DutyLine {
  return {
    id: "id-1",
    kind: "basics",
    group: "start",
    customerKey: "b:5708601652",
    companyName: "테스트기업",
    ownerName: "담당자",
    ownerRole: "consultant",
    bucketKey: null,
    policyTitle: null,
    journeyId: null,
    attempt: 1,
    ref: null,
    markKey: "basics||1",
    reason: "common_docs",
    facts: {},
    dueOn: "2026-12-20",
    dueAt: null,
    movedFrom: null,
    applyEnd: null,
    asks: [
      { factKey: "industry:lines", label: "업종", doc: "홈택스 업종 코드 화면", ask: "", policyCount: 3, got: false },
    ],
    doneWhen: "docs",
    contact: "docs",
    fields: ["memo"],
    version: 1,
    card: "docs",
    ...patch,
  };
}

const BRIEF_WITH_POLICIES: DutyBrief = {
  today: TODAY,
  tomorrow: "2027-01-04",
  askBy: "2027-01-04",
  againOn: "2027-01-08",
  careOn: "2027-02-01",
  policy: null,
  others: [
    { bucketKey: "pol-1", name: "소상공인 경영안정자금", amount: "최대 7천만원", closeOn: "2027-01-15" },
    { bucketKey: "pol-2", name: "스마트상점 기술보급", amount: "최대 1천만원", closeOn: "2027-01-31" },
  ],
  interview: null,
  feedback: null,
  promise: null,
};

describe("정책 중심 오늘 할 일 우선순위·제목·대본", () => {
  it("같은 고객에게 정책 할 일(guide)과 단순 공통 서류(basics)가 같이 있으면 정책 할 일을 먼저 보인다", () => {
    const basics = baseLine({ id: "basics-1", kind: "basics", dueOn: "2026-12-01" });
    const guide = baseLine({
      id: "guide-1",
      kind: "guide",
      group: "policy",
      bucketKey: "pol-1",
      policyTitle: "소상공인 경영안정자금",
      card: "talk",
      contact: "phone",
      reason: "turn",
      dueOn: "2026-12-30",
      applyEnd: "2027-01-15",
      asks: [],
    });
    const out = arrange([basics, guide], [], TODAY);
    const shown = out.filter((l) => l.section !== undefined);
    expect(shown.map((l) => l.id)).toEqual(["guide-1"]);
    expect(out.find((l) => l.id === "basics-1")?.under).toBe("guide-1");
  });

  it("연락 끊긴 고객(quiet)에서도 단순 공통 서류(basics)보다 정책 할 일을 첫 할 일로 고른다", () => {
    const basics = baseLine({ id: "basics-1", kind: "basics", dueOn: "2026-12-01" });
    const guide = baseLine({
      id: "guide-1",
      kind: "guide",
      card: "talk",
      contact: "phone",
      dueOn: "2026-12-30",
      applyEnd: "2027-01-15",
    });
    const picked = firstWork(
      [
        { line: basics, pull: "now", auto: true },
        { line: guide, pull: "now", auto: true },
      ],
      TODAY,
    );
    expect(picked?.line.id).toBe("guide-1");
  });

  it("공통 서류 줄이라도 추천 정책이 있으면 제목·까닭·전화 대본·카톡에 대표 정책명과 금액·마감을 앞세운다", () => {
    const line = baseLine({ brief: BRIEF_WITH_POLICIES });
    const text = todayWork(line, TODAY);
    expect(text?.title).toContain("소상공인 경영안정자금");
    expect(text?.title).toContain("외 1건");
    expect(text?.why).toContain("소상공인 경영안정자금");
    expect(text?.why).toContain("최대 7천만원");
    expect(text?.why).not.toContain("어느 지원을 신청해도 내는 서류라");

    const words = dutyWords(line);
    expect(words?.say.join(" ")).toContain("소상공인 경영안정자금");
    expect(words?.talk.after).toContain("소상공인 경영안정자금");
    expect(words?.talk.after).toContain("스마트상점 기술보급");
    expect(words?.talk.after).not.toContain("• - ");
  });

  it("arrange 멱등성 — basics(연체), promise(연체), guide(오늘)가 섞여도 재정렬 결과가 뒤바뀌지 않는다", () => {
    const basics = baseLine({ id: "basics-1", kind: "basics", dueOn: "2026-12-01" });
    const promise = baseLine({ id: "promise-1", kind: "promise", group: "contact", card: "talk", contact: "phone", dueOn: "2026-12-22", asks: [] });
    const guide = baseLine({ id: "guide-1", kind: "guide", group: "policy", card: "talk", contact: "phone", dueOn: TODAY, applyEnd: "2027-01-15", asks: [] });
    const once = arrange([basics, guide, promise], [], TODAY);
    const twice = arrange(once, [], TODAY);
    expect(twice.filter((l) => l.section !== undefined).map((l) => l.id)).toEqual(
      once.filter((l) => l.section !== undefined).map((l) => l.id),
    );
  });
});
