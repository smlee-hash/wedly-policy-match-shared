// 「오늘 안내할 고객사」 화면의 순수 셈(NO.1061) — 까닭 문장·묶음·진행 문장·날짜·바퀴 표 빈 값·다음 연락일 미리보기.
import { describe, expect, it } from "vitest";
import { DOCS_DUE_RULES } from "../../serve/policy-deadline/docs-due";
import { UNLISTED_DOC, type DocsSummary, type TrackedDoc } from "../../serve/policy-deadline/docs-status";
import type { BriefCompanyDocs } from "../../serve/policy-deadline/brief-types";
import type { GuideDocsRow, GuidePolicyView, GuideRoundRow, GuideRoundView, GuideTodayRow, GuideTodayView } from "../../serve/policy-deadline/guide-types";
import {
  afterLabel,
  askablePolicies,
  askDocs,
  burdenText,
  chaseOf,
  dayName,
  deadlineText,
  docsBadge,
  docsDaysText,
  docsDueLine,
  docsFilterOf,
  docsLeftText,
  docsOnlyDone,
  groupRows,
  isSoon,
  lateText,
  missedToday,
  monthDay,
  nextLabel,
  nextOpenKey,
  phoneText,
  previewNext,
  roundCells,
  roundWaitText,
  rowWithDocs,
  telHref,
  todayLeftText,
  unaskedKeys,
  whyText,
  withResult,
} from "./guide-view";

const TODAY = "2026-12-23";

const policy = (over: Partial<GuidePolicyView> = {}): GuidePolicyView => ({
  bucketKey: "b1",
  title: "시설 개선 지원",
  agency: "기관",
  category: "무상지원금",
  url: "https://example.test/a",
  applyEnd: "2027-01-09",
  dDay: 17,
  amountText: "최대 1,000만 원",
  supportType: "cashFree",
  tier: "mid",
  state: "new",
  stage: null,
  decision: null,
  version: 0,
  docs: null,
  applying: false,
  ...over,
});

const summary = (over: Partial<DocsSummary> = {}): DocsSummary => ({ due: "2027-01-02", pace: "ok", total: 8, done: 5, left: 3, ...over });

const doc = (docKey: string, over: Partial<TrackedDoc> = {}): TrackedDoc => ({
  docKey,
  label: docKey,
  state: "need",
  when: "",
  note: "",
  mark: null,
  counted: true,
  done: false,
  ...over,
});

const state = (over: Partial<GuideTodayRow["state"]> = {}): GuideTodayRow["state"] => ({
  nextContact: null,
  lastContact: null,
  guidedOn: null,
  openSince: null,
  missed: 0,
  ...over,
});

const row = (over: Partial<GuideTodayRow> = {}): GuideTodayRow => ({
  customerKey: "cA",
  companyName: "가나상사",
  owner: "김하나",
  region: "서울",
  industry: "제조",
  phone: "01012345678",
  reason: "turn",
  state: state(),
  version: 0,
  handledToday: false,
  policies: [policy()],
  ...over,
});

const round = (over: Partial<GuideRoundView> = {}): GuideRoundView => ({
  startedOn: "2026-12-10",
  endsOn: "2027-01-08",
  total: 79,
  done: 36,
  waiting: 37,
  empty: 1,
  late: 0,
  lateDays: 0,
  ...over,
});

describe("날짜·마감·전화 글", () => {
  it("월·일과 요일", () => {
    expect(monthDay("2026-12-24")).toBe("12월 24일");
    expect(dayName("2026-12-24")).toBe("12월 24일 (목)");
    expect(dayName("2027-01-08")).toBe("1월 8일 (금)");
  });

  it("다음 연락일이 없으면 다음 바퀴 첫날부터", () => {
    expect(nextLabel(null)).toBe("다음 바퀴 첫날부터");
    expect(nextLabel("2026-12-29")).toBe("12월 29일 (화)");
  });

  it("마감이 8일 안(D-7 까지)이면 급한 것, 상시는 아니다", () => {
    expect(isSoon(0)).toBe(true);
    expect(isSoon(7)).toBe(true);
    expect(isSoon(8)).toBe(false);
    expect(isSoon(null)).toBe(false);
  });

  it("신청 마감 — 날짜와 남은 날, 마감이 없으면 상시", () => {
    expect(deadlineText("2027-01-09", 17)).toBe("1월 9일 (D-17)");
    expect(deadlineText("2026-12-23", 0)).toBe("12월 23일 (오늘 마감)");
    expect(deadlineText(null, null)).toBe("상시");
  });

  it("전화번호는 읽기 좋게, 거는 주소는 숫자만", () => {
    expect(phoneText("01012345678")).toBe("010-1234-5678");
    expect(phoneText("0212345678")).toBe("02-1234-5678");
    expect(phoneText("021234567")).toBe("02-123-4567");
    expect(phoneText("0311234567")).toBe("031-123-4567");
    expect(telHref("01012345678")).toBe("tel:01012345678");
  });
});

