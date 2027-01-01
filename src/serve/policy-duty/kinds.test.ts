// 종류 28개의 조건 · 기한 · 까닭(NO.1092). 달력: 오늘은 수요일 12/23, 쉬는 날은 주말 · 12/25 · 1/1.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CLOCK,
  customerFacts,
  everyState,
  journey,
  mark,
  material,
  outcome,
  promise,
  TODAY,
  type Over,
} from "./every-state.fixture";
import type { JourneyFact, MarkFact, PromiseFact } from "./facts";
import { joinKey } from "./id";
import { DUTY_KINDS } from "./kinds";
import { isBasicFact } from "./kinds/drafts";
import { buildDuties } from "./rules";
import type { NeedDoc } from "./today-types";

const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T01:00:00.000Z` : iso);
const build = (over: Over) => buildDuties({ customers: [customerFacts(over)], loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
const of = (kind: string, over: Over) => build(over).duties.filter((d) => d.kind === kind);
const kindsOf = (over: Over) => build(over).duties.map((d) => d.kind);
const talked = { firstOn: "2026-12-18", lastOn: "2026-12-18" };
const guided = journey({ id: "j9", bucketKey: "b9", stage: "guided", guidedAt: at("2026-12-21") });

describe("종류 목록", () => {
  // 고객에게 물을 것이 없고 우리가 적기만 하는 일에는 연락 단추가 없다.
  it("종류마다 정한 연락 방법이 있다", () => {
    const by = (contact: string | null) => DUTY_KINDS.filter((k) => k.contact === contact).map((k) => k.kind).sort();
    expect(by(null)).toEqual(["ai_feedback", "call_note", "coach_feedback", "deal", "look_back", "merge_feedback", "owner", "plan"]);
    expect(by("talk")).toEqual(["check_in", "invoice"]);
    expect(by("docs")).toEqual(["apply", "basics", "docs", "proof"]);
    expect(by("phone")).toHaveLength(14);
    expect(by("phone")).toEqual(expect.arrayContaining(["fill", "link"]));
  });

  it("이름이 겹치지 않는 28개다", () => {
    expect(new Set(DUTY_KINDS.map((k) => k.kind)).size).toBe(28);
    expect(DUTY_KINDS).toHaveLength(28);
    expect(DUTY_KINDS.at(-1)!.kind).toBe("check_in");
  });

  it("규칙 파일에는 종류 이름이 하나도 없다", () => {
    const source = readFileSync(new URL("./rules.ts", import.meta.url), "utf8");
    const named = DUTY_KINDS.map((k) => k.kind).filter(
      (name) => new RegExp(`["'\`]${name}["'\`]`).test(source) || (name.includes("_") && source.includes(name)),
    );
    expect(named).toEqual([]);
  });

  it("하루 몫 초안을 내는 종류는 목록에 그렇게 적혀 있다", () => {
    const rich = customerFacts({
      customer: { startedOn: "2026-10-01" },
      contract: { hasBasis: false },
      plans: [{ id: "n1", name: "계획", madeOn: "2026-12-01", version: 1 }],
      calls: [{ key: "t:1", on: "2026-12-01", trouble: "no_text" }],
      callDocs: [{ key: "docs:a", name: "등본", calledOn: "2026-12-01", got: false }],
      journeys: [journey({ linkHint: "R-1" })],
    });
    const unmarked = [...everyState(), rich].flatMap((facts) =>
      DUTY_KINDS.filter((k) => !k.spreads && k.needs.every((part) => facts[part] !== null))
        .filter((k) => k.find(facts as Parameters<typeof k.find>[0], CLOCK, []).some((draft) => draft.spread))
        .map((k) => k.kind),
    );
    expect([...new Set(unmarked)]).toEqual([]);
  });
});

describe("담당 정하기", () => {
  it.each([
    [{ ownerName: null }, "no_owner"],
    [{ ownerHasAccount: false }, "no_account"],
    [{ external: { reviewerName: null } }, "no_reviewer"],
  ])("%o 이면 관리자에게 %s 줄이 간다", (customer, reason) => {
    const result = build({ customer });
    expect(result.duties.filter((d) => d.kind === "owner")).toMatchObject([
      { reason, ownerName: null, ownerRole: "admin", dueOn: "2026-12-01", fields: ["owner"], facts: { startedOn: "2026-12-01" } },
    ]);
    expect(result.noOwner).toEqual(["c1"]);
  });

  it("외부 컨설턴트 고객에게 확인 담당이 있으면 그 사람이 맡는다", () => {
    const result = build({ customer: { ownerHasAccount: false, external: { reviewerName: "이확인" } } });
    expect(result.duties).toMatchObject([{ kind: "first_contact", ownerName: "이확인", ownerRole: "consultant" }]);
    expect(result.noOwner).toEqual([]);
  });

  it("끝난 고객의 열쇠를 따로 알린다", () => {
    expect(build({ customer: { finished: true } }).finished).toEqual(["c1"]);
    expect(build({}).finished).toEqual([]);
  });

  it("끝난 고객에게는 만들지 않는다", () => {
    const result = build({ customer: { ownerName: null, finished: true } });
    expect(result.duties.map((d) => d.kind)).not.toContain("owner");
    expect(result.noOwner).toEqual([]);
  });

  describe("계약금 입금과 해피콜", () => {
    const paid = { paid: true, happycall: true };
    const unpaid = { paid: false, happycall: true };

    it("계약금이 들어오기 전이고 담당도 없는 고객은 어디에도 나오지 않는다", () => {
      const result = build({ customer: { ownerName: null, intake: unpaid } });
      expect(result.duties).toEqual([]);
      expect([result.noOwner, result.noDuty, result.steps, result.places]).toEqual([[], [], [], []]);
      expect(result.stages).toEqual({});
    });

    it.each([
      [{ ownerHasAccount: false }],
      [{ external: { reviewerName: null } }],
    ])("이름이 적힌 고객(%o)은 입금 전이면 담당 정하기에만 없다", (customer) => {
      const result = build({ customer: { ...customer, intake: unpaid } });
      expect(result.duties.map((d) => d.kind)).not.toContain("owner");
      expect(result.noOwner).toEqual([]);
      expect(result.places?.map((place) => place.customerKey)).toEqual(["c1"]);
    });

    it.each([
      [paid, "done"],
      [{ paid: true, happycall: false }, "not_yet"],
      // 기록을 읽지 못했으면 숨기지 않고 모른다고 한다.
      [null, null],
    ])("%o 이면 담당 정하기에 나오고 해피콜은 %s 이다", (intake, happycall) => {
      const result = build({ customer: { ownerName: null, intake } });
      expect(result.duties.filter((d) => d.kind === "owner")).toMatchObject([{ reason: "no_owner", facts: { startedOn: "2026-12-01", happycall } }]);
      expect(result.noOwner).toEqual(["c1"]);
    });

    it("기록을 주지 않는 앱은 입금과 해피콜을 따지지 않는다", () => {
      const [line] = build({ customer: { ownerName: null } }).duties.filter((d) => d.kind === "owner");
      expect(line!.facts).not.toHaveProperty("happycall");
    });

    it("담당이 있는 고객은 입금 기록이 없어도 할 일이 그대로다", () => {
      expect(build({ customer: { intake: { paid: false, happycall: false } } }).duties).toEqual(build({}).duties);
    });
  });
});

describe("첫 연락", () => {
  it.each([
    ["2026-12-23T07:59:00.000Z", "2026-12-23"],
    ["2026-12-23T08:00:00.000Z", "2026-12-24"],
    ["2026-12-24T09:00:00.000Z", "2026-12-28"],
    ["2026-12-25T01:00:00.000Z", "2026-12-28"],
    ["2026-12-19T01:00:00.000Z", "2026-12-21"],
    // KST 로는 다음 날 새벽이다.
    ["2026-12-22T16:00:00.000Z", "2026-12-23"],
  ])("%s 에 배정하면 기한은 %s", (assignedAt, dueOn) => {
    const assignedOn = assignedAt === "2026-12-22T16:00:00.000Z" ? "2026-12-23" : assignedAt.slice(0, 10);
    expect(of("first_contact", { customer: { assignedAt: at(assignedAt) } })).toMatchObject([
      { dueOn, reason: "newly_assigned", facts: { assignedOn } },
    ]);
  });

  it("계약한 날을 알면 시작한 날과 따로 싣는다", () => {
    const facts = (contractOn: string | null) => of("first_contact", { customer: { contractOn } })[0]!.facts;
    expect(facts("2026-11-28")).toMatchObject({ startedOn: "2026-12-01", contractOn: "2026-11-28" });
    expect(facts(null).contractOn).toBeNull();
  });

  it("배정한 때를 모르면 시작한 날이다", () => {
    expect(of("first_contact", { customer: { assignedAt: null } })).toMatchObject([{ dueOn: "2026-12-01" }]);
  });

  it("시작한 지 근무일 20일이 넘었는데 연락이 없으면 연결된 적 없음이다", () => {
    expect(of("first_contact", { customer: { startedOn: "2026-10-01" } })).toMatchObject([{ reason: "never_linked" }]);
  });

  const notAnswered = mark({ key: joinKey("first_contact", "", 1), state: "later", until: "2026-12-23", on: "2026-12-22", missed: true });

  it.each(["2026-12-01", "2026-10-01"])("%s 에 시작한 고객이 전화를 안 받아 넘어온 줄은 안 받은 날을 싣는다", (startedOn) => {
    expect(of("first_contact", { customer: { startedOn, assignedAt: null }, marks: [notAnswered] })).toMatchObject([
      { reason: "not_answered", dueOn: "2026-12-23", facts: { missedOn: "2026-12-22" } },
    ]);
  });

  it("전화를 안 받아 까닭이 바뀌어도 새 고객인지 오래된 고객인지는 남는다", () => {
    const was = (startedOn: string, marks: MarkFact[] = []) =>
      of("first_contact", { customer: { startedOn, assignedAt: null }, marks }).map((line) => [line.reason, line.facts.was]);
    expect(was("2026-12-01")).toEqual([["newly_assigned", "newly_assigned"]]);
    expect(was("2026-10-01")).toEqual([["never_linked", "never_linked"]]);
    expect(was("2026-12-01", [notAnswered])).toEqual([["not_answered", "newly_assigned"]]);
    expect(was("2026-10-01", [notAnswered])).toEqual([["not_answered", "never_linked"]]);
  });

  it("다른 말로 미룬 줄은 까닭이 그대로다", () => {
    const [line] = of("first_contact", { marks: [{ ...notAnswered, missed: false }] });
    expect(line).toMatchObject({ reason: "newly_assigned" });
    expect(line!.facts).not.toHaveProperty("missedOn");
  });

  it("첫 연락을 적은 뒤에 또 미루거나 안 받아도 처음 적은 날과 받을 자료가 그대로다", () => {
    const said = mark({ key: "first_contact||1", on: "2026-12-14" });
    const asked = { materials: { state: "ready" as const, rows: [material()], judgedOn: "2026-12-01" } };
    const [line] = of("first_contact", { ...asked, marks: [said] });
    expect(line!.dueOn).toBe("2026-12-17");
    // 처음 적은 표시를 덮어쓰지 않게 다른 자리에 적는다.
    expect(line!.markKey).not.toBe(said.key);
    for (const next of [
      { state: "later", until: "2026-12-24", missed: true },
      { state: "later", until: "2026-12-30" },
      { state: "done" },
    ] as const) {
      const marks = [mark({ ...next, key: line!.markKey, on: "2026-12-22" }), said];
      expect(of("basics", { ...asked, marks })).toMatchObject([{ dueOn: "2026-12-21", facts: { firstOn: "2026-12-14" } }]);
      const [again] = of("first_contact", { ...asked, marks });
      expect(again).toMatchObject({ id: line!.id, dueOn: next.state === "done" ? "2026-12-28" : next.until });
      expect(again!.version).not.toBe(line!.version);
    }
  });

  it("연결된 연락이 있거나 담당이 없으면 만들지 않는다", () => {
    expect(of("first_contact", { contacts: talked })).toEqual([]);
    expect(of("first_contact", { customer: { ownerName: null } })).toEqual([]);
  });
});

