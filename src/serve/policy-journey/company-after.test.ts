import { describe, expect, it } from "vitest";
import type { GuideState } from "../policy-deadline/guide-day";
import { companyAfter } from "./company-after";

const TODAY = "2026-03-02";
const BEFORE: GuideState = { nextContact: "2026-03-20", lastContact: "2026-02-20", guidedOn: "2026-02-20", openSince: "2026-02-27", missed: 2 };
const after = (facts: Partial<Parameters<typeof companyAfter>[0]>) =>
  companyAfter({ today: TODAY, before: BEFORE, agreed: null, contacts: [], followUps: [], unsaved: false, ...facts });

describe("저장한 뒤의 고객사 연락 상태", () => {
  it("연락 기록이 없으면 다음 연락일만 다시 정한다", () => {
    expect(after({ followUps: ["2026-03-12", "2026-03-05"] })).toEqual({ ...BEFORE, nextContact: "2026-03-05" });
  });

  it("고객과 잡은 날이 있으면 정책의 「다시 볼 날」보다 먼저 지킨다", () => {
    expect(after({ agreed: "2026-03-20", followUps: ["2026-03-05"] }).nextContact).toBe("2026-03-20");
  });

  it("고객과 잡은 날이 오늘이면 연락한 뒤에만 지운다", () => {
    expect(after({ agreed: TODAY, followUps: ["2026-03-05"] }).nextContact).toBe(TODAY);
    expect(after({ agreed: TODAY, contacts: ["decide"], followUps: ["2026-03-05"] }).nextContact).toBe("2026-03-05");
    expect(after({ agreed: TODAY, contacts: ["decide"] }).nextContact).toBeNull();
  });

  it("고객 답을 듣고 보인 건을 모두 저장했으면 이번 바퀴를 마친다", () => {
    expect(after({ contacts: ["guide", "decide"], followUps: ["2026-03-05"] })).toEqual({
      nextContact: "2026-03-05",
      lastContact: TODAY,
      guidedOn: TODAY,
      openSince: null,
      missed: 0,
    });
  });

  it("보인 건이 남으면 안내한 날은 그대로고 남은 첫날을 적는다", () => {
    expect(after({ contacts: ["decide"], unsaved: true })).toMatchObject({ guidedOn: "2026-02-20", openSince: "2026-02-27", lastContact: TODAY, missed: 0 });
    expect(after({ contacts: ["decide"], unsaved: true, before: { ...BEFORE, openSince: null } }).openSince).toBe(TODAY);
  });

  it("안 받음만 있으면 횟수를 하나 올리고 남은 첫날을 비운다", () => {
    expect(after({ agreed: "2026-03-20", contacts: ["missed", "missed"] })).toEqual({ ...BEFORE, lastContact: TODAY, missed: 3, openSince: null });
  });

  it("오늘 이미 센 안 받음은 다시 세지 않는다", () => {
    expect(after({ contacts: ["missed"], before: { ...BEFORE, lastContact: TODAY } }).missed).toBe(2);
  });
});
