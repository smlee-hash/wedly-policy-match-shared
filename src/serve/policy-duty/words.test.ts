// 「오늘 할 일」의 전화 말 · 카카오톡 글(NO.1092). 승인 계약의 문장을 글자 그대로 견준다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLOCK, customerFacts } from "./every-state.fixture";
import type { InterviewFact } from "./facts";
import { DUTY_KINDS } from "./kinds";
import { briefOf } from "./steps";
import {
  commonAskKey,
  DUTY_OUTCOMES,
  NEW_DUTY_KINDS,
  POLICY_STEPS,
  type DutyBrief,
  type DutyOutcomeId,
  type DutyWords,
  type NeedAnswer,
  type NeedDoc,
  type PolicyAt,
  type PolicyBrief,
  type WordDays,
} from "./today-types";
import type { DutyLine } from "./types";
import { dutyWords, lostWords, outcomeCards, policyStepWords, promiseSay, talkedOf, withFee } from "./words";

// 2026-12-28 은 월요일이다.
const DAYS: WordDays = { today: "2026-12-28", askBy: "2026-12-30", tomorrow: "2026-12-29", againOn: "2027-01-04", careOn: "2027-01-08" };
const NO_DAYS: WordDays = { today: "", askBy: "", tomorrow: "", againOn: "", careOn: "" };

const answer = (over: Partial<NeedAnswer>): NeedAnswer => ({ key: "k", name: "이름", ask: "물음", more: null, why: null, good: null, bad: null, ...over });
const doc = (over: Partial<NeedDoc>): NeedDoc => ({
  key: "d",
  name: "서류",
  got: false,
  source: null,
  how: [],
  look: [],
  tell: null,
  why: null,
  workdays: null,
  ...over,
});

const EXPORT = answer({ key: "export", name: "지난해 수출 금액", ask: "지난해 수출한 금액이 얼마인가요?", more: "달러로 말씀해 주셔도 돼요." });
const STAFF = answer({ key: "staff", name: "직원 수", ask: "지금 직원이 몇 명인가요?" });
const BIZ = doc({
  key: "biz",
  name: "사업자등록증명",
  source: "국세청 홈택스 누리집",
  tell: "홈택스에서 「사업자등록증명」을 받아 보내 주시면 돼요.",
});
const ROSTER = doc({ key: "ins", name: "4대 보험 가입자 명부" });
const HOLDERS = doc({ key: "own", name: "주주명부", got: true });

const policy = (over: Partial<PolicyBrief> = {}): PolicyBrief => ({
  bucketKey: "b1",
  name: "청년 채용 지원금",
  pays: "hire",
  amount: "최대 720만 원",
  closeOn: "2027-01-05",
  closeNote: null,
  answers: [EXPORT, STAFF],
  docs: [BIZ, ROSTER],
  owedOn: null,
  resultOn: null,
  reviewText: null,
  payText: null,
  promiseText: null,
  fee: null,
  ...over,
});

const OTHERS: DutyBrief["others"] = [
  { bucketKey: "b2", name: "수출 바우처", amount: "최대 3,000만 원", closeOn: "2027-01-15" },
  { bucketKey: "b3", name: "디지털 전환 지원", amount: "최대 2,000만 원", closeOn: "2027-01-22" },
];

const INTERVIEW: NonNullable<DutyBrief["interview"]> = { filled: 3, total: 6, left: 3, greet: false };

const brief = (over: Partial<DutyBrief> = {}): DutyBrief => ({
  ...DAYS,
  policy: policy(),
  others: [],
  interview: null,
  feedback: null,
  promise: null,
  ...over,
});

const line = (kind: string, over: Partial<DutyLine> = {}): DutyLine => ({
  id: "d1",
  kind,
  group: "contact",
  customerKey: "c1",
  companyName: "가나상사",
  ownerName: null,
  ownerRole: "consultant",
  bucketKey: "b1",
  policyTitle: "청년 채용 지원금",
  journeyId: null,
  attempt: 1,
  ref: null,
  markKey: "m1",
  reason: "",
  facts: {},
  dueOn: DAYS.today,
  dueAt: null,
  movedFrom: null,
  applyEnd: null,
  asks: [],
  doneWhen: "",
  contact: "phone",
  fields: [],
  version: 0,
  brief: brief(),
  ...over,
});

const must = (made: DutyWords | null): DutyWords => {
  if (!made) throw new Error("전화 말이 있어야 하는데 null 입니다");
  return made;
};
const after = (made: DutyWords | null): string => must(made).talk.after!;
const stepAt = (over: Partial<PolicyBrief> = {}): PolicyAt => ({
  ...policy(over),
  customerKey: "c1",
  attempt: 1,
  step: "lacks",
  ended: null,
  notFit: null,
  conds: null,
  papers: null,
  allRead: false,
  dutyId: null,
  prep: null,
});
const step = (name: (typeof POLICY_STEPS)[number], over: Partial<PolicyBrief> = {}) => policyStepWords(stepAt(over), name, DAYS);

const docsLine = (over: Partial<PolicyBrief> = {}) => line("docs", { brief: brief({ policy: policy(over) }) });
const guideLine = (over: Partial<DutyBrief> = {}) => line("guide", { brief: brief(over) });
const meetLine = (interview = INTERVIEW, over: Partial<DutyLine> = {}) =>
  line("first_contact", { bucketKey: null, policyTitle: null, brief: brief({ policy: null, interview }), ...over });
const interviewLine = (interview = INTERVIEW, over: Partial<DutyLine> = {}) =>
  line("interview", { bucketKey: null, policyTitle: null, brief: brief({ policy: null, interview }), ...over });
/** 이야기가 끊긴 고객의 인터뷰 줄 — 묻기 전에 통화부터 잡는다. */
const quietLine = (interview = INTERVIEW, over: Partial<DutyLine> = {}) =>
  interviewLine(interview, { silent: true, reason: "blank_left", facts: { talkedOn: "2026-12-18" }, ...over });

const LOAN = { name: "운전자금 융자", pays: "loan" as const, amount: "최대 1억 원", promiseText: "발표 뒤 5일 안에 은행과 약정" };
const GRANT = { name: "수출 바우처", pays: "grant" as const, amount: "최대 3,000만 원", resultOn: "2027-01-20" };
const LOST = policy({ name: "디지털 전환 지원", pays: "grant" });
const NEXT = { name: "시설 개선 지원금", amount: "최대 1,500만 원", closeOn: "2027-01-30" };
const HELLO = "대표님, 안녕하세요.\nWEDLY 담당자예요.\n\n";
const MISS_END = "통화하기 편한 날과 시각을 이 카톡방에 남겨 주세요.\n답이 없으시면 내일 다시 전화드릴게요.\n감사합니다.";