describe("오늘 안내하는 까닭", () => {
  const promised = (over: Partial<GuidePolicyView>, on = "2026-12-18") =>
    row({ reason: "promise", state: state({ guidedOn: on, lastContact: on }), policies: [policy({ state: "follow", ...over })] });

  it("「생각해 보겠다」고 한 곳", () => {
    expect(whyText(promised({ decision: "hold" }), TODAY)).toBe("12월 18일에 「생각해 보겠다」고 하셔서 오늘 다시 연락하기로 했습니다.");
  });

  it("신청하기로 한 곳", () => {
    expect(whyText(promised({ decision: "go" }), TODAY)).toBe("12월 18일에 신청하기로 하셔서 오늘 자료를 받기로 했습니다.");
  });

  it("전화를 받지 않은 곳", () => {
    expect(whyText(row({ reason: "promise", state: state({ lastContact: "2026-12-22", missed: 1 }) }), TODAY)).toBe(
      "12월 22일에 전화를 받지 않으셔서 오늘 다시 연락하기로 했습니다.",
    );
  });

  it("곧 마감되는 자부담 없는 지원금 — 가장 가까운 마감일", () => {
    const urgent = row({
      reason: "urgent",
      policies: [policy({ applyEnd: "2026-12-29", dDay: 6 }), policy({ bucketKey: "b2", supportType: null, category: "정책자금", applyEnd: "2026-12-24", dDay: 1 })],
    });
    expect(whyText(urgent, TODAY)).toBe("자부담 없는 지원금이 12월 29일에 마감됩니다. 이번 바퀴 순서보다 먼저 안내합니다.");
  });

  it("이번 바퀴 순서 — 1순위 정책 마감일, 상시면 상시", () => {
    expect(whyText(row(), TODAY)).toBe("이번 바퀴 순서입니다. 1순위 정책이 1월 9일에 마감됩니다.");
    expect(whyText(row({ policies: [policy({ applyEnd: null, dDay: null })] }), TODAY)).toBe("이번 바퀴 순서입니다. 1순위 정책은 상시 접수입니다.");
    expect(whyText(row({ policies: [] }), TODAY)).toBe("이번 바퀴 순서입니다.");
  });

  const docsRow = (over: Partial<DocsSummary> = {}) =>
    row({ reason: "docs", policies: [policy({ state: "follow", decision: "go", applyEnd: "2027-01-09", docs: summary(over), applying: true })] });

  it("서류를 챙길 곳 — 마감 전에는 마감일과 남은 수", () => {
    expect(whyText(docsRow(), TODAY)).toBe("신청하기로 한 정책입니다. 1월 2일까지 서류를 모두 받아야 합니다. 3건이 남았습니다.");
    expect(whyText(docsRow({ due: TODAY }), TODAY)).toBe("신청하기로 한 정책입니다. 12월 23일까지 서류를 모두 받아야 합니다. 3건이 남았습니다.");
  });

  it("서류를 챙길 곳 — 서류 마감이 지났으면 공고 마감까지 말한다", () => {
    expect(whyText(docsRow({ due: "2026-12-20", pace: "late" }), TODAY)).toBe(
      "서류 준비 마감이 12월 20일이었습니다. 3건이 아직 남았습니다. 공고 마감은 1월 9일입니다.",
    );
  });

  it("서류를 다 모았거나 서류 요약이 없으면 그렇게 말한다", () => {
    expect(whyText(docsRow({ left: 0, done: 8, pace: "ready" }), TODAY)).toBe("신청하기로 한 정책입니다. 서류가 모두 준비됐습니다.");
    expect(whyText(row({ reason: "docs", policies: [policy()] }), TODAY)).toBe("신청하기로 한 정책입니다. 서류를 챙겨 주세요.");
  });

  it("함께 안내할 정책의 서류가 남아도, 까닭은 신청하기로 한 정책만 본다", () => {
    const mine = policy({ bucketKey: "go", title: "신청할 정책", state: "follow", decision: "go", docs: summary({ left: 0, done: 8, pace: "ready" }), applying: true });
    const other = policy({ bucketKey: "found", title: "함께 안내할 정책", docs: summary({ due: "2026-12-24" }) });
    const list = row({ reason: "docs", policies: [other, mine] });
    expect(chaseOf(list)?.bucketKey).toBe("go");
    expect(whyText(list, TODAY)).toBe("신청하기로 한 정책입니다. 서류가 모두 준비됐습니다.");
  });

  it("통화 없이 서류만 다 모아 끝난 곳은 다음 바퀴라고 하지 않는다", () => {
    const done = { ...docsRow({ left: 0, done: 8, pace: "ready" }), handledToday: true };
    expect(docsOnlyDone(done, TODAY)).toBe(true);
    expect(afterLabel(done, TODAY)).toBe("서류 준비됨");
    expect(afterLabel({ ...done, state: state({ nextContact: "2026-12-29" }) }, TODAY)).toBe("다음 연락 12월 29일 (화)");
    const called = { ...done, state: state({ lastContact: TODAY }) };
    expect(docsOnlyDone(called, TODAY)).toBe(false);
    expect(afterLabel(called, TODAY)).toBe("다음 연락 다음 바퀴 첫날부터");
  });
});