describe("받을 자료", () => {
  const rows = (...list: ReturnType<typeof material>[]) => ({ state: "ready" as const, rows: list, judgedOn: "2026-12-01" });
  const staff = material({ factKey: "number:employees", label: "직원 수", doc: "직원 명단" });
  /** 정책마다 따로 묻는 것. 회사 자료가 다 모이면 판정이 「먼저 받을 것」으로 보내기도 한다. */
  const own = (n: number) => material({ factKey: `ask:b1:${n}`, label: `정책 물음 ${n}`, doc: "" });

  it("기본 자료 열쇠를 알아본다", () => {
    expect(["date:opened", "flag:taxDelinquent", "industry:47", "revenue:202501:202512"].filter(isBasicFact)).toHaveLength(4);
    expect(["doc:plan", "flag:exporter"].filter(isBasicFact)).toEqual([]);
  });

  it("기본 자료는 한 줄로 모은다", () => {
    const over = { contacts: talked, materials: rows(material(), staff) };
    expect(of("docs", over)).toEqual([]);
    expect(of("basics", over)).toMatchObject([{ group: "start", facts: { count: 2 }, asks: [{ factKey: "flag:taxDelinquent" }, { factKey: "number:employees" }] }]);
  });

  it("정책마다 따로 묻는 것만 있으면 받을 것 줄이 서지 않는다", () => {
    const over = { contacts: talked, materials: rows(own(1), material({ factKey: "asked:exportRecord" }), material({ factKey: "flag:loanDelinquent" })) };
    expect(of("basics", over)).toEqual([]);
    expect(of("docs", over)).toEqual([]);
  });

  it.each([
    // 접수 마감 14일 전까지 받는다. 자료가 생긴 날부터 닷새가 더 이르면 그날이다.
    ["2027-01-05", "materials_closing", "2026-12-22"],
    ["2027-01-07", "materials_closing", "2026-12-24"],
    ["2027-01-12", "materials_stale", "2026-12-28"],
    ["2026-12-24", "materials_closing", "2026-12-18"],
    ["2027-01-10", "materials_closing", "2026-12-24"],
  ])("접수 마감이 %s 면 %s · %s", (closesOn, reason, dueOn) => {
    const over = { contacts: talked, materials: rows(material({ closesOn, reason: "stale" })) };
    expect(of("basics", over)).toMatchObject([{ reason, dueOn, applyEnd: closesOn }]);
  });

  it("마감이 다가온 자료는 가장 먼저 마감하는 정책의 이름을 싣는다", () => {
    const journeys = [
      journey({ bucketKey: "b1", title: "늦은 자금", applyEnd: null }),
      journey({ id: "j2", bucketKey: "b2", title: "이른 자금", applyEnd: "2027-01-05" }),
      journey({ id: "j3", bucketKey: "b3", title: "다른 자료의 자금", applyEnd: "2026-12-28" }),
    ];
    const asked = rows(material({ closesOn: "2027-01-05", bucketKeys: ["b1", "b2"] }));
    const facts = { closesOn: "2027-01-05", policy: "이른 자금", docsDue: "2026-12-22" };
    expect(of("basics", { contacts: talked, materials: asked, journeys })).toMatchObject([{ reason: "materials_closing", facts }]);
    expect(of("basics", { contacts: talked, materials: asked })[0]!.facts).toMatchObject({ policy: null });
  });

  it("정책을 처음 본 날이 첫 연락보다 늦으면 그날부터 센다", () => {
    const over = { contacts: talked, materials: rows(staff), journeys: [journey({ firstSeenOn: "2026-12-21" })] };
    expect(of("basics", over)).toMatchObject([{ dueOn: "2026-12-29" }]);
  });

  it("단계 줄이 없는 정책만 묻는 자료는 날마다 다시 판정해도 처음 생긴 날부터 센다", () => {
    const since = "2026-12-21";
    const on = (judgedOn: string, ...marks: MarkFact[]) =>
      of("basics", { contacts: talked, marks, materials: { ...rows({ ...staff, since }), judgedOn } });
    const [line] = on("2026-12-21");
    expect(line).toMatchObject({ dueOn: "2026-12-29" });
    expect(on("2026-12-28")).toEqual([line]);
    // 미뤄 둔 표시도 다음 날 버려지지 않는다.
    const later = mark({ key: line!.markKey, state: "later", until: "2027-01-05", on: "2026-12-21" });
    expect(on("2026-12-28", later)).toMatchObject([{ dueOn: "2027-01-05" }]);
  });

  it("자료가 생긴 뒤에 같은 자료를 묻는 정책이 새로 와도 기한이 뒤로 밀리지 않는다", () => {
    const asked = rows({ ...staff, since: "2026-12-18" });
    const over = { contacts: talked, materials: asked, journeys: [journey({ firstSeenOn: "2026-12-21" })] };
    expect(of("basics", over)).toMatchObject([{ dueOn: "2026-12-28" }]);
  });

  it("첫 연락 날을 함께 싣는다", () => {
    expect(of("basics", { contacts: talked, materials: rows(material()) })).toMatchObject([{ facts: { firstOn: "2026-12-18" } }]);
    expect(of("docs", { contacts: talked, callDocs: [heard("등본", "2026-12-21", false)] })).toMatchObject([{ facts: { firstOn: "2026-12-18" } }]);
  });

  const said = mark({ key: "first_contact||1", state: "done", until: null, on: "2026-12-21" });

  it("통화 기록이 없어도 「첫 연락 하기」에 고객이 말한 것을 적었으면 그날부터 받는다", () => {
    const over = { marks: [said], materials: rows(material()) };
    expect(of("basics", over)).toMatchObject([{ dueOn: "2026-12-29", facts: { firstOn: "2026-12-21" } }]);
    // 통화가 이어지면 그 통화 날이 먼저다.
    expect(of("basics", { ...over, contacts: talked })).toMatchObject([{ dueOn: "2026-12-28", facts: { firstOn: "2026-12-18" } }]);
  });

  it.each([
    ["전화를 안 받아 넘긴 표시", { ...said, state: "later", until: "2026-12-24", missed: true }],
    ["다른 일의 표시", { ...said, key: "check_in||1" }],
    ["하지 않기로 한 표시", { ...said, state: "dropped" }],
  ])("%s는 첫 연락이 아니다", (_, mark) => {
    expect(of("basics", { marks: [mark], materials: rows(material()) })).toEqual([]);
  });

  it("연결된 연락이 없으면 판정 자료는 만들지 않고 통화에서 읽은 서류만 만든다", () => {
    const over = { materials: rows(material()), callDocs: [{ key: "docs:a", name: "등본", calledOn: "2026-12-18", got: false }] };
    expect(of("docs", over)).toMatchObject([{ reason: "call_docs", dueOn: "2026-12-28", asks: [{ factKey: "doc:등본", ask: "" }] }]);
    expect(of("basics", over)).toEqual([]);
  });

  it("판정이 이미 묻는 서류는 통화 쪽에서 또 만들지 않는다", () => {
    const over = { contacts: talked, materials: rows(staff), callDocs: [{ key: "docs:a", name: " 직원명단 ", calledOn: "2026-12-18", got: false }] };
    expect(of("basics", over)[0]!.asks).toHaveLength(1);
  });

  const heard = (name: string, calledOn: string, got: boolean) => ({ key: `docs:${name}:${calledOn}`, name, calledOn, got });
  const listed = (over: Parameters<typeof of>[1]) => of("docs", over)[0]!.asks.map((ask) => [ask.label, ask.got]);

  it("이름이 없는 서류는 어느 날 통화에서 부탁했는지로 적고, 이름이 있는 서류는 그대로 적는다", () => {
    const callDocs = [heard("필요한 서류", "2026-12-18", false), heard("등본", "2026-12-18", false)];
    expect(listed({ callDocs }).map(([label]) => label)).toEqual(["12월 18일 통화에서 부탁한 서류(통화 기록에서 이름 확인)", "등본"]);
  });

  it.each([
    ["연구소", "12월 18일 통화에서 말씀드린 「연구소」 서류"],
    ["25년도랑 26년도", "12월 18일 통화에서 말씀드린 「25년도랑 26년도」 서류"],
    ["신용점수", "12월 18일 통화에서 말씀드린 「신용점수」 서류"],
    ["기금 들어가실 서류", "12월 18일 통화에서 말씀드린 기금 들어가실 서류"],
    ["기금 들어가실 서류들", "12월 18일 통화에서 말씀드린 기금 들어가실 서류들"],
    ["관련 서류 (법인)", "12월 18일 통화에서 말씀드린 관련 서류 (법인)"],
    ["연구전담부서", "12월 18일 통화에서 말씀드린 「연구전담부서」 서류"],
    ["체납", "12월 18일 통화에서 말씀드린 「체납」 서류"],
    ["견적", "12월 18일 통화에서 말씀드린 「견적」 서류"],
    ["임대차", "12월 18일 통화에서 말씀드린 「임대차」 서류"],
    ["세무서", "12월 18일 통화에서 말씀드린 「세무서」 서류"],
    ["관공서", "12월 18일 통화에서 말씀드린 「관공서」 서류"],
    ["매출 목표", "12월 18일 통화에서 말씀드린 「매출 목표」 서류"],
    ["지표", "12월 18일 통화에서 말씀드린 「지표」 서류"],
    ["상표", "12월 18일 통화에서 말씀드린 「상표」 서류"],
  ])("이름만으로 어떤 서류인지 모르는 「%s」는 들은 말과 통화한 날을 함께 적는다", (name, doc) => {
    const [line] = of("docs", { callDocs: [heard(name, "2026-12-18", false)] });
    expect(line!.asks).toEqual([{ factKey: `doc:${name}`, label: `${doc}(통화 기록에서 이름 확인)`, doc, ask: "", policyCount: 0, got: false }]);
  });

  it.each(["서류", "제출 서류", "보완 서류", "구비 서류들", "준비 서류", "기본 서류", "필수 서류", "해당 서류", "그 서류", "추가 제출 서류", "관련 서류 등", "말씀드린 서류", "보내주신 자료", "요청하신 자료", "증빙 자료"])(
    "무엇인지 알 수 없는 「%s」는 통화한 날로만 적는다",
    (name) => {
      const [line] = of("docs", { callDocs: [heard(name, "2026-12-18", false)] });
      expect(line!.asks[0]).toMatchObject({ label: "12월 18일 통화에서 부탁한 서류(통화 기록에서 이름 확인)", doc: "12월 18일 통화에서 말씀드린 서류" });
    },
  );

  it.each(["ISO 인증서", "3개년도 부가세 과세 표준 증명원", "가결산 자료", "매출 증빙", "주주 명부", "조직도", "도면", "수주 목록", "상반기에 신고한 내역", "증서 사진", "확인 공문, 확약 공문", "건축물 대장", "세금계산서 합계표", "통장 사본", "사업계획서",
    "사업계획서 (초안)", "도면 1부", "통장 2장", "사업자등록증 등", "주주 명부들", "국세 납부서", "표창장", "대표님 명함", "회의록", "제품 카탈로그", "포트폴리오", "정관", "4대보험 가입자 명단", "법인 등기부"])(
    "서류 이름인 「%s」는 들은 그대로 적는다",
    (name) => {
      const [line] = of("docs", { callDocs: [heard(name, "2026-12-18", false)] });
      expect(line!.asks[0]).toMatchObject({ label: name, doc: name });
    },
  );

  it("남은 서류를 말한 날부터 받은 것은 「받음」으로 끝에 붙고 기한 · 까닭은 그대로다", () => {
    const waiting = { callDocs: [heard("등본", "2026-12-18", false)] };
    const callDocs = [heard("초본", "2026-12-17", true), heard("인감증명서", "2026-12-18", true), ...waiting.callDocs, heard("통장사본", "2026-12-21", true)];
    expect(listed({ callDocs })).toEqual([["등본", false], ["인감증명서", true], ["통장사본", true]]);
    const [line] = of("docs", { callDocs });
    const [before] = of("docs", waiting);
    expect({ ...line, asks: [] }).toEqual({ ...before, asks: [] });
    expect(line!.asks[1]).toEqual({ factKey: "doc:인감증명서", label: "인감증명서", doc: "인감증명서", ask: "", policyCount: 0, got: true });
  });

  it("판정표가 묻는 기본 자료만 남아도 받은 것을 붙인다", () => {
    const callDocs = [heard("초본", "2026-12-22", true)];
    const [basics] = of("basics", { contacts: talked, materials: rows(material()), callDocs });
    expect(basics!.asks.map((ask) => ask.got)).toEqual([false, true]);
  });

  it("아직 묻는 서류와 겹치는 받은 것은 붙이지 않는다", () => {
    const over = { contacts: talked, materials: rows(staff), callDocs: [heard("직원명단", "2026-12-22", true)] };
    expect(of("basics", over)[0]!.asks).toMatchObject([{ label: "직원 수", got: false }]);
    // 전에 받았어도 뒤에 다시 못 받았다고 한 서류는 「받음」이 아니다.
    const again = { callDocs: [heard("등본", "2026-12-01", false), heard("초본", "2026-12-05", true), heard("초본", "2026-12-10", false)] };
    expect(listed(again)).toEqual([["등본", false], ["초본", false]]);
  });

  it("안 받은 것이 하나도 없으면 줄이 없다", () => {
    expect(of("docs", { callDocs: [heard("등본", "2026-12-18", true)] })).toEqual([]);
    expect(of("basics", { callDocs: [heard("등본", "2026-12-18", true)] })).toEqual([]);
  });

  const later = (name: string, ...bucketKeys: string[]) => material({ factKey: `doc:${name}`, label: name, doc: name, first: false, bucketKeys });
  const labels = (kind: string, over: Over) => of(kind, over).flatMap((line) => line.asks.map((ask) => ask.label));

  it("기본 자료만 할 일로 내고 정책마다 따로 묻는 것은 몇 줄인지만 남긴다", () => {
    const list = Array.from({ length: 300 }, (_, n) => own(n));
    const over = { contacts: talked, materials: rows(...list, material(), staff, later("서류", "b1")) };
    expect(labels("basics", over)).toEqual(["세금 체납 여부", "직원 수"]);
    expect(of("basics", over)).toMatchObject([{ facts: { count: 2, others: 301 } }]);
  });

  it("신청하기로 한 정책에 걸린 것은 먼저 받을 것이 아니어도 모두 낸다", () => {
    const decided = { stage: "decided", guidedAt: at("2026-12-03"), decidedAt: at("2026-12-07") };
    const journeys = [
      journey({ bucketKey: "b1", ...decided, decision: "go" }),
      journey({ id: "j2", bucketKey: "b2", ...decided, decision: "hold" }),
      journey({ id: "j3", bucketKey: "b3", stage: "guided", guidedAt: at("2026-12-03") }),
      journey({ id: "j4", bucketKey: "b4", ...decided, stage: "applied", decision: "go", appliedAt: at("2026-12-09") }),
    ];
    const materials = rows(later("신청할 것", "b1"), later("함께 걸린 것", "b3", "b1"), later("생각 중", "b2"), later("안내만", "b3"), later("신청 끝", "b4"));
    const over = { contacts: talked, materials, journeys };
    // 신청하기로 한 정책에 걸린 것은 신청 줄이 받는다. 서류 줄에 또 나오지 않는다.
    expect(labels("apply", over)).toEqual(["신청할 것", "함께 걸린 것"]);
    expect(labels("docs", over)).toEqual([]);
    // 신청 줄을 만들 수 없을 때(성과를 못 읽음)는 서류 줄이 그대로 받는다.
    expect(labels("docs", { ...over, outcomes: null })).toEqual(["신청할 것", "함께 걸린 것"]);
    expect(of("docs", { ...over, outcomes: null })).toMatchObject([{ facts: { others: 3 } }]);
  });

  it("낼 줄이 하나도 없으면 안 낸 줄이 있어도 할 일을 만들지 않는다", () => {
    const over = { contacts: talked, materials: rows({ ...material(), first: false }, later("사업 계획서", "b1")) };
    expect(of("basics", over)).toEqual([]);
    expect(of("docs", over)).toEqual([]);
  });

  it("기본 자료가 안 내는 줄에만 있으면 기본 자료 줄이 아니다", () => {
    const over = { contacts: talked, materials: rows({ ...material(), first: false }), callDocs: [heard("등본", "2026-12-18", false)] };
    expect(of("basics", over)).toEqual([]);
    expect(of("docs", over)).toMatchObject([{ asks: [{ factKey: "doc:등본" }], facts: { others: 1 } }]);
  });

  it("통화에서 읽은 서류가 안 내는 줄과만 겹치면 남는다", () => {
    const callDocs = [{ key: "docs:a", name: "사업계획서", calledOn: "2026-12-18", got: false }];
    const over = { contacts: talked, materials: rows(later("사업 계획서", "b1")), callDocs };
    expect(of("docs", over)).toMatchObject([{ reason: "call_docs", asks: [{ factKey: "doc:사업계획서" }], facts: { others: 1 } }]);
    expect(of("docs", { contacts: talked, callDocs })).toMatchObject([{ facts: { others: 0 } }]);
  });

  it("아직 판정하지 않은 고객은 따로 알린다", () => {
    const result = build({ contacts: talked, materials: { state: "not-judged" } });
    expect(result.notJudged).toEqual(["c1"]);
  });

  describe("사업자번호가 없어 업체 정보를 못 찾은 고객", () => {
    const unknown = { materials: { state: "not-judged" as const }, contacts: talked };
    const lost = { ...unknown, customer: { needsBizCert: true } };

    it("기본 자료에 사업자등록증 한 줄을 낸다", () => {
      expect(of("basics", lost)).toMatchObject([
        { reason: "materials_missing", dueOn: "2026-12-28", asks: [{ factKey: "doc:사업자등록증", label: "사업자등록증", got: false }] },
      ]);
      expect(of("docs", lost)).toEqual([]);
    });

    it("아직 판정이 안 돌았을 뿐인 고객 · 끝난 고객 · 아직 연락하지 않은 고객에게는 내지 않는다", () => {
      expect(of("basics", unknown)).toEqual([]);
      expect(kindsOf({ ...lost, customer: { needsBizCert: true, finished: true } })).toEqual(["next_chance"]);
      expect(of("basics", { ...lost, contacts: { firstOn: null, lastOn: null } })).toEqual([]);
    });

    it("통화에서 읽은 사업자등록증과 겹치지 않고, 다른 서류는 같은 줄에 묶인다", () => {
      const callDocs = [heard("사업자 등록증", "2026-12-18", false), heard("통장사본", "2026-12-18", false)];
      const lines = of("basics", { ...lost, callDocs });
      expect(lines).toHaveLength(1);
      expect(lines[0]!.asks.map((ask) => ask.label).sort()).toEqual(["사업자등록증", "통장사본"]);
      expect(of("docs", { ...lost, callDocs })).toEqual([]);
    });
  });

  describe("공통 서류", () => {
    const need = (key: string, name: string, got = false): NeedDoc => ({ key, name, got, source: "홈택스", how: [], look: [], tell: null, why: null, workdays: null });
    const commonDocs = [need("bizReg", "사업자등록증", true), need("smeCert", "중소기업확인서"), need("taxNat", "국세 납세증명서")];
    const calm = { contacts: talked, materials: { state: "not-judged" as const }, commonDocs };

    it("처음 이야기한 날부터 못 받은 서류를 이름마다 한 줄에 내고, 근무일 닷새 안에 받는다", () => {
      expect(of("basics", calm)).toMatchObject([
        {
          reason: "common_docs",
          dueOn: "2026-12-28",
          asks: [
            { factKey: "common:smeCert", label: "중소기업확인서", got: false, source: "홈택스" },
            { factKey: "common:taxNat", label: "국세 납세증명서", got: false },
          ],
        },
      ]);
      expect(of("docs", calm)).toEqual([]);
    });

    it("아직 이야기하지 않은 고객 · 끝난 고객 · 다 받은 고객에게는 줄이 없다", () => {
      expect(of("basics", { ...calm, contacts: { firstOn: null, lastOn: null } })).toEqual([]);
      expect(kindsOf({ ...calm, customer: { finished: true } })).toEqual(["next_chance"]);
      expect(of("basics", { ...calm, commonDocs: commonDocs.map((doc) => ({ ...doc, got: true })) })).toEqual([]);
    });

    it("신청하기로 한 정책이 이미 받고 있는 서류는 빼고, 그 정책에 없는 서류는 남긴다", () => {
      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const policyDocs = [{ bucketKey: go.bucketKey, left: 1, docs: [need("taxNat", "국세 납세증명서")] }];
      const [line] = of("basics", { ...calm, journeys: [go], policyDocs });
      expect(line!.asks.map((ask) => ask.factKey)).toEqual(["common:smeCert"]);
      // 통화에서 다른 이름으로 들은 같은 서류도 그 정책이 받는다.
      const callDocs = [heard("국세 완납증명서", "2026-12-18", false), heard("통장사본", "2026-12-18", false)];
      const called = of("basics", { ...calm, journeys: [go], policyDocs, callDocs });
      expect(called[0]!.asks.map((ask) => ask.factKey).sort()).toEqual(["common:smeCert", "doc:통장사본"]);
    });

    it("어느 정책에서든 이미 받은 공통 서류는 다시 부탁하지 않는다", () => {
      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const policyDocs = [{ bucketKey: go.bucketKey, left: 0, docs: [need("taxNat", "국세 납세증명서", true)] }];
      expect(of("basics", { ...calm, journeys: [go], policyDocs })[0]!.asks.map((ask) => ask.factKey)).toEqual(["common:smeCert"]);
    });

    it("한 정책에서 「필요 없음」으로 정한 공통 서류는 받은 것이 아니라, 미리 받을 것에 그대로 남는다", () => {
      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const policyDocs = [{ bucketKey: go.bucketKey, left: 0, docs: [need("taxNat", "국세 납세증명서", true)], unneeded: ["taxNat"] }];
      expect(of("basics", { ...calm, journeys: [go], policyDocs })[0]!.asks.map((ask) => ask.factKey)).toEqual(["common:smeCert", "common:taxNat"]);
    });

    it("판정 자료 · 통화에서 들은 서류와 같은 종류면 한 번만 부탁한다", () => {
      const materials = rows(material({ factKey: "profile:companyScale", label: "회사 크기", doc: "중소기업 확인서" }));
      const callDocs = [heard("국세 납세증명서", "2026-12-18", false), heard("통장사본", "2026-12-18", false)];
      const lines = of("basics", { ...calm, materials, callDocs });
      expect(lines).toHaveLength(1);
      expect(lines[0]!.asks.map((ask) => ask.factKey).sort()).toEqual(["common:smeCert", "common:taxNat", "doc:통장사본"]);
      expect(of("docs", { ...calm, materials, callDocs })).toEqual([]);
    });

    it("한 이름이 두 서류를 뜻하면 둘 다 부탁할 때만 공통 서류로 합친다", () => {
      const materials = rows(material({ label: "밀린 세금", doc: "국세·지방세 납세증명서" }));
      const asks = (taxLocal: boolean) =>
        of("basics", { ...calm, materials, commonDocs: [need("taxNat", "국세 완납증명서"), need("taxLocal", "지방세 완납증명서", taxLocal)] })[0]!.asks;
      expect(asks(false).map((ask) => ask.factKey).sort()).toEqual(["common:taxLocal", "common:taxNat"]);
      // 하나를 이미 받았으면 밀린 세금이 있는지는 아직 모르는 것이라 물음을 남긴다.
      expect(asks(true).map((ask) => ask.factKey).sort()).toEqual(["common:taxNat", "flag:taxDelinquent"]);
    });

    it("이미 받았거나 따로 부탁하는 서류는 다시 부탁하지 않고, 아직 모르는 것만 말로 묻는다", () => {
      const both = rows(material({ label: "밀린 세금", doc: "국세·지방세 납세증명서" }));
      const papers = (taxNat: boolean, taxLocal: boolean) => [need("taxNat", "국세 완납증명서", taxNat), need("taxLocal", "지방세 완납증명서", taxLocal)];
      const asked = (over: Over) => of("basics", { ...calm, materials: both, ...over })[0]!.asks.find((ask) => ask.factKey === "flag:taxDelinquent");
      const spoken = { label: "밀린 세금", doc: "", ask: "밀린 세금이 있으신가요?", got: false };
      expect(asked({ commonDocs: papers(true, false) })).toMatchObject({ ...spoken, held: "국세 완납증명서", paper: "국세·지방세 납세증명서" });
      expect(asked({ commonDocs: papers(true, true) })).toMatchObject({ ...spoken, held: "국세 완납증명서, 지방세 완납증명서" });

      // 신청할 정책이 받고 있는 서류는 아직 받은 것이 아니다.
      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const policyDocs = (got: boolean) => [{ bucketKey: go.bucketKey, left: 1, docs: [need("taxNat", "국세 완납증명서", got)] }];
      const waiting = asked({ journeys: [go], commonDocs: papers(false, false), policyDocs: policyDocs(false), materials: rows(material({ label: "밀린 세금", doc: "국세·지방세 납세증명서", bucketKeys: [] })) });
      expect(waiting).toMatchObject(spoken);
      expect(waiting).not.toHaveProperty("held");
    });

    it("한 서류에서 두 가지를 확인해야 하면 서류를 두 번 부탁하지 않고 모르는 것을 하나씩 묻는다", () => {
      const materials = rows(
        material({ factKey: "date:opened", label: "사업을 시작한 날", doc: "사업자등록증", ask: "개업일이 언제인가요?" }),
        material({ factKey: "profile:region", label: "사업장 주소", doc: "사업자등록증", ask: "사업장 주소가 어디인가요?" }),
      );
      const asks = of("basics", { ...calm, materials })[0]!.asks.filter((ask) => !ask.factKey.startsWith("common:"));
      expect(asks.map(({ label, doc, ask, held }) => [label, doc, ask, held])).toEqual([
        ["사업을 시작한 날", "", "개업일이 언제인가요?", "사업자등록증"],
        ["사업장 주소", "", "사업장 주소가 어디인가요?", "사업자등록증"],
      ]);
    });

    it("받아 둔 서류를 통화에서 다시 부탁했으면, 판정이 말로만 물어도 그 서류는 받을 것에 남는다", () => {
      const materials = rows(material({ factKey: "date:opened", label: "사업을 시작한 날", doc: "사업자등록증", ask: "개업일이 언제인가요?" }));
      const callDocs = [heard("사업자등록증", "2026-12-18", false)];
      const asks = build({ ...calm, materials, callDocs }).duties.flatMap((line) => line.asks);
      expect(asks.filter((ask) => ask.doc === "사업자등록증").map((ask) => ask.factKey)).toEqual(["doc:사업자등록증"]);
    });

    // 운영의 판정 자료에는 늘 그 자료를 묻는 정책이 하나 이상 걸려 있다.
    it("신청 중인 정책에서 전에 받은 서류도 통화에서 다시 부탁했으면 남고, 그 정책이 아직 받고 있는 서류만 겹치지 않게 뺀다", () => {
      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const callDocs = [heard("사업자등록증", "2026-12-18", false)];
      const asksOf = (ask: string, over: Over) => {
        const materials = rows(material({ factKey: "date:opened", label: "사업을 시작한 날", doc: "사업자등록증", ask, bucketKeys: [go.bucketKey] }));
        return build({ ...calm, journeys: [go], materials, callDocs, ...over }).duties.flatMap((line) => line.asks.map((one) => one.factKey));
      };
      const policyDocs = (got: boolean) => [{ bucketKey: go.bucketKey, left: got ? 0 : 1, docs: [need("bizReg", "사업자등록증", got)] }];
      const answer = { key: "date:opened", name: "사업을 시작한 날", value: "받음", ask: "", more: null, why: null, good: null, bad: null };
      const terms = [{ bucketKey: go.bucketKey, resultOn: null, reviewText: null, payText: null, heard: [answer] }];
      const again = "doc:사업자등록증";

      // 신청 줄이 말로만 묻거나, 이미 받았거나, 답을 들었으면 그 서류를 부탁하는 줄이 없다.
      expect(asksOf("개업일이 언제인가요?", { policyDocs: policyDocs(true) })).toContain(again);
      expect(asksOf("개업일이 언제인가요?", {})).toContain(again);
      expect(asksOf("", { policyDocs: policyDocs(true) })).toContain(again);
      expect(asksOf("", { terms })).toContain(again);

      // 신청 줄이 그 서류를 부탁하고 있으면 한 번만 부탁한다.
      expect(asksOf("개업일이 언제인가요?", { policyDocs: policyDocs(false) })).not.toContain(again);
      expect(asksOf("", {})).toContain("date:opened");
      expect(asksOf("", {})).not.toContain(again);
    });

    it("신청 줄이나 오래된 자료가 부탁하는 서류를 통화에서 다른 이름으로 들었으면 한 번만 부탁한다", () => {
      const got = commonDocs.map((doc) => ({ ...doc, got: true }));
      const callDocs = [heard("국세 완납증명서", "2026-12-18", false)];
      const taxAsks = (over: Over) => build({ ...calm, commonDocs: got, callDocs, ...over }).duties.flatMap((line) => line.asks.map((one) => one.doc)).filter((doc) => doc.startsWith("국세"));
      expect(taxAsks({ materials: rows(material({ label: "밀린 세금", doc: "국세 납세증명서", reason: "stale" })) })).toEqual(["국세 납세증명서"]);

      const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), applyEnd: "2027-02-26" });
      const materials = rows(material({ label: "밀린 세금", doc: "국세 납세증명서", ask: "", bucketKeys: [go.bucketKey] }));
      expect(taxAsks({ journeys: [go], materials })).toEqual(["국세 납세증명서"]);
    });

    it("통화에서 해를 정해 부탁한 서류는, 해가 없거나 다른 해인 같은 종류를 부탁하고 있어도 남는다", () => {
      const called = (...names: string[]) =>
        of("basics", { ...calm, commonDocs: [need("fin", "2024년 재무제표")], callDocs: names.map((name) => heard(name, "2026-12-18", false)) })[0]!.asks.map((ask) => ask.factKey);
      expect(called("25년 가결산 재무제표")).toContain("doc:25년 가결산 재무제표");
      expect(called("24, 25년 재무제표")).toContain("doc:24, 25년 재무제표");
      expect(called("24년 재무제표", "재무제표")).toEqual(["common:fin"]);
      expect(called("24~25년 재무제표")).toContain("doc:24~25년 재무제표");
      // 「30일」은 해가 아니다.
      expect(called("30일 이내 재무제표")).toEqual(["common:fin"]);
    });

    it("통화에서 부탁한 다른 규격의 인증서는, 같은 종류의 인증서를 부탁하고 있어도 남는다", () => {
      const called = (name: string) => of("basics", { ...calm, commonDocs: [need("iso", "ISO 9001 인증서")], callDocs: [heard(name, "2026-12-18", false)] })[0]!.asks.map((ask) => ask.factKey);
      expect(called("ISO 14001 인증서")).toEqual(["common:iso", "doc:ISO 14001 인증서"]);
      expect(called("ISO 9001 인증서")).toEqual(["common:iso"]);
    });

    it("오래되어 새로 받아야 하는 서류는 받아 둔 것이 있어도 서류를 그대로 다시 부탁한다", () => {
      const materials = rows(material({ factKey: "date:opened", label: "사업을 시작한 날", doc: "사업자등록증", ask: "개업일이 언제인가요?", reason: "stale" }));
      const [line] = of("basics", { ...calm, commonDocs: commonDocs.map((doc) => ({ ...doc, got: true })), materials });
      expect(line!.reason).toBe("materials_stale");
      expect(line!.asks[0]).toMatchObject({ factKey: "date:opened", doc: "사업자등록증" });
      expect(line!.asks[0]).not.toHaveProperty("held");
    });

    it("물어볼 말이 없는 자료는 받은 종류라도 서류 이름으로 남긴다", () => {
      const materials = rows(material({ factKey: "date:opened", label: "사업을 시작한 날", doc: "사업자등록증", ask: "" }));
      expect(of("basics", { ...calm, materials })[0]!.asks.find((ask) => ask.factKey === "date:opened")).toMatchObject({ doc: "사업자등록증" });
    });

    it("사업자번호를 모르는 고객은 받았다고 표시했어도 사업자등록증을 다시 받는다", () => {
      const [line] = of("basics", { ...calm, customer: { needsBizCert: true } });
      expect(line!.asks.map((ask) => ask.factKey)).toEqual(["common:bizReg", "common:smeCert", "common:taxNat"]);
    });

    it("공통 서류를 못 읽었으면 못 읽었다고 알리고, 사업자등록증만 옛 규칙으로 받는다", () => {
      const over = { ...calm, customer: { needsBizCert: true }, commonDocs: null };
      expect(build(over).failed).toMatchObject([{ customerKey: "c1", part: "commonDocs" }]);
      expect(of("basics", over)).toMatchObject([{ reason: "materials_missing", asks: [{ factKey: "doc:사업자등록증" }] }]);
    });
  });

  it("끝난 고객에게는 만들지 않는다", () => {
    const over = { customer: { finished: true }, contacts: talked, materials: rows(material()) };
    expect(kindsOf(over)).toEqual(["next_chance"]);
  });
});

