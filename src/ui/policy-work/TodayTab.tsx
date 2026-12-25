"use client";

// 「오늘 할 일」 — 왼쪽은 밀림 · 오늘 차례의 줄, 오른쪽은 고른 건의 작업판. 저장해서 줄이 목록에서 빠져도 그 건에 머문다.
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { DutyDone, DutyGroup, DutyLine } from "../../serve/policy-work/duty";
import { caseId } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { Bench } from "./Bench";
import { dutyText } from "./duty-text";
import type { WorkView } from "./screen-types";
import { DoneRow, DutyRow, IdleRow, NowCard, RoomRow } from "./today/TodayRows";
import { dayOffOf, dutyDelayAt, lastDelayDay } from "./work-days";
import { dayWithWeek, shortDay } from "./work-format";
import { afterSaved, idleWhy, isCaseDuty, isStageDuty, type TodayGroups, todayGroups, waitingCases, waitingRooms } from "./work-rows";
import { EmptyBox, GroupHead, StageTag, Tag, TwoPane } from "./WorkBits";

const GROUP_NAMES: Record<DutyGroup, string> = {
  start: "새 고객 시작",
  policy: "마감 가까운 정책",
  contact: "오늘 연락",
  money: "결과·성공보수",
  fill: "빠진 것 채우기",
};

/** 마지막으로 연 줄과 그때의 목록. 저장 뒤 다시 읽으면 줄이 사라지므로 붙들어 둔다. */
interface Held {
  id: string;
  line: DutyLine;
  before: TodayGroups;
  key: string;
}

type StartKind = "record" | "delay";

