"use client";

// 「오늘 할 일」의 다른 얼굴 — 시각이 된 일 띠 · 다 끝남 · 불러오는 중 · 읽지 못함.
import type { ReactNode } from "react";
import { MAIN_BUTTON, Num, RING } from "./TodayBits";
import { KindTile, TodayIcon } from "./TodayIcon";
import type { TodayKind } from "./today-plan";

const CARD = "rounded-wedly-card border border-wedly-bd bg-white shadow-wedly-resting";

/** 약속한 시각이 됐거나 오늘 마감인 일. 다른 일을 보고 있으면 바로 가는 단추를 준다. */
export function NowBar({ kind, text, note, onGo }: { kind: TodayKind; text: string; note: string; onGo?: () => void }) {
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-wedly-card border-2 border-wedly-accent bg-white px-4 py-3 shadow-wedly-resting">
      <KindTile tone={kind} name={kind === "call" ? "clock" : kind} size="md" />
      <div className="min-w-0 flex-1">
        <b className="block break-keep text-wedly-section font-bold text-wedly-t1">{text}</b>
        <span className="block break-keep text-wedly-tablehead text-wedly-t2">{note}</span>
      </div>
      {onGo && (
        <button type="button" onClick={onGo} className={`ml-auto inline-flex min-h-11 items-center rounded-wedly-btn border border-wedly-bd-blue bg-wedly-bg-page px-4 text-wedly-section font-semibold text-wedly-accent-ink hover:border-wedly-accent max-[861px]:w-full max-[861px]:justify-center ${RING}`}>
          지금 하기
        </button>
      )}
    </div>
  );
}

/** 오늘 일을 다 끝낸 화면이거나, 처음부터 할 일이 없는 화면. */
export function DoneCard({ title, note, counts, action }: { title: string; note: string; counts?: { finished: number; next: number }; action?: { label: string; run: () => void } }) {
  return (
    <section aria-label="오늘 할 일 끝" className={`flex flex-col items-center gap-2 px-8 py-12 text-center max-[861px]:px-4 max-[861px]:py-8 ${CARD}`}>
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-wedly-green text-white">
        <TodayIcon name="ok" size={30} />
      </span>
      <h2 className="text-wedly-section font-bold text-wedly-t1">{title}</h2>
      <p className="max-w-[52ch] break-keep text-wedly-section leading-[22px] text-wedly-t2">{note}</p>
      {counts && (
        <div className="mt-3 grid w-full max-w-[380px] grid-cols-2 gap-3">
          <Count value={counts.finished} name="오늘 끝낸 일" />
          <Count value={counts.next} name="다음 할 일로 잡아 둔 것" />
        </div>
      )}
      {action && (
        <button type="button" onClick={action.run} className={`mt-4 ${MAIN_BUTTON}`}>
          {action.label}
        </button>
      )}
    </section>
  );
}

const Count = ({ value, name }: { value: number; name: string }) => (
  <div className="rounded-wedly-inner border border-wedly-bd bg-wedly-bg-page p-3">
    <Num value={value} unit="건" className="text-wedly-value [&>small]:text-wedly-tablehead" />
    <span className="block break-keep text-wedly-tablehead text-wedly-t2">{name}</span>
  </div>
);

/** 오늘 할 일을 읽지 못한 화면. 빈 목록과 헷갈리지 않게 까닭과 단추를 준다. */
export function ProblemCard({ title = "오늘 할 일을 불러오지 못했어요", note = "적어 둔 내용은 그대로 있어요. 다시 불러와도 안 되면 팀장에게 알려 주세요.", retry }: { title?: string; note?: string; retry: () => void }) {
  return (
    <section role="alert" className={`flex flex-col items-center gap-2 px-8 py-12 text-center max-[861px]:px-4 max-[861px]:py-8 ${CARD}`}>
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-wedly-bg-red text-wedly-red-ink">
        <TodayIcon name="warn" size={28} />
      </span>
      <h2 className="text-wedly-section font-bold text-wedly-t1">{title}</h2>
      <p className="max-w-[52ch] break-keep text-wedly-section leading-[22px] text-wedly-t2">{note}</p>
      <button type="button" onClick={retry} className={`mt-4 ${MAIN_BUTTON}`}>
        다시 불러오기
      </button>
    </section>
  );
}

const Bone = ({ className }: { className: string }) => <span className={`block rounded-wedly-btn bg-wedly-bg-gray motion-safe:animate-pulse ${className}`} />;

/** 불러오는 중 — 올 자리만 회색으로 비운다. */
export function TodaySkeleton({ children }: { children?: ReactNode }) {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        오늘 할 일을 불러오고 있어요
      </span>
      <div className="@container">
        <div className="grid grid-cols-[232px_minmax(0,1fr)] gap-4 @max-[1080px]:grid-cols-1">
          <div className={`flex h-[118px] flex-col gap-3 p-4 ${CARD}`}>
            <Bone className="h-4 w-1/2" />
            <Bone className="h-7 w-2/3" />
            <Bone className="h-2 w-full" />
          </div>
          <div className="grid grid-cols-6 gap-3 @max-[820px]:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((at) => (
              <div key={at} className={`flex h-[118px] flex-col gap-3 p-3 max-[861px]:h-[72px] ${CARD}`}>
                <Bone className="h-5 w-2/3" />
                <Bone className="h-6 w-1/3" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-[336px_minmax(0,1fr)] items-start gap-4 max-[1180px]:grid-cols-[300px_minmax(0,1fr)] max-[861px]:grid-cols-1">
        <div className={`flex flex-col gap-4 p-4 max-[861px]:order-2 ${CARD}`}>
          {["w-1/2", "w-full", "w-5/6", "w-full", "w-2/3", "w-full"].map((width, at) => (
            <Bone key={at} className={`h-5 ${width}`} />
          ))}
        </div>
        <div className={`flex min-h-[520px] flex-col gap-4 p-6 ${CARD}`}>
          <Bone className="h-9 w-1/3" />
          <Bone className="h-8 w-4/5" />
          <Bone className="h-5 w-3/5" />
          <Bone className="h-24 w-full" />
        </div>
      </div>
      {children}
    </div>
  );
}
