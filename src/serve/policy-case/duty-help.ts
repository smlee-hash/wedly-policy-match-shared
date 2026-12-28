/**
 * 할 일 종류마다 「무엇을 말하고 무엇을 받나」와 고객에게 보낼 글 — 종류 코드로 찾는 자료 한 벌이다.
 * 처음 온 컨설턴트가 전화를 걸기 직전에 읽고, 나중에 일을 이어받을 쪽도 같은 자료를 읽는다. 그래서 화면 부품에 글을 두지 않는다.
 *
 * - 할 일 종류를 언제 만들고 닫는지는 할 일 규칙이 정한다. 여기는 그 종류의 도움말만 안다.
 * - 새 종류가 먼저 생기면 null 을 돌려준다. 화면은 그 줄을 그리지 않는다(지어낸 도움말을 보이지 않는다).
 * - 공고를 읽으라고 시키는 말과 금액은 적지 않는다. 시험이 막는다.
 */
export interface DutyMaterial {
  label: string;
  /** 확인해 주는 서류 */
  doc: string;
  /** 정책 조건 판정이 답을 저장하는 열쇠. 회사 사정이 아니라 결과 문서면 null */
  factKey: string | null;
}

/** 인사와 담당 이름은 `dutyMessage` 가 붙인다. */
export interface DutyMessage {
  open: readonly string[];
  /** 번호를 붙여 늘어놓을 것 — `asks` 는 그 고객의 할 일에 적힌 자료, `materials` 는 여기에 적힌 자료 */
  list: "asks" | "materials" | null;
  close: readonly string[];
}

interface DutyWords {
  /** 고객에게 말할 것. 고객에게 말할 일이 없으면 null */
  say: string | null;
  /** 받을 것. say 가 null 이면 혼자 할 것 */
  get: string;
  /** 종류만으로 정해지는 받을 것. 고객마다 다른 자료는 할 일 줄의 `asks` 에 있다. */
  materials?: readonly DutyMaterial[];
  /** 글로 보내는 일에만 있다. 전화로 하는 일은 없다. */
  message?: DutyMessage | null;
}

export interface DutyHelp extends DutyWords {
  /** 같은 종류라도 까닭 코드에 따라 달라지는 것만 덮어쓴다. */
  byReason?: Readonly<Record<string, Partial<DutyWords>>>;
}

const PLEASE_SEND = "사진으로 찍어 보내 주셔도 됩니다. 언제쯤 보내 주실 수 있을까요?";
const ASK_DOCS: DutyMessage = { open: ["신청 준비에 아래 자료가 필요합니다."], list: "asks", close: [PLEASE_SEND] };

