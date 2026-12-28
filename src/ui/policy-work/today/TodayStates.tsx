"use client";

// 「오늘 할 일」의 다른 얼굴 — 시각이 된 일 띠 · 다 끝남 · 불러오는 중 · 읽지 못함.
import { useEffect, useState } from "react";
import { MAIN_BUTTON, PLAIN_BUTTON, SMALL_BUTTON } from "./TodayBits";
import { TodayIcon } from "./TodayIcon";

const CARD = "rounded-wedly-card border border-wedly-bd bg-white shadow-wedly-resting";
/** 할 일 카드의 큰 문장과 같은 크기. */
const HEAD = "text-balance break-keep text-[26px] font-bold leading-[35px] tracking-[-0.02em] text-wedly-t1 max-[861px]:text-[20px] max-[861px]:leading-7";

/** 약속한 시각이 됐거나 오늘 마감인 일. 다른 일을 보고 있으면 바로 가는 단추를 준다. */
export function NowBar({ text, note, onGo }: { text: string; note: string; onGo?: () => void }) {
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-wedly-card border-2 border-wedly-accent bg-white px-4 py-3 shadow-wedly-resting">
      <TodayIcon name="clock" size={22} />
      <div className="min-w-0 flex-1">
        <b className="block break-keep text-wedly-section font-bold text-wedly-t1">{text}</b>
        <span className="block break-keep text-wedly-sub text-wedly-t2">{note}</span>
      </div>
      {onGo && (
        <button type="button" onClick={onGo} className={`ml-auto max-[861px]:w-full ${PLAIN_BUTTON}`}>
          지금 하기
        </button>
      )}
    </div>
  );
}

interface Go {
  label: string;
  run: () => void;
}
/** 오늘 일을 다 끝낸 화면이거나, 처음부터 할 일이 없는 화면. `also` 는 파란 단추 다음에 해도 되는 일이다. */
export function DoneCard({ title, note, counts, action, also }: { title: string; note: string; counts?: { finished: number; next: number }; action?: Go; also?: Go }) {
  return (
    <section aria-label="오늘 할 일 끝" className={`flex flex-col items-center gap-2 px-8 py-12 text-center max-[861px]:px-4 max-[861px]:py-8 ${CARD}`}>
      <span aria-hidden="true" className="mb-2 grid size-14 place-items-center rounded-full bg-wedly-green text-white">
        <TodayIcon name="ok" size={28} />
      </span>
      <h2 className={HEAD}>{title}</h2>
      <p className="max-w-[52ch] break-keep text-wedly-section leading-[22px] text-wedly-t2">{note}</p>
      {counts && (
        <div className="mt-4 grid w-full max-w-[380px] grid-cols-2 gap-3">
          <Count value={counts.finished} name="오늘 끝낸 일" />
          <Count value={counts.next} name="다음 할 일로 잡아 둔 것" />
        </div>
      )}
      {action && (
        <button type="button" onClick={action.run} className={`mt-3 ${MAIN_BUTTON}`}>
          {action.label}
        </button>
      )}
      {also && (
        <button type="button" onClick={also.run} className={`max-[861px]:w-full ${PLAIN_BUTTON}`}>
          {also.label}
        </button>
      )}
    </section>
  );
}

const Count = ({ value, name }: { value: number; name: string }) => (
  <div className="rounded-wedly-inner border border-wedly-bd bg-wedly-bg-page p-3">
    <b className="block text-wedly-value font-bold tabular-nums text-wedly-t1">{`${value.toLocaleString("ko-KR")}건`}</b>
    <span className="block break-keep text-wedly-tablehead text-wedly-t2">{name}</span>
  </div>
);

/** 오늘 할 일을 읽지 못한 화면. 빈 목록과 헷갈리지 않게 까닭과 단추를 준다. */
export function ProblemCard({ title = "오늘 할 일을 불러오지 못했어요", note = "적어 둔 내용은 그대로 있어요. 다시 불러와도 안 되면 팀장에게 알려 주세요.", retry }: { title?: string; note?: string; retry: () => void }) {
  return (
    <section role="alert" className={`flex flex-col items-center gap-2 px-8 py-12 text-center max-[861px]:px-4 max-[861px]:py-8 ${CARD}`}>
      <span aria-hidden="true" className="mb-2 grid size-14 place-items-center rounded-full bg-wedly-red text-white">
        <TodayIcon name="warn" size={28} />
      </span>
      <h2 className={HEAD}>{title}</h2>
      <p className="max-w-[52ch] break-keep text-wedly-section leading-[22px] text-wedly-t2">{note}</p>
      <button type="button" onClick={retry} className={`mt-3 ${MAIN_BUTTON}`}>
        다시 불러오기
      </button>
    </section>
  );
}

const Bone = ({ className }: { className: string }) => <div className={`rounded-wedly-input border border-wedly-bd bg-wedly-bg-sidebar shadow-wedly-resting motion-safe:animate-pulse ${className}`} />;

/** 이만큼 기다려도 안 오면 다시 불러오는 단추를 준다. */
const SLOW_MS = 10_000;

/** 불러오는 중 — 윗줄과 목록과 카드가 올 자리를 옅은 덩어리 넷으로 둔다. */
export function TodaySkeleton({ retry }: { retry: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div aria-busy="true" className="@container/work">
      <span role="status" className="sr-only">
        오늘 할 일을 불러오고 있어요
      </span>
      <div className="@container">
        <div className="grid grid-cols-[232px_minmax(0,1fr)] gap-4 max-[861px]:gap-2 @max-[1080px]:grid-cols-1">
          <Bone className="h-[118px]" />
          <Bone className="h-[118px]" />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-[336px_minmax(0,1fr)] items-start gap-4 max-[861px]:mt-3 max-[861px]:gap-3 min-[861px]:@max-[1132px]/work:grid-cols-[300px_minmax(0,1fr)] @max-[712px]/work:grid-cols-1 max-[861px]:grid-cols-1">
        <Bone className="h-[520px]" />
        <Bone className="h-[520px]" />
      </div>
      {slow && (
        <button type="button" onClick={retry} className={`mt-4 ${SMALL_BUTTON}`}>
          다시 불러오기
        </button>
      )}
    </div>
  );
}
