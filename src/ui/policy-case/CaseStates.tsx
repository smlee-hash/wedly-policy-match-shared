"use client";
// 읽는 중 · 오류 · 권한 없음 · 사례 없음 · 다른 정책 사례 · 다음 할 일(조각 C3). 작업판과 정책 탭이 같이 쓴다.
import type { ReactNode } from "react";
import type { CaseView } from "../../serve/policy-case/types";
import { COPY } from "./copy";
import { BUTTON, CaseRow, GoLink, PART, ROWS, SUB, Tile, type CaseGo, type CaseLinks } from "./parts";

function Notice(props: { title: string; note: string; role?: "alert"; icon: "info" | "warn"; tone?: "red"; children?: ReactNode }) {
  return (
    <div role={props.role} className="flex flex-wrap items-center gap-3">
      <Tile icon={props.icon} tone={props.tone} />
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
        <p className="font-semibold">{props.title}</p>
        <p className={SUB}>{props.note}</p>
      </div>
      {props.children}
    </div>
  );
}

const Bar = ({ width }: { width: string }) => <div aria-hidden="true" className={`h-3 rounded-md bg-wedly-bg-gray ${width}`} />;

/**
 * 두 화면이 같이 쓰는 작은 제목. 정책 탭에서는 큰 제목(h2) 바로 밑이라 h3(`underTitle`),
 * 고객사 업무 표에서는 줄 제목 밑이라 h4 다. 글자 크기는 같다.
 */
function SmallTitle({ underTitle, children }: { underTitle?: boolean; children: ReactNode }) {
  if (underTitle) return <h3 className="text-wedly-sub font-semibold text-wedly-t2">{children}</h3>;
  return <h4 className="text-wedly-sub font-semibold text-wedly-t2">{children}</h4>;
}

interface NotReadyProps {
  underTitle?: boolean;
  status: "loading" | "error" | "denied";
  reload: () => void;
  bucket: string;
  links: CaseLinks;
  onGo: (go: CaseGo) => void;
}

export function NotReady({ underTitle, status, reload, bucket, links, onGo }: NotReadyProps) {
  if (status === "loading") {
    return (
      <div role="status" className={PART}>
        <p className={SUB}>{COPY.loading}</p>
        <SmallTitle underTitle={underTitle}>{COPY.stuck}</SmallTitle>
        <Bar width="w-[85%]" />
        <Bar width="w-[65%]" />
        <SmallTitle underTitle={underTitle}>{COPY.similar}</SmallTitle>
        <Bar width="w-[40%]" />
        <Bar width="w-[85%]" />
        <Bar width="w-[65%]" />
      </div>
    );
  }
  if (status === "error") {
    return (
      <Notice role="alert" icon="warn" tone="red" title={COPY.errorTitle} note={COPY.errorNote}>
        <button type="button" className={BUTTON} onClick={reload}>
          {COPY.retry}
        </button>
      </Notice>
    );
  }
  return (
    <Notice icon="info" title={COPY.deniedTitle} note={COPY.deniedNote}>
      <GoLink go={{ slot: "C3", tab: "company", bucket, href: links.companies }} onGo={onGo}>
        {COPY.myCompanies}
      </GoLink>
    </Notice>
  );
}

export const EmptyNotice = () => <Notice icon="info" title={COPY.emptyTitle} note={COPY.emptyNote} />;

/** 다른 정책의 사례 — 가져오기 없이 보여만 준다. `cut` 은 싣지 않은 수. */
export function NearPart({ underTitle, items, cut, extra }: { underTitle?: boolean; items: CaseView[]; cut: number; extra: (item: CaseView) => ReactNode }) {
  return (
    <div className={`${PART} border-t border-wedly-bd pt-4`}>
      <SmallTitle underTitle={underTitle}>{cut > 0 ? COPY.nearCut(items.length + cut, items.length) : COPY.nearCount(items.length)}</SmallTitle>
      <ul className={ROWS}>
        {items.map((item) => (
          <CaseRow key={item.id} item={item} extra={extra(item)} />
        ))}
      </ul>
    </div>
  );
}

/** 다음 할 일 단추(c3-06) — 돌아보기를 남길 수 있는 사람이면 그쪽, 아니면 자료. 갈 곳이 없으면 없다. */
export function NextAction({ review, bucket, links, onGo }: { review: boolean; bucket: string; links: CaseLinks; onGo: (go: CaseGo) => void }) {
  const go: CaseGo | null =
    review && links.noReview !== null
      ? { slot: "C3", tab: "policy", bucket, filter: "no-review", href: links.noReview }
      : links.doc === null
        ? null
        : { slot: "C3", tab: "doc", bucket, href: links.doc };
  if (!go) return null;
  return (
    <div className="flex flex-wrap">
      <GoLink go={go} onGo={onGo}>
        {go.tab === "policy" ? COPY.leaveReview : COPY.openDoc}
      </GoLink>
    </div>
  );
}
