import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { limit, RULES } from "@/lib/rate-limit";
import { resendInvite } from "@/lib/users/service";

/** Emails a fresh link for a waiting invite; the old one stops working. */
export const POST = apiRoute(async (request: Request, context: RouteContext<"/api/users/invites/[id]/resend">) => {
  const actor = await requirePermission("settings.manage");
  await limit(RULES.inviteSendAccount, actor.accountId);
  await resendInvite(actor, (await context.params).id, new URL(request.url).origin);
  return new Response(null, { status: 204 });
});
