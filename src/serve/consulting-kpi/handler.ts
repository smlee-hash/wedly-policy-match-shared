// 「내 컨설팅 성과」 요청 처리 — 로그인·메뉴·범위 판정은 앱이 끝낸 뒤 `viewer` 로 넘긴다.
// 요청의 값은 기간·범위·지표만 읽는다(누구인지는 요청이 아니라 `viewer` 가 정한다).
import { kstDateKey } from "../policy-deadline/kst";
import { buildKpiResponse } from "./build";
import { isKpiKey } from "./defs";
import { todoOf } from "./todo";
import type {
  KpiDailyRow,
  KpiGroup,
  KpiPeerNames,
  KpiPeriod,
  KpiResponse,
  KpiTodoItem,
  KpiTodoResponse,
  KpiTodoViewer,
  KpiViewer,
  TodoRow,
} from "./types";

export interface KpiHandlerResult<T> {
  status: number;
  body: { success: true; data: T } | { success: false; error: { code: string; message: string } };
}

export interface KpiGetDeps {
  now: Date;
  /** 저장된 하루 줄(전사 줄 포함). 가장 최근 날의 줄만 쓴다. */
  readDaily: () => Promise<KpiDailyRow[]>;
  /** 이름 표시 설정. 저장한 적이 없으면 앱이 "real" 을 넘긴다(그 밖의 값은 별칭으로 본다). */
  readPeerNames: () => Promise<KpiPeerNames>;
}

export interface KpiTodoDeps {
  now: Date;
  /** 본인이 맡은(계약 완료가 아닌) 고객의 신호 줄. */
  readTodoRows: () => Promise<TodoRow[]>;
}

const PERIODS: readonly KpiPeriod[] = ["30d", "90d", "quarter", "all"];
const GROUPS: readonly KpiGroup[] = ["all", "in", "ex"];
const FORBIDDEN_MESSAGE = "담당 고객이 있는 컨설턴트와 관리자만 볼 수 있습니다.";

const ok = <T>(data: T): KpiHandlerResult<T> => ({ status: 200, body: { success: true, data } });
const fail = (status: number, code: string, message: string): KpiHandlerResult<never> => ({
  status,
  body: { success: false, error: { code, message } },
});

export async function handleKpiGet(
  params: URLSearchParams,
  viewer: KpiViewer,
  { now, readDaily, readPeerNames }: KpiGetDeps,
): Promise<KpiHandlerResult<KpiResponse>> {
  const period = PERIODS.find((value) => value === (params.get("period") ?? "30d"));
  const group = GROUPS.find((value) => value === (params.get("group") ?? "all"));
  if (!period || !group) return fail(400, "BAD_REQUEST", "조회 조건이 올바르지 않습니다.");

  try {
    const [rows, peerNames] = await Promise.all([readDaily(), readPeerNames()]);
    const data = buildKpiResponse({
      rows,
      viewer,
      period,
      group,
      peerNames: peerNames === "real" ? "real" : "alias",
      now,
    });
    // 집계한 줄이 아직 없으면 누구에게나 빈 응답 — 화면이 「아직 집계 전입니다」를 그린다.
    // 기준 시각(asOf)이 아니라 집계한 날이 있는지로 가른다 — 시각 글이 깨졌다고 남에게 회사 숫자가 열리면 안 된다.
    if (data.days > 0 && !viewer.isAdmin && !data.me) return fail(403, "FORBIDDEN", FORBIDDEN_MESSAGE);
    return ok(data);
  } catch (error) {
    console.error("[consulting-kpi] 성과 읽기 실패", error);
    return fail(500, "INTERNAL", "성과 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}

export async function handleKpiTodoGet(
  params: URLSearchParams,
  viewer: KpiTodoViewer,
  { now, readTodoRows }: KpiTodoDeps,
): Promise<KpiHandlerResult<KpiTodoResponse>> {
  const metric = params.get("metric") ?? "";
  if (!isKpiKey(metric)) return fail(400, "BAD_REQUEST", "조회 조건이 올바르지 않습니다.");
  if (!viewer.isAdmin && viewer.allowedKeys.length === 0) return fail(403, "FORBIDDEN", FORBIDDEN_MESSAGE);

  try {
    const rows = await readTodoRows();
    const today = kstDateKey(now);
    // 앱이 본인 고객만 준다. 다른 담당 줄이 섞여 와도 여기서 한 번 더 거른다.
    const allowed = new Set(viewer.allowedKeys);
    const items = new Map<string, KpiTodoItem>();
    for (const row of rows) {
      if (!allowed.has(row.customerKey) || items.has(row.customerKey)) continue;
      const text = todoOf(metric, row, today);
      if (text !== null) items.set(row.customerKey, { customerKey: row.customerKey, companyName: row.companyName, text });
    }
    return ok({ metric, items: [...items.values()] });
  } catch (error) {
    console.error("[consulting-kpi] 할 일 읽기 실패", error);
    return fail(500, "INTERNAL", "할 일을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
