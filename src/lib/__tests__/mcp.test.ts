import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";

const mem = drizzle(new PGlite(), { schema });
vi.mock("@/db/client", () => ({ db: async () => mem }));

import * as mcp from "@/app/api/mcp/route";
import { createApiKey } from "@/lib/api-keys";

/** The official MCP client, talking to the real route without a network. */
async function connect(canWrite: boolean) {
  const { key } = await createApiKey("Claude", canWrite);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://test/api/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: async (url, init) => {
        const req = new Request(url, init);
        return req.method === "POST" ? mcp.POST(req, undefined) : mcp.GET(req, undefined);
      },
    }),
  );
  return async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    const body = (res.content as { text: string }[])[0].text;
    return { failed: !!res.isError, body };
  };
}

const add = async (clockIn: string, clockOut: string | null, note = "") =>
  (await mem.insert(schema.shifts).values({ clockIn: new Date(clockIn), clockOut: clockOut ? new Date(clockOut) : null, note }).returning())[0];
const stored = async () => (await mem.select().from(schema.shifts))[0];

beforeAll(async () => {
  process.env.APP_SECRET = "owner-secret";
  await migrate(mem, { migrationsFolder: path.resolve("drizzle") });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T20:00:00Z") }); // 1:00 PM in Denver
});
afterAll(() => void vi.useRealTimers());
beforeEach(async () => {
  await mem.delete(schema.shifts);
});

describe("MCP tools", () => {
  it("fix the start and description of the running shift without clocking out", async () => {
    await add("2026-12-15T18:57:00Z", null);
    const call = await connect(true);
    const { shifts } = JSON.parse((await call("list_shifts")).body);
    expect(shifts).toMatchObject([{ start: "2026-12-15T11:57", end: null, running: true }]);

    const res = await call("edit_shift", { shift_id: shifts[0].id, start: "2026-12-15T09:15", description: "Capex" });
    expect(res.failed).toBe(false);
    const row = await stored();
    expect(row.clockIn.toISOString()).toBe("2026-12-15T16:15:00.000Z");
    expect(row.clockOut).toBeNull();
    expect(row.note).toBe("Capex");

    // Clocking out later without a description keeps the one added mid-shift.
    expect((await call("clock_out")).failed).toBe(false);
    expect(await stored()).toMatchObject({ note: "Capex", clockOut: new Date("2026-12-15T20:00:00Z") });
  });

  it("change only what was asked for on a finished shift", async () => {
    const { id } = await add("2026-12-14T16:00:00Z", "2026-12-14T19:00:00Z", "Meeting");
    const call = await connect(true);
    await call("edit_shift", { shift_id: id, end: "2026-12-14T11:40" });
    const row = await stored();
    expect(row).toMatchObject({ note: "Meeting", clockIn: new Date("2026-12-14T16:00:00Z"), clockOut: new Date("2026-12-14T18:40:00Z") });
  });

  it("warn when the edited shift's period may already be in the spreadsheet", async () => {
    const call = await connect(true);
    const old = await call("add_shift", { start: "2026-11-30T09:00", end: "2026-11-30T10:00", description: "x" });
    expect(old.body).toContain("has already ended");
    const recent = await call("add_shift", { start: "2026-12-15T09:00", end: "2026-12-15T10:00", description: "x" });
    expect(recent.body).not.toContain("has already ended");
  });

  it("refuse bad times and leave the shift alone", async () => {
    const { id } = await add("2026-12-14T16:00:00Z", "2026-12-14T19:00:00Z");
    const call = await connect(true);
    for (const args of [{ end: "2026-12-14T08:00" }, { end: "2026-12-15T23:00" }, { start: "2026-02-30T09:00" }, { start: "9am" }, {}]) {
      expect((await call("edit_shift", { shift_id: id, ...args })).failed).toBe(true);
    }
    expect((await stored()).clockOut).toEqual(new Date("2026-12-14T19:00:00Z"));
  });

  it("a read-only key can look but not change anything", async () => {
    const { id } = await add("2026-12-15T18:57:00Z", null);
    const call = await connect(false);
    expect((await call("list_shifts")).failed).toBe(false);
    expect((await call("get_timesheet")).body).toContain("# Updating the timesheet spreadsheet");
    for (const [name, args] of [
      ["edit_shift", { shift_id: id, description: "x" }],
      ["add_shift", { start: "2026-12-14T09:00", end: "2026-12-14T10:00", description: "x" }],
      ["clock_out", {}],
      ["clock_in", {}],
    ] as const) {
      const res = await call(name, args);
      expect(res).toEqual({ failed: true, body: "This API key is read-only" });
    }
    expect((await stored()).clockOut).toBeNull();
  });
});
