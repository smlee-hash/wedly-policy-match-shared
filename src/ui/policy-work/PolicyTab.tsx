"use client";

// 「정책」 탭 — 왼쪽은 마감 묶음별 정책 목록, 오른쪽은 정책 한 건이나 거기서 고른 고객사의 한 건.
import { useEffect, useRef, useState } from "react";
import { caseId } from "../../serve/policy-work/types";
import { sectionCardClass } from "../policy-deadline/classes";
import { Bench } from "./Bench";
import { PolicyDue, PolicyPanel, ReachBar } from "./PolicyPanel";
import type { BenchProps, WorkView } from "./screen-types";
import { EmptyBox, GroupHead, ListRow, PolicyKindTag, TwoPane } from "./WorkBits";
import { afterSaved, CHECKING_TEXT, isBenchDuty, ownsCompany, type PolicyGroupKey, type PolicyRow, policyRows, seeksCompanies, todayGroups } from "./work-rows";
import type { ReachKey } from "./work-state";

const GROUP_NAME: Record<PolicyGroupKey, string> = { soon: "7일 안에 마감", later: "나중에 마감", always: "상시 접수", closed: "마감 지남" };
/** 왼쪽 줄은 좁아 「신청하기로 함」을 뺀 네 칸이다. */
const LIST_REACH: readonly ReachKey[] = ["all", "told", "sent", "result"];

function sayOf({ reach, toGuide, materials, reading }: PolicyRow, seeking: boolean): string {
  const parts = [
    reach.all ? (toGuide ? `안내할 곳 ${toGuide}곳` : "모두 안내함") : null,
    materials ? `자료 받으면 정해짐 ${materials}곳` : null,
    reading ? `AI가 확인하는 중 ${reading}곳` : null,
  ].filter(Boolean);
  return parts.join(", ") || (seeking ? "AI가 맞는 고객사를 확인하고 있습니다" : "맞는 고객사가 아직 없습니다");
}

export function PolicyTab({ view }: { view: WorkView }) {
  const { index, state, today, viewer, wide, go } = view;
  const [folded, setFolded] = useState<Partial<Record<PolicyGroupKey, boolean>>>({});
  const groups = policyRows(index, state, today);
  const rows = groups.flatMap((group) => group.rows);
  // 「마감 지남」만 처음부터 접혀 있고, 찾는 동안에는 모두 펼친다.
  const isOpen = (key: PolicyGroupKey) => !!state.q.trim() || !(folded[key] ?? key === "closed");
  const selected =
    rows.find((row) => row.policy.bucketKey === state.bucket) ?? (wide ? groups.find((group) => isOpen(group.key))?.rows[0] : undefined);
  // 휴대폰은 정책 화면을 저절로 열지 않고, 방금 본 줄(없으면 첫 줄)에 표시만 남긴다.
  const last = useRef<string | null>(null);
  const shownKey = selected?.policy.bucketKey;
  useEffect(() => {
    if (shownKey) last.current = shownKey;
  }, [shownKey]);
  const listed = groups.filter((group) => isOpen(group.key)).flatMap((group) => group.rows);
  const marked = selected ?? listed.find((row) => row.policy.bucketKey === last.current) ?? listed[0];

  const openPolicy = (bucket: string, reach: ReachKey, how: "push" | "replace" = wide ? "replace" : "push") =>
    go({ bucket, company: null, reach }, how);

  if (rows.length === 0) {
    const filtered = !!(state.q || (viewer.manager && state.owner) || state.policyKind || state.noReview);
    return (
      <section aria-label="목록" className={sectionCardClass("none")}>
        {filtered ? (
          <EmptyBox
            title="찾는 조건에 맞는 곳이 없습니다"
            note={state.q ? `찾는 말: ${state.q}` : undefined}
            action={{ label: "조건 지우기", run: () => go({ q: "", owner: "", policyKind: null, noReview: false }) }}
          />
        ) : (
          <EmptyBox
            title={index.data.reading.length > 0 || index.data.companies.some((company) => company.checking) ? CHECKING_TEXT : "아직 맞는 정책이 없습니다"}
            note="새벽마다 새 공고를 찾아 여기에 올립니다."
            action={{ label: "고객사 보기", run: () => go({ tab: "company" }) }}
          />
        )}
      </section>
    );
  }

  const list = groups.map((group) => (
    <div key={group.key}>
      <GroupHead
        name={GROUP_NAME[group.key]}
        count={group.rows.length}
        open={isOpen(group.key)}
        onToggle={() => setFolded({ ...folded, [group.key]: isOpen(group.key) })}
      />
      {isOpen(group.key) &&
        group.rows.map((row) => {
          const { policy, dDay, reach } = row;
          return (
            <ListRow
              key={policy.bucketKey}
              name={policy.title}
              right={<PolicyDue policy={policy} dDay={dDay} />}
              selected={row === marked}
              onOpen={() => openPolicy(policy.bucketKey, "all")}
              actions={
                reach.all > 0 ? (
                  <ReachBar keys={LIST_REACH} counts={reach} name={policy.title} onPick={(key) => openPolicy(policy.bucketKey, key)} />
                ) : undefined
              }
            >
              <span className="flex flex-wrap items-center gap-1.5">
                {(policy.supportType || policy.category) && <PolicyKindTag policy={policy} />}
                <span>{sayOf(row, seeksCompanies(index, policy.bucketKey))}</span>
              </span>
            </ListRow>
          );
        })}
    </div>
  ));

  if (!selected) {
    return (
      <section aria-label="목록" className={sectionCardClass("none")}>
        {list}
      </section>
    );
  }

  const { bucketKey, title } = selected.policy;
  const item =
    state.company && state.bucket === bucketKey && ownsCompany(index, state, state.company)
      ? index.cases.get(caseId(state.company, bucketKey))
      : undefined;
  const at = rows.indexOf(selected);
  const step = (to: number) => {
    const next = rows[to];
    return next ? () => openPolicy(next.policy.bucketKey, "all", "replace") : null;
  };

  // 「다음 고객」은 「오늘 할 일」의 다음 줄로 간다. 남은 건수와 끝낸 건수도 그 목록으로 센다.
  const todayAfter = (): BenchProps["after"] => {
    const groups = todayGroups(index, state, today);
    if (!item || !groups) return null;
    const line = index.data.duties!.duties.find((entry) => entry.customerKey === item.customerKey && entry.bucketKey === item.bucketKey && isBenchDuty(entry.kind));
    const { next, left } = afterSaved(groups, line?.id ?? "");
    return { left, saved: groups.finished.length, open: () => go({ tab: "today", dutyId: next?.id ?? null, company: null, bucket: null }, "push") };
  };

  const right = item ? (
    <Bench
      key={item.id}
      view={view}
      item={item}
      duty={null}
      done={null}
      after={todayAfter()}
      nav={null}
      back={{ label: `정책 › ${title}`, always: true, run: () => go({ company: null }, "replace") }}
      start={null}
    />
  ) : (
    <PolicyPanel
      key={bucketKey}
      view={view}
      row={selected}
      nav={{ at, total: rows.length, prev: step(at - 1), next: step(at + 1) }}
      back={{ label: "목록", run: () => go({ bucket: null, company: null }, "replace") }}
    />
  );

  return (
    <TwoPane
      wide={wide}
      opened={!wide}
      listLabel="목록"
      left={list}
      right={
        <section aria-label="고른 건" className="min-w-0">
          {right}
        </section>
      }
    />
  );
}