describe("업체 목록 묶음", () => {
  const rows = [
    row({ customerKey: "p1", reason: "promise" }),
    row({ customerKey: "t1", reason: "turn" }),
    row({ customerKey: "p2", reason: "promise" }),
  ];

  it("까닭별로 묶되 서버가 준 순서를 지키고, 빈 묶음은 뺀다", () => {
    const groups = groupRows(rows, 0);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.customerKey)])).toEqual([
      ["다시 연락하기로 한 곳", ["p1", "p2"]],
      ["이번 바퀴 순서", ["t1"]],
    ]);
  });

  it("곧 마감 묶음 이름과 밀린 곳이 있을 때의 순서 묶음 이름", () => {
    const groups = groupRows([row({ reason: "urgent" }), row({ customerKey: "t1" })], 2);
    expect(groups.map((g) => g.label)).toEqual(["곧 마감되는 지원금", "이번 바퀴 순서 · 밀린 곳 먼저"]);
  });

  it("「서류 챙기기」는 다시 연락할 곳 다음, 곧 마감 앞이고 0곳이면 없다", () => {
    const groups = groupRows([row({ customerKey: "u", reason: "urgent" }), row({ customerKey: "d", reason: "docs" }), row({ customerKey: "p", reason: "promise" })], 0);
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ["다시 연락하기로 한 곳", 1],
      ["서류 챙기기", 1],
      ["곧 마감되는 지원금", 1],
    ]);
    expect(groupRows([row()], 0).map((g) => g.label)).not.toContain("서류 챙기기");
  });

  it("저장한 뒤 다음 업체는 서버가 준 순서가 아니라 화면에 보이는 묶음 순서로 찾고, 끝낸 곳은 건너뛴다", () => {
    const rows = [
      row({ customerKey: "t1", reason: "turn" }),
      row({ customerKey: "p1", reason: "promise" }),
      row({ customerKey: "t2", reason: "turn" }),
      row({ customerKey: "p2", reason: "promise" }),
    ];
    expect(nextOpenKey(rows, "")).toBe("p1");
    expect(nextOpenKey(rows, "p1")).toBe("p2");
    expect(nextOpenKey(rows, "p2")).toBe("t1");
    expect(nextOpenKey(rows.map((r) => (r.customerKey === "p1" ? { ...r, handledToday: true } : r)), "t2")).toBe("p2");
    expect(nextOpenKey(rows.map((r) => ({ ...r, handledToday: true })), "p1")).toBe("");
  });
});

