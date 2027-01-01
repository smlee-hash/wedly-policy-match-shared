// 「컨설팅 진행 관리」 화면 부품들이 서로 주고받는 약속 — 틀 · 탭 · 작업판 · 단계 조각이 이 한 파일의 형식만 보고 붙는다.
import type { ComponentType, ReactNode } from "react";
import type { DutyDone, DutyLine } from "../../serve/policy-work/duty";
import type { WorkStage } from "../../serve/policy-work/stage";
import type { WaitingQuestion, WorkCase, WorkCompany, WorkData, WorkPolicy } from "../../serve/policy-work/types";
import type { DeadlineFeatures } from "../policy-deadline/endpoints";
import type { WorkEndpoints } from "./endpoints";
import type { KitIcon } from "./kit";
import type { WorkDrafts } from "./work-drafts";
import type { WorkIndex } from "./work-rows";
import type { WorkSignals } from "./work-signals";
import type { WorkState, WorkTab } from "./work-state";

export interface WorkViewer {
  name: string;
  /** 볼 범위가 전체인 사람(관리자). 담당 고르기 · 담당 이름 · 놓친 것 확인이 보인다. */
  manager: boolean;
}

export interface WorkToast {
  text: string;
  /** 둘째 줄 — 다음에 무슨 일이 생기는가. 있으면 왼쪽 아래에 조금 더 오래 보인다. */
  note?: string;
  tone?: "error";
  /** 방금 저장한 것을 되돌린다. 있으면 알림에 「되돌리기」가 붙고 10초 동안 보인다. */
  undo?: () => void;
}

/** 고객사 창에서 처음 보일 자리. 앱이 자기 창의 탭으로 바꾼다. */
export type CompanyPlace = "files" | "contract" | "plan" | "log" | "status";

/** 캘린더 탭에서 「건 열기」로 고른 건. 캘린더가 서랍을 열고 `took` 을 부른다. */
export interface PickedCase {
  customerKey: string;
  bucketKey: string | null;
  took: () => void;
}

/** 모든 탭이 받는 값. 탭은 상태를 따로 들지 않고 `go` 로만 바꾼다 — 그래야 주소 · 뒤로 가기 · 탭 숫자가 맞는다. */
export interface WorkView {
  endpoints: WorkEndpoints;
  data: WorkData;
  index: WorkIndex;
  state: WorkState;
  /** 오늘(KST, YYYY-MM-DD). */
  today: string;
  viewer: WorkViewer;
  /** 컨설턴트 소속을 고를 수 있는 관리자인가. */
  sides?: boolean;
  tabs: readonly WorkTab[];
  /** undefined = 신호가 없는 앱, null = 읽지 못함. 읽지 못해도 목록은 그대로 보인다. */
  signals: WorkSignals | null | undefined;
  rooms: WorkRooms | undefined;
  slots: WorkSlots;
  /** 저장하지 않은 글. 다른 건이나 다른 탭을 보고 돌아와도 남는다. */
  drafts: WorkDrafts;
  /** 두 칸을 나란히 보이는 폭(861px부터). 아니면 목록과 작업판을 한 화면씩 보인다. */
  wide: boolean;
  /** 고르기 · 거르기를 바꾼다. 휴대폰에서 작업판으로 들어갈 때만 `push` 로 넘겨 뒤로 가기가 목록으로 돌아오게 한다. */
  go: (patch: Partial<WorkState>, how?: "push" | "replace") => void;
  /** 이 묶음만 다시 읽는다. 읽기가 끝나면(실패해도) 풀린다. */
  reload: (customerKeys?: string | readonly string[]) => Promise<void>;
  /** 앱이 따로 읽은 것(신호 · 팀채팅방)을 다시 읽는다. `reload` 로는 그것이 다시 읽히지 않는다. */
  retry: () => void;
  /** 마지막 다시 읽기가 실패해 `data` 가 옛것이다. */
  stale: boolean;
  notify: (toast: WorkToast) => void;
  openCompany?: (company: WorkCompany, place?: CompanyPlace) => void;
  /** 담당을 이 화면에서 정하지 않는 앱인지. */
  noAssign?: boolean;
  /** 고객사의 통화까지 모두 보이는 기록 화면. 그런 화면이 없는 앱에는 없다. */
  openLog?: (company: WorkCompany) => void;
  /** 그 앱의 고객사 목록. 열 곳이 없는 앱에는 없다. */
  openList?: () => void;
  /** 그 정책의 자료 화면 주소. 없으면 「이 정책 자료 열기」를 그리지 않는다. */
  policyDocHref?: (bucketKey: string) => string;
  /** 그 정책의 자료를 이 화면 안 서랍으로 연다. 있으면 `policyDocHref` 보다 먼저다. */
  openPolicyDoc?: (bucketKey: string) => void;
  picked?: PickedCase | null;
}

/** 답을 기다리는 팀채팅방 한 곳. 고객사 단위라 할 일 건수와 섞지 않는다. */
export interface WaitingRoom {
  id: string;
  customerKey: string | null;
  companyName: string;
  /** 맡은 사람이 여럿이면 쉼표로 잇는다. */
  ownerName: string;
  waitedMinutes: number;
  last: string;
}

