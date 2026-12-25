"use client";

// 「내 성과」 — 카드 넷과 「동료와 견주기」. 읽는 주소는 앱이 주고, 누가 보는지는 서버가 정한다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { KpiResponse } from "../../../serve/consulting-kpi/types";
import { failureOf, requestKpi, type KpiFailure } from "../../consulting-kpi/kpi-api";
import { PLAIN_FILL, TONE_FILL, TONE_TEXT, labelsStacked } from "../../consulting-kpi/kpi-view";
import { buttonClass, sectionCardClass } from "../../policy-deadline/classes";
import { TOUCH } from "../../policy-deadline/DeadlineBits";
import type { WorkToast, WorkView } from "../screen-types";
import { Chip, EmptyBox } from "../WorkBits";
import { PeerTable } from "./PeerTable";
import { OWN_KEYS, careOf, carePatch, headText, lateCount, latePatch, noRecord, ownCard, type OwnCard } from "./owner-view";

interface Loaded {
  query: string;
  data: KpiResponse | null;
  error: KpiFailure | null;
}
const NOTHING: Loaded = { query: "", data: null, error: null };

const PLAIN_BUTTON = buttonClass("secondary", "sm", TOUCH);
/** 승인 시안의 「챙길 곳 N곳 보기」는 단추 상자가 아니라 파란 글이다. */
const CARE_LINK = `self-start rounded-wedly-input py-1.5 text-wedly-sub font-medium text-wedly-accent-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`;

const clamp = (value: number): number => Math.min(100, Math.max(0, value));

function Mark({ at, text, color, below }: { at: number; text: string; color: string; below?: boolean }) {
  const left = `${clamp(at)}%`;
  return (
    <>
      <span aria-hidden="true" className={cn("absolute -bottom-1 -top-1 w-0.5", color)} style={{ left }} />
      {/* 글자는 막대 끝에서 밖으로 나가지 않게 위치만큼 왼쪽으로 당긴다. */}
      <span
        className={cn("absolute whitespace-nowrap text-wedly-hint text-wedly-t2", below ? "top-full mt-1" : "bottom-full mb-1")}
        style={{ left, transform: `translateX(-${clamp(at)}%)` }}
      >
        {text}
      </span>
    </>
  );
}

function Card({ view, card }: { view: WorkView; card: OwnCard }) {
  const care = card.uncollected ? null : careOf(view, card.key);
  const stacked = !card.uncollected && card.average !== null && card.best !== null && labelsStacked(card.average, card.best);
  return (
    <div data-kpi={card.key} className="flex min-w-0 flex-col gap-2 bg-white p-4">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-keep text-wedly-sub font-semibold text-wedly-t1">{card.label}</span>
        {!card.uncollected && card.chip && <Chip text={card.chip} tone="gray" />}
      </p>
      {card.uncollected ? (
        <p className="break-keep text-wedly-sub text-wedly-t2">외부 컨설턴트의 통화 기록은 아직 모이지 않아 비교하지 않습니다.</p>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-wedly-value font-semibold tabular-nums text-wedly-t1">
              {card.value === null ? "—" : `${card.value}%`}
            </span>
            {card.diff && card.tone && <span className={cn("text-wedly-sub font-semibold", TONE_TEXT[card.tone])}>{card.diff}</span>}
            {card.chip === null && <span className="text-wedly-sub text-wedly-t2">전체 평균</span>}
          </p>
          <div className={cn("relative mt-5 h-2 rounded-full bg-wedly-bg-sidebar", stacked ? "mb-5" : "mb-1")}>
            {card.value !== null && (
              <span
                aria-hidden="true"
                className={cn("absolute inset-y-0 left-0 rounded-full", card.tone ? TONE_FILL[card.tone] : PLAIN_FILL)}
                style={{ width: `${clamp(card.value)}%` }}
              />
            )}
            {card.average !== null && <Mark at={card.average} text={`평균 ${card.average}`} color="bg-wedly-navy" />}
            {card.best !== null && <Mark at={card.best} text={`1위 ${card.best}`} color="bg-wedly-accent" below={stacked} />}
          </div>
          <p className="break-keep text-wedly-hint text-wedly-t2">{card.say}</p>
          {care &&
            (care.count > 0 ? (
              <button
                type="button"
                aria-label={`${card.label} 챙길 곳 ${care.count}곳 보기`}
                onClick={() => view.go(carePatch(view.viewer, care.quick), "push")}
                className={CARE_LINK}
              >
                {`챙길 곳 ${care.count}곳 보기`}
              </button>
            ) : (
              <p className="text-wedly-hint text-wedly-t2">챙길 곳 없음</p>
            ))}
        </>
      )}
    </div>
  );
}

export function MyKpi({ view, read }: { view: WorkView; read: string }) {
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
  const late = lateCount(view);

  let body: ReactNode;
  if (!current) {
    body = (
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
    body = <EmptyBox title={current.error.message || "이 화면을 볼 권한이 없습니다"} />;
  } else if (!data) {
    body = (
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
    body = <EmptyBox title="아직 집계 전입니다" />;
  } else if (noRecord(data)) {
    body = (
      <EmptyBox
        title="아직 이 기간의 기록이 없습니다"
        note="기간을 늘리면 앞선 기록이 나옵니다."
        action={view.state.period === "all" ? undefined : { label: "누적으로 보기", run: () => view.go({ period: "all" }) }}
      />
    );
  } else {
    body = (
      <>
        {view.signals === null && (
          <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
            <p role="alert" className="text-wedly-sub text-wedly-t2">
              신호를 읽지 못했습니다
            </p>
            <button type="button" onClick={view.reload} className={PLAIN_BUTTON}>
              다시 불러오기
            </button>
          </div>
        )}
        <div className="grid grid-cols-4 gap-px border-y border-wedly-bd bg-wedly-bd max-[861px]:grid-cols-2">
          {OWN_KEYS.map((key) => (
            <Card key={key} view={view} card={ownCard(data, key)} />
          ))}
        </div>
        <PeerTable data={data} />
      </>
    );
  }

  return (
    <section aria-label="내 성과" className={sectionCardClass("none")}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-wedly-section font-semibold text-wedly-t1">내 성과</h2>
          {data?.asOf && <p className="break-keep text-wedly-sub text-wedly-t2">{headText(data.asOf, view.state.period)}</p>}
        </div>
        {late === null ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-wedly-sub text-wedly-t2">할 일을 읽지 못했습니다</p>
            <button type="button" onClick={view.reload} className={PLAIN_BUTTON}>
              다시 불러오기
            </button>
          </div>
        ) : (
          late > 0 && (
            <button type="button" onClick={() => view.go(latePatch(view.viewer), "push")} className={buttonClass("primary", "sm", TOUCH)}>
              {`밀린 일 ${late}건 보기`}
            </button>
          )
        )}
      </div>
      {body}
    </section>
  );
}
