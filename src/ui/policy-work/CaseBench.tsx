"use client";

// 정책 한 건의 작업판 — 머리 · 정책 고르기 · 단계 막대 · 지금 할 일 · 접힌 도움 · 맨 아래 단추. 파란 단추는 맨 아래 하나다.
import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@wedly/ui-shared/ui/cn";
import { addDays } from "../../serve/policy-deadline/business-days";
import type { WorkStage } from "../../serve/policy-work/stage";
import type { WorkCase } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { BenchFoot, BenchTop, CompanyHead } from "./BenchParts";
import { CasePolicies } from "./case/CasePolicies";
import { type AnswerDraft, AnswerForm, answerCheck, answerName, EMPTY_DRAFT, StageInfo, StageLine } from "./case/StageForm";
import { StageSteps } from "./case/StageSteps";
import { ASK_WHY, StuckForm } from "./case/StuckForm";
import { DelayPicker } from "./DelayPicker";
import { dutyText } from "./duty-text";
import type { BenchProps, SlotProps, WorkMain, WorkSaved } from "./screen-types";
import { DueChip } from "./WorkBits";
import { followUpAt, type JourneySave, type JourneySaved, saveJourney, WorkRequestError } from "./work-api";
import { dayOffOf, guideDueText, lastDelayDay, workFrom } from "./work-days";
import { type BitTone, dayWithWeek, RESULT_TEXT, shortDay, stageLabel } from "./work-format";
import { dutyBefore } from "./work-rows";

const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";

/** 한 건에서 보고 있는 것. 정책을 바꿨다 돌아와도 남는다. */
interface CaseUi {
  /** 눌러서 보는 단계. null 이면 지금 단계. */
  view: WorkStage | null;
  /** 「다음: 안내」 — 기록 없이 안내 단계로 넘어갔다. */
  advanced: boolean;
  /** 「전화를 안 받음」으로 온 고객 답 — 앞 단계 안내 글을 붙이지 않는다. */
  direct: boolean;
  draft: AnswerDraft;
  reopened: boolean;
  /** 저장한 뒤에 다시 적기 시작했다. */
  touched: boolean;
  panel: "delay" | "stuck" | null;
  error: { text: string; stale: boolean } | null;
  help: boolean;
  log: boolean;
}

const FRESH: CaseUi = { view: null, advanced: false, direct: false, draft: EMPTY_DRAFT, reopened: false, touched: false, panel: null, error: null, help: false, log: false };

type SavedKind = "guide" | "go" | "hold" | "exclude" | "missed" | "delay" | "stuck" | "ask" | "slot";
/** 방금 저장한 것. 「되돌리기」는 가장 최근 하나에만 있다. */
interface Saved {
  id: string;
  /** 저장할 때의 판 번호 — 같으면 아직 다시 읽기 전이다. */
  version: number;
  kind: SavedKind;
  stage: WorkStage;
  day?: string;
  undo?: () => void;
}

/** 다시 볼 날을 잡아 그 건을 뒤로 보낸 저장. */
const POSTPONED: ReadonlySet<SavedKind> = new Set(["hold", "missed", "delay", "stuck", "ask"]);
const PAUSED: ReadonlySet<SavedKind> = new Set(["delay", "stuck", "ask"]);

interface Line {
  tag: string;
  tone: BitTone;
  text: string;
}

const NO_RECORD: Line = { tag: "기록 없음", tone: "gray", text: "이 단계는 적지 않고 다음 단계로 넘어갔습니다." };
const GUIDED: Line = { tag: "안내함", tone: "green", text: "통화에서 이 정책을 안내했습니다." };
const DECIDED_GO: Line = { tag: "신청하기로 함", tone: "green", text: "고객이 신청하기로 했습니다." };
const DECLINED: Line = { tag: "신청 안 함", tone: "yellow", text: "고객이 신청하지 않기로 했습니다." };

