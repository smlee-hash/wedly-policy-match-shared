import { describe, expect, it } from "vitest";
import type { DutyField, DutyLine } from "../../../serve/policy-work/duty";
import { TODAY } from "../work.fixture";
import { type DutyDraft, NOTHING_TO_WRITE, dateRange, dutyValues, emptyDraft, fieldSpecs, movedSay, nextSay, ownerChoices, savedSay } from "./duty-form";

const line = (kind: string, fields: string[]) => ({ kind, fields: fields as DutyField[] }) as Pick<DutyLine, "kind" | "fields">;
const run = (kind: string, fields: string[], over: Partial<DutyDraft> = {}) => dutyValues(line(kind, fields), { ...emptyDraft(kind, TODAY), ...over }, TODAY);

describe("칸 조합마다 저장 값", () => {
  it("적은 칸만 보낸다", () => {
    expect(run("first_contact", ["memo", "date"], { memo: " 대출이 필요함 ", date: "2026-12-28" })).toEqual({ values: { memo: "대출이 필요함", date: "2026-12-28" }, error: null });
    expect(run("first_contact", ["memo", "date"], { memo: "통화함" })).toEqual({ values: { memo: "통화함" }, error: null });
    expect(run("first_guide", ["memo"])).toEqual({ values: {}, error: null });
    expect(run("owner", ["owner"], { owner: "이담당" })).toEqual({ values: { owner: "이담당" }, error: null });
    expect(run("review", ["result"], { result: "approved" })).toEqual({ values: { result: "approved" }, error: null });
    expect(run("basics", ["date"], { date: "2026-12-28" })).toEqual({ values: { date: "2026-12-28" }, error: null });
  });

  it("「고객이 말한 때」는 고른 말은 when 으로, 직접 적은 날은 date 로 보낸다", () => {
    expect(run("set_date", ["when"], { when: "next_week" })).toEqual({ values: { when: "next_week" }, error: null });
    expect(run("set_date", ["when"], { whenDate: "2027-01-04" })).toEqual({ values: { date: "2027-01-04" }, error: null });
  });

  it("이 줄에 없는 칸에 남은 값은 보내지 않는다", () => {
    expect(run("first_guide", ["memo"], { owner: "이담당", date: "2026-12-28" }).values).toEqual({});
  });

  it("성공보수 청구한 날은 오늘로 시작한다", () => {
    expect(run("invoice", ["date"])).toEqual({ values: { date: TODAY }, error: null });
    expect(run("paid", ["date"]).values).toEqual({});
  });
});

describe("꼭 적어야 하는 칸", () => {
  it.each([
    ["first_contact", ["memo", "date"], "고객이 말한 것을 적어 주세요."],
    ["owner", ["owner"], "맡을 사람을 골라 주세요."],
    ["set_date", ["when"], "날짜를 골라 주세요."],
    ["basics", ["date"], "날짜를 골라 주세요."],
    ["check_in", ["memo", "date"], "날짜를 골라 주세요."],
    ["review", ["result"], "심사 결과를 골라 주세요."],
  ])("%s 가 비면 까닭을 말한다", (kind, fields, error) => {
    expect(run(kind, fields).error).toBe(error);
  });

  it("빈칸만 적으면 빈 칸이다", () => {
    expect(run("promise", ["memo", "date"], { memo: "   " }).error).toBe("고객이 말한 것을 적어 주세요.");
  });
});

describe("흐린 저장 단추를 눌렀을 때", () => {
  it("비어 있는 첫 칸과 할 일을 말한다", () => {
    expect(run("first_contact", ["memo", "date"]).miss).toEqual({ name: "memo", say: "고객이 말한 것을 한 줄 적어 주세요." });
    expect(run("docs", ["date"]).miss).toEqual({ name: "date", say: "보내 주기로 한 날을 적어 주세요." });
    expect(run("set_date", ["when"]).miss).toEqual({ name: "when", say: "고객이 말한 때를 고르거나 날짜를 적어 주세요." });
    expect(run("owner", ["owner"]).miss).toEqual({ name: "owner", say: "맡을 사람을 골라 주세요." });
    expect(run("first_contact", ["memo", "date"], { memo: "통화함", date: TODAY }).miss).toEqual({ name: "date", say: "내일부터 고를 수 있습니다." });
  });

  it("다 적었으면 가리킬 칸이 없다", () => {
    expect(run("owner", ["owner"], { owner: "이담당" }).miss).toBeUndefined();
    expect(run("first_guide", ["memo"]).miss).toBeUndefined();
  });
});