describe("전화 말(계약 phone)", () => {
  it("phone-07 부탁 전화 첫마디", () => {
    expect(must(dutyWords(docsLine())).say.slice(0, 2)).toEqual([
      "대표님, 안녕하세요. 청년 채용 지원금 신청에 필요한 것을 부탁드리려고 전화드렸습니다.",
      "신청은 1월 5일에 끝납니다.",
    ]);
  });

  it("phone-08 받기로 한 날이 지나면 다시 부탁한다(받침에 맞는 조사)", () => {
    expect(must(dutyWords(docsLine({ owedOn: "2026-12-23" }))).say[0]).toBe(
      "대표님, 안녕하세요. 12월 23일까지 보내 주시기로 한 사업자등록증명, 4대 보험 가입자 명부가 아직 오지 않아서 전화드렸습니다.",
    );
    expect(must(dutyWords(docsLine({ owedOn: "2026-12-23", docs: [BIZ] }))).say[0]).toContain("사업자등록증명이 아직 오지 않아서");
    // 받기로 한 날이 오늘이면 아직 지난 것이 아니다.
    expect(must(dutyWords(docsLine({ owedOn: "2026-12-28" }))).say[0]).toContain("부탁드리려고");
    expect(must(step("lacks", { owedOn: "2026-12-23" })).say[0]).toContain("12월 23일까지 보내 주시기로 한");
  });

  it("phone-09 안내 전화 첫 두 문장", () => {
    expect(must(dutyWords(guideLine())).say.slice(0, 2)).toEqual([
      "대표님, 안녕하세요. 지금 신청할 수 있는 청년 채용 지원금으로 전화드렸습니다.",
      "받을 수 있는 돈은 최대 720만 원입니다. 신청은 1월 5일에 끝납니다.",
    ]);
    expect(must(dutyWords(guideLine({ others: OTHERS }))).say.slice(0, 2)).toEqual([
      "대표님, 안녕하세요. 지금 신청할 수 있는 지원 세 가지를 찾아서 전화드렸습니다. 청년 채용 지원금, 수출 바우처, 디지털 전환 지원입니다.",
      "마감이 가장 가까운 청년 채용 지원금부터 말씀드리겠습니다. 받을 수 있는 돈은 최대 720만 원입니다. 신청은 1월 5일에 끝납니다.",
    ]);
  });

  it("phone-10 받은 서류에는 고맙다고 한다", () => {
    expect(must(dutyWords(docsLine({ docs: [HOLDERS, BIZ] }))).say).toContain("주주명부는 잘 받았습니다.");
  });

  it("phone-11 필요한 것의 수", () => {
    expect(must(dutyWords(docsLine())).say).toContain(
      "신청하려면 알려 주실 것이 두 가지, 보내 주실 서류가 두 가지 있습니다. 하나씩 말씀드리겠습니다.",
    );
    expect(must(dutyWords(docsLine({ docs: [] }))).say).toContain("신청하려면 알려 주실 것이 두 가지 있습니다. 하나씩 말씀드리겠습니다.");
    expect(must(dutyWords(docsLine({ answers: [] }))).say).toContain("신청하려면 보내 주실 서류가 두 가지 있습니다. 하나씩 말씀드리겠습니다.");
  });

  it("phone-12 부탁할 것은 짧은 이름과 전화 말투다", () => {
    expect(must(dutyWords(docsLine())).needs).toEqual([
      { name: "지난해 수출 금액", say: "지난해 수출한 금액이 얼마인가요? 달러로 말씀해 주셔도 됩니다." },
      { name: "직원 수", say: "지금 직원이 몇 명인가요?" },
      { name: "사업자등록증명", say: "홈택스에서 「사업자등록증명」을 받아 보내 주시면 됩니다." },
      { name: "4대 보험 가입자 명부", say: "4대 보험 가입자 명부를 보내 주세요." },
    ]);
  });

  it("phone-13 부탁 전화 끝말", () => {
    const recap = "전화를 끊고 나서 카톡으로 다시 정리해 보내 드리겠습니다.";
    expect(must(dutyWords(docsLine())).end).toBe(
      `사업자등록증명, 4대 보험 가입자 명부를 12월 30일까지 보내 주세요. 여쭤본 것은 지금 말씀해 주셔도 됩니다. ${recap}`,
    );
    expect(must(dutyWords(docsLine({ answers: [] }))).end).toBe(`사업자등록증명, 4대 보험 가입자 명부를 12월 30일까지 보내 주세요. ${recap}`);
    expect(must(dutyWords(docsLine({ docs: [] }))).end).toBe(`여쭤본 것은 지금 말씀해 주시거나 12월 30일까지 알려 주세요. ${recap}`);
  });

  it("phone-14 안내 전화는 신청할지 먼저 묻는다", () => {
    expect(must(dutyWords(guideLine())).end).toMatch(/^신청하시겠어요\? 신청하신다면 사업자등록증명/);
    expect(must(dutyWords(docsLine())).end).not.toContain("신청하시겠어요");
  });

  it("phone-15 인터뷰를 잡는 전화", () => {
    const made = must(dutyWords(meetLine()));
    expect(made.say[1]).toBe("받을 수 있는 지원을 찾으려고 회사 사정을 여쭙겠습니다.");
    expect(made.needs).toEqual([]);
  });

  it("phone-16 인터뷰를 잡는 전화의 끝말", () => {
    expect(must(dutyWords(meetLine())).end).toBe("10분쯤 걸립니다. 지금 괜찮으세요? 어려우시면 12월 30일에 다시 전화드리겠습니다.");
  });

  it("phone-17 인터뷰 전화", () => {
    const made = must(dutyWords(interviewLine()));
    expect(made.say).toEqual(["대표님, 안녕하세요. WEDLY 담당자입니다. 기업상태표 인터뷰를 하려고 전화드렸습니다.", "회사 사정을 하나씩 여쭙겠습니다."]);
    expect(made.needs).toEqual([]);
    expect(made.end).toBe("10분쯤 걸립니다. 지금 괜찮으세요?");
    const greet = must(dutyWords(interviewLine({ ...INTERVIEW, greet: true })));
    expect(greet.say[0]).toBe(
      "대표님, 안녕하세요. 앞으로 대표님 회사를 맡을 WEDLY 담당자입니다. 받을 수 있는 지원을 찾으려고 전화드렸습니다.",
    );
  });

  it("phone-18 융자 약정", () => {
    const made = must(step("promise", LOAN));
    expect(made.say).toEqual([
      "대표님, 안녕하세요. 축하드립니다. 운전자금 융자에 선정되셨습니다.",
      "이제 은행에 가서 약정서에 서명하셔야 합니다. 공고에는 「발표 뒤 5일 안에 은행과 약정」이라고 적혀 있습니다.",
    ]);
    expect(made.needs.map((n) => n.name)).toEqual(["은행에 갈 날", "가져가실 것"]);
    expect(made.end).toBe("전화를 끊고 나서 카톡으로 다시 정리해 보내 드리겠습니다.");
  });

  it("phone-19 채용 유지", () => {
    const made = must(step("promise", { promiseText: "6개월 이상 고용 유지" }));
    expect(made.say[0]).toBe("대표님, 안녕하세요. 축하드립니다. 청년 채용 지원금에 선정되셨습니다.");
    expect(made.say[1]).toContain("「6개월 이상 고용 유지」라고 적혀 있습니다.");
    expect(made.needs.map((n) => n.name)).toEqual(["월급 보내기", "그만둘 때 알리기"]);
  });

  it("phone-20 협약", () => {
    const made = must(step("promise", GRANT));
    expect(made.say[0]).toBe("대표님, 안녕하세요. 축하드립니다. 수출 바우처에 선정되셨습니다.");
    expect(made.needs.map((n) => n.name)).toEqual(["협약서에 서명하기", "서명한 뒤에 돈 쓰기", "계산서와 사진 보내기"]);
  });

  it("phone-21 신청 본인 확인", () => {
    const made = must(step("send", GRANT));
    expect(made.say).toEqual([
      "대표님, 안녕하세요. 지금 수출 바우처 신청서를 냅니다.",
      "휴대폰으로 본인 확인이 갑니다. 대표님이 직접 눌러 주셔야 신청됩니다.",
    ]);
    expect(made.needs.map((n) => n.name)).toEqual(["본인 확인 누르기"]);
  });

  it("phone-22 심사 대기", () => {
    const made = must(step("wait", GRANT));
    expect(made.say[0]).toBe("대표님, 안녕하세요. 수출 바우처 신청을 마쳤습니다.");
    expect(made.say[1]).toBe("결과는 1월 20일에 나옵니다. 그때까지 부탁드릴 것을 말씀드리겠습니다.");
    expect(made.needs.map((n) => n.name)).toEqual(["기관 전화 받기", "서류 요청 알리기"]);
  });

  it("phone-23 입금 확인", () => {
    const made = must(step("cash"));
    expect(made.say).toEqual(["대표님, 안녕하세요. 오늘 청년 채용 지원금이 들어오는 날이라 전화드렸습니다.", "회사 통장을 보시고 알려 주세요."]);
    expect(made.needs.map((n) => n.name)).toEqual(["들어왔는지", "들어온 금액"]);
    expect(made.end).toBe("통장 화면을 찍어 카톡으로 보내 주세요. 전화를 끊고 나서 카톡으로 다시 정리해 보내 드리겠습니다.");
  });

  it("phone-24 성공보수", () => {
    const made = must(step("fee", { fee: { rate: 8, amount: 576000, received: 7200000 } }));
    expect(made.say).toEqual([
      "대표님, 안녕하세요. 청년 채용 지원금을 받으신 것을 축하드립니다.",
      "계약서에 적힌 성공보수를 안내해 드리려고 전화드렸습니다.",
    ]);
    expect(made.needs).toEqual([
      { name: "보내실 금액", say: "받으신 720만 원의 8%인 576,000원입니다." },
      { name: "보내실 곳과 기한", say: "청구서에 적힌 계좌로 일주일 안에 보내 주세요." },
    ]);
    expect(made.end).toBe("전화를 끊고 나서 카톡으로 청구서와 함께 정리해 보내 드리겠습니다.");
  });

  it("phone-25 탈락 알림", () => {
    expect(lostWords(LOST, NEXT, DAYS).say).toEqual([
      "대표님, 디지털 전환 지원 결과가 나왔습니다. 아쉽게도 이번에는 선정되지 않았습니다.",
      "다음으로 시설 개선 지원금을 준비하겠습니다. 받을 수 있는 돈은 최대 1,500만 원입니다. 신청은 1월 30일에 끝납니다.",
      "내일 다시 전화드려서 필요한 서류를 하나씩 말씀드리겠습니다. 전화를 끊고 나서 카톡으로 다시 정리해 보내 드리겠습니다.",
    ]);
    // 다음 근무일이 바로 다음 날이 아니면 「내일」이라고 하지 않는다.
    expect(lostWords(LOST, NEXT, { ...DAYS, today: "2026-12-31", tomorrow: "2027-01-04" }).say[2]).toContain("1월 4일에 다시 전화드려서");
  });
});

