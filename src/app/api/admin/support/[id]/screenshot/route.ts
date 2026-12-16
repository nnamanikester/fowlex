import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { supportScreenshot } from "@/lib/help/support-admin";

/** The screenshot the person sent with their message. */
export const GET = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/support/[id]/screenshot">) => {
    await requireAdminPermission("support.reply");
    const file = await supportScreenshot((await params).id);
    return new Response(file.body, { headers: { "Content-Type": file.type, "Cache-Control": "private, no-store" } });
  },
);