export const DUTY_HELP = {
  // 새 고객 시작
  owner: {
    say: null,
    get: "맡을 사람 한 명을 정해요. 정한 날 바로 첫 연락을 해요.",
    byReason: {
      no_account: { get: "담당자의 계정을 만들거나, 계정이 있는 사람에게 맡겨요." },
      no_reviewer: { get: "안에서 확인할 담당 한 명을 정해요." },
    },
  },
  first_contact: {
    say: "내가 담당자라고 알리고, 맞는 정책을 찾아 신청까지 돕는다고 말해요.",
    get: "요즘 가장 필요한 것, 연락하기 편한 시간, 다음 연락 날짜",
  },
  interview: {
    say: "기업상태표의 빈칸을 하나씩 묻고, 왜 묻는지 함께 말해요.",
    get: "매출과 직원 수처럼 기업상태표에 비어 있는 답. 남은 답은 보내 줄 날짜",
    byReason: {
      answers_asked: { say: "카톡으로 부탁한 답 가운데 아직 못 들은 것을 하나씩 물어요.", get: "기업상태표에 아직 비어 있는 답" },
    },
  },
  ai_feedback: { say: null, get: "고객에게 연락하지 않는 일이에요. AI 피드백을 받아 읽어요." },
  coach_feedback: {
    say: null,
    get: "고객에게 연락하지 않는 일이에요. 강사에게 물어볼 것을 골라 보내요.",
    byReason: { coach_waiting: { get: "고객에게 연락하지 않는 일이에요. 강사가 답했는지 봐요." } },
  },
  merge_feedback: { say: null, get: "고객에게 연락하지 않는 일이에요. AI 의견과 강사 의견에서 할 것만 골라요." },
  basics: {
    say: "맞는 정책을 고르는 데 쓴다고 말하고, 빠진 자료를 한 번에 부탁해요.",
    get: "아래에 적힌 빠진 자료, 보내 줄 날짜",
    message: ASK_DOCS,
  },
  first_guide: {
    say: "정책 이름, 이 회사에 맞는 까닭, 마감일을 차례로 말해요.",
    get: "신청할지 답. 더 생각한다고 하면 답 줄 날짜",
  },
  // 마감 가까운 정책
  apply: {
    say: "마감일을 알리고, 빠진 서류와 인증서가 준비됐는지 물어요.",
    get: "빠진 서류. 신청한 뒤에는 접수번호나 접수 화면",
    materials: [{ label: "접수번호", doc: "접수 화면", factKey: null }],
    message: ASK_DOCS,
    byReason: {
      apply_open_ended: { say: "빠진 서류와 인증서가 준비됐는지, 언제 신청할지 물어요." },
      apply_closed: { say: "신청을 마쳤는지 물어요.", get: "접수번호나 접수 화면. 신청하지 못했으면 그 까닭", message: null },
    },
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
    materials: [
      { label: "작년 매출", doc: "부가가치세 과세표준증명", factKey: "profile:lastYearRevenue" },
      { label: "상시 근로자 수", doc: "4대 보험 가입자 명부", factKey: "number:employees" },
      { label: "대출 잔액", doc: "금융거래확인서", factKey: "number:loanBalanceWon" },
      { label: "소재지", doc: "사업자등록증", factKey: "profile:region" },
    ],
    message: {
      open: ["그동안 회사에 달라진 것이 있는지 여쭙니다."],
      list: null,
      close: ["매출, 직원, 대출, 주소 가운데 바뀐 것이 있으면 알려 주세요. 새로 받을 수 있는 지원을 찾아 드리겠습니다."],
    },
  },
  // 결과·돈
  review: {
    say: "심사 결과 연락을 받았는지 물어요.",
    get: "선정·탈락·기다리는 중 가운데 하나. 탈락이면 그 까닭",
  },
  contract: {
    say: "약정하거나 보증서를 받을 날짜가 잡혔는지 물어요.",
    get: "약정한 날이나 보증서 받은 날, 그 문서",
    materials: [{ label: "약정한 날이나 보증서 받은 날", doc: "약정서나 보증서", factKey: null }],
    byReason: {
      selected_tell: { say: "선정된 것을 알리고, 다음에 할 일을 차례로 말해요.", get: "잘 되고 있는지 다시 물을 날", materials: [] },
    },
  },
  received: {
    say: "자금이 통장에 들어왔는지 물어요.",
    get: "들어온 날, 입금이 찍힌 통장 화면이나 거래 내역(입금된 줄만 보이면 됩니다)",
    materials: [{ label: "들어온 날", doc: "입금이 찍힌 통장 화면이나 거래 내역", factKey: null }],
  },
  invoice: {
    say: "자금이 들어온 것을 축하하고, 성공보수 청구서를 보낸다고 말해요.",
    get: "청구서를 받을 이메일과 담당자 이름",
    message: {
      open: ["자금이 잘 들어온 것을 축하드립니다."],
      list: null,
      close: ["약속드린 성공보수 청구서를 보내 드리려고 합니다. 받으실 이메일과 담당자 이름을 알려 주시겠어요?"],
    },
  },
  paid: {
    say: "청구서를 받았는지, 언제 보내 줄 수 있는지 물어요.",
    get: "보낸 날. 아직이면 보낼 날짜",
    byReason: {
      settle_unpaid: { say: "먼저 입금 내역을 확인하고, 안 들어왔을 때만 언제 보내 줄 수 있는지 물어요." },
    },
  },
  // 빠진 것 채우기
  docs: {
    say: "이 자료가 오면 신청할 수 있는지 정해진다고 말하고 부탁해요.",
    get: "아래에 적힌 자료, 보내 줄 날짜",
    message: ASK_DOCS,
  },
  fill: { say: "지금 어디까지 진행됐는지, 그 날짜가 언제였는지 물어요.", get: "빠진 날짜나 지금 단계. 바로 모르면 알려 줄 날" },
  deal: { say: null, get: "계약서를 보고 계약한 날과 맡은 일을 채워요." },
  plan: { say: null, get: "계획을 읽어요. 틀린 곳을 고친 뒤 확정해요." },
  link: { say: "이 정책을 이미 신청했는지, 신청했다면 언제였는지 물어요.", get: "신청했다는 답과 날짜. 맞으면 기록을 이어요." },
  look_back: { say: null, get: "막힌 점, 어떻게 풀었는지, 다음에 쓸 요령을 한 줄씩 적어요." },
  call_note: { say: null, get: "어느 고객과 무슨 말을 했는지, 다음에 할 일이 무엇인지 적어요." },
  next_chance: {
    say: "지난번에 막힌 점이 풀렸는지, 다시 신청할 뜻이 있는지 물어요.",
    get: "다시 신청할지 답, 그사이 달라진 회사 사정",
  },
  // 승인 문서와 성과 기록이 어긋날 때
  proof: {
    say: "받은 문서가 맞지 않아 다시 필요하다고 말해요.",
    get: "회사 이름이 적힌 승인 문서",
    materials: [{ label: "승인 문서", doc: "회사 이름이 적힌 승인 문서", factKey: null }],
    message: { open: ["받은 승인 문서가 맞지 않아 다시 부탁드립니다."], list: "materials", close: [PLEASE_SEND] },
    byReason: {
      proof_amount: { say: null, get: "맞는 문서를 올렸는지 보고, 금액이 틀린 쪽을 바로잡아요.", materials: [], message: null },
    },
  },
} as const satisfies Record<string, DutyHelp>;

