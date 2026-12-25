"use client";

// 고객 할 일의 작업판 — 고객사 머리 · 네 칸 길 · 해야 할 일 · 맨 아래 단추. 파란 단추는 맨 아래 하나다.
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { ClipboardList, Copy, FileText, MessageSquare, Phone } from "lucide-react";
import type { DutyLine } from "../../serve/policy-work/duty";
import type { WorkCase } from "../../serve/policy-work/types";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass, sectionCardClass } from "../policy-deadline/classes";
import { BenchFoot, BenchTop, CompanyHead, IconTile } from "./BenchParts";
import { DelayPicker } from "./DelayPicker";
import { DutyAsks } from "./duty/DutyAsks";
import { DutyFields } from "./duty/DutyFields";
import { DutyPath } from "./duty/DutyPath";
import { dateRange, dutyValues, emptyDraft, fieldSpecs, movedSay, nextSay, ownerChoices, savedSay } from "./duty/duty-form";
import { dutyHelp } from "./duty/duty-help-slot";
import { CONTACT_LABEL, sayText } from "./duty-say";
import { dutyNames, dutyText } from "./duty-text";
import type { BenchProps, CompanyPlace, WorkMain } from "./screen-types";
import { DueChip, Tag } from "./WorkBits";
import { type DutySave, type JourneySave, saveDuty, saveJourney, WorkRequestError } from "./work-api";
import { shortDay } from "./work-format";

const CONTACT_ICON = { phone: Phone, docs: FileText, talk: MessageSquare } as const;
/** 이 화면에서 적지 않고 고객사 창의 그 자리에서 끝내는 할 일. 거기서 저장하면 다음에 읽을 때 사라진다. */
const ELSEWHERE: Readonly<Record<string, CompanyPlace>> = { deal: "contract", plan: "plan", proof: "files" };
/** 전화를 걸었는데 안 받으면 적을 말이 없다. 기록만 남기고 다음 근무일에 다시 나오게 한다. */
const CAN_MISS: ReadonlySet<string> = new Set(["first_contact"]);
const SAVE_FAILED = "저장하지 못했습니다. 적은 내용은 그대로 있습니다. 다시 눌러 주세요.";
const failText = (error: unknown): string => (error instanceof WorkRequestError ? error.message : SAVE_FAILED);

/** 정책이 정해지지 않은 고객 할 일의 작업판. `duty` 나 `done` 가운데 하나는 있다. */
export function DutyBench(props: BenchProps) {
  const id = props.done?.id ?? props.duty?.id;
  // 앞뒤로 넘기면 앞 고객에게 적던 값이 남지 않아야 한다.
  return id === undefined ? null : <Board key={id} {...props} />;
}

