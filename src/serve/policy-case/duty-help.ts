/**
 * 할 일 종류마다 「무엇을 말하고 무엇을 받나」 한 줄 — 처음 온 컨설턴트가 전화를 걸기 직전에 읽는다.
 *
 * - 할 일 종류를 언제 만들고 닫는지는 할 일 규칙이 정한다. 여기는 그 종류의 도움말만 안다.
 * - 새 종류가 먼저 생기면 null 을 돌려준다. 화면은 그 줄을 그리지 않는다(지어낸 도움말을 보이지 않는다).
 * - 공고를 읽으라고 시키는 말과 금액은 적지 않는다. 시험이 막는다.
 */
export interface DutyHelp {
  /** 고객에게 말할 것. 고객에게 말할 일이 없으면 null */
  say: string | null;
  /** 받을 것. say 가 null 이면 혼자 할 것 */
  get: string;
}

export const DUTY_HELP = {
  // 새 고객 시작
  owner: { say: null, get: "맡을 사람 한 명을 정해요. 정한 날 바로 첫 연락을 해요." },
  first_contact: {
    say: "내가 담당자라고 알리고, 맞는 정책을 찾아 신청까지 돕는다고 말해요.",
    get: "요즘 가장 필요한 것, 연락하기 편한 시간, 다음 연락 날짜",
  },
  basics: {
    say: "맞는 정책을 고르는 데 쓴다고 말하고, 빠진 자료를 한 번에 부탁해요.",
    get: "아래에 적힌 빠진 자료, 보내 줄 날짜",
  },
  first_guide: {
    say: "정책 이름, 이 회사에 맞는 까닭, 마감일을 차례로 말해요.",
    get: "신청할지 답. 더 생각한다고 하면 답 줄 날짜",
  },
  // 마감 가까운 정책
  apply: {
    say: "마감일을 알리고, 빠진 서류와 인증서가 준비됐는지 물어요.",
    get: "빠진 서류. 신청한 뒤에는 접수번호나 접수 화면",
  },
  answer: {
    say: "안내한 정책의 마감일을 다시 말하고, 무엇이 걸리는지 물어요.",
    get: "신청할지 답. 더 생각한다고 하면 답 줄 날짜",
  },
  guide: {
    say: "정책 이름, 이 회사에 맞는 까닭, 마감일을 차례로 말해요.",
    get: "신청할지 답. 더 생각한다고 하면 답 줄 날짜",
  },
  // 오늘 연락
  promise: {
    say: "지난번에 약속한 일을 먼저 말하고, 그 답부터 전해요.",
    get: "약속이 끝났다는 답. 남은 일이 있으면 다음 연락 날짜",
  },
  set_date: { say: "언제 다시 연락하면 좋은지 날짜를 물어요.", get: "다음 연락 날짜와 시간" },
  check_in: {
    say: "그동안 회사에 달라진 것이 있는지 물어요.",
    get: "매출·직원·대출·주소 가운데 달라진 것, 다음 연락 날짜",
  },
  // 결과·돈
  review: {
    say: "심사 결과 연락을 받았는지 물어요.",
    get: "선정·탈락·기다리는 중 가운데 하나. 탈락이면 그 까닭",
  },
  contract: {
    say: "약정하거나 보증서를 받을 날짜가 잡혔는지 물어요.",
    get: "약정한 날이나 보증서 받은 날, 그 문서",
  },
  received: { say: "자금이 통장에 들어왔는지 물어요.", get: "들어온 날, 들어온 것을 보여 주는 문서" },
  invoice: {
    say: "자금이 들어온 것을 축하하고, 성공보수 청구서를 보낸다고 말해요.",
    get: "청구서를 받을 이메일과 담당자 이름",
  },
  paid: { say: "청구서를 받았는지, 언제 보내 줄 수 있는지 물어요.", get: "보낸 날. 아직이면 보낼 날짜" },
  // 빠진 것 채우기
  docs: {
    say: "이 자료가 오면 신청할 수 있는지 정해진다고 말하고 부탁해요.",
    get: "아래에 적힌 자료, 보내 줄 날짜",
  },
  fill: { say: null, get: "빈 날짜나 단계를 채워요. 모르면 고객에게 그 날짜만 물어요." },
  deal: { say: null, get: "계약서를 보고 계약한 날과 맡은 일을 채워요." },
  plan: { say: null, get: "계획을 읽어요. 틀린 곳을 고친 뒤 확정해요." },
  link: { say: null, get: "다른 화면에 적은 신청이 이 정책 것인지 보고, 맞으면 이어요." },
  look_back: { say: null, get: "막힌 점, 어떻게 풀었는지, 다음에 쓸 요령을 한 줄씩 적어요." },
  call_note: { say: null, get: "어느 고객과 무슨 말을 했는지, 다음에 할 일이 무엇인지 적어요." },
  next_chance: {
    say: "지난번에 막힌 점이 풀렸는지, 다시 신청할 뜻이 있는지 물어요.",
    get: "다시 신청할지 답, 그사이 달라진 회사 사정",
  },
  // 승인 문서와 성과 기록이 어긋날 때
  proof: { say: "받은 문서가 맞지 않아 다시 필요하다고 말해요.", get: "회사 이름이 적힌 승인 문서" },
} as const satisfies Record<string, DutyHelp>;

export type DutyHelpKind = keyof typeof DUTY_HELP;

export const DUTY_HELP_KINDS = Object.keys(DUTY_HELP) as readonly DutyHelpKind[];

export function dutyHelpOf(kind: string): DutyHelp | null {
  return Object.hasOwn(DUTY_HELP, kind) ? DUTY_HELP[kind as DutyHelpKind] : null;
}

/** 화면에 그릴 줄 — 말할 것이 없는 일은 「할 것」 한 줄만 낸다. */
export function dutyHelpRows(kind: string): { label: "말할 것" | "받을 것" | "할 것"; text: string }[] {
  const help = dutyHelpOf(kind);
  if (!help) return [];
  if (help.say === null) return [{ label: "할 것", text: help.get }];
  return [
    { label: "말할 것", text: help.say },
    { label: "받을 것", text: help.get },
  ];
}