function savedLine({ kind, stage }: Saved): Line | null {
  const kept = `「${stageLabel(stage)}」 단계는 그대로입니다.`;
  switch (kind) {
    case "guide":
      return GUIDED;
    case "go":
      return DECIDED_GO;
    case "exclude":
      return DECLINED;
    case "hold":
      return { tag: answerName("hold"), tone: "yellow", text: `다시 연락할 날입니다. ${kept}` };
    case "missed":
      return { tag: answerName("missed"), tone: "yellow", text: `다시 걸 날입니다. ${kept}` };
    case "delay":
      return { tag: "미룸", tone: "gray", text: `다시 볼 날입니다. ${kept}` };
    case "stuck":
      return { tag: "막힘", tone: "yellow", text: `다시 볼 날입니다. ${kept}` };
    case "ask":
      return { tag: "강사에게 물어봄", tone: "yellow", text: `다시 볼 날입니다. ${kept}` };
    case "slot":
      return null;
  }
}

/** 지난 단계의 한 일. */
function pastLine(item: WorkCase, stage: WorkStage): Line | null {
  const declined = item.place === "declined";
  if (declined && stage === 3 && item.stoppedAt === 3) return DECLINED;
  if (declined && stage === 4) return { tag: "신청 안 함", tone: "yellow", text: "이 건은 신청하지 않고 끝났습니다." };
  if (declined && stage === 5) return { tag: "해당 없음", tone: "gray", text: "신청하지 않아 결과 단계가 없습니다." };
  if (item.blanks.includes(stage)) return NO_RECORD;
  if (stage === 2) return GUIDED;
  if (stage === 3) return DECIDED_GO;
  if (stage === 4) return { tag: "신청함", tone: "green", text: "신청을 마친 건입니다." };
  if (stage === 5 && item.result) return { tag: RESULT_TEXT[item.result].text, tone: RESULT_TEXT[item.result].tone, text: "결과를 남겼습니다." };
  return null;
}

function lockText(item: WorkCase): string {
  const only = "끝난 건이라 여기서는 고치지 않습니다.";
  if (item.result === "approved" || item.place === "unknown") return only;
  return `${only} 다시 하려면 「돌아보기」 단계에서 ${item.place === "declined" ? "「다시 열기」를" : "「다시 도전」을"} 누릅니다.`;
}

const noMain = () => {};

function Fold({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-t border-wedly-bg-gray">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-4 py-2 text-left text-wedly-sub font-semibold text-wedly-t1 hover:bg-wedly-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent"
      >
        {title}
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-wedly-t2", open && "rotate-180")} />
      </button>
      {open && children}
    </div>
  );
}

