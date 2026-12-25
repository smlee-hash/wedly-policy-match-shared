// 화면이 쓰는 이름표와 문구 — 승인된 조각(slot-C1~C3)의 글 그대로. 조각에 없던 것은 「덧붙임」이다.
import type { CaseResult, IndustryGroup, WorkStage } from "../../serve/policy-case/types";

export const KNOWHOW_ROW_NAME = "비슷한 사례와 자주 막히는 곳";
/** 서버의 한 칸 글자 수(tips.ts 의 TEXT_MAX)와 같은 값 — 값은 가져오지 않는다. */
export const TEXT_MAX = 80;
/** 이 말로 시작하는 푼 방법에는 「가져오기」가 없다. */
export const UNSOLVED_PREFIX = "풀지 못했습니다";

export const RESULT_LABEL: Record<CaseResult, string> = { approved: "선정", rejected: "탈락", dropped: "포기", excluded: "신청 안 함" };

export const INDUSTRY_LABEL: Record<IndustryGroup, string> = {
  제조: "제조업",
  도소매: "도소매업",
  "음식·숙박": "음식·숙박업",
  건설: "건설업",
  정보통신: "정보통신업",
  "전문·사업 서비스": "전문·사업 서비스업",
  "그 밖": "그 밖의 업종",
};

export const STAGE_LABEL: Record<WorkStage, string> = { found: "찾음", guided: "안내", decided: "고객 답", applied: "신청", closed: "결과" };

/** 화면의 단계. 6은 돌아보기 — 막히는 곳이 없다. */
export type ScreenStage = 1 | 2 | 3 | 4 | 5 | 6;
const WORK_STAGES: readonly WorkStage[] = ["found", "guided", "decided", "applied", "closed"];
export const stageKey = (stage: ScreenStage): WorkStage | undefined => WORK_STAGES[stage - 1];

