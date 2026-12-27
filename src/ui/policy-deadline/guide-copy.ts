// 「오늘 안내」·「서류 준비」·두 칸(고객·컨설턴트가 준비할 것) 화면의 글자(NO.1061). 부품에는 글자를 두지 않는다.
// 이 파일 하나만 갈아 끼우면 화면 글이 모두 바뀐다. 숫자·이름·날짜는 함수 인자로 받는다.
import type { ActionSource } from "../../engine/action-plan";
import type { BriefDoc, BriefDocsFrom, BriefFilesState } from "../../serve/policy-deadline/brief-types";

export const COMMON_COPY = {
  retry: "다시 읽기",
  always: "상시",
  untitled: "이름 없는 정책",
  openFile: "파일 열기",
  close: "닫기",
};

// ── 날짜 ────────────────────────────────────────────────────────
export const DATE_COPY = {
  weekdays: ["일", "월", "화", "수", "목", "금", "토"],
  weekday: (name: string) => `${name}요일`,
  monthDay: (month: number, day: number) => `${month}월 ${day}일`,
  dayName: (monthDay: string, weekday: string) => `${monthDay} (${weekday})`,
  nextRound: "다음 연락 주기(약 4주 뒤)",
};

// ── 서류 ────────────────────────────────────────────────────────
export const DOCS_COPY = {
  daysPast: (days: number) => `서류 ${days}일 지남`,
  dueToday: "서류 오늘 마감",
  daysLeft: (days: number) => `서류 D-${days}`,
  noDue: "상시 접수라 서류 마감이 없습니다",
  noDueShort: "마감 없음",
  dueHead: "서류 준비 마감",
  dueWhy: (leadDays: number) => `신청 마감 ${leadDays}일 전까지`,
  dueRule: (leadDays: number, canMark = true) =>
    `서류는 신청 마감 ${leadDays}일 전까지 모두 준비하세요. 쉬는 날이면 그 앞 영업일입니다.${canMark ? " 고객사를 누르면 준비 표시를 남길 수 있습니다." : ""}`,
  paces: { late: "기한 지남", soon: "임박", ok: "여유", ready: "모두 준비됨", open: "" },
  leftLine: (count: number) => `서류 ${count}건 남음`,
  leftNone: "서류 준비됨",
  saveNote: "서류 표시는 누르는 즉시 저장됩니다.",
  marks: { asked: "요청함", ready: "준비됨", skip: "해당 없음" },
  markGroup: (label: string) => `${label} 준비 표시`,
  askAll: "받을 서류 모두 요청함",
  weWrite: "공고 양식에 우리가 적습니다.",
  noDocs: "이 고객사가 낼 서류가 목록에 없습니다.",
  unknownFiles: (count: number) => `종류를 알 수 없는 파일이 ${count}개 있습니다. 이 안에 필요한 서류가 있을 수 있습니다`,
  unknownCompany: "이 고객사의 서류를 확인하지 못했습니다.",
  title: (companyName: string) => `${companyName} 서류`,
  copy: "받을 서류 목록 복사",
  copyLabel: (companyName: string) => `${companyName} 받을 서류 목록 복사`,
  copied: "고객에게 보낼 서류 목록을 복사했습니다. 카카오톡이나 문자에 붙여 넣으세요.",
  copyFailed: "복사하지 못했습니다. 목록을 직접 골라 복사하세요.",
  copyHead: (companyName: string, policyTitle: string) => [companyName, policyTitle].filter(Boolean).join(" · "),
  copyLine: (label: string, when: string) => `- ${label}${when ? ` (${when})` : ""}`,
  groupLeft: (head: string, count: number) => `${head} ${count}`,
  groups: {
    need: "고객에게 받을 서류",
    maybe: "해당하면 받기",
    check: "다시 받아야 할 수 있는 서류",
    have: "이미 있는 서류",
    needUnknown: "필요한 서류",
    write: "우리가 작성",
    notice: "공고에 적힌 제출 안내",
  },
};

