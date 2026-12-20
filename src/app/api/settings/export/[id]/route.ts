import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { readExport } from "@/lib/exports/service";

/** A big export, from the emailed link: for the owner who asked, signed in, until it runs out. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/settings/export/[id]">) => {
  const user = await requirePermission("settings.manage");
  const { body, filename } = await readExport(user, (await context.params).id);
  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
