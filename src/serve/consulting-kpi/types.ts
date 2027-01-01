// 「내 컨설팅 성과」의 자료 모양 — 서버 계산(serve)과 화면(ui)이 함께 쓴다. 타입만 있고 실행 코드는 없다.
import type { WorkSide } from "../policy-work/side";

export type KpiKey = "fee60" | "fee90" | "feeAll" | "contact7" | "contact14" | "guide" | "followup" | "promise" | "risk";
export type KpiPeriod = "30d" | "90d" | "quarter" | "all";
export type KpiGroup = "all" | "in" | "ex";
export type KpiBetter = "high" | "low";
/** 다른 사람 이름을 실명으로 보일지, 「컨설턴트 가」 같은 별칭으로 보일지. */
export type KpiPeerNames = "real" | "alias";

export interface KpiCell {
  n: number;
  d: number;
  late?: number;
  count?: number;
  amount?: number;
  days?: number;
}
export type KpiCellOrUncollected = KpiCell | { uncollected: true };
export type KpiValues = Record<KpiPeriod, Partial<Record<KpiKey, KpiCellOrUncollected>>>;

/** 하루 집계 표의 한 줄. 전사 줄의 `consultantKey` 는 `*all`·`*in`·`*ex`. */
/** 한 달 동안 받은 성공보수. 입금일을 안 적은 돈은 어느 달인지 모르므로 `undated` 에 따로 둔다. */
export interface KpiPaid {
  /** "2026-12" */
  month: string;
  amount: number;
  undated: number;
  /** 전사 줄에만 — 소속별 합계. 담당이 둘인 고객도 한 번만 들고, 담당이 없는 고객은 위들리에 든다. */
  sides?: KpiPaidSides;
}
export type KpiPaidSides = Record<Exclude<WorkSide, "all">, { amount: number; undated: number }>;
export interface KpiDailyRow {
  day: string;
  consultantKey: string;
  external: boolean;
  values: KpiValues;
  computedAt: string;
  /** 없으면 아직 모으지 않은 줄이다. 0원으로 읽지 않는다. */
  paid?: KpiPaid | null;
}

/** 지금 보는 사람 — 로그인·메뉴·범위 판정은 앱이 하고 결과만 넘긴다. */
export interface KpiViewer {
  name: string;
  isAdmin: boolean;
  /** 성공보수 금액을 볼 수 없는 등급이면 참 — 이번 달 받은 금액을 아예 싣지 않는다. */
  hideFee?: boolean;
}
export interface KpiTodoViewer extends KpiViewer {
  /** 이 사람이 맡은 고객의 열쇠. 할 일은 이 안의 고객만 나간다. */
  allowedKeys: readonly string[];
}

export interface KpiExtra {
  late?: number;
  count?: number;
  amount?: number;
  days?: number;
}
export interface KpiRatio {
  /** 퍼센트(소수 한 자리). 분모가 0이면 null — 0% 로 적지 않는다. */
  rate: number | null;
  n: number;
  d: number;
}
export interface KpiMyMetric extends KpiRatio {
  extra: KpiExtra;
  uncollected: boolean;
}
export interface KpiPeerMetric extends KpiRatio {
  late: number;
  uncollected: boolean;
  /** 연락·위험의 n·d 에 더해진 날 수. 순위에 넣을지를 하루 평균으로 본다. */
  days?: number;
}
export interface KpiCompanyMetric extends KpiRatio {
  /** 관리자 응답에만 싣는다. */
  extra?: KpiExtra;
}
export interface KpiPeerRow {
  /** 별칭 설정이면 남의 이름 자리는 빈 글이다 — 화면이 보이는 순서대로 「컨설턴트 가」를 붙인다. */
  label: string;
  me: boolean;
  external: boolean;
  metrics: Partial<Record<KpiKey, KpiPeerMetric>>;
}
export interface KpiStanding {
  rank: number | null;
  of: number;
  gap: number | null;
}
export interface KpiDef {
  key: KpiKey;
  label: string;
  better: KpiBetter;
}

/** 이번 달 받은 성공보수. 관리자는 담당별로 모두, 컨설턴트는 자기 값과 이름 없는 비율만 받는다. */
export interface KpiFeeMonth {
  /** "2026-12" */
  month: string;
  /** 내가 받은 금액(원). 내 줄이 없거나 아직 모으지 않았으면 null. */
  mine: number | null;
  /** 전체 가운데 내 몫(%). 받은 사람이 셋보다 적으면 null — 둘뿐이면 남의 금액을 거꾸로 셈할 수 있다. */
  share: number | null;
  /** 관리자 응답에만. 고객 한 곳에 담당이 둘이면 두 줄에 모두 들어가므로 `rows` 의 합은 `total` 보다 클 수 있다. */
  admin?: { total: number; undated: number; rows: { name: string; amount: number }[]; sides?: KpiPaidSides };
}

export interface KpiResponse {
  asOf: string | null;
  period: KpiPeriod;
  group: KpiGroup;
  days: number;
  defs: KpiDef[];
  me: { name: string; metrics: Partial<Record<KpiKey, KpiMyMetric>> } | null;
  peers: KpiPeerRow[];
  company: Partial<Record<KpiKey, KpiCompanyMetric>>;
  best: Partial<Record<KpiKey, { rate: number | null }>>;
  standing: Partial<Record<KpiKey, KpiStanding>> | null;
  /** 관리자 응답에만 — 지금 저장된 이름 표시 설정. */
  peerNames?: KpiPeerNames;
  /** 칸이 없으면 이 사람에게 숨기는 값이고, null 이면 「아직 모름」이다. 0원으로 보이지 않는다. */
  feeMonth?: KpiFeeMonth | null;
}

export type KpiFeeState = "" | "received" | "approved" | "waiting";

export interface KpiReasonDetail {
  count?: number;
  date?: string;
  time?: string;
  channel?: string;
  title?: string;
  days?: number;
}

/** 신호 표 한 줄에서 바로 만들 수 있는 모양 — 앱이 본인 고객만 돌려준다. */
export interface TodoRow {
  customerKey: string;
  companyName: string;
  lastContactDate: string | null;
  contractDate: string | null;
  feeState: KpiFeeState;
  feeFiled: number;
  light: string;
  reasons: string[];
  reasonDetail: Record<string, KpiReasonDetail>;
}

export interface KpiTodoItem {
  customerKey: string;
  companyName: string;
  text: string;
}
export interface KpiTodoResponse {
  metric: KpiKey;
  items: KpiTodoItem[];
}