describe("안내", () => {
  const timed = journey({ guideDue: { on: "2026-12-24", at: "2026-12-24T02:00:00.000Z" } });

  it("안내한 적이 없는 고객은 시작 묶음의 첫 안내다", () => {
    expect(of("first_guide", { journeys: [timed] })).toMatchObject([
      { group: "start", reason: "guide_closing", dueOn: "2026-12-24", dueAt: "2026-12-24T02:00:00.000Z", bucketKey: "b1" },
    ]);
    expect(of("guide", { journeys: [timed] })).toEqual([]);
  });

  it("안내한 적이 있으면 정책 묶음의 안내다", () => {
    expect(of("guide", { journeys: [timed, guided] })).toHaveLength(1);
    expect(of("first_guide", { journeys: [timed, guided] })).toEqual([]);
  });

  it("다시 볼 날을 정했으면 그 날이고 접수 마감을 넘지 않는다", () => {
    const row = { ...timed, followUpOn: "2026-12-30", applyEnd: "2026-12-29" };
    expect(of("first_guide", { journeys: [row] })).toMatchObject([{ reason: "asked_later", dueOn: "2026-12-29", dueAt: null }]);
  });

  it("기한이 정해진 줄이 없고 차례가 있으면 고객에게 한 줄이다", () => {
    const over = { journeys: [journey(), journey({ id: "j2", bucketKey: "b2" })], turn: { on: "2026-12-28", nextOpenOn: null } };
    expect(of("first_guide", over)).toMatchObject([{ reason: "turn", dueOn: "2026-12-28", bucketKey: null }]);
  });

  it("우리 순번으로 온 차례가 지나면 늦은 일이 아니라는 표시가 붙고, 날짜는 그대로다", () => {
    const line = (turn: { on: string; ours?: true }, over: Over = {}) =>
      of("first_guide", { journeys: [journey()], turn: { ...turn, nextOpenOn: null }, ...over })[0]!;
    expect(line({ on: "2026-12-21", ours: true })).toMatchObject({ reason: "turn", dueOn: "2026-12-21", movedFrom: null, backlog: true });
    // 고객과 정한 날 · 서류 마감 · 곧 마감되는 돈으로 오른 차례는 늦은 일이다.
    expect(line({ on: "2026-12-21" })).not.toHaveProperty("backlog");
    // 오늘이거나 앞날이면 늦지 않아 표시할 것이 없다.
    expect(line({ on: TODAY, ours: true })).not.toHaveProperty("backlog");
    expect(line({ on: "2026-12-28", ours: true })).not.toHaveProperty("backlog");
    // 사람이 다시 볼 날을 골랐으면 그날은 우리 순번이 아니다.
    const marks = [mark({ key: "guide||1", state: "later", until: "2026-12-22", on: "2026-12-21" })];
    expect(line({ on: "2026-12-21", ours: true }, { marks })).toMatchObject({ dueOn: "2026-12-22" });
    expect(line({ on: "2026-12-21", ours: true }, { marks })).not.toHaveProperty("backlog");
  });

  it("전에 안내한 고객의 다음 차례도 같은 표시를 붙인다", () => {
    const journeys = [journey(), journey({ id: "j2", bucketKey: "b2", stage: "guided", guidedAt: at("2026-12-15"), gone: true })];
    expect(of("guide", { journeys, turn: { on: "2026-12-21", nextOpenOn: null, ours: true } })).toMatchObject([{ reason: "turn", backlog: true }]);
  });

  it("차례 줄은 가장 이른 준비 시작일을 싣고, 셀 수 없으면 싣지 않는다", () => {
    const turn = { on: TODAY, nextOpenOn: null };
    const factsOf = (...ends: (string | null)[]) =>
      of("first_guide", { contacts: talked, turn, journeys: ends.map((applyEnd, i) => journey({ id: `j${i}`, bucketKey: `b${i}`, applyEnd })) })[0]!.facts;
    // 1/22 의 14일 앞은 1/8 이다. 서류를 모르면 거기서 5근무일을 더 앞당긴다.
    expect(factsOf("2027-02-05", "2027-01-22")).toMatchObject({ found: 2, startOn: "2026-12-31" });
    expect(factsOf(null)).not.toHaveProperty("startOn");
  });

  it("거절했거나 떨어진 정책이 있으면 다음 정책을 안내하는 차례다", () => {
    const turn = { on: TODAY, nextOpenOn: null };
    const factsOf = (over: Parameters<typeof journey>[0]) =>
      of("guide", { turn, journeys: [journey({ id: "j2", bucketKey: "b2" }), { ...guided, ...over }] })[0]!.facts;
    expect(factsOf({ stage: "closed", result: "dropped", decidedAt: at("2026-12-22"), closedOn: "2026-12-22" })).toMatchObject({ next: 1 });
    expect(factsOf({ stage: "closed", result: "rejected", appliedAt: at("2026-12-01"), closedOn: "2026-12-22" })).toMatchObject({ next: 1 });
    expect(factsOf({ gone: true })).not.toHaveProperty("next");
  });

  it("안내 기한이 없는 정책도 다시 볼 날을 정했으면 그 날 나온다", () => {
    const row = journey({ followUpOn: "2026-12-24" });
    expect(of("first_guide", { journeys: [row] })).toMatchObject([{ reason: "asked_later", dueOn: "2026-12-24", bucketKey: "b1", dueAt: null }]);
  });

  it("한 정책을 먼 날로 미뤄도 다른 새 정책의 차례 줄은 남는다", () => {
    const later = journey({ followUpOn: "2027-02-01" });
    const fresh = journey({ id: "j2", bucketKey: "b2", firstSeenOn: "2026-12-15" });
    const turn = { on: "2026-12-23", nextOpenOn: null };
    expect(of("first_guide", { journeys: [later, fresh], turn })).toMatchObject([
      { reason: "turn", dueOn: "2026-12-23", bucketKey: null },
      { reason: "asked_later", dueOn: "2027-02-01", bucketKey: "b1" },
    ]);
    // 미룬 정책뿐이면 차례가 와도 그 정책을 다시 꺼내지 않는다.
    expect(of("first_guide", { journeys: [later], turn })).toMatchObject([{ reason: "asked_later" }]);
    // 기한이 있는 안내가 있으면 그 전화에서 함께 안내한다.
    expect(of("first_guide", { journeys: [{ ...later, ...{ id: "j3", bucketKey: "b3" } }, fresh, timed], turn }).map((d) => d.reason)).toEqual([
      "guide_closing",
      "asked_later",
    ]);
  });

  it("정책을 찾은 날을 함께 싣는다. 차례 줄은 가장 새 정책의 날이다", () => {
    const fresh = journey({ id: "j2", bucketKey: "b2", firstSeenOn: "2026-12-23" });
    const turn = { on: "2026-12-23", nextOpenOn: null };
    const factsOf = (over: Over) => of("first_guide", over)[0]!.facts;
    expect(factsOf({ journeys: [timed] })).toMatchObject({ foundOn: "2026-12-01" });
    expect(factsOf({ journeys: [journey(), fresh], turn })).toMatchObject({ foundOn: "2026-12-23" });
    const missed = { kind: "missed", on: "2026-12-22", why: "" } as const;
    expect(factsOf({ journeys: [journey({ followUpOn: "2026-12-24", wait: missed })] })).toMatchObject({ foundOn: "2026-12-01", missedOn: "2026-12-22" });
  });

  it("오늘 차례를 못 읽었으면 첫 안내가 없다고 하지 않는다", () => {
    const result = build({ journeys: [journey()], turn: null });
    expect(result.duties.filter((d) => d.kind === "first_guide")).toEqual([]);
    expect(result.failed).toContainEqual({ customerKey: "c1", companyName: "가나상사", part: "turn" });
  });

  describe("AI 가 맞는 정책을 확인하는 동안", () => {
    const turn = { on: "2026-12-23", nextOpenOn: null };
    const guides = (over: Over) => build(over).duties.filter((d) => d.kind === "first_guide" || d.kind === "guide");
    const checkingOf = (over: Over) => build(over).checking.map((row) => row.customerKey);

    it.each([
      ["판정 없음 · 확인하는 중", "reading", 0, ["c1"]],
      ["판정이 끝났고 맞지 않음", "not-fit", 0, []],
      ["판정이 끝났고 신청할 수 있음", "can-apply", 1, []],
      ["판정이 끝났고 자료를 받아야 함", "need-materials", 1, []],
    ] as const)("%s: 안내 할 일과 확인하는 고객", (_, fit, count, checking) => {
      // 기한이 있는 안내와 이번 차례의 안내가 같은 규칙이다.
      for (const over of [{ journeys: [{ ...timed, fit }] }, { journeys: [journey({ fit })], turn }]) {
        expect(guides(over)).toHaveLength(count);
        expect(checkingOf(over)).toEqual(checking);
      }
    });

    it("맞는 정책이 하나라도 있으면 그 정책만 안내하고 확인하는 고객으로 세지 않는다", () => {
      const other = journey({ id: "j2", bucketKey: "b2", fit: "reading", firstSeenOn: "2026-12-22" });
      const result = build({ journeys: [timed, { ...other, guideDue: timed.guideDue }] });
      expect(result.duties.filter((d) => d.kind === "first_guide").map((d) => d.bucketKey)).toEqual(["b1"]);
      expect(result.checking).toEqual([]);
      // 차례 줄의 「정책을 찾은 날」도 확인이 끝난 정책의 날이다.
      expect(of("first_guide", { journeys: [journey(), other], turn })).toMatchObject([{ reason: "turn", facts: { foundOn: "2026-12-01" } }]);
    });

    it("사람이 다시 볼 날을 정한 정책은 그날 그대로 나온다", () => {
      const row = journey({ fit: "reading", followUpOn: "2026-12-24" });
      expect(of("first_guide", { journeys: [row] })).toMatchObject([{ reason: "asked_later", dueOn: "2026-12-24" }]);
      expect(build({ journeys: [row] }).checking).toEqual([]);
    });

    it("다른 정책이 있어도 안내 할 일이 하나도 서지 않았으면 확인하는 고객으로 남긴다", () => {
      const hidden = { ...timed, id: "j2", bucketKey: "b2", fit: "reading" } as const;
      const over = { journeys: [journey({ fit: "need-materials" }), hidden], turn: { on: null, nextOpenOn: null } };
      expect(guides(over)).toEqual([]);
      expect(checkingOf(over)).toEqual(["c1"]);
      expect(checkingOf({ ...over, turn: null })).toEqual(["c1"]);
    });

    it("할 사람을 함께 낸다 — 외부 컨설턴트 고객은 안의 확인 담당, 담당이 없는 고객은 없음", () => {
      const journeys = [{ ...timed, fit: "reading" as const }];
      const ownerOf = (customer: Over["customer"]) => build({ journeys, customer }).checking.map((row) => row.ownerName);
      expect(ownerOf({ ownerName: "외부 하나", external: { reviewerName: "이확인" } })).toEqual(["이확인"]);
      expect(ownerOf({ ownerName: null })).toEqual([null]);
    });

    it("고객이 신청하기로 한 정책 · 약속 · 서류 할 일은 숨기지 않는다", () => {
      const go = journey({ stage: "decided", decision: "go", fit: "reading", guidedAt: at("2026-12-03"), decidedAt: at("2026-12-07") });
      const over = {
        contacts: talked,
        journeys: [go, journey({ id: "j2", bucketKey: "b2", fit: "reading", guideDue: timed.guideDue })],
        promises: [promise({ madeOn: "2026-12-21", dueOn: "2026-12-24" })],
        callDocs: [{ key: "docs:a", name: "등본", calledOn: "2026-12-18", got: false }],
      };
      const kinds = kindsOf(over);
      expect(kinds).toEqual(expect.arrayContaining(["apply", "promise", "docs"]));
      expect(kinds).not.toContain("guide");
      expect(checkingOf(over)).toEqual(["c1"]);
      expect(of("answer", { journeys: [{ ...guided, fit: "reading" }] })).toHaveLength(1);
    });

    it("끝난 고객 · 빠진 정책 · 마감이 지난 정책 · 단계를 못 읽은 고객은 확인하는 고객이 아니다", () => {
      const waiting = { ...timed, fit: "reading" as const };
      expect(build({ journeys: [waiting], customer: { finished: true, finishedOn: "2026-12-01" } }).checking).toEqual([]);
      expect(build({ journeys: [{ ...waiting, gone: true }] }).checking).toEqual([]);
      expect(build({ journeys: [{ ...waiting, applyEnd: "2026-12-22" }] }).checking).toEqual([]);
      expect(build({ journeys: null }).checking).toEqual([]);
    });
  });

  it.each([
    ["빠진 정책", { gone: true }],
    ["마감이 지난 정책", { applyEnd: "2026-12-22" }],
  ])("%s 은 안내하지 않는다", (_, over) => {
    expect(of("first_guide", { journeys: [{ ...timed, ...over }] })).toEqual([]);
  });
});