/** 팀채팅방이 있는 앱만 넘긴다. */
export interface WorkRooms {
  /** null = 읽지 못함. */
  waiting: WaitingRoom[] | null;
  Panel: ComponentType<{ view: WorkView }>;
}

/** 작업판 맨 아래 파란 단추 하나. 조각은 저장 단추를 직접 두지 않고 이 값만 올린다. */
export interface WorkMain {
  label: string;
  on: boolean;
  /** 누를 수 없는 까닭. */
  why: string;
  busy: boolean;
  run: () => void;
  /** 저장할 것이 남지 않은 자리의 단추. 파란 채움 대신 흰 단추로 그린다. */
  quiet?: boolean;
  /** 빈칸이 남아 저장하지 못한 누름. 조각이 그 칸에 표시를 켠다. 첫 빈칸으로 옮기는 일은 화면이 한다. */
  onMissed?: () => void;
}

export interface WorkSaved {
  /** 저장 뒤 알림에 적을 말. */
  text: string;
  undo?: () => void;
  /** 방금 저장을 되돌렸다 — 「저장한 뒤」 모양을 풀고 저장 단추로 돌아간다. */
  undone?: boolean;
}

/** 조각이 가진 적는 칸에 글 한 줄을 붙인다. */
export interface FillTarget {
  /** 붙이지 못했거나, 되돌리려는데 그 글이 그대로 남아 있지 않으면 false. */
  onFill: (change: { slot: "C1"; field: "solvedNote" | "memo"; text: string; undo: boolean }) => boolean;
}

export interface SlotProps {
  item: WorkCase;
  company: WorkCompany;
  policy: WorkPolicy;
  /** 지금 보는 단계. 지난 단계를 눌러 보면 `item.stage` 와 다르다. */
  stage: WorkStage;
  today: string;
  viewer: WorkViewer;
  /** 적던 글을 맡겨 두는 곳. 열쇠는 `slot:<건 번호>:<단계>` 로 시작한다. */
  drafts: WorkDrafts;
  onMain: (main: WorkMain | null) => void;
  onSaved: (saved: WorkSaved) => void;
  /** 「내 고객사 목록 보기」. 없으면 그 단추를 그리지 않는다. */
  onOpenList?: () => void;
  /** 적던 글을 둔 채 새 내용만 다시 읽는다. 실패해도 풀리고 알림은 화면이 띄운다 — 새 내용이 왔는지는 `item.version` 으로 본다. */
  onReload: () => Promise<void>;
  /** 저장 말고 화면 아래 알림 한 줄만 띄울 때. */
  onNotice?: (toast: WorkToast) => void;
}

/** 다른 묶음이 만드는 조각의 자리. 아직 없으면 그 자리를 그리지 않는다. */
export interface WorkSlots {
  stages?: Partial<Record<WorkStage, ComponentType<SlotProps>>>;
  /** 1~3단계 맨 위의 확인 띠. 저장해도 그 단계의 할 일은 그대로 남는다. 4단계부터는 `stages` 조각이 직접 그린다. */
  top?: ComponentType<SlotProps>;
  /** 3단계 물음 바로 아래, 통화에서 고객이 한 말 한 줄. */
  quote?: ComponentType<SlotProps>;
  /** 접힌 「이 건의 기록」. */
  log?: ComponentType<SlotProps>;
}

/** 작업판에서 앞뒤로 옮겨 가는 차례. 목록 차례 그대로다. */
export interface BenchNav {
  /** 0부터. */
  at: number;
  total: number;
  prev: (() => void) | null;
  next: (() => void) | null;
}

export interface BenchProps {
  view: WorkView;
  /** 정책 한 건. 고객 단위 할 일이면 null. */
  item: WorkCase | null;
  /** 「오늘 할 일」에서 연 줄. 고객사 · 정책 탭에서 열었으면 null. */
  duty: DutyLine | null;
  /** 「오늘 끝낸 일」에서 연 줄. 저장한 직후에도 이 값으로 바뀐다. */
  done: DutyDone | null;
  /** 저장한 다음에 열 할 일과 남은 건수. 할 일을 읽지 못했으면 null. */
  after: { left: number; saved: number; open: () => void } | null;
  nav: BenchNav | null;
  /** 돌아가는 단추(휴대폰 「‹ 목록」, 정책에서 연 건의 「정책 › 이름」). */
  back: { label: string; run: () => void; always?: boolean } | null;
  /** 목록의 「기록하기」 · 「미루기」로 열었을 때. `at` 은 누를 때마다 올라가 같은 줄을 다시 눌러도 움직인다. */
  start: { kind: "record" | "delay"; at: number } | null;
  /** 고객 머리 바로 아래에 둘 것 — 이 고객의 남은 할 일 줄. */
  under?: ReactNode;
}

/** 담당자 고르기 항목 하나. `value === ""` 는 전체다. */
export interface WorkOwnerOption {
  value: string;
  label: string;
}

