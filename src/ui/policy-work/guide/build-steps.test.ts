import { describe, expect, it } from "vitest";
import { buildSteps } from "./build-steps";
import { NONE, NOT_IN_CONTRACT, NOT_IN_NOTICE, OPEN_FORM } from "./guide-format";
import type { StepFacts, StepId } from "./guide-types";

const TODAY = "2026-12-28";
const BASE: StepFacts = {
  customerName: "새봄상사",
  group: "hire",
  spend: null,
  papers: ["고용보험 명부", "근로계약서"],
  allRead: true,
  docsWorkdays: 2,
  money: "720만 원",
  field: { name: "새로 뽑은 직원", value: "근로계약서에 적힌 이름" },
  close: "2027-01-08",
  resultDay: "2027-01-20",
  promiseWithin: "발표 뒤 5일 안",
  promiseDay: null,
  workMonths: 6,
  spendTime: "2개월",
  cashTime: "2주쯤",
  cashDay: null,
  paid: null,
  feeRate: "10%",
  fee: null,
  screens: {},
};

const step = (id: StepId, over: Partial<StepFacts> = {}) => buildSteps({ ...BASE, ...over }, TODAY).find((x) => x.id === id)!;
const texts = (id: StepId, over?: Partial<StepFacts>) => step(id, over).todo.map((t) => t.text);
const whos = (id: StepId, over?: Partial<StepFacts>) => step(id, over).todo.map((t) => t.who);
const rows = (id: StepId, over?: Partial<StepFacts>) => step(id, over).screen!.rows.map((r) => [r.kind, r.name, r.value, r.mark]);

