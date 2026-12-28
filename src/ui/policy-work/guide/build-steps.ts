// 여덟 단계의 글과 그림. 문장은 승인된 시안 그대로고, 값이 없는 자리는 지어내지 않고 없다고 적는다.
// 걸리는 시간은 공고 · 기관 · 서류 목록에 있는 것만 적는다. 저장된 자료가 없는 단계(신청서 쓰기·내기, 약정, 성공보수)는 null 이다.
import { daysBetween } from "../../../customer-outcome/judgment";
import { dayText, josa } from "../kit";
import { NONE, NOT_IN_CONTRACT, NOT_IN_NOTICE, OPEN_FORM } from "./guide-format";
import type { Day, GuideScreen, GuideStep, StepFacts, StepWho } from "./guide-types";

type Row = GuideScreen["rows"][number];
const row = (kind: Row["kind"], name: string, value: string | null, mark: number | null): Row => ({ kind, name, value, mark });
/** 기관 화면을 흉내 낸 그림만 `common` 이다. */
const agencyScreen = (title: string, rows: Row[]): GuideScreen => ({ title, rows, common: true });
const ourScreen = (title: string, rows: Row[]): GuideScreen => ({ title, rows, common: false });
const todo = (who: StepWho, text: string) => ({ who, text });
const eul = (word: string) => `${word}${josa(word, "을", "를")}`;
const cashName = (group: StepFacts["group"]) => (group === "loan" ? "융자금" : "지원금");

const rulesStep = ({ allRead }: StepFacts): GuideStep => ({ id: "rules", name: "조건 확인", days: allRead ? "AI가 끝냄" : null, goal: "신청할 수 있는 회사인지 봅니다.", todo: [], screen: null, careful: null });

function lacksStep({ docsWorkdays }: StepFacts): GuideStep {
  const days = docsWorkdays ? (["하루", "이틀"][docsWorkdays - 1] ?? `영업일 ${docsWorkdays}일`) : null;
  return { id: "lacks", name: "모자란 것 받기", days, goal: "답과 서류를 모두 받으면 바로 신청할 수 있습니다.", todo: [], screen: null, careful: null };
}

function formStep({ customerName, money, field }: StepFacts): GuideStep {
  const fill = !field
    ? "이 정책에만 있는 칸을 공고대로 채웁니다."
    : field.value === null
      ? `「${field.name}」에 적을 내용을 대표님께 확인해 적습니다.`
      : `「${field.name}」에 ${eul(field.value)} 적습니다.`;
  return {
    id: "form",
    name: "신청서 쓰기",
    days: null,
    goal: "아래 그림의 번호대로 칸을 채웁니다.",
    todo: [
      todo("us", "회사 이름을 사업자등록증과 똑같이 적습니다."),
      todo("us", money === null ? "신청 금액에 적을 금액을 공고에서 확인해 적습니다." : `신청 금액에 ${eul(money)} 적습니다.`),
      todo("us", fill),
      todo("us", "「임시 저장」을 누릅니다."),
    ],
    screen: agencyScreen("신청서", [
      row("field", "회사 이름", customerName, 1),
      row("field", "신청 금액", money ?? OPEN_FORM, 2),
      field ? row("field", field.name, field.value ?? NONE, 3) : row("field", "정책마다 다른 칸", OPEN_FORM, 3),
      row("button", "임시 저장", null, 4),
    ]),
    careful: "서류에 적힌 글자와 신청서의 글자가 다르면 다시 내야 합니다.",
  };
}

function sendStep({ papers, close, receiptNo }: StepFacts): GuideStep {
  const files = papers.length ? papers.map((name, i) => row("file", name, null, i === 0 ? 1 : null)) : [row("file", "필요한 서류", NONE, 1)];
  return {
    id: "send",
    name: "신청서 내기",
    days: null,
    goal: "서류를 올리고 신청 번호를 받으면 끝납니다.",
    todo: [
      todo("us", papers.length ? `서류 ${papers.length}개를 올립니다.` : "공고에 적힌 서류를 올립니다."),
      todo("owner", "휴대폰으로 온 본인 확인을 누릅니다."),
      todo("us", "「신청하기」를 누릅니다."),
      todo("us", "화면에 나온 신청 번호를 적어 둡니다."),
    ],
    screen: agencyScreen("서류 올리기", [
      ...files,
      row("news", "대표님 본인 확인", "휴대폰으로 확인", 2),
      row("button", "신청하기", null, 3),
      row("news", "신청 번호", receiptNo || "신청한 뒤에 나옵니다", 4),
    ]),
    careful: close ? `${dayText(close)}이 지나면 신청할 수 없습니다.` : "신청 마감이 자료에 없습니다. 공고에서 마감을 먼저 확인하세요.",
  };
}

