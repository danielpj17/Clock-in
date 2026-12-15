import { error, handler, json } from "@/lib/api";
import { deleteApiKey } from "@/lib/api-keys";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** DELETE /api/keys/:id → revoke an AI key immediately. Owner only. */
export const DELETE = handler<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  if (!(await deleteApiKey(id))) return error("Key not found", 404);
  return json({ ok: true, id });
}, "owner");
