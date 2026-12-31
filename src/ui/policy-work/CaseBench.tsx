"use client";

// 정책 한 건의 작업판 — 머리 · 정책 고르기 · 단계 막대 · 지금 할 일 · 접힌 도움 · 맨 아래 단추. 파란 단추는 맨 아래 하나다.
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { daysBetween } from "../../customer-outcome/judgment";
import { recordUse, StageHelp } from "../policy-case";
import { stageKey } from "../policy-case/copy";
import { addDays } from "../../serve/policy-deadline/business-days";
import type { WorkStage } from "../../serve/policy-work/stage";
import type { WorkCase } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { useSolvedField } from "../policy-journey/review/solved-field";
import { BenchFoot, BenchTop, CompanyHead, TodoHead } from "./BenchParts";
import { allSavedToday, draftName, lockText, pastLine, PAUSED, POSTPONED, type Saved, type SavedKind, savedLine } from "./case/case-lines";
import { type CaseUi, FRESH, freshAnswer } from "./case/case-ui";
import { CasePolicies } from "./case/CasePolicies";
import { Fold } from "./case/Fold";
import { AnswerForm, answerCheck, answerName, MEMO_MAX, StageInfo, StageLine } from "./case/StageForm";
import { StageSteps } from "./case/StageSteps";
import { ASK_WHY, StuckForm } from "./case/StuckForm";
import { useHelpFold } from "./case/use-help-fold";
import { DelayPicker } from "./DelayPicker";
import { dutyText } from "./duty-text";
import { SimilarCases } from "./KnowhowFolds";
import { WithLastCalls } from "./LastCalls";
import type { BenchProps, SlotProps, WorkMain, WorkSaved } from "./screen-types";
import { NoFitFold } from "./NoFitFold";
import { PolicyDue } from "./PolicyPanel";
import { followUpAt, type JourneySave, type JourneySaved, saveJourney, WorkRequestError } from "./work-api";
import { dayOffOf, guideDueText, lastDelayDay, workFrom } from "./work-days";
import { LATEST, useDraft } from "./work-drafts";
import { dayWithWeek, shortDay, stageLabel } from "./work-format";
import { askDuty, dutyBefore, isBenchDuty } from "./work-rows";

const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";

const noMain = () => {};

/** 지난 단계에서 「이 단계로 되돌리기」를 누르면 돌아갈 자리. 돌아보기와 결과는 되돌리지 않는다. */
const REWIND_TO: Partial<Record<WorkStage, "found" | "guided" | "decided">> = { 2: "found", 3: "guided", 4: "decided" };