function waitStep({ resultDay }: StepFacts, today: Day): GuideStep {
  const left = resultDay === null ? null : daysBetween(today, resultDay);
  const day = resultDay === null ? null : dayText(resultDay);
  // 발표일 당일과 지난 뒤에는 결과를 보는 할 일과 그림을 쓴다.
  const out = left !== null && left <= 0;
  return {
    id: "wait",
    name: "심사 기다리기",
    days: left === null ? NOT_IN_NOTICE : left > 0 ? `${left}일쯤` : left === 0 ? "오늘 발표" : "끝남",
    goal: out
      ? left === 0
        ? "오늘 결과가 나옵니다. 기관 화면에서 봅니다."
        : "발표일이 지났습니다. 기관 화면에서 결과를 봅니다."
      : `기관이 신청한 차례대로 서류를 봅니다. ${day ? `발표일은 ${day}입니다.` : "발표일은 공고에 적혀 있지 않습니다."}`,
    todo: out
      ? [todo("us", "기관 화면에서 「결과 보기」를 누릅니다."), todo("us", "「선정」인지 「탈락」인지 봅니다."), todo("us", "아래에서 같은 결과를 고릅니다.")]
      : [
          todo("us", "기관이 서류를 더 달라고 하는지 봅니다."),
          todo("owner", "기관에서 온 전화를 꼭 받습니다."),
          todo("us", day ? "발표일에 결과를 봅니다." : "발표일을 기관에 물어보고 그날 결과를 봅니다."),
        ],
    screen: out
      ? agencyScreen("기관 화면", [row("news", "결과 발표", day, null), row("button", "결과 보기", null, 1), row("news", "심사 결과", "선정 또는 탈락", 2)])
      : agencyScreen("진행 상태", [
          row("news", "서류 확인", "보완 요청이 있는지 보기", 1),
          row("news", "기관 전화", "대표님이 받기", 2),
          row("news", "결과 발표", day ?? NOT_IN_NOTICE, 3),
        ]),
    careful: "기관이 서류를 더 달라고 하면 정해진 날 안에 내야 합니다.",
  };
}

function loanStep({ promiseWithin, promiseDay }: StepFacts): GuideStep {
  const until = promiseDay ? `${dayText(promiseDay)}까지` : null;
  return {
    id: "promise",
    name: "약정 맺기",
    days: null,
    goal: "돈을 빌리고 갚는 약속을 은행과 문서로 적습니다.",
    todo: [todo("us", "은행에 갈 날을 대표님과 정합니다."), todo("owner", "신분증과 회사 도장을 들고 은행에 갑니다."), todo("owner", "약정서를 읽고 서명합니다.")],
    screen: ourScreen("은행 약정서", [
      row("news", "은행에 가는 날", until ?? promiseWithin ?? NOT_IN_NOTICE, 1),
      row("file", "신분증, 회사 도장", null, 2),
      row("button", "서명하기", null, 3),
    ]),
    careful: until
      ? `${until} 가지 않으면 선정이 취소될 수 있습니다.`
      : promiseWithin
        ? `${promiseWithin.replace(/^발표 뒤 /, "")}에 가지 않으면 선정이 취소됩니다.`
        : "늦게 가면 선정이 취소될 수 있습니다. 은행에 언제까지 가야 하는지 먼저 물어보세요.",
  };
}

function hireStep({ workMonths }: StepFacts): GuideStep {
  const months = workMonths === null ? null : `${workMonths}개월`;
  const span = months ?? "정해진 기간";
  return {
    id: "promise",
    name: months ? `${months} 일하기` : "계속 일하기",
    days: months ?? NOT_IN_NOTICE,
    goal: `뽑은 직원이 ${span} 동안 계속 일해야 지원금이 나옵니다.`,
    todo: [todo("owner", "직원에게 월급을 달마다 제날에 보냅니다."), todo("us", "달마다 직원이 계속 다니는지 묻습니다."), todo("us", `${span}이 되면 지원금을 달라고 신청합니다.`)],
    screen: ourScreen(months ? `${months} 표` : "달마다 하는 일", [
      row("news", "월급 보내기", "달마다", 1),
      row("news", "계속 다니는지 묻기", "달마다", 2),
      row("button", "지원금 신청하기", null, 3),
    ]),
    careful: `${span} 안에 회사가 그 직원을 내보내면 지원금을 받지 못합니다.`,
  };
}