describe("카카오톡 글(계약 kakao)", () => {
  const asked = () => must(dutyWords(docsLine()));
  const outcome = (made: DutyLine, id: DutyOutcomeId, date?: string) => dutyWords(made, { outcome: id, date });

  it("kakao-16 부탁 정리 글 머리", () => {
    expect(asked().talk.after).toContain(`${HELLO}방금 통화로 말씀드린 「청년 채용 지원금」 신청 준비를 정리해 드려요.`);
  });
  it("kakao-17 알아 두실 것", () => {
    expect(asked().talk.after).toContain("◆ 알아 두실 것\n• 받을 수 있는 돈: 최대 720만 원\n• 신청 마감: 1월 5일(화)");
    expect(after(dutyWords(docsLine({ pays: "loan" })))).toContain("• 빌릴 수 있는 돈: 최대 720만 원");
  });
  it("kakao-18 답해 주실 것", () => {
    expect(asked().talk.after).toContain(
      "◆ 답해 주실 것\n1. 지난해 수출한 금액이 얼마인가요?\n   달러로 말씀해 주셔도 돼요.\n2. 지금 직원이 몇 명인가요?",
    );
  });
  it("kakao-19 보내 주실 서류", () => {
    expect(asked().talk.after).toContain(
      "◆ 보내 주실 서류\n1. 사업자등록증명\n   홈택스에서 「사업자등록증명」을 받아 보내 주시면 돼요.\n2. 4대 보험 가입자 명부",
    );
  });
  it("kakao-20 보낼 기한", () => {
    expect(asked().talk.after).toContain("12월 30일(수)까지 이 카톡방에 보내 주세요.\n답은 글로, 서류는 파일이나 사진으로 보내시면 돼요.");
    expect(after(dutyWords(docsLine({ answers: [] })))).toContain("12월 30일(수)까지 이 카톡방에 보내 주세요.\n파일이나 사진으로 보내시면 돼요.");
  });
  it("kakao-21 다음으로 신청할 수 있는 지원", () => {
    expect(after(dutyWords(guideLine({ others: OTHERS })))).toContain(
      "◆ 다음으로 신청할 수 있는 지원\n• 수출 바우처: 최대 3,000만 원, 1월 15일(금)까지\n• 디지털 전환 지원: 최대 2,000만 원, 1월 22일(금)까지",
    );
    expect(asked().talk.after).not.toContain("다음으로 신청할 수 있는 지원");
  });
  it("kakao-22 부탁 정리 글 끝", () => {
    expect(asked().talk.after).toMatch(/받으면 저희가 확인하고 신청서를 준비할게요\.\n감사합니다\.$/);
  });
  it("kakao-23 부탁 전화를 안 받을 때", () => {
    expect(asked().talk.missed).toContain("「청년 채용 지원금」 신청 일로 전화드렸는데 연결되지 않아 카톡 남겨요.");
    expect(asked().talk.missed).toContain(
      "• 받을 수 있는 돈: 최대 720만 원\n• 신청 마감: 1월 5일(화)\n• 여쭤볼 것: 지난해 수출 금액, 직원 수\n• 부탁드릴 서류: 사업자등록증명, 4대 보험 가입자 명부",
    );
    expect(must(dutyWords(docsLine({ owedOn: "2026-12-23" }))).talk.missed).toContain(
      "12월 23일(수)까지 부탁드린 「청년 채용 지원금」 서류 일로 전화드렸는데",
    );
  });
  it("kakao-24 안 받을 때 글의 공통 틀", () => {
    expect(asked().talk.missed).toBe(
      `${HELLO}「청년 채용 지원금」 신청 일로 전화드렸는데 연결되지 않아 카톡 남겨요.\n\n◆ 통화로 말씀드릴 것\n• 받을 수 있는 돈: 최대 720만 원\n• 신청 마감: 1월 5일(화)\n• 여쭤볼 것: 지난해 수출 금액, 직원 수\n• 부탁드릴 서류: 사업자등록증명, 4대 보험 가입자 명부\n\n${MISS_END}`,
    );
  });
  it("kakao-25 생각해 보겠다고 함", () => {
    expect(after(outcome(guideLine(), "think"))).toBe(
      `${HELLO}방금 통화로 말씀드린 「청년 채용 지원금」을 정리해 드려요.\n읽어 보시고 정해 주세요.\n\n◆ 알아 두실 것\n• 받을 수 있는 돈: 최대 720만 원\n• 신청 마감: 1월 5일(화)\n\n◆ 신청하시면 필요한 것\n1. 지난해 수출 금액\n2. 직원 수\n3. 사업자등록증명\n4. 4대 보험 가입자 명부\n\n1월 4일(월)에 다시 전화드릴게요.\n그 전에 정하시면 이 카톡방에 「신청할게요」라고 남겨 주세요.\n감사합니다.`,
    );
  });
  it("kakao-26 안 하기로 함", () => {
    expect(after(outcome(guideLine({ others: OTHERS }), "no"))).toBe(
      `${HELLO}방금 통화로 말씀하신 것을 정리해 드려요.\n이번에는 「청년 채용 지원금」을 신청하지 않기로 하셨어요.\n\n신청은 1월 5일(화)에 끝나요.\n그 전에 마음이 바뀌시면 이 카톡방에 남겨 주세요.\n\n◆ 다음 연락\n• 12월 29일(화)에 「수출 바우처」 일로 전화드릴게요.\n\n감사합니다.`,
    );
  });
  it("kakao-27 신청하기로 하면 부탁 정리 글 그대로다", () => {
    expect(after(outcome(guideLine(), "go"))).toBe(after(dutyWords(guideLine())));
    expect(after(outcome(guideLine(), "missed"))).toBe(after(dutyWords(guideLine())));
  });
  it("kakao-28 지금 인터뷰하면 정리 글이 없다", () => {
    const made = must(outcome(meetLine(), "interview_now"));
    expect(made.talk.after).toBeNull();
    expect(made.say).toEqual(["대표님, 시간 내 주셔서 고맙습니다. 바로 시작하겠습니다.", "회사 사정을 하나씩 여쭙겠습니다."]);
    expect(made.needs).toEqual([]);
  });
  it("kakao-29 지금은 안 하기로 함", () => {
    const talk = after(outcome(meetLine(), "interview_no"));
    expect(talk).toContain("지금은 진행하지 않기로 하셨어요.");
    expect(talk).toContain("◆ 다음 연락\n• 1월 8일(금)에 안부 전화드릴게요.");
    expect(talk).toContain("그 전에 지원이 필요하시면 이 카톡방에 남겨 주세요.");
  });
  it("kakao-30 인터뷰 날짜를 잡음", () => {
    expect(after(outcome(meetLine(), "interview_later", "2027-01-07"))).toBe(
      `${HELLO}방금 통화로 정한 약속을 정리해 드려요.\n\n◆ 약속한 날\n• 1월 7일(목)에 전화드려 회사 사정을 여쭤볼게요.\n• 10분쯤 걸려요.\n\n날짜를 바꾸고 싶으시면 이 카톡방에 남겨 주세요.\n감사합니다.`,
    );
  });
  it("kakao-31 인터뷰를 잡으려는데 안 받을 때", () => {
    const missed = must(dutyWords(meetLine())).talk.missed;
    expect(missed).toContain("받을 수 있는 지원을 찾으려고 전화드렸는데 연결되지 않아 카톡 남겨요.");
    expect(missed).toContain("◆ 통화 안내\n• 여쭤볼 것: 회사 사정\n• 걸리는 시간: 10분쯤");
  });
  const THANKS = `${HELLO}방금 통화로 회사 이야기를 자세히 들려주셔서 감사해요.\n\n◆ 앞으로 저희가 할 일\n1. 회사에 맞는 지원 찾기\n2. 강사에게 의견을 물어 신청할 차례 정하기\n\n정리되면 저희가 먼저 전화드릴게요.\n감사합니다.`;
  it("kakao-32 인터뷰 뒤(빈칸이 남음) — 답해 달라고 다시 적지 않는다", () => {
    expect(after(dutyWords(interviewLine()))).toBe(THANKS);
  });
  it("kakao-33 인터뷰 뒤(빈칸 없음)", () => {
    expect(after(dutyWords(interviewLine({ ...INTERVIEW, left: 0 })))).toBe(THANKS);
  });
  it("kakao-34 인터뷰 전화를 안 받을 때", () => {
    const missed = must(dutyWords(interviewLine())).talk.missed;
    expect(missed).toContain("기업상태표 인터뷰를 하려고 전화드렸는데 연결되지 않아 카톡 남겨요.");
    expect(missed).toContain("◆ 통화 안내\n• 여쭤볼 것: 회사 사정\n• 걸리는 시간: 10분쯤");
    expect(must(dutyWords(interviewLine({ ...INTERVIEW, greet: true }))).talk.missed).toContain("앞으로 대표님 회사를 맡을 WEDLY 담당자예요.");
  });
  it("kakao-35 융자 약정 글 두 가지", () => {
    const made = must(step("promise", LOAN));
    expect(made.talk.after).toContain("◆ 하실 일\n1. 은행에 갈 날을 이 카톡방에 남기기\n2. 그날 은행에 가서 약정서에 서명하기");
    expect(made.talk.after).toContain("◆ 가져가실 것\n• 대표님 신분증\n• 회사 도장");
    expect(made.talk.after).toContain("• 발표 뒤 5일 안에 은행과 약정");
    expect(made.talk.after).toContain("5일 안에 서명해 주세요. 늦으면 선정이 취소될 수 있어요.");
    expect(made.talk.missed).toContain("• 은행에 가서 약정서에 서명할 날\n• 가져가실 것: 대표님 신분증, 회사 도장");
    expect(made.talk.missed).toContain("발표 뒤 5일 안에 은행과 약정");
  });
  it("kakao-35 서명할 기한은 공고 글에서 하나로 분명할 때만 말한다", () => {
    const after = (promiseText: string | null) => must(step("promise", { ...LOAN, promiseText })).talk.after!;
    expect(after("선정 뒤 5일 이내에 약정하지 않으면 선정을 취소")).toContain("5일 안에 서명해 주세요. 늦으면 선정이 취소돼요.");
    expect(after("발표 뒤 10 영업일 이내 약정 체결")).toContain("10영업일 안에 서명해 주세요.");
    expect(after("12월 15일 이내 서류 제출, 10일 이내 약정 체결")).toContain("10일 안에 서명해 주세요.");
    // 기한이 둘이거나, 약정과 상관없는 기한이거나, 글이 없으면 지어내지 않는다.
    for (const text of [
      "5일 이내 서류 제출, 10일 이내 약정",
      "선정 뒤 30일 이내 사업장 이전",
      "선정 뒤 1개월 이내 약정 체결, 10일 이내 서류 보완",
      "서류는 3일 이내 제출, 정해진 기한 내에 은행과 약정 체결",
      "5일 이내 결과를 알리고 약정 체결",
      "7일 이내 약정 해지 가능",
      // 날짜는 기한이 아니다.
      "12월 15일 이내 약정 체결",
      "2027.1.15일 이내 약정 체결",
      "은행과 약정",
      null,
    ]) {
      expect(after(text)).not.toContain("안에 서명해 주세요");
    }
  });
  it("kakao-36 채용 유지 글 두 가지", () => {
    const made = must(step("promise", { promiseText: "6개월 이상 고용 유지" }));
    expect(made.talk.after).toContain("◆ 지켜 주실 것\n1. 새로 뽑은 직원이");
    expect(made.talk.after).toContain("2. 월급을 달마다 정해진 날에 회사 통장에서 보내기\n3. 직원이 그만두겠다고 하면 저희에게 먼저 알리기");
    expect(made.talk.after).toContain("6개월 이상 고용 유지");
    expect(made.talk.after).toContain("지원금을 받지 못해요.");
    expect(made.talk.after).toContain("저희가 지원금을 신청할게요.");
    expect(made.talk.after).toContain("회사가 6개월 안에 그 직원을 내보내면 지원금을 받지 못해요.\n6개월이 되면 저희가 지원금을 신청할게요.");
    expect(made.talk.missed).toContain("월급을 달마다 정해진 날에 보내는 것");
  });
  it("kakao-36 일해야 하는 기간은 공고 글에서 하나로 분명할 때만 말한다", () => {
    const after = (promiseText: string | null) => must(step("promise", { promiseText })).talk.after!;
    for (const text of [
      "6개월 이상 고용 유지, 12개월까지 추가 지원",
      "1년 고용 유지, 6개월 뒤 신청",
      "채용 뒤 3개월 안에 신청",
      "최근 3개월 고용보험 가입 이력이 없는 청년 채용",
      "채용 3개월 전 고용조정 없는 기업",
      "3개월마다 고용 유지 확인",
      "최대 12개월 고용 장려금 지원",
      "12개월 고용 장려금 지원",
      "6개월 이상 근무한 직원 대상",
      "신청 전 6개월 이상 고용 유지",
      "지난해부터 직전 6개월 동안 고용 유지",
      "6개월 이상 고용 유지한 기업",
      "직원을 6개월 이상 유지한 기업",
      "직원을 6개월 이상 유지했던 기업",
      null,
    ]) {
      expect(after(text)).toContain("회사가 정해진 기간 안에 그 직원을 내보내면 지원금을 받지 못해요.\n기간이 차면 저희가 지원금을 신청할게요.");
    }
  });
  it("kakao-36 일해야 하는 기간을 적는 여러 꼴을 알아듣는다", () => {
    const after = (promiseText: string) => must(step("promise", { promiseText })).talk.after!;
    for (const text of ["채용한 뒤 6개월 유지", "정규직으로 6개월 이상 계속 고용", "채용 후 6개월간 고용 유지", "6개월 이상 정규직 고용", "6개월 이상 고용 유지한다"]) {
      expect(after(text)).toContain("회사가 6개월 안에 그 직원을 내보내면 지원금을 받지 못해요.");
    }
  });
  it("kakao-37 협약 글 두 가지", () => {
    const made = must(step("promise", GRANT));
    expect(made.talk.after).toContain("1. 기관 화면에서 협약서에 서명하기\n2. ");
    expect(made.talk.after).toContain("3. 끝나면 계산서와 사진을 이 카톡방에 보내기");
    expect(made.talk.after).toContain("서명하기 전에 쓴 돈은 지원받지 못해요.");
    expect(made.talk.after).toContain("「서명했어요」라고 남겨 주세요.");
    expect(made.talk.missed).toContain("• 서명하기 전에 쓴 돈은 지원받지 못하는 것");
  });
  it("kakao-38 신청 본인 확인 글 두 가지", () => {
    const made = must(step("send", GRANT));
    expect(made.talk.after).toContain("◆ 하실 일\n1. 휴대폰으로 온 본인 확인 열기\n2. 「확인」 누르기");
    expect(made.talk.after).toContain("「눌렀어요」라고 남겨 주세요.");
    expect(made.talk.missed).toContain("• 신청 마감: 1월 5일(화)");
  });
  it("kakao-39 심사 대기 글 두 가지", () => {
    const made = must(step("wait", GRANT));
    expect(made.talk.after).toContain("• 결과 발표: 1월 20일(수)");
    expect(made.talk.after).toContain("1. 기관에서 전화가 오면 꼭 받기\n2. 기관이 서류를 더 달라고 하면 어떤 서류인지 저희에게 바로 알리기");
    expect(made.talk.missed).toContain("「수출 바우처」 신청을 마쳐서 전화드렸는데");
  });
  it("kakao-40 입금 확인 글 두 가지", () => {
    const made = must(step("cash"));
    expect(made.talk.after).toContain("1. 회사 통장에서 들어온 날과 금액이 보이는 화면");
    expect(made.talk.after).toContain("「아직이에요」라고 남겨 주세요.");
    expect(made.talk.missed).toContain("• 지원금이 회사 통장에 들어왔는지\n• 들어온 금액");
  });
  it("kakao-41 성공보수 글 두 가지", () => {
    const made = must(step("fee", { fee: { rate: 8, amount: 576000, received: 7200000 } }));
    expect(made.talk.after).toContain(
      "• 금액: 576,000원(받으신 720만 원의 8%)\n• 보내실 곳: 청구서에 적힌 계좌\n• 기한: 청구서를 받은 날부터 일주일",
    );
    expect(made.talk.after).toContain("「보냈어요」라고 남겨 주세요.");
    expect(made.talk.missed).toContain("• 금액: 576,000원(받으신 720만 원의 8%)\n• 보내실 곳과 기한");
  });
  it("kakao-42 탈락 정리 글", () => {
    expect(lostWords(LOST, NEXT, DAYS).talk.after).toBe(
      `${HELLO}방금 통화로 말씀드린 「디지털 전환 지원」 결과를 정리해 드려요.\n아쉽게도 이번에는 선정되지 않았어요.\n\n◆ 다음으로 준비할 지원\n• 이름: 시설 개선 지원금\n• 받을 수 있는 돈: 최대 1,500만 원\n• 신청 마감: 1월 30일(토)\n\n내일 전화로 필요한 서류를 하나씩 말씀드릴게요.\n감사합니다.`,
    );
  });
  it("kakao-43 탈락 안 받을 때 글", () => {
    expect(lostWords(LOST, NEXT, DAYS).talk.missed).toBe(
      `${HELLO}「디지털 전환 지원」 심사 결과가 나와서 전화드렸는데 연결되지 않아 카톡 남겨요.\n\n◆ 통화로 말씀드릴 것\n• 심사 결과\n• 다음으로 준비할 지원: 시설 개선 지원금(최대 1,500만 원)\n\n${MISS_END}`,
    );
  });
});