export const COPY = {
  stuck: "자주 막히는 곳",
  stageStuck: (stage: string) => `「${stage}」 단계에서 자주 막히는 곳`,
  reviewBasis: (of: number) => `이 정책의 돌아보기 ${of}건 기준`,
  countOf: (of: number, count: number) => `${of}건 가운데 ${count}건`,
  mainStages: (names: string[]) => `주로 ${names.map((name) => `「${name}」`).join("·")} 단계`,
  solvedPrefix: "푼 방법: ",
  similar: "비슷한 사례",
  similarCount: (n: number) => `비슷한 사례 ${n}건`,
  // 덧붙임
  samePolicyOthers: (n: number) => `이 정책의 다른 사례 ${n}건`,
  nearCount: (n: number) => `다른 정책의 비슷한 사례 ${n}건`,
  // 덧붙임 — 말없이 자르지 않는다.
  nearCut: (total: number, n: number) => `다른 정책의 비슷한 사례 ${total}건 가운데 ${n}건`,
  moreCases: (n: number) => `사례 더 보기 · ${n}건`,
  samePoints: (points: string[]) => `같은 점: ${points.join(" · ")}`,
  blocker: "막힌 점",
  solution: "푼 방법",
  unsolved: `${UNSOLVED_PREFIX}.`,

  take: "푼 방법 가져오기",
  undo: "되돌리기",
  takenText: (solution: string) => `참고한 방법: ${solution}`,
  solvedBox: "「어떻게 풀었나요」 칸",
  memoBox: "「메모」 칸",
  filled: (box: string) => `${box}에 붙였습니다. 저장하기 전에 고치거나 지울 수 있습니다.`,
  removed: (box: string) => `${box}에서 뺐습니다.`,
  fillFailed: (box: string) => `붙이지 못했습니다. ${box}에 직접 적어 주세요.`,
  removeFailed: (box: string) => `글을 빼지 못했습니다. ${box}에서 직접 지워 주세요.`,

  emptyTitle: "아직 이 정책의 사례가 없습니다",
  emptyNote: "끝난 건에 돌아보기를 남기면 여기에 첫 사례가 생깁니다.",
  fewHint: "3건이 모이면 자주 막히는 곳을 셉니다",
  loading: "사례를 불러오는 중입니다. 다른 칸은 지금 쓸 수 있습니다.",
  errorTitle: "사례를 불러오지 못했습니다",
  errorNote: "다른 칸은 그대로 쓸 수 있습니다.",
  retry: "다시 불러오기",
  deniedTitle: "이 정책의 사례를 볼 권한이 없습니다",
  deniedNote: "봐야 하면 관리자에게 말해 주세요. 다른 칸은 그대로 쓸 수 있습니다.",
  myCompanies: "내 고객사 목록 보기",
  openDoc: "이 정책 자료 열기",
  leaveReview: "옛 건에 돌아보기 남기기",

  knowhowTitle: "이 정책 노하우",
  closedBasis: (n: number) => `끝난 ${n}건 기준`,
  updated: (day: string) => `마지막 갱신 ${day}`,
  checked: (day: string, name: string | null) => (name?.trim() ? `확인 ${day} ${name.trim()} 강사` : `확인 ${day}`),
  tipsTitle: "다음에 쓸 요령",
  tipOk: "확인됨",
  tipRecheck: "확인 중",
  lookingAgain: "관리자 · 강사가 다시 봅니다",
  since: (day: string) => `${day}부터`,
  flag: "이 요령 안 맞아요",
  waitManager: "위 「새 제안」에서 「반영」이나 「버림」을 누르면 「확인됨」으로 바뀝니다. 그때까지 이 요령은 쓰지 마세요.",
  waitMember: "「확인됨」으로 바뀔 때까지 이 요령은 쓰지 마세요.",
  resultsTitle: (closed: number) => `끝난 ${closed}건의 결과`,
  count: (n: number) => `${n}건`,
  reason: (label: string, n: number) => `${label} ${n}건`,
  // 덧붙임
  unknownReason: (n: number) => `이유를 안 적음 ${n}건`,
  casesTitle: (n: number) => `사례 ${n}건`,
  casesNote: (closed: number | null) => `${closed === null ? "" : `끝난 ${closed}건 가운데 `}관리자 · 강사가 확인한 글만 보입니다.`,
  showCases: "사례 보기",
  hideCases: "사례 접기",
  // 덧붙임
  moreFailed: "사례를 더 불러오지 못했습니다. 다시 눌러 주세요.",
  readFirst: "요건과 절차를 처음부터 읽으려면",

  proposals: (n: number) => `새 제안 ${n}건`,
  proposalsDone: "새 제안을 모두 봤습니다",
  showProposals: "제안 보기",
  hideProposals: "제안 접기",
  fixTip: "고칠 요령",
  newTip: "새 요령",
  newCase: "새 사례",
  oneAtATime: "하나를 정하면 다음 제안이 나옵니다",
  basis: "근거",
  basisCases: (n: number) => `끝난 ${n}건의 「푼 방법」`,
  basisFlags: (n: number) => `「이 요령 안 맞아요」를 누른 사람 ${n}명`,
  nowText: "지금 문장",
  nextText: "바꿀 문장",
  newText: "새 문장",
  fixTipNote: "반영하면 바꿀 문장이, 버리면 지금 문장이 「확인됨」으로 모든 담당자에게 보입니다.",
  newTipNote: "반영하면 이 문장이 「확인됨」으로 모든 담당자에게 보입니다. 버리면 아무에게도 보이지 않습니다.",
  rawText: "담당자가 적은 글",
  caseNote: "고객사 · 사람 이름과 금액이 남아 있으면 지우고 반영해 주세요.",
  apply: "반영",
  drop: "버림",
  emptyField: (label: string) => `「${label}」 칸이 비어 있습니다. 한 줄을 적거나 「버림」을 눌러 주세요.`,
  // 덧붙임
  longField: (label: string, n: number) => `「${label}」 칸은 ${TEXT_MAX}자까지 쓸 수 있습니다. 지금 ${n}자입니다.`,
  fixTipApplied: "반영했습니다. 「다음에 쓸 요령」이 바뀌었습니다.",
  fixTipDropped: "버렸습니다. 지금 문장이 「확인됨」으로 남습니다.",
  newTipApplied: "반영했습니다. 「다음에 쓸 요령」에 한 줄이 늘었습니다.",
  newTipDropped: "버렸습니다. 요령에 넣지 않습니다.",
  caseApplied: "반영했습니다. 「사례」에 한 건이 늘었습니다.",
  caseDropped: "버렸습니다. 사례에 넣지 않습니다.",
  sharedApplied: "반영했습니다. 「사례」의 글이 바뀌었습니다.",
  sharedDropped: "버렸습니다. 「사례」에서 뺐습니다.",
  saveFailed: "저장하지 못했습니다. 다시 눌러 주세요.",

  // 덧붙임 — 판정 점검 제안
  fitCheck: "판정 점검",
  fitMissing: (total: number, count: number, details: string) =>
    `높음으로 추천된 ${total}건 가운데 ${count}건이 「요건이 안 맞음」으로 탈락했습니다${details && `(${details})`}. 빠진 조건이 있을 수 있습니다.`,
  fitNoDetail: (n: number) => `자세한 이유 없음 ${n}건`,
  fitHeavy: (item: string, total: number) =>
    `「${item}」 항목을 확인할 것으로 둔 ${total}건이 모두 선정됐습니다. 이 항목을 너무 무겁게 보고 있을 수 있습니다.`,
  fitNote: "눌러도 판정은 바로 바뀌지 않습니다. 조건은 사람이 고칩니다.",
  fitAccept: "받아들임",
  fitDrop: "넘김",
  fitApplied: "받아들였다고 적었습니다. 조건은 사람이 고칩니다.",
  fitDropped: "넘겼습니다. 같은 일이 5건 더 쌓이면 다시 보입니다.",

  // 처음 맡은 사람 비교(시안 perf-06)
  newcomerTitle: "처음 맡은 사람에게 도움이 되나",
  newcomerNote: "처음 맡은 사람과 그 밖의 사람을 나란히 봅니다. 묶음마다 5건이 안 되면 숫자를 내지 않습니다.",
  newcomerSpeed: "단계 진행 속도",
  newcomerApplied: "신청으로 이어진 비율",
  newcomerStuck: "같은 곳에서 다시 막힘",
  newcomerUse: "노하우가 쓰이나",
  newcomerFew: "아직 5건이 안 됩니다",
  newcomerUsed: (opened: number, taken: number) => `비슷한 사례를 연 건 ${opened}건, 「푼 방법 가져오기」 ${taken}번`,
  newcomerFoot: "「처음 맡은 사람」은 첫 건이 생긴 날부터 90일로 어림잡은 값입니다.",
  // 덧붙임
  newcomerLoading: "불러오는 중입니다.",
  newcomerError: "자료를 불러오지 못했습니다",
  speedLine: (from: string, to: string, newcomer: number, others: number) =>
    `${from}부터 ${to}까지: 처음 맡은 사람 ${newcomer}일, 그 밖 ${others}일`,
  speedNote: "영업일로 센 가운데 값입니다.",
  speedSkipped: (n: number) => `날짜가 비거나 맞지 않아 ${n}건은 뺐습니다.`,
  sharePair: (newcomer: string, others: string) => `처음 맡은 사람 ${newcomer}, 그 밖 ${others}`,

  helpRegion: "단계 도움",
  helpTitle: (name: string) => `「${name}」 단계가 처음이라면`,
  showHelp: "도움 보기",
  hideHelp: "도움 접기",
} as const;
