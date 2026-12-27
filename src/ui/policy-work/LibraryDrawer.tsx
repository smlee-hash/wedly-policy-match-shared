"use client";

// 「정책 자료」 서랍 — 확인이 끝난 자료를 종류별로 묶어 읽기만 한다. 읽지 못한 것을 자료 없음으로 보이지 않는다.
import { useEffect, useRef, useState } from "react";
import type { PolicyLibraryCard, PolicyLibraryView } from "../../serve/policy-library/read";
import { TOUCH } from "../policy-deadline/DeadlineBits";
import { buttonClass } from "../policy-deadline/classes";
import { Fold } from "./case/Fold";
import { LibraryBody } from "./LibraryBody";
import { ReadNotice } from "./PolicyPanel";
import { WorkDrawer } from "./WorkDrawer";

/** 묶음마다 처음 보이는 장수. */
const FIRST = 5;
const FAILED = "정책 자료를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.";

function introLines({ cards, total, scope, domainName }: PolicyLibraryView): string[] {
  if (cards.length === 0) return ["보여 드릴 자료가 아직 없습니다. 확인이 끝난 자료가 생기면 여기에 나옵니다."];
  const count =
    total > cards.length
      ? `모두 ${total}장 가운데 ${cards.length}장을 보여 드립니다.`
      : `${scope === "domain" && domainName ? `${domainName} 분야에서 ` : ""}확인이 끝난 자료 ${total}장입니다.`;
  return scope === "domain" ? ["이 정책만 다룬 자료는 아직 없습니다. 같은 분야 자료를 보여 드립니다.", count] : [count];
}

/** 카드는 읽는 차례대로 온다 — 종류 이름이 이어진 것끼리만 묶는다. */
function kindRuns(cards: readonly PolicyLibraryCard[]): PolicyLibraryCard[][] {
  const runs: PolicyLibraryCard[][] = [];
  for (const card of cards) {
    const run = runs[runs.length - 1];
    if (run && run[0]!.kindLabel === card.kindLabel) run.push(card);
    else runs.push([card]);
  }
  return runs;
}

function CardRow({ card, startOpen }: { card: PolicyLibraryCard; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <Fold title={<span className="min-w-0 break-keep break-words">{card.title}</span>} open={open} onToggle={() => setOpen(!open)}>
      <LibraryBody card={card} />
    </Fold>
  );
}

function KindGroup({ cards, openId }: { cards: PolicyLibraryCard[]; openId: string | undefined }) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const label = cards[0]!.kindLabel;
  const rest = cards.length - FIRST;
  // 「더 보기」 단추는 누르면 사라지므로, 새로 나온 첫 줄로 초점을 옮긴다.
  useEffect(() => {
    if (all) box.current?.querySelectorAll?.<HTMLButtonElement>("button[aria-expanded]")[FIRST]?.focus();
  }, [all]);
  return (
    <div
      ref={box}
      className="shrink-0 overflow-hidden rounded-wedly-inner border border-wedly-bd max-[861px]:[&_button[aria-expanded]]:min-h-11 [&_button[aria-expanded]]:gap-3"
    >
      <h3 className="bg-wedly-bg-gray px-4 py-2 text-wedly-sub font-semibold text-wedly-t1">
        <span className="flex gap-1.5 text-wedly-sub">
          <span>{label}</span>
          <span className="font-normal text-wedly-t2">{`${cards.length}장`}</span>
        </span>
      </h3>
      {(all ? cards : cards.slice(0, FIRST)).map((card) => (
        <CardRow key={card.id} card={card} startOpen={card.id === openId} />
      ))}
      {!all && rest > 0 && (
        <div className="border-t border-wedly-bg-gray px-4 py-2.5">
          <button type="button" onClick={() => setAll(true)} className={buttonClass("secondary", "sm", TOUCH)}>
            {`${label} ${rest}장 더 보기`}
          </button>
        </div>
      )}
    </div>
  );
}

function Library({ view }: { view: PolicyLibraryView }) {
  // 이 정책의 자료면 첫 카드를 바로 읽게 펼친다. 분야 자료는 제목부터 고르게 모두 접는다.
  const openId = view.scope === "policy" ? view.cards[0]?.id : undefined;
  return (
    <>
      <div className="flex shrink-0 flex-col gap-1 rounded-wedly-inner bg-wedly-bg-gray px-4 py-3">
        {view.title !== "" && <p className="text-wedly-section font-semibold text-wedly-t1">{view.title}</p>}
        {introLines(view).map((line) => (
          <p key={line} className="text-wedly-sub text-wedly-t1">
            {line}
          </p>
        ))}
      </div>
      {kindRuns(view.cards).map((cards) => (
        <KindGroup key={cards[0]!.id} cards={cards} openId={openId} />
      ))}
    </>
  );
}

export function LibraryDrawer({
  read,
  onClose,
}: {
  /** 이 정책의 자료를 읽는다. 부르는 쪽이 정책마다 key 를 바꾼다. */
  read: (signal: AbortSignal) => Promise<PolicyLibraryView>;
  onClose: () => void;
}) {
  const [view, setView] = useState<PolicyLibraryView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  // 부르는 쪽은 그릴 때마다 새 함수를 줄 수 있다. 읽는 때는 처음과 「다시 불러오기」뿐이라 최신 것만 들고 있는다.
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });

  useEffect(() => {
    const abort = new AbortController();
    latest.current(abort.signal).then(
      (next) => {
        if (!abort.signal.aborted) setView(next);
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setProblem((error as { message?: string } | null)?.message || FAILED);
      },
    );
    return () => abort.abort();
  }, [again]);

  const reload = () => {
    setProblem(null);
    setAgain((count) => count + 1);
    // 「다시 불러오기」 단추가 사라지므로 초점이 서랍 밖으로 빠지지 않게 붙든다.
    box.current?.focus();
  };

  return (
    <WorkDrawer title="정책 자료" onClose={onClose}>
      <div ref={box} tabIndex={-1} className="flex flex-col gap-4 break-keep break-words">
        {problem !== null ? (
          <div role="alert" className="shrink-0 overflow-hidden rounded-wedly-inner border border-wedly-bd">
            <ReadNotice text={problem} reload={reload} />
          </div>
        ) : view ? (
          <Library view={view} />
        ) : (
          <p role="status" className="shrink-0 text-wedly-sub text-wedly-t2">
            불러오는 중입니다.
          </p>
        )}
      </div>
    </WorkDrawer>
  );
}
