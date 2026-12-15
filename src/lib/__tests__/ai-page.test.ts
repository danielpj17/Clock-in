import { describe, expect, it } from "vitest";
import { buildAiPage } from "../ai-page";
import type { Shift } from "../hours";
import { periodFor } from "../periods";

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
  shift("2026-11-17T14:55:00Z", "2026-11-17T16:00:00Z", "Meetings"), // 7:55–9:00 AM, 1.08
  shift("2026-11-17T05:10:00Z", "2026-11-17T05:50:00Z", "AOP\tfiles"), // Nov 16, 10:10–10:50 PM, 0.67
  shift("2026-12-01T17:00:00Z", "2026-12-01T19:00:00Z", "Capex"),
  shift("2026-12-02T17:00:00Z", null),
];
const now = Date.parse("2026-12-02T18:00:00Z");
const page = (start?: string) =>
  buildAiPage({
    shifts,
    settings,
    now,
    status: "x",
    only: start ? periodFor(start, settings) : undefined,
    linkFor: (p) => `link:${p.start}`,
  });

describe("AI page", () => {
  it("gives each range exactly as it belongs in the tab", () => {
    const p = page("2026-11-20");
    expect(p).toContain('## Tab "11/14-11/27"');
    expect(p).toContain("A1:A2\n```\nNov 14 - 27, 2026\nDaniel Johnson\n```");
    expect(p).toContain("A5:B7\n```\nRate\t30.00\nTotal Hours\t=SUM(D10:D11)\nTotal Amount\t=B5*B6\n```");
    expect(p).toContain(
      "A9:E11\n```\nDate\tClock in\tClock out\tHours\tDescription\n" +
        "11/16/2026\t10:10 PM\t10:50 PM\t0.67\tAOP files\n11/17/2026\t7:55 AM\t9:00 AM\t1.08\tMeetings\n```",
    );
    expect(p).toContain("2 shifts, 1.75 hrs, $52.50");
    expect(p).not.toContain('## Tab "11/28-12/11"');
  });

  it("leaves a running shift out of the rows and the total", () => {
    const p = page("2026-12-02");
    expect(p).toContain("1 shift, 2.00 hrs");
    expect(p).toContain("A shift is running right now");
    expect(p).not.toContain("12/2/2026\t");
  });

  it("shows the current and previous periods by default and lists them all", () => {
    const p = page();
    expect(p.indexOf('## Tab "11/28-12/11"')).toBeLessThan(p.indexOf('## Tab "11/14-11/27"'));
    expect(p).toContain("link:2026-11-28");
    expect(p).toContain("link:2026-11-14");
  });

  it("works with no shifts at all", () => {
    const p = buildAiPage({ shifts: [], settings, now, status: "x", linkFor: () => "link" });
    expect(p).toContain("0 shifts, 0.00 hrs");
    expect(p).toContain("A9:E9\n");
  });
});
