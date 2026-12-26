"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { cn } from "@wedly/ui-shared/ui/cn";

/** 닫히는 움직임(0.22초)이 끝난 뒤 닫는다. */
const SLIDE_OUT_MS = 230;

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** 제목 줄의 id. 옆 창 위에 또 옆 창을 여는 화면은 창마다 다르게 준다 — 같으면 위 창을 아래 창 이름으로 읽어 준다. */
  titleId?: string;
  /** 제목 줄 띠에 덧붙일 모양(휴대폰 좌우 여백 등). */
  headClassName?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  /**
   * 참이면 뒤 배경을 어둡게 덮지 않고, 뒤쪽을 계속 누를 수 있게 둔다.
   * 목록을 보면서 상세를 읽어야 하는 화면에서 쓴다. 기본은 거짓(지금까지의 동작 그대로).
   */
  inline?: boolean;
  /**
   * 참이면 열릴 때 초점을 닫기 단추로 옮기고, 닫히면 열기 전에 초점이 있던 자리로 돌려준다.
   * 본문에도 Tab 으로 들어갈 수 있다 — 본문에 누를 것이 없는 창을 키보드로 내려 볼 길이 이것뿐이다.
   * 기본은 거짓(지금까지의 동작 그대로).
   */
  manageFocus?: boolean;
  /**
   * 참이면 오른쪽에서 밀려 들어오고, 닫을 때(닫기 단추·덮개·Esc) 밀려 나간 뒤 `onClose` 를 부른다.
   * 움직임 줄이기를 켠 기기에서는 움직이지 않는다. 기본은 거짓(지금까지의 동작 그대로 — 누르면 바로 `onClose`).
   */
  slide?: boolean;
  /** 참이면 닫기 단추·덮개·Esc 가 듣지 않는다 — 저장하는 동안 붙들 때 쓴다. 기본은 거짓. */
  locked?: boolean;
  /** 닫기 단추를 읽어 주는 이름. */
  closeLabel?: string;
  /** 닫기 그림. 안 주면 지금까지 쓰던 그림이다. */
  closeIcon?: ReactNode;
  /** 닫기 단추에 덧쓸 클래스(글자색 등). */
  closeClassName?: string;
}

const stay = () => {};

type PanelRef = RefObject<HTMLDivElement | null>;
/** 지금 열려 있는 옆 창들. */
const openPanels = new Set<PanelRef>();
/** 어느 창이 이미 받은 Esc. 그 창이 바로 사라져도 아래 창이 같은 누름을 또 받지 않는다. */
let takenEsc: KeyboardEvent | null = null;

/** 옆 창 위에 또 옆 창이 떠 있으면 맨 위 창만 자판을 듣는다. 겹치는 차례는 문서 차례와 같다(z 값이 모두 같다). */
function isTopPanel(panel: PanelRef): boolean {
  const own = panel.current;
  if (!own) return true;
  return ![...openPanels].some(
    ({ current }) => !!current && current !== own && (own.compareDocumentPosition(current) & 4) /* 뒤에 있음 */ !== 0,
  );
}

