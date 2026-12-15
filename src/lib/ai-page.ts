import { addDays, fmtDateRange, fmtIn, fmtTabName, todayIn } from "./dates";
import { shiftDate, totalHours, fmtMoney, payFor, type Shift } from "./hours";
import { periodAt, periodFor, type Period } from "./periods";
import { buildReport, toSheet, toTSV, type Sheet } from "./report";
import type { AppSettings } from "./types";

interface Input {
  shifts: Shift[];
  settings: AppSettings;
  now: number;
  /** One line such as "Not clocked in". */
  status: string;
  /** Show just this period in full; otherwise the current and previous ones. */
  only?: Period;
  linkFor: (p: Period) => string;
}

const inPeriod = (s: Shift, p: Period, tz: string) => {
  const d = shiftDate(s, tz);
  return d >= p.start && d <= p.end;
};

const count = (n: number) => `${n} shift${n === 1 ? "" : "s"}`;

/** Columns c0..c1 of rows r0..r1 (0-based, inclusive) as tab-separated text. */
function block(sheet: Sheet, r0: number, r1: number, c0: number, c1: number): string {
  return toTSV({ ...sheet, rows: sheet.rows.slice(r0, r1 + 1).map((row) => Array.from({ length: c1 - c0 + 1 }, (_, i) => row[c0 + i] ?? null)) });
}

function periodSection(p: Period, { shifts, settings: s, now }: Input): string {
  const all = shifts.filter((x) => inPeriod(x, p, s.timezone));
  // A running shift has no final hours yet, so it must not reach the spreadsheet.
  const done = all.filter((x) => x.clockOut);
  const sheet = toSheet(buildReport(done, p, s.timezone, s.hourlyRate, now), s.employeeName);
  const last = sheet.rows.length;
  const hours = totalHours(done, now);
  const pay = payFor(hours, s.hourlyRate);
  const ended = p.end < todayIn(s.timezone, now);
  return [
    `## Tab "${fmtTabName(p.start, p.end)}" (${fmtDateRange(p.start, p.end)}, ${p.end.slice(0, 4)})`,
    `${ended ? "Finished" : "Still in progress"}. ${count(done.length)}, ${hours.toFixed(2)} hrs${pay == null ? "" : `, ${fmtMoney(pay)}`}.`,
    ...(all.length > done.length ? ["A shift is running right now. It is left out below until it is clocked out."] : []),
    "",
    "A1:A2",
    "```",
    block(sheet, 0, 1, 0, 0),
    "```",
    "A5:B7",
    "```",
    block(sheet, 4, 6, 0, 1),
    "```",
    `A9:E${last}`,
    "```",
    block(sheet, 8, last - 1, 0, 4),
    "```",
    `Nothing else belongs in A${last + 1}:E and below; clear any leftover shift rows there.`,
  ].join("\n");
}

/**
 * Everything an AI assistant needs to read this site and keep the timesheet
 * spreadsheet current, as one plain-text page.
 */
export function buildAiPage(input: Input): string {
  const { shifts, settings: s, now, only, linkFor } = input;
  const today = todayIn(s.timezone, now);
  const current = periodFor(today, s);
  const detailed = only ? [only] : [current, periodAt(current.index - 1, s)];

  const indexes = shifts.map((x) => periodFor(shiftDate(x, s.timezone), s).index);
  const oldest = Math.min(current.index, ...indexes);
  const newest = Math.max(current.index, ...indexes);
  const list: string[] = [];
  for (let i = newest; i >= oldest; i--) {
    const p = periodAt(i, s);
    const rows = shifts.filter((x) => x.clockOut && inPeriod(x, p, s.timezone));
    list.push(`- ${fmtTabName(p.start, p.end)} (${p.start} to ${p.end}): ${count(rows.length)}, ${totalHours(rows, now).toFixed(2)} hrs. ${linkFor(p)}`);
  }

  return [
    `# Clock In: work hours${s.employeeName ? ` for ${s.employeeName}` : ""}`,
    `Generated ${fmtIn(now, s.timezone, "EEE, MMM d, yyyy h:mm a")} (${s.timezone}). If that isn't recent, this is a cached copy: reload before using it.`,
    "",
    `Now: ${input.status}`,
    `Hourly rate: ${s.hourlyRate == null ? "not set" : fmtMoney(s.hourlyRate)}`,
    `Current pay period: ${current.start} to ${current.end}. The next one starts ${addDays(current.end, 1)}.`,
    "",
    "# Updating the timesheet spreadsheet",
    "The spreadsheet has one tab per pay period, named as shown below. This page is the source of truth for hours.",
    "1. Find the tab for the period. If it's missing, duplicate the newest period tab, rename it, then clear E5:E7 and the shift rows from A10:E down.",
    "2. If anything is filled in under Payment Status, Payment Date or Payment Notes (E5:E7), that period has been handled: don't change the tab, and report any differences instead.",
    "3. Otherwise write each block below to the range above it. Values are tab-separated. Enter them as if typed, so dates, times and formulas work.",
    "4. Copy values exactly. Don't recalculate, round or reword them. Never write to E5:E7 for an existing tab.",
    "5. Check that Total Hours in B6 matches the hours shown here.",
    "Only change older tabs if asked: amounts here use today's hourly rate, which may differ from the rate back then.",
    "",
    ...detailed.flatMap((p) => [periodSection(p, input), ""]),
    "# All pay periods",
    "Open a link for that period's full detail.",
    ...list,
    "",
  ].join("\n");
}