describe("날짜 범위", () => {
  it("앞으로의 날은 내일부터", () => {
    expect(run("basics", ["date"], { date: TODAY }).error).toBe("내일부터 고를 수 있습니다.");
    expect(run("set_date", ["when"], { whenDate: TODAY }).error).toBe("내일부터 고를 수 있습니다.");
    expect(dateRange("date", "docs", TODAY)).toEqual({ min: "2026-12-25" });
  });

  it("지난 일의 날은 오늘까지", () => {
    expect(run("received", ["date"], { date: "2026-12-28" }).error).toBe("오늘이나 지난 날짜를 골라 주세요.");
    expect(run("received", ["date"], { date: TODAY }).error).toBeNull();
    expect(dateRange("date", "paid", TODAY)).toEqual({ max: TODAY });
  });
});

describe("접수 마감까지 남은 근무일이 없을 때", () => {
  const closing = (kind: string, fields: string[], date: string) => dutyValues(line(kind, fields), { ...emptyDraft(kind, TODAY), date }, TODAY, true);

  it("자료를 받기로 한 날을 뒤로 적을 수 없다고 저장하기 전에 말한다", () => {
    const say = "접수 마감까지 남은 근무일이 없어 뒤 날짜로 적을 수 없습니다. 오늘 받을 수 있는지 고객에게 물어보세요.";
    for (const kind of ["basics", "docs"]) {
      expect(closing(kind, ["date"], "2026-12-28"), kind).toMatchObject({ error: say, miss: { name: "date", say } });
      expect(closing(kind, ["date"], ""), kind).toMatchObject({ error: "날짜를 골라 주세요." });
    }
  });

  it("다른 일의 날짜는 막지 않는다", () => {
    expect(closing("received", ["date"], TODAY).error).toBeNull();
    expect(closing("check_in", ["date"], "2026-12-28").error).toBeNull();
  });
});

describe("종류와 칸이 늘어도", () => {
  it("모르는 종류는 기본 이름으로 그리고 날짜 범위를 정하지 않는다", () => {
    expect(fieldSpecs(line("new_kind", ["date", "memo"]))).toEqual([
      { name: "date", label: "날짜", required: true },
      { name: "memo", label: "고객이 말한 것", required: false },
    ]);
    expect(run("new_kind", ["date"], { date: "2020-01-01" }).error).toBeNull();
  });

  it("모르는 칸 이름은 빼고, 적을 칸이 하나도 남지 않으면 까닭을 말한다", () => {
    expect(fieldSpecs(line("first_guide", ["photo", "memo"])).map((spec) => spec.name)).toEqual(["memo"]);
    expect(run("first_guide", ["photo", "memo"], { memo: "들음" })).toEqual({ values: { memo: "들음" }, error: null });
    expect(run("new_kind", ["photo"]).error).toBe(NOTHING_TO_WRITE);
  });
});

describe("저장한 뒤에 보이는 글", () => {
  it("적은 것 한 줄 — 맡긴 사람, 칸 이름과 날짜, 아무것도 없으면 저장했다는 말", () => {
    expect(savedSay(line("owner", ["owner"]), { values: { owner: "이담당" } })).toBe("이담당에게 맡겼습니다.");
    expect(savedSay(line("first_contact", ["memo", "date"]), { values: { memo: "들음", date: "2027-01-04" } })).toBe("다음 연락 날짜 1/4(월)");
    expect(savedSay(line("set_date", ["when"]), { values: { date: "2027-01-04" } })).toBe("다음 연락 날짜 1/4(월)");
    expect(savedSay(line("first_guide", ["memo"]), { values: { memo: "들음" } })).toBe("저장했습니다.");
  });

  it("뒤로 간 할 일은 까닭에 맞는 말", () => {
    const moved = (got: boolean) => ({ dueOn: "2026-12-28", asks: [{ got }] }) as DutyLine;
    expect(movedSay(moved(false), "missed")).toBe("전화를 안 받아 12/28(월)에 다시 나옵니다.");
    expect(movedSay(moved(false), "save")).toBe("12/28(월)에 자료가 왔는지 다시 봅니다.");
    expect(movedSay(moved(true), "save")).toBe("12/28(월)에 다시 나옵니다.");
    expect(movedSay(moved(false), "delay")).toBe("12/28(월)에 다시 나옵니다.");
  });

  it("이어질 고객 할 일은 언제 나오는지와 누구의 목록인지", () => {
    expect(nextSay("2026-12-30", TODAY, null)).toBe("12/30(수)까지입니다. 그날이 되면 「오늘 할 일」에 스스로 나옵니다.");
    expect(nextSay(TODAY, TODAY, null)).toBe("오늘까지입니다. 「오늘 할 일」에 들어갔습니다.");
    expect(nextSay("2026-12-22", TODAY, "이담당")).toBe("12/22(화)까지였습니다. 이담당의 「오늘 할 일」에 들어갔습니다.");
  });
});

describe("맡을 사람", () => {
  it("고객 목록의 담당과 맡은 수", () => {
    expect(ownerChoices([{ owner: "이담당" }, { owner: "김담당" }, { owner: "" }, { owner: "김담당" }])).toEqual([
      { name: "김담당", count: 2 },
      { name: "이담당", count: 1 },
    ]);
  });
});
