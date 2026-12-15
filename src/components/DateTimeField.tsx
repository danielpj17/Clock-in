"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { fmtLocalDate, isLocalDate, type LocalDate } from "@/lib/dates";
import { Calendar } from "./Calendar";
import { Popover } from "./Popover";

const STEP_MIN = 15;
const TIMES = Array.from({ length: (24 * 60) / STEP_MIN }, (_, i) => {
  const min = i * STEP_MIN;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
});

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** `14:30` → `2:30 PM` */
function fmtClock(t: string): string {
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * Date + time editor. `value` is a wall-clock `yyyy-MM-ddTHH:mm` string; either
 * half may be missing ("2026-12-15T") while the user is still filling it in.
 *
 * The time stays a native input: it can be typed on a keyboard to the exact
 * minute, and phones show their own time wheel. Only the browser's dropdown is replaced.
 */
export function DateTimeField({
  label,
  value,
  today,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  today: LocalDate;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState<"date" | "time" | null>(null);
  const dateButton = useRef<HTMLButtonElement>(null);
  const timeBox = useRef<HTMLDivElement>(null);
  const timeInput = useRef<HTMLInputElement>(null);

  const [datePart = "", timePart = ""] = value.split("T");
  const date = isLocalDate(datePart) ? datePart : null;

  const close = useCallback(() => setOpen(null), []);
  function pick(next: string, focus: HTMLElement | null) {
    onChange(next);
    setOpen(null);
    focus?.focus();
  }

  return (
    <div role="group" aria-labelledby={id} className={disabled ? "opacity-50" : undefined}>
      <div id={id} className="label">
        {label}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-2 pointer-coarse:grid-cols-[minmax(0,1fr)_7rem]">
        <button
          ref={dateButton}
          type="button"
          className="input flex items-center gap-2 whitespace-nowrap text-left enabled:hover:border-muted"
          aria-haspopup="dialog"
          aria-expanded={open === "date"}
          disabled={disabled}
          onClick={() => setOpen("date")}
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <rect x="3" y="4" width="14" height="13" rx="2.5" />
            <path d="M3 8.5h14M7 2.5v3M13 2.5v3" />
          </svg>
          {date ? (
            <span>
              {fmtLocalDate(date, "EEE, MMM d")}
              <span className="hidden min-[420px]:inline">, {date.slice(0, 4)}</span>
            </span>
          ) : (
            <span className="text-muted">Pick a date</span>
          )}
        </button>

        <div ref={timeBox} className="relative">
          <input
            ref={timeInput}
            type="time"
            aria-label={`${label} time`}
            className="input h-full appearance-none enabled:hover:border-muted [&::-webkit-calendar-picker-indicator]:hidden"
            value={timePart}
            disabled={disabled}
            onChange={(e) => onChange(`${datePart}T${e.target.value}`)}
          />
          <button
            type="button"
            className="absolute inset-y-1 right-1 flex w-8 items-center justify-center rounded-md text-muted enabled:hover:bg-surface-2 enabled:hover:text-text pointer-coarse:hidden"
            aria-label={`Choose ${label.toLowerCase()} time`}
            aria-haspopup="dialog"
            aria-expanded={open === "time"}
            disabled={disabled}
            onClick={() => setOpen("time")}
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="10" cy="10" r="7" />
              <path d="M10 6v4l2.5 1.5" />
            </svg>
          </button>
        </div>
      </div>

      {open === "date" && (
        <Popover anchor={dateButton} label={`${label} date`} onClose={close}>
          <Calendar value={date} today={today} onSelect={(d) => pick(`${d}T${timePart}`, dateButton.current)} />
        </Popover>
      )}
      {open === "time" && (
        <Popover anchor={timeBox} label={`${label} time`} onClose={close}>
          <TimeList value={timePart} onSelect={(t) => pick(`${datePart}T${t}`, timeInput.current)} />
        </Popover>
      )}
    </div>
  );
}

/** Quarter-hour choices, opened at the one nearest the current time. */
function TimeList({ value, onSelect }: { value: string; onSelect: (t: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [nearest] = useState(() =>
    Math.min(TIMES.length - 1, Math.round(minutesOf(value || "09:00") / STEP_MIN)),
  );

  useLayoutEffect(() => {
    const el = list.current;
    const item = el?.children[nearest] as HTMLElement | undefined;
    if (!el || !item) return;
    el.scrollTop = item.offsetTop - (el.clientHeight - item.offsetHeight) / 2;
    item.focus({ preventScroll: true });
  }, [nearest]);

  function onKeyDown(e: React.KeyboardEvent) {
    const current = document.activeElement;
    const next =
      e.key === "ArrowDown" ? current?.nextElementSibling : e.key === "ArrowUp" ? current?.previousElementSibling : null;
    if (!next) return;
    e.preventDefault();
    (next as HTMLElement).focus();
  }

  return (
    <div ref={list} className="relative h-60 w-[8.5rem] overflow-y-auto p-1 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]" onKeyDown={onKeyDown}>
      {TIMES.map((t, i) => (
        <button
          key={t}
          type="button"
          tabIndex={i === nearest ? 0 : -1}
          aria-pressed={t === value}
          className={`block w-full rounded-lg px-3 py-2 text-left text-sm tabular-nums ${
            t === value ? "bg-accent font-semibold text-bg" : "hover:bg-surface-2 focus:bg-surface-2"
          }`}
          onClick={() => onSelect(t)}
        >
          {fmtClock(t)}
        </button>
      ))}
    </div>
  );
}
