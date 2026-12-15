import { error, handler } from "@/lib/api";
import { buildAiPage } from "@/lib/ai-page";
import { getSettings, listShifts } from "@/lib/data";
import { fmtIn, isLocalDate } from "@/lib/dates";
import { periodFor } from "@/lib/periods";

export const dynamic = "force-dynamic";

/**
 * GET /api/ai?start=YYYY-MM-DD → plain-text page for AI assistants: status, every pay
 * period, and how to add a finished period to the spreadsheet. `start` is any date inside
 * one period to show (default: the last finished period and the current one).
 */
export const GET = handler(async (req) => {
  const url = new URL(req.url);
  const start = url.searchParams.get("start");
  if (start && !isLocalDate(start)) return error("start must be YYYY-MM-DD");
  const now = Date.now();
  const settings = await getSettings();
  const shifts = await listShifts(new Date(0), new Date("9999-01-01"));
  const open = shifts.find((s) => !s.clockOut);
  // Assistants can often only follow complete links, so pass along a token that came in the URL.
  const token = url.searchParams.get("token");

  const page = buildAiPage({
    shifts,
    settings,
    now,
    status: open
      ? `clocked in since ${fmtIn(Date.parse(open.clockIn), settings.timezone, "EEE, MMM d, h:mm a")}`
      : "not clocked in",
    only: start ? periodFor(start, settings) : undefined,
    linkFor: (p) => {
      const link = new URL("/api/ai", url.origin);
      link.searchParams.set("start", p.start);
      if (token) link.searchParams.set("token", token);
      return link.href;
    },
  });
  return new Response(page, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}, "read");
