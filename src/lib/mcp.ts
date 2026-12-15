import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GET as getAiPage } from "@/app/api/ai/route";
import { POST as postClock } from "@/app/api/clock/route";
import { POST as postShift } from "@/app/api/shifts/route";
import { PATCH as patchShift } from "@/app/api/shifts/[id]/route";
import { getOpenShift, getSettings, listShifts } from "./data";
import { fmtTabName, fromLocalInput, isLocalDate, toLocalInput, todayIn } from "./dates";
import { durationMs, fmtDuration, shiftDate, type Shift } from "./hours";
import { periodBounds, periodFor } from "./periods";
import type { AppSettings } from "./types";

const INSTRUCTIONS = `Clock In tracks one person's work shifts.
To change a shift, call list_shifts to find it, then edit_shift with its id. A running shift can be edited too: changing its start or description leaves it running.
All times are the person's local wall-clock time. If it's unclear which shift or which time they mean, ask first.
For the timesheet spreadsheet, call get_timesheet and follow its steps.`;

const time = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, "Use YYYY-MM-DDTHH:mm, 24-hour")
  .describe("Local wall-clock time as YYYY-MM-DDTHH:mm (24-hour), e.g. 2026-12-15T13:30");
const date = z.string().describe("Any date inside the pay period, YYYY-MM-DD. Default: today").optional();

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));

/** Local time → ISO. Future times are almost always an AM/PM or date slip, so refuse them. */
function toInstant(value: string | undefined, s: AppSettings): string | undefined {
  if (value === undefined) return undefined;
  const d = isLocalDate(value.slice(0, 10)) ? fromLocalInput(value, s.timezone) : null;
  if (!d) throw new Error(`${value} is not a valid time`);
  if (d.getTime() > Date.now() + 60_000) {
    throw new Error(`${value} is in the future. It is now ${toLocalInput(Date.now(), s.timezone)}.`);
  }
  return d.toISOString();
}

function view(x: Shift, s: AppSettings) {
  const p = periodFor(shiftDate(x, s.timezone), s);
  return {
    id: x.id,
    start: toLocalInput(x.clockIn, s.timezone),
    end: x.clockOut ? toLocalInput(x.clockOut, s.timezone) : null,
    running: !x.clockOut,
    duration: fmtDuration(durationMs(x)),
    description: x.note,
    payPeriod: fmtTabName(p.start, p.end),
  };
}

/** A saved shift, plus a heads-up when the spreadsheet may already hold its old values. */
function saved(x: Shift, s: AppSettings) {
  const p = periodFor(shiftDate(x, s.timezone), s);
  const finished = p.end < todayIn(s.timezone);
  return json({
    saved: view(x, s),
    ...(finished && {
      warning: `Pay period ${fmtTabName(p.start, p.end)} has already ended. If it has a tab in the spreadsheet, that tab is now out of date. Tell the person; don't change the tab unless they ask.`,
    }),
  });
}

/**
 * The tools AI assistants get. Writes go through the same route handlers as the app,
 * called with the caller's own credentials, so permissions and validation can't differ.
 */
export function createMcpServer(outer: Request): McpServer {
  const server = new McpServer({ name: "clock-in", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  const request = (path: string, method = "GET", body?: unknown) => {
    const from = new URL(outer.url);
    const url = new URL(path, from.origin);
    const token = from.searchParams.get("token");
    if (token) url.searchParams.set("token", token);
    const headers = new Headers({ "content-type": "application/json" });
    const auth = outer.headers.get("authorization");
    if (auth) headers.set("authorization", auth);
    return new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  };
  const result = async (res: Response) => {
    const data = await res.json();
    // Thrown errors reach the assistant as a failed tool call with this message.
    if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
    return data;
  };

  server.registerTool(
    "get_timesheet",
    {
      description:
        "Clock status, hours and pay for every pay period, and the steps and report for adding a finished pay period to the timesheet spreadsheet.",
      inputSchema: { date: z.string().describe("Show only the pay period containing this date, YYYY-MM-DD").optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ date }) => {
      const res = await getAiPage(request(`/api/ai${date ? `?start=${encodeURIComponent(date)}` : ""}`), undefined);
      return res.ok ? text(await res.text()) : result(res);
    },
  );

  server.registerTool(
    "list_shifts",
    {
      description: "The shifts in one pay period, with the ids edit_shift needs. Includes the running shift, if any.",
      inputSchema: { date },
      annotations: { readOnlyHint: true },
    },
    async ({ date }) => {
      const s = await getSettings();
      if (date && !isLocalDate(date)) throw new Error("date must be YYYY-MM-DD");
      const p = periodFor(date ?? todayIn(s.timezone), s);
      const { from, to } = periodBounds(p, s.timezone);
      const rows = (await listShifts(from, to)).filter((x) => Date.parse(x.clockIn) >= from.getTime());
      // A shift left running since an earlier period still matters when asking about "now".
      const open = date ? null : await getOpenShift();
      if (open && !rows.some((x) => x.id === open.id)) rows.unshift(open);
      return json({
        now: toLocalInput(Date.now(), s.timezone),
        timezone: s.timezone,
        payPeriod: { tab: fmtTabName(p.start, p.end), start: p.start, end: p.end },
        shifts: rows.map((x) => view(x, s)),
      });
    },
  );

  server.registerTool(
    "edit_shift",
    {
      description:
        "Change a shift's start, end and/or description. Only what you pass changes. Works on the running shift: setting start or description keeps it running; setting end clocks it out.",
      inputSchema: {
        shift_id: z.uuid(),
        start: time.optional(),
        end: time.optional(),
        description: z.string().describe("What was done. Replaces the current description").optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ shift_id, start, end, description }) => {
      if (start === undefined && end === undefined && description === undefined) throw new Error("Nothing to change");
      const s = await getSettings();
      const body = { clockIn: toInstant(start, s), clockOut: toInstant(end, s), note: description };
      const data = await result(
        await patchShift(request(`/api/shifts/${shift_id}`, "PATCH", body), { params: Promise.resolve({ id: shift_id }) }),
      );
      return saved(data.shift, s);
    },
  );

  server.registerTool(
    "add_shift",
    {
      description: "Add a finished shift that was never clocked. To start working now, use clock_in instead.",
      inputSchema: { start: time, end: time, description: z.string().describe("What was done") },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ start, end, description }) => {
      const s = await getSettings();
      const body = { clockIn: toInstant(start, s), clockOut: toInstant(end, s), note: description };
      const data = await result(await postShift(request("/api/shifts", "POST", body), undefined));
      return saved(data.shift, s);
    },
  );

  server.registerTool(
    "clock_in",
    {
      description: "Start a shift now, or at an earlier time.",
      inputSchema: { at: time.optional() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ at }) => {
      const s = await getSettings();
      const body = { action: "in", at: toInstant(at, s), source: "ai" };
      return text((await result(await postClock(request("/api/clock", "POST", body), undefined))).message);
    },
  );

  server.registerTool(
    "clock_out",
    {
      description: "End the running shift now, or at an earlier time.",
      inputSchema: { at: time.optional(), description: z.string().describe("What was done. Omit to keep the current one").optional() },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ at, description }) => {
      const s = await getSettings();
      const body = { action: "out", at: toInstant(at, s), note: description };
      return text((await result(await postClock(request("/api/clock", "POST", body), undefined))).message);
    },
  );

  return server;
}
