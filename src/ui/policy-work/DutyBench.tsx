"use client";

// 고객 할 일의 작업판 — 고객사 머리 · 네 칸 길 · 해야 할 일 · 맨 아래 단추. 파란 단추는 맨 아래 하나다.
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { IoFlag } from "react-icons/io5";
import { noDayLeft } from "../../serve/policy-duty/kinds/define";
import type { DutyLine } from "../../serve/policy-work/duty";
import type { WorkCase } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { BenchFoot, BenchTop, CompanyHead, IconTile } from "./BenchParts";
import { DelayPicker } from "./DelayPicker";
import { DutyAsks } from "./duty/DutyAsks";
import { DutyFields } from "./duty/DutyFields";
import { DutyPath } from "./duty/DutyPath";
import { addBusinessDays } from "../../serve/policy-deadline/business-days";
import { dateRange, type DutyDraft, dutyValues, emptyDraft, type FieldMiss, fieldSpecs, movedSay, nextSay, ownerChoices, savedSay } from "./duty/duty-form";
import { dutyHelp } from "./duty/duty-help-slot";
import { dutyIcon } from "./duty/duty-icon";
import { CONTACT_LABEL, sayText } from "./duty-say";
import { dutyNames, dutyText } from "./duty-text";
import { WithLastCalls } from "./LastCalls";
import { NoFitFold } from "./NoFitFold";
import type { BenchProps, CompanyPlace, WorkMain, WorkView } from "./screen-types";
import { DueChip, Tag } from "./WorkBits";
import { type DutySave, type JourneySave, saveDuty, saveJourney, WorkRequestError } from "./work-api";
import { dayOffOf, dutyDelayAt, lastDelayDay, whenDays } from "./work-days";
import { LATEST, useDraft } from "./work-drafts";
import { shortDay } from "./work-format";

/** 이 화면에서 적지 않고 고객사 창의 그 자리에서 끝내는 할 일. 거기서 저장하면 다음에 읽을 때 사라진다. */
const ELSEWHERE: Readonly<Record<string, CompanyPlace>> = { deal: "contract", plan: "plan", proof: "files" };
/** 전화를 걸었는데 안 받으면 적을 말이 없다. 기록만 남기고 다음 근무일에 다시 나오게 한다. */
const CAN_MISS: ReadonlySet<string> = new Set(["first_contact"]);
const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";
const failText = (error: unknown): string => (error instanceof WorkRequestError ? error.message : SAVE_FAILED);

/** 되돌릴 때 필요한 것. */
type Back = { line: DutyLine; draft: DutyDraft | null } | { path: string; target: WorkCase; eventId: string };
/** 방금 저장한 것. 다른 줄에 다녀와도 남아야 해서 보관함에 둔다. */
interface Sent {
  version: number;
  action: DutySave["action"];
  /** 판에 남길 한 줄. */
  say: string;
  /** 저장할 때 보던 자료 — 같은 동안은 아직 다시 읽지 않은 것이다. */
  from: WorkView["data"];
  back: Back | null;
}
const noDraft = (): DutyDraft | null => null;
const noSent = (): Sent | null => null;

/** 정책이 정해지지 않은 고객 할 일의 작업판. `duty` 나 `done` 가운데 하나는 있다. */
export function DutyBench(props: BenchProps) {
  const id = props.done?.id ?? props.duty?.id;
  // 앞뒤로 넘기면 앞 고객에게 적던 값이 남지 않아야 한다.
  return id === undefined ? null : <Board key={id} {...props} />;
}

