"use client";

import { type ReactNode, useId } from "react";
import { SidePanel } from "../SidePanel";

interface WorkDrawerProps {
  title: string;
  wide?: boolean;
  /** 저장하는 동안 닫지 못하게 붙든다. */
  locked?: boolean;
  onClose(): void;
  children: ReactNode;
}

/** 이 화면의 옆 서랍 한 벌 — 폭과 닫기 글만 정한다. Esc · 바깥 누름 · 초점 가둠과 되돌림은 공용 옆 창이 한다. */
export function WorkDrawer({ title, wide = false, locked, onClose, children }: WorkDrawerProps) {
  const titleId = useId();
  return (
    <SidePanel
      open
      manageFocus
      slide
      locked={locked}
      title={title}
      titleId={titleId}
      onClose={onClose}
      widthClass={wide ? "sm:max-w-[900px]" : "sm:max-w-[600px]"}
      headClassName="max-[861px]:px-4"
      closeIcon="닫기"
      closeClassName="w-auto border border-wedly-bd px-3 text-wedly-sub font-bold text-wedly-t1 max-[861px]:h-10"
    >
      {children}
    </SidePanel>
  );
}
