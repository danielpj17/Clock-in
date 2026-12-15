import { error, handler, json, readJson } from "@/lib/api";
import { createApiKey, listApiKeys } from "@/lib/api-keys";

export const dynamic = "force-dynamic";

/** GET /api/keys → AI keys (never the keys themselves). Owner only. */
export const GET = handler(async () => json({ ok: true, keys: await listApiKeys() }), "owner");

/** POST /api/keys { name, canWrite? } → the new key, returned this one time. Owner only. */
export const POST = handler(async (req) => {
  const body = await readJson<{ name?: unknown; canWrite?: unknown }>(req);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 50) return error("name must be 1–50 characters");
  if (body.canWrite !== undefined && typeof body.canWrite !== "boolean") {
    return error("canWrite must be true or false");
  }
  const { key, info } = await createApiKey(name, body.canWrite === true);
  return json({ ok: true, key, info }, { status: 201 });
}, "owner");
