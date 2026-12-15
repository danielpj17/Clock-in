import { createHash, randomBytes } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { apiKeys, type ApiKeyRow } from "@/db/schema";
import type { ApiKeyInfo } from "./types";

const PREFIX = "clockin_";
/** "Last used" only needs to be roughly right, so don't write on every request. */
const LAST_USED_EVERY_MS = 60_000;

// Keys are 256 random bits, so a plain fast hash is enough (no salt or stretching needed).
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

export const isApiKey = (v: string) => v.startsWith(PREFIX);

function toInfo(r: ApiKeyRow): ApiKeyInfo {
  return {
    id: r.id,
    name: r.name,
    hint: r.hint,
    canWrite: r.canWrite,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
  };
}

/** Looks up a presented key and records that it was used. */
export async function findApiKey(key: string): Promise<ApiKeyInfo | null> {
  const [row] = await (await db()).select().from(apiKeys).where(eq(apiKeys.keyHash, hash(key))).limit(1);
  if (!row) return null;
  const now = new Date();
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_EVERY_MS) {
    await (await db()).update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.id));
  }
  return toInfo(row);
}

export async function listApiKeys(): Promise<ApiKeyInfo[]> {
  const rows = await (await db()).select().from(apiKeys).orderBy(asc(apiKeys.createdAt));
  return rows.map(toInfo);
}

/** The returned `key` is the only copy; just its hash is stored. */
export async function createApiKey(name: string, canWrite: boolean): Promise<{ key: string; info: ApiKeyInfo }> {
  const key = PREFIX + randomBytes(32).toString("base64url");
  const [row] = await (await db())
    .insert(apiKeys)
    .values({ name, canWrite, keyHash: hash(key), hint: key.slice(-4) })
    .returning();
  return { key, info: toInfo(row) };
}

export async function deleteApiKey(id: string): Promise<boolean> {
  const rows = await (await db()).delete(apiKeys).where(eq(apiKeys.id, id)).returning();
  return rows.length > 0;
}