/** 「고객이 따로 신청함」을 우리가 신청한 건에 고르지 않게, 이유를 고르는 자리마다 붙인다. */
export const WE_APPLIED_HINT = "우리가 이미 신청했다면 이유를 고르지 말고 「컨설팅 진행 관리」에서 접수증이나 접수 번호를 적으세요.";

/** 서류 목록을 어디서 읽었는지의 안내 — 공고문에서 읽은 것은 안내가 없다. */
export const DOCS_FROM_COPY: Record<BriefDocsFrom, string> = {
  announcement: "",
  gov24: "정부24에 적힌 구비서류입니다",
  sibling: "같은 사업의 다른 공고에 적힌 서류입니다",
  "none-needed": "따로 낼 서류가 없다고 적혀 있습니다(정부24 표기)",
  basic: "공고에 서류 목록이 없어 보통 필요한 기본 서류를 보여 줍니다. 더 낼 서류가 있는지는 접수 기관에 물어보세요",
};

export const FILES_COPY: Record<Exclude<BriefFilesState, "ok">, string> = {
  "no-bizno": "사업자번호가 없어 가진 서류를 찾지 못했습니다",
  off: "이 화면에서는 가진 서류를 확인할 수 없습니다",
};

// ── 두 칸(고객이 준비할 것 · 컨설턴트가 준비할 것) ────────────────
export const ACTION_COPY = {
  /** 한 칸에 서류와 할 일이 함께 있을 때의 작은 제목 */
  groups: { clientDocs: "받을 서류", clientTodos: "부탁할 일", mineDocs: "챙길 서류", mineTodos: "확인하고 알아볼 일" },
  boardLabel: (companyName: string) => [companyName, "준비할 것"].filter(Boolean).join(" "),
  clientColumn: "고객이 준비할 것",
  consultantColumn: "컨설턴트가 준비할 것",
  noRows: "준비할 것이 없습니다",
  have: (count: number) => `이미 있는 서류 ${count}개`,
  todoWhy: (why: string, source: string) => (why ? `${why} (${source})` : `${source}에 있는 내용입니다.`),
  making: "맞춤 할 일을 만들고 있습니다",
  make: "맞춤 할 일 만들기",
  makeFailed: "맞춤 할 일을 만들지 못했습니다. 다시 누르세요.",
  reread: "다시 읽기",
  source: { interview: "인터뷰", coach: "강사 피드백", company: "고객 자료", policy: "공고", knowhow: "정책 노하우" } satisfies Record<ActionSource, string>,
};

// ── 오류·알림 ────────────────────────────────────────────────────
export const ERROR_COPY = {
  unavailable: "오늘 연락 화면을 쓸 수 없습니다.",
  read: "오늘 연락 목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요.",
  saveLater: "고객 답이 저장됐는지 확인하지 못했습니다. 잠시 후 다시 시도하세요.",
  saveOffline: "고객 답이 저장됐는지 확인하지 못했습니다. 인터넷을 확인하고 다시 누르세요.",
  conflict: "다른 사람이 먼저 저장했습니다. 새 내용을 불러왔습니다.",
  docsSave: "저장됐는지 확인하지 못했습니다. 다시 누르세요.",
  docsReloaded: "서류 목록이 바뀌어 새로 불러왔습니다. 확인한 뒤 다시 누르세요.",
  docsStale: "서류 목록이 바뀌었습니다. 화면을 새로 고친 뒤 다시 누르세요.",
  matchRead: "공고 대조 결과를 불러오지 못했습니다. 잠시 후 다시 시도하세요.",
  exportUnavailable: "엑셀 내려받기를 쓸 수 없습니다.",
  progressSave: "업무 현황에 추가됐는지 확인하지 못했습니다. 잠시 후 다시 시도하세요.",
  dismissUnavailable: "해당 없음을 남길 수 없습니다.",
  dismissSave: "해당 없음이 저장됐는지 확인하지 못했습니다. 잠시 후 다시 시도하세요.",
};

