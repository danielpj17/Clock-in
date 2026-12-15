import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { findApiKey, isApiKey } from "./api-keys";

/**
 * Least privilege a route accepts. APP_SECRET ("owner") can do everything;
 * an AI key can "read", and can "write" only if it was created with that permission.
 */
export type Access = "read" | "write" | "owner";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const deny = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Returns an error response if the request isn't allowed, else null.
 * Accepts `Authorization: Bearer <APP_SECRET>` (Shortcut + PWA),
 * `?token=<APP_SECRET>` (handy for a bookmark to /api/report?format=text),
 * or an AI key sent either way. Links leak more easily than headers (history, logs),
 * so a key that can edit is only accepted in the header.
 */
export async function requireAuth(req: Request, access: Access): Promise<NextResponse | null> {
  const secret = process.env.APP_SECRET;
  if (!secret) return deny("Server is missing APP_SECRET", 500);

  const header = req.headers.get("authorization") ?? "";
  // "Bearer" is matched case-insensitively: iOS autocorrect likes to lowercase it.
  const bearer = /^bearer\s+/i.test(header) ? header.replace(/^bearer\s+/i, "").trim() : "";
  const query = new URL(req.url).searchParams.get("token") ?? "";
  const provided = bearer || query;
  if (provided && safeEqual(provided, secret)) return null;

  if (!isApiKey(provided)) return deny("Unauthorized", 401);
  let key;
  try {
    key = await findApiKey(provided);
  } catch (e) {
    console.error(e);
    return deny("Couldn't check the API key", 500);
  }
  if (!key) return deny("Unauthorized", 401);
  if (key.canWrite && !bearer) return deny("A key that can edit can't be used in a link. Use a read-only key.", 403);
  if (access === "owner") return deny("AI keys can't do this. It has to be done in the app.", 403);
  if (access === "write" && !key.canWrite) return deny("This API key is read-only", 403);
  return null;
}