describe("진행 카드 문장", () => {
  it("남은 곳과 모두 마침", () => {
    expect(todayLeftText(3)).toBe("3곳 남았습니다.");
    expect(todayLeftText(0)).toBe("오늘 할 일을 모두 마쳤습니다.");
  });

  it("순서를 기다리는 곳 — 하루 몫과 끝나는 날", () => {
    expect(roundWaitText(round(), false)).toBe("순서를 기다리는 곳 37곳. 하루 4곳이면 1월 8일에 모두 끝납니다.");
  });

  it("담당이 여럿을 합친 값이면 하루 몫을 말하지 않는다", () => {
    expect(roundWaitText(round(), true)).toBe("순서를 기다리는 곳 37곳. 1월 8일에 모두 끝납니다.");
  });

  it("기다리는 곳이 없으면 그렇게 말한다", () => {
    expect(roundWaitText(round({ waiting: 0 }), false)).toBe("순서를 기다리는 곳이 없습니다.");
  });

  it("밀린 곳 — 늦어진 영업일이 있으면 함께 말하고, 0일이면 곳 수만", () => {
    expect(lateText(round({ late: 4, lateDays: 1 }))).toEqual(["4곳이 밀려 1영업일 늦게 끝납니다.", "오늘 목록에 밀린 곳을 먼저 넣었습니다."]);
    expect(lateText(round({ late: 4 }))).toEqual(["4곳이 밀려 있습니다.", "오늘 목록에 밀린 곳을 먼저 넣었습니다."]);
    expect(lateText(round({ lateDays: 2 }))).toBeNull();
    expect(lateText(round())).toBeNull();
  });
});

describe("이번 바퀴 표의 빈 값", () => {
  const line = (over: Partial<GuideRoundRow>): GuideRoundRow => ({
    customerKey: "cA",
    companyName: "가나상사",
    owner: "김하나",
    status: "waiting",
    nextOn: null,
    guidedOn: null,
    guided: [],
    ...over,
  });

  it("아직 없음·-", () => {
    expect(roundCells(line({}))).toEqual({ lastGuided: "아직 없음", guided: "-", next: "-" });
  });

  it("다음 연락일 — 오늘·다음 바퀴·새 정책이 맞으면·날짜", () => {
    expect(roundCells(line({ status: "today", nextOn: "2026-12-23" })).next).toBe("오늘");
    expect(roundCells(line({ status: "done" })).next).toBe("다음 바퀴");
    expect(roundCells(line({ status: "empty" })).next).toBe("새 정책이 맞으면");
    expect(roundCells(line({ status: "done", nextOn: "2026-12-29" })).next).toBe("12월 29일 (화)");
  });

  it("마지막 안내일과 안내한 정책", () => {
    const cells = roundCells(line({ guidedOn: "2026-12-18", guided: ["가 사업", "나 사업"] }));
    expect(cells.lastGuided).toBe("12월 18일");
    expect(cells.guided).toBe("가 사업, 나 사업");
  });
});

describe("결과를 물을 정책", () => {
  it("끝났거나 마감이 지난 정책은 묻지 않는다", () => {
    const list = [
      policy({ bucketKey: "open" }),
      policy({ bucketKey: "always", applyEnd: null }),
      policy({ bucketKey: "closed", state: "closed" }),
      policy({ bucketKey: "past", applyEnd: "2026-12-22" }),
    ];
    expect(askablePolicies(list, TODAY).map((p) => p.bucketKey)).toEqual(["open", "always"]);
  });
});

describe("다음 연락일 미리보기(주말만 쉬는 날로 셈)", () => {
  const next = (over: Partial<Parameters<typeof previewNext>[0]>) =>
    previewNext({ today: TODAY, state: state(), policies: [policy()], reached: true, answers: [], ...over });

  it("신청하기로 함·생각해 봄은 3영업일 뒤", () => {
    expect(next({ answers: [{ bucketKey: "b1", answer: "go" }] })).toBe("2026-12-28");
    expect(next({ answers: [{ bucketKey: "b1", answer: "hold" }] })).toBe("2026-12-28");
  });

  it("신청 안 함뿐이면 다음 바퀴(날짜 없음)", () => {
    expect(next({ answers: [{ bucketKey: "b1", answer: "no" }] })).toBeNull();
  });

  it("묻지 않은 답 대기 정책이 있으면 「생각해 봄」으로 친다", () => {
    const policies = [policy(), policy({ bucketKey: "b2", state: "follow" })];
    expect(next({ policies, answers: [{ bucketKey: "b1", answer: "no" }] })).toBe("2026-12-28");
  });

  it("전화를 안 받으면 1·2·5영업일 뒤, 같은 날 두 번은 한 번으로 센다", () => {
    expect(next({ reached: false })).toBe("2026-12-24");
    expect(next({ reached: false, state: state({ missed: 1, lastContact: "2026-12-22" }) })).toBe("2026-12-25");
    expect(next({ reached: false, state: state({ missed: 2, lastContact: TODAY }) })).toBe("2026-12-25");
  });
});