// ── 오늘 안내 탭 ─────────────────────────────────────────────────
export const BOARD_COPY = {
  views: { today: "오늘 연락 목록", round: "전체 연락 현황", docs: "서류 준비", owners: "담당자별" },
  viewsLabel: "보기",
  ownerLabel: "담당자 고르기",
  allOwners: "전체 담당",
  toRound: "전체 연락 현황 보기",
  loading: "오늘 연락 목록을 불러오는 중입니다.",
  dayOff: (day: string) => `오늘은 쉬는 날입니다. 다음 목록은 ${day}에 나옵니다.`,
  noCompanies: "맡은 고객사가 없습니다",
  notYet: "오늘 목록은 아침 8시에 나옵니다",
  nothing: "오늘 연락할 고객사가 없습니다",
  nothingNote: "다음에 연락할 고객사는 전체 연락 현황에서 볼 수 있습니다.",
  allDone: "오늘 연락을 모두 마쳤습니다",
  allDoneNote: (day: string) => `다음 목록은 ${day} 아침에 나옵니다.`,
  missedTitle: "전화를 받지 않아 다시 걸 곳",
  missedNote: "오늘 다시 통화하면 고객 답을 바꿔 저장할 수 있습니다.",
  missedAgain: (companyName: string) => `${companyName} 고객 답 다시 남기기`,
  saved: (companyName: string, next: string) => `${companyName} 고객 답을 저장했습니다. ${next}에 다시 연락합니다.`,
  progressFailed: (titles: string) =>
    `고객 답은 저장했습니다. 업무 현황에는 추가하지 못했습니다: ${titles}. 정책별 고객사 탭에서 해당 정책의 「업무 현황에 추가」를 다시 누르세요.`,
  openFailed: "이 고객사 열기",
};

/** 진행 카드와 업체 목록의 묶음·문장. */
export const PROGRESS_COPY = {
  count: (total: number, done: number) => `${total}곳 중 ${done}곳 끝`,
  /** 이번 주기에 한 번이라도 연락한 곳. 아래 상태 단추의 「끝」(더 할 일이 없는 곳)과 세는 것이 다르다. */
  roundCount: (total: number, done: number) => `${total}곳 중 ${done}곳 연락함`,
  roundTitle: "전체 연락 현황",
  period: "연락 주기(20영업일, 약 4주)",
  range: (from: string, to: string) => `${from} ~ ${to}`,
  noWaiting: "모두 연락했습니다.",
  waiting: (count: number, end: string) => `${count}곳 남았습니다. ${end}까지 모두 한 번씩 연락합니다.`,
  lateDays: (count: number, days: number) => `어제까지 연락하지 못한 고객사가 ${count}곳입니다. 연락 주기가 ${days}영업일 늦게 끝납니다.`,
  late: (count: number) => `어제까지 못 한 곳이 ${count}곳입니다.`,
  lateFirst: "어제까지 못 한 곳을 오늘 목록에 먼저 넣었습니다.",
};

export const LIST_COPY = {
  others: (count: number) => `외 ${count}건`,
  label: "고객사 목록",
  head: "오늘 연락할 고객사",
  guide: (day: string) => `${day} · 위에서부터 연락하세요`,
  done: "끝",
  noPolicy: "알려 줄 정책 없음",
  count: (count: number) => `${count}곳`,
  groups: {
    promise: "다시 연락하기로 한 곳",
    docs: "서류 챙길 곳",
    urgent: "마감이 가까운 곳",
    turn: "차례대로 연락할 곳",
    turnLate: "차례대로 연락할 곳 · 어제 못 한 곳 포함",
  },
  docsReady: "서류 준비됨",
  nextContact: (day: string) => `${day}에 다시 연락`,
};

const RETRIED = "다시 도전하기로 함";

