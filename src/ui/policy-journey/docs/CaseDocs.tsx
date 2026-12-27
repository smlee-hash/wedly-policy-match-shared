"use client";
// 4단계의 서류 목록. 서류를 읽는 중이거나 못 읽어도 아래 신청 칸은 막지 않는다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IoDocumentText } from "react-icons/io5";
import { Skeleton } from "@wedly/ui-shared/ui";
import { cn } from "@wedly/ui-shared/ui/cn";
import type { BriefCompanyDocs, PolicyBrief } from "../../../serve/policy-deadline/brief-types";
import { isProductKey } from "../../../serve/policy-journey/codes";
import { fetchPolicyBrief } from "../../policy-deadline/deadline-api";
import type { DeadlineEndpoints } from "../../policy-deadline/endpoints";
import { DOCS_FROM_COPY } from "../../policy-deadline/guide-copy";
import { useDocMarks } from "../../policy-deadline/useDocMarks";
import { COPY } from "../copy";
import { BLOCK, BUTTON, HOLD, StageHead, SUB } from "../parts";
import type { CaseCtx } from "../types";
import { boardText, canMark, docBoard, firstOrder, inOrder } from "./doc-groups";
import { DocList } from "./DocList";

const FAILED = "서류 목록을 불러오지 못했습니다. 신청은 아래에 적을 수 있습니다.";
const UNLISTED = "이 상품은 정리된 서류 목록이 아직 없습니다. 필요한 서류를 기관에 확인해 주세요.";

/** 이 공고에 적힌 목록이 아니면 그렇다고 밝힌다. */
const FROM_NOTE: Partial<Record<PolicyBrief["docsFrom"], string>> = {
  sibling: DOCS_FROM_COPY.sibling,
  basic: "이 공고에서 서류 목록을 찾지 못해 보통 내는 서류를 적었습니다. 더 필요한 것이 있는지 기관에 확인해 주세요.",
};

type Read =
  | { status: "loading" }
  | { status: "error" }
  /** `since` 는 읽기를 시작한 때의 저장 번호. */
  | { status: "ready"; docs: BriefCompanyDocs; from: PolicyBrief["docsFrom"]; order: string[]; since: number };

interface DocsProps {
  endpoints: DeadlineEndpoints;
  customerKey: string;
  bucketKey: string;
  canWrite: boolean;
}

const docsHead = (sub?: ReactNode) => <StageHead icon={<IoDocumentText aria-hidden className="size-5" />} title="서류를 챙기고 신청하세요" sub={sub} />;

function Docs({ endpoints, customerKey, bucketKey, canWrite }: DocsProps) {
  const marks = useDocMarks(endpoints, canWrite);
  const [read, setRead] = useState<Read>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  /** 마지막에 누른 서류. 가진 자료의 표시를 되돌리면 단추가 없어져 그 줄이 초점을 받는다. */
  const pressed = useRef<{ docKey: string; onRow: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const since = marks.stamp();
    const keep = (next: Read) => {
      if (!controller.signal.aborted) setRead(next);
    };
    fetchPolicyBrief(endpoints, { bucketKey, customerKey }, controller.signal).then(
      ({ company, brief }) => keep(company ? { status: "ready", docs: company, from: brief.docsFrom, order: firstOrder(company.items), since } : { status: "error" }),
      () => keep({ status: "error" }),
    );
    return () => controller.abort();
  }, [endpoints, customerKey, bucketKey, attempt]);

  const again = () => {
    // 누른 단추가 사라진다.
    box.current?.focus();
    setRead({ status: "loading" });
    setAttempt((count) => count + 1);
  };
  const items = read.status === "ready" ? inOrder(marks.resolve(customerKey, bucketKey, read.docs, read.since).items, read.order) : null;
  const note = read.status === "ready" && FROM_NOTE[marks.fromOf(customerKey, bucketKey, read.from, read.since)];
  const controls = marks.controls(customerKey, bucketKey);
  // 다시 읽은 목록에 누른 줄이나 단추가 없으면 초점이 갈 곳을 잃는다. 그사이 다른 칸으로 옮겨 갔으면 그대로 둔다.
  useEffect(() => {
    const last = pressed.current;
    if (!items || last === null || items.some((item) => item.docKey === last.docKey && item.counted && (last.onRow || canMark(item)))) return;
    pressed.current = null;
    if (!document.activeElement || document.activeElement === document.body) box.current?.focus();
  });
  const mark = (docKey: string, value: "ready" | null) => {
    pressed.current = { docKey, onRow: items?.find((item) => item.docKey === docKey)?.state === "have" };
    controls?.mark([docKey], value);
  };
  return (
    <div ref={box} tabIndex={-1} className={cn(BLOCK, HOLD)}>
      {docsHead(items && boardText(docBoard(items)))}
      {read.status === "loading" && (
        <div className="grid gap-2">
          <Skeleton />
          <Skeleton className="w-3/4" />
          <Skeleton className="w-1/2" />
        </div>
      )}
      {read.status === "error" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className={cn("min-w-0", SUB)}>
            {FAILED}
          </p>
          <button type="button" onClick={again} className={BUTTON}>
            {COPY.readAgain}
          </button>
        </div>
      )}
      {note && <p className={SUB}>{note}</p>}
      {controls?.listError && (
        <p role="alert" className="text-wedly-sub text-wedly-red-ink">
          {controls.listError}
        </p>
      )}
      {items && <DocList items={items} pending={controls?.pending} errors={controls?.errors} onMark={controls && mark} />}
    </div>
  );
}

export function CaseDocs({ ctx, canWrite }: { ctx: CaseCtx; canWrite: boolean }) {
  const { deadline } = ctx.urls;
  if (!deadline.guide) return null;
  const { customerKey, bucketKey } = ctx.slot.item;
  // 서류 목록은 공고에서 뽑는다. 정책자금 · 보증 상품에는 공고가 없다.
  if (isProductKey(bucketKey)) return <div className={BLOCK}>{docsHead(UNLISTED)}</div>;
  // 다른 건으로 바뀌면 읽은 것 · 차례 · 저장 상태를 새로 시작한다.
  return <Docs key={`${customerKey}|${bucketKey}`} endpoints={deadline} customerKey={customerKey} bucketKey={bucketKey} canWrite={canWrite} />;
}