export type DutyHelpKind = keyof typeof DUTY_HELP;

export const DUTY_HELP_KINDS = Object.keys(DUTY_HELP) as readonly DutyHelpKind[];

export function dutyHelpOf(kind: string, reason?: string): DutyHelp | null {
  if (!Object.hasOwn(DUTY_HELP, kind)) return null;
  const help: DutyHelp = DUTY_HELP[kind as DutyHelpKind];
  return reason !== undefined && help.byReason && Object.hasOwn(help.byReason, reason) ? { ...help, ...help.byReason[reason] } : help;
}

/** 화면에 그릴 줄 — 말할 것이 없는 일은 「할 것」 한 줄만 낸다. */
export function dutyHelpRows(kind: string, reason?: string): { label: "말할 것" | "받을 것" | "할 것"; text: string }[] {
  const help = dutyHelpOf(kind, reason);
  if (!help) return [];
  if (help.say === null) return [{ label: "할 것", text: help.get }];
  return [
    { label: "말할 것", text: help.say },
    { label: "받을 것", text: help.get },
  ];
}

/** 할 일 줄 가운데 보낼 글에 쓰는 칸. 할 일 규칙의 줄을 그대로 넘기면 된다. */
export interface DutyMessageLine {
  kind: string;
  reason: string;
  ownerName: string | null;
  asks: readonly { label: string; doc: string; ask: string; got: boolean }[];
}

/** 고객에게 보낼 글. 글로 보내는 일이 아니거나 부탁할 자료가 남지 않았으면 null. */
export function dutyMessage(line: DutyMessageLine): string | null {
  const help = dutyHelpOf(line.kind, line.reason);
  if (!help?.message) return null;
  const { open, list, close } = help.message;
  // 서류 없이 말로 답하면 되는 것은 물어볼 말을 적는다. 한 서류로 여러 가지를 확인해도 한 번만 부탁한다.
  const asked = [...new Set(line.asks.filter((ask) => !ask.got).map((ask) => ask.doc || ask.ask || ask.label))];
  const items = list === "asks" ? asked : list === "materials" ? (help.materials ?? []).map((row) => row.doc) : [];
  if (list !== null && items.length === 0) return null;
  const hello = `안녕하세요, 대표님. WEDLY ${line.ownerName?.trim() || "담당자"}입니다.`;
  return [hello, ...open, ...items.map((item, i) => `${i + 1}. ${item}`), ...close].join("\n");
}