describe("미리 받을 공통 서류와 대표님이 직접 하실 일(2026-12-29 대표님 요청)", () => {
  const TAX = doc({ key: "taxNat", name: "국세 완납증명서", source: "홈택스", tell: "홈택스에서 받아 보내 주시면 돼요." });
  const INS = doc({ key: "insList", name: "4대보험 가입자 명부" });
  const papers = [TAX, INS];
  const commonLine = (names = papers) =>
    line("basics", {
      bucketKey: null,
      policyTitle: null,
      reason: "common_docs",
      asks: names.map(({ key, name }) => ({ factKey: commonAskKey(key), label: "", doc: name, ask: "", policyCount: 1, got: false })),
      brief: brief({ policy: null, papers }),
    });

  it("첫 인사와 인터뷰 전화에서 서류 이름을 모두 부르고, 카톡 글에는 받는 법까지 적는다", () => {
    for (const make of [meetLine, interviewLine]) {
      const { say, needs, talk } = must(dutyWords(make(INTERVIEW, { brief: brief({ policy: null, interview: INTERVIEW, papers }) })));
      expect(say).toContain("지원을 신청할 때마다 내는 서류 두 가지도 미리 부탁드리겠습니다. 국세 완납증명서, 4대보험 가입자 명부입니다.");
      // 서류는 문장으로 부탁한다. 번호 목록은 여쭤볼 것만 센다.
      expect(needs.map(({ name }) => name)).not.toContain("국세 완납증명서");
      expect(talk.after).toContain("◆ 미리 보내 주실 서류\n1. 국세 완납증명서\n   홈택스에서 받아 보내 주시면 돼요.\n2. 4대보험 가입자 명부");
      expect(talk.missed).toContain("• 미리 부탁드릴 서류: 국세 완납증명서, 4대보험 가입자 명부");
    }
  });

  it("부탁할 공통 서류가 없으면 서류 이야기를 꺼내지 않는다", () => {
    const { say, talk } = must(dutyWords(meetLine()));
    expect([...say, talk.after, talk.missed].join("\n")).not.toContain("서류");
  });

  it("공통 서류만 남은 줄은 지원을 찾는 전화가 아니라 신청을 준비하는 전화다", () => {
    const { say, needs, end, talk } = must(dutyWords(commonLine()));
    expect(say).toEqual(["대표님, 안녕하세요. 지원을 신청할 때마다 내는 서류를 미리 받으려고 전화드렸습니다.", "신청을 빨리 시작하려면 보내 주실 서류가 두 가지 있습니다. 하나씩 말씀드리겠습니다."]);
    expect(needs.map(({ name }) => name)).toEqual(["국세 완납증명서", "4대보험 가입자 명부"]);
    expect(end).toContain("국세 완납증명서, 4대보험 가입자 명부를 12월 30일까지 보내 주세요.");
    expect(talk.after).toContain("미리 받아 두면 지원이 정해졌을 때 바로 신청을 준비할 수 있어요.");
  });

  it("정책 서류를 부탁할 때 대표님이 직접 하실 일을 — 말로는 먼저 하실 것만, 글로는 모두 적는다", () => {
    const { say, talk } = must(dutyWords(docsLine({ signs: ["개인정보 동의서"] })));
    expect(say).toContain(
      "신청하시면 대표님이 직접 하실 일이 여섯 가지입니다. 신청하기 전에 하실 일은 신청 사이트에 로그인할 회사 인증서 준비하기, 개인정보 동의서에 서명하기입니다. 나머지는 카톡에 차례대로 적어 보내 드리겠습니다.",
    );
    expect(talk.after).toContain("◆ 대표님이 직접 하실 일\n1. 신청하기 전: 신청 사이트에 로그인할 회사 인증서 준비하기\n2. 신청하기 전: 개인정보 동의서에 서명하기\n3. 신청서를 내는 날: 휴대폰으로 온 본인 확인 누르기");
    expect(talk.after).toContain("6. 돈이 들어오는 날: 회사 통장에서 들어온 금액 확인하기");
  });
});

describe("지금까지 나눈 이야기(계약 state)", () => {
  const review = () => line("review", { brief: brief() });
  const received = () => line("received", { brief: brief() });

  it("state-14 안내 · 안부 통화", () => {
    expect(talkedOf(guideLine(), { outcome: "go" })).toMatchObject({
      customerKey: "c1",
      how: "phone",
      text: "「청년 채용 지원금」을 안내했습니다. 결과는 「신청하기로 함」입니다.",
    });
    expect(talkedOf(line("check_in"), { outcome: "think" })!.text).toBe("안부를 묻고 다음 일을 정했습니다.");
  });
  it("state-15 심사 · 입금 확인 통화", () => {
    expect(talkedOf(received(), { outcome: "paid" })).toMatchObject({
      how: "phone",
      text: "「청년 채용 지원금」 일로 통화했습니다. 결과는 「들어옴」입니다.",
    });
    expect(talkedOf(review(), { outcome: "lost" })!.text).toBe("「청년 채용 지원금」 일로 통화했습니다. 결과는 「떨어짐」입니다.");
    // 기관 화면만 본 날은 이야기한 날이 아니다.
    for (const id of ["won", "waiting"] as const) expect(talkedOf(review(), { outcome: id })).toBeNull();
    // 결과를 고르지 않으면 적을 것이 없다.
    expect(talkedOf(review(), {})).toBeNull();
  });
  it("state-16 인터뷰 — 남은 칸이 있어도 마친 것으로 적는다", () => {
    for (const left of [0, 3]) {
      expect(talkedOf(interviewLine({ ...INTERVIEW, left }), {})).toEqual({
        customerKey: "c1",
        how: "phone",
        text: "기업상태표 인터뷰를 마쳤습니다.",
        promise: null,
      });
    }
  });
  it("state-17 서류 받기 기록은 카톡이다", () => {
    expect(talkedOf(docsLine(), { outcome: "asked_again" })).toMatchObject({
      how: "talk",
      text: "「청년 채용 지원금」에 필요한 것을 다시 부탁했습니다.",
    });
    expect(talkedOf(docsLine(), { outcome: "got_all" })).toMatchObject({
      how: "talk",
      text: "「청년 채용 지원금」에 필요한 것을 모두 확인했습니다.",
    });
  });
  it("state-18 안 받은 전화는 적지 않는다", () => {
    for (const made of [guideLine(), docsLine(), meetLine(), interviewLine()]) expect(talkedOf(made, { outcome: "missed" })).toBeNull();
  });
  it("state-19 통화에서 바뀐 약속", () => {
    expect(talkedOf(guideLine(), { outcome: "go" })!.promise).toBe("12월 30일(수)까지 답과 서류 보내기");
    expect(talkedOf(guideLine(), { outcome: "think" })!.promise).toBe("1월 4일(월) 생각해 봤는지 전화하기");
    expect(talkedOf(guideLine(), { outcome: "callback", date: "2027-01-07" })!.promise).toBe("1월 7일(목) 다시 전화하기");
    expect(talkedOf(guideLine(), { outcome: "callback", date: "2027-01-07", time: "14:00" })!.promise).toBe("1월 7일(목) 14:00 다시 전화하기");
    expect(talkedOf(meetLine(), { outcome: "interview_later", date: "2027-01-07" })!.promise).toBe("1월 7일(목) 기업상태표 인터뷰 하기");
  });
  it("state-20 확인 · 인터뷰를 마치면 옛 약속을 지운다", () => {
    expect(talkedOf(received(), { outcome: "unpaid" })!.promise).toBeNull();
    expect(talkedOf(docsLine(), { outcome: "got_all" })!.promise).toBeNull();
    expect(talkedOf(docsLine(), { outcome: "asked_again" })!.promise).toBe("12월 30일(수)까지 답과 서류 보내기");
    // 다음 정책이 있으면 그 정책을 안내하는 날이 새 약속이다.
    expect(talkedOf(guideLine(), { outcome: "no" })!.promise).toBeNull();
    expect(talkedOf(guideLine({ others: OTHERS }), { outcome: "no" })!.promise).toBe("12월 29일(화) 수출 바우처 안내하기");
  });
});

