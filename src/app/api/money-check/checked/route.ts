import { apiRoute, HttpError, requirePermission } from "@/lib/auth/guard";
import { markChecked } from "@/lib/money-check/service";

/** Marks one gap as fine as it is, with an optional note: it isn't shown again. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.key !== "string") throw new HttpError(400, "invalid", "Choose what to mark as checked.");
  await markChecked(actor, body.key, body.note);
  return new Response(null, { status: 204 });
});