/** 정책 한 건의 작업판. */
export function CaseBench({ view, item, duty, done, after, nav, back, start, under }: BenchProps & { item: WorkCase }) {
  const [all, setAll] = useState<Record<string, CaseUi>>({});
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [slotMain, setSlotMain] = useState<{ key: string; main: WorkMain } | null>(null);
  const sending = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);

  const id = item.id;
  const ui = all[id] ?? FRESH;
  const patch = (change: Partial<CaseUi>) => setAll((previous) => ({ ...previous, [id]: { ...(previous[id] ?? FRESH), ...change } }));
  const answerKey = `case:${id}`;
  const [kept, setKept] = useDraft(view.drafts, answerKey, freshAnswer);
  const [helpOpen, toggleHelp] = useHelpFold(view.viewer.name);
  const solved = useSolvedField(id);

  const url = view.endpoints.journey;
  const { today } = view;
  const company = view.index.companies.get(item.customerKey);
  const policy = view.index.policies.get(item.bucketKey);
  const here: WorkStage = item.stage === 1 && ui.advanced ? 2 : item.stage;
  const at = ui.view ?? (kept.direct && here < 3 ? 3 : here);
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
          <button type="button" onClick={() => void view.reload()} className={buttonClass("secondary", "sm", TOUCH)}>
            다시 불러오기
          </button>
        </div>
        <div className="overflow-hidden rounded-b-wedly-card">{under}</div>
      </section>
    );
  }

  // 계약 · 청구 · 자료 받기는 할 일 판의 일이다. 이 화면의 「미루기」가 그 일을 정책 단계로 미루면 안 된다.
  const lines = view.data.duties?.duties.filter((row) => row.customerKey === item.customerKey && row.bucketKey === item.bucketKey && isBenchDuty(row.kind)) ?? [];
  const line = lines.find((row) => row.id === duty?.id) ?? lines[0] ?? null;
  const guideDue = line && (line.kind === "guide" || line.kind === "first_guide") && line.reason.startsWith("guide_") ? (line.movedFrom ?? line.dueOn) : null;

  const isDayOff = dayOffOf(view.data.daysOff);
  const next = workFrom(addDays(today, 1), isDayOff);
  const last = lastDelayDay({ stage: here, applyEnd: policy.applyEnd }, today, isDayOff);
  // 마감이 코앞이어도 「다시 연락할 날」은 다음 근무일 하나를 고를 수 있다.
  const limit = last.max >= next ? last : { max: next, closesOn: null };
  const check = answerCheck(kept.draft, { today, next, limit, isDayOff });

  const mine = saved?.id === id ? saved : null;
  const stale = !!mine && mine.kind !== "slot" && mine.version === item.version;
  const postponed = !!mine && POSTPONED.has(mine.kind);
  const paused = !!mine && PAUSED.has(mine.kind);
  const closedForm = !url || stale || postponed;
  const resting = (stale || postponed) && at === here;
  const savable = at === here || (at > here && at <= 4);
  // 적던 답이 있으면 다른 건을 보고 돌아와도 적는 칸을 다시 연다.
  const held = item.place === "hold" && !!item.followUpOn && item.followUpOn > today && !ui.reopened && view.drafts.get(answerKey) === undefined;
  const answering = at === 3 && savable && !closedForm && !held;
  const Slot = at >= 4 && savable && !closedForm ? view.slots.stages?.[at] : undefined;
  // 「푼 방법 가져오기」가 닿는 칸 — 3단계는 메모, 6단계는 조각이 띄운 「어떻게 풀었나요」.
  const fill = answering ? { field: "memo" as const, onFill: fillMemo } : solved && { field: solved.field, onFill: solved.fill };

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
      view.reload(target.customerKey);
    } catch (error) {
      fail(error instanceof WorkRequestError ? { text: error.message, stale: error.status === 409 } : { text: SAVE_FAILED, stale: false });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  /** 저장한 뒤 다른 건으로 옮겨 갔으면 되돌린 건을 다시 연다. 달력의 옆 서랍은 주소로 열 수 없어 그대로 둔다. */
  function reopen() {
    const { tab } = view.state;
    if (tab === "today") view.go({ tab, dutyId: duty?.id ?? done?.id ?? id });
    else if (tab === "company" || tab === "policy") view.go({ tab, company: item.customerKey, bucket: item.bucketKey });
  }

  function undoSave(eventId: string, version: number | undefined, restore: () => void) {
    void send(
      // 다시 읽기가 끝나기 전에 눌러도 그 저장이 만든 판 번호를 보낸다.
      { customerKey: item.customerKey, bucketKey: item.bucketKey, version: version ?? item.version },
      { action: "undo", eventId },
      () => {
        restore();
        setSaved((previous) => (previous?.id === id ? null : previous));
        view.notify({ text: `${company!.companyName} 되돌렸어요. 기록에는 「되돌림」으로 남습니다` });
        reopen();
      },
      (error) => view.notify({ text: error.text, tone: "error" }),
    );
  }

  function commit(body: JourneySave, kind: SavedKind, toast: string, day?: string) {
    patch({ error: null });
    const name = draftName(kind, id);
    const typed = name ? view.drafts.get(name) : undefined;
    void send(
      item,
      body,
      (result) => {
        // 되돌리면 적던 글도 돌아온다. 그 뒤에 새로 적은 것은 덮지 않는다.
        const restore = () => {
          if (name && view.drafts.get(name) === undefined) view.drafts.set(name, typed);
        };
        const eventId = result?.eventIds?.[0];
        const undo = eventId ? () => undoSave(eventId, result?.version, restore) : undefined;
        if (name) view.drafts.set(name, undefined);
        setSaved({ id, version: item.version, kind, stage: kind === "rewind" ? at : kind === "hold" ? 3 : here, day, undo });
        view.drafts.set(LATEST, answerKey);
        patch({ view: null, touched: false, panel: null, reopened: false });
        view.notify({ text: `${company!.companyName} ${toast}`, undo });
      },
      (error) => patch({ error }),
    );
  }

  const undoThenReopen = (undo: WorkSaved["undo"]) =>
    undo &&
    (() => {
      undo();
      reopen();
    });

  function slotSaved(result: WorkSaved) {
    const undo = undoThenReopen(result.undo);
    // 조각이 스스로 되돌렸으면 「저장한 뒤」가 아니다.
    setSaved(result.undone ? null : { id, version: item.version, kind: "slot", stage: at, undo });
    view.drafts.set(LATEST, answerKey);
    patch({ view: null, touched: false, panel: null });
    view.notify({ text: result.text, undo });
    view.reload(item.customerKey);
  }

  /** 확인 띠의 저장은 이 단계의 할 일을 끝낸 것이 아니다. 파란 단추를 「다음 고객」으로 바꾸지 않는다. */
  function topSaved(result: WorkSaved) {
    // 앞 저장의 「되돌리기」는 이제 옛 판이라 거둔다.
    view.drafts.set(LATEST, `top:${id}`);
    view.notify({ text: result.text, undo: undoThenReopen(result.undo) });
    // 새 판을 읽기 전에 이 단계를 저장하면 자기 저장과 부딪힌다.
    setBusy(true);
    void view.reload(item.customerKey).then(() => setBusy(false));
  }

  /** 「푼 방법 가져오기」 — 적던 메모 뒤에 붙인다. 빼는 것은 붙인 글이 그대로 남아 있을 때만. */
  function fillMemo({ text, undo }: { text: string; undo: boolean }): boolean {
    const memo = kept.draft.memo;
    let next = memo ? `${memo}\n${text}` : text;
    if (undo) {
      const lines = `\n${memo}\n`;
      const from = lines.lastIndexOf(`\n${text}\n`);
      if (from < 0) return false;
      next = (lines.slice(0, from) + lines.slice(from + text.length + 1)).slice(1, -1);
    } else if (next.length > MEMO_MAX) return false;
    setKept((now) => ({ ...now, draft: { ...now.draft, memo: next } }));
    patch({ touched: true, error: null });
    return true;
  }

  const slotProps: SlotProps = {
    item,
    company,
    policy,
    stage: at,
    today,
    viewer: view.viewer,
    drafts: view.drafts,
    onMain,
    onSaved: slotSaved,
    onOpenList: view.openList,
    onReload: () => view.reload(item.customerKey),
    onNotice: view.notify,
  };
  const quietProps: SlotProps = { ...slotProps, onMain: noMain };
  const { log: Log, quote: Quote } = view.slots;
  const knowhow = view.endpoints.knowhow;
  const Top = at === here && here <= 3 && !closedForm ? view.slots.top : undefined;

  const step = (label: string, run: () => void): WorkMain => ({ label, on: true, why: "", busy: false, run });
  let formMain: WorkMain | null = null;
  if (!closedForm && savable) {
    if (at === 1) {
      // 고객사 · 정책 탭에서 열었을 때만. 할 일에서 연 건은 이미 그 할 일을 하는 중이다.
      const before = duty || done ? null : dutyBefore(view.index, view.state, item);
      formMain = before
        ? step(dutyText(before, view.today).title, () => view.go({ tab: "today", dutyId: before.id }))
        : step("다음: 안내", () => patch({ advanced: true, view: null }));
    } else if (at === 2) formMain = { ...step("저장하고 고객 답으로", () => commit({ action: "guide" }, "guide", "「안내」 저장했어요")), busy };
    else if (answering) {
      const { save, day } = check;
      const answer = kept.draft.answer;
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
  const rest = item.finished ? !!mine || at === here : (at === here && held) || (!!mine && mine.kind !== "rewind" && ((after?.left ?? 0) > 0 || !moreToday));
  const showRest = !!url && !!after && rest && !(formMain && (ui.touched || (item.finished && formMain.on)));

  /** 이미 낸 신청을 이 건에 이을지 묻는 할 일. 물음 조각이 화면에 있을 때만 먼저 답하라고 한다. */
  const asksLink = !!Top && (view.index.dutiesByCompany.get(item.customerKey) ?? []).some((row) => row.kind === "link" && row.bucketKey === item.bucketKey);

  let main: WorkMain | null = formMain;
  let hint: string | null = !formMain ? null : at === 2 ? "누르면 「안내」로 남습니다." : at === 1 && asksLink ? "위 물음에 먼저 답해 주세요." : null;
  if (stale && view.stale) {
    // 저장은 됐는데 다시 읽기가 실패했다. 기다려도 새 자료가 오지 않는다.
    main = step("다시 불러오기", () => void view.reload());
    hint = "저장은 됐습니다. 화면을 새로 읽지 못했습니다.";
  } else if (showRest) {
    main = after.left > 0 ? step(`다음 고객(남은 ${after.left}건)`, after.open) : { ...step("오늘 할 일 보기", () => view.go({ tab: "today", dutyId: null })), quiet: true };
    const again = mine?.day ?? [line?.dueOn, item.followUpOn].find((day): day is string => !!day && day > today);
    hint =
      !after.left && !moreToday
        ? "오늘 할 일을 다 했어요."
        : after.left > 0 && allSavedToday(view, line?.id ?? null)
          ? "한 번씩 다 저장했어요. 이어서 할 일이 남은 곳입니다."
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

  const savedRow = at === here && mine ? savedLine(mine, item, here) : null;
  const past = at < here ? pastLine(item, at) : null;
  const rewindTo = past && !closedForm && item.result === null && !item.finished ? REWIND_TO[at] : undefined;

  // 못 누르는 단추는 눌러도 저장하지 않고 비어 있는 첫 칸으로 데려간다.
  const goFirstEmpty = (event: MouseEvent) => {
    if (!(event.target as Element | null)?.closest?.('[aria-disabled="true"]')) return;
    main?.onMissed?.();
    formRef.current?.querySelector<HTMLElement>("[data-empty]")?.focus();
  };
  const touch = () => {
    if (!ui.touched) patch({ touched: true });
  };

  const { openCompany } = view;
  // 좁은 화면은 단계 막대가 맨 위이고 정책 고르기는 지금 할 일 아래다. 보는 정책은 고객사 이름 아래에 적는다.
  const head = (
    <CompanyHead company={company} openCompany={openCompany}>
      {!view.wide && (
        <p className="flex flex-wrap items-center gap-1.5 text-wedly-sub text-wedly-t2">
          <span className="min-w-0 break-keep">{policy.title}</span>
          {here < 5 && <PolicyDue lead policy={policy} dDay={policy.applyEnd === null ? null : daysBetween(today, policy.applyEnd)} />}
        </p>
      )}
    </CompanyHead>
  );
  const chooser = (
    <CasePolicies cases={view.index.casesByCompany.get(item.customerKey) ?? [item]} policies={view.index.policies} current={id} onPick={(bucketKey) => view.go({ bucket: bucketKey })} />
  );
  // 이미 가려 둔 결과라 휴대폰에서는 할 일을 다 본 뒤, 저장 단추 바로 위에 둔다.
  const noFit = <NoFitFold view={view} target={{ customer: item.customerKey }} />;
  const steps = (
    <StageSteps
      item={item}
      here={here}
      at={at}
      today={today}
      stuck={mine ? mine.kind === "stuck" || mine.kind === "ask" : item.stuck}
      onPick={(stage) => {
        if (kept.direct) setKept((now) => ({ ...now, direct: false }));
        patch({ view: stage === here ? null : stage, panel: null });
      }}
    />
  );

  return (
    <section aria-label={`${company.companyName} ${policy.title}`} className={sectionCardClass("none", "min-w-0", false)}>
      <BenchTop back={back} nav={nav} wide={view.wide} />
      {view.wide ? (
        <>
          {head}
          {under}
          {chooser}
          {noFit}
          {steps}
        </>
      ) : (
        <>
          {steps}
          {head}
          {under}
        </>
      )}

      <WithLastCalls view={view} customerKey={item.customerKey}>
        <TodoHead due={at === here && !paused && line ? { why: dutyText(line, today).why, dueOn: line.dueOn } : null} today={today}>
          {canStuck && (
            <button
              type="button"
              aria-expanded={ui.panel === "stuck"}
              onClick={() => toggle("stuck")}
              className={`flex-none whitespace-nowrap rounded-md px-2 py-1.5 text-wedly-sub font-medium text-wedly-accent-ink hover:bg-wedly-bg-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`}
            >
              막혔어요
            </button>
          )}
        </TodoHead>
        {at === here && !paused && view.data.duties === null && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
            <p className="text-wedly-sub text-wedly-t2">할 일을 읽지 못했습니다.</p>
            <button type="button" onClick={() => void view.reload()} className={buttonClass("secondary", "sm", TOUCH)}>
              다시 불러오기
            </button>
          </div>
        )}

        {canDelay && ui.panel === "delay" && (
          <DelayPicker
            key={id}
            today={today}
            daysOff={view.data.daysOff}
            at={delayAt}
            busy={busy}
            drafts={view.drafts}
            draftKey={`delay:${id}`}
            onPick={(day, part) => commit({ action: "later", kind: "delay", followUpAt: followUpAt(day, part) }, "delay", `일을 ${dayWithWeek(day)}로 미뤘어요`, day)}
          />
        )}
        {canStuck && ui.panel === "stuck" && (
          <StuckForm
            key={id}
            drafts={view.drafts}
            draftKey={`stuck:${id}`}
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
        )}

        {/* 적는 칸 밖이라 눌러도 「다시 적음」으로 세지 않는다. */}
        {Top && <Top key={`top:${id}`} {...quietProps} onSaved={topSaved} />}

        <div ref={formRef} className="contents">
          {savedRow && mine && (
            <StageLine {...savedRow} day={mine.kind === "rewind" ? undefined : (mine.day ?? today)}>
              {mine.undo && view.drafts.get(LATEST) === answerKey && (
                <button type="button" disabled={busy} onClick={mine.undo} className={buttonClass("secondary", "sm", TOUCH)}>
                  되돌리기
                </button>
              )}
            </StageLine>
          )}
          {at === here && held && !mine && (
            <StageLine tag={answerName("hold")} tone="yellow" day={item.followUpOn!} text="다시 연락할 날입니다. 그 전에 고객이 답하면 「다시 열기」를 누릅니다.">
              {url && (
                <button type="button" onClick={() => patch({ reopened: true })} className={buttonClass("secondary", "sm", TOUCH)}>
                  다시 열기
                </button>
              )}
            </StageLine>
          )}

          {!resting && (
            <>
              {!closedForm && at > here && at <= 4 && !kept.direct && (
                <p className="break-keep px-4 pt-4 text-wedly-sub text-wedly-t2">
                  이 건은 아직 「{stageLabel(here)}」 단계입니다. 이미 여기까지 했으면 바로 적어도 됩니다.{at === 4 && " 적지 않은 단계는 「기록 없음」으로 남습니다."}
                </p>
              )}
              {past && (
                <StageLine {...past}>
                  {rewindTo && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void commit({ action: "rewind", to: rewindTo }, "rewind", `「${stageLabel(at)}」 단계로 되돌렸어요`)}
                        className={buttonClass("secondary", "sm", TOUCH)}
                      >
                        이 단계로 되돌리기
                      </button>
                      <span className="break-keep text-wedly-hint text-wedly-t2">적은 기록은 지워지지 않습니다.</span>
                    </div>
                  )}
                </StageLine>
              )}
              {at < here && (item.result !== null || item.finished) && <p className="break-keep px-4 py-3 text-wedly-sub text-wedly-t2">{lockText(item)}</p>}
              {(at === 1 || at === 2) && (
                <StageInfo
                  lined={!!past}
                  stage={at}
                  fit={item.fit}
                  policy={policy}
                  asks={askDuty(view.index, item)?.asks}
                  onFile={openCompany ? () => openCompany(company, "files") : null}
                  onMissed={
                    at === 2 && savable && !closedForm
                      ? () => {
                          setKept((now) => ({ draft: { ...now.draft, answer: "missed" }, direct: true }));
                          patch({ view: 3, touched: true });
                        }
                      : null
                  }
                />
              )}
              {answering && (
                <AnswerForm
                  draft={kept.draft}
                  check={check}
                  sub={
                    typeof line?.facts.missedOn === "string"
                      ? "지난번에는 전화를 안 받았습니다. 다시 전화한 뒤 답을 고르세요."
                      : item.place === "hold"
                        ? "지난번에는 「생각해 봄」이었습니다. 전화로 다시 물어보고 이번 답을 고르세요."
                        : "아직 답을 못 들었으면 전화부터 하세요. 답을 고르면 다음에 할 일이 정해집니다."
                  }
                  quote={Quote && <Quote key={id} {...quietProps} />}
                  note={here <= 2 ? guideDueText(guideDue, today, check.day) : null}
                  today={today}
                  max={limit.max}
                  onChange={(change) => {
                    setKept((now) => ({ ...now, draft: { ...now.draft, ...change } }));
                    patch({ touched: true, error: null });
                  }}
                />
              )}
              {at > here && at > 4 && (
                <StageLine
                  tag="아직 적을 수 없음"
                  text={
                    (here < 5 ? "신청한 기록을 먼저 남겨 주세요." : "심사 결과를 먼저 남겨 주세요.") +
                    (at === 5 ? " 그다음 여기서 선정, 탈락, 포기를 적습니다. 신청 전에 그만두었으면 「신청 안 함」으로 남깁니다." : " 그다음 여기서 막힌 점과 다음에 쓸 요령을 적습니다.")
                  }
                />
              )}
              {Slot && (
                // 조각 안에 적기 시작한 것도 「다시 적음」이다.
                <div className="contents" onChange={touch} onClick={(event) => (event.target as Element | null)?.closest?.("[aria-pressed],[data-starts]") && touch()}>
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
      </WithLastCalls>

      {!view.wide && chooser}

      <Fold
        title="단계 도움"
        words={["도움 보기", "도움 접기"]}
        open={helpOpen}
        onToggle={() => {
          // 처음부터 펼쳐 있는 것은 찾아본 것이 아니다 — 접었다가 다시 편 것만 센다.
          if (!helpOpen && knowhow) recordUse(knowhow, { kind: "help", bucketKey: item.bucketKey, customerKey: item.customerKey, stage: stageKey(at) });
          toggleHelp();
        }}
      >
        <div className="px-4 pb-4">
          <StageHelp stage={at} hasDue={policy.applyEnd !== null} />
        </div>
      </Fold>
      {knowhow && (
        <SimilarCases key={id} view={view} endpoint={knowhow} item={item} stage={at} fill={fill} />
      )}
      {/* 접힌 줄에 적을 건수와 마지막 날을 조각이 알고 있어 줄째 조각이 그린다. */}
      {Log && <Log key={`log:${id}`} {...quietProps} />}

      {!view.wide && noFit}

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