describe("신청", () => {
  const go = (over: Parameters<typeof journey>[0] = {}) =>
    journey({ stage: "decided", decision: "go", guidedAt: at("2026-12-03"), decidedAt: at("2026-12-07"), ...over });

  it.each([
    // 신청하기로 한 날(12/7)부터 오늘 할 일이다.
    [{ applyEnd: "2027-01-08" }, "apply_before_close", "2026-12-07"],
    [{ applyEnd: "2027-01-10" }, "apply_before_close", "2026-12-07"],
    [{ applyEnd: null }, "apply_open_ended", "2026-12-14"],
    [{ applyEnd: TODAY }, "apply_before_close", "2026-12-18"],
    [{ applyEnd: "2026-12-22" }, "apply_closed", "2026-12-22"],
    [{ applyEnd: null, followUpOn: "2026-12-30" }, "asked_later", "2026-12-30"],
    [{ applyEnd: "2026-12-28", followUpOn: "2026-12-30" }, "asked_later", "2026-12-28"],
    [{ gone: true }, "apply_open_ended", "2026-12-14"],
  ])("%o 이면 %s · %s", (over, reason, dueOn) => {
    expect(of("apply", { journeys: [go(over)] })).toMatchObject([{ reason, dueOn, contact: "docs", doneWhen: "applied" }]);
  });

  it("받을 서류가 남았으면 접수 마감 14일 전이 기한이고, 다 받으면 신청할 날이 기한이다", () => {
    const line = (got: boolean, over: Parameters<typeof journey>[0]) =>
      of("apply", {
        journeys: [go(over)],
        policyDocs: [{ bucketKey: "b1", left: got ? 0 : 1, docs: [{ name: "납세증명서", got }] }],
      });
    // 1/5 의 14일 앞은 12/22 라 하루 늦었다. 다 받았으면 12/29 까지 신청하면 된다.
    expect(line(false, { applyEnd: "2027-01-05" })).toMatchObject([{ dueOn: "2026-12-22", facts: { docsDue: "2026-12-22" } }]);
    expect(line(true, { applyEnd: "2027-01-05" })).toMatchObject([{ dueOn: "2026-12-07", facts: { docsDue: null } }]);
    // 아직 14일 넘게 남았으면 정한 날부터 오늘 할 일이다.
    expect(line(false, { applyEnd: "2027-01-08" })).toMatchObject([{ dueOn: "2026-12-07", facts: { docsDue: "2026-12-24" } }]);
    // 정한 날이 이미 14일 안쪽이면 정한 날이 기한이다. 마감이 없는 정책에는 서류 기한도 없다.
    expect(line(false, { applyEnd: "2027-01-05", decidedAt: at("2026-12-23") })).toMatchObject([{ dueOn: TODAY }]);
    expect(line(false, { applyEnd: null })).toMatchObject([{ facts: { docsDue: null } }]);
  });

  it("남은 서류 수와 고객에게 받을 서류를 함께 준다", () => {
    const docs = [
      { name: "납세증명서", got: false },
      { name: "사업자등록증", got: true },
    ];
    expect(of("apply", { journeys: [go()], policyDocs: [{ bucketKey: "b1", left: 2, docs }] })).toMatchObject([
      {
        facts: { docsLeft: 2, docsAll: 2 },
        asks: [
          { factKey: "doc:납세증명서", label: "납세증명서", doc: "납세증명서", ask: "", policyCount: 1, got: false },
          { factKey: "doc:사업자등록증", got: true },
        ],
      },
    ]);
  });

  it("고객에게 받을 서류가 다 왔으면 부탁할 것은 없고, 올릴 서류가 몇 장인지는 준다", () => {
    const policyDocs = [{ bucketKey: "b1", left: 0, docs: [{ name: "납세증명서", got: true }] }];
    expect(of("apply", { journeys: [go()], policyDocs })).toMatchObject([{ facts: { docsLeft: 0, docsAll: 1 }, asks: [] }]);
  });

  it("서류를 못 읽었거나 읽을 수 없는 정책이면 몇 개 남았는지 모른다고 한다", () => {
    const result = build({ journeys: [go()], policyDocs: null });
    expect(result.duties.filter((d) => d.kind === "apply")).toMatchObject([{ facts: { docsLeft: null, docsAll: null }, asks: [] }]);
    expect(result.failed).toEqual([{ customerKey: "c1", companyName: "가나상사", part: "policyDocs" }]);
    expect(of("apply", { journeys: [go()], policyDocs: [] })).toMatchObject([{ facts: { docsLeft: null, docsAll: null }, asks: [] }]);
  });

  it("같은 도전의 성과 기록이 있으면 만들지 않는다", () => {
    expect(of("apply", { journeys: [go()], outcomes: [outcome({ bucketKey: "b1", attempt: 1 })] })).toEqual([]);
    expect(of("apply", { journeys: [go({ attempt: 2 })], outcomes: [outcome({ bucketKey: "b1", attempt: 1 })] })).toHaveLength(1);
  });
});