describe("결과 카드", () => {
  const ids = (made: DutyLine) => outcomeCards(made).map((c) => c.id);
  const notes = (made: DutyLine) => outcomeCards(made).map((c) => c.note);

  it("안내 · 답 묻기는 다섯이고 설명은 글자 그대로다", () => {
    expect(outcomeCards(guideLine({ others: OTHERS }))).toEqual([
      { id: "go", title: "신청하기로 함", note: "신청에 필요한 답과 서류를 받을 일이 바로 이어집니다." },
      { id: "think", title: "생각해 보겠다고 함", note: "1월 4일에 다시 전화할 일로 넣습니다." },
      { id: "missed", title: "전화를 안 받음", note: "내일 다시 전화할 일로 넣습니다." },
      { id: "no", title: "이번에는 안 하기로 함", note: "12월 29일에 「수출 바우처」를 안내할 일로 넣습니다." },
      { id: "callback", title: "다시 걸어 달라고 함", note: "고객이 정한 날에 다시 전화할 일로 넣습니다." },
    ]);
    expect(notes(guideLine())[3]).toBe("이 정책을 끝냅니다.");
    for (const kind of ["first_guide", "answer", "next_chance", "promise", "check_in"]) expect(ids(line(kind))).toEqual(ids(guideLine()));
  });
  it("정책 없는 약속 · 안부와 날짜 정하기", () => {
    for (const kind of ["promise", "check_in"]) expect(ids(line(kind, { brief: brief({ policy: null }) }))).toEqual(["done", "callback", "missed"]);
    expect(outcomeCards(line("promise", { reason: "promised_work", brief: brief({ policy: null }) }))[0]).toMatchObject({ id: "done", title: "약속한 일을 마침" });
    expect(outcomeCards(line("check_in", { brief: brief({ policy: null }) }))[0]).toMatchObject({ id: "done", title: "안부 통화를 마침" });
    expect(talkedOf(line("promise", { reason: "promised_work", brief: brief({ policy: null }) }), { outcome: "done" })).toMatchObject({
      how: "phone",
      text: "약속한 일로 통화했습니다. 결과는 「약속한 일을 마침」입니다.",
      promise: null,
    });
    expect(talkedOf(line("check_in", { brief: brief({ policy: null }) }), { outcome: "done" })).toMatchObject({
      how: "phone",
      text: "안부 통화를 마쳤습니다.",
      promise: null,
    });
    expect(ids(line("set_date"))).toEqual(["callback", "missed"]);
  });
  it("인터뷰 잡기 · 인터뷰 · 서류", () => {
    expect(ids(meetLine())).toEqual(["interview_now", "interview_later", "missed", "interview_no", "callback"]);
    expect(notes(meetLine())[3]).toBe("한 달 뒤에 안부 전화할 일로 넣습니다.");
    expect(ids(interviewLine())).toEqual(["interview_later", "missed", "interview_no", "callback"]);
    // 이야기가 끊긴 고객에게는 인터뷰할지부터 묻는다. 못 들은 답만 묻는 전화와, 남은 칸이 없는 줄은 그대로다.
    expect(ids(quietLine())).toEqual(ids(meetLine()));
    expect(ids(quietLine(INTERVIEW, { reason: "answers_asked" }))).toEqual(ids(interviewLine()));
    expect(ids(quietLine({ ...INTERVIEW, left: 0 }))).toEqual(ids(interviewLine()));
    for (const kind of ["docs", "basics", "fill"]) expect(ids(line(kind))).toEqual(["got_all", "asked_again", "callback", "missed"]);
    expect(notes(docsLine())[1]).toBe("12월 30일에 받았는지 확인할 일로 넣습니다.");
  });
  it("심사 · 입금 · 성공보수", () => {
    const at = (pays: PolicyBrief["pays"]) => line("review", { brief: brief({ policy: policy({ pays }) }) });
    expect(outcomeCards(at("grant"))).toEqual([
      { id: "won", title: "선정됨", note: "협약서에 서명하는 일이 바로 이어집니다." },
      { id: "lost", title: "떨어짐", note: "내일 다음 정책을 안내할 일로 넣습니다." },
      { id: "waiting", title: "아직 발표 전", note: "내일 다시 확인할 일로 넣습니다." },
    ]);
    expect(notes(at("loan"))[0]).toBe("약정을 맺는 일이 바로 이어집니다.");
    expect(notes(at("hire"))[0]).toBe("고용을 지키는 일이 바로 이어집니다.");
    expect(outcomeCards(line("received")).map((c) => [c.title, c.note])).toEqual([
      ["들어옴", "성공보수를 청구할 일이 바로 생깁니다."],
      ["아직 안 들어옴", "내일 다시 확인할 일로 넣습니다."],
    ]);
    expect(outcomeCards(line("invoice")).map((c) => c.title)).toEqual(["청구서를 보냄", "이미 입금됨"]);
    expect(outcomeCards(line("invoice"))[1]).toEqual({ id: "paid", title: "이미 입금됨", note: "이 정책을 끝내고 다음 정책을 준비합니다." });
    expect(outcomeCards(line("paid"))[0]).toEqual({ id: "paid", title: "성공보수가 들어옴", note: "이 정책을 끝내고 다음 정책을 준비합니다." });
  });
  it("청구서를 보내면 입금을 확인할 날을 알린다 — 날을 모르면 날 없이", () => {
    expect(notes(line("invoice"))[0]).toBe("입금을 확인할 일로 넣습니다.");
    expect(notes(line("invoice", { brief: brief({ paidCheckOn: "2027-01-04" }) }))[0]).toBe("1월 4일에 입금을 확인할 일로 넣습니다.");
  });
  it("신청 일은 받을 것이 남았을 때만 서류 카드를 쓴다", () => {
    const bare = brief({ policy: policy({ answers: [], docs: [HOLDERS] }) });
    expect(ids(line("apply"))).toEqual(ids(docsLine()));
    expect(ids(line("apply", { brief: bare }))).toEqual([]);
    // 방금 다 받아도 고를 카드가 사라지지 않는다.
    expect(ids(line("apply", { brief: bare, card: "docs" }))).toEqual(ids(docsLine()));
  });
  it("끊긴 고객은 안 받아도 끊긴 고객에 남는다고 알린다", () => {
    const silent = outcomeCards(line("answer", { silent: true }));
    expect(silent.map((c) => c.title)[1]).toBe("더 생각해 보겠다고 함");
    expect(silent[2]!.note).toBe("내일 다시 전화할 일로 넣습니다. 이야기할 때까지 「연락 끊긴 고객」에 남습니다.");
  });
  it("한 달 뒤의 안부 전화는 미뤄 둔 인터뷰를 다시 여쭙는다", () => {
    expect(ids(line("check_in", { reason: "promised_care", brief: brief({ policy: null }) }))).toEqual(ids(meetLine()));
  });
  it("그 밖의 일과 재료 없는 줄은 비어 있다", () => {
    for (const kind of ["owner", "contract", "proof", "link", ...NEW_DUTY_KINDS.slice(1)]) expect(ids(line(kind))).toEqual([]);
    expect(ids(line("guide", { brief: undefined }))).toEqual([]);
  });
});