describe("기업 부담 — 모르는 비율은 지어내지 않는다", () => {
  const of = (category: string, supportType: GuidePolicyView["supportType"], burden = "") => burdenText({ category, supportType }, burden);

  it("자부담 없는 현금은 없음, 정책자금·현금 외 지원은 해당 없음", () => {
    expect(of("무상지원금", "cashFree", "총사업비의 20%는 자부담")).toBe("없음");
    expect(of("정책자금", null)).toBe("해당 없음");
    expect(of("무상지원금", "nonCash")).toBe("해당 없음");
  });

  it("자부담 있는 현금은 서버가 준 문장, 비었으면 원문 확인", () => {
    expect(of("무상지원금", "cashShared", "총사업비의 20%는 자부담")).toBe("총사업비의 20%는 자부담");
    expect(of("무상지원금", "cashShared")).toBe("자부담이 있습니다. 비율은 공고 원문에서 확인해 주세요.");
  });

  it("지원 방식을 모르거나 다른 분야면 원문 확인", () => {
    expect(of("무상지원금", "unknown", "총사업비의 20%는 자부담")).toBe("공고 원문에서 확인해 주세요.");
    expect(of("R&D·기술", null)).toBe("공고 원문에서 확인해 주세요.");
  });
});

describe("서류 준비 상태 글", () => {
  it("상태 다섯 가지 딱지", () => {
    expect(docsBadge(summary({ pace: "ready", left: 0, done: 8 }))).toEqual({ tone: "green", label: "모두 준비됨" });
    expect(docsBadge(summary({ pace: "ok" }))).toEqual({ tone: "blue", label: "3건 남음" });
    expect(docsBadge(summary({ pace: "soon" }))).toEqual({ tone: "yellow", label: "3건 남음 · 임박" });
    expect(docsBadge(summary({ pace: "late" }))).toEqual({ tone: "red", label: "3건 남음 · 기한 지남" });
    expect(docsBadge(summary({ pace: "open", due: null }))).toEqual({ tone: "default", label: "3건 남음" });
  });

  it("서류 마감 줄 — 앞당기는 날수는 규칙 값을 쓰고, 상시는 마감이 없다고 말한다", () => {
    expect(docsDueLine("2027-01-01")).toBe(`서류 준비 마감 1월 1일 (금) · 공고 마감 ${DOCS_DUE_RULES.leadDays}일 전`);
    expect(docsDueLine(null)).toBe("상시 접수라 서류 마감이 없습니다");
  });

  it("남은 수 한 줄", () => {
    expect(docsLeftText(summary())).toBe("서류 3건 남음");
    expect(docsLeftText(summary({ left: 0, done: 8, pace: "ready" }))).toBe("서류 준비됨");
  });

  it("서류 마감까지 남은 날·지난 날", () => {
    expect(docsDaysText("2026-12-25", TODAY)).toEqual({ text: "서류 D-2", past: false });
    expect(docsDaysText(TODAY, TODAY)).toEqual({ text: "서류 오늘 마감", past: false });
    expect(docsDaysText("2026-12-20", TODAY)).toEqual({ text: "서류 3일 지남", past: true });
  });

  it("거르기 — 상시는 여유에 넣는다", () => {
    expect(["late", "soon", "ok", "open", "ready"].map((pace) => docsFilterOf(pace as DocsSummary["pace"]))).toEqual(["late", "soon", "ok", "ok", "ready"]);
  });

  it("챙길 정책 — 마감이 있고 남은 것이 있는 첫 정책, 없으면 신청하기로 한 첫 정책", () => {
    const open = policy({ bucketKey: "open", applying: true, docs: summary({ due: null, pace: "open" }) });
    const done = policy({ bucketKey: "done", applying: true, docs: summary({ left: 0, done: 8, pace: "ready" }) });
    const due = policy({ bucketKey: "due", applying: true, docs: summary() });
    expect(chaseOf(row({ policies: [policy(), open, done, due] }))?.bucketKey).toBe("due");
    expect(chaseOf(row({ policies: [policy(), done] }))?.bucketKey).toBe("done");
    expect(chaseOf(row())).toBeUndefined();
  });
});