const SPEND = {
  buy: { todo: "협약한 뒤에 견적서대로 물건을 삽니다.", row: "설치하기" },
  work: { todo: "협약한 뒤에 공사를 시작합니다.", row: "공사하기" },
  export: { todo: "협약한 뒤에 해외 광고와 번역을 맡깁니다.", row: "해외 광고 맡기기" },
  unknown: { todo: "협약한 뒤에 계획한 대로 돈을 씁니다.", row: "계획한 일 하기" },
};

function spendStep({ spend, spendTime }: StepFacts): GuideStep {
  const words = SPEND[spend ?? "unknown"];
  return {
    id: "promise",
    name: "협약하고 쓰기",
    days: spendTime ?? NOT_IN_NOTICE,
    goal: "협약(기관과 하는 약속)을 문서로 적은 뒤에 돈을 씁니다.",
    todo: [todo("owner", "기관 화면에서 협약서에 서명합니다."), todo("owner", words.todo), todo("us", "계산서와 사진을 모아 기관에 냅니다.")],
    screen: agencyScreen("기관 협약 화면", [
      row("button", "협약서에 서명하기", null, 1),
      row("news", words.row, "협약한 뒤에", 2),
      row("file", "계산서, 사진", null, 3),
    ]),
    careful: "협약하기 전에 쓴 돈은 지원금으로 받지 못합니다.",
  };
}

const PROMISE = { loan: loanStep, hire: hireStep, spend: spendStep };

function cashStep({ group, cashTime, cashDay, paid, money }: StepFacts): GuideStep {
  const cash = cashName(group);
  const amount = paid ?? money;
  return {
    id: "cash",
    name: `${cash} 받기`,
    days: cashTime ?? NOT_IN_NOTICE,
    goal: `${cash}이 회사 통장에 들어옵니다.`,
    todo: [todo("us", `들어올 날에 대표님께 ${cash}이 왔는지 묻습니다.`), todo("owner", "통장에서 금액을 봅니다."), todo("us", "들어온 날과 금액을 적습니다.")],
    screen: ourScreen("회사 통장", [
      row("news", "들어올 날", cashDay ? dayText(cashDay) : NOT_IN_NOTICE, 1),
      row("money", cash, amount === null ? NONE : `+ ${amount}`, 2),
      row("field", "들어온 날과 금액", "여기에 적기", 3),
    ]),
    careful: null,
  };
}

function feeStep({ group, feeRate, fee }: StepFacts): GuideStep {
  const cash = cashName(group);
  return {
    id: "fee",
    name: "성공보수 받기",
    days: null,
    goal: `계약서에 적힌 성공보수(${cash}을 받은 뒤 내는 돈)를 받습니다.`,
    todo: [
      todo("us", fee ? `청구서 금액이 ${fee}인지 봅니다.` : feeRate ? `들어온 금액의 ${feeRate}로 청구서를 만듭니다.` : "계약서에서 성공보수를 확인하고 청구서를 만듭니다."),
      todo("us", "청구서를 카톡으로 보냅니다."),
      todo("us", "입금되면 「입금됨」을 누릅니다."),
    ],
    screen: ourScreen("성공보수 청구서", [
      row("money", feeRate ? `들어온 돈의 ${feeRate}` : fee ? "계약서에 적힌 성공보수" : "성공보수", fee ?? (feeRate ? "저절로 계산" : NOT_IN_CONTRACT), 1),
      row("button", "카톡으로 보내기", null, 2),
      row("news", "입금됨", "입금한 날", 3),
    ]),
    careful: `${cash}이 실제로 들어온 뒤에만 청구합니다.`,
  };
}

/** 늘 여덟 단계. 그 기관의 실제 화면 자료가 있는 단계는 그것으로 그린다. */
export function buildSteps(facts: StepFacts, today: Day): GuideStep[] {
  const steps = [rulesStep(facts), lacksStep(facts), formStep(facts), sendStep(facts), waitStep(facts, today), PROMISE[facts.group](facts), cashStep(facts), feeStep(facts)];
  return steps.map((step) => {
    const real = facts.screens[step.id];
    return real ? { ...step, screen: { ...real, common: false } } : step;
  });
}