/** 오늘 목록에 오른 까닭 문장. */
export const WHY_COPY = {
  urgentOn: (day: string) => `자부담 없는 지원금이 ${day}에 마감됩니다. 서류 준비 시간이 필요합니다.`,
  urgent: "자부담 없는 지원금이 마감됩니다. 서류 준비 시간이 필요합니다.",
  turn: "오늘 연락할 차례입니다.",
  turnAlways: "오늘 연락할 차례입니다. 모두 상시 접수하는 정책입니다.",
  turnOn: (day: string) => `오늘 연락할 차례입니다. 가장 빠른 신청 마감은 ${day}입니다.`,
  missed: (day: string) => `${day}에 전화를 받지 않으셔서 오늘 다시 연락하기로 했습니다.`,
  go: (day: string) => `${day}에 신청하기로 하셔서 오늘 서류를 받기로 했습니다.`,
  hold: (day: string) => `${day}에 「생각해 보겠다」고 하셔서 오늘 다시 연락하기로 했습니다.`,
  promised: "오늘 다시 연락하기로 한 날입니다.",
  retry: (reason: string, by: string) => [RETRIED, reason, by].filter(Boolean).join(" · "),
};

/** 「오늘 할 일」 띠 — 이 업체에 지금 무엇을 하면 되는지 한 줄. */
export const TASK_COPY = {
  head: "오늘 할 일",
  docs: "남은 서류를 준비하세요",
  docsUntil: (due: string) => `${due}까지 남은 서류를 준비하세요`,
  docsToday: "오늘까지 남은 서류를 준비하세요",
  docsLate: "서류 기한이 지났습니다. 남은 서류를 오늘 준비하세요",
  docsReady: "서류가 모두 준비됐습니다. 신청을 도우세요",
  docsUnknown: "신청에 필요한 서류를 확인하세요",
  closing: (today: boolean) => `${today ? "오늘" : "내일"} 신청이 마감됩니다. 지금 전화하세요`,
  urgent: "미루면 신청하지 못합니다. 오늘 전화해서 알려 주세요",
  promise: "약속한 날입니다. 오늘 전화하세요",
  turn: (count: number) => (count > 0 ? `전화해서 정책 ${count}건을 알려 주세요` : "전화해서 상황을 알려 주세요"),
};

/** 단계 카드의 머리 — 하는 일을 그대로 적는다. */
export const STEP_COPY = {
  client: "고객에게 받으세요",
  mine: "직접 준비하세요",
  left: { 2: (count: number) => `받을 것 ${count}개`, 3: (count: number) => `준비할 것 ${count}개` },
  done: "모두 준비됨",
  label: "연락 순서",
  names: { 1: "통화로 알려 주기", 2: "고객에게 받기", 3: "직접 준비하기", 4: "고객 답 남기기" },
  leads: {
    1: "전화해서 아래 내용을 알려 주세요",
    2: "통화하며 부탁하세요. 받으면 「준비됨」을 누르세요",
    3: "우리가 준비할 일입니다. 끝난 일은 체크하세요",
    4: "고객 답을 들은 정책만 고르고 저장하세요",
  },
  /** 체크할 줄이 없을 때의 ③ 제목 */
  lookOnly: "우리가 준비할 일입니다",
  next: (name: string) => `다음: ${name}`,
  finished: "끝",
};

/** 정책 카드의 큰 숫자 칸. */
export const FACT_COPY = {
  amount: "받는 돈",
  burden: "고객 부담",
  end: "신청 마감",
  amountCheck: "확인 전",
};

/** 정책 카드의 작은 묶음 이름. */
export const SAY_COPY = {
  benefit: "무엇을 지원하나요",
  ask: "통화로 확인하세요",
  moreInfo: "신청 자격·방법·문의처 보기",
  who: "신청할 수 있는 곳",
  how: "신청 방법",
  contact: "문의처",
  unread: "신청 자격을 아직 읽지 못했습니다",
  more: (count: number) => `나머지 ${count}개 더 보기`,
  less: "접기",
};

