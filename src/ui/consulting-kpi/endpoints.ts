// 「내 컨설팅 성과」가 부르는 주소 — 앱은 이 값을 그대로 쓰거나 자기 주소로 바꿔 넘긴다.
export interface KpiEndpoints {
  /** 성과 읽기: `GET {read}?period=30d&group=all` */
  read: string;
  /** 내가 할 일: `GET {todo}?metric=fee60` */
  todo: string;
  /** 이름 표시(실명·별칭) 설정. 없으면 「다른 사람 이름」 전환을 그리지 않는다. */
  settings?: string;
}

export const KPI_ENDPOINTS: KpiEndpoints = {
  read: "/api/consulting-control/kpi",
  todo: "/api/consulting-control/kpi/todo",
};

/** 설정을 바꿀 수 있는 앱이 `settings` 에 넣는 주소. */
export const KPI_SETTINGS_ENDPOINT = "/api/consulting-control/settings";
