"use client";

// 「컨설팅 진행 관리」 맨 위 고정 띠 — 제목, 화면 탭(가로 밀기 · 자동 맞춤), 관리자 보조 도구.
import { useEffect, useRef } from "react";
import {
  RiBarChart2Line,
  RiBuilding2Line,
  RiCalendarLine,
  RiChat3Line,
  RiFileList3Line,
  RiSunLine,
} from "@remixicon/react";
import { Button } from "@wedly/ui-shared/design/button";
import { Counter } from "@wedly/ui-shared/design/counter";
import { cx } from "@wedly/ui-shared/design/cx";
import { Select, SelectItem } from "@wedly/ui-shared/design/select";
import { inSide } from "../../serve/policy-work/side";
import type { DeadlineFeatures } from "../policy-deadline/endpoints";
import { workSheet } from "./head/sheet";
import type { WorkHeadProps, WorkHeadTabMeta, WorkOwnerOption, WorkView, WorkViewer } from "./screen-types";
import { SidePills, sidePatch } from "./SidePills";
import type { WorkTab } from "./work-state";

export { workSheet } from "./head/sheet";
export type { WorkHeadProps, WorkHeadTabMeta, WorkOwnerOption } from "./screen-types";

export const WORK_TAB_META: Readonly<Record<WorkTab, WorkHeadTabMeta>> = {
  today: { name: "오늘 할 일", icon: RiSunLine },
  company: { name: "고객사", icon: RiBuilding2Line },
  policy: { name: "정책", icon: RiFileList3Line },
  calendar: { name: "캘린더", icon: RiCalendarLine },
  rooms: { name: "팀채팅방", icon: RiChat3Line },
  owner: { name: "성과", icon: RiBarChart2Line },
};

export function ownerOptions(view: WorkView | null, viewer: WorkViewer, picked: string): WorkOwnerOption[] {
  const names = new Set<string>();
  for (const company of view?.data.companies ?? []) if (company.owner) names.add(company.owner);
  for (const duty of view?.data.duties?.duties ?? []) if (duty.ownerName) names.add(duty.ownerName);
  // 담당을 고른 동안의 자료는 전체라, 보던 소속의 이름만 남긴다.
  for (const name of names) if (view && !inSide(view.state.side, name)) names.delete(name);
  if (picked) names.add(picked);
  names.delete(viewer.name);
  return [
    { value: "", label: "전체" },
    ...(viewer.name ? [{ value: viewer.name, label: "내 담당" }] : []),
    ...[...names].sort((a, b) => a.localeCompare(b, "ko")).map((name) => ({ value: name, label: name })),
  ];
}

export async function downloadWorkSheet(
  view: WorkView,
  saveSheet: NonNullable<DeadlineFeatures["saveSheet"]>,
  notify: WorkView["notify"],
): Promise<void> {
  try {
    await saveSheet(workSheet(view));
  } catch {
    notify({ text: "엑셀 파일을 만들지 못했습니다.", tone: "error" });
  }
}

export function WorkHead({
  tabs,
  state,
  viewer,
  wide,
  go,
  onPickTab,
  notify,
  view,
  denied,
  questions,
  onOpenSettings,
  saveSheet,
  noTitle = false,
  sides = false,
  ownerOptions: givenOwners,
  onDownload,
}: WorkHeadProps) {
  const navRef = useRef<HTMLElement>(null);
  const exporting = useRef(false);

  // 좁은 화면에서 고른 탭이 옆으로 잘려 있으면 보이는 자리로 민다.
  useEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!nav || !tab) return;
    const box = nav.getBoundingClientRect();
    const one = tab.getBoundingClientRect();
    if (one.right > box.right) nav.scrollLeft += one.right - box.right + 8;
    else if (one.left < box.left) nav.scrollLeft -= box.left - one.left + 8;
  }, [state.tab]);

  const listTab = state.tab === "company" || state.tab === "policy";
  const canDownload = Boolean(onDownload || (saveSheet && wide && view && listTab));
  const showTools = !denied && (viewer.manager || Boolean(questions) || Boolean(onOpenSettings && viewer.manager && wide) || canDownload);
  const owners = givenOwners ?? ownerOptions(view, viewer, state.owner);

  const download = async () => {
    if (onDownload) return onDownload();
    if (!view || !saveSheet || exporting.current) return;
    exporting.current = true;
    try {
      await downloadWorkSheet(view, saveSheet, notify);
    } finally {
      exporting.current = false;
    }
  };

  return (
    <header id="head" className="sticky top-0 z-30 border-b border-separator-border bg-background-primary-default px-4 pb-3 pt-4 sm:px-6">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className={cx("flex min-w-0 flex-wrap items-center gap-3", noTitle && !showTools && "hidden")}>
          {!noTitle && <h1 className="text-title-3-semibold tracking-tight text-text-primary">컨설팅 진행 관리</h1>}
          {showTools && (
            <div className="flex flex-wrap items-center gap-2">
              {sides && <SidePills side={state.owner ? null : state.side} onPick={(side) => go(sidePatch(state, side))} />}
              {viewer.manager && (
                <div className="inline-flex items-center gap-1.5 text-body-2-regular text-text-secondary">
                  <span>담당자</span>
                  <Select
                    aria-label="담당자"
                    size="sm"
                    selectedKey={state.owner || "__all__"}
                    onSelectionChange={(key) => go({ owner: key === "__all__" ? "" : String(key ?? ""), dutyId: null, when: null })}
                    triggerClassName="max-sm:h-10"
                  >
                    {owners.map((opt) => (
                      <SelectItem key={opt.value || "__all__"} id={opt.value || "__all__"} textValue={opt.label}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </Select>
                </div>
              )}
              {questions && (
                <Button size="small" variant="secondary" onClick={questions.open} className="max-sm:h-10">
                  강사 질문함
                  {questions.count !== null && (
                    <>
                      {" "}
                      <Counter>{questions.count}</Counter>
                    </>
                  )}
                </Button>
              )}
              {canDownload && (
                <Button size="small" variant="secondary" onClick={() => void download()} className="max-sm:h-10">
                  엑셀 내려받기
                </Button>
              )}
              {onOpenSettings && viewer.manager && wide && (
                <Button size="small" variant="secondary" onClick={onOpenSettings} className="max-sm:h-10">
                  설정
                </Button>
              )}
            </div>
          )}
        </div>
        <nav ref={navRef} aria-label="화면" className="min-w-0 overflow-x-auto lg:ml-auto">
          <div className="inline-flex w-max items-center gap-1">
            {tabs.map((tab) => {
              const { name, icon: Icon } = WORK_TAB_META[tab];
              const selected = !denied && tab === state.tab;
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={selected}
                  aria-current={selected ? "page" : undefined}
                  disabled={denied}
                  onClick={() => onPickTab(tab)}
                  className={cx(
                    "group relative flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-[5px] text-body-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-10",
                    selected ? "bg-pill-tab-blue-selected-background text-accent-500" : "text-text-primary hover:bg-pill-tab-blue-hover-background",
                  )}
                >
                  <Icon aria-hidden className={cx("size-5 shrink-0", selected ? "text-accent-500" : "text-foreground-icon-secondary")} />
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </header>
  );
}