export function TodayTab({ view }: { view: WorkView }) {
  const { data, index, state, today, viewer, wide } = view;
  const groups = useMemo(() => todayGroups(index, state, today), [index, state, today]);
  const queue = useMemo(() => (groups ? [...groups.late, ...groups.today.flatMap((g) => g.lines)] : []), [groups]);
  const [heldState, setHeld] = useState<Held | null>(null);
  /** 작업판에서 같은 고객의 다른 정책을 골랐는데 그 정책의 할 일 줄이 없을 때. */
  const [picked, setPicked] = useState<{ id: string; bucketKey: string } | null>(null);
  const [start, setStart] = useState<{ id: string; kind: StartKind; at: number } | null>(null);
  /** 주소로 뒤 날짜 할 일을 골라 들어오면 그 줄이 든 묶음을 펴 둔다. */
  const [fold, setFold] = useState<{ q: string; soon?: boolean; later?: boolean }>(() => ({
    q: state.q,
    soon: groups?.soon.some((d) => d.id === state.dutyId) || undefined,
  }));
  const [doneOpen, setDoneOpen] = useState(false);
  const starts = useRef(0);
  const seen = useRef<string | null>(null);

  const filterKey = `${state.owner}\n${state.q}`;
  const held = heldState?.key === filterKey ? heldState : null;
  const searching = state.q.trim() !== "";
  const folded = fold.q === state.q ? fold : null;
  const soonOpen = folded?.soon ?? (searching || state.when === "soon");
  const laterOpen = folded?.later ?? (searching || state.when === "later");

  const lines = data.duties?.duties ?? [];
  const idle = useMemo(() => waitingCases(index, state, today), [index, state, today]);
  // 할 일 없는 건은 건 번호가 곧 고른 값이다. 저장해 할 일이 생겨도 작업판은 그대로 둔다.
  const known = (id: string) => id === held?.id || lines.some((d) => d.id === id) || !!groups?.done.some((d) => d.id === id) || index.cases.has(id);
  const first = queue[0] ?? (soonOpen ? groups?.soon[0] : undefined) ?? (laterOpen ? idle[0] : undefined);
  const candidates = [state.dutyId, ...(wide ? [held?.id, first?.id] : [])];
  const selectedId = groups ? (candidates.find((id): id is string => !!id && known(id)) ?? null) : null;
  const live = lines.find((d) => d.id === selectedId) ?? null;

  useEffect(() => {
    if (!live || !groups) return;
    // 뒤 날짜로 밀린 줄은 밀기 전 차례를 지킨다 — 다음 고객을 그 차례에서 고른다.
    const before = held?.id !== live.id || queue.some((d) => d.id === live.id) ? groups : held.before;
    if (held && held.id === live.id && held.line === live && held.before === before) return;
    setHeld({ id: live.id, line: live, before, key: filterKey });
  }, [live, groups, queue, held, filterKey]);

  useEffect(() => {
    if (selectedId) seen.current = selectedId;
  }, [selectedId]);

  const release = () => {
    setHeld(null);
    setPicked(null);
    setStart(null);
  };

  const open = (id: string, kind?: StartKind) => {
    if (id !== selectedId) setHeld(null);
    setPicked(null);
    setStart(kind ? { id, kind, at: ++starts.current } : null);
    if (wide || selectedId) return view.go({ dutyId: id });
    view.go({ dutyId: id }, "push");
  };

  const alone = (body: ReactNode) => (
    <section aria-label="목록" className={sectionCardClass("none")}>
      {body}
    </section>
  );

  if (!groups) return alone(<EmptyBox title="할 일을 읽지 못했습니다" action={{ label: "다시 불러오기", run: view.reload }} />);

  const { finished } = groups;
  // 휴대폰은 작업판을 저절로 열지 않고, 방금 본 줄(없으면 첫 줄)에 표시만 남긴다.
  const listed = [...queue, ...(soonOpen ? groups.soon : []), ...(laterOpen ? idle : []), ...(doneOpen ? finished : [])];
  const marked = selectedId ?? listed.find((row) => row.id === seen.current)?.id ?? first?.id;
  const done = groups.done.find((d) => d.id === selectedId) ?? null;

  const waiting = view.rooms?.waiting;
  const rooms = waitingRooms(waiting ?? [], state);
  const filtered = searching || state.owner !== "";
  // 방금 미룬 건을 보고 있으면 목록이 비어도 작업판을 닫지 않는다.
  const nothing = !queue.length && !groups.soon.length && !idle.length && !finished.length && !rooms.length && !done;

  if (nothing && viewer.manager && state.owner === viewer.name && !data.companies.some((c) => c.owner === viewer.name)) {
    return alone(<EmptyBox title="내 담당 고객사가 없습니다" note="담당 고르기를 「전체」로 바꾸면 모든 고객사가 나옵니다." action={{ label: "전체 보기", run: () => view.go({ owner: "" }) }} />);
  }
  if (nothing && filtered) {
    return alone(
      <EmptyBox title="찾는 조건에 맞는 곳이 없습니다" note={searching ? `찾는 말: ${state.q.trim()}` : undefined} action={{ label: "조건 지우기", run: () => view.go({ q: "", owner: "" }) }} />,
    );
  }

  const duty = live ?? (held && held.id === selectedId ? held.line : null);
  const opened = selectedId ? index.cases.get(selectedId) : undefined;
  const customerKey = duty?.customerKey ?? done?.customerKey ?? opened?.customerKey;
  const other = picked && picked.id === selectedId ? picked.bucketKey : null;
  const shownKey = other ?? duty?.bucketKey ?? done?.bucketKey ?? opened?.bucketKey;
  const item = customerKey && shownKey ? (index.cases.get(caseId(customerKey, shownKey)) ?? null) : null;

  const after = selectedId
    ? {
        left: afterSaved(groups, selectedId).left,
        saved: finished.length,
        open: () => {
          const { next } = afterSaved(held?.id === selectedId ? held.before : groups, selectedId);
          const target = next && queue.some((d) => d.id === next.id) ? next : afterSaved(groups, selectedId).next;
          release();
          view.go({ dutyId: target?.id ?? null });
        },
      }
    : null;

  const benchView: WorkView = {
    ...view,
    go: (patch, how) => {
      // 작업판의 「이 고객사의 정책」은 이 탭 안에서 건만 바꾼다.
      if (patch.bucket && selectedId) {
        const line = lines.find((d) => d.customerKey === customerKey && d.bucketKey === patch.bucket && isStageDuty(d.kind));
        return line ? open(line.id) : setPicked({ id: selectedId, bucketKey: patch.bucket });
      }
      if (patch.dutyId === null) release();
      // 되돌려 그 할 일로 돌아갈 때, 골라 둔 다른 정책이 화면에 남지 않는다.
      else if (patch.dutyId) setPicked(null);
      view.go(patch, how);
    },
  };

  const at = queue.findIndex((d) => d.id === selectedId);
  const step = (to: number) => {
    const line = queue[to];
    return line ? () => open(line.id) : null;
  };

  const bench = selectedId && (duty || done || item) && (
    <section aria-label="고른 건" className="min-w-0">
      <Bench
        key={selectedId}
        view={benchView}
        item={item}
        duty={other ? null : duty}
        done={other ? null : done}
        after={after}
        nav={at < 0 || queue.length < 2 ? null : { at, total: queue.length, prev: step(at - 1), next: step(at + 1) }}
        back={{
          label: "목록",
          run: () => {
            release();
            view.go({ dutyId: null });
          },
        }}
        start={start && start.id === selectedId ? { kind: start.kind, at: start.at } : null}
      />
    </section>
  );

  const isDayOff = dayOffOf(data.daysOff);
  const canDelay = (line: DutyLine): boolean => {
    const staged = line.bucketKey && isStageDuty(line.kind) ? index.cases.get(caseId(line.customerKey, line.bucketKey)) : undefined;
    if (!(staged ? view.endpoints.journey : view.endpoints.duty)) return false;
    const applyEnd = line.applyEnd ?? index.policies.get(line.bucketKey ?? "")?.applyEnd ?? null;
    // 단계 할 일이 아니어도 접수가 끝나지 않은 정책이면 마감을 넘겨 미룰 수 없다.
    const at = staged ? { stage: staged.stage, applyEnd } : dutyDelayAt(line, today);
    return lastDelayDay(at, today, isDayOff).max > today;
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      view.notify({ text: "보낼 글을 복사했습니다. 카톡에 붙여 넣으세요." });
    } catch {
      view.notify({ text: "글을 복사하지 못했습니다. 다시 눌러 주세요.", tone: "error" });
    }
  };

  const row = (line: DutyLine) => (
    <DutyRow
      key={line.id}
      line={line}
      today={today}
      manager={viewer.manager}
      phone={index.companies.get(line.customerKey)?.phone ?? null}
      selected={line.id === marked}
      canDelay={canDelay(line)}
      onOpen={() => open(line.id)}
      onRecord={() => open(line.id, "record")}
      onDelay={() => open(line.id, "delay")}
      onCopy={(text) => void copy(text)}
    />
  );

  const doneTag = (entry: DutyDone) => {
    if (entry.againOn) return <Tag tone="blue">{shortDay(entry.againOn)}에 다시</Tag>;
    const ended = entry.bucketKey ? index.cases.get(caseId(entry.customerKey, entry.bucketKey)) : undefined;
    return ended ? <StageTag item={ended} /> : <Tag tone="green">끝냄</Tag>;
  };

  const toggle = (name: "soon" | "later", to: boolean) => setFold({ ...(folded ?? { q: state.q }), [name]: to });

  let head: ReactNode = null;
  if (queue.length > 0) {
    head = <NowCard line={queue[0]!} today={today} done={finished.length} total={finished.length + queue.length} wide={wide} onOpen={() => open(queue[0]!.id)} />;
  } else if (!filtered) {
    const soon = groups.soon[0];
    if (data.failed.length > 0 || (data.duties?.failed.length ?? 0) > 0) {
      // 못 읽은 고객이 있으면 다 끝냈다고 말하지 않는다.
      head = <EmptyBox title="일부 고객의 할 일을 읽지 못했습니다" action={{ label: "다시 불러오기", run: view.reload }} />;
    } else if (rooms.length > 0) {
      head = (
        <EmptyBox
          title="고객 일은 모두 끝냈습니다"
          note={`고객이 답을 기다리는 팀채팅방이 ${rooms.length}곳 있습니다.`}
          action={{ label: "팀채팅방 보기", run: () => view.go({ tab: "rooms", company: null, dutyId: null }) }}
        />
      );
    } else {
      // 할 일이 하나도 없고 끝낸 것도 없으면 아직 생긴 적이 없는 것으로 본다(state-06).
      const none = !finished.length && !data.duties?.duties.length;
      const next = none
        ? "새 정책을 찾거나 기한이 되면 여기에 나옵니다."
        : soon && `다음은 ${dayWithWeek(soon.dueOn)} ${soon.companyName} · ${dutyText(soon, view.today).title}입니다.`;
      head = (
        <EmptyBox
          title={finished.length ? `오늘 ${finished.length}건을 다 끝냈어요` : none ? "아직 오늘 할 일이 없습니다" : "오늘 할 일이 없습니다"}
          note={[isDayOff(today) && "오늘은 쉬는 날입니다.", next].filter(Boolean).join(" ")}
          action={
            // 아직 생긴 일이 없는 화면에는 늘 「다음 7일 보기」를 둔다(state-06).
            none || (soon && !soonOpen)
              ? { label: "다음 7일 보기", run: () => toggle("soon", true) }
              : soon
                ? undefined
                : { label: "고객사 보기", run: () => view.go({ tab: "company", company: null, dutyId: null }) }
          }
        />
      );
    }
  }

  const list = (
    <>
      {head}
      {groups.late.length > 0 && (
        <>
          <GroupHead name="밀림" count={groups.late.length} />
          {groups.late.map((line) => row(line))}
        </>
      )}
      {groups.today.length > 0 && (
        <>
          <GroupHead name="오늘" count={queue.length - groups.late.length} />
          {groups.today.map(({ group, lines: grouped }) => (
            <Fragment key={group}>
              <GroupHead level={2} name={GROUP_NAMES[group]} count={grouped.length} />
              {grouped.map((line) => row(line))}
            </Fragment>
          ))}
        </>
      )}
      {waiting === null && (
        <div className="flex flex-wrap items-center gap-2 border-t border-wedly-bg-gray px-4 py-3">
          <p className="break-keep text-wedly-sub text-wedly-t2">답해야 할 팀채팅방을 읽지 못했습니다</p>
          <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
            다시 불러오기
          </button>
        </div>
      )}
      {rooms.length > 0 && (
        <>
          <GroupHead name="답해야 할 팀채팅방" count={rooms.length} unit="곳" />
          {rooms.map((room) => (
            <RoomRow
              key={room.id}
              room={room}
              manager={viewer.manager}
              onOpen={() => view.go({ tab: "rooms", company: room.customerKey && index.companies.has(room.customerKey) ? room.customerKey : null, dutyId: null })}
            />
          ))}
        </>
      )}
      {groups.soon.length > 0 && (
        <>
          <GroupHead name="다음 7일" count={groups.soon.length} open={soonOpen} onToggle={() => toggle("soon", !soonOpen)} />
          {soonOpen && groups.soon.map((line) => row(line))}
        </>
      )}
      {idle.length > 0 && (
        <>
          <GroupHead name="아직 차례 아님" count={idle.length} open={laterOpen} onToggle={() => toggle("later", !laterOpen)} />
          {laterOpen &&
            idle.map((waitingCase) => (
              <IdleRow
                key={waitingCase.id}
                companyName={index.companies.get(waitingCase.customerKey)!.companyName}
                policyTitle={index.policies.get(waitingCase.bucketKey)?.title ?? ""}
                why={idleWhy(waitingCase)}
                owner={viewer.manager ? index.companies.get(waitingCase.customerKey)!.owner : null}
                selected={waitingCase.id === marked}
                today={today}
                onOpen={() => open(waitingCase.id)}
                onRecord={() => open(waitingCase.id, "record")}
              />
            ))}
        </>
      )}
      {finished.length > 0 && (
        <>
          <GroupHead name={`오늘 끝낸 ${finished.length}건`} open={doneOpen} onToggle={() => setDoneOpen(!doneOpen)} />
          {doneOpen &&
            finished.map((entry) => (
              <DoneRow
                key={entry.id}
                done={entry}
                policyTitle={(isCaseDuty(entry) && entry.bucketKey && index.policies.get(entry.bucketKey)?.title) || null}
                tag={doneTag(entry)}
                selected={entry.id === marked}
                onOpen={() => open(entry.id)}
              />
            ))}
        </>
      )}
    </>
  );

  if (!bench) return alone(list);
  return <TwoPane wide={wide} opened listLabel="목록" left={list} right={bench} />;
}
