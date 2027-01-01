import { describe, expect, it } from "vitest";
import type { DutyPlace } from "../../serve/policy-duty/types";
import { caseId } from "../../serve/policy-work/types";
import { calendarItems } from "./guide/from-work";
import type { WaitingRoom } from "./screen-types";
import { checkingCompanies, companyRows, dutyShown, managerGaps, ownsCompany, sideIndex, todayGroups, waitingCases, waitingRooms, workIndex } from "./work-rows";
import { calendarRows } from "./work-calendar";
import { company, duties, duty, policy, state, TODAY, work, workCase } from "./work.fixture";

const place = (customerKey: string, ownerName: string): DutyPlace => ({
  customerKey,
  companyName: customerKey,
  ownerName,
  place: "dated",
  why: null,
  since: null,
  days: null,
  dutyId: null,
  nextOn: null,
});

const done = (id: string, customerKey: string, ownerName: string | null) => ({
  id,
  kind: "first_contact",
  customerKey,
  companyName: customerKey,
  ownerName,
  bucketKey: null,
  againOn: null,
  at: `${TODAY}T01:00:00.000Z`,
  undo: null,
});

/** w1 은 위들리(손문기), e1 은 외부(김외부). e1 의 할 일 하나는 안의 확인 담당(배보라)이 한다. */
const data = () =>
  work({
    companies: [company("w1", "위상사", "손문기", { nextContactOn: TODAY }), company("e1", "외상사", "김외부", { aliases: ["e1-old"] })],
    policies: [policy("p1")],
    cases: [workCase("w1", "p1", 3, "guided"), workCase("e1", "p1", 3, "guided")],
    duties: duties(
      [
        duty("dw", { customerKey: "w1", companyName: "위상사", ownerName: "손문기" }),
        duty("de", { customerKey: "e1", companyName: "외상사", ownerName: "김외부" }),
        duty("review", { customerKey: "e1", companyName: "외상사", ownerName: "배보라", bucketKey: "p1", kind: "answer" }),
      ],
      {
        doneToday: [done("xw", "w1", "손문기"), done("xe", "e1", "김외부")],
        places: [place("w1", "손문기"), place("e1", "김외부")],
        checking: [
          { customerKey: "w1", ownerName: "손문기" },
          { customerKey: "e1", ownerName: "김외부" },
        ],
        noDuty: ["w1", "e1-old", "ghost"],
        noOwner: ["nobody"],
        failed: [
          { customerKey: "w1", companyName: "위상사", part: "marks" },
          { customerKey: "e1-old", companyName: "외상사", part: "marks" },
        ],
      },
    ),
    noFits: { companies: { w1: 2, e1: 1 }, policies: { p1: { 손문기: 2, 김외부: 1, "": 3 } } },
    failed: [
      { customerKey: "w1", companyName: "위상사", part: "contacts" },
      { customerKey: "e1", companyName: "외상사", part: "contacts" },
      { customerKey: "ghost", companyName: "모르는곳", part: "contacts" },
    ],
  });

const ids = (rows: readonly { id: string }[] | undefined) => (rows ?? []).map((row) => row.id);
const keys = (rows: readonly { customerKey: string }[] | undefined) => (rows ?? []).map((row) => row.customerKey);