describe("갈래", () => {
  it("재료가 없거나 고객에게 할 말이 없는 일은 null 이다", () => {
    expect(dutyWords(line("guide", { brief: undefined }))).toBeNull();
    for (const kind of ["ai_feedback", "coach_feedback", "merge_feedback", "owner", "call_note", "look_back", "deal", "plan", "link", "proof"]) {
      expect(dutyWords(line(kind))).toBeNull();
    }
  });

  it("심사는 탈락일 때만 알릴 말이 있다", () => {
    const at = line("review", { brief: brief({ policy: LOST, others: [{ bucketKey: "b4", ...NEXT }] }) });
    expect(dutyWords(at)).toBeNull();
    expect(dutyWords(at, { outcome: "won" })).toBeNull();
    expect(dutyWords(at, { outcome: "waiting" })).toBeNull();
    expect(dutyWords(at, { outcome: "lost" })).toEqual(lostWords(LOST, NEXT, DAYS));
  });

  it("부탁할 것이 없는 2단계와 알릴 말이 없는 단계는 null 이다", () => {
    expect(step("lacks", { answers: [], docs: [HOLDERS] })).toBeNull();
    expect(step("rules")).toBeNull();
    expect(step("form")).toBeNull();
    expect(policyStepWords({ ...stepAt(), ended: "declined" }, "send", DAYS)).toBeNull();
    expect(policyStepWords({ ...stepAt(), ended: "lost" }, "wait", DAYS)).toEqual(lostWords(stepAt(), null, DAYS));
  });

  it("신청 일은 모자란 것이 있으면 부탁, 없으면 본인 확인이다", () => {
    expect(must(dutyWords(line("apply"))).say[0]).toContain("필요한 것을 부탁드리려고");
    const ready = line("apply", { brief: brief({ policy: policy({ answers: [], docs: [HOLDERS] }) }) });
    expect(must(dutyWords(ready)).say[0]).toBe("대표님, 안녕하세요. 지금 청년 채용 지원금 신청서를 냅니다.");
  });

  it("정책이 없는 서류 일은 부탁 목록으로 말한다", () => {
    const made = must(
      dutyWords(
        line("basics", {
          brief: brief({ policy: null }),
          asks: [
            { factKey: "staff", label: "직원 수", doc: "", ask: "직원이 몇 명인가요?", policyCount: 2, got: false },
            { factKey: "biz", label: "사업자등록증명", doc: "사업자등록증명", ask: "", policyCount: 1, got: false, source: "국세청 홈택스 누리집" },
          ],
        }),
      ),
    );
    expect(made.say[0]).toBe("대표님, 안녕하세요. 받을 수 있는 지원을 찾으려고 전화드렸습니다.");
    expect(made.needs).toEqual([
      { name: "직원 수", say: "직원이 몇 명인가요?" },
      { name: "사업자등록증명", say: "사업자등록증명을 보내 주세요. 받는 곳은 국세청 홈택스 누리집입니다." },
    ]);
    expect(made.talk.after).toContain("1. 사업자등록증명\n   받는 곳: 국세청 홈택스 누리집");
  });

  it("들은 답은 부탁에서 빠지고, 다 들으면 모두 받았다고 알린다", () => {
    expect(must(dutyWords(docsLine(), { heard: ["export", "biz"] })).needs.map((n) => n.name)).toEqual(["직원 수", "4대 보험 가입자 명부"]);
    const all = must(dutyWords(docsLine(), { heard: ["export", "staff", "biz", "ins"] }));
    expect(all.needs).toEqual([]);
    expect(all.talk.after).toContain("「청년 채용 지원금」 신청에 필요한 것을 모두 받았어요.");
    // 신청 일도 통화 도중에는 본인 확인 말로 바뀌지 않는다.
    const applying = must(dutyWords(line("apply"), { heard: ["export", "staff", "biz", "ins"] }));
    expect(applying.say.join(" ")).not.toContain("신청서를 냅니다");
    expect(applying.talk.after).toContain("모두 받았어요.");
    expect(dutyWords(docsLine({ answers: [], docs: [HOLDERS] }))).toBeNull();
  });

  it("다시 부탁한 글과 다시 걸기로 한 글", () => {
    expect(after(dutyWords(docsLine(), { outcome: "asked_again" }))).toContain("「청년 채용 지원금」 신청에 필요한 것을 다시 부탁드려요.");
    expect(after(dutyWords(docsLine({ owedOn: "2026-12-23" }), { outcome: "asked_again" }))).toContain("아직 오지 않아 다시 부탁드려요.");
    expect(after(dutyWords(guideLine(), { outcome: "callback" }))).toContain("◆ 다시 전화드릴 때\n• 1월 4일(월)\n\n◆ 그날 말씀드릴 것\n• 「청년 채용 지원금」 신청");
    // kakao-45 — 고객이 정한 날과 시각이 그대로 들어간다.
    expect(after(dutyWords(meetLine(), { outcome: "callback", date: "2027-01-07", time: "14:00" }))).toBe(
      `${HELLO}방금 통화로 정한 약속을 정리해 드려요.\n\n◆ 다시 전화드릴 때\n• 1월 7일(목) 14:00\n\n◆ 그날 말씀드릴 것\n• 기업상태표 인터뷰\n\n날짜를 바꾸고 싶으시면 이 카톡방에 남겨 주세요.\n감사합니다.`,
    );
  });

  it("인터뷰에서 남은 답을 부탁하면 서류를 부탁했다고 적지 않는다", () => {
    const left = talkedOf(interviewLine(), { outcome: "asked_again" })!;
    expect(left).toEqual({
      customerKey: "c1",
      how: "phone",
      text: "기업상태표 인터뷰를 했습니다. 남은 답은 다시 확인하기로 했습니다.",
      promise: "12월 30일(수)까지 답 보내기",
    });
  });

  it("서류 일에서 다시 걸어 달라고 하면 통화한 것으로 적는다", () => {
    for (const kind of ["docs", "apply"]) {
      expect(talkedOf(line(kind), { outcome: "callback", date: "2027-01-07", time: "14:00" })).toMatchObject({
        how: "phone",
        text: "「청년 채용 지원금」 일로 통화했습니다. 결과는 「다시 걸어 달라고 함」입니다.",
        promise: "1월 7일(목) 14:00 다시 전화하기",
      });
    }
  });

  it("안내하면서 모두 들었으면 보내 달라는 약속을 남기지 않는다", () => {
    expect(talkedOf(guideLine(), { outcome: "go", heard: ["export", "staff", "biz", "ins"] })!.promise).toBeNull();
  });

  it("약속 한 줄은 날짜가 있어야 만든다", () => {
    expect(promiseSay("2027-01-07", "14:00", "다시 전화하기")).toBe("1월 7일(목) 14:00 다시 전화하기");
    expect(promiseSay("2027-01-07", "", "다시 전화하기")).toBe("1월 7일(목) 다시 전화하기");
    expect(promiseSay("", "14:00", "다시 전화하기")).toBeNull();
  });

  it("성공보수 값은 볼 수 있는 사람의 화면이 넣을 때만 말과 글에 나온다", () => {
    const invoice = line("invoice");
    expect(must(dutyWords(invoice)).talk.after).not.toContain("576,000");
    const seen = withFee(invoice, { rate: 8, fee: 576000, grant: 7200000 });
    expect(must(dutyWords(seen)).talk.after).toContain("• 금액: 576,000원(받으신 720만 원의 8%)");
    expect(invoice.brief!.policy!.fee).toBeNull();
    expect(withFee(invoice, null)).toBe(invoice);
    const none = line("invoice", { brief: undefined });
    expect(withFee(none, { rate: 8, fee: 1, grant: 1 })).toBe(none);
  });

  it("일부만 들어온 성공보수는 남은 금액만 보내 달라고 한다", () => {
    const made = must(dutyWords(withFee(line("paid"), { rate: 3, fee: 660000, grant: 20000000, paid: 600000 })));
    const all = [...made.say, made.talk.after, made.talk.missed, ...made.needs.map(({ say }) => say)].join("\n");
    expect(all).toContain("남은 금액: 6만 원(전체 66만 원 가운데 60만 원 받음)");
    expect(made.needs[0]).toEqual({ name: "남은 금액", say: "전체 66만 원 가운데 60만 원을 받았고, 남은 금액은 6만 원입니다." });
    expect(all).not.toContain("• 금액: 66만 원");
    expect(all).not.toContain("축하");
    // 전체 금액을 모르면 남은 금액을 지어내지 않는다.
    const unknown = must(dutyWords(withFee(line("paid"), { rate: 3, fee: null, grant: null, paid: 600000 })));
    expect(unknown.talk.after).toContain("보내 주신 60만 원은 잘 받았어요");
    expect(unknown.talk.after).toContain("남은 금액: 청구서 금액에서 보내 주신 금액을 뺀 나머지");
    expect(unknown.talk.after).not.toContain("3%");
    // 금액을 볼 수 없는 사람의 화면에는 일부만 들어왔다는 표시만 온다. 그래도 전체를 다시 보내 달라고 하지 않는다.
    const hidden = must(dutyWords(line("paid", { facts: { partial: 1 } })));
    const said = [...hidden.say, hidden.talk.after, hidden.talk.missed, ...hidden.needs.map(({ say }) => say)].join("\n");
    expect(said).toContain("보내 주신 금액은 잘 받았어요");
    expect(said).toContain("남은 금액: 청구서 금액에서 보내 주신 금액을 뺀 나머지");
    expect(said).not.toContain("축하");
    expect(said).not.toMatch(/\d+만 원/);
    // 아직 하나도 안 들어왔으면 지금과 같다.
    const none = { rate: 3, fee: 660000, grant: 20000000 };
    expect(dutyWords(withFee(line("paid"), { ...none, paid: null }))).toEqual(dutyWords(withFee(line("paid"), none)));
  });

  it("끊긴 고객은 어느 일이든 사과부터 한다", () => {
    const silent = (kind: string, over: Partial<DutyLine> = {}) => must(dutyWords(line(kind, { silent: true, ...over }))).say[0];
    expect(silent("check_in", { facts: { lastOn: "2026-12-18" } })).toBe(
      "대표님, 안녕하세요. 연락이 늦어 죄송합니다. 12월 18일에 말씀드린 청년 채용 지원금으로 전화드렸습니다.",
    );
    expect(silent("docs")).toMatch(/^대표님, 안녕하세요\. 연락이 늦어 죄송합니다\./);
    expect(silent("set_date", { facts: { what: "방문" } })).toContain("연락이 늦어 죄송합니다.");
    expect(must(dutyWords(meetLine(INTERVIEW, { silent: true }))).say[0]).toContain("인사가 늦어 죄송합니다.");
  });

  it("지난 통화에서 미루자고 하셨으면 그 말을 옮겨 첫마디를 연다", () => {
    const first = (text: string, on = "2026-12-18") => must(dutyWords(quietLine(), { said: { on, text } })).say[0];
    expect(first("연말에 일이 많아 인터뷰를 미루고 싶다고 했습니다.")).toBe(
      "대표님, 안녕하세요. WEDLY 담당자입니다. 지난 12월 18일에 연말에 일이 많아 인터뷰를 미루고 싶다고 하셔서 오늘 다시 전화드렸습니다.",
    );
    expect(first("다음 달에 다시 통화하자고 함")).toContain("지난 12월 18일에 다음 달에 다시 통화하자고 하셔서 오늘 다시 전화드렸습니다.");
  });

  it("지난 이야기가 미룬 까닭인지 모르면 날짜만 말한다", () => {
    const plain = "대표님, 안녕하세요. WEDLY 담당자입니다. 12월 18일에 말씀 나눈 뒤 오늘 다시 전화드렸습니다.";
    const first = (text: string, on = "2026-12-18") => must(dutyWords(quietLine(), { said: { on, text } })).say[0];
    expect(first("직원이 3명이라고 했습니다.")).toBe(plain);
    expect(first("직원이 3명이라고 했습니다. 나중에 다시 전화해 달라고 했습니다.")).toBe(plain);
    expect(first("담당자가 나중에 다시 전화하겠다고 했습니다.")).toBe(plain);
    expect(first("정책 안내를 마쳤습니다.")).toBe(plain);
    expect(first("다음 정책이 무엇이냐고 했습니다.")).toBe(plain);
    // 거절한 말을 다시 거는 까닭으로 삼지 않는다.
    for (const no of ["다시는 전화하지 말라고 했습니다.", "바빠서 안 하겠다고 했습니다.", "다음에도 필요 없다고 했습니다.", "일정이 바뀌어 그만두겠다고 함", "다시 연락하지 않아도 된다고 했습니다."]) {
      expect(first(no)).toBe(plain);
    }
    for (const no of [
      "다시 전화하지 마라고 했습니다.",
      "다시 연락하지 마시라고 했습니다.",
      "바빠서 환불하고 싶다고 했습니다.",
      "일정 문제로 중단하자고 했습니다.",
      "다음에도 인터뷰는 어렵다고 했습니다.",
      "다시는 전화하면 안 된다고 했습니다.",
      "다시 전화 주셔도 상담 불가능하다고 했습니다.",
    ]) {
      expect(first(no)).toBe(plain);
    }
    // 때를 말했어도 통화를 미룬 말이 아니면 옮기지 않는다.
    for (const fact of [
      "연초에 사업자를 냈다고 했습니다.",
      "다음 달에 직원을 채용할 예정이라고 했습니다.",
      "나중에 직원을 뽑겠다고 했습니다.",
      "세금 납부를 미루고 있다고 했습니다.",
      "바빠서 세무사에게 맡겼다고 했습니다.",
    ]) {
      expect(first(fact)).toBe(plain);
    }
    // 고객이 한 말이 아니다.
    for (const other of ["컨설턴트가 다음 주에 다시 연락하기로 했다고 했습니다.", "은행에서 다음 주에 다시 전화하자고 했습니다.", "웨들리에서 나중에 다시 전화하자고 했습니다."]) {
      expect(first(other)).toBe(plain);
    }
    // 마지막으로 이야기한 날의 기록이 아니면 쓰지 않는다.
    expect(first("연말에 바쁘다고 했습니다.", "2026-12-10")).toBe(plain);
  });

  it("미룬 까닭이 분명한 말은 여러 꼴을 알아듣는다", () => {
    const first = (text: string) => must(dutyWords(quietLine(), { said: { on: "2026-12-18", text } })).say[0];
    for (const [text, moved] of [
      ["연말에 바쁘다고 했습니다.", "연말에 바쁘다고 하셔서"],
      ["나중에 다시 전화해 달라고 했습니다.", "나중에 다시 전화해 달라고 하셔서"],
      ["출장 중이라고 하셨습니다.", "출장 중이라고 하셔서"],
      ["바빠서 다음 주에 통화하면 좋겠다고 함", "바빠서 다음 주에 통화하면 좋겠다고 하셔서"],
      ["인터뷰를 내년으로 미루자고 했음", "인터뷰를 내년으로 미루자고 하셔서"],
    ] as const) {
      expect(first(text)).toContain(moved);
    }
  });

  it("이야기가 끊긴 고객에게 인터뷰를 다시 청하는 전화 — 지난 날을 말하고 사과로 시작하지 않는다", () => {
    const made = must(dutyWords(quietLine()));
    expect(made.say).toEqual([
      "대표님, 안녕하세요. WEDLY 담당자입니다. 12월 18일에 말씀 나눈 뒤 오늘 다시 전화드렸습니다.",
      "받을 수 있는 지원을 찾으려고 회사 사정을 여쭙겠습니다.",
    ]);
    expect(made.needs).toEqual([]);
    expect(made.end).toBe("10분쯤 걸립니다. 지금 괜찮으세요? 어려우시면 12월 30일에 다시 전화드리겠습니다.");
    expect(after(made)).toContain("◆ 약속한 날\n• 12월 30일(수)에 전화드려 회사 사정을 여쭤볼게요.");
    expect(made.talk.missed).toBe(
      `${HELLO}받을 수 있는 지원을 찾으려고 전화드렸는데 연결되지 않아 카톡 남겨요.\n\n◆ 통화 안내\n• 여쭤볼 것: 회사 사정\n• 걸리는 시간: 10분쯤\n\n${MISS_END}`,
    );
  });

  it("끊긴 고객이 지금 인터뷰하기로 하면 바로 묻기 시작하고 정리 글은 없다", () => {
    const made = must(dutyWords(quietLine(), { outcome: "interview_now" }));
    expect(made.say[0]).toBe("대표님, 시간 내 주셔서 고맙습니다. 바로 시작하겠습니다.");
    expect(made.talk.after).toBeNull();
    expect(made.needs).toEqual([]);
    // 통화 도중 칸을 채워 남은 수가 줄어도, 남은 칸이 있는 동안은 말이 다른 전화로 바뀌지 않는다.
    expect(must(dutyWords(quietLine({ ...INTERVIEW, left: 1 }))).say).toEqual(must(dutyWords(quietLine())).say);
  });

  it("통화에서 바로 이어진 인터뷰는 전화를 새로 건 것처럼 인사하지 않는다 (quiet-18)", () => {
    const rest = { ...quietLine(), silent: undefined };
    const made = must(dutyWords({ ...rest, reason: "agreed_now" }));
    expect(made.say).toEqual(["대표님, 시간 내 주셔서 고맙습니다. 바로 시작하겠습니다.", "회사 사정을 하나씩 여쭙겠습니다."]);
    expect(must(dutyWords({ ...rest, reason: "blank_left" })).say[0]).toContain("전화드렸습니다.");
  });

  it("약속과 안부", () => {
    const no = brief({ policy: null });
    expect(must(dutyWords(line("promise", { brief: no, facts: { what: "견적 확인", madeOn: "2026-12-21" } }))).say).toEqual([
      "대표님, 안녕하세요. 12월 21일에 말씀 나눈 「견적 확인」 일로 전화드렸습니다.",
    ]);
    expect(must(dutyWords(line("answer", { facts: { guidedOn: "2026-12-21" } }))).say[0]).toBe(
      "대표님, 안녕하세요. 12월 21일에 말씀드린 청년 채용 지원금으로 전화드렸습니다.",
    );
    const dated = must(dutyWords(line("set_date", { brief: no, promises: [{ id: "p1", what: "방문", madeOn: "2026-12-21" }] })));
    expect(dated.say[0]).toBe("대표님, 안녕하세요. 12월 21일에 말씀하신 「방문」의 날짜를 여쭈려고 전화드렸습니다.");
    expect(dutyWords(line("set_date", { brief: no }))).toBeNull();
  });
});

