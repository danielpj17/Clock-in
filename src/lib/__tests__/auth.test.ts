import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";

// Real routes against a throwaway in-memory Postgres with the real migrations.
const mem = drizzle(new PGlite(), { schema });
vi.mock("@/db/client", () => ({ db: async () => mem }));

import * as ai from "@/app/api/ai/route";
import * as clock from "@/app/api/clock/route";
import * as mcp from "@/app/api/mcp/route";
import * as keys from "@/app/api/keys/route";
import * as key from "@/app/api/keys/[id]/route";
import * as period from "@/app/api/period/route";
import * as report from "@/app/api/report/route";
import * as settings from "@/app/api/settings/route";
import * as shifts from "@/app/api/shifts/route";
import * as shift from "@/app/api/shifts/[id]/route";
import * as status from "@/app/api/status/route";

const OWNER = "owner-secret";
const NO_ID = "00000000-0000-0000-0000-000000000000";

type Route = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

function call(route: unknown, token: string | null, opts: { method?: string; body?: unknown; id?: string; url?: string } = {}) {
  const req = new Request(opts.url ?? "http://test/api?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z", {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return (route as Route)(req, { params: Promise.resolve({ id: opts.id ?? NO_ID }) });
}

async function newKey(canWrite: boolean) {
  const res = await call(keys.POST, OWNER, { body: { name: "Claude", canWrite } });
  expect(res.status).toBe(201);
  return (await res.json()) as { key: string; info: { id: string; hint: string } };
}

beforeAll(async () => {
  process.env.APP_SECRET = OWNER;
  await migrate(mem, { migrationsFolder: path.resolve("drizzle") });
});

beforeEach(async () => {
  await mem.delete(schema.shifts);
  await mem.delete(schema.apiKeys);
});

const READ = { ai: ai.GET, status: status.GET, period: period.GET, report: report.GET, shifts: shifts.GET, settings: settings.GET };
const WRITE = { clock: clock.POST, addShift: shifts.POST, editShift: shift.PATCH };
const MCP = { mcp: mcp.POST };
const OWNER_ONLY = {
  deleteShift: shift.DELETE,
  saveSettings: settings.PUT,
  listKeys: keys.GET,
  createKey: keys.POST,
  revokeKey: key.DELETE,
};

describe("API access", () => {
  it.each(Object.entries({ ...READ, ...WRITE, ...MCP, ...OWNER_ONLY }))("%s rejects missing and unknown credentials", async (_n, route) => {
    expect((await call(route, null)).status).toBe(401);
    expect((await call(route, "wrong")).status).toBe(401);
    expect((await call(route, "clockin_wrong")).status).toBe(401);
  });

  it.each(Object.entries(READ))("%s is readable by a read-only key", async (_n, route) => {
    expect((await call(route, (await newKey(false)).key)).status).toBe(200);
  });

  it.each(Object.entries(WRITE))("%s is refused for a read-only key", async (_n, route) => {
    expect((await call(route, (await newKey(false)).key, { body: {} })).status).toBe(403);
  });

  it.each(Object.entries(OWNER_ONLY))("%s is refused even for a key with write access", async (_n, route) => {
    expect((await call(route, (await newKey(true)).key, { body: {} })).status).toBe(403);
  });

  it("a write key can add and edit a shift, and only the owner can delete it", async () => {
    const { key: ai } = await newKey(true);
    const added = await call(shifts.POST, ai, { body: { clockIn: "2026-11-16T16:00:00Z", clockOut: "2026-11-16T17:00:00Z" } });
    expect(added.status).toBe(201);
    const { id } = (await added.json()).shift;
    const edited = await call(shift.PATCH, ai, { method: "PATCH", id, body: { note: "AOP" } });
    expect((await edited.json()).shift.note).toBe("AOP");
    expect((await call(shift.DELETE, ai, { method: "DELETE", id })).status).toBe(403);
    expect((await call(shift.DELETE, OWNER, { method: "DELETE", id })).status).toBe(200);
  });

  it("a write key can clock in", async () => {
    const res = await call(clock.POST, (await newKey(true)).key, { body: { action: "in" } });
    expect(res.status).toBe(200);
  });

  it("?token= works for the app secret and read-only keys, but not for keys that can edit", async () => {
    const viaLink = async (token: string) => (await call(status.GET, null, { url: `http://test/api/status?token=${token}` })).status;
    expect(await viaLink(OWNER)).toBe(200);
    expect(await viaLink((await newKey(false)).key)).toBe(200);
    expect(await viaLink((await newKey(true)).key)).toBe(403);
    expect(await viaLink("clockin_wrong")).toBe(401);
  });

  it("the AI page links to each period with the token it was opened with", async () => {
    const { key: ro } = await newKey(false);
    const body = await (await call(ai.GET, null, { url: `http://test/api/ai?token=${ro}` })).text();
    const link = /http:\/\/test\/api\/ai\?start=\S+/.exec(body)![0];
    expect((await call(ai.GET, null, { url: link })).status).toBe(200);
    expect(await (await call(ai.GET, OWNER, { url: "http://test/api/ai" })).text()).not.toContain("token=");
  });
});

describe("AI keys", () => {
  it("stop working as soon as they're revoked, without affecting others", async () => {
    const a = await newKey(true);
    const b = await newKey(true);
    expect((await call(key.DELETE, OWNER, { method: "DELETE", id: a.info.id })).status).toBe(200);
    expect((await call(status.GET, a.key)).status).toBe(401);
    expect((await call(status.GET, b.key)).status).toBe(200);
  });

  it("are stored only as a hash and never listed", async () => {
    const { key: ai, info } = await newKey(true);
    const listed = await (await call(keys.GET, OWNER)).text();
    const [row] = await mem.select().from(schema.apiKeys);
    expect(JSON.stringify(row)).not.toContain(ai);
    expect(listed).not.toContain(ai);
    expect(listed).not.toContain(row.keyHash);
    expect(ai.endsWith(info.hint)).toBe(true);
  });

  it("record when they were last used", async () => {
    const { key: ai } = await newKey(false);
    const read = async () => (await (await call(keys.GET, OWNER)).json()).keys[0].lastUsedAt;
    expect(await read()).toBeNull();
    await call(status.GET, ai);
    expect(Date.now() - Date.parse(await read())).toBeLessThan(60_000);
  });

  it("default to read-only and need a valid name", async () => {
    const res = await call(keys.POST, OWNER, { body: { name: "Instinct" } });
    expect((await res.json()).info.canWrite).toBe(false);
    expect((await call(keys.POST, OWNER, { body: { name: "  " } })).status).toBe(400);
    expect((await call(keys.POST, OWNER, { body: { name: "x", canWrite: "yes" } })).status).toBe(400);
  });
});
