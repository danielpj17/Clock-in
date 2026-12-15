import { addDays, fmtDateRange, fmtIn, fmtTabName, todayIn } from "./dates";
import { shiftDate, totalHours, fmtMoney, payFor, type Shift } from "./hours";
import { periodAt, periodFor, type Period } from "./periods";
import { buildReport, toHTML, toSheet, toTSV } from "./report";
import type { AppSettings } from "./types";

interface Input {
  shifts: Shift[];
  settings: AppSettings;
  now: number;
  /** One line such as "Not clocked in". */
  status: string;
  /** Show just this period in full; otherwise the last finished one and the current one. */
  only?: Period;
  linkFor: (p: Period) => string;
}

const inPeriod = (s: Shift, p: Period, tz: string) => {
  const d = shiftDate(s, tz);
  return d >= p.start && d <= p.end;
};

const count = (n: number) => `${n} shift${n === 1 ? "" : "s"}`;

/** One period, with the same report the "Copy for Google Sheets" button copies. */
function periodSection(p: Period, { shifts, settings: s, now }: Input): string {
  const rows = shifts.filter((x) => inPeriod(x, p, s.timezone));
  const sheet = toSheet(buildReport(rows, p, s.timezone, s.hourlyRate, now), s.employeeName);
  const hours = totalHours(rows, now);
  const pay = payFor(hours, s.hourlyRate);
  const running = rows.some((x) => !x.clockOut);
  const finished = p.end < todayIn(s.timezone, now);
  const state = running
    ? "A shift is still running, so this isn't final. Don't add it to the spreadsheet yet."
    : finished
      ? "Finished: ready for the spreadsheet."
      : "Still in progress: don't add it to the spreadsheet yet.";
  return [
    `## Pay period ${fmtTabName(p.start, p.end)} (${fmtDateRange(p.start, p.end)}, ${p.end.slice(0, 4)})`,
    `${state} ${count(rows.length)}, ${hours.toFixed(2)} hrs${pay == null ? "" : `, ${fmtMoney(pay)}`}.`,
    "",
    "Report, tab-separated:",
    "```tsv",
    toTSV(sheet),
    "```",
    ...(finished && !running ? ["", "Report, formatted (HTML):", "```html", toHTML(sheet), "```"] : []),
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
  const lastFinished = periodAt(current.index - 1, s);
  const tab = fmtTabName(lastFinished.start, lastFinished.end);
  const detailed = only ? [only] : [lastFinished, current];

  const indexes = shifts.map((x) => periodFor(shiftDate(x, s.timezone), s).index);
  const oldest = Math.min(current.index, ...indexes);
  const newest = Math.max(current.index, ...indexes);
  const list: string[] = [];
  for (let i = newest; i >= oldest; i--) {
    const p = periodAt(i, s);
    const rows = shifts.filter((x) => inPeriod(x, p, s.timezone));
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
    `The spreadsheet has one tab per finished pay period, named like its dates. The most recent finished one is "${tab}".`,
    `1. Look for a tab named "${tab}". If it exists, stop: there is nothing to do.`,
    `2. If it doesn't, add a new, empty sheet at the very beginning of the file and name it exactly "${tab}".`,
    `3. Paste that period's report into cell A1${only ? ` (${linkFor(lastFinished)})` : " (it's below)"}. Use the formatted HTML version if you can paste HTML (in the Google Sheets API: pasteData with html: true); it keeps the bold text, boxes and number formats. Otherwise enter the tab-separated version from A1, as if typed, so the formulas work.`,
    "4. Check that Total Hours in B6 shows the same number of hours as this page.",
    "Copy the report exactly and don't change any other tab.",
    "",
    ...detailed.flatMap((p) => [periodSection(p, input), ""]),
    "# All pay periods",
    "Open a link for that period's full detail.",
    ...list,
    "",
  ].join("\n");
}