function Board({ view, item, duty, done, after, nav, back, start, under }: BenchProps) {
  const id = done?.id ?? duty!.id;
  const kind = done?.kind ?? duty!.kind;
  const customerKey = done?.customerKey ?? duty!.customerKey;
  const companyName = done?.companyName ?? duty!.companyName;
  const company = view.data.companies.find((row) => row.customerKey === customerKey) ?? null;
  // 끝난 줄에는 까닭이 없다 — 이름만 가져온다.
  const text = duty ? dutyText(duty, view.today) : { ...dutyNames(kind), why: "" };
  const bucketKey = done?.bucketKey ?? duty?.bucketKey ?? item?.bucketKey;

  const [kept, setKept, clearKept] = useDraft(view.drafts, `duty:${id}`, noDraft);
  const draft = kept ?? emptyDraft(kind, view.today);
  const [sent, setSent, clearSent] = useDraft(view.drafts, `sent:${id}`, noSent);
  /** 흐린 저장 단추를 눌렀다 — 빈 칸을 말한다. */
  const [pressed, setPressed] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  /** 남이 먼저 바꿔 저장하지 못했을 때의 서버 글. 다시 불러와야 하므로 판에 남기고, 새 자료가 오면 지운다. */
  const [conflict, setConflict] = useState<{ text: string; from: WorkView["data"] } | null>(null);
  /** 저장해 닫힌 줄을 「다시 열기」로 열었다. */
  const [reopened, setReopened] = useState(false);
  const busy = useRef(false);
  const firstId = useId();

  const startKind = start?.kind;
  const startAt = start?.at;
  useEffect(() => {
    if (startKind === "delay") setDelayOpen(true);
    if (startKind === "record" && typeof document !== "undefined") document.getElementById(firstId)?.focus();
  }, [startKind, startAt, firstId]);

  const url = view.endpoints.duty;
  const isDayOff = dayOffOf(view.data.daysOff);
  const days = whenDays(view.today, isDayOff);
  // 저장했는데 할 일이 남아 뒤 날짜로 간 것(미루기 · 자료 기다리기)은 끝난 것처럼 다음 고객으로 넘어가게 한다.
  const moved = !done && sent !== null && duty!.version !== sent.version && duty!.dueOn > view.today;
  // 저장한 뒤 다시 읽은 목록에 없으면 끝난 것이다. 앞뒤로 넘기는 동안 들고 있던 줄로 빈 양식을 다시 열지 않는다.
  const gone = sent !== null && sent.from !== view.data && !!view.data.duties && !view.data.duties.duties.some((line) => line.id === id);
  // 오늘 미룬 일이나 끝낸 뒤 다시 생긴 일은 줄이 남아 있다. 다시 적을 길이 없으면 고객이 다시 전화해도 적지 못한다.
  const canReopen = (!!done || moved) && !gone && !!duty && !!url;
  const open = (done || moved || gone) && !(reopened && canReopen) ? null : duty;
  /** 저장은 됐는데 아직 다시 읽지 못했다. 이때 또 누르면 같은 일을 두 번 보낸다. */
  const waiting = !!open && sent !== null && sent.from === view.data;
  const locked = saving || waiting;
  /** 저장한 뒤의 다시 읽기가 실패했다. 기다려도 새 자료가 오지 않으므로 다시 불러오게 한다. */
  const stuck = waiting && view.stale;
  const delayAt = open && dutyDelayAt(open, view.today);
  /** 접수 마감까지 남은 근무일이 없으면 미룰 날이 없다. */
  const canDelay = !!open && !!url && lastDelayDay(delayAt, view.today, isDayOff).max > view.today;

  async function once<T>(save: () => Promise<T>, ok: (saved: T) => void, fail: (error: unknown) => void) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      ok(await save());
      view.reload();
    } catch (error) {
      fail(error);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const failed = (error: unknown) => view.notify({ text: failText(error), tone: "error" });
  const notSaved = (error: unknown) => (error instanceof WorkRequestError && error.status === 409 ? setConflict({ text: error.message, from: view.data }) : failed(error));

  function undo(back: Back) {
    const run: () => Promise<unknown> =
      "eventId" in back
        ? () => saveJourney(back.path, back.target, { action: "undo", eventId: back.eventId })
        : () => saveDuty(url!, back.line, { action: "undo", values: {} });
    void once(
      run,
      () => {
        clearSent();
        if ("draft" in back) setKept(back.draft);
        view.notify({ text: `${companyName} 되돌렸어요. 기록에는 「되돌림」으로 남습니다` });
        reopen();
      },
      failed,
    );
  }

  /** 저장한 뒤 다른 줄로 옮겨 갔으면 저장하던 자리를 다시 연다. 달력의 옆 서랍은 주소로 열 수 없어 그대로 둔다. */
  function reopen() {
    const { tab, company: at, bucket } = view.state;
    if (tab === "today") view.go({ tab, dutyId: id });
    else if (tab === "company" || tab === "policy") view.go({ tab, company: at, bucket });
  }

  function keep(next: Omit<Sent, "from">) {
    setReopened(false);
    setSent({ ...next, from: view.data });
    view.drafts.set(LATEST, id);
  }

  function send(line: DutyLine, save: DutySave, toast: string) {
    if (!url || waiting) return;
    setConflict(null);
    void once(
      () => saveDuty(url, line, save),
      (saved) => {
        const back = { line, draft: kept };
        const when = "when" in save.values ? save.values.when : undefined;
        const day = when ? days[when] : undefined;
        keep({ version: line.version, action: save.action, say: savedSay(line, day ? { values: { date: day } } : save), back });
        clearKept();
        setDelayOpen(false);
        view.notify({ text: saved?.text ?? toast, undo: () => undo(back) });
      },
      notSaved,
    );
  }

  /** 정책 한 건에 묶어 두는 일은 그 건의 저장 통로로 간다. */
  function sendJourney(line: DutyLine, path: string, target: WorkCase, save: JourneySave, toast: string) {
    if (waiting) return;
    setConflict(null);
    void once(
      () => saveJourney(path, target, save),
      (saved) => {
        const eventId = saved?.eventIds?.[0];
        const back = eventId ? { path, target: { ...target, version: saved?.version ?? target.version }, eventId } : null;
        keep({ version: line.version, action: "save", say: "저장했습니다.", back });
        view.notify({ text: toast, undo: back ? () => undo(back) : undefined });
      },
      notSaved,
    );
  }

  const press = (miss: FieldMiss) => {
    setPressed(true);
    if (!open || typeof document === "undefined") return;
    document.getElementById(miss.name === fieldSpecs(open)[0]?.name ? firstId : `${firstId}-${miss.name}`)?.focus();
  };

  const openCompany = view.openCompany;
  const place = Object.hasOwn(ELSEWHERE, kind) ? ELSEWHERE[kind] : undefined;
  const journeyUrl = view.endpoints.journey;
  const outcomeId = open?.kind === "link" && open.ref?.kind === "outcome" ? open.ref.id : null;
  const target = outcomeId === null ? undefined : view.data.cases.find((row) => row.customerKey === customerKey && row.bucketKey === bucketKey);
  // 끝낸 고객에게 남은 다음 일. 같은 정책의 일이 먼저다.
  const following = open
    ? undefined
    : view.data.duties?.duties
        .filter((line) => line.customerKey === customerKey && line.id !== id)
        .sort((a, b) => Number(b.bucketKey === bucketKey) - Number(a.bucketKey === bucketKey) || a.dueOn.localeCompare(b.dueOn))[0];
  let main: WorkMain | null = null;
  let miss: FieldMiss | undefined;
  if (stuck) {
    main = { label: "다시 불러오기", on: true, why: "", busy: false, run: view.reload };
  } else if (!open) {
    const next = after && after.left > 0 ? after : null;
    main = {
      label: next ? `다음 고객(남은 ${next.left}건)` : "오늘 할 일 보기",
      on: true,
      why: "",
      busy: false,
      quiet: !next,
      run: next ? next.open : () => view.go({ tab: "today", dutyId: null }),
    };
  } else if (url && open.fields.length > 0) {
    const checked = dutyValues(open, draft, view.today, noDayLeft(open.applyEnd, view.today, isDayOff));
    const { values, error } = checked;
    miss = checked.miss;
    main = {
      label: text.main,
      on: error === null,
      why: error ?? "",
      busy: locked,
      run: () => send(open, { action: "save", values }, `${text.title} 저장했습니다.`),
    };
  } else if (journeyUrl && outcomeId !== null && target) {
    main = {
      label: text.main,
      on: true,
      why: "",
      busy: locked,
      run: () => sendJourney(open, journeyUrl, target, { action: "link-outcome", outcomeId }, `${text.title} 저장했습니다.`),
    };
  } else if (place && company && openCompany) {
    main = { label: text.main, on: true, why: "", busy: false, run: () => openCompany(company, place) };
  }

  const say = open ? sayText(open) : null;
  const help = open ? dutyHelp(open.kind, open.reason) : [];
  const Icon = open && dutyIcon(open);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(say!);
      view.notify({ text: "보낼 글을 복사했습니다. 카톡에 붙여 넣으세요." });
    } catch {
      setPreview(true);
      view.notify({ text: "복사하지 못했습니다. 아래 글을 직접 골라 복사해 주세요.", tone: "error" });
    }
  };
  const followingPolicy = following?.bucketKey ? (following.policyTitle ?? view.index.policies.get(following.bucketKey)?.title ?? null) : null;
  const FollowingIcon = following && (following.bucketKey ? IoFlag : dutyIcon(following));
  const head = company ? (
    <CompanyHead company={company} openCompany={openCompany} />
  ) : (
    // 고객을 모르는 「통화 내용 적기」는 머리를 그리지 않는다.
    customerKey && (
      <div className="grid justify-items-start gap-2 p-4">
        <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{companyName}</h2>
        <p className="text-wedly-sub text-wedly-t2">고객사 정보를 읽지 못했습니다.</p>
        <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
          다시 불러오기
        </button>
      </div>
    )
  );
  const path = <DutyPath kind={kind} done={(!!done && !open) || gone} />;

  return (
    <section aria-label={`${companyName} ${text.title}`.trim()} className={sectionCardClass("none", "min-w-0", false)}>
      <BenchTop back={back} nav={nav} wide={view.wide} />
      {view.wide ? (
        <>
          {head}
          {under}
          {path}
        </>
      ) : (
        // 휴대폰은 차례 막대가 고객 머리보다 앞이다.
        <>
          {path}
          {head}
          {under}
        </>
      )}

      <WithLastCalls view={view} customerKey={customerKey}>
        {!open && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-wedly-bg-gray p-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {moved ? <Tag tone="blue">{shortDay(duty!.dueOn)}에 다시</Tag> : <Tag tone="green">끝냄</Tag>}
              <h3 className="break-keep text-wedly-sub font-bold text-wedly-t1">{text.title}</h3>
              <span className="break-keep text-wedly-sub text-wedly-t2">{moved && sent ? movedSay(duty!, sent.action) : (sent?.say ?? "저장했습니다.")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {sent?.back && view.drafts.get(LATEST) === id && (
                <button type="button" disabled={saving} onClick={() => undo(sent.back!)} className={buttonClass("secondary", "sm", TOUCH)}>
                  되돌리기
                </button>
              )}
              {canReopen && (
                <button type="button" onClick={() => setReopened(true)} className={buttonClass("secondary", "sm", TOUCH)}>
                  다시 열기
                </button>
              )}
            </div>
          </div>
        )}
        {following && (
          <div className="grid justify-items-start gap-3 border-t border-wedly-bg-gray p-4">
            <div className="flex items-start gap-3">
              <IconTile>{FollowingIcon && <FollowingIcon className="size-5" />}</IconTile>
              <div className={following.bucketKey ? "flex min-w-0 flex-wrap items-center gap-2" : "grid min-w-0 gap-0.5"}>
                <h2 className="min-w-0 break-keep text-wedly-section font-semibold text-wedly-t1">
                  {`다음은 ${followingPolicy ? `「${followingPolicy}」 ` : ""}${dutyText(following, view.today).title}입니다`}
                </h2>
                {following.bucketKey ? (
                  <DueChip dueOn={following.dueOn} today={view.today} />
                ) : (
                  <p className="break-keep text-wedly-sub text-wedly-t2">{nextSay(following.dueOn, view.today, view.viewer.manager ? following.ownerName : null)}</p>
                )}
              </div>
            </div>
            {following.bucketKey && (
              <button type="button" onClick={() => view.go({ tab: "today", dutyId: following.id })} className={buttonClass("secondary", "sm", TOUCH)}>
                지금 열기
              </button>
            )}
          </div>
        )}

        {moved && !open && duty!.asks.length > 0 && (
          <div className="border-t border-wedly-bg-gray p-4">
            <DutyAsks asks={duty!.asks} onFile={openCompany && company ? () => openCompany(company, "files") : null} />
          </div>
        )}

        {open && (
          <>
            {/* 화면에는 까닭과 기한이 먼저, 읽어 주는 순서는 제목이 먼저다. */}
            <div className="flex flex-col border-y border-wedly-bd px-4">
              <span className="py-2.5 text-wedly-sub font-semibold text-wedly-t1">해야 할 일</span>
              <span className="order-first flex items-center gap-2 pt-2.5">
                <span className="min-w-0 flex-1 break-keep text-wedly-sub text-wedly-t2">{text.why}</span>
                <DueChip dueOn={open.dueOn} today={view.today} />
              </span>
            </div>
            {canDelay && delayOpen && (
              <DelayPicker
                today={view.today}
                daysOff={view.data.daysOff}
                at={null}
                within={delayAt}
                busy={locked}
                drafts={view.drafts}
                draftKey={`delay:${open.id}`}
                onPick={(day) => send(open, { action: "delay", values: { date: day } }, `${shortDay(day)}에 다시 나옵니다. 할 일은 그대로 있습니다.`)}
              />
            )}
            <div className="grid gap-4 p-4">
              <div className="flex items-center gap-3">
                <IconTile>{Icon && <Icon className="size-5" />}</IconTile>
                <h2 className="min-w-0 break-keep text-wedly-section font-semibold text-wedly-t1">{text.title}</h2>
              </div>
              {help.length > 0 && (
                <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-wedly-inner border border-wedly-bd bg-wedly-bg-gray p-4 text-wedly-sub max-[861px]:grid-cols-[80px_minmax(0,1fr)]">
                  {help.map((row) => (
                    <Fragment key={row.label}>
                      <dt className="break-keep text-wedly-t2">{row.label}</dt>
                      <dd className="min-w-0 break-keep text-wedly-t1">{row.text}</dd>
                    </Fragment>
                  ))}
                </dl>
              )}
              {open.asks.length > 0 && <DutyAsks asks={open.asks} onFile={openCompany && company ? () => openCompany(company, "files") : null} />}
              {say && open.contact && (
                <div className="grid justify-items-start gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={copy} className={buttonClass("secondary", "sm", TOUCH)}>
                      {CONTACT_LABEL[open.contact]}
                    </button>
                    <button
                      type="button"
                      aria-expanded={preview}
                      onClick={() => setPreview(!preview)}
                      className={`rounded-md py-1.5 text-wedly-sub font-medium text-wedly-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent ${TOUCH}`}
                    >
                      보낼 글 미리 보기
                    </button>
                  </div>
                  {preview && <p className="w-full whitespace-pre-line break-keep rounded-wedly-inner bg-wedly-bg-page p-3 text-wedly-sub text-wedly-t1">{say}</p>}
                </div>
              )}
              {open.kind === "invoice" && !view.viewer.manager && (
                <p className="break-keep text-wedly-hint text-wedly-t2">청구할 금액은 관리자가 확인합니다. 이 화면에는 나오지 않습니다.</p>
              )}
              {url && (
                <DutyFields
                  specs={fieldSpecs(open)}
                  draft={draft}
                  onChange={(patch) => {
                    setPressed(false);
                    setKept((previous) => ({ ...(previous ?? emptyDraft(kind, view.today)), ...patch }));
                  }}
                  owners={ownerChoices(view.data.companies)}
                  ranges={{ date: dateRange("date", open.kind, view.today), when: dateRange("when", open.kind, view.today) }}
                  days={days}
                  firstId={firstId}
                />
              )}
              {pressed && miss && (
                <p role="alert" className="break-keep text-wedly-sub text-wedly-red-ink">
                  {miss.say}
                </p>
              )}
              {conflict?.from === view.data && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" className="break-keep text-wedly-sub text-wedly-red-ink">
                    {conflict.text}
                  </p>
                  <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
                    다시 불러오기
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </WithLastCalls>

      <NoFitFold view={view} target={{ customer: customerKey }} />

      <BenchFoot
        main={main}
        onBlocked={miss && (() => press(miss))}
        hint={stuck ? "저장은 됐습니다. 화면을 새로 읽지 못했습니다." : open && url && open.fields.length === 0 && !main ? "이 화면에는 적는 칸이 없습니다." : null}
        count={after ? { saved: after.saved, total: after.saved + after.left + (open && open.dueOn <= view.today ? 1 : 0) } : null}
        delay={canDelay ? { open: delayOpen, toggle: () => setDelayOpen(!delayOpen) } : null}
        extra={
          open && url && CAN_MISS.has(open.kind)
            ? {
                label: "전화를 안 받음",
                busy: locked,
                run: () =>
                  send(open, { action: "missed", values: {} }, `${shortDay(addBusinessDays(view.today, 1, isDayOff))}에 다시 나옵니다. 첫 연락은 그대로 남아 있습니다.`),
              }
            : null
        }
      />
    </section>
  );
}
