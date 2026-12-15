"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

const GAP = 6;
const EDGE = 8;

/**
 * Floating panel placed under `anchor`, nudged to stay inside the viewport.
 * An invisible backdrop swallows the outside click, so dismissing the panel
 * doesn't also dismiss the dialog behind it.
 */
export function Popover({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = panel.current;
    const a = anchor.current;
    if (!el || !a) return;
    const r = a.getBoundingClientRect();
    const left = Math.min(r.left, window.innerWidth - el.offsetWidth - EDGE);
    const top = Math.min(r.bottom + GAP, window.innerHeight - el.offsetHeight - EDGE);
    el.style.left = `${Math.max(EDGE, left)}px`;
    el.style.top = `${Math.max(EDGE, top)}px`;
  }, [anchor]);

  useLayoutEffect(() => {
    window.addEventListener("resize", onClose);
    return () => window.removeEventListener("resize", onClose);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-50" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-label={label}
        className="card fixed z-50 max-h-[calc(100dvh-16px)] overflow-y-auto shadow-2xl"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      >
        {children}
      </div>
    </>
  );
}
