"use client";

// 지표를 읽고, 그릴 수 없는 동안의 모습을 정한다 — 「내 성과」와 「담당자별 성과」가 함께 쓴다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { KpiResponse } from "../../../serve/consulting-kpi/types";
import { failureOf, requestKpi, type KpiFailure } from "../../consulting-kpi/kpi-api";
import { buttonClass } from "../../policy-deadline/classes";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import type { WorkToast, WorkView } from "../screen-types";
import { EmptyBox } from "../WorkBits";
import { noRecord } from "./owner-view";

interface Loaded {
  query: string;
  data: KpiResponse | null;
  error: KpiFailure | null;
}
const NOTHING: Loaded = { query: "", data: null, error: null };

export const PLAIN_BUTTON = buttonClass("secondary", "sm", TOUCH);

/** `blocked` 가 null 이면 `data` 로 지표를 그린다. */
export function useKpi(view: WorkView, read: string): { data: KpiResponse | null; blocked: ReactNode } {
  const [loaded, setLoaded] = useState<Loaded>(NOTHING);
  const [revision, setRevision] = useState(0);
  /** 「불러오지 못했습니다」에서 다시 누른 뒤에만 알린다. */
  const again = useRef<((toast: WorkToast) => void) | null>(null);

  const query = `period=${view.state.period}&group=all`;
  useEffect(() => {
    const controller = new AbortController();
    requestKpi<KpiResponse>(`${read}?${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => {
        if (controller.signal.aborted) return;
        setLoaded({ query, data, error: null });
        again.current?.({ text: "다시 불러왔습니다." });
        again.current = null;
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ query, data: null, error: failureOf(error) });
      });
    // 기간을 빨리 바꾸면 앞 요청을 끊는다 — 늦게 온 옛 응답이 새 화면을 덮지 않는다.
    return () => controller.abort();
  }, [read, query, revision]);

  const reread = () => {
    setLoaded(NOTHING);
    setRevision((value) => value + 1);
  };

  const current = loaded.query === query ? loaded : null;
  const data = current?.data ?? null;

  let blocked: ReactNode = null;
  if (!current) {
    blocked = (
      <div className="grid gap-2 border-t border-wedly-bd p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-wedly-sub text-wedly-t2">
            불러오는 중입니다.
          </p>
          <button type="button" onClick={reread} className={PLAIN_BUTTON}>
            다시 불러오기
          </button>
        </div>
        {[0, 1, 2].map((line) => (
          <div key={line} aria-hidden="true" className="h-12 animate-pulse rounded-wedly-card bg-wedly-bg-gray motion-reduce:animate-none" />
        ))}
      </div>
    );
  } else if (current.error?.status === 403) {
    blocked = <EmptyBox title={current.error.message || "이 화면을 볼 권한이 없습니다"} />;
  } else if (!data) {
    blocked = (
      <div role="alert">
        <EmptyBox
          title="불러오지 못했습니다"
          note="인터넷 연결을 확인한 뒤 다시 불러와 주세요. 저장해 둔 기록은 그대로 있습니다."
          action={{
            label: "다시 불러오기",
            run: () => {
              again.current = view.notify;
              reread();
            },
          }}
        />
      </div>
    );
  } else if (data.asOf === null) {
    blocked = <EmptyBox title="아직 집계 전입니다" />;
  } else if (noRecord(data)) {
    blocked = (
      <EmptyBox
        title="아직 이 기간의 기록이 없습니다"
        note="기간을 늘리면 앞선 기록이 나옵니다."
        action={view.state.period === "all" ? undefined : { label: "누적으로 보기", run: () => view.go({ period: "all" }) }}
      />
    );
  }
  return { data, blocked };
}