describe("여덟 단계 만들기", () => {
  it("path-01 늘 여덟 단계를 차례대로 만든다", () => {
    for (const group of ["loan", "hire", "spend"] as const) {
      expect(buildSteps({ ...BASE, group }, TODAY).map((x) => x.id)).toEqual(["rules", "lacks", "form", "send", "wait", "promise", "cash", "fee"]);
    }
  });

  it("path-13 기관의 실제 화면 자료가 있으면 그것을 쓰고 공통 그림이라고 하지 않는다", () => {
    const real = { title: "고용24 신청서", rows: [{ kind: "button" as const, name: "저장", value: null, mark: 4 }] };
    expect(step("form", { screens: { form: real } }).screen).toEqual({ ...real, common: false });
  });

  it("path-13 path-76 자료가 없을 때 기관 화면만 공통 그림으로 표시한다", () => {
    const common = (over: Partial<StepFacts>) => buildSteps({ ...BASE, ...over }, TODAY).filter((x) => x.screen?.common).map((x) => x.id);
    expect(common({ group: "spend" })).toEqual(["form", "send", "wait", "promise"]);
    expect(common({ group: "loan" })).toEqual(["form", "send", "wait"]);
    expect(common({ group: "hire" })).toEqual(["form", "send", "wait"]);
  });

  it("path-53 1단계 조건 확인", () => {
    expect(step("rules")).toEqual({ id: "rules", name: "조건 확인", days: "AI가 끝냄", goal: "신청할 수 있는 회사인지 봅니다.", todo: [], screen: null, careful: null });
    // 다 읽지 못했으면 끝냈다고 하지 않는다.
    expect(step("rules", { allRead: false }).days).toBeNull();
  });

  it("path-54 2단계 모자란 것 받기", () => {
    expect(step("lacks")).toMatchObject({ name: "모자란 것 받기", days: "이틀", goal: "답과 서류를 모두 받으면 바로 신청할 수 있습니다." });
    expect([1, 3, 0, null].map((docsWorkdays) => step("lacks", { docsWorkdays }).days)).toEqual(["하루", "영업일 3일", null, null]);
  });

  it("path-55 3단계 할 일 네 가지", () => {
    expect(step("form")).toMatchObject({ name: "신청서 쓰기", days: null, goal: "아래 그림의 번호대로 칸을 채웁니다." });
    expect(texts("form")).toEqual(["회사 이름을 사업자등록증과 똑같이 적습니다.", "신청 금액에 720만 원을 적습니다.", "「새로 뽑은 직원」에 근로계약서에 적힌 이름을 적습니다.", "「임시 저장」을 누릅니다."]);
    expect(whos("form")).toEqual(["us", "us", "us", "us"]);
    expect(texts("form", { field: { name: "수출할 나라", value: "대표님이 정한 나라" } })[2]).toBe("「수출할 나라」에 대표님이 정한 나라를 적습니다.");
  });

  it("path-55 금액과 정책별 칸이 자료에 없으면 확인하라고 적는다", () => {
    expect(texts("form", { money: null, field: null }).slice(1, 3)).toEqual(["신청 금액에 적을 금액을 공고에서 확인해 적습니다.", "이 정책에만 있는 칸을 공고대로 채웁니다."]);
    expect(texts("form", { field: { name: "고칠 곳", value: null } })[2]).toBe("「고칠 곳」에 적을 내용을 대표님께 확인해 적습니다.");
  });

  it("path-56 「신청서」 그림의 칸과 단추", () => {
    expect(step("form").screen).toMatchObject({ title: "신청서", common: true });
    expect(rows("form")).toEqual([
      ["field", "회사 이름", "새봄상사", 1],
      ["field", "신청 금액", "720만 원", 2],
      ["field", "새로 뽑은 직원", "근로계약서에 적힌 이름", 3],
      ["button", "임시 저장", null, 4],
    ]);
    expect(rows("form", { money: null, field: null }).slice(1, 3)).toEqual([["field", "신청 금액", OPEN_FORM, 2], ["field", "정책마다 다른 칸", OPEN_FORM, 3]]);
    expect(rows("form", { field: { name: "고칠 곳", value: null } })[2]).toEqual(["field", "고칠 곳", NONE, 3]);
  });

  it("path-57 3단계 주의", () => {
    expect(step("form").careful).toBe("서류에 적힌 글자와 신청서의 글자가 다르면 다시 내야 합니다.");
  });

  it("path-58 4단계 할 일", () => {
    expect(step("send")).toMatchObject({ name: "신청서 내기", days: null, goal: "서류를 올리고 신청 번호를 받으면 끝납니다." });
    expect(texts("send")).toEqual(["서류 2개를 올립니다.", "휴대폰으로 온 본인 확인을 누릅니다.", "「신청하기」를 누릅니다.", "화면에 나온 신청 번호를 적어 둡니다."]);
    expect(whos("send")).toEqual(["us", "owner", "us", "us"]);
    expect(texts("send", { papers: [] })[0]).toBe("공고에 적힌 서류를 올립니다.");
  });

  it("path-59 「서류 올리기」 그림", () => {
    expect(step("send").screen).toMatchObject({ title: "서류 올리기", common: true });
    expect(rows("send")).toEqual([
      ["file", "고용보험 명부", null, 1],
      ["file", "근로계약서", null, null],
      ["news", "대표님 본인 확인", "휴대폰으로 확인", 2],
      ["button", "신청하기", null, 3],
      ["news", "신청 번호", "신청한 뒤에 나옵니다", 4],
    ]);
    expect(rows("send", { papers: [] })[0]).toEqual(["file", "필요한 서류", NONE, 1]);
    // 담당자가 적은 접수 번호가 있으면 그 번호를 보인다.
    expect(["2026-0117-33", null, ""].map((receiptNo) => rows("send", { receiptNo }).at(-1)![2])).toEqual(["2026-0117-33", "신청한 뒤에 나옵니다", "신청한 뒤에 나옵니다"]);
  });

  it("path-60 4단계 주의에 마감일을 적는다", () => {
    expect(step("send").careful).toBe("1월 8일(금)이 지나면 신청할 수 없습니다.");
    expect(step("send", { close: null }).careful).toBe("신청 마감이 자료에 없습니다. 공고에서 마감을 먼저 확인하세요.");
  });

  it("path-61 심사 기다리는 시간", () => {
    expect(step("wait").name).toBe("심사 기다리기");
    expect(["2027-01-20", TODAY, "2026-12-27", null].map((resultDay) => step("wait", { resultDay }).days)).toEqual(["23일쯤", "오늘 발표", "끝남", NOT_IN_NOTICE]);
  });

  it("path-62 발표 전 목표·할 일·그림", () => {
    expect(step("wait").goal).toBe("기관이 신청한 차례대로 서류를 봅니다. 발표일은 1월 20일(수)입니다.");
    expect(texts("wait")).toEqual(["기관이 서류를 더 달라고 하는지 봅니다.", "기관에서 온 전화를 꼭 받습니다.", "발표일에 결과를 봅니다."]);
    expect(whos("wait")).toEqual(["us", "owner", "us"]);
    expect(step("wait").screen).toMatchObject({ title: "진행 상태", common: true });
    expect(rows("wait")).toEqual([
      ["news", "서류 확인", "보완 요청이 있는지 보기", 1],
      ["news", "기관 전화", "대표님이 받기", 2],
      ["news", "결과 발표", "1월 20일(수)", 3],
    ]);
  });

  it("path-62 발표일이 자료에 없으면 날을 지어내지 않는다", () => {
    const over = { resultDay: null };
    expect(step("wait", over).goal).toBe("기관이 신청한 차례대로 서류를 봅니다. 발표일은 공고에 적혀 있지 않습니다.");
    expect(texts("wait", over)[2]).toBe("발표일을 기관에 물어보고 그날 결과를 봅니다.");
    expect(rows("wait", over)[2]).toEqual(["news", "결과 발표", NOT_IN_NOTICE, 3]);
  });

  it("path-63 발표 당일 목표·할 일·그림", () => {
    const over = { resultDay: TODAY };
    expect(step("wait", over).goal).toBe("오늘 결과가 나옵니다. 기관 화면에서 봅니다.");
    expect(texts("wait", over)).toEqual(["기관 화면에서 「결과 보기」를 누릅니다.", "「선정」인지 「탈락」인지 봅니다.", "아래에서 같은 결과를 고릅니다."]);
    expect(step("wait", over).screen).toMatchObject({ title: "기관 화면", common: true });
    expect(rows("wait", over)).toEqual([
      ["news", "결과 발표", "12월 28일(월)", null],
      ["button", "결과 보기", null, 1],
      ["news", "심사 결과", "선정 또는 탈락", 2],
    ]);
  });

  it("path-63 발표일이 지나면 당일 할 일을 보여 주고 발표 전 문장을 쓰지 않는다", () => {
    const past = step("wait", { resultDay: "2026-12-18" });
    expect(past.goal).toBe("발표일이 지났습니다. 기관 화면에서 결과를 봅니다.");
    expect(past.todo).toEqual(step("wait", { resultDay: TODAY }).todo);
    expect(past.screen?.title).toBe("기관 화면");
  });

  it("path-64 5단계 주의", () => {
    for (const resultDay of ["2027-01-20", TODAY, null]) expect(step("wait", { resultDay }).careful).toBe("기관이 서류를 더 달라고 하면 정해진 날 안에 내야 합니다.");
  });

  it("path-65 융자는 약정 맺기", () => {
    const over = { group: "loan" as const };
    expect(step("promise", over)).toMatchObject({ name: "약정 맺기", days: null, goal: "돈을 빌리고 갚는 약속을 은행과 문서로 적습니다.", careful: "5일 안에 가지 않으면 선정이 취소됩니다." });
    expect(texts("promise", over)).toEqual(["은행에 갈 날을 대표님과 정합니다.", "신분증과 회사 도장을 들고 은행에 갑니다.", "약정서를 읽고 서명합니다."]);
    expect(whos("promise", over)).toEqual(["us", "owner", "owner"]);
    expect(step("promise", over).screen).toMatchObject({ title: "은행 약정서", common: false });
    expect(rows("promise", over)).toEqual([
      ["news", "은행에 가는 날", "발표 뒤 5일 안", 1],
      ["file", "신분증, 회사 도장", null, 2],
      ["button", "서명하기", null, 3],
    ]);
  });

  it("path-65 약정 기한이 공고에 없으면 날수를 지어내지 않는다", () => {
    const over = { group: "loan" as const, promiseWithin: null };
    expect(step("promise", over).careful).toBe("늦게 가면 선정이 취소될 수 있습니다. 은행에 언제까지 가야 하는지 먼저 물어보세요.");
    expect(rows("promise", over)[0]).toEqual(["news", "은행에 가는 날", NOT_IN_NOTICE, 1]);
  });

  it("path-65 약정하러 갈 마지막 날을 적었으면 공고의 날수보다 그 날을 적는다", () => {
    for (const promiseWithin of ["발표 뒤 5일 안", null]) {
      const over = { group: "loan" as const, promiseDay: "2026-12-30", promiseWithin };
      expect(rows("promise", over)[0]).toEqual(["news", "은행에 가는 날", "12월 30일(수)까지", 1]);
      expect(step("promise", over).careful).toBe("12월 30일(수)까지 가지 않으면 선정이 취소될 수 있습니다.");
    }
  });

  it("path-66 채용은 정해진 달 수만큼 일하기", () => {
    expect(step("promise")).toMatchObject({ name: "6개월 일하기", days: "6개월", goal: "뽑은 직원이 6개월 동안 계속 일해야 지원금이 나옵니다.", careful: "6개월 안에 회사가 그 직원을 내보내면 지원금을 받지 못합니다." });
    expect(texts("promise")).toEqual(["직원에게 월급을 달마다 제날에 보냅니다.", "달마다 직원이 계속 다니는지 묻습니다.", "6개월이 되면 지원금을 달라고 신청합니다."]);
    expect(whos("promise")).toEqual(["owner", "us", "us"]);
    expect(step("promise").screen).toMatchObject({ title: "6개월 표", common: false });
    expect(rows("promise")).toEqual([
      ["news", "월급 보내기", "달마다", 1],
      ["news", "계속 다니는지 묻기", "달마다", 2],
      ["button", "지원금 신청하기", null, 3],
    ]);
  });

  it("path-66 달 수가 공고에 없으면 정해진 기간이라고 적는다", () => {
    const got = step("promise", { workMonths: null });
    expect(got).toMatchObject({ name: "계속 일하기", days: NOT_IN_NOTICE, goal: "뽑은 직원이 정해진 기간 동안 계속 일해야 지원금이 나옵니다.", careful: "정해진 기간 안에 회사가 그 직원을 내보내면 지원금을 받지 못합니다." });
    expect(got.todo[2].text).toBe("정해진 기간이 되면 지원금을 달라고 신청합니다.");
    expect(got.screen?.title).toBe("달마다 하는 일");
  });

  it("path-67 그 밖은 협약하고 쓰기", () => {
    const cases = [
      ["buy", "협약한 뒤에 견적서대로 물건을 삽니다.", "설치하기"],
      ["work", "협약한 뒤에 공사를 시작합니다.", "공사하기"],
      ["export", "협약한 뒤에 해외 광고와 번역을 맡깁니다.", "해외 광고 맡기기"],
      [null, "협약한 뒤에 계획한 대로 돈을 씁니다.", "계획한 일 하기"],
    ] as const;
    for (const [spend, action, drawn] of cases) {
      const over = { group: "spend" as const, spend };
      expect(texts("promise", over)).toEqual(["기관 화면에서 협약서에 서명합니다.", action, "계산서와 사진을 모아 기관에 냅니다."]);
      expect(rows("promise", over)).toEqual([["button", "협약서에 서명하기", null, 1], ["news", drawn, "협약한 뒤에", 2], ["file", "계산서, 사진", null, 3]]);
    }
    const over = { group: "spend" as const, spend: "export" as const, spendTime: "3개월" };
    expect(step("promise", over)).toMatchObject({ name: "협약하고 쓰기", days: "3개월", goal: "협약(기관과 하는 약속)을 문서로 적은 뒤에 돈을 씁니다.", careful: "협약하기 전에 쓴 돈은 지원금으로 받지 못합니다." });
    expect(step("promise", over).screen).toMatchObject({ title: "기관 협약 화면", common: true });
    expect(whos("promise", over)).toEqual(["owner", "owner", "us"]);
    expect(step("promise", { ...over, spendTime: null }).days).toBe(NOT_IN_NOTICE);
  });

  it("path-68 융자금·지원금 받기", () => {
    expect(step("cash")).toMatchObject({ name: "지원금 받기", days: "2주쯤", goal: "지원금이 회사 통장에 들어옵니다.", careful: null });
    expect(step("cash", { group: "spend" }).name).toBe("지원금 받기");
    expect(step("cash", { group: "loan", cashTime: "3일쯤" })).toMatchObject({ name: "융자금 받기", days: "3일쯤" });
    expect(step("cash", { cashTime: null }).days).toBe(NOT_IN_NOTICE);
    expect(texts("cash")).toEqual(["들어올 날에 대표님께 지원금이 왔는지 묻습니다.", "통장에서 금액을 봅니다.", "들어온 날과 금액을 적습니다."]);
    expect(whos("cash")).toEqual(["us", "owner", "us"]);
    expect(step("cash").screen).toMatchObject({ title: "회사 통장", common: false });
    expect(rows("cash")).toEqual([
      ["news", "들어올 날", NOT_IN_NOTICE, 1],
      ["money", "지원금", "+ 720만 원", 2],
      ["field", "들어온 날과 금액", "여기에 적기", 3],
    ]);
  });

  it("path-68 들어올 날과 실제 금액이 있으면 그 값을 적고, 없으면 없다고 적는다", () => {
    expect(rows("cash", { cashDay: "2027-01-15", paid: "700만 원" }).map((r) => r[2])).toEqual(["1월 15일(금)", "+ 700만 원", "여기에 적기"]);
    expect(rows("cash", { money: null })[1][2]).toBe(NONE);
  });

  it("path-69 성공보수 받기", () => {
    expect(step("fee")).toMatchObject({ name: "성공보수 받기", days: null, goal: "계약서에 적힌 성공보수(지원금을 받은 뒤 내는 돈)를 받습니다." });
    expect(step("fee", { group: "loan" }).goal).toBe("계약서에 적힌 성공보수(융자금을 받은 뒤 내는 돈)를 받습니다.");
    expect(texts("fee")).toEqual(["들어온 금액의 10%로 청구서를 만듭니다.", "청구서를 카톡으로 보냅니다.", "입금되면 「입금됨」을 누릅니다."]);
    expect(texts("fee", { fee: "72만 원" })[0]).toBe("청구서 금액이 72만 원인지 봅니다.");
    expect(texts("fee", { feeRate: null })[0]).toBe("계약서에서 성공보수를 확인하고 청구서를 만듭니다.");
    expect(texts("fee", { feeRate: null, fee: "72만 원" })[0]).toBe("청구서 금액이 72만 원인지 봅니다.");
  });

  it("path-70 「성공보수 청구서」 그림", () => {
    expect(step("fee").screen).toMatchObject({ title: "성공보수 청구서", common: false });
    expect(rows("fee")).toEqual([
      ["money", "들어온 돈의 10%", "저절로 계산", 1],
      ["button", "카톡으로 보내기", null, 2],
      ["news", "입금됨", "입금한 날", 3],
    ]);
    expect(rows("fee", { fee: "72만 원" })[0][2]).toBe("72만 원");
  });

  it("path-75 비율도 금액도 없으면 「계약서에 적혀 있지 않음」이고, 금액만 있으면 그 금액을 적는다", () => {
    expect(rows("fee", { feeRate: null, fee: null })[0]).toEqual(["money", "성공보수", NOT_IN_CONTRACT, 1]);
    expect(rows("fee", { feeRate: null, fee: "72만 원" })[0]).toEqual(["money", "계약서에 적힌 성공보수", "72만 원", 1]);
    expect(NOT_IN_CONTRACT).toBe("계약서에 적혀 있지 않음");
  });

  it("path-71 8단계 주의", () => {
    expect(step("fee").careful).toBe("지원금이 실제로 들어온 뒤에만 청구합니다.");
    expect(step("fee", { group: "loan" }).careful).toBe("융자금이 실제로 들어온 뒤에만 청구합니다.");
  });
});