describe("값을 지어내지 않는다", () => {
  const bare = (pays: PolicyBrief["pays"]) =>
    policy({ pays, name: "시험 지원", amount: null, closeOn: null, closeNote: null, answers: [], docs: [doc({ name: "서류" })] });
  const flat = (made: DutyWords | null): string =>
    made ? [...made.say, ...made.needs.flatMap((n) => [n.name, n.say]), made.end ?? "", made.talk.after ?? "", made.talk.missed].join("\n") : "";

  it("마감 날짜가 없으면 까닭을, 까닭도 없으면 아무 말도 하지 않는다", () => {
    const note = must(dutyWords(docsLine({ closeOn: null, closeNote: "예산이 떨어지면 끝남" })));
    expect(note.say[1]).toBe("신청은 예산이 떨어지면 끝납니다.");
    expect(note.talk.after).toContain("• 신청 마감: 예산이 떨어지면 끝남");
    expect(flat(dutyWords(docsLine({ closeOn: null })))).not.toMatch(/마감|끝납니다|끝나요/);
  });

  it("비율 · 금액 · 기간을 모르면 숫자를 만들지 않는다", () => {
    const fee = flat(policyStepWords({ ...stepAt(bare("grant")) }, "fee", DAYS));
    expect(fee).not.toMatch(/\d|%/);
    expect(fee).toContain("정확한 금액은 청구서에 적혀 있습니다.");
    expect(fee).toContain("정확한 금액은 청구서에 적혀 있어요");
    expect(flat(policyStepWords(stepAt(bare("loan")), "promise", DAYS))).not.toMatch(/5일|발표 뒤|공고/);
    expect(flat(policyStepWords(stepAt(bare("hire")), "promise", DAYS))).not.toMatch(/6개월|개월|공고/);
    expect(flat(dutyWords(guideLine({ policy: bare("grant") })))).not.toMatch(/돈은|돈:|최대/);
    const rate = must(step("fee", { fee: { rate: 8, amount: null, received: null } }));
    expect(rate.needs[0]!.say).toBe("받으신 돈의 8%입니다. 정확한 금액은 청구서에 적혀 있습니다.");
  });
});

