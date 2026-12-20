import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { resetPersonTwoStep } from "@/lib/admin/two-step-reset";

/**
 * Resets a person's two-step sign-in (support.reply, with a reason `{ reason }`), after support has
 * checked who they are: they lost their phone and their backup codes.
 */
export const DELETE = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/businesses/[id]/people/[userId]/two-step">) => {
    await requireAdminPermission("support.reply");
    const { id, userId } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as { reason?: unknown };
    await resetPersonTwoStep(id, userId, body.reason);
    return new Response(null, { status: 204 });
  },
);
