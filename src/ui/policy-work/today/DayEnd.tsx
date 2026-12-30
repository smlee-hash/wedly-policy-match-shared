"use client";

// 오늘 할 일을 모두 끝냈을 때 할 일 카드 자리에 보이는 칸.
import { RiCheckLine } from "@remixicon/react";
import { ProgressTrack } from "@wedly/ui-shared/design/progress";
import { Panel, Sheet } from "../kit";
import { longDay } from "../work-format";
import type { DayAgain, DayCover } from "./day-types";

export function DayEnd({ cover, again, loose = false }: { cover: DayCover; again: DayAgain | null; loose?: boolean }) {
  const when = again ? `${longDay(again.day)}${again.more ? "부터" : "에"}` : "다음 근무일에";
  return (
    // 시안처럼 카드와 같은 `job` 자리다. 마지막 일을 끝낸 뒤에도 부르는 쪽이 이 자리로 화면을 옮긴다.
    <div id="job" className="min-w-0">
      <Panel label="오늘 할 일 끝" flat>
        <Sheet className="flex flex-col items-start gap-4 p-6">
          <span aria-hidden className="flex size-10 items-center justify-center rounded-2lg bg-accent-500 text-text-white">
            <RiCheckLine className="size-5" />
          </span>
          <div>
            <h2 className="text-title-1-semibold tracking-tight text-text-primary">{loose ? "담당 없는 할 일이 남아 있지 않습니다" : "오늘 할 일을 모두 끝냈습니다"}</h2>
            <p className="mt-1 break-keep text-body-regular text-text-secondary">
              {loose ? (
                cover.all > 0 ? `담당 없는 고객 ${cover.all}곳은 담당이 정해지면 할 일이 나옵니다.` : "담당 없는 고객이 없습니다."
              ) : (
                <>
                  내 고객 {cover.all}곳 가운데 {cover.dated}곳은 다음 날짜를 정했습니다. {cover.checking}곳은 AI가 맞는 정책을 확인하고 있습니다.
                  {cover.quiet > 0 && ` 연락 끊긴 고객 ${cover.quiet}곳에는 ${when} 다시 전화합니다.`}
                </>
              )}
            </p>
          </div>
          <ProgressTrack percentage={100} />
        </Sheet>
      </Panel>
    </div>
  );
}