describe("받을 자료", () => {
  const items = [
    doc("need"),
    doc("asked", { mark: "asked" }),
    doc("check", { state: "check" }),
    doc("ready", { mark: "ready", done: true }),
    doc("skip", { mark: "skip", done: true }),
    doc("have", { state: "have", done: true }),
    doc("write", { state: "write" }),
    doc("notice", { state: "notice", counted: false }),
    { ...UNLISTED_DOC, mark: null, counted: true, done: false },
  ];

  it("받을 자료 — 없는 것과 다시 받을 것 가운데 안 끝난 것, 「공고 원문에서 확인」 줄은 뺀다", () => {
    expect(askDocs(items).map((i) => i.docKey)).toEqual(["need", "asked", "check"]);
  });

  it("모두 요청함 — 표시가 없는 받을 자료의 열쇠만", () => {
    expect(unaskedKeys(items)).toEqual(["need", "check"]);
  });
});

describe("서류 준비 표의 줄 갈아 끼우기", () => {
  const before: GuideDocsRow = {
    customerKey: "cA",
    companyName: "가나상사",
    owner: "김하나",
    phone: null,
    bucketKey: "b1",
    title: "시설 개선 지원",
    agency: "기관",
    category: "무상지원금",
    url: "",
    applyEnd: "2027-01-09",
    ready: summary({ total: 3, done: 1, left: 2 }),
    items: [doc("a"), doc("b")],
    files: "ok",
  };

  it("펼쳐 둔 줄의 자료는 새 값으로, 새로 안 끝난 것은 덧붙이고 끝난 것도 남긴다", () => {
    const docs: BriefCompanyDocs = {
      customerKey: "cA",
      companyName: "가나상사",
      files: "ok",
      unknownFiles: 0,
      items: [doc("a", { mark: "ready", done: true }), doc("b"), doc("c"), doc("d", { done: true }), doc("n", { state: "notice", counted: false })],
      ready: summary({ total: 3, done: 2, left: 1 }),
    };
    const next = rowWithDocs(before, docs);
    expect(next.items.map((i) => [i.docKey, i.done])).toEqual([
      ["a", true],
      ["b", false],
      ["c", false],
    ]);
    expect(next.ready).toEqual(docs.ready);
    expect(next.title).toBe("시설 개선 지원");
  });
});

describe("전화를 안 받은 곳 다시 입력", () => {
  const missedRow = (over: Partial<GuideTodayRow> = {}) =>
    row({ handledToday: true, state: state({ missed: 1, lastContact: TODAY }), ...over });

  it("오늘 안 받은 것으로 저장한 곳만 다시 입력", () => {
    expect(missedToday(missedRow(), TODAY)).toBe(true);
    expect(missedToday(missedRow({ handledToday: false }), TODAY)).toBe(false);
    expect(missedToday(missedRow({ state: state({ missed: 0, lastContact: TODAY, guidedOn: TODAY }) }), TODAY)).toBe(false);
    expect(missedToday(missedRow({ state: state({ missed: 1, lastContact: "2026-12-22" }) }), TODAY)).toBe(false);
  });

  const view = (rows: GuideTodayRow[]): GuideTodayView => ({
    dateKey: TODAY,
    dayOff: false,
    ready: true,
    nextListOn: "2026-12-24",
    owners: ["김하나"],
    rows,
    round: round({ done: 36, waiting: 38 }),
  });
  const saved = (guidedOn: string | null, missed: number) => ({
    customerKey: "cA",
    version: 2,
    progressFailed: [],
    state: { nextContact: null, lastContact: TODAY, guidedOn, openSince: null, missed },
  });

  it("다시 입력해 통화했으면 기다리는 곳에서 빼고 끝에 더한다", () => {
    const next = withResult(view([missedRow()]), saved(TODAY, 0), true);
    expect(next.round).toMatchObject({ done: 37, waiting: 37 });
  });

  it("다시 입력해도 또 안 받으면 수는 그대로", () => {
    const next = withResult(view([missedRow()]), saved(null, 1), false);
    expect(next.round).toMatchObject({ done: 36, waiting: 38 });
  });
});
