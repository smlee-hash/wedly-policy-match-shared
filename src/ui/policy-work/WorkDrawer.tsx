"use client";

import type { ReactNode } from "react";
import { SidePanel } from "../SidePanel";

/** 이 화면의 옆 서랍 한 벌 — 폭과 닫기 글만 정한다. Esc · 바깥 누름 · 초점 가둠과 되돌림은 공용 옆 창이 한다. */
export function WorkDrawer({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose(): void; children: ReactNode }) {
  return (
    <SidePanel
      open
      manageFocus
      slide
      title={title}
      onClose={onClose}
      widthClass={wide ? "sm:max-w-[900px]" : "sm:max-w-[600px]"}
      closeIcon="닫기"
      closeClassName="w-auto border border-wedly-bd px-3 text-wedly-sub font-bold text-wedly-t1 max-[861px]:h-10"
    >
      {children}
    </SidePanel>
  );
}