describe("고객 답", () => {
  const hold = (over: Parameters<typeof journey>[0] = {}) =>
    journey({ stage: "decided", decision: "hold", guidedAt: at("2026-12-18"), decidedAt: at("2026-12-21"), ...over });

  it("안내하고 근무일 3일 안에 답을 받는다", () => {
    expect(of("answer", { journeys: [guided] })).toMatchObject([{ reason: "no_answer", dueOn: "2026-12-24", facts: { guidedOn: "2026-12-21" } }]);
  });

  it.each([
    [{ applyEnd: "2026-12-23" }, "thinking", "2026-12-22"],
    [{ decidedAt: at("2026-12-22"), applyEnd: "2026-12-27" }, "thinking", "2026-12-23"],
    [{ followUpOn: "2026-12-30" }, "asked_later", "2026-12-30"],
    [{ decidedAt: at(TODAY), applyEnd: TODAY }, "thinking", TODAY],
  ])("생각해 봄 %o 이면 %s · %s", (over, reason, dueOn) => {
    expect(of("answer", { journeys: [hold(over)] })).toMatchObject([{ reason, dueOn }]);
  });

  it("마감이 지난 정책은 묻지 않는다", () => {
    expect(of("answer", { journeys: [hold({ applyEnd: "2026-12-22" })] })).toEqual([]);
  });
});

describe("담당자가 정한 다시 볼 날", () => {
  const followUpOn = "2026-12-29";
  const stuck = { kind: "stuck", on: "2026-12-22", why: "서류를 기다리는 중" } as const;
  const missed = { kind: "missed", on: "2026-12-22", why: "" } as const;
  const opened = { guidedAt: at("2026-12-03"), decidedAt: at("2026-12-07"), decision: "go" };
  const APPLIED = journey({ ...opened, stage: "applied", appliedAt: at("2026-12-09") });
  const rows = {
    first_guide: journey(),
    answer: journey({ stage: "guided", guidedAt: at("2026-12-03") }),
    apply: journey({ ...opened, stage: "decided" }),
    review: APPLIED,
    look_back: journey({ ...opened, stage: "closed", result: "rejected", closedOn: "2026-12-10" }),
  };
  const kinds = Object.keys(rows) as (keyof typeof rows)[];

  it.each(kinds)("%s 는 그 날 나오고, 미뤘는지 막혔는지를 까닭으로 말한다", (kind) => {
    const dayOf = (over: Parameters<typeof journey>[0]) => of(kind, { journeys: [{ ...rows[kind], followUpOn, ...over }] });
    expect(dayOf({})).toMatchObject([{ dueOn: followUpOn, reason: "asked_later" }]);
    expect(dayOf({ wait: stuck })).toMatchObject([
      { dueOn: followUpOn, reason: "stuck", facts: { stuckWhy: "서류를 기다리는 중", stuckOn: "2026-12-22" } },
    ]);
  });

  it.each(["first_guide", "answer", "apply"] as const)("%s 에서 전화를 안 받았으면 안 받은 날을 말한다", (kind) => {
    expect(of(kind, { journeys: [{ ...rows[kind], followUpOn, wait: missed }] })).toMatchObject([
      { dueOn: followUpOn, reason: "not_answered", facts: { missedOn: "2026-12-22" } },
    ]);
  });

  it("까닭이 바뀌어도 원래 날짜 사실은 그대로 싣는다", () => {
    expect(of("answer", { journeys: [{ ...rows.answer, followUpOn, wait: missed }] })[0]!.facts).toMatchObject({ guidedOn: "2026-12-03" });
    expect(of("review", { journeys: [{ ...APPLIED, followUpOn, wait: stuck }] })[0]!.facts).toMatchObject({ appliedOn: "2026-12-09" });
  });

  it("신청 기록으로 나온 결과 확인도 이어진 정책의 날을 따른다", () => {
    const linked = outcome({ bucketKey: "b1", attempt: 1, appliedOn: "2026-12-09" });
    const over = { journeys: [{ ...APPLIED, followUpOn, wait: stuck }], outcomes: [linked] };
    expect(of("review", over)).toMatchObject([{ dueOn: followUpOn, reason: "stuck", ref: { kind: "outcome", id: "o1" } }]);
    // 단계가 뒤처진 줄의 날은 앞 단계 일의 날이다.
    const behind = { ...rows.apply, followUpOn };
    expect(of("review", { journeys: [behind], outcomes: [linked] })).toMatchObject([{ dueOn: "2026-12-23", reason: "applied_waiting" }]);
  });

  it("고객이 생각해 보는 중이거나 전화를 안 받은 답 대기는 연락 묶음이다", () => {
    const groupOf = (over: Parameters<typeof journey>[0]) => of("answer", { journeys: [{ ...rows.answer, ...over }] })[0]!.group;
    const hold = { stage: "decided", decision: "hold", decidedAt: at("2026-12-21") } as const;
    expect([groupOf({}), groupOf({ followUpOn, wait: stuck }), groupOf({ followUpOn })]).toEqual(["policy", "policy", "policy"]);
    expect([groupOf(hold), groupOf({ followUpOn, wait: missed }), groupOf({ ...hold, followUpOn, wait: stuck })]).toEqual([
      "contact",
      "contact",
      "contact",
    ]);
  });

  it("미룬 돌아보기는 하루 몫으로 나누지 않고 정한 날에 둔다", () => {
    const past = Array.from({ length: 5 }, (_, i) => ({ ...rows.look_back, id: `j${i}`, bucketKey: `b${i}`, followUpOn: "2026-12-21" }));
    expect(of("look_back", { journeys: past }).map((d) => d.dueOn)).toEqual(Array(5).fill("2026-12-21"));
  });
});

describe("약속", () => {
  const work = (over: Parameters<typeof promise>[0] = {}) => promise({ kind: "send_doc", ...over });
  const sameDay = { dueOn: "2026-12-14" };

  it.each([
    ["연결된 연락이 약속한 날보다 앞이면 남는다", promise(), "2026-12-11", true],
    ["기한 직전 근무일의 연락이면 끝난다", promise(), "2026-12-17", false],
    ["그보다 이른 연락이면 남는다", promise(), "2026-12-16", true],
    ["하기로 한 일은 지킴으로 읽혀도 연락이 없으면 남는다", work({ state: "kept" }), null, true],
    ["하기로 한 일은 지킴 + 기한 앞뒤 연락이면 끝난다", work({ state: "kept" }), "2026-12-18", false],
    ["다시 연락하기로 한 약속은 지킴을 받아들인다", promise({ state: "kept" }), null, false],
    ["같은 날 하기로 한 일은 지킴을 받아들인다", work({ ...sameDay, state: "kept" }), null, false],
    ["같은 날 약속이 열려 있고 그날 연락뿐이면 남는다", work(sameDay), "2026-12-14", true],
    ["같은 날 약속도 뒤의 연락이 있으면 끝난다", work(sameDay), "2026-12-15", false],
    ["범위로 말한 약속은 첫날의 연락이면 끝난다", promise({ fromOn: "2026-12-16" }), "2026-12-16", false],
    ["범위 첫날보다 이른 연락이면 남는다", promise({ fromOn: "2026-12-16" }), "2026-12-15", true],
    ["취소한 약속은 없다", promise({ state: "closed" }), null, false],
  ])("%s", (_, row, lastOn, open) => {
    const lines = of("promise", { promises: [row], contacts: { firstOn: lastOn, lastOn } });
    expect(lines).toHaveLength(open ? 1 : 0);
    if (open) expect(lines[0]).toMatchObject({ dueOn: row.fromOn ?? row.dueOn, reason: row.kind === "contact" ? "promised_contact" : "promised_work" });
  });

  // 화면은 이 날이 약속한 날(`madeOn`)과 같으면 「첫 연락에서 …」로 적는다.
  it("첫 연락 날을 함께 싣는다 — 통화 기록이 없으면 「첫 연락 하기」에 적은 날이다", () => {
    const row = { promises: [promise()] };
    const said = mark({ key: "first_contact||1", state: "done", until: null, on: promise().madeOn });
    expect(of("promise", { ...row, marks: [said] })).toMatchObject([{ facts: { madeOn: said.on, firstOn: said.on } }]);
    expect(of("promise", { ...row, contacts: { firstOn: "2026-12-01", lastOn: "2026-12-01" } })).toMatchObject([{ facts: { firstOn: "2026-12-01" } }]);
    expect(of("promise", row)).toMatchObject([{ facts: { firstOn: null } }]);
  });

  it.each([
    ["「다음 주쯤」은 그 주 첫 근무일에 뜬다", "2026-12-21", "2026-12-24", "2026-12-21"],
    ["첫날이 쉬는 날이면 그 뒤 첫 근무일이다", "2027-01-01", "2027-01-08", "2027-01-04"],
    ["범위 안에 근무일이 없으면 저장된 기한 그대로다", "2026-12-26", "2026-12-27", "2026-12-27"],
    ["「열흘 안에」처럼 말한 날부터 시작하는 범위는 마지막 날이다", "2026-12-14", "2026-12-24", "2026-12-24"],
  ])("%s", (_, fromOn, dueOn, shownOn) => {
    expect(of("promise", { promises: [promise({ fromOn, dueOn })] })).toMatchObject([{ dueOn: shownOn, movedFrom: null }]);
  });

  const undated = promise({ state: "no_date", dueOn: null });

  it.each([
    [null, true],
    ["2026-12-14", true],
    ["2026-12-15", false],
  ])("날짜 없는 약속 뒤 마지막 연락이 %s 면 날짜 정하기 줄이 %s", (lastOn, open) => {
    const lines = of("set_date", { promises: [undated], contacts: { firstOn: lastOn, lastOn } });
    expect(lines).toHaveLength(open ? 1 : 0);
    if (open) expect(lines[0]).toMatchObject({ dueOn: "2026-12-21", reason: "no_date", fields: ["when"] });
  });

  describe("날짜 없는 약속이 여럿이면", () => {
    const docs = { ...undated, id: "p1", what: "서류 목록 보내기", madeOn: "2026-12-15", version: 3 };
    const plan = { ...undated, id: "p2", kind: "task", what: "사업 계획 보기", madeOn: "2026-12-16", version: 5 } as PromiseFact;
    const lines = (over: Over = {}) => of("set_date", { promises: [plan, docs], ...over });

    it("고객에게 한 줄이고, 무엇을 약속했는지 모두 싣는다", () => {
      expect(lines()).toMatchObject([
        {
          reason: "no_date",
          dueOn: "2026-12-22",
          markKey: "set_date||1",
          ref: { kind: "promise", id: "p1" },
          facts: { what: "서류 목록 보내기", madeOn: "2026-12-15", count: 2 },
          promises: [
            { id: "p1", what: "서류 목록 보내기", madeOn: "2026-12-15" },
            { id: "p2", what: "사업 계획 보기", madeOn: "2026-12-16" },
          ],
        },
      ]);
    });

    it("기한이 지나면 늦은 일이다", () => {
      expect(lines()[0]!.dueOn < TODAY).toBe(true);
      expect(lines()[0]).not.toHaveProperty("backlog");
    });

    it("하나라도 바뀌거나 늘면 판 번호가 달라진다", () => {
      const versionOf = (...promises: PromiseFact[]) => of("set_date", { promises })[0]!.version;
      const seen = [
        versionOf(docs, plan),
        versionOf({ ...docs, version: 4 }, plan),
        versionOf(docs, { ...plan, version: 6 }),
        versionOf(docs),
        versionOf(docs, plan, { ...undated, id: "p3" }),
      ];
      expect(new Set(seen).size).toBe(seen.length);
      expect(versionOf(plan, docs)).toBe(seen[0]);
    });

    it("약속마다 남겼던 옛 표시도, 합친 줄에 남긴 새 표시도 알아본다", () => {
      const later = { state: "later", until: "2026-12-29" };
      const old = lines({ marks: [mark({ key: "set_date|m:p1|1", ...later })] });
      // 미룬 약속만 뒤로 가고, 안 미룬 약속은 제 날에 남아 줄을 이끈다.
      expect(old).toMatchObject([{ dueOn: "2026-12-23", ref: { id: "p2" }, promises: [{ id: "p1" }, { id: "p2" }] }]);
      expect(lines({ marks: [mark({ key: "set_date||1", ...later })] })).toMatchObject([{ dueOn: "2026-12-29", movedFrom: "2026-12-22" }]);
      expect(of("set_date", { promises: [docs], marks: [mark({ key: "promise:p1", ...later })] })).toMatchObject([{ dueOn: "2026-12-29" }]);
    });

    it("표시를 남긴 뒤에 새로 적힌 약속에는 그 표시가 걸리지 않는다", () => {
      const at = Date.parse("2026-12-16T01:00:00.000Z");
      const missed = mark({ key: "set_date||1", state: "later", until: "2026-12-17", on: "2026-12-16", at, missed: true, missedCount: 1 });
      const after = of("set_date", { promises: [{ ...plan, createdAt: at + 1 }], marks: [missed] })[0]!;
      expect(after).toMatchObject({ dueOn: "2026-12-23", movedFrom: null, reason: "no_date" });
      expect(after).not.toHaveProperty("missedCount");
      expect(of("set_date", { promises: [{ ...plan, createdAt: at - 1 }], marks: [missed] })).toMatchObject([
        { dueOn: "2026-12-17", reason: "no_date", missedCount: 1 },
      ]);
    });

    it("하나뿐이어도 같은 모양이다", () => {
      expect(of("set_date", { promises: [docs] })).toMatchObject([{ facts: { count: 1 }, promises: [{ id: "p1" }] }]);
      expect(of("promise", { promises: [promise()] })[0]).not.toHaveProperty("promises");
    });
  });

  it("날짜가 빈 열린 약속도 날짜 정하기로 받는다", () => {
    expect(kindsOf({ promises: [promise({ dueOn: null })] })).toContain("set_date");
  });

  it("옛 열쇠로 남긴 표시를 알아본다", () => {
    expect(of("promise", { promises: [promise()], marks: [mark({ key: "promise:p1" })] })).toMatchObject([
      { dueOn: "2026-12-29", movedFrom: "2026-12-18" },
    ]);
  });
});