/** 정책 한 건의 작업판. */
export function CaseBench({ view, item, duty, done, after, nav, back, start }: BenchProps & { item: WorkCase }) {
  const [all, setAll] = useState<Record<string, CaseUi>>({});
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [slotMain, setSlotMain] = useState<{ key: string; main: WorkMain } | null>(null);
  const sending = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);
  // 알림의 「되돌리기」는 나중에 눌린다 — 그때의 판 번호를 보낸다.
  const versions = useRef<Record<string, number>>({});
  versions.current[item.id] = item.version;

  const id = item.id;
  const ui = all[id] ?? FRESH;
  const patch = (change: Partial<CaseUi>) => setAll((previous) => ({ ...previous, [id]: { ...(previous[id] ?? FRESH), ...change } }));

  const url = view.endpoints.journey;
  const { today } = view;
  const company = view.index.companies.get(item.customerKey);
  const policy = view.index.policies.get(item.bucketKey);
  const here: WorkStage = item.stage === 1 && ui.advanced ? 2 : item.stage;
  const at = ui.view ?? here;
  const slotKey = `${id}:${at}`;
  const onMain = useCallback(
    (main: WorkMain | null) => setSlotMain((previous) => (main ? { key: slotKey, main } : previous?.key === slotKey ? null : previous)),
    [slotKey],
  );

  const wantFocus = useRef(false);
  const startKind = start?.kind;
  const startAt = start?.at;
  // 목록에서 단추를 누를 때(`at` 이 바뀔 때)만 움직인다.
  useEffect(() => {
    if (!startKind) return;
    patch(startKind === "delay" ? { view: null, panel: "delay" } : { view: null });
    wantFocus.current = startKind === "record";
  }, [startKind, startAt]);
  // 지난 단계를 보던 중이면 지금 단계가 그려진 뒤에 초점을 옮긴다.
  useEffect(() => {
    if (!wantFocus.current || ui.view !== null) return;
    wantFocus.current = false;
    formRef.current?.querySelector<HTMLElement>("input, textarea, select, [aria-pressed]")?.focus();
  });

  if (!company || !policy) {
    return (
      <section className={sectionCardClass("none", "min-w-0", false)}>
        <BenchTop back={back} nav={nav} wide={view.wide} />
        <div className="grid justify-items-start gap-2 p-4">
          <p className="break-keep text-wedly-sub text-wedly-t2">고객사 · 정책 정보를 읽지 못했습니다.</p>
          <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
            다시 불러오기
          </button>
        </div>
      </section>
    );
  }

  const lines = view.data.duties?.duties.filter((row) => row.customerKey === item.customerKey && row.bucketKey === item.bucketKey) ?? [];
  const line = lines.find((row) => row.id === duty?.id) ?? lines[0] ?? null;
  const guideDue = line && (line.kind === "guide" || line.kind === "first_guide") && line.reason.startsWith("guide_") ? (line.movedFrom ?? line.dueOn) : null;

  const isDayOff = dayOffOf(view.data.daysOff);
  const next = workFrom(addDays(today, 1), isDayOff);
  const last = lastDelayDay({ stage: here, applyEnd: policy.applyEnd }, today, isDayOff);
  // 마감이 코앞이어도 「다시 연락할 날」은 다음 근무일 하나를 고를 수 있다.
  const limit = last.max >= next ? last : { max: next, closesOn: null };
  const check = answerCheck(ui.draft, { today, next, limit, isDayOff });

  const mine = saved?.id === id ? saved : null;
  const stale = !!mine && mine.kind !== "slot" && mine.version === item.version;
  const postponed = !!mine && POSTPONED.has(mine.kind);
  const paused = !!mine && PAUSED.has(mine.kind);
  const closedForm = !url || stale || postponed;
  const resting = (stale || postponed) && at === here;
  const savable = at === here || (at > here && at <= 4);
  const held = item.place === "hold" && !!item.followUpOn && item.followUpOn > today && !ui.reopened;
  const answering = at === 3 && savable && !closedForm && !held;
  const Slot = at >= 4 && savable && !closedForm ? view.slots.stages?.[at] : undefined;

  async function send(
    target: Pick<WorkCase, "customerKey" | "bucketKey" | "version">,
    body: JourneySave,
    ok: (saved: JourneySaved | undefined) => void,
    fail: (error: { text: string; stale: boolean }) => void,
  ) {
    if (sending.current || !url) return;
    sending.current = true;
    setBusy(true);
    try {
      ok(await saveJourney(url, target, body));
      view.reload();
    } catch (error) {
      fail(error instanceof WorkRequestError ? { text: error.message, stale: error.status === 409 } : { text: SAVE_FAILED, stale: false });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function undoSave(eventId: string, version: number | undefined) {
    void send(
      // 다시 읽기가 끝나기 전에 눌러도 저장 뒤의 판 번호를 보낸다.
      { customerKey: item.customerKey, bucketKey: item.bucketKey, version: Math.max(version ?? 0, versions.current[id]!) },
      { action: "undo", eventId },
      () => {
        setSaved((previous) => (previous?.id === id ? null : previous));
        view.notify({ text: `${company!.companyName} 되돌렸어요. 기록에는 「되돌림」으로 남습니다` });
      },
      (error) => view.notify({ text: error.text, tone: "error" }),
    );
  }

  function commit(body: JourneySave, kind: SavedKind, toast: string, day?: string) {
    patch({ error: null });
    void send(
      item,
      body,
      (result) => {
        const eventId = result?.eventIds?.[0];
        const undo = eventId ? () => undoSave(eventId, result?.version) : undefined;
        setSaved({ id, version: item.version, kind, stage: kind === "hold" ? 3 : here, day, undo });
        patch({ view: null, touched: false, panel: null, direct: false, reopened: false });
        view.notify({ text: `${company!.companyName} ${toast}`, undo });
      },
      (error) => patch({ error }),
    );
  }

  function slotSaved(result: WorkSaved) {
    setSaved({ id, version: item.version, kind: "slot", stage: at, undo: result.undo });
    patch({ view: null, touched: false, panel: null });
    view.notify({ text: result.text, undo: result.undo });
    view.reload();
  }

  const slotProps: SlotProps = { item, company, policy, stage: at, today, viewer: view.viewer, onMain, onSaved: slotSaved };
  const quietProps: SlotProps = { ...slotProps, onMain: noMain };
  const { like: Like, help: Help, log: Log } = view.slots;

  const step = (label: string, run: () => void): WorkMain => ({ label, on: true, why: "", busy: false, run });
  let formMain: WorkMain | null = null;
  if (!closedForm && savable) {
    if (at === 1) {
      // 고객사 · 정책 탭에서 열었을 때만. 할 일에서 연 건은 이미 그 할 일을 하는 중이다.
      const before = duty || done ? null : dutyBefore(view.index, view.state, item);
      formMain = before
        ? step(dutyText(before).title, () => view.go({ tab: "today", dutyId: before.id }))
        : step("다음: 안내", () => patch({ advanced: true, view: null }));
    } else if (at === 2) formMain = { ...step("저장하고 고객 답으로", () => commit({ action: "guide" }, "guide", "「안내」 저장했어요")), busy };
    else if (answering) {
      const { save, day } = check;
      const answer = ui.draft.answer;
      formMain = {
        label: check.label,
        on: save !== null,
        why: check.why,
        busy,
        run: () => commit(save!, answer === "no" ? "exclude" : answer!, `「${answerName(answer!)}」 저장했어요`, day || undefined),
      };
    } else if (Slot) formMain = slotMain?.key === slotKey ? slotMain.main : null;
  }

  // 저장했거나 더 할 것이 없는 건은 같은 자리가 「다음 고객」이 된다. 다시 적기 시작하면 저장 단추로 돌아온다.
  const moreToday = !postponed && !stale && !!line && line.dueOn <= today;
  const rest = item.finished ? !!mine || at === here : (at === here && held) || (!!mine && ((after?.left ?? 0) > 0 || !moreToday));
  const showRest = !!url && !!after && rest && !(formMain && (ui.touched || (item.finished && formMain.on)));

  let main: WorkMain | null = formMain;
  let hint: string | null = formMain && at === 2 ? "누르면 「안내」로 남습니다." : null;
  if (showRest) {
    main = after.left > 0 ? step(`다음 고객(남은 ${after.left}건)`, after.open) : { ...step("오늘 할 일 보기", () => view.go({ tab: "today", dutyId: null })), quiet: true };
    const again = mine?.day ?? [line?.dueOn, item.followUpOn].find((day): day is string => !!day && day > today);
    hint =
      !after.left && !moreToday
        ? "오늘 할 일을 다 했어요."
        : item.finished
          ? null
          : again
            ? `이 건은 ${shortDay(again)}에 다시 나옵니다.`
            : "이 건을 지금 이어서 하려면 위에 적으세요.";
  } else if (!formMain && url && (at < here || (at > here && at > 4))) {
    main = at > here && here < 4 ? step("신청 기록하러 가기", () => patch({ view: 4 })) : step("지금 단계 보기", () => patch({ view: null }));
  }

  const canDelay = !!url && !stale && !paused && at === here && !!line && line.dueOn <= addDays(today, 7) && last.max > today;
  const canStuck = canDelay && here < 6;
  const delayAt = { stage: here, applyEnd: policy.applyEnd, guideDue };
  const toggle = (panel: "delay" | "stuck") => patch({ panel: ui.panel === panel ? null : panel });

  const savedRow = at === here && mine ? savedLine(mine) : null;
  const past = at < here ? pastLine(item, at) : null;

  // 못 누르는 단추는 눌러도 저장하지 않고 비어 있는 첫 칸으로 데려간다.
  const goFirstEmpty = (event: MouseEvent) => {
    if ((event.target as Element | null)?.closest?.('[aria-disabled="true"]')) formRef.current?.querySelector<HTMLElement>("[data-empty]")?.focus();
  };
  const touch = () => {
    if (!ui.touched) patch({ touched: true });
  };

  return (
    <section aria-label={`${company.companyName} ${policy.title}`} className={sectionCardClass("none", "min-w-0", false)}>
      <BenchTop back={back} nav={nav} wide={view.wide} />
      <CompanyHead company={company} openCompany={view.openCompany} />
      <CasePolicies cases={view.index.casesByCompany.get(item.customerKey) ?? [item]} policies={view.index.policies} current={id} onPick={(bucketKey) => view.go({ bucket: bucketKey })} />
      <StageSteps
        item={item}
        here={here}
        at={at}
        today={today}
        stuck={mine?.kind === "stuck" || mine?.kind === "ask"}
        onPick={(stage) => patch({ view: stage === here ? null : stage, direct: false, panel: null })}
      />

      {at === here && !paused && view.data.duties === null && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
          <p className="text-wedly-sub text-wedly-t2">할 일을 읽지 못했습니다.</p>
          <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
            다시 불러오기
          </button>
        </div>
      )}
      {at === here && !paused && line && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <span className="min-w-0 break-keep text-wedly-sub text-wedly-t2">{dutyText(line).why}</span>
          <span className="flex flex-wrap items-center gap-2">
            <DueChip dueOn={line.dueOn} today={today} />
            {canStuck && (
              <button type="button" aria-expanded={ui.panel === "stuck"} onClick={() => toggle("stuck")} className={buttonClass("secondary", "xs", TOUCH)}>
                막혔어요
              </button>
            )}
          </span>
        </div>
      )}

      {canDelay && ui.panel === "delay" && (
        <div className="pt-3">
          <DelayPicker
            key={id}
            today={today}
            daysOff={view.data.daysOff}
            at={delayAt}
            busy={busy}
            onPick={(day, part) => commit({ action: "later", kind: "delay", followUpAt: followUpAt(day, part) }, "delay", `일을 ${dayWithWeek(day)}로 미뤘어요`, day)}
          />
        </div>
      )}
      {canStuck && ui.panel === "stuck" && (
        <div className="pt-3">
          <StuckForm
            key={id}
            today={today}
            daysOff={view.data.daysOff}
            at={delayAt}
            busy={busy}
            onSave={(why, day, question) =>
              commit(
                { action: "later", kind: "stuck", why, followUpAt: followUpAt(day, null), ...(question ? { memo: question } : {}) },
                why === ASK_WHY ? "ask" : "stuck",
                why === ASK_WHY ? `질문을 강사 질문함에 넣었어요. ${dayWithWeek(day)}에 다시 봅니다` : `일을 ${dayWithWeek(day)}로 미뤘어요`,
                day,
              )
            }
          />
        </div>
      )}

      <div ref={formRef} className="contents">
        {savedRow && mine && (
          <StageLine {...savedRow} day={mine.day ?? today}>
            {mine.undo && (
              <button type="button" disabled={busy} onClick={mine.undo} className={buttonClass("secondary", "xs", TOUCH)}>
                되돌리기
              </button>
            )}
          </StageLine>
        )}
        {at === here && held && !mine && (
          <StageLine tag={answerName("hold")} tone="yellow" day={item.followUpOn!} text="다시 연락할 날입니다. 그 전에 고객이 답하면 「다시 열기」를 누릅니다.">
            {url && (
              <button type="button" onClick={() => patch({ reopened: true })} className={buttonClass("secondary", "xs", TOUCH)}>
                다시 열기
              </button>
            )}
          </StageLine>
        )}

        {!resting && (
          <>
            {!closedForm && at > here && at <= 4 && !ui.direct && (
              <p className="break-keep px-4 pt-4 text-wedly-sub text-wedly-t2">
                이 건은 아직 「{stageLabel(here)}」 단계입니다. 이미 여기까지 했으면 바로 적어도 됩니다.{at === 4 && " 적지 않은 단계는 「기록 없음」으로 남습니다."}
              </p>
            )}
            {past && <StageLine {...past} />}
            {at < here && (item.result !== null || item.finished) && <p className="break-keep px-4 py-3 text-wedly-sub text-wedly-t2">{lockText(item)}</p>}
            {(at === 1 || at === 2) && (
              <StageInfo
                stage={at}
                unsure={item.fit === "need-materials" && here <= 2}
                policy={policy}
                onMissed={at === 2 && savable && !closedForm ? () => patch({ view: 3, direct: true, draft: { ...ui.draft, answer: "missed" }, touched: true }) : null}
              />
            )}
            {answering && (
              <AnswerForm
                draft={ui.draft}
                check={check}
                sub={
                  item.place === "hold"
                    ? "지난번에는 「생각해 봄」이었습니다. 전화로 다시 물어보고 이번 답을 고르세요."
                    : "아직 답을 못 들었으면 전화부터 하세요. 답을 고르면 다음에 할 일이 정해집니다."
                }
                note={here <= 2 ? guideDueText(guideDue, today, check.day) : null}
                today={today}
                max={limit.max}
                onChange={(change) => patch({ draft: { ...ui.draft, ...change }, touched: true, error: null })}
              />
            )}
            {at > here && at > 4 && (
              <div className="grid gap-1 p-4">
                <h2 className="text-wedly-section font-semibold text-wedly-t1">아직 적을 수 없음</h2>
                <p className="break-keep text-wedly-sub text-wedly-t2">
                  {here < 5 ? "신청한 기록을 먼저 남겨 주세요." : "심사 결과를 먼저 남겨 주세요."}
                  {at === 5 ? " 그다음 여기서 선정, 탈락, 포기를 적습니다. 신청 전에 그만두었으면 「신청 안 함」으로 남깁니다." : " 그다음 여기서 막힌 점과 다음에 쓸 요령을 적습니다."}
                </p>
              </div>
            )}
            {Slot && (
              // 조각 안에 적기 시작한 것도 「다시 적음」이다.
              <div className="contents" onChange={touch} onClick={(event) => (event.target as Element | null)?.closest?.("[aria-pressed]") && touch()}>
                <Slot key={slotKey} {...slotProps} />
              </div>
            )}
            {!Slot && at === 6 && at === here && item.place === "declined" && <p className="break-keep p-4 text-wedly-sub text-wedly-t2">신청하지 않고 끝난 건입니다.</p>}
          </>
        )}
      </div>

      {ui.error && (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
          <p role="alert" className="break-keep text-wedly-sub text-wedly-red-ink">
            {ui.error.text}
          </p>
          {ui.error.stale && (
            <button
              type="button"
              onClick={() => {
                patch({ error: null });
                view.reload();
              }}
              className={buttonClass("secondary", "sm", TOUCH)}
            >
              다시 불러오기
            </button>
          )}
        </div>
      )}

      {Like && <Like key={id} {...quietProps} />}
      {Help && (
        <Fold title="단계 도움" open={ui.help} onToggle={() => patch({ help: !ui.help })}>
          <Help key={id} {...quietProps} />
        </Fold>
      )}
      {Log && (
        <Fold title="이 건의 기록" open={ui.log} onToggle={() => patch({ log: !ui.log })}>
          <Log key={id} {...quietProps} />
        </Fold>
      )}

      <div className="contents" onClick={goFirstEmpty}>
        <BenchFoot
          main={main}
          hint={hint}
          count={after ? { saved: after.saved, total: after.saved + after.left + (!done && line && line.dueOn <= today ? 1 : 0) } : null}
          delay={canDelay ? { open: ui.panel === "delay", toggle: () => toggle("delay") } : null}
        />
      </div>
    </section>
  );
}
