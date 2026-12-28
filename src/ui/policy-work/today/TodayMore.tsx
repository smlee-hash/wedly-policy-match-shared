"use client";

// 「오늘 할 차례」 맨 아래 접힘 — 답할 팀채팅방 · 다음 7일 · 맞는 정책을 확인하는 고객 · 아직 차례가 아닌 고객. 오늘 일은 아니지만 빠지지 않게 자리를 남긴다.
import type { ReactNode } from "react";
import type { DutyLine } from "../../../serve/policy-work/duty";
import type { WorkCompany } from "../../../serve/policy-work/types";
import type { WaitingRoom, WorkView } from "../screen-types";
import { shortDay } from "../work-format";
import { CHECKING_TEXT, idleWhy } from "../work-rows";
import { Fold, TEXT_BUTTON } from "./TodayBits";
import { listName, shortTitle, waitLabel } from "./today-text";

type IdleCase = Parameters<typeof idleWhy>[0];

export interface TodayMoreProps {
  view: Pick<WorkView, "index" | "today" | "go" | "retry" | "viewer">;
  /** 답을 기다리는 팀채팅방. 읽지 못했으면 null. */
  rooms: WaitingRoom[] | null;
  soon: DutyLine[];
  /** AI 가 맞는 정책을 확인하고 있어 안내할 일을 아직 내지 않은 고객. */
  checking: WorkCompany[];
  idle: IdleCase[];
  currentId: string | null;
  onPick: (id: string) => void;
}

export function TodayMore({ view, rooms, soon, checking, idle, currentId, onPick }: TodayMoreProps) {
  const { index, today, go } = view;
  const openRoom = ({ customerKey }: WaitingRoom) => go({ tab: "rooms", company: customerKey && index.companies.has(customerKey) ? customerKey : null, dutyId: null });
  return (
    <>
      {rooms === null && (
        <div role="alert" className="mt-1.5 flex items-center gap-2 border-t border-wedly-bd px-2 pt-2 text-wedly-tablehead text-wedly-t2">
          <p className="min-w-0 flex-1 break-keep">답할 팀채팅방을 읽지 못했어요</p>
          <button type="button" onClick={() => void view.retry()} className={TEXT_BUTTON}>
            다시 불러오기
          </button>
        </div>
      )}
      {rooms !== null && rooms.length > 0 && (
        <Fold title={`답할 팀채팅방 ${rooms.length}곳`}>
          {rooms.map((room) => (
            <MoreRow key={room.id} name={room.companyName.trim() || "이름 모르는 고객"} note={`${waitLabel(room.waitedMinutes)}${room.last ? ` · ${room.last}` : ""}`} label="답하기" onClick={() => openRoom(room)} />
          ))}
        </Fold>
      )}
      {soon.length > 0 && (
        <Fold title={`다음 7일에 할 일 ${soon.length}건`} open={soon.some((line) => line.id === currentId)}>
          {soon.map((line) => (
            <MoreRow key={line.id} name={listName(line)} note={`${shortDay(line.dueOn)} · ${shortTitle(line, today)}`} label="미리 하기" onClick={() => onPick(line.id)} />
          ))}
        </Fold>
      )}
      {checking.length > 0 && (
        <Fold title={`AI가 맞는 정책을 확인하는 고객 ${checking.length}곳`}>
          {checking.map(({ customerKey, companyName }) => (
            <MoreRow
              key={customerKey}
              name={companyName || "이름 모르는 고객"}
              note={CHECKING_TEXT}
              label="보기"
              onClick={() => go({ tab: "company", company: customerKey, bucket: null, dutyId: null })}
            />
          ))}
        </Fold>
      )}
      {idle.length > 0 && (
        <Fold title={`아직 차례가 아닌 정책 ${idle.length}건`}>
          {idle.map((item) => (
            <MoreRow
              key={item.id}
              name={index.companies.get(item.customerKey)?.companyName || "이름 모르는 고객"}
              note={[index.policies.get(item.bucketKey)?.title, idleWhy(item)].filter(Boolean).join(" · ")}
              label="보기"
              onClick={() => go({ tab: "company", company: item.customerKey, bucket: item.bucketKey, dutyId: null })}
            />
          ))}
        </Fold>
      )}
    </>
  );
}

function MoreRow({ name, note, label, onClick }: { name: string; note: ReactNode; label: string; onClick: () => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 py-1.5">
      <div className="min-w-0">
        <b className="block break-keep text-wedly-sub font-semibold text-wedly-t1">{name}</b>
        <p className="line-clamp-2 break-keep text-wedly-tablehead text-wedly-t2">{note}</p>
      </div>
      <button type="button" aria-label={`${name} ${label}`} onClick={onClick} className={TEXT_BUTTON}>
        {label}
      </button>
    </div>
  );
}