describe("결과와 돈", () => {
  const applied = journey({ stage: "applied", guidedAt: at("2026-12-03"), appliedAt: at("2026-12-09") });
  const won = journey({ stage: "closed", result: "approved", closedOn: "2026-12-15", appliedAt: at("2026-12-09"), reviewed: true });

  it("성과 기록 없이 신청한 정책은 두 주 뒤에 결과를 묻는다", () => {
    expect(of("review", { journeys: [applied] })).toMatchObject([{ dueOn: "2026-12-23", facts: { appliedOn: "2026-12-09" } }]);
  });

  it("심사 중에 새 파일이 올라오면 두 주를 채우지 않고 그날 결과를 묻는다", () => {
    const row = { ...applied, newFileOn: "2026-12-19" };
    const saved = outcome({ bucketKey: "b1", attempt: 1, appliedOn: "2026-12-09" });
    const asked = { reason: "new_file", dueOn: "2026-12-21", facts: { appliedOn: "2026-12-09", fileOn: "2026-12-19" } };
    expect(of("review", { journeys: [row], outcomes: [saved] })).toMatchObject([asked]);
    // 파일을 올리기 전에 미룬 날은 새 파일보다 앞서지 않는다.
    expect(of("review", { journeys: [{ ...row, followUpOn: "2026-12-30" }], outcomes: [saved] })).toMatchObject([asked]);
  });

  it("새 파일이 올라온 뒤에 남긴 표시만 결과 확인을 미룬다", () => {
    const saved = outcome({ bucketKey: "b1", attempt: 1, appliedOn: "2026-12-09" });
    const due = (on: string) =>
      of("review", {
        journeys: [{ ...applied, newFileOn: "2026-12-19" }],
        outcomes: [saved],
        marks: [mark({ key: joinKey("review", "b1", 1), state: "later", until: "2026-12-30", on })],
      })[0]!.dueOn;
    expect([due("2026-12-18"), due("2026-12-21")]).toEqual(["2026-12-21", "2026-12-30"]);
  });

  it("잇지 않은 성과 기록은 기록 하나가 한 줄이다", () => {
    const row = outcome({ appliedOn: "2026-12-09" });
    expect(of("review", { outcomes: [row] })).toMatchObject([{ bucketKey: null, facts: { policy: "성장 자금" } }]);
    expect(of("review", { outcomes: [row], marks: [mark({ key: "review:o1" })] })).toMatchObject([{ movedFrom: "2026-12-23" }]);
    expect(of("review", { outcomes: [{ ...row, selectedOn: "2026-12-14" }] })).toEqual([]);
  });

  it("선정만 남고 성과 기록이 없으면 약정 · 보증을 묻는다", () => {
    expect(of("contract", { journeys: [won] })).toMatchObject([{ dueOn: "2026-12-15", bucketKey: "b1" }]);
  });

  it.each([
    ["fund", "selected", [["contract", "selected_waiting", "2026-12-14"]]],
    ["guarantee", "selected", [["contract", "selected_waiting", "2026-12-14"]]],
    // 약정이 없는 종류는 선정된 것을 바로 알리고, 돈이 들어왔는지는 두 주 뒤에 본다.
    ["grant", "selected", [["contract", "selected_tell", "2026-12-14"], ["received", "selected_waiting", "2026-12-28"]]],
    ["fund", "guaranteed", [["received", "guaranteed_waiting", "2026-12-28"]]],
  ])("%s 의 %s 는 정해진 줄이다", (kind, stage, expected) => {
    const row = outcome({ kind, stage, selectedOn: "2026-12-14", guaranteedOn: "2026-12-14" });
    const lines = build({ outcomes: [row] }).duties.filter((d) => d.group === "money");
    expect(lines.map((d) => [d.kind, d.reason, d.dueOn]).sort()).toEqual(expected);
  });

  describe("돈이 들어오기로 한 날", () => {
    const made = outcome({ kind: "fund", stage: "guaranteed", bucketKey: "b1", attempt: 1, guaranteedOn: "2026-12-14" });
    const cash = (cashOn: string | null) =>
      of("received", { journeys: [won], outcomes: [made], terms: [{ bucketKey: "b1", resultOn: null, reviewText: null, payText: null, cashOn }] });

    it("적혀 있으면 두 주를 세지 않고 그날 돈이 들어왔는지 본다", () => {
      expect(cash(TODAY)).toMatchObject([{ reason: "cash_day", dueOn: TODAY, facts: { cashOn: TODAY } }]);
      // 쉬는 날이면 다음 근무일이다.
      expect(cash("2026-12-26")).toMatchObject([{ reason: "cash_day", dueOn: "2026-12-28", facts: { cashOn: "2026-12-26" } }]);
    });

    it("없거나 약정하기 전 날이면 약정한 날부터 두 주를 센다", () => {
      expect(cash(null)).toMatchObject([{ reason: "guaranteed_waiting", dueOn: "2026-12-28" }]);
      expect(cash("2026-12-10")).toMatchObject([{ reason: "guaranteed_waiting", dueOn: "2026-12-28" }]);
    });
  });

  describe("선정을 알리는 줄", () => {
    const grant = outcome({ kind: "grant", stage: "selected", selectedOn: "2026-12-14" });
    const key = joinKey("contract", "o:o1", 1);
    const tellOf = (over: Over) => of("contract", { outcomes: [grant], ...over });

    it("알렸으면 사라지고, 선정된 날보다 앞서 남긴 표시로는 사라지지 않는다", () => {
      expect(tellOf({ marks: [mark({ key, on: "2026-12-15" })] })).toEqual([]);
      expect(tellOf({ marks: [mark({ key, on: "2026-12-10" })] })).toHaveLength(1);
      // 안 받아서 미룬 것은 알린 것이 아니다.
      expect(tellOf({ marks: [mark({ key, state: "later", until: "2026-12-23", on: "2026-12-22" })] })).toHaveLength(1);
    });

    it("알린 날은 이야기하고 남긴 표시에서만 온다", () => {
      const factsOf = (over: Partial<MarkFact>) => tellOf({ marks: [mark({ key, state: "later", until: TODAY, on: "2026-12-22", ...over })] })[0]!.facts;
      expect(factsOf({})).toMatchObject({ toldOn: "2026-12-22" });
      // 선정되기 전에 남긴 표시, 안 받은 전화, 막힌 일, 연락 없이 미루기, 내려둔 표시는 알린 것이 아니다.
      expect(factsOf({ on: "2026-12-10" })).not.toHaveProperty("toldOn");
      expect(factsOf({ missed: true, missedCount: 1 })).not.toHaveProperty("toldOn");
      expect(factsOf({ blocked: { reason: "wrong_number", memo: "" } })).not.toHaveProperty("toldOn");
      expect(factsOf({ wrote: "delay" })).not.toHaveProperty("toldOn");
      expect(factsOf({ state: "dropped" })).not.toHaveProperty("toldOn");
    });

    it("두 주가 지나면 돈이 들어왔는지 보는 줄만 남는다", () => {
      const kinds = kindsOf({ outcomes: [{ ...grant, selectedOn: "2026-12-07" }] });
      expect(kinds).toContain("received");
      expect(kinds).not.toContain("contract");
    });

    it("약정이 있는 종류는 선정한 날부터 오늘 할 일이고, 두 주가 지나면 늦은 일이다", () => {
      const fund = (selectedOn: string) => of("contract", { outcomes: [outcome({ kind: "fund", stage: "selected", selectedOn })] })[0]!;
      expect(fund("2026-12-14")).toMatchObject({ dueOn: "2026-12-14", backlog: true });
      // 두 주 뒤(12/20)가 일요일이라 12/21 까지다.
      expect(fund("2026-12-06")).toMatchObject({ dueOn: "2026-12-21" });
      expect(fund("2026-12-06").backlog).toBeUndefined();
    });
  });

  // check-06 — 돈을 확인하는 전화도 안 받으면 다음 근무일에 다시 건다. 정책 단계와 성과는 그대로다.
  it.each<[string, string, Over]>([
    ["contract", "o:o1", { outcomes: [outcome({ kind: "fund", stage: "selected", selectedOn: "2026-12-14" })] }],
    ["received", "o:o1", { outcomes: [outcome({ kind: "fund", stage: "guaranteed", guaranteedOn: "2026-12-07" })] }],
    ["invoice", "o:o1", { outcomes: [outcome({ stage: "received", receivedOn: "2026-12-18", needsClaim: true })] }],
    [
      "paid",
      "claim:f1",
      { claims: [{ id: "f1", name: "성장 자금", claimedOn: "2026-12-14", since: "2026-12-14", dueOn: null, paidOn: null, version: 1 }] },
    ],
  ])("%s 전화를 안 받으면 다시 걸 날에 「안 받음」으로 나온다", (kind, target, over) => {
    const marks = [mark({ key: joinKey(kind, target, 1), state: "later", until: TODAY, on: "2026-12-22", missed: true, missedCount: 1 })];
    expect(of(kind, { ...over, marks })).toMatchObject([{ reason: "not_answered", dueOn: TODAY, missedCount: 1, facts: { missedOn: "2026-12-22" } }]);
    // 날만 옮긴 줄은 안 받은 것이 아니다.
    const [moved] = of(kind, { ...over, marks: [{ ...marks[0]!, missed: false, missedCount: 0 }] });
    expect(moved!.reason).not.toBe("not_answered");
    expect(moved!.facts).not.toHaveProperty("missedOn");
  });

  it("돈이 나오지 않는 선정은 받을 돈도 청구할 돈도 묻지 않는다", () => {
    const money = (over: Parameters<typeof outcome>[0]) =>
      build({ outcomes: [outcome({ stage: "selected", selectedOn: "2026-12-14", ...over })] })
        .duties.filter((d) => d.group === "money")
        .map((d) => d.kind);
    expect(money({ kind: "cert", noMoney: true })).toEqual([]);
    expect(money({ kind: "other", noMoney: true })).toEqual([]);
    expect(money({ kind: "other" })).toEqual(["contract", "received"]);
    expect(money({ kind: "grant" })).toEqual(["contract", "received"]);
    expect(money({ kind: "fund" })).toEqual(["contract"]);
  });

  it.each([
    ["received", outcome({ stage: "guaranteed", guaranteedOn: "2026-12-10", bucketKey: "b1", attempt: 1 })],
    ["invoice", outcome({ stage: "received", receivedOn: "2026-12-10", needsClaim: true, bucketKey: "b1", attempt: 1 })],
  ])("정책 줄을 못 읽었으면 %s 를 다른 이름의 줄로 내지 않는다", (kind, row) => {
    expect(of(kind, { journeys: [journey({ stage: "applied" })], outcomes: [row] })).toMatchObject([{ bucketKey: "b1" }]);
    const result = build({ journeys: null, outcomes: [row] });
    expect(result.duties.filter((d) => d.kind === kind)).toEqual([]);
    expect(result.failed).toContainEqual({ customerKey: "c1", companyName: "가나상사", part: "journeys" });
  });

  it.each([
    ["신청에 멈췄는데 선정일이 있음", { stage: "applied", selectedOn: "2026-12-10" }],
    ["신청에 멈췄는데 약정한 날이 있음", { stage: "applied", guaranteedOn: "2026-12-10" }],
    ["신청에 멈췄는데 안 된 날이 있음", { stage: "applied", failedOn: "2026-12-10" }],
    ["선정에 멈췄는데 받은 날이 있음", { stage: "selected", selectedOn: "2026-12-05", receivedOn: "2026-12-10" }],
    ["선정에 멈췄는데 안 된 날이 있음", { stage: "selected", selectedOn: "2026-12-05", failedOn: "2026-12-10" }],
  ])("%s 이면 단계를 채우게 한다", (_, over) => {
    const duties = build({ outcomes: [outcome(over)] }).duties.filter((d) => d.group !== "start");
    expect(duties).toMatchObject([{ kind: "fill", reason: "no_stage", ref: { kind: "outcome", id: "o1" } }]);
  });

  it("약정 단계가 없는 종류의 선정은 받은 날이 있어도 수령을 묻는다", () => {
    const row = outcome({ kind: "grant", stage: "selected", selectedOn: "2026-12-05", receivedOn: "2026-12-10" });
    expect(build({ outcomes: [row] }).duties.filter((d) => d.group !== "start")).toMatchObject([{ kind: "received" }]);
  });

  it("날짜가 빈 성과는 돈 줄이 아니라 채우기 줄이다", () => {
    const kinds = kindsOf({ outcomes: [outcome({ stage: "selected" })] });
    expect(kinds).toContain("fill");
    expect(kinds.filter((k) => ["review", "contract", "received"].includes(k))).toEqual([]);
  });

  it("받았는데 청구가 없으면 다음 근무일까지 청구한다", () => {
    const row = outcome({ stage: "received", receivedOn: "2026-12-18", needsClaim: true });
    expect(of("invoice", { outcomes: [row] })).toMatchObject([{ dueOn: "2026-12-21", reason: "not_claimed", contact: "talk" }]);
    expect(of("invoice", { outcomes: [{ ...row, needsClaim: false }] })).toEqual([]);
    expect(of("invoice", { outcomes: [{ ...row, receivedOn: null }] })).toEqual([]);
  });

  it("청구했는데 입금이 없으면 기한(없으면 7일 뒤)에 확인한다", () => {
    const claim = { id: "f1", name: "성장 자금", claimedOn: "2026-12-18", since: "2026-12-18", dueOn: null, paidOn: null, version: 1 };
    expect(of("paid", { claims: [claim] })).toMatchObject([{ dueOn: "2026-12-28", reason: "not_paid" }]);
    expect(of("paid", { claims: [{ ...claim, dueOn: "2026-12-30" }] })).toMatchObject([{ dueOn: "2026-12-30" }]);
    expect(of("paid", { claims: [{ ...claim, paidOn: "2026-12-22" }] })).toEqual([]);
    expect(of("paid", { claims: [{ ...claim, claimedOn: null }] })).toMatchObject([{ dueOn: "2026-12-28", facts: { claimedOn: null } }]);
    expect(of("paid", { claims: [{ ...claim, money: { grant: null, rate: null, fee: 660_000, paid: 600_000 } }] })).toMatchObject([
      { dueOn: "2026-12-28", reason: "not_paid", facts: { partial: 1 } },
    ]);
    // 전액 입금됐지만 입금일만 빠진 청구는 일부 입금으로 표시하지 않는다.
    expect(of("paid", { claims: [{ ...claim, money: { grant: null, rate: null, fee: 660_000, paid: 660_000 } }] })[0]?.facts.partial).toBeUndefined();
    expect(of("paid", { claims: [claim] })[0]?.facts.partial).toBeUndefined();
  });

  it("정산에 이어졌는데 수금일이 빈 성과는 까닭이 다르고 성과를 가리킨다", () => {
    const claim = { id: "settle:o1", name: "성장 자금", claimedOn: null, since: "2026-12-18", dueOn: null, paidOn: null, version: 4 };
    expect(of("paid", { claims: [{ ...claim, unsettled: { outcomeId: "o1", receivedOn: "2026-12-18" } }] })).toMatchObject([
      { dueOn: "2026-12-28", reason: "settle_unpaid", ref: { kind: "outcome", id: "o1" }, facts: { receivedOn: "2026-12-18", policy: "성장 자금" } },
    ]);
  });

  it("약속으로 적어 둔 입금 기한은 쉬는 날이어도 적힌 날 그대로다", () => {
    const claim = { id: "f1", name: "성장 자금", claimedOn: "2026-12-18", since: "2026-12-18", dueOn: "2026-12-26", paidOn: null, version: 1 };
    expect(of("paid", { claims: [claim] })).toMatchObject([{ dueOn: "2026-12-26" }]);
  });

  it.each([
    ["review", { journeys: [journey({ stage: "applied", appliedAt: at("2026-12-11") })] }],
    ["review", { outcomes: [outcome({ appliedOn: "2026-12-11" })] }],
    ["received", { outcomes: [outcome({ stage: "guaranteed", guaranteedOn: "2026-12-11" })] }],
  ])("두 주 뒤가 쉬는 날이면 %s 은 다음 근무일에 묻는다", (kind, over) => {
    expect(of(kind, over)).toMatchObject([{ dueOn: "2026-12-28" }]);
  });
});

