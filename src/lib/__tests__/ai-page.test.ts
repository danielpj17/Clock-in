import { describe, expect, it } from "vitest";
import { buildAiPage } from "../ai-page";
import type { Shift } from "../hours";
import { periodFor } from "../periods";
import { buildReport, toHTML, toSheet, toTSV } from "../report";

const settings = {
  periodAnchor: "2026-11-14",
  periodLengthDays: 14,
  hourlyRate: 30,
  employeeName: "Daniel Johnson",
  timezone: "America/Denver",
  dayStartHour: 6,
  dayEndHour: 22,
};
const shift = (clockIn: string, clockOut: string | null, note = ""): Shift => ({ id: clockIn, clockIn, clockOut, note, source: "app" });
const shifts = [
  shift("2026-11-17T05:10:00Z", "2026-11-17T05:50:00Z", "AOP files"), // 0.67
  shift("2026-11-17T14:55:00Z", "2026-11-17T16:00:00Z", "Meetings"), // 1.08
  shift("2026-12-01T17:00:00Z", "2026-12-01T19:00:00Z", "Capex"),
];
const now = Date.parse("2026-12-02T18:00:00Z");
const page = (rows = shifts, start?: string) =>
  buildAiPage({
    shifts: rows,
    settings,
    now,
    status: "x",
    only: start ? periodFor(start, settings) : undefined,
    linkFor: (p) => `link:${p.start}`,
  });

describe("AI page", () => {
  it("asks for the most recent finished period, not the one in progress", () => {
    const p = page();
    expect(p).toContain('Look for a tab named "11/14-11/27". If it exists, stop');
    expect(p).toContain('at the very beginning of the file and name it exactly "11/14-11/27"');
    expect(p).not.toContain('a tab named "11/28-12/11"');
    expect(p).toContain("Pay period 11/14-11/27 (Nov 14 – 27, 2026)\nFinished: ready for the spreadsheet. 2 shifts, 1.75 hrs, $52.50.");
    expect(p).toContain("Still in progress: don't add it to the spreadsheet yet. 1 shift, 2.00 hrs");
  });

  it("gives the same report the Copy for Google Sheets button copies", () => {
    const sheet = toSheet(buildReport(shifts, periodFor("2026-11-14", settings), settings.timezone, 30, now), "Daniel Johnson");
    const p = page();
    expect(p).toContain(`\`\`\`html\n${toHTML(sheet)}\n\`\`\``);
    expect(p).toContain(`\`\`\`tsv\n${toTSV(sheet)}\n\`\`\``);
  });

  it("holds back a finished period while one of its shifts is still running", () => {
    const p = page([...shifts, shift("2026-11-27T17:00:00Z", null)], "2026-11-20");
    expect(p).toContain("A shift is still running, so this isn't final. Don't add it");
    expect(p).not.toContain("```html");
  });

  it("lists every period and works with no shifts at all", () => {
    expect(page()).toContain("link:2026-11-28");
    expect(page()).toContain("link:2026-11-14");
    expect(page([])).toContain("0 shifts, 0.00 hrs");
  });
});