export function SidePanel({
  open,
  onClose,
  title,
  titleId = "side-panel-title",
  headClassName,
  description,
  children,
  footer,
  widthClass = "sm:max-w-lg",
  inline = false,
  manageFocus = false,
  slide = false,
  locked = false,
  closeLabel = "닫기",
  closeIcon,
  closeClassName,
}: SidePanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const slideOut = useCallback(() => {
    if (closeTimer.current) return; // 나가는 사이 또 눌러도 한 번만 닫는다.
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      onClose();
    }, SLIDE_OUT_MS);
  }, [onClose]);
  const requestClose = locked ? stay : slide ? slideOut : onClose;

  // 나가는 사이 부모가 먼저 닫았으면 남은 예약을 버린다 — 다음에 열 때 나가던 모양으로 열리지 않게.
  useEffect(() => {
    if (!open) return;
    return () => {
      if (!closeTimer.current) return;
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
      setClosing(false);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !manageFocus) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      // 여는 사이 목록이 바뀌어 그 줄이 사라졌으면 건드리지 않는다.
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, manageFocus]);

  useEffect(() => {
    if (!open) return;
    openPanels.add(panelRef);
    return () => {
      openPanels.delete(panelRef);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || takenEsc === e || !isTopPanel(panelRef)) return;
      takenEsc = e;
      requestClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, requestClose]);

  /**
   * 초점 가둠 — Tab 이 패널 안에서만 돈다.
   *
   * 왜 필요한가: 이 패널은 `aria-modal="true"` 라고 스스로 밝히는데, 실제로는 Tab 을 몇 번 누르면
   * 뒤쪽 목록으로 초점이 새어 나갔다. 읽어 주는 도구는 「뒤는 없는 셈」이라 안내하는데 키보드는
   * 뒤로 가 버리니, 눈으로 못 보는 사용자가 지금 어디에 있는지 알 수 없게 된다.
   *
   * ★ **더하기만 한다** — Esc·덮개 클릭·초점 이동 등 기존 동작은 그대로다.
   * ★ 덮개 없는 모드(inline)는 「뒤쪽을 계속 쓰라」고 만든 모드라 가두지 않는다.
   */
  useEffect(() => {
    if (!open || inline) return;
    function handleTab(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const root = panelRef.current;
      if (!root || !isTopPanel(panelRef)) return;
      const list = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && root.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleTab);
    return () => document.removeEventListener("keydown", handleTab);
  }, [open, inline]);

  if (!open) return null;

  return (
    <div className={cn("fixed inset-0 z-50 flex justify-end", inline && "pointer-events-none")}>
      {/* Backdrop — 덮개 없는 모드에서는 아예 그리지 않는다(뒤쪽을 계속 쓸 수 있게) */}
      {!inline && (
        <div
          className={cn(
            "absolute inset-0 bg-black/30 backdrop-blur-[2px]",
            slide && "transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none",
            closing && "opacity-0",
          )}
          onClick={requestClose}
          aria-hidden="true"
        />
      )}

      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={inline ? undefined : "true"}
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? "side-panel-description" : undefined}
        className={cn(
          "pointer-events-auto relative z-10 flex flex-col w-full bg-white shadow-2xl border-l border-wedly-bd",
          slide
            ? "transition-transform duration-[220ms] ease-[cubic-bezier(.2,.8,.2,1)] starting:translate-x-full motion-reduce:transition-none"
            : "animate-in slide-in-from-right duration-300",
          closing && "translate-x-full",
          widthClass,
        )}
      >
        {/* Header */}
        {(title || description) && (
          <div className={cn("flex items-start justify-between gap-4 px-6 py-4 border-b border-wedly-bd shrink-0", headClassName)}>
            <div className="flex flex-col gap-1 min-w-0">
              {title && (
                <h2 id={titleId} className="text-wedly-section font-semibold text-wedly-t1 truncate">
                  {title}
                </h2>
              )}
              {description && (
                <p id="side-panel-description" className="text-wedly-sub text-wedly-t2">
                  {description}
                </p>
              )}
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={requestClose}
              disabled={locked}
              aria-label={closeLabel}
              className={cn(
                "shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-lg",
                "text-wedly-muted hover:text-wedly-t1 hover:bg-wedly-bg-gray",
                "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wedly-accent",
                locked && "opacity-50",
                closeClassName,
              )}
            >
              {closeIcon ?? <X size={18} />}
            </button>
          </div>
        )}

        {/* Body — ★ p-4 를 바꾸면 API 현황판 서랍이 깨진다: 그쪽이 -m-4 로 이 여백을 상쇄해
            구분선을 양끝까지 긋는다(ApiStatusBoard.tsx 서랍 본문). 여백을 조정하려면 그쪽도 함께. */}
        <div
          className={cn(
            "flex-1 overflow-y-auto p-4",
            manageFocus &&
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-wedly-accent",
          )}
          {...(manageFocus ? { tabIndex: 0, role: "region", "aria-label": "내용" } : {})}
        >
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="shrink-0 px-6 py-4 border-t border-wedly-bd">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