describe("채우기", () => {
  it("빠진 날짜와 모르는 단계는 고객에게 한 줄이다", () => {
    const rows = [outcome({ stage: "selected", version: 2 }), outcome({ id: "o2", stage: "???", changedOn: "2026-12-07", version: 3 })];
    expect(of("fill", { outcomes: rows })).toMatchObject([{ reason: "no_date", dueOn: "2026-12-04", facts: { count: 2 } }]);
    expect(of("fill", { outcomes: [rows[1]!] })).toMatchObject([{ reason: "no_stage" }]);
  });

  it("한 줄로 묶은 성과가 하나라도 바뀌면 판 번호가 달라지고, 읽은 차례로는 달라지지 않는다", () => {
    const versionOf = (one: number, two: number, turn = false) => {
      const rows = [outcome({ stage: "???", version: one }), outcome({ id: "o2", stage: "???", version: two })];
      return of("fill", { outcomes: turn ? rows.reverse() : rows })[0]!.version;
    };
    // 뒤의 둘은 더하면 처음과 같다.
    expect(new Set([versionOf(2, 3), versionOf(3, 3), versionOf(2, 4), versionOf(3, 2), versionOf(1, 4)]).size).toBe(5);
    expect(versionOf(2, 3, true)).toBe(versionOf(2, 3));
  });

  it("계약 근거가 없으면 채운다", () => {
    expect(of("deal", { contract: { hasBasis: false } })).toMatchObject([{ reason: "no_contract_basis", dueOn: "2026-12-04" }]);
    expect(of("deal", { contract: { hasBasis: false }, customer: { finished: true } })).toEqual([]);
  });

  it("확정 안 한 계획은 고객에게 한 줄이다", () => {
    const plans = ["n1", "n2"].map((id) => ({ id, name: "계획", madeOn: "2026-12-14", version: 1 }));
    expect(of("plan", { plans })).toMatchObject([{ reason: "plan_open", dueOn: "2026-12-17", facts: { count: 2 } }]);
  });

  it("잇지 않은 신청 기록은 정책이 빠졌어도 알린다", () => {
    expect(of("link", { journeys: [journey({ linkHint: "R-1", gone: true })] })).toMatchObject([
      { reason: "record_elsewhere", bucketKey: "b1", dueOn: "2026-12-04" },
    ]);
  });

  it("어긋난 승인서는 한 장이 한 줄이고 옛 열쇠 표시를 알아본다", () => {
    const proofs = [true, false].map((redo, i) => ({ key: `proof:${i}`, name: "승인서", readOn: "2026-12-14", redo, version: 1 }));
    expect(of("proof", { proofs }).map((d) => d.reason).sort()).toEqual(["proof_amount", "proof_redo"]);
    expect(of("proof", { proofs, marks: [mark({ key: "proof:0" })] }).filter((d) => d.movedFrom !== null)).toHaveLength(1);
  });

  it("끝난 정책에 돌아보기가 없으면 적게 한다", () => {
    const lost = journey({ stage: "closed", result: "rejected", appliedAt: at("2026-12-09"), decidedAt: at("2026-12-07") });
    expect(of("look_back", { journeys: [lost] })).toMatchObject([{ reason: "not_reviewed", dueOn: "2026-12-07" }]);
    expect(of("look_back", { journeys: [{ ...lost, reviewed: true }] })).toEqual([]);
  });

  it("고객의 통화는 담당에게, 주인 모를 통화는 관리자에게 간다", () => {
    const call = { key: "t:1", on: "2026-12-18", trouble: "no_text" as const };
    expect(of("call_note", { calls: [call] })).toMatchObject([{ ownerName: "김담당", dueOn: "2026-12-23", fields: ["memo"] }]);
    const loose = buildDuties({ customers: [], loose: { calls: [{ ...call, trouble: "no_customer" }], promises: [], doneToday: [], marks: [] } }, CLOCK);
    expect(loose.duties).toMatchObject([
      { kind: "call_note", customerKey: "", ownerName: null, ownerRole: "admin", reason: "no_customer" },
    ]);
  });
});

describe("주인 모르는 약속", () => {
  const linesOf = (row: PromiseFact) =>
    buildDuties({ customers: [], loose: { calls: [], promises: [row], doneToday: [], marks: [] } }, CLOCK).duties;

  it("고객 약속과 같은 꼴로 관리자에게 가고, 지난 약속도 지난 날짜 그대로다", () => {
    const lines = linesOf(promise({ dueTime: "14:00" }));
    expect(lines).toMatchObject([
      {
        kind: "promise",
        group: "contact",
        customerKey: "",
        companyName: "",
        ownerName: null,
        ownerRole: "admin",
        ref: { kind: "promise", id: "p1" },
        markKey: joinKey("promise", "m:p1", 1),
        reason: "promised_contact",
        dueOn: "2026-12-18",
        movedFrom: null,
      },
    ]);
    // 누구인지 몰라 첫 연락 날은 싣지 않는다.
    expect(lines[0]!.facts).toEqual({ what: "다시 연락", madeOn: "2026-12-14", dueTime: "14:00", count: 1 });
  });

  it.each([
    ["하기로 한 일", promise({ kind: "send_doc" }), "promised_work", "2026-12-18"],
    ["「다음 주쯤」", promise({ fromOn: "2026-12-21", dueOn: "2026-12-24" }), "promised_contact", "2026-12-21"],
    ["날짜 없는 약속", promise({ state: "no_date", dueOn: null }), "promised_contact", "2026-12-21"],
    ["날짜가 빈 열린 약속", promise({ dueOn: null }), "promised_contact", "2026-12-21"],
    ["기한이 다른 날인 지킨 할 일", promise({ kind: "send_doc", state: "kept" }), "promised_work", "2026-12-18"],
  ])("%s 은 약속 한 줄만 낸다", (_, row, reason, dueOn) => {
    expect(linesOf(row)).toMatchObject([{ kind: "promise", reason, dueOn }]);
  });

  it.each([
    ["취소한 약속", promise({ state: "closed" })],
    ["지킨 연락 약속", promise({ state: "kept" })],
    ["같은 날 지킨 할 일", promise({ kind: "send_doc", state: "kept", dueOn: "2026-12-14" })],
  ])("%s 은 나오지 않는다", (_, row) => {
    expect(linesOf(row)).toEqual([]);
  });

  it("옛 표시 열쇠도 읽는다", () => {
    const loose = { calls: [], promises: [promise()], doneToday: [], marks: [mark({ key: "promise:p1", state: "later", until: "2027-01-04" })] };
    expect(buildDuties({ customers: [], loose }, CLOCK).duties).toMatchObject([{ dueOn: "2027-01-04", movedFrom: "2026-12-18" }]);
  });
});

describe("다음 기회", () => {
  const finished = { customer: { finished: true, finishedOn: "2026-12-10" } };
  const declined = journey({ stage: "decided", decision: "exclude", guidedAt: at("2026-12-03"), decidedAt: at("2026-12-07") });

  it("끝난 고객은 60일 뒤, 다음 접수일을 알면 그 날이다", () => {
    expect(of("next_chance", finished)).toMatchObject([{ reason: "finished", dueOn: "2027-02-08" }]);
    expect(of("next_chance", { ...finished, turn: { on: null, nextOpenOn: "2027-03-02" } })).toMatchObject([{ dueOn: "2027-03-02" }]);
  });

  it("모든 정책이 닫힌 고객은 가장 늦은 날부터 센다", () => {
    expect(of("next_chance", { journeys: [declined] })).toMatchObject([{ reason: "all_closed", dueOn: "2027-02-05" }]);
    expect(of("next_chance", { journeys: [{ ...declined, applyEnd: "2027-01-15" }] })).toMatchObject([{ dueOn: "2027-02-05" }]);
  });

  it.each([
    ["아직 신청할 수 있는 정책", journey()],
    ["신청하기로 한 정책", journey({ stage: "decided", decision: "go", gone: true })],
    ["신청한 정책", journey({ stage: "applied", appliedAt: at("2026-12-09") })],
  ])("%s 이 있으면 만들지 않는다", (_, row) => {
    expect(of("next_chance", { journeys: [declined, { ...row, id: "j2", bucketKey: "b2" }] })).toEqual([]);
  });

  it("정책이 한 번도 없던 고객에게는 만들지 않는다", () => {
    expect(of("next_chance", {})).toEqual([]);
  });
});

describe("안부", () => {
  const quiet = { contacts: talked };
  const plans = [{ id: "n1", name: "계획", madeOn: "2026-12-14", version: 1 }];

  it("다른 일이 없으면 마지막 연락에서 달력으로 7일 뒤다", () => {
    expect(of("check_in", quiet)).toMatchObject([{ reason: "silent", dueOn: "2026-12-25", group: "contact" }]);
  });

  it("다른 일이 있으면 만들지 않는다. 다음 기회 줄은 셈에서 뺀다", () => {
    expect(of("check_in", { ...quiet, plans })).toEqual([]);
    expect(of("check_in", { ...quiet, journeys: [journey({ gone: true })] })).toHaveLength(1);
  });

  it("경보가 있으면 다른 일이 있어도 그 날 연락한다", () => {
    const alarm = { days: 14, on: "2026-12-23" };
    expect(of("check_in", { ...quiet, plans, alarm })).toMatchObject([{ reason: "silent", dueOn: "2026-12-23", facts: { days: 14 } }]);
  });

  it("오늘까지 전화할 일이 있으면 경보 줄을 만들지 않는다", () => {
    const alarm = { days: 14, on: "2026-12-23" };
    const due = promise({ madeOn: "2026-12-21", dueOn: "2026-12-23" });
    expect(of("check_in", { ...quiet, alarm, promises: [due] })).toEqual([]);
    expect(of("check_in", { ...quiet, alarm, promises: [{ ...due, dueOn: "2026-12-24" }] })).toHaveLength(1);
  });

  it.each([
    [
      "다음 기회",
      { journeys: [journey({ stage: "decided", decision: "exclude", guidedAt: at("2026-09-01"), decidedAt: at("2026-09-02"), reviewed: true })] },
    ],
    ["빈 날짜 채우기", { outcomes: [outcome({ stage: "selected", selectedOn: null, changedOn: "2026-12-01" })] }],
    ["신청 기록 잇기", { journeys: [journey({ guideDue: { on: "2026-12-28", at: null }, linkHint: "o1" })] }],
  ])("밀린 「%s」가 많아도 경보 고객은 오늘 전화할 일이 있다", (_, late) => {
    const alarm = { days: 14, on: "2026-12-22" };
    const customers = Array.from({ length: 12 }, (_, i) =>
      customerFacts({
        customer: { key: `c${i}`, startedOn: "2026-08-01" },
        contacts: { firstOn: "2026-08-03", lastOn: "2026-12-08" },
        ...late,
        alarm,
      }),
    );
    const { duties } = buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
    const today = duties.filter((d) => d.contact === "phone" && d.dueOn <= TODAY).map((d) => d.customerKey);
    expect(new Set(today).size).toBe(12);
  });

  it("계약이 끝난 고객의 「다음 기회」는 경보가 남아 있어도 하루 몫으로 나눈다", () => {
    const customers = Array.from({ length: 12 }, (_, i) =>
      customerFacts({
        customer: { key: `c${i}`, startedOn: "2026-01-02", finished: true, finishedOn: "2026-08-03" },
        contacts: { firstOn: "2026-01-05", lastOn: "2026-08-03" },
        alarm: { days: 14, on: "2026-08-17" },
      }),
    );
    const { duties } = buildDuties({ customers, loose: { calls: [], promises: [], doneToday: [], marks: [] } }, CLOCK);
    const lines = duties.filter((d) => d.kind === "next_chance");
    expect(lines).toHaveLength(12);
    expect(lines.filter((d) => d.dueOn <= TODAY)).toHaveLength(3);
  });
});