function Board({ view, item, duty, done, after, nav, back, start }: BenchProps) {
  const id = done?.id ?? duty!.id;
  const kind = done?.kind ?? duty!.kind;
  const customerKey = done?.customerKey ?? duty!.customerKey;
  const companyName = done?.companyName ?? duty!.companyName;
  const company = view.data.companies.find((row) => row.customerKey === customerKey) ?? null;
  // 끝난 줄에는 까닭이 없다 — 이름만 가져온다.
  const text = duty ? dutyText(duty) : { ...dutyNames(kind), why: "" };
  const bucketKey = done?.bucketKey ?? duty?.bucketKey ?? item?.bucketKey;
  const told = duty?.facts.policy;
  const policyName = duty?.policyTitle ?? (typeof told === "string" ? told : null) ?? (bucketKey ? (view.index.policies.get(bucketKey)?.title ?? null) : null);

  const [draft, setDraft] = useState(() => emptyDraft(kind, view.today));
  const [delayOpen, setDelayOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  /** 남이 먼저 바꿔 저장하지 못했을 때의 서버 글. 다시 불러와야 하므로 판에 남긴다. */
  const [conflict, setConflict] = useState<string | null>(null);
  /** 방금 저장한 것 — 그때의 판 번호와, 판에 남길 한 줄. */
  const [sent, setSent] = useState<{ version: number; action: DutySave["action"]; say: string } | null>(null);
  const busy = useRef(false);
  const firstId = useId();

  const startKind = start?.kind;
  const startAt = start?.at;
  useEffect(() => {
    if (startKind === "delay") setDelayOpen(true);
    if (startKind === "record" && typeof document !== "undefined") document.getElementById(firstId)?.focus();
  }, [startKind, startAt, firstId]);

  const url = view.endpoints.duty;
  // 저장했는데 할 일이 남아 뒤 날짜로 간 것(미루기 · 자료 기다리기)은 끝난 것처럼 다음 고객으로 넘어가게 한다.
  const moved = !done && sent !== null && duty!.version !== sent.version && duty!.dueOn > view.today;
  const open = done || moved ? null : duty;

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
  const notSaved = (error: unknown) => (error instanceof WorkRequestError && error.status === 409 ? setConflict(error.message) : failed(error));

  function send(line: DutyLine, save: DutySave, toast: string) {
    if (!url) return;
    setConflict(null);
    const undo = () =>
      void once(
        () => saveDuty(url, line, { action: "undo", values: {} }),
        () => setSent(null),
        failed,
      );
    void once(
      () => saveDuty(url, line, save),
      (saved) => {
        setSent({ version: line.version, action: save.action, say: savedSay(line, save) });
        setDraft(emptyDraft(line.kind, view.today));
        setDelayOpen(false);
        view.notify({ text: saved?.text ?? toast, undo });
      },
      notSaved,
    );
  }

  /** 정책 한 건에 묶어 두는 일은 그 건의 저장 통로로 간다. */
  function sendJourney(path: string, target: WorkCase, save: JourneySave, toast: string) {
    setConflict(null);
    void once(
      () => saveJourney(path, target, save),
      (saved) => {
        const eventId = saved?.eventIds?.[0];
        const back = { ...target, version: saved?.version ?? target.version };
        const undo = eventId ? () => void once(() => saveJourney(path, back, { action: "undo", eventId }), () => {}, failed) : undefined;
        view.notify({ text: toast, undo });
      },
      notSaved,
    );
  }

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
  if (!open) {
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
    const { values, error } = dutyValues(open, draft, view.today);
    main = {
      label: text.main,
      on: error === null,
      why: error ?? "",
      busy: saving,
      run: () => send(open, { action: "save", values }, `${text.title} 저장했습니다.`),
    };
  } else if (journeyUrl && outcomeId !== null && target) {
    main = {
      label: text.main,
      on: true,
      why: "",
      busy: saving,
      run: () => sendJourney(journeyUrl, target, { action: "link-outcome", outcomeId }, `${text.title} 저장했습니다.`),
    };
  } else if (place && company && openCompany) {
    main = { label: text.main, on: true, why: "", busy: false, run: () => openCompany(company, place) };
  }

  const say = open ? sayText(open) : null;
  const help = open ? dutyHelp(open.kind, open.reason) : [];
  const Icon = open?.contact ? CONTACT_ICON[open.contact] : ClipboardList;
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
  const policyLine = policyName && <p className="break-keep text-wedly-sub text-wedly-t2">{policyName}</p>;

  return (
    <section aria-label={`${companyName} ${text.title}`.trim()} className={sectionCardClass("none", "min-w-0", false)}>
      <BenchTop back={back} nav={nav} wide={view.wide} />
      {company ? (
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
      )}
      <DutyPath kind={kind} done={!!done} />

      {!open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-wedly-bg-gray p-4">
          {done ? <Tag tone="green">끝냄</Tag> : <Tag tone="blue">{shortDay(duty!.dueOn)}에 다시</Tag>}
          <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{text.title}</h2>
          <span className="break-keep text-wedly-sub text-wedly-t2">{moved && sent ? movedSay(duty!, sent.action) : (sent?.say ?? "저장했습니다.")}</span>
          {policyLine}
        </div>
      )}
      {following && (
        <div className="flex flex-wrap items-center gap-2 border-t border-wedly-bg-gray p-4">
          <h2 className="min-w-0 break-keep text-wedly-section font-semibold text-wedly-t1">
            {`다음은 ${followingPolicy ? `「${followingPolicy}」 ` : ""}${dutyText(following).title}입니다`}
          </h2>
          {following.bucketKey ? (
            <>
              <DueChip dueOn={following.dueOn} today={view.today} />
              <button type="button" onClick={() => view.go({ tab: "today", dutyId: following.id })} className={buttonClass("secondary", "sm", TOUCH)}>
                지금 열기
              </button>
            </>
          ) : (
            <p className="w-full break-keep text-wedly-sub text-wedly-t2">{nextSay(following.dueOn, view.today, view.viewer.manager ? following.ownerName : null)}</p>
          )}
        </div>
      )}

      {open && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-wedly-bg-gray px-4 pt-4">
            <span className="text-wedly-label font-semibold text-wedly-t2">해야 할 일</span>
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="break-keep text-wedly-sub text-wedly-t2">{text.why}</span>
              <DueChip dueOn={open.dueOn} today={view.today} />
            </span>
          </div>
          {url && delayOpen && (
            <div className="pt-3">
              <DelayPicker
                today={view.today}
                daysOff={view.data.daysOff}
                at={null}
                busy={saving}
                onPick={(day) => send(open, { action: "delay", values: { date: day } }, `${shortDay(day)}에 다시 나옵니다. 할 일은 그대로 있습니다.`)}
              />
            </div>
          )}
          <div className="grid gap-4 p-4">
            <div className="flex items-center gap-3">
              <IconTile>
                <Icon className="size-5" />
              </IconTile>
              <div className="min-w-0">
                <h2 className="break-keep text-wedly-section font-semibold text-wedly-t1">{text.title}</h2>
                {policyLine}
              </div>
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
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={copy} className={buttonClass("secondary", "sm", TOUCH)}>
                    <Copy aria-hidden className="size-4" />
                    {CONTACT_LABEL[open.contact]}
                  </button>
                  <button type="button" aria-expanded={preview} onClick={() => setPreview(!preview)} className={buttonClass("secondary", "sm", TOUCH)}>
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
                onChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
                owners={ownerChoices(view.data.companies)}
                ranges={{ date: dateRange("date", open.kind, view.today), when: dateRange("when", open.kind, view.today) }}
                firstId={firstId}
              />
            )}
            {conflict && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="break-keep text-wedly-sub text-wedly-red-ink">
                  {conflict}
                </p>
                <button type="button" onClick={view.reload} className={buttonClass("secondary", "sm", TOUCH)}>
                  다시 불러오기
                </button>
              </div>
            )}
          </div>
        </>
      )}

      <BenchFoot
        main={main}
        hint={open && url && open.fields.length === 0 && !main ? "이 화면에는 적는 칸이 없습니다." : null}
        count={after ? { saved: after.saved, total: after.saved + after.left + (open && open.dueOn <= view.today ? 1 : 0) } : null}
        delay={open && url ? { open: delayOpen, toggle: () => setDelayOpen(!delayOpen) } : null}
        extra={
          open && url && CAN_MISS.has(open.kind)
            ? {
                label: "전화를 안 받음",
                busy: saving,
                run: () => send(open, { action: "missed", values: {} }, "「전화를 안 받음」으로 적었습니다. 다음 근무일에 다시 나옵니다."),
              }
            : null
        }
      />
    </section>
  );
}
