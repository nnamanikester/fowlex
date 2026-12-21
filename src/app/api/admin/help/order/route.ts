import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { moveArticle, reorderArticles } from "@/lib/help/admin";

/**
 * Puts guides in order: `{ id, by }` moves one a place up (-1) or down (1) its topic, and
 * `{ category, ids }` puts a whole topic in order, first to last.
 */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("help.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof body.id === "string") await moveArticle(body.id, body.by);
  else await reorderArticles(body.category, body.ids);
  return new Response(null, { status: 204 });
});