describe("연락 상태의 판 번호", () => {
  it("연락 상태를 고치는 줄은 그 판 번호까지 본다", () => {
    const version = (kind: string, over: Over, customer: number) => of(kind, { ...over, customer: { ...over.customer, version: customer } })[0]!.version;
    const cases: [string, Over][] = [
      ["first_contact", {}],
      ["check_in", { contacts: talked }],
      ["check_in", { contacts: talked, alarm: { days: 14, on: "2026-12-23" } }],
    ];
    for (const [kind, over] of cases) expect(version(kind, over, 7), kind).not.toBe(version(kind, over, 3));
  });
});

describe("저장할 때 고치는 표의 판 번호", () => {
  type Table = "customer" | "journeys" | "outcomes" | "promises" | "claims";
  const up = <Row extends { version: number }>(rows: readonly Row[] | null | undefined) => rows!.map((row) => ({ ...row, version: row.version + 1 }));
  const bumped = (over: Over, table: Table): Over => {
    if (table === "customer") return { ...over, customer: { ...over.customer, version: 1 } };
    return { ...over, [table]: up<{ version: number }>(over[table]) };
  };

  const applied = journey({ stage: "applied", decision: "go", appliedAt: at("2026-12-01") });
  const won = journey({ stage: "closed", result: "approved", closedOn: "2026-12-14" });
  const linked = (over: Parameters<typeof outcome>[0]) => outcome({ bucketKey: "b1", attempt: 1, ...over });
  const guideDue = { on: TODAY, at: null };
  const claim = { id: "f1", name: "성장 자금", claimedOn: "2026-12-18", since: "2026-12-18", dueOn: null, paidOn: null, version: 1 };
  const closed = journey({ stage: "decided", decision: "exclude", guidedAt: at("2026-09-01"), decidedAt: at("2026-09-02") });

  const CASES: [string, string, Over, Table[]][] = [
    ["첫 연락", "first_contact", {}, ["customer"]],
    ["첫 안내", "first_guide", { journeys: [journey({ guideDue })] }, ["journeys"]],
    ["안내", "guide", { journeys: [guided, journey({ guideDue })] }, ["journeys"]],
    ["신청(미루기)", "apply", { journeys: [journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21") })] }, ["journeys"]],
    ["고객 답", "answer", { journeys: [guided] }, ["journeys"]],
    ["약속", "promise", { contacts: talked, promises: [promise({ madeOn: "2026-12-21" })] }, ["promises", "customer"]],
    ["날짜 정하기", "set_date", { promises: [promise({ dueOn: null, state: "no_date" })] }, ["promises"]],
    ["결과 · 단계 줄만", "review", { journeys: [applied] }, ["journeys"]],
    ["결과 · 이은 성과 줄", "review", { journeys: [applied], outcomes: [linked({})] }, ["journeys", "outcomes"]],
    ["결과 · 성과 줄만", "review", { outcomes: [outcome()] }, ["outcomes"]],
    ["약정 · 단계 줄만", "contract", { journeys: [won] }, ["journeys"]],
    ["약정 · 이은 성과 줄", "contract", { journeys: [won], outcomes: [linked({ stage: "selected", selectedOn: "2026-12-14" })] }, ["journeys", "outcomes"]],
    ["수령", "received", { journeys: [won], outcomes: [linked({ stage: "guaranteed", guaranteedOn: "2026-12-14" })] }, ["journeys", "outcomes"]],
    ["청구", "invoice", { journeys: [won], outcomes: [linked({ stage: "received", receivedOn: "2026-12-14", needsClaim: true })] }, ["journeys", "outcomes"]],
    ["입금", "paid", { claims: [claim] }, ["claims"]],
    ["빠진 기록 · 이은 성과 줄", "fill", { journeys: [won], outcomes: [linked({ stage: "???" })] }, ["journeys", "outcomes"]],
    ["빠진 기록 · 성과 줄만", "fill", { outcomes: [outcome({ stage: "???" })] }, ["outcomes"]],
    ["다음 기회", "next_chance", { journeys: [closed] }, ["customer"]],
    ["안부", "check_in", { contacts: talked }, ["customer"]],
  ];

  it.each(CASES)("%s — 고칠 표의 판 번호가 오르면 줄의 판 번호도 달라진다", (_name, kind, over, tables) => {
    const [line] = of(kind, over);
    for (const table of tables) expect([table, of(kind, bumped(over, table))[0]!.version]).not.toEqual([table, line!.version]);
  });

  it("청구 — 계약 조건의 판이 오르면 줄의 판 번호도 달라진다", () => {
    const over = (claimsVersion: number) => ({ outcomes: [outcome({ stage: "received", receivedOn: "2026-12-14", needsClaim: true, claimsVersion })] });
    expect(of("invoice", over(2))[0]!.version).not.toBe(of("invoice", over(1))[0]!.version);
  });
});

describe("접수 마감이 쉬는 날", () => {
  // 12/27 은 일요일, 12/25 는 공휴일 — 두 마감 모두 12/24 가 마지막으로 일할 수 있는 날이다.
  it.each(["2026-12-25", "2026-12-27"])("마감이 %s 이면 다시 볼 날은 12/24 를 넘지 않는다", (applyEnd) => {
    const row = journey({ followUpOn: "2026-12-29", applyEnd });
    const over = { applyEnd, followUpOn: "2026-12-29" };
    expect(of("first_guide", { journeys: [{ ...row, guideDue: { on: "2026-12-24", at: null } }] })).toMatchObject([{ dueOn: "2026-12-24" }]);
    expect(of("answer", { journeys: [{ ...guided, ...over }] })).toMatchObject([{ reason: "asked_later", dueOn: "2026-12-24" }]);
    const go = journey({ stage: "decided", decision: "go", decidedAt: at("2026-12-21"), ...over });
    expect(of("apply", { journeys: [go] })).toMatchObject([{ reason: "asked_later", dueOn: "2026-12-24" }]);
  });
});

describe("리뷰 지적 회귀 보호(서류 · 신청 · 탈락)", () => {
  const go = (over: Parameters<typeof journey>[0] = {}) => journey({ stage: "decided", decision: "go", guidedAt: at("2026-12-10"), decidedAt: at("2026-12-10"), ...over });

  it("성과가 이미 이어진 go 정책 때문에 공유 판정 자료나 callDocs 가 사라지지 않는다", () => {
    const res = build({
      contacts: talked,
      journeys: [go({ bucketKey: "b1" }), journey({ id: "j2", bucketKey: "b2" })],
      outcomes: [outcome({ bucketKey: "b1", attempt: 1 })],
      materials: {
        state: "ready",
        judgedOn: TODAY,
        rows: [material({ factKey: "revenue", label: "매출", doc: "재무제표", bucketKeys: ["b1", "b2"], first: true })],
      },
      policyDocs: [{ bucketKey: "b1", left: 0, docs: [{ name: "재무제표", got: true }] }],
    });
    expect(res.duties.find((d) => d.kind === "apply")).toBeUndefined();
    expect(res.duties.find((d) => d.kind === "basics")?.asks.map((a) => a.factKey)).toContain("revenue");
  });

  it("apply 정책 서류에 이미 got: true 인 서류라도 통화에서 다시 부탁했으면 docs 에 남는다", () => {
    const res = build({
      contacts: talked,
      journeys: [go({ bucketKey: "b1" })],
      policyDocs: [{ bucketKey: "b1", left: 0, docs: [{ name: "재무제표", got: true }] }],
      callDocs: [{ key: "call:1", name: "재무제표", calledOn: "2026-12-15", got: false }],
    });
    expect(res.duties.find((d) => d.kind === "docs")?.asks.map((a) => a.doc)).toContain("재무제표");
  });

  it("apply 에서 서류를 다 받은 표시가 있으면 앞선 미루기 · 부재 · 막힘을 비우고 오늘 신청하기로 돌아온다", () => {
    const row = go({
      bucketKey: "b1",
      followUpOn: "2026-12-28",
      laterAt: at("2026-12-22").getTime(),
      missedCount: 1,
      blocked: { reason: "ask_lead", memo: "확인 중" },
    });
    const cleared = mark({ key: joinKey("apply", "b1", 1), state: "done", on: TODAY, at: at(TODAY).getTime() });
    const [line] = of("apply", { journeys: [row], marks: [cleared], policyDocs: [{ bucketKey: "b1", left: 0, docs: [{ name: "재무제표", got: true }] }] });
    expect(line).toMatchObject({ reason: "apply_open_ended", dueOn: "2026-12-17" });
    expect(line!.missedCount).toBeUndefined();
    expect(line!.blocked).toBeUndefined();
  });

  it("탈락(lost)한 정책 다음 근무일에 다음 정책 안내하기가 당겨진다", () => {
    const lost = journey({
      id: "j1",
      bucketKey: "b1",
      stage: "closed",
      decision: "go",
      result: "rejected",
      guidedAt: at("2026-12-10"),
      decidedAt: at("2026-12-10"),
      closedOn: "2026-12-22",
    });
    const next = journey({ id: "j2", bucketKey: "b2", fit: "can-apply" });
    const [line] = of("guide", { contacts: talked, journeys: [lost, next], turn: { on: "2027-01-15", nextOpenOn: null, ours: true } });
    expect(line).toMatchObject({ dueOn: TODAY, facts: { next: 1 } });
  });

  it("정책이 끝난 날이나 그 뒤에 다른 정책을 안내해 아직 이어 가고 있으면 남은 정책을 당기지 않는다", () => {
    const refused = journey({ id: "j1", bucketKey: "b1", stage: "decided", decision: "exclude", guidedAt: at("2026-12-10"), decidedAt: at("2026-12-22") });
    const other = (over: Partial<JourneyFact>) => journey({ id: "j2", bucketKey: "b2", guidedAt: at("2026-12-22"), decidedAt: at("2026-12-22"), ...over });
    const rest = journey({ id: "j3", bucketKey: "b3", fit: "can-apply" });
    const turn = { on: "2027-01-15", nextOpenOn: null, ours: true as const };
    const guideOf = (...rows: JourneyFact[]) => of("guide", { contacts: talked, journeys: [refused, ...rows, rest], turn }).find((line) => line.bucketKey === null);
    // 거절한 그 통화에서 다음 정책을 바로 안내했다.
    expect(guideOf(other({ stage: "decided", decision: "hold", followUpOn: "2027-02-10" }))).toMatchObject({ dueOn: "2027-01-15" });
    // 그 정책까지 같은 날 거절했으면 이어 가는 정책이 없다.
    expect(guideOf(other({ stage: "decided", decision: "exclude" }))).toMatchObject({ dueOn: TODAY });
    expect(guideOf()).toMatchObject({ dueOn: TODAY });
  });

  it("성공보수까지 받은 정책 다음 근무일에도 다음 정책 안내하기가 당겨진다", () => {
    const won = journey({
      id: "j1",
      bucketKey: "b1",
      stage: "closed",
      decision: "go",
      result: "approved",
      guidedAt: at("2026-11-10"),
      decidedAt: at("2026-11-10"),
      closedOn: "2026-12-01",
    });
    const next = journey({ id: "j2", bucketKey: "b2", fit: "can-apply" });
    const claim = { id: "f1", name: "성장 자금", claimedOn: "2026-12-18", since: "2026-12-18", dueOn: null, paidOn: "2026-12-22", version: 1 };
    const turn = { on: "2027-01-15", nextOpenOn: null, ours: true as const };
    const guideOf = (paidOn: string | null) => of("guide", { contacts: talked, journeys: [won, next], claims: [{ ...claim, paidOn }], turn })[0];
    expect(guideOf("2026-12-22")).toMatchObject({ dueOn: TODAY, facts: { next: 1 } });
    // 아직 받지 못했으면 담당의 차례를 그대로 기다린다.
    expect(guideOf(null)).toMatchObject({ dueOn: "2027-01-15" });
  });

  it("성공보수를 받은 뒤 이미 다음 정책을 안내했으면 남은 정책은 담당의 차례를 기다린다", () => {
    const won = journey({ id: "j1", bucketKey: "b1", stage: "closed", decision: "go", result: "approved", guidedAt: at("2026-11-10"), decidedAt: at("2026-11-10"), closedOn: "2026-12-01" });
    const told = (guidedOn: string) => journey({ id: "j2", bucketKey: "b2", stage: "decided", decision: "hold", guidedAt: at(guidedOn), decidedAt: at(guidedOn), followUpOn: "2027-02-10" });
    const rest = journey({ id: "j3", bucketKey: "b3", fit: "can-apply" });
    const claims = [{ id: "f1", name: "성장 자금", claimedOn: "2026-12-18", since: "2026-12-18", dueOn: null, paidOn: "2026-12-21", version: 1 }];
    const turn = { on: "2027-01-15", nextOpenOn: null, ours: true as const };
    const guideOf = (guidedOn: string) => of("guide", { contacts: talked, journeys: [won, told(guidedOn), rest], claims, turn })[0];
    expect(guideOf("2026-12-22")).toMatchObject({ dueOn: "2027-01-15" });
    // 받은 날 바로 안내한 것도 다음 정책 안내다.
    expect(guideOf("2026-12-21")).toMatchObject({ dueOn: "2027-01-15" });
    // 받기 전에 안내한 정책은 다음 정책 안내가 아니다.
    expect(guideOf("2026-12-18")).toMatchObject({ dueOn: "2026-12-22" });
  });

  it("할 일로 만들기(addedOn)로 올린 비-go 정책을 당일에 미루거나 안 받음으로 저장해도 무시되지 않는다", () => {
    const row = journey({
      bucketKey: "b2",
      stage: "found",
      addedOn: TODAY,
      followUpOn: "2026-12-28",
      laterAt: at(TODAY).getTime(),
      missedCount: 1,
      blocked: { reason: "ask_lead", memo: "확인 중" },
    });
    const [line] = of("apply", { journeys: [row] });
    expect(line).toMatchObject({ dueOn: "2026-12-28", missedCount: 1, blocked: { reason: "ask_lead", memo: "확인 중" } });
  });

  it("이미 안내(guided)·보류(hold)인 정책에 addedOn 이 붙으면 answer 와 apply 가 중복되지 않는다", () => {
    const row = journey({ bucketKey: "b2", stage: "guided", guidedAt: at("2026-12-10"), addedOn: TODAY });
    const res = build({ contacts: talked, journeys: [row] });
    expect(res.duties.filter((d) => d.bucketKey === "b2").map((d) => d.kind)).toEqual(["apply"]);
  });
});