/** 탭 하나의 이름과 아이콘. */
export interface WorkHeadTabMeta {
  name: string;
  icon: KitIcon;
}

/** 「컨설팅 진행 관리」 머리가 받는 값 — 기본 `<WorkHead>` 와 앱의 `renderHead` 가 같은 약속을 쓴다. */
export interface WorkHeadProps {
  tabs: readonly WorkTab[];
  state: WorkState;
  viewer: WorkViewer;
  wide: boolean;
  go: WorkView["go"];
  onPickTab: (tab: WorkTab) => void;
  notify: WorkView["notify"];
  /** 자료가 오기 전이면 null. */
  view: WorkView | null;
  /** 볼 권한이 없으면 탭과 도구를 잠근다. */
  denied: boolean;
  questions?: { count: number | null; open: () => void };
  onOpenSettings?: () => void;
  saveSheet?: DeadlineFeatures["saveSheet"];
  noTitle?: boolean;
  /** 관리자가 컨설턴트 소속을 고를 수 있는 앱이면 참. */
  sides?: boolean;
  /** 지금 볼 수 있는 담당자 고르기 항목(전체 · 내 담당 · 가나다순 담당자). */
  ownerOptions?: readonly WorkOwnerOption[];
  /** 넓은 화면의 고객사 · 정책 탭에서 엑셀을 내려받을 수 있을 때만 주어지는 실행 함수. */
  onDownload?: () => Promise<void>;
}

export interface PolicyWorkScreenProps {
  endpoints: WorkEndpoints;
  /** 이 앱에 있는 탭을 보이는 차례대로. */
  tabs: readonly WorkTab[];
  viewer: WorkViewer;
  signals?: WorkSignals | null;
  rooms?: WorkRooms;
  /** 앱이 따로 읽은 `signals` · `rooms` 가운데 읽지 못한 것을 다시 읽는다. 없으면 이 묶음을 다시 읽는다. */
  onRetry?: () => void;
  slots?: WorkSlots;
  features?: DeadlineFeatures;
  /** 「성과」 탭의 관리자 구역. 없으면 모두 본인 성과만 본다. */
  ownerBoard?: ReactNode;
  /** `facts` 는 고객사 상세가 스스로 읽지 못하는 값이다 — 지금은 「맞는 정책」 수 하나. */
  onOpenCompany?: (company: WorkCompany, place: CompanyPlace | undefined, facts: { fits?: number }) => void;
  /** `onOpenCompany` 가 `log` 자리에서 통화까지 모두 보이는 기록을 열 수 있는 앱만 켠다. */
  fullLog?: boolean;
  /** 이 메뉴가 닫힌 사람에게 보일, 메뉴 밖에 있는 지금의 고객사 목록을 연다. 없으면 단추도 없다. */
  onOpenList?: () => void;
  /** 담당을 이 화면에서 정하지 않는 앱이 켠다. 「담당 정하기」 일과 단추가 어디에도 나오지 않는다. */
  noAssign?: boolean;
  /**
   * 관리자에게 「컨설턴트 소속」(위들리 · 외부 · 전체)을 두고 위들리부터 보이는 앱이 켠다.
   * `renderHead` 를 쓰는 앱은 머리에 `SidePills` 도 그려야 한다. 안 그리면 소속을 바꿀 길이 없다.
   */
  sides?: boolean;
  /** 앱의 머리가 이미 화면 이름을 그리면 켠다. 같은 이름이 위아래로 두 번 나오지 않는다. */
  noTitle?: boolean;
  /** 그 정책의 자료 화면 주소. 앱에 그런 화면이 없으면 넘기지 않는다. */
  policyDocHref?: (bucketKey: string) => string;
  /**
   * 앱이 서랍까지 그리는 「강사 질문함」 — 없으면 `endpoints.questions` 로 화면이 읽는다.
   * `count` 가 null 이면 읽지 못한 것 — 숫자 없이 단추만 둔다.
   */
  questions?: { count: number | null; open: () => void };
  /**
   * 「강사 질문함」 서랍의 줄마다 「건 열기」 옆에 꽂는 답변 단추와 칸. 답할 수 있는 사람에게만 넘긴다.
   * 답을 저장하면 `answered` 를 불러 목록과 숫자를 다시 읽는다.
   * 저장하는 동안에는 `hold(true)` 로 서랍을 붙든다 — 그사이 닫히면 실패한 까닭과 적은 글이 함께 사라진다.
   */
  questionAnswer?: (question: WaitingQuestion, answered: () => void, hold: (saving: boolean) => void) => ReactNode;
  /** 관리자 「설정」. */
  onOpenSettings?: () => void;
  /** 앱이 다시 읽으라고 올리는 번호. */
  revision?: number;
  /**
   * 앱이 자체 머리(`ScreenHead` 등)에 탭과 도구를 올려 그릴 때 넘긴다.
   * 넘기지 않으면 기본 `<WorkHead>` 를 그대로 그린다.
   */
  renderHead?: (head: WorkHeadProps) => ReactNode;
}
