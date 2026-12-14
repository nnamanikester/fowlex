import { apiRoute, HttpError, requireAnyPermission } from "@/lib/auth/guard";
import { readUpload } from "@/lib/uploads";

/** A receipt or contract, for the farm that uploaded it. The Blob store is private, so it's served from here. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/uploads/[id]">) => {
  const actor = await requireAnyPermission("expense.read", "contract.read");
  const file = await readUpload(actor.businessId, (await context.params).id);
  if (!file) throw new HttpError(404, "not_found", "That file isn't here.");
  return new Response(file.body, {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": file.name ? `inline; filename="${file.name}"` : "inline",
      "Cache-Control": "private, no-store",
    },
  });
});
