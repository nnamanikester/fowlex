import { serveHelpImage } from "@/app/api/help/images/serve";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";

/**
 * A guide's picture, in the console's preview: on the console's host the guide's address
 * (/api/help/images/<id>) is served from here.
 */
export const GET = adminRoute(async (_request: Request, { params }: RouteContext<"/api/admin/help/images/[id]">) => {
  await requireAdminPermission("help.edit");
  return serveHelpImage((await params).id);
});
