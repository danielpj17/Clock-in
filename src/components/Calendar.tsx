"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, addMonths, fmtLocalDate, type LocalDate } from "@/lib/dates";
import { weekFor } from "@/lib/periods";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]; // weeks start Monday, like the week grid

/** Month grid for picking one date. Arrow keys move by day/week, Page Up/Down by month. */
export function Calendar({
  value,
  today,
  onSelect,
}: {
  value: LocalDate | null;
  today: LocalDate;
  onSelect: (d: LocalDate) => void;
}) {
  const [cursor, setCursor] = useState<LocalDate>(value ?? today);
  const cursorButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(true);

  useEffect(() => {
    if (moveFocus.current) cursorButton.current?.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [cursor]);

  const month = cursor.slice(0, 7);
  const first = weekFor(`${month}-01`).start;
  // Always six weeks, so the panel doesn't change height between months.
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));

  function onKeyDown(e: React.KeyboardEvent) {
    const next = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1),
      PageDown: () => addMonths(cursor, 1),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    moveFocus.current = true;
    setCursor(next());
  }

  const arrow = "flex h-9 w-9 items-center justify-center rounded-lg text-xl leading-none text-muted hover:bg-surface-2 hover:text-text";

  return (
    <div className="w-[284px] p-3">
      <div className="mb-2 flex items-center">
        <span className="ml-2 flex-1 text-sm font-semibold" aria-live="polite">
          {fmtLocalDate(cursor, "MMMM yyyy")}
        </span>
        <button type="button" className={arrow} aria-label="Previous month" onClick={() => setCursor(addMonths(cursor, -1))}>
          ‹
        </button>
        <button type="button" className={arrow} aria-label="Next month" onClick={() => setCursor(addMonths(cursor, 1))}>
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 justify-items-center text-xs font-medium text-muted" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d} className="pb-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 justify-items-center gap-y-0.5" onKeyDown={onKeyDown}>
        {days.map((d) => {
          const selected = d === value;
          const tone = selected
            ? "bg-accent font-semibold text-bg"
            : d === today
              ? "font-semibold text-accent ring-1 ring-inset ring-accent hover:bg-surface-2"
              : d.startsWith(month)
                ? "hover:bg-surface-2"
                : "text-muted/60 hover:bg-surface-2";
          return (
            <button
              key={d}
              ref={d === cursor ? cursorButton : undefined}
              type="button"
              tabIndex={d === cursor ? 0 : -1}
              aria-label={fmtLocalDate(d, "EEEE, MMMM d, yyyy")}
              aria-pressed={selected}
              aria-current={d === today ? "date" : undefined}
              className={`h-9 w-9 rounded-full text-sm transition-colors ${tone}`}
              onClick={() => onSelect(d)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="mt-2 w-full rounded-lg py-2 text-sm font-medium text-accent hover:bg-surface-2"
        onClick={() => onSelect(today)}
      >
        Today
      </button>
    </div>
  );
}