describe("모든 종류 × 모든 결과에 빈 껍데기가 없다", () => {
  const kinds = [...new Set([...DUTY_KINDS.map((k) => k.kind), ...NEW_DUTY_KINDS])];
  const outcomes = [undefined, ...DUTY_OUTCOMES];
  const full = (pays: PolicyBrief["pays"]) =>
    policy({
      pays,
      docs: [BIZ, ROSTER, HOLDERS],
      owedOn: "2026-12-23",
      resultOn: "2027-01-20",
      reviewText: "접수 마감 뒤 4주쯤",
      promiseText: "발표 뒤 5일 안에 약정",
      fee: { rate: 8, amount: 576000, received: 7200000 },
    });
  const empty = (pays: PolicyBrief["pays"]) =>
    policy({ pays, amount: null, closeOn: null, closeNote: null, answers: [], docs: [doc({ name: "서류(사본)" })] });
  const fullLine: Partial<DutyLine> = {
    facts: { what: "견적 확인", madeOn: "2026-12-21", guidedOn: "2026-12-21", answeredOn: "2026-12-21", lastOn: "2026-12-18" },
    promises: [
      { id: "p1", what: "방문", madeOn: "2026-12-21" },
      { id: "p2", what: "견적 보내기", madeOn: "2026-12-22" },
    ],
    asks: [{ factKey: "staff", label: "직원 수", doc: "", ask: "직원이 몇 명인가요?", policyCount: 1, got: false }],
  };
  const emptyLine: Partial<DutyLine> = {
    policyTitle: null,
    facts: { what: null, madeOn: null, guidedOn: null, answeredOn: null, lastOn: null },
    asks: [{ factKey: "staff", label: "직원 수", doc: "", ask: "", policyCount: 1, got: false }],
  };
  const variants: [string, Partial<DutyLine>][] = [
    ...(["loan", "hire", "grant"] as const).flatMap((pays): [string, Partial<DutyLine>][] => [
      [`모두 있음 ${pays}`, { ...fullLine, brief: brief({ policy: full(pays), others: OTHERS, interview: INTERVIEW }) }],
      [`끊긴 고객 ${pays}`, { ...fullLine, silent: true, brief: brief({ policy: full(pays), others: OTHERS, interview: INTERVIEW }) }],
      [`모두 없음 ${pays}`, { ...emptyLine, brief: brief({ ...NO_DAYS, policy: empty(pays), others: [{ bucketKey: "b2", name: "다른 지원(2차)", amount: null, closeOn: null }] }) }],
      [`날짜만 없음 ${pays}`, { ...emptyLine, silent: true, brief: brief({ ...NO_DAYS, policy: full(pays), interview: INTERVIEW }) }],
    ]),
    ["정책 없음", { ...emptyLine, brief: brief({ ...NO_DAYS, policy: null, interview: { filled: 0, total: 0, left: 0, greet: true } }) }],
    ["정책 없음 · 값 있음", { ...fullLine, brief: brief({ policy: null, interview: { ...INTERVIEW, greet: true } }) }],
  ];

  const problems = (where: string, made: DutyWords): string[] => {
    const found: string[] = [];
    const phone = [...made.say, ...made.needs.map((n) => n.say), made.end ?? ""];
    const talk = [made.talk.after ?? "", made.talk.missed];
    for (const s of [...phone, ...talk, ...made.needs.map((n) => n.name)]) {
      if (/undefined|null|NaN|—/.test(s)) found.push(`${where}: 값 없음이 글에 남음 — ${s}`);
      if (/「\s*」|\(\s*\)/.test(s)) found.push(`${where}: 빈 따옴표 — ${s}`);
      if (/\S {2,}/.test(s)) found.push(`${where}: 겹친 빈칸 — ${s}`);
      // 날짜 · 이름이 빠져 조사만 남은 모양.
      // 「이」는 「이 카톡방」처럼 홀로 쓰는 말이라 뺀다.
      if (/(^|[\s•])(에|까지|의|은|는|을|를|가|으로|로)([\s.,]|$)/m.test(s)) found.push(`${where}: 빈 자리 — ${s}`);
      if (/: *$/m.test(s)) found.push(`${where}: 빈 줄 — ${s}`);
    }
    for (const s of phone) if (/(?<!세)요\./.test(s)) found.push(`${where}: 전화 말이 해요체 — ${s}`);
    for (const s of talk) {
      if (/[*|]/.test(s)) found.push(`${where}: 표 · 별표 — ${s}`);
      if (/(?<!감사합)니다\./.test(s)) found.push(`${where}: 글이 합니다체 — ${s}`);
    }
    return found;
  };

  it("할 일의 말과 글", () => {
    const found: string[] = [];
    let made = 0;
    for (const kind of kinds) {
      for (const [name, over] of variants) {
        for (const outcome of outcomes) {
          const at = line(kind, over);
          const where = `${kind} / ${name} / ${outcome ?? "고르기 전"}`;
          const words = dutyWords(at, { outcome });
          if (words) {
            made += 1;
            found.push(...problems(where, words));
          }
          const talked = talkedOf(at, { outcome });
          const rest = [talked?.text ?? "", talked?.promise ?? "", ...outcomeCards(at).flatMap((c) => [c.title, c.note])];
          for (const s of rest) if (/undefined|null|NaN|「\s*」|\S {2,}|^ |^(에|까지) /.test(s)) found.push(`${where}: ${s}`);
        }
      }
    }
    expect(found).toEqual([]);
    expect(made).toBeGreaterThan(1000);
  });

  it("정책 단계의 말과 글", () => {
    const found: string[] = [];
    for (const pays of ["loan", "hire", "grant"] as const) {
      for (const [name, brief_] of [["모두 있음", full(pays)], ["모두 없음", empty(pays)]] as const) {
        for (const at of POLICY_STEPS) {
          for (const ended of [null, "lost"] as const) {
            for (const days of [DAYS, NO_DAYS]) {
              const words = policyStepWords({ ...stepAt(), ...brief_, ended }, at, days);
              if (words) found.push(...problems(`${at} / ${pays} / ${name} / ${ended}`, words));
            }
          }
        }
        for (const next of [null, { name: "다음 지원", amount: null, closeOn: null }, NEXT]) {
          found.push(...problems(`lost / ${pays} / ${name}`, lostWords(brief_, next, NO_DAYS)));
          found.push(...problems(`lost / ${pays} / ${name}`, lostWords(brief_, next, DAYS)));
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("정책명이 빈 미연결 청구 · 성과에서도 빈 괄호나 겹친 빈칸이 나오지 않는다", () => {
    const nameless = (kind: DutyLine["kind"], pays: PolicyBrief["pays"] = "grant") =>
      line(kind, { brief: brief({ policy: policy({ name: "", pays }) }) });
    const found: string[] = [];
    for (const [label, made] of [
      ["paid/grant", dutyWords(nameless("paid", "grant"))!],
      ["paid/loan", dutyWords(nameless("paid", "loan"))!],
      ["received/grant", dutyWords(nameless("received", "grant"))!],
      ["contract/grant", dutyWords(nameless("contract", "grant"))!],
      ["contract/loan", dutyWords(nameless("contract", "loan"))!],
      ["review/lost", dutyWords(nameless("review"), { outcome: "lost" })!],
    ] as const) {
      found.push(...problems(label, made));
    }
    expect(found).toEqual([]);
  });

  it("promised_care 안부 전화에서 인터뷰 결과를 고르면 인터뷰 말이 이어지고 질문 목록은 없다", () => {
    const care = line("promise", { reason: "promised_care", brief: brief({ policy: null, interview: { ...INTERVIEW, greet: false } }) });
    const now = dutyWords(care, { outcome: "interview_now" })!;
    expect(now.talk.after).toBeNull();
    expect(now.say).toEqual(["대표님, 시간 내 주셔서 고맙습니다. 바로 시작하겠습니다.", "회사 사정을 하나씩 여쭙겠습니다."]);
    expect(now.needs).toEqual([]);
    const later = dutyWords(care, { outcome: "interview_later", date: "2027-01-07" })!;
    expect(later.talk.after).toContain("◆ 약속한 날\n• 1월 7일(목)에 전화드려 회사 사정을 여쭤볼게요.\n• 10분쯤 걸려요.");
    expect(later.talk.after).not.toContain("그날 여쭤볼 것");
  });

  it("asked_again 에서 마감 전 날짜를 직접 고르면 카톡 글과 약속에 그 날짜가 들어간다", () => {
    const dl = docsLine();
    const made = dutyWords(dl, { outcome: "asked_again", date: "2026-12-24" })!;
    expect(made.talk.after).toContain("12월 24일(목)까지 이 카톡방에 보내 주세요.");
    expect(talkedOf(dl, { outcome: "asked_again", date: "2026-12-24" })?.promise).toBe("12월 24일(목)까지 답과 서류 보내기");
  });

  it("답 표시는 없다 — 남은 칸 수가 달라도 카톡 글에 남은 질문을 적지 않고, 빈칸이 없으면 말도 없다", () => {
    for (const left of [0, 1, 3]) {
      const made = must(dutyWords(interviewLine({ ...INTERVIEW, left })));
      expect(made.talk.after).not.toMatch(/답해 주실 것|답을 듣지 못한 것|번호 옆에/);
      expect(made.talk.after).toContain("회사 이야기를 자세히 들려주셔서 감사해요.");
    }
    expect(dutyWords(interviewLine({ ...INTERVIEW, filled: 6, left: 0 }))).toBeNull();
  });
});

describe("질문지는 기업상태표에만 있다 — 질문 66개를 말과 글에 옮기지 않는다", () => {
  const ASKS = Array.from({ length: 66 }, (_, i) => {
    const no = String(i + 1).padStart(2, "0");
    return { key: `q${no}`, name: `질문이름${no}`, ask: `질문말${no}`, why: `질문까닭${no}` };
  });
  const HIDDEN = ASKS.flatMap(({ name, ask, why }) => [name, ask, why]);
  const leaked = (made: unknown) => HIDDEN.filter((word) => JSON.stringify(made).includes(word));
  /** 서버가 만드는 것과 같은 길 — 빈칸 66개가 있는 고객의 자료에서 `brief` 를 만든다. */
  const served = (kind: string, over: Partial<DutyLine> = {}, interview: Partial<InterviewFact> = {}): DutyLine => {
    const at = line(kind, { bucketKey: null, policyTitle: null, ...over });
    const facts = customerFacts({ interview: { filled: 0, total: 66, asks: ASKS, doneOn: null, version: 1, ...interview } });
    return { ...at, brief: briefOf(at, facts, CLOCK) };
  };
  const ASK_ALL = "회사 사정을 하나씩 여쭙겠습니다.";

  it("steps 의 brief 에는 질문 66개의 이름이 없고 수만 있다", () => {
    for (const [kind, reason] of [["first_contact", ""], ["interview", "blank_left"], ["promise", "promised_care"]] as const) {
      const { brief: made } = served(kind, { reason });
      expect(made!.interview).toEqual({ filled: 0, total: 66, left: 66, greet: true });
      expect(leaked(made)).toEqual([]);
    }
    // 답을 들었다고 표시해 둔 칸은 남은 수에서만 빠진다.
    const { brief: marked } = served("interview", {}, { filled: 2, heard: ["q01", "q02", "q03"] });
    expect(marked!.interview).toEqual({ filled: 2, total: 66, left: 63, greet: true });
    expect(leaked(marked)).toEqual([]);
  });

  it("전화 대본 · 인터뷰 카톡 · 바로 시작하는 말 · 약속 안내 글 · 부재중 카톡 어디에도 질문 66개가 없다", () => {
    const first = served("first_contact");
    const interview = served("interview", { reason: "blank_left" });
    const quiet = served("interview", { reason: "blank_left", silent: true });
    const care = served("promise", { reason: "promised_care" });
    // 살펴볼 글이 실제로 만들어지는지부터 본다.
    const call = must(dutyWords(interview));
    expect(call.say).toContain(ASK_ALL);
    expect(call.talk.after).toContain("회사 이야기를 자세히 들려주셔서 감사해요.");
    expect(call.talk.missed).toContain("• 여쭤볼 것: 회사 사정");
    for (const at of [first, quiet, care]) {
      expect(must(dutyWords(at, { outcome: "interview_now" })).say).toContain(ASK_ALL);
      expect(after(dutyWords(at, { outcome: "interview_later", date: "2027-01-07" }))).toContain("• 1월 7일(목)에 전화드려 회사 사정을 여쭤볼게요.");
    }
    const found: string[] = [];
    for (const at of [first, interview, quiet, care]) {
      for (const outcome of [undefined, ...DUTY_OUTCOMES]) {
        const made = [dutyWords(at, { outcome }), talkedOf(at, { outcome }), outcomeCards(at)];
        found.push(...leaked(made).map((word) => `${at.kind} / ${outcome ?? "고르기 전"} — ${word}`));
      }
    }
    expect(found).toEqual([]);
  });
});

describe("순수성", () => {
  it("words.ts 는 화면이 바로 부를 수 있다 — node 모듈 · 서버 규칙을 가져오지 않는다", () => {
    const source = readFileSync(new URL("./words.ts", import.meta.url), "utf8");
    expect(source).not.toContain("node:");
    expect(source).not.toMatch(/from "\.\/(rules|kinds)/);
    expect([...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(
      ["../../customer-outcome/judgment", "../policy-deadline/business-days", "./owner-acts", "./today-types", "./types"].sort(),
    );
    const acts = readFileSync(new URL("./owner-acts.ts", import.meta.url), "utf8");
    expect([...acts.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["./today-types"]);
  });
});