/** 업체 상세의 머리와 상태. */
export const PANEL_COPY = {
  label: (companyName: string) => `${companyName} 연락`,
  back: "오늘 목록으로",
  about: { region: "지역", industry: "업종", last: "마지막 연락" },
  never: "아직 없음",
  detail: "고객사 상세",
  call: (phone: string) => `${phone} 전화`,
  noPhone: "전화번호가 없습니다. 고객사 상세에서 확인하세요.",
  noPolicy: "오늘 알려 줄 정책이 없습니다. 고객에게 상황을 알려 주세요.",
  briefFailed: "공고 내용을 불러오지 못했습니다.",
  briefLoading: "공고 내용을 불러오는 중입니다.",
};

export const CARDS_COPY = {
  others: (count: number) => `다른 정책 ${count}건`,
  head: (count: number) => `알려 줄 정책 ${count}건`,
  label: "알려 줄 정책",
  first: "먼저 알려 주기",
  waiting: "고객 답 기다림",
  applying: "신청하기로 함",
  retry: RETRIED,
  choose: "자부담 없는 현금 지원부터 나옵니다. 정책을 누르면 아래 내용이 바뀝니다.",
  chooseSoon: "마감이 가장 가까운 정책이 맨 위입니다. 정책을 누르면 아래 내용이 바뀝니다.",
  chooseWaiting: "이미 알려 준 정책이 맨 위입니다. 정책을 누르면 아래 내용이 바뀝니다.",
};

export const BRIEF_COPY = {
  label: (title: string) => `${title} 공고 요약`,
  origin: "공고 원문 열기",
  receipt: "접수 사이트",
  attachment: "첨부 공고문",
  attachments: (count: number) => `첨부 공고문 ${count}개`,
  attachmentName: "첨부 파일",
  burdenNone: "없음",
  burdenNa: "해당 없음",
  burdenCheck: "확인 전",
  burdenShared: "있음 · 비율 확인 전",
};

/** 공고 요약 카드(`PolicyBriefCard`)의 글자. 글자가 같은 것은 `BRIEF_COPY`·`COMMON_COPY` 를 함께 쓴다. */
export const CARD_COPY = {
  core: "핵심 내용",
  originLabel: (title: string) => `${title} 공고 원문 열기`,
  receiptLabel: (title: string) => `${title} 접수 사이트 열기`,
  benefit: "지원 내용",
  rows: { applyPeriod: "접수 기간", },
  scale: "지원 규모",
  ask: "통화에서 확인할 것",
  docs: "신청에 필요한 서류",
  docsCount: (count: number) => `신청에 필요한 서류 ${count}개`,
  docKinds: {
    customer: "고객에게 받을 서류",
    write: "우리가 작성하는 서류",
    notice: "공고에 적힌 제출 안내",
  } satisfies Record<BriefDoc["by"], string>,
  files: (count: number) => `첨부 ${count}개`,
  kindCount: (kind: string, count: number) => `${kind} ${count}개`,
};

export const RESULT_COPY = {
  nextCompany: "다음 고객사 열기",
  closeOn: (when: string) => `신청 마감 ${when}`,
  /** 다음 연락일이면 신청 마감이 지나는 정책 — 오늘 할 일을 말한다. */
  close: {
    ask: "오늘 고객 답을 받으세요. 다음 연락일이면 늦습니다.",
    go: "오늘 신청을 도우세요. 다음 연락일이면 늦습니다.",
    missed: "오늘 한 번 더 전화하세요. 다음 연락일이면 늦습니다.",
  },
  answers: { go: "신청하기로 함", hold: "생각해 봄", no: "신청 안 함" },
  again: "고객 답 다시 남기기",
  enter: "고객 답 남기기",
  docsDoneTitle: "오늘 챙길 서류가 모두 준비됐습니다",
  doneTitle: "오늘 연락을 마쳤습니다",
  waitTurn: "연락할 차례가 되면 오늘 목록에 다시 나옵니다.",
  nextContact: (day: string) => `${day}에 다시 연락합니다.`,
  note: "정책마다 고르면 다음 연락일이 정해집니다.",
  missed: "전화를 안 받음",
  answerLabel: (title: string) => `${title} 고객 답`,
  reason: "이유",
  reasonLabel: (title: string) => `${title} 이유`,
  willAdd: "저장하면 이 정책이 업무 현황에 추가됩니다.",
  askCount: (count: number) => ` 받을 서류는 ${count}개입니다.`,
  date: "다음 연락일",
  datePending: "고객 답을 고르면 나옵니다",
  save: "저장하고 다음 고객사로",
  locked: "고객 답을 저장할 권한이 없습니다.",
};

