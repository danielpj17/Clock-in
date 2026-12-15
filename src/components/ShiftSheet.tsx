"use client";

import { useState } from "react";
import { api } from "@/lib/api-client";
import { addDays, diffDays, fromLocalInput, isLocalDate, toLocalInput, todayIn } from "@/lib/dates";
import { fmtDuration, isValidShiftRange, type Shift } from "@/lib/hours";
import { DateTimeField } from "./DateTimeField";

interface Props {
  /** Existing shift to edit, or null to create a new one. */
  shift: Shift | null;
  /** Default clock-in for a new shift (ms). */
  defaultStart: number;
  tz: string;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * Bottom-sheet editor. The parent keys this component by shift id so state
 * initializes fresh for each shift instead of being synced in an effect.
 */
export function ShiftSheet({ shift, defaultStart, tz, onClose, onSaved }: Props) {
  const isNew = !shift;
  const initialStart = defaultStart;
  const [clockIn, setClockIn] = useState(() =>
    shift ? toLocalInput(shift.clockIn, tz) : toLocalInput(initialStart, tz),
  );
  const [clockOut, setClockOut] = useState(() =>
    shift ? (shift.clockOut ? toLocalInput(shift.clockOut, tz) : "") : toLocalInput(initialStart + 3_600_000, tz),
  );
  const [stillOpen, setStillOpen] = useState(() => !!shift && !shift.clockOut);
  const [note, setNote] = useState(shift?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const inDate = fromLocalInput(clockIn, tz);
  const outDate = stillOpen ? null : fromLocalInput(clockOut, tz);
  const rangeError = inDate ? isValidShiftRange(inDate.getTime(), outDate?.getTime() ?? (stillOpen ? null : NaN)) : "Enter a clock-in time";
  const duration = inDate && outDate && !rangeError ? fmtDuration(outDate.getTime() - inDate.getTime()) : null;

  const today = todayIn(tz);

  /** Moving the clock-in to another day carries the clock-out along with it. */
  function changeClockIn(next: string) {
    const [from] = clockIn.split("T");
    const [to] = next.split("T");
    const [outDay, outTime] = clockOut.split("T");
    if (from !== to && isLocalDate(from) && isLocalDate(to) && isLocalDate(outDay)) {
      setClockOut(`${addDays(outDay, diffDays(to, from))}T${outTime}`);
    }
    setClockIn(next);
  }

  function changeStillOpen(next: boolean) {
    setStillOpen(next);
    // Closing an open shift: start from the day it began and leave the time to fill in.
    if (!next && !clockOut) setClockOut(`${clockIn.split("T")[0]}T`);
  }

  async function save() {
    if (!inDate || rangeError) return;
    setBusy(true);
    setError(null);
    const body = { clockIn: inDate.toISOString(), clockOut: outDate ? outDate.toISOString() : null, note };
    try {
      if (isNew) await api("/api/shifts", { method: "POST", body: JSON.stringify(body) });
      else await api(`/api/shifts/${shift.id}`, { method: "PATCH", body: JSON.stringify(body) });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!shift) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await api(`/api/shifts/${shift.id}`, { method: "DELETE" });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="card w-full max-w-lg p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">{isNew ? "Add shift" : "Edit shift"}</h2>
          <button type="button" className="text-sm text-muted" onClick={onClose}>
            Cancel
          </button>
        </div>

        <div className="space-y-3">
          <DateTimeField label="Clock in" value={clockIn} today={today} onChange={changeClockIn} />
          <DateTimeField label="Clock out" value={clockOut} today={today} disabled={stillOpen} onChange={setClockOut} />
        </div>

        <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            className="h-4 w-4 accent-accent"
            checked={stillOpen}
            onChange={(e) => changeStillOpen(e.target.checked)}
          />
          Still clocked in
        </label>

        <div className="mt-3">
          <label className="label">What did you work on?</label>
          <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </div>

        <div className="mt-2 flex items-center justify-between text-sm">
          <span className="text-muted">{duration ? `Duration: ${duration}` : stillOpen ? "Open shift" : ""}</span>
          {rangeError && clockIn && <span className="text-danger">{rangeError}</span>}
        </div>
        {error && <p className="mt-1 text-sm text-danger">{error}</p>}

        <div className="mt-4 flex gap-2">
          {!isNew && (
            <button type="button" className="btn-danger" onClick={remove} disabled={busy}>
              {confirmDelete ? "Really delete?" : "Delete"}
            </button>
          )}
          <button type="button" className="btn-primary ml-auto" onClick={save} disabled={busy || !!rangeError}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