describe("sideIndex — 고른 소속만 남긴 색인", () => {
  it("「전체」는 같은 것을 그대로 돌려준다", () => {
    const index = workIndex(data());
    expect(sideIndex(index, "all")).toBe(index);
  });

  it("외부는 고객 · 할 일 · 끝낸 일 · 자리 · 확인 중을 거르고, 담당 없음은 비운다", () => {
    const view = sideIndex(workIndex(data()), "external").data;
    expect(keys(view.companies)).toEqual(["e1"]);
    expect(ids(view.duties!.duties)).toEqual(["de"]);
    expect(ids(view.duties!.doneToday)).toEqual(["xe"]);
    expect(keys(view.duties!.places)).toEqual(["e1"]);
    expect(keys(view.duties!.checking)).toEqual(["e1"]);
    expect(view.duties!.noOwner).toEqual([]);
    expect(view.duties!.noDuty).toEqual(["e1-old", "ghost"]);
    expect(view.noFits.policies).toEqual({ p1: { 김외부: 1 } });
    expect(managerGaps(view)).toMatchObject({ noOwner: 0, noDuty: 2 });
  });

  it("위들리는 담당 없는 것까지 든다", () => {
    const view = sideIndex(workIndex(data()), "wedly").data;
    expect(keys(view.companies)).toEqual(["w1"]);
    expect(ids(view.duties!.duties)).toEqual(["dw", "review"]);
    expect(ids(view.duties!.doneToday)).toEqual(["xw"]);
    expect(view.duties!.noOwner).toEqual(["nobody"]);
    expect(view.duties!.noDuty).toEqual(["w1", "ghost"]);
    expect(view.noFits.policies).toEqual({ p1: { 손문기: 2, "": 3 } });
  });

  it("못 읽은 고객은 담당으로 거르되, 누구인지 모르면 남긴다", () => {
    const view = sideIndex(workIndex(data()), "external").data;
    expect(keys(view.failed)).toEqual(["e1", "ghost"]);
    expect(keys(view.duties!.failed)).toEqual(["e1-old"]);
  });

  it("찾아보기 지도와 건은 그대로다 — 외부 고객의 일이 안의 담당 이름으로 와도 고객을 찾는다", () => {
    const index = workIndex(data());
    const wedly = sideIndex(index, "wedly");
    expect(wedly.companies).toBe(index.companies);
    expect(wedly.byAlias).toBe(index.byAlias);
    expect(wedly.cases).toBe(index.cases);
    expect(wedly.casesByCompany).toBe(index.casesByCompany);
    expect(wedly.dutiesByCompany).toBe(index.dutiesByCompany);
    expect(wedly.data.cases).toBe(index.data.cases);
  });

  it("할 일을 읽지 못했으면 그대로 못 읽음이다", () => {
    expect(sideIndex(workIndex(work({ duties: null })), "external").data.duties).toBeNull();
  });
});

describe("목록 함수도 소속을 본다 — 담당을 고르면 담당이 먼저다", () => {
  const external = state({ side: "external" });
  const picked = state({ side: "external", owner: "손문기" });

  it("고객 · 할 일 · 확인 중", () => {
    const index = workIndex(data());
    expect(ownsCompany(index, external, "w1")).toBe(false);
    expect(ownsCompany(index, external, "e1")).toBe(true);
    expect(ownsCompany(index, picked, "w1")).toBe(true);
    expect(dutyShown(external, duty("x", { ownerName: "손문기" }))).toBe(false);
    expect(dutyShown(picked, duty("x", { ownerName: "손문기" }))).toBe(true);
    expect(keys(checkingCompanies(index, external))).toEqual(["e1"]);
    expect(companyRows(index, external).map((row) => row.company.customerKey)).toEqual(["e1"]);
  });

  it("오늘 끝낸 일", () => {
    expect(ids(todayGroups(workIndex(data()), external, TODAY)!.done)).toEqual(["xe"]);
  });

  it("팀채팅방 — 이름이 여럿이면 하나라도 맞으면 든다", () => {
    const room = (customerKey: string, ownerName: string): WaitingRoom => ({ id: customerKey, customerKey, companyName: customerKey, ownerName, waitedMinutes: 10, last: "" });
    const rooms = [room("a", "손문기, 김외부"), room("b", "김외부"), room("c", "")];
    expect(waitingRooms(rooms, { owner: "", q: "", side: "external" }).map((item) => item.id)).toEqual(["b"]);
    expect(waitingRooms(rooms, { owner: "", q: "", side: "wedly" }).map((item) => item.id)).toEqual(["a", "c"]);
  });

  it("안의 담당이 하는 일이 소속에 가려도, 그 건을 「차례 아님」이나 새 통화 약속으로 지어내지 않는다", () => {
    const index = sideIndex(workIndex(data()), "external");
    expect(waitingCases(index, external, TODAY).map((item) => item.id)).not.toContain(caseId("e1", "p1"));
    const withCall = data();
    withCall.companies[1] = company("e1", "외상사", "김외부", { nextContactOn: TODAY });
    withCall.duties = duties([duty("call", { customerKey: "e1", companyName: "외상사", ownerName: "배보라", group: "contact" })]);
    const rows = calendarRows(sideIndex(workIndex(withCall), "external"), external, TODAY)!;
    expect(rows.filter((row) => row.title === "통화 약속")).toEqual([]);
  });

  it("안의 담당이 그날 할 일이 있으면, 소속에 가려도 길잡이 달력이 다음 연락을 지어내지 않는다", () => {
    const nextOn = "2026-12-29";
    const held = data();
    held.duties = duties([duty("later", { customerKey: "e1", companyName: "외상사", ownerName: "배보라", dueOn: nextOn })], {
      places: [{ ...place("e1", "김외부"), nextOn }],
    });
    const items = calendarItems(sideIndex(workIndex(held), "external"), external, TODAY)!;
    expect(items.map((item) => item.id)).not.toContain("next:e1");
  });
});