// ── 「서류 준비」·「전체 연락 현황」·「담당자별」 ───────────────────
export const TABLE_COPY = {
  filters: { all: "전체", late: "기한 지남", soon: "임박", ok: "여유", ready: "모두 준비됨" },
  filterLabel: "서류 상태로 거르기",
  filterCount: (label: string, count: number) => `${label} ${count}`,
  heads: ["고객사", "상태", "서류 마감", "준비", "남은 서류", "정책"],
  ownerLine: (owner: string) => `담당 ${owner}`,
  endLine: (day: string) => `신청 마감 ${day}`,
  none: "없음",
  more: (count: number) => ` 외 ${count}건`,
  noOwner: "담당 없음",
  noneLeft: "남은 서류가 없습니다.",
  lateDo: "지금 바로 받으세요",
  loading: "서류 준비 현황을 불러오는 중입니다.",
  emptyTitle: "서류를 준비할 정책이 없습니다",
  emptyNote: "고객이 신청하기로 하면 여기에 서류 준비 마감과 남은 서류가 나옵니다.",
  emptyFilter: "이 상태의 정책이 없습니다.",
};

export const ROUND_COPY = {
  status: { today: "오늘", done: "끝", waiting: "연락 전", empty: "알려 줄 정책 없음" },
  all: "전체",
  filterLabel: "상태로 거르기",
  filterCount: (label: string, count: number) => `${label} ${count}`,
  heads: ["고객사", "상태", "마지막 연락", "알려 준 정책", "다음 연락일"],
  loading: "전체 연락 현황을 불러오는 중입니다.",
  empty: "쉬는 날이나 첫 목록이 나오기 전에는 비어 있습니다. 목록이 나오는 영업일에 다시 여세요.",
  cells: { today: "오늘", nextRound: "다음 연락 주기(약 4주 뒤)", newPolicy: "맞는 정책이 새로 나오면", none: "-", never: "아직 없음" },
};

export const OWNERS_COPY = {
  heads: { owner: "담당", companies: "맡은 고객사", today: "오늘 연락할 곳", handled: "오늘 끝", late: "어제까지 못 한 곳", round: "연락 주기 마친 곳", ends: "끝나는 날" },
  title: "담당자별 현황",
  lead: "「오늘 목록 보기」를 누르면 담당자의 오늘 연락 목록이 나옵니다.",
  openHead: "오늘 목록 열기",
  open: "오늘 목록 보기",
  loading: "담당자별 현황을 불러오는 중입니다.",
  unassigned: (count: number) => `담당자가 없는 고객사가 ${count}곳 있습니다`,
  unassignedNote: "고객사 상세에서 담당자를 정하세요. 담당자를 정해야 오늘 목록에 들어갑니다.",
  empty: "맡은 고객사가 있는 담당자가 없습니다",
  progress: (total: number, done: number) => `${total}곳 중 ${done}곳`,
};

/** 목록 탭(정책별 고객사·연락 예정 업체)의 카드 글. */
export const LISTCARD_COPY = {
  policies: "알려 줄 정책",
  briefOpen: "정책 내용·받을 서류 보기",
  briefClose: "정책 내용·받을 서류 접기",
  more: "필터 더 보기",
  less: "필터 접기",
  changed: "개 바꿈",
  companies: { title: "신청할 수 있는 정책", lead: "정책을 누르면 연락할 고객사가 나옵니다.", cashFirst: "무상지원금은 자부담 없는 현금 지원부터 보여 줍니다." },
  contacts: { title: "연락할 고객사", lead: "고객사를 누르면 알려 줄 정책이 나옵니다." },
  tabs: { who: "연락할 고객사", what: "정책 내용", docs: "신청에 필요한 서류" },
} as const;
