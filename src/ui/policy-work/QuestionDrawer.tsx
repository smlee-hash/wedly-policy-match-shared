"use client";

// 「강사 질문함」 — 답을 기다리는 질문만 모은 옆 서랍과, 머리 단추의 숫자를 읽는 일. 답 적는 칸은 앱이 꽂을 때만 있다.
// 읽지 못한 것을 0건으로 보이지 않는다.
import { useEffect, useState } from "react";
import { daysBetween } from "../../customer-outcome/judgment";
import { kstDateKey } from "../../serve/policy-deadline/kst";
import type { WaitingQuestion, WaitingQuestions } from "../../serve/policy-work/types";
import { Badge } from "../Badge";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import { ReadNotice } from "./PolicyPanel";
import type { PolicyWorkScreenProps } from "./screen-types";
import { WorkDrawer } from "./WorkDrawer";
import { readWaitingQuestions, WorkRequestError } from "./work-api";

/** 물은 날부터 세어, 한국 날짜로 오늘이 며칠째인가. */
export function waitedText(askedAt: string, today: string): string {
  const days = daysBetween(kstDateKey(new Date(askedAt)), today);
  if (days <= 0) return "오늘부터 기다림";
  return days === 1 ? "이틀째 기다림" : `${days + 1}일째 기다림`;
}

interface InboxArgs {
  /** 없으면 읽지 않고 단추도 없다. */
  url: string | undefined;
  scope: "all" | "mine";
  /** 화면 읽기가 끝났는가(성공이든 실패든). 권한이 없는지 알기 전에는 묻지 않는다. */
  settled: boolean;
  denied: boolean;
  /** 둘 가운데 하나가 바뀌면 다시 읽는다. */
  tick: number;
  revision: number | undefined;
}

export function useQuestionInbox({ url, scope, settled, denied, tick, revision }: InboxArgs) {
  const [list, setList] = useState<WaitingQuestions | null>(null);
  const [failure, setFailure] = useState<{ blocked: boolean; message: string } | null>(null);
  const [again, setAgain] = useState(0);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (denied) {
      setList(null);
      setShown(false);
      return;
    }
    if (!url || !settled) return;
    const abort = new AbortController();
    readWaitingQuestions(url, scope, abort.signal).then(
      (next) => {
        if (abort.signal.aborted) return;
        setList(next);
        setFailure(null);
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        const status = error instanceof WorkRequestError ? error.status : 0;
        const blocked = status === 401 || status === 403;
        if (blocked) {
          setList(null);
          setShown(false);
        }
        setFailure({ blocked, message: (error as Error).message });
      },
    );
    return () => abort.abort();
  }, [url, scope, settled, denied, tick, revision, again]);

  const button =
    url && !denied && !failure?.blocked ? { count: failure ? null : (list?.rows.length ?? null), open: () => setShown(true) } : undefined;
  return {
    button,
    shown: !!button && shown,
    list,
    problem: failure?.message ?? null,
    reload: () => {
      // 받은 목록이 없으면 「불러오는 중」부터 다시 보인다. 있으면 새로 읽힐 때까지 알림을 남긴다.
      if (!list) setFailure(null);
      setAgain((count) => count + 1);
    },
    close: () => setShown(false),
  };
}

interface QuestionDrawerProps {
  /** 아직 한 번도 읽지 못했으면 null. */
  list: WaitingQuestions | null;
  /** 마지막 읽기가 실패한 까닭. */
  problem: string | null;
  reload: () => void;
  onOpen: (question: WaitingQuestion) => void;
  onClose: () => void;
  answer?: PolicyWorkScreenProps["questionAnswer"];
}

export function QuestionDrawer({ list, problem, reload, onOpen, onClose, answer }: QuestionDrawerProps) {
  // 답을 저장하는 동안에는 서랍을 떠나지 못한다. 여러 답을 함께 저장할 수 있어 질문마다 센다.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const held = saving.size > 0;
  const hold = (id: string) => (on: boolean) =>
    setSaving((now) => (now.has(id) === on ? now : new Set(on ? [...now, id] : [...now].filter((other) => other !== id))));
  return (
    <WorkDrawer title="강사 질문함" locked={held} onClose={onClose}>
      <div className="flex flex-col gap-2 break-keep">
        {problem && (
          <div role="alert" className="overflow-hidden rounded-wedly-card border border-wedly-bd">
            <ReadNotice text={problem} reload={reload} />
          </div>
        )}
        {list ? (
          <>
            <p className="text-wedly-sub text-wedly-t2">
              {`답을 기다리는 질문 ${list.rows.length}건입니다. 건을 열고 「막혔어요」에서 물어보면 여기에 들어옵니다.`}
            </p>
            <ul aria-label="답을 기다리는 질문" className="flex flex-col divide-y divide-wedly-bd">
              {list.rows.map((question) => (
                <li key={question.id} className="flex flex-col gap-2 py-3">
                  <div>
                    <p className="text-wedly-sub font-semibold text-wedly-t1">{question.text}</p>
                    <p className="text-wedly-hint text-wedly-t2">{[question.companyName, question.policyTitle].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="yellow">{waitedText(question.askedAt, list.today)}</Badge>
                    <button
                      type="button"
                      disabled={held}
                      onClick={() => onOpen(question)}
                      className={buttonClass("secondary", "sm", TOUCH)}
                    >
                      건 열기
                    </button>
                    {answer?.(question, reload, hold(question.id))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          !problem && (
            <p role="status" className="text-wedly-sub text-wedly-t2">
              불러오는 중입니다.
            </p>
          )
        )}
      </div>
    </WorkDrawer>
  );
}
